#!/usr/bin/env node
// Verify the upgraded NSA/PQC article.
//
//   node tools/article/verify-upgrade.mjs
//   node tools/article/verify-upgrade.mjs --self-test
//
// This is the gate, not a report. It refuses:
//   - a source whose cached bytes no longer match the pinned SHA-256
//   - a quote that is not verbatim in its cache
//   - a factual or numeric sentence with no citation
//   - a citation that does not resolve to a source anchor
//   - a source that is never cited
//   - a correction whose quoted original is not in the original article cache
//   - a rendered page that differs from the record
//   - a receipt that does not recompute
//
// --self-test proves the gate bites: it mutates an in-memory copy four ways and
// requires each mutation to be rejected, then requires the clean record to pass.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  blockCites,
  normalizeText,
  receiptFor,
  renderHtml,
  renderMarkdown,
  resolveCite,
  sha256,
  canonical,
} from "./render.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PATHS = {
  article: join(ROOT, "tools/article/upgraded-article.json"),
  sources: join(ROOT, "tools/article/sources.json"),
  receipt: join(ROOT, "tools/article/receipt.json"),
  doc: join(ROOT, "docs/UPGRADE-nsa-pqc.md"),
  page: join(ROOT, "site/upgrade/nsa-pqc.html"),
  cache: join(ROOT, "tools/article/cache"),
};

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const hasDigit = (text) => /[0-9\u00b2\u00b3\u00b9\u2070\u2074-\u2079]/.test(text);

export function validate(article, sources) {
  const errors = [];
  const sourceById = new Map();
  const cited = new Set();

  if (article.schema !== "rarext.article.upgrade/1") errors.push("article schema is not rarext.article.upgrade/1");
  if (sources.schema !== "rarext.article.sources/1") errors.push("sources schema is not rarext.article.sources/1");

  // 1. every source: unique id, pinned cache, verbatim quotes, valid anchors.
  for (const source of sources.sources) {
    if (sourceById.has(source.id)) errors.push(`duplicate source id ${source.id}`);
    sourceById.set(source.id, source);
    const cachePath = join(PATHS.cache, source.cache);
    if (!existsSync(cachePath)) {
      errors.push(`${source.id}: cache ${source.cache} is missing`);
      continue;
    }
    const bytes = readFileSync(cachePath);
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (digest !== source.cacheSha256) {
      errors.push(`${source.id}: cache SHA-256 is ${digest.slice(0, 16)}, pinned ${source.cacheSha256.slice(0, 16)}`);
    }
    const cacheText = normalizeText(bytes.toString("utf8"));
    for (const [index, quote] of source.quotes.entries()) {
      if (!quote || !normalizeText(quote)) {
        errors.push(`${source.id}: quote ${index} is empty`);
      } else if (!cacheText.includes(normalizeText(quote))) {
        errors.push(`${source.id}: quote ${index} is not verbatim in ${source.cache}`);
      }
    }
    for (const [anchor, index] of Object.entries(source.anchors ?? {})) {
      if (!Number.isInteger(index) || index < 0 || index >= source.quotes.length) {
        errors.push(`${source.id}: anchor ${anchor} points at missing quote ${index}`);
      }
    }
  }

  // 2. every block: citations resolve; factual and numeric blocks are cited.
  let factual = 0;
  let citedFactual = 0;
  for (const section of article.sections) {
    for (const [index, block] of section.blocks.entries()) {
      const where = `${section.heading} block ${index + 1}`;
      const cites = blockCites(block);
      if (block.kind === "fact" || block.kind === "quote") {
        factual += 1;
        if (cites.length === 0) errors.push(`${where}: ${block.kind} block has no citation`);
      }
      if (block.kind === "analysis" && hasDigit(block.text) && cites.length === 0) {
        errors.push(`${where}: analysis contains a number but has no citation`);
      }
      if (cites.length > 0) citedFactual += block.kind === "analysis" ? 0 : 1;
      for (const cite of cites) {
        try {
          resolveCite(sources, cite);
          cited.add(cite[0]);
        } catch (error) {
          errors.push(`${where}: ${error.message}`);
        }
      }
    }
  }

  // 3. corrections: the original quote is real, the correction is sourced.
  const original = sourceById.get("S0");
  for (const [index, correction] of article.corrections.entries()) {
    const where = `correction ${index + 1}`;
    if (correction.sources.length === 0) errors.push(`${where}: no source`);
    for (const cite of correction.sources) {
      try {
        resolveCite(sources, cite);
        cited.add(cite[0]);
      } catch (error) {
        errors.push(`${where}: ${error.message}`);
      }
    }
    if (original) {
      const cachePath = join(PATHS.cache, original.cache);
      if (existsSync(cachePath)) {
        const text = normalizeText(readFileSync(cachePath, "utf8"));
        if (!text.includes(normalizeText(correction.originalQuote))) {
          errors.push(`${where}: original quote is not in the original article cache`);
        } else {
          cited.add("S0");
        }
      }
    }
  }

  // 4. no dead sources: every source is cited somewhere.
  for (const source of sources.sources) {
    if (!cited.has(source.id)) errors.push(`${source.id}: source is never cited`);
  }

  return { errors, counts: { factual, citedFactual, sections: article.sections.length, corrections: article.corrections.length } };
}

function renderIsCurrent(article, sources, receipt, errors) {
  const expectedDoc = renderMarkdown(article, sources, receipt);
  const expectedPage = renderHtml(article, sources, receipt);
  if (!existsSync(PATHS.doc)) errors.push("docs/UPGRADE-nsa-pqc.md is missing");
  else if (readFileSync(PATHS.doc, "utf8") !== expectedDoc) errors.push("docs/UPGRADE-nsa-pqc.md differs from the record — run build-upgrade.mjs");
  if (!existsSync(PATHS.page)) errors.push("site/upgrade/nsa-pqc.html is missing");
  else if (readFileSync(PATHS.page, "utf8") !== expectedPage) errors.push("site/upgrade/nsa-pqc.html differs from the record — run build-upgrade.mjs");
  if (!existsSync(PATHS.receipt)) errors.push("tools/article/receipt.json is missing");
  else {
    const stored = readJson(PATHS.receipt);
    if (canonical(stored) !== canonical(receipt)) errors.push("tools/article/receipt.json does not recompute");
  }
}

function selfTest(article, sources) {
  const mutations = [];
  const clone = () => JSON.parse(JSON.stringify(article));
  const cloneSources = () => JSON.parse(JSON.stringify(sources));

  // a. remove the citation from a numeric fact block
  {
    const copy = clone();
    const block = copy.sections.flatMap((section) => section.blocks).find((b) => b.kind === "fact" && hasDigit(b.text));
    block.cites = [];
    mutations.push(["numeric fact without a citation", copy, sources]);
  }
  // b. point a citation at a missing anchor
  {
    const copy = clone();
    const block = copy.sections.flatMap((section) => section.blocks).find((b) => b.kind === "fact" && b.cites.length);
    block.cites = [[block.cites[0][0], "no-such-anchor"]];
    mutations.push(["citation with no anchor", copy, sources]);
  }
  // c. corrupt a verbatim quote
  {
    const copy = cloneSources();
    copy.sources.find((s) => s.id === "S1").quotes[0] = "this sentence is not in the fetched source";
    mutations.push(["quote that is not verbatim", article, copy]);
  }
  // d. orphan a source
  {
    const copy = clone();
    for (const section of copy.sections) {
      for (const block of section.blocks) {
        if (block.kind === "quote") continue;
        block.cites = block.cites.filter(([id]) => id !== "S16");
      }
    }
    for (const correction of copy.corrections) {
      correction.sources = correction.sources.filter(([id]) => id !== "S16");
    }
    mutations.push(["source that is never cited", copy, sources]);
  }

  const clean = validate(article, sources);
  if (clean.errors.length) {
    console.log("SELF-TEST: FAIL — the clean record does not validate");
    for (const error of clean.errors) console.log(`  clean: ${error}`);
    return false;
  }
  let rejected = 0;
  for (const [name, mutatedArticle, mutatedSources] of mutations) {
    const result = validate(mutatedArticle, mutatedSources);
    if (result.errors.length === 0) {
      console.log(`SELF-TEST: FAIL — mutation accepted: ${name}`);
    } else {
      rejected += 1;
      console.log(`  rejected: ${name} — ${result.errors[0]}`);
    }
  }
  console.log(`SELF-TEST: ${rejected}/${mutations.length} mutations rejected; clean record accepted`);
  return rejected === mutations.length;
}

const asJson = process.argv.includes("--json");
const asSelfTest = process.argv.includes("--self-test");
const article = readJson(PATHS.article);
const sources = readJson(PATHS.sources);
const {

  errors,
  counts,
} = validate(article, sources);
const receipt = receiptFor(article, sources);
renderIsCurrent(article, sources, receipt, errors);

const ok = errors.length === 0;
if (asJson) {
  console.log(JSON.stringify({ ok, counts, receipt, errors }, null, 2));
} else {
  if (ok) {
    console.log(
      `ARTICLE UPGRADE: VERIFIED — ${counts.sections} sections · ${counts.factual} factual blocks · ${counts.citedFactual}/${counts.factual} cited · ${counts.corrections} corrections · ${receipt.counts.sources} sources · ${receipt.counts.quotes} verbatim quotes`,
    );
    console.log(
      `  hashes: article ${receipt.articleSha256.slice(0, 16)} · sources ${receipt.sourcesSha256.slice(0, 16)} · cache ${receipt.cacheRoot.slice(0, 16)}`,
    );
  } else {
    console.log(`ARTICLE UPGRADE: NOT VERIFIED — ${errors.length} problem(s)`);
    for (const error of errors) console.log(`  [FAIL] ${error}`);
  }
}

if (asSelfTest) {
  const passed = selfTest(article, sources);
  if (!passed) process.exit(1);
}
process.exit(ok ? 0 : 1);
