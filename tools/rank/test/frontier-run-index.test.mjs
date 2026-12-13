#!/usr/bin/env node
/**
 * frontier-run-index.test.mjs — the run index is DERIVED from the committed
 * raw run logs, and it must identify the published run.
 *
 * WHY
 *
 * A reader looking at the page sees a date and may assume it is the latest
 * run of the comparison. Sometimes it is not: a provider can run out of
 * budget the next day. The honest answer is to say so, with the evidence —
 * how many runs of the identical prompts exist, how many of them reached a
 * rival, and that a run which reached none carries the provider's own words.
 *
 * And the published run must be identified by WHAT IT MEASURED, not by its
 * date: four committed runs share the same day, so a date cannot tell them
 * apart.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

import { mergeRunIndex } from "../frontier-rescore.mjs";
import {
  frontierRunIndexSentence,
  receiptSignature,
  scoreSignature,
} from "../../../apps/web/public/frontier-run-index-view.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const RUNS = join(REPO, "tools", "rank", "frontier-runs");
const RECEIPT = join(REPO, "tools", "rank", "frontier-head-to-head.json");

const sameScores = (a, b) =>
  JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]])) ===
  JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));

test("every committed run log is indexed, and every index entry names its log", () => {
  const index = mergeRunIndex(RUNS);
  assert.ok(index.length >= 2, "there is more than one committed run");
  for (const entry of index) {
    assert.ok(entry.source, "the entry names its log");
    assert.ok(existsSync(join(REPO, entry.source)), `${entry.source} exists on disk`);
    assert.ok(entry.at, "the entry is dated");
    assert.ok(Number.isInteger(entry.rivalsNamed), "the entry says how many rivals the run named");
    assert.ok(entry.rivalsReached <= entry.rivalsNamed, "it reached no more than it named");
  }
});

test("a run that reached no rival carries the provider's own words", () => {
  const index = mergeRunIndex(RUNS);
  const silent = index.filter((e) => e.rivalsReached === 0 && e.providerRefusals === 0);
  assert.equal(silent.length, 0, "every run that reached nothing says why, in the provider's words");
  // and the reason is literally in the log
  for (const entry of index.filter((e) => e.rivalsReached === 0)) {
    const text = readFileSync(join(REPO, entry.source), "utf8");
    assert.match(text, /TPD|tokens per day|rate limit reached/i, `${entry.source} carries the provider's window`);
  }
});

test("the published receipt is one of the committed runs, identified by its scores", () => {
  const index = mergeRunIndex(RUNS);
  const receipt = JSON.parse(readFileSync(RECEIPT, "utf8"));
  const mine = {};
  for (const v of receipt.rivals ?? []) {
    if (!(v.scored > 0)) continue;
    mine[v.id] = `${v.semantic}/${v.scored}`;
  }
  assert.ok(Object.keys(mine).length > 0, "the published receipt has rivals that answered");
  const matches = index.filter((e) => sameScores(e.scores ?? {}, mine));
  assert.equal(matches.length, 1, `exactly one committed run produced these scores (found ${matches.length})`);
  assert.ok(matches[0].rivalsReached > 0, "that run reached rivals");
});

test("the index is derived, not typed: it moves when a log does", () => {
  // The index is a function of the committed logs. This pins that it reads
  // them — a hand-written index could claim any number of runs.
  const index = mergeRunIndex(RUNS);
  const empty = mergeRunIndex(join(REPO, "tools", "rank", "does-not-exist"));
  assert.equal(empty.length, 0, "no logs, no index");
  assert.ok(index.length > empty.length, "the committed logs are what the index is made of");
});

test("the page's OWN module says it: how many runs, which one, and why the others are empty", () => {
  // The sentence the page prints is rendered by a published module, so it can
  // be asserted on by a command instead of being a sentence somebody wrote
  // into an HTML template.
  const receipt = JSON.parse(readFileSync(RECEIPT, "utf8"));
  const sentence = frontierRunIndexSentence(receipt);
  const index = receipt.runIndex ?? [];
  const without = index.filter((e) => e.rivalsReached === 0);
  const withMeasurement = index.filter((e) => e.rivalsReached > 0);

  assert.match(sentence, new RegExp(`${index.length} committed runs of these exact prompts exist`), "the count is in the sentence");
  assert.match(sentence, new RegExp(`${withMeasurement.length} of which reached a rival`), "how many reached a rival is in the sentence");
  // and the published run is named
  assert.match(sentence, /identified by its rivals' scores, not by its date/, "the identification is by measurement, not by date");
  assert.match(sentence, /tools\/rank\/frontier-runs\/2026-12-08-run-d\.log/, "the published run is named");

  if (without.length) {
    assert.match(sentence, /reached no rival at all/, "a run that reached nothing is named as such");
    assert.match(sentence, /the provider's own words are in/, "and it says the provider said why");
    for (const entry of without) {
      assert.ok(sentence.includes(entry.source), `${entry.source} is named`);
    }
  }
});

test("the signature ignores order, so a run is found whichever way it was written", () => {
  assert.equal(
    scoreSignature({ a: "31/40", b: "20/40" }),
    scoreSignature({ b: "20/40", a: "31/40" }),
  );
  const receipt = JSON.parse(readFileSync(RECEIPT, "utf8"));
  const sig = receiptSignature(receipt);
  assert.equal(Object.keys(sig).length, 3, "three rivals answered in the published run");
  assert.equal(sig["openai/gpt-oss-120b"], "31/40");
});

test("the page's OWN script renders it — the published bytes, not a copy", async () => {
  // The strongest evidence that the page says this is to RUN the page's own
  // inline module against the published receipt and look at what it renders.
  // A module that is never called, or a receipt the page does not read,
  // would fail here.
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { pathToFileURL } = await import("node:url");

  const page = readFileSync(join(REPO, "apps/web/public/rank.html"), "utf8");
  const script = /<script type="module">([\s\S]*?)<\/script>/.exec(page)?.[1];
  assert.ok(script, "the page has an inline module script");
  assert.ok(script.includes('from "./frontier-run-index-view.js"'), "the page calls the shared view module");
  assert.ok(script.includes('from "./capability-axis-view.js"'), "the page calls the shared axis module");

  // resolve the page's own imports to the real files, then run it from a temp dir
  const viewUrl = pathToFileURL(join(REPO, "apps/web/public/frontier-run-index-view.js")).href;
  const axisUrl = pathToFileURL(join(REPO, "apps/web/public/capability-axis-view.js")).href;
  const modulePath = join(mkdtempSync(join(tmpdir(), "rarext-rank-")), "page.mjs");
  writeFileSync(modulePath, script
    .replace('"./frontier-run-index-view.js"', JSON.stringify(viewUrl))
    .replace('"./capability-axis-view.js"', JSON.stringify(axisUrl)));

  // a minimal DOM and a fetch that serves the repo's published files
  const elements = new Map();
  globalThis.document = {
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, { textContent: "", innerHTML: "" });
      return elements.get(id);
    },
  };
  globalThis.fetch = async (url) => {
    const path = join(REPO, "apps/web/public", String(url).replace(/^\.\//, ""));
    return { json: async () => JSON.parse(readFileSync(path, "utf8")) };
  };
  await import(pathToFileURL(modulePath).href);

  const html = elements.get("frontier")?.innerHTML ?? "";
  assert.match(html, /How many runs of this comparison exist/, "the page renders the run-index sentence");
  assert.match(html, /5 committed runs of these exact prompts exist/, "with the committed count");
  assert.match(html, /4 of which reached a rival/, "and how many of them reached one");
  assert.match(html, /2026-12-08-run-d\.log/, "and which run the comparison is");
  assert.match(html, /2026-12-09-run-e\.log/, "and the run that reached nothing");
});
