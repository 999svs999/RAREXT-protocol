#!/usr/bin/env node
// Build the upgraded NSA/PQC article from its structured record.
//
//   node tools/article/build-upgrade.mjs
//
// The record is tools/article/upgraded-article.json; the evidence is
// tools/article/sources.json plus the cached fetches under
// tools/article/cache/. This script writes the readable copies:
//
//   docs/UPGRADE-nsa-pqc.md
//   site/upgrade/nsa-pqc.html
//   tools/article/receipt.json
//
// It does not invent text. Every sentence it renders comes from the record,
// and verify-upgrade.mjs re-renders the same way and compares the bytes.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderHtml, renderMarkdown, receiptFor } from "./render.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const ARTICLE = join(ROOT, "tools/article/upgraded-article.json");
const SOURCES = join(ROOT, "tools/article/sources.json");
const DOC = join(ROOT, "docs/UPGRADE-nsa-pqc.md");
const PAGE = join(ROOT, "site/upgrade/nsa-pqc.html");
const INDEX = join(ROOT, "site/upgrade/index.html");
const RECEIPT = join(ROOT, "tools/article/receipt.json");

const article = JSON.parse(readFileSync(ARTICLE, "utf8"));
const sources = JSON.parse(readFileSync(SOURCES, "utf8"));
const receipt = receiptFor(article, sources);

const markdown = renderMarkdown(article, sources, receipt);
const html = renderHtml(article, sources, receipt);

mkdirSync(join(ROOT, "site/upgrade"), { recursive: true });
writeFileSync(DOC, markdown);
writeFileSync(PAGE, html);
writeFileSync(RECEIPT, `${JSON.stringify(receipt, null, 2)}\n`);
writeFileSync(
  INDEX,
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Verified article upgrades</title>
<style>body{margin:0;background:#f5f7fb;color:#16181d;font:17px/1.65 ui-serif,Georgia,serif}main{max-width:760px;margin:0 auto;padding:56px 22px;background:#fff}h1{font-size:2.2rem;line-height:1.1;margin:0 0 16px}a{color:#0b5fff}.card{border:1px solid #dfe3ea;border-radius:12px;padding:18px 20px;margin:18px 0;background:#fcfcfd}.meta{font:13px ui-sans-serif,system-ui,sans-serif;color:#5b6270}</style></head>
<body><main><h1>Verified article upgrades</h1>
<p>News articles re-reported against primary sources, with every factual sentence bound to a cached, hashed excerpt.</p>
<div class="card"><h2><a href="./nsa-pqc.html">The NSA’s post-quantum warning, and Anthropic’s “encryption break”</a></h2>
<p class="meta">Upgrade of Digital Trends, 2 December 2026 · ${receipt.counts.sources} sources · ${receipt.counts.quotes} verbatim quotes · ${receipt.counts.corrections} corrections · article <code>${receipt.articleSha256.slice(0, 16)}</code></p></div>
</main></body></html>
`,
);

console.log("ARTICLE UPGRADE: built");
console.log(`  record    ${ARTICLE.replace(ROOT + "/", "")}`);
console.log(`  markdown  ${DOC.replace(ROOT + "/", "")}`);
console.log(`  page      ${PAGE.replace(ROOT + "/", "")}`);
console.log(
  `  receipt   ${receipt.counts.sources} sources · ${receipt.counts.quotes} quotes · ${receipt.counts.citedFactualBlocks}/${receipt.counts.factualBlocks} factual blocks cited · ${receipt.counts.corrections} corrections`,
);
console.log(`  hashes    article ${receipt.articleSha256.slice(0, 16)} · sources ${receipt.sourcesSha256.slice(0, 16)} · cache ${receipt.cacheRoot.slice(0, 16)}`);
