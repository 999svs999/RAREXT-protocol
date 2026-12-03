// Render the upgraded article from its structured record.
//
// The article and the sources are data. This module is the only renderer:
// build-upgrade.mjs writes the files, verify-upgrade.mjs re-renders them and
// compares byte for byte. A page that drifts from its record is a failed gate,
// not a stale copy.

import { createHash } from "node:crypto";

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

// Quote matching is verbatim after typography and Markdown decoration:
// curly quotes become ASCII, links keep their label, emphasis markers go,
// whitespace collapses. Nothing else is allowed to differ.
export function normalizeText(value) {
  let s = String(value).normalize("NFKC").replace(/\u00a0/g, " ");
  s = s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-");
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  s = s.replace(/\*\*|__|`|_|\*/g, "");
  return s.replace(/\s+/g, " ").trim();
}

export function canonical(value) {
  // Stable key order, so a receipt over the record is reproducible.
  return JSON.stringify(sortDeep(value));
}

function sortDeep(value) {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = sortDeep(value[key]);
    return out;
  }
  return value;
}

export function sourceIndex(sources) {
  const map = new Map();
  for (const source of sources.sources) map.set(source.id, source);
  return map;
}

export function resolveCite(sources, cite) {
  const [id, anchor] = cite;
  const source = sources.sources.find((candidate) => candidate.id === id);
  if (!source) throw new Error(`unknown source ${id}`);
  const quoteIndex = source.anchors?.[anchor];
  if (quoteIndex === undefined) throw new Error(`unknown anchor ${id}.${anchor}`);
  return { source, quote: source.quotes[quoteIndex], quoteIndex };
}

export function blockCites(block) {
  return block.kind === "quote" ? [block.of] : block.cites ?? [];
}

export function receiptFor(article, sources) {
  const cacheManifest = [...sources.sources]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((source) => `${source.id}:${source.cacheSha256}`)
    .join("\n");
  const factual = article.sections.flatMap((section) =>
    section.blocks.filter((block) => block.kind !== "analysis"),
  );
  const cited = factual.filter((block) => blockCites(block).length > 0);
  const quoteCount = sources.sources.reduce((sum, source) => sum + source.quotes.length, 0);
  return {
    schema: "rarext.article.receipt/1",
    slug: article.slug,
    generatedAt: article.dateline,
    articleSha256: sha256(canonical(article)),
    sourcesSha256: sha256(canonical(sources)),
    cacheRoot: sha256(cacheManifest),
    counts: {
      sources: sources.sources.length,
      quotes: quoteCount,
      sections: article.sections.length,
      factualBlocks: factual.length,
      citedFactualBlocks: cited.length,
      corrections: article.corrections.length,
      correctionSources: article.corrections.reduce((sum, c) => sum + c.sources.length, 0),
    },
  };
}

function citeLabel(cite) {
  return cite[0];
}

function mdCites(cites) {
  return cites.map((cite) => `[${citeLabel(cite)}](#source-${citeLabel(cite)})`).join("");
}

function mdSourceRow(source) {
  return `| \`${source.id}\` | ${source.publisher} | [${source.title}](${source.url}) | ${source.published} | \`${source.cacheSha256.slice(0, 16)}\` | ${source.quotes.length} |`;
}

export function renderMarkdown(article, sources, receipt) {
  const lines = [];
  lines.push(`# ${article.title}`, "");
  lines.push(`**${article.dek}**`, "");
  lines.push(`*${article.byline}*`, "");
  lines.push(
    `Original: [${article.original.headline}](${article.original.url}) — ${article.original.publisher}, ${article.original.author}, published ${article.original.published.slice(0, 10)}.`,
    "",
  );
  lines.push(
    `**Verification receipt.** \`${receipt.articleSha256.slice(0, 16)}\` article · \`${receipt.sourcesSha256.slice(0, 16)}\` sources · \`${receipt.cacheRoot.slice(0, 16)}\` cache root · ${receipt.counts.sources} sources · ${receipt.counts.quotes} verbatim quotes · ${receipt.counts.citedFactualBlocks}/${receipt.counts.factualBlocks} factual blocks cited. Run \`npm run verify:article-upgrade\` to recompute.`,
    "",
  );

  for (const section of article.sections) {
    lines.push(`## ${section.heading}`, "");
    for (const block of section.blocks) {
      if (block.kind === "quote") {
        const { source, quote } = resolveCite(sources, block.of);
        lines.push(`> “${quote}”`, `>`, `> — ${source.publisher}, ${mdCites([block.of])}`, "");
      } else {
        lines.push(`${block.text}${block.cites.length ? ` ${mdCites(block.cites)}` : ""}`, "");
      }
    }
  }

  lines.push(`## What this upgrade changes`, "");
  lines.push(
    `${article.corrections.length} claims from the original were re-checked against primary sources. Nothing is deleted silently: each row records the original wording, the verdict, and the sourced correction.`,
    "",
  );
  lines.push(`| Original wording | Verdict | Sourced correction | Sources |`);
  lines.push(`| --- | --- | --- | --- |`);
  for (const correction of article.corrections) {
    const quote = correction.originalQuote.replace(/\|/g, "\\|");
    const fix = correction.correction.replace(/\|/g, "\\|");
    lines.push(`| “${quote}” [S0](#source-S0) | ${correction.verdict} | ${fix} | ${mdCites(correction.sources)} |`);
  }
  lines.push("");

  lines.push(`## Claim ledger`, "");
  lines.push(
    `Every factual block above is listed with the exact quote that supports it. The verifier checks each quote against the cached fetch whose SHA-256 is pinned in the source table.`,
    "",
  );
  lines.push(`| # | Claim | Evidence | Verbatim excerpt |`);
  lines.push(`| --- | --- | --- | --- |`);
  let n = 0;
  for (const section of article.sections) {
    for (const block of section.blocks) {
      if (block.kind === "analysis") continue;
      n += 1;
      const cites = blockCites(block);
      const evidence = cites.map((cite) => `\`${cite[0]}.${cite[1]}\``).join(" ");
      const excerpts = cites
        .map((cite) => {
          const { quote } = resolveCite(sources, cite);
          return `“${quote}”`;
        })
        .join("<br>");
      const claimText =
        block.kind === "quote" ? resolveCite(sources, block.of).quote : block.text;
      const claim = claimText.replace(/\|/g, "\\|");
      lines.push(`| ${n} | ${claim} | ${evidence} | ${excerpts.replace(/\|/g, "\\|")} |`);
    }
  }
  lines.push("");

  lines.push(`## Sources`, "");
  lines.push(`| ID | Publisher | Title | Published | Cache SHA-256 | Quotes |`);
  lines.push(`| --- | --- | --- | --- | --- | --- |`);
  for (const source of sources.sources) lines.push(mdSourceRow(source));
  lines.push("");
  lines.push(
    `Caches are offline snapshots or clearly labelled excerpts of the fetched page, stored under \`tools/article/cache/\`. The pinned SHA-256 is over the cache file, not over the live page, so a server-side rewrite cannot silently change what this article is checked against.`,
    "",
  );
  lines.push(
    `The verifier is \`tools/article/verify-upgrade.mjs\`. It refuses a numeric or dated factual sentence without a citation, a citation without a resolvable anchor, a quote that is not verbatim in its cache, a source that is never cited, or a rendered page that differs from this record.`,
    "",
  );
  return lines.join("\n");
}

function esc(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function htmlCites(cites) {
  return cites
    .map(
      (cite) =>
        `<a class="cite" href="#source-${esc(cite[0])}" title="${esc(cite[0])}.${esc(cite[1])}">${esc(cite[0])}</a>`,
    )
    .join("");
}

export function renderHtml(article, sources, receipt) {
  const sections = article.sections
    .map((section) => {
      const blocks = section.blocks
        .map((block) => {
          if (block.kind === "quote") {
            const { source, quote } = resolveCite(sources, block.of);
            return `<blockquote><p>“${esc(quote)}”</p><footer>— ${esc(source.publisher)} ${htmlCites([block.of])}</footer></blockquote>`;
          }
          const cls = block.kind === "analysis" ? "analysis" : "fact";
          const cites = block.cites.length ? ` ${htmlCites(block.cites)}` : "";
          return `<p class="${cls}">${esc(block.text)}${cites}</p>`;
        })
        .join("\n");
      return `<section><h2>${esc(section.heading)}</h2>\n${blocks}\n</section>`;
    })
    .join("\n");

  const corrections = article.corrections
    .map(
      (correction) => `<article class="correction">
  <p class="original">“${esc(correction.originalQuote)}” ${htmlCites([["S0", "original"]])}</p>
  <p class="verdict">${esc(correction.verdict)}</p>
  <p class="fix">${esc(correction.correction)} ${htmlCites(correction.sources)}</p>
</article>`,
    )
    .join("\n");

  let claimNumber = 0;
  const ledger = article.sections
    .flatMap((section) =>
      section.blocks
        .filter((block) => block.kind !== "analysis")
        .map((block) => {
          claimNumber += 1;
          const cites = blockCites(block);
          const evidence = cites
            .map((cite) => {
              const { quote } = resolveCite(sources, cite);
              return `<q>${esc(quote)}</q> <span class="anchor">${esc(cite[0])}.${esc(cite[1])}</span>`;
            })
            .join("<br>");
          const claimText =
            block.kind === "quote" ? resolveCite(sources, block.of).quote : block.text;
          return `<tr><td>${claimNumber}</td><td>${esc(claimText)} ${htmlCites(cites)}</td><td>${evidence}</td></tr>`;
        }),
    )
    .join("\n");

  const sourceRows = sources.sources
    .map(
      (source) => `<tr id="source-${esc(source.id)}">
  <td><code>${esc(source.id)}</code></td>
  <td>${esc(source.publisher)}</td>
  <td><a href="${esc(source.url)}">${esc(source.title)}</a></td>
  <td>${esc(source.published)}</td>
  <td><code>${esc(source.cacheSha256.slice(0, 16))}</code></td>
  <td>${source.quotes.length}</td>
</tr>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(article.title)}</title>
<meta name="description" content="${esc(article.dek)}">
<style>
  :root { color-scheme: light; --ink:#16181d; --muted:#5b6270; --line:#dfe3ea; --accent:#0b5fff; --wash:#f5f7fb; --ok:#0a7a44; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--wash); color:var(--ink); font:17px/1.65 ui-serif, Georgia, "Times New Roman", serif; }
  main { max-width: 860px; margin: 0 auto; padding: 48px 22px 96px; background:#fff; }
  h1 { font-size: clamp(2rem, 5vw, 3rem); line-height:1.08; letter-spacing:-.02em; margin:0 0 18px; }
  .dek { font-size:1.18rem; color:var(--muted); margin:0 0 18px; }
  .byline, .original { font:14px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif; color:var(--muted); }
  .receipt { margin:26px 0 34px; padding:16px 18px; border:1px solid var(--line); border-left:4px solid var(--ok); background:#f8fbf9; font:13px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; overflow-wrap:anywhere; }
  .receipt strong { color:var(--ok); }
  h2 { font:700 1.35rem/1.25 ui-sans-serif, system-ui, -apple-system, sans-serif; margin:38px 0 12px; letter-spacing:-.01em; }
  p { margin:0 0 14px; }
  .analysis { color:#333a46; }
  blockquote { margin:20px 0; padding:14px 20px; border-left:3px solid var(--accent); background:#f7f9ff; }
  blockquote p { margin:0 0 6px; font-style:italic; }
  blockquote footer { font:13px ui-sans-serif, system-ui, sans-serif; color:var(--muted); }
  .cite { display:inline-block; margin-left:3px; padding:0 5px; border-radius:4px; background:#e8efff; color:#0b4bd1; font:11px/1.5 ui-sans-serif, system-ui, sans-serif; text-decoration:none; vertical-align:super; }
  .cite:hover { background:#0b5fff; color:#fff; }
  .correction { border:1px solid var(--line); border-radius:10px; padding:16px 18px; margin:14px 0; background:#fcfcfd; }
  .correction p { margin:0 0 8px; }
  .original { font-style:italic; }
  .verdict { display:inline-block; font:600 12px/1.4 ui-sans-serif, system-ui, sans-serif; text-transform:uppercase; letter-spacing:.04em; color:#9a3412; }
  .fix { font-size:.98rem; }
  table { width:100%; border-collapse:collapse; margin:14px 0 24px; font:13px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif; }
  th, td { text-align:left; vertical-align:top; padding:8px 9px; border-bottom:1px solid var(--line); }
  th { background:#f2f5fa; font-weight:650; }
  code { font:12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; }
  q { quotes: "“" "”"; }
  .anchor { color:var(--muted); font-size:11px; }
  .note { font:13px/1.6 ui-sans-serif, system-ui, sans-serif; color:var(--muted); }
  @media (max-width:640px){ body{font-size:16px} main{padding:28px 16px 64px} table{display:block; overflow-x:auto} }
</style>
</head>
<body>
<main>
<header>
  <p class="original">Upgrade of <a href="${esc(article.original.url)}">${esc(article.original.publisher)}</a>, ${esc(article.original.author)}, ${esc(article.original.published.slice(0, 10))}</p>
  <h1>${esc(article.title)}</h1>
  <p class="dek">${esc(article.dek)}</p>
  <p class="byline">${esc(article.byline)}</p>
  <div class="receipt"><strong>ARTICLE UPGRADE: VERIFIED</strong><br>
  article <code>${esc(receipt.articleSha256.slice(0, 16))}</code> · sources <code>${esc(receipt.sourcesSha256.slice(0, 16))}</code> · cache root <code>${esc(receipt.cacheRoot.slice(0, 16))}</code><br>
  ${receipt.counts.sources} sources · ${receipt.counts.quotes} verbatim quotes · ${receipt.counts.citedFactualBlocks}/${receipt.counts.factualBlocks} factual blocks cited · ${receipt.counts.corrections} corrections<br>
  Recompute: <code>npm run verify:article-upgrade</code></div>
</header>
${sections}
<section>
<h2>What this upgrade changes</h2>
<p class="note">Each row records what the original said, how it holds up, and the sourced correction. Nothing is deleted silently.</p>
${corrections}
</section>
<section>
<h2>Claim ledger</h2>
<p class="note">Every factual block is bound to a verbatim excerpt from a cached primary source. The cache SHA-256 is pinned in the source table; the verifier recomputes it.</p>
<table><thead><tr><th>#</th><th>Claim</th><th>Evidence</th></tr></thead><tbody>
${ledger}
</tbody></table>
</section>
<section>
<h2>Sources</h2>
<p class="note">Caches are offline snapshots or clearly labelled excerpts of the fetched page, stored under <code>tools/article/cache/</code>. The pinned hash is over the cache file, not the live page, so a server-side rewrite cannot silently change what the article is checked against.</p>
<table><thead><tr><th>ID</th><th>Publisher</th><th>Title</th><th>Published</th><th>Cache SHA-256</th><th>Quotes</th></tr></thead><tbody>
${sourceRows}
</tbody></table>
</section>
</main>
</body>
</html>
`;
}
