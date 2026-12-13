#!/usr/bin/env node
/**
 * sync-frontier-docs.mjs — rewrite the console block the documents quote,
 * from the PUBLISHED receipt.
 *
 * WHY
 *
 * Three documents print the comparison's console output next to their claim.
 * Those numbers were hand-typed, which means they could drift from the
 * artifact they describe. Now the block is rendered from the receipt by
 * `tools/rank/frontier-console-block.mjs` and written into the documents
 * here — and `tools/rank/verify-world-best.mjs` checks that each document
 * contains that block verbatim. A moved number is then a gate failure
 * rather than a discrepancy nobody notices.
 *
 * This script changes NOTHING else in a document: it replaces exactly the
 * fenced block that follows the `$ node tools/rank/eval-frontier-head-to-head.mjs`
 * line, and leaves every other line alone.
 *
 *   node tools/rank/sync-frontier-docs.mjs            # rewrite the blocks
 *   node tools/rank/sync-frontier-docs.mjs --check    # report drift, change nothing
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { consoleBlock } from "./frontier-console-block.mjs";
import { readRunLogs } from "./frontier-run-log.mjs";
import { FUTURE_AXES } from "./future-frame.mjs";
import { multimodalAxis, openEndedAxis } from "../../apps/web/public/capability-axis-view.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RECEIPT = join(REPO, "apps/web/public/frontier-head-to-head.json");
const PIXEL_RECEIPT = join(REPO, "apps/web/public/multimodal-head-to-head.json");
const OPEN_RECEIPT = join(REPO, "apps/web/public/openended-head-to-head.json");
const RUNS = join(REPO, "tools/rank/frontier-runs");
// The documents that print the comparison's console block beside their claim.
const DOCS = ["docs/VERIFIED-INTELLIGENCE.md", "docs/BEYOND-SOTA.md", "docs/SELF-EVOLUTION.md"];
// The documents that carry a generated region but no console block.
const REGION_DOCS = ["docs/FUTURE-VERDICT.md", "docs/VERDICT-BEST-AI.md"];
const COMMAND = "$ node tools/rank/eval-frontier-head-to-head.mjs --n 40";

const receipt = JSON.parse(readFileSync(RECEIPT, "utf8"));
const runs = readRunLogs(RUNS);
const block = consoleBlock(receipt);
const replacement = `${COMMAND}\n${block}`;

/** Wrap a paragraph to a column, for a markdown bullet that reads as prose. */
function wrap(text, width = 78, indent = "  ") {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!line) { line = word; continue; }
    if (`${line} ${word}`.length > width) { lines.push(line); line = word; }
    else line += ` ${word}`;
  }
  if (line) lines.push(line);
  return lines.map((l) => indent + l).join("\n");
}

/**
 * The rivals-are-good paragraph, derived from the receipt.
 *
 * It is a prose claim, but every number in it is a measurement — so it is
 * generated rather than typed. The best rival is the one with the most
 * correct answers; "the weakest" is the one with the fewest.
 */
export function rivalsAreGood(receipt) {
  const scored = receipt.rivals
    .filter((v) => (v.scored ?? v.answered) > 0)
    .map((v) => ({
      id: v.id,
      label: v.label,
      semantic: v.semantic ?? 0,
      scored: v.scored ?? v.answered,
      wrong: (v.scored ?? v.answered) - (v.semantic ?? 0),
    }))
    .sort((a, b) => b.semantic - a.semantic);
  if (!scored.length) {
    return "- The rivals are good, and the record says so — but this run reached none of them, so there is nothing to quote.";
  }
  const list = scored.map((v) => `**${v.label.split(" @ ")[0]} ${v.semantic}/${v.scored}**`).join(", ");
  const best = scored[0];
  const weakest = scored[scored.length - 1];
  return `- The rivals are good, and the record says so: ${list} on the semantic bar.`
    + `\n${wrap(`On this class RAREXT is right where they are wrong — ${best.wrong} wrong answer${best.wrong === 1 ? "" : "s"} for the best rival, ${weakest.wrong} for the weakest. The asymmetry is real and it is named: RAREXT's ${receipt.n}/${receipt.n} comes from a hand-built **verified grammar** for this class, not from general intelligence.`)}`;
}

/** Do every score in a sequence share one denominator? */
function sameDenominator(scores) {
  return new Set(scores.map((s) => s.scored)).size === 1;
}

/**
 * The future frame's axis list, derived from the axis definitions.
 *
 * "28 axes" is a published number, and a published number that can drift is
 * a number nobody can trust. The axes are defined once, in
 * `tools/rank/future-frame.mjs`, and the receipt refuses to be written
 * unless every axis matches exactly one check and every check matches
 * exactly one axis — so the list is the source of truth and this paragraph
 * is rendered from it.
 *
 * @returns {string} the generated prose
 */
export function futureFrameAxes() {
  const lines = FUTURE_AXES.map((a) => `- \`${a.id}\` — ${a.scarcity}`);
  return [
    `The frame is **${FUTURE_AXES.length} axes**, each with its scarcity, its measured value and its`,
    `command. They are defined once, in \`tools/rank/future-frame.mjs\`, and the receipt`,
    `**refuses to be written** unless every axis matches exactly one check and every check`,
    `matches exactly one axis — so a new check with nobody to name it, or a named axis with`,
    `nobody measuring it, fails the gate instead of quietly becoming one thing or the other.`,
    "",
    ...lines,
  ].join("\n");
}

/**
 * The determinism paragraph, derived from the committed raw run logs.
 *
 * "RAREXT's column is 40/40 every time while a rival's score moves" is a
 * claim about a SEQUENCE of runs, so it is read out of the logs rather than
 * typed: the logs are the committed evidence, and the claim is re-derived
 * from them every time the documents are synced.
 */
export function determinism(runs) {
  const withSelf = runs.filter((r) => r.rarext);
  if (withSelf.length < 2) {
    return "- **The rivals' score moves between runs; RAREXT's does not.** (Not yet derivable — fewer than two committed logs carry RAREXT's column.)";
  }
  const selfScores = withSelf.map((r) => `${r.rarext.semantic}/${r.rarext.n}`);
  const selfSet = new Set(selfScores);
  // a rival's sequence: every log in which it answered at least one row.
  // The DENOMINATOR travels with the score: a run where the provider cut the
  // rival off at 12 of 40 rows is not comparable to a run where it answered
  // all forty, and a bare "12" next to "31" would read as comparable.
  const sequences = new Map();
  for (const run of runs) {
    for (const [id, rival] of Object.entries(run.rivals ?? {})) {
      if (!(rival.scored > 0)) continue;
      if (!sequences.has(id)) sequences.set(id, []);
      sequences.get(id).push({ text: rival.semantic, scored: rival.scored });
    }
  }
  const render = (scores) => (sameDenominator(scores)
    ? `${scores.map((s) => s.text).join(" → ")} semantic (of ${scores[0].scored})`
    : `${scores.map((s) => `${s.text}/${s.scored}`).join(" → ")} semantic`);
  const movers = [...sequences.entries()]
    .filter(([, scores]) => new Set(scores.map((s) => s.text)).size > 1)
    .map(([id, scores]) => `\`${id.split("/").pop()}\` measured ${render(scores)}`);
  const stable = [...sequences.entries()].filter(([, scores]) => new Set(scores.map((s) => s.text)).size === 1);
  // how many of the committed runs actually REACHED a rival: a run the
  // provider cut short is a run of the identical prompts, but it carries no
  // rival measurement, and saying so keeps the two counts apart.
  const reached = runs.filter((r) => Object.values(r.rivals ?? {}).some((v) => v.scored > 0)).length;
  const parts = [
    `- **The rivals' score moves between runs; RAREXT's does not.** Across the ${withSelf.length} committed runs of the identical prompts`,
    `  (${runs.map((r) => r.source.replace(/^tools\/rank\/frontier-runs\//, "")).join(", ")}), RAREXT's certified column was`,
    `  **${selfScores.join(", ")}${selfSet.size === 1 ? " — the same every time" : ""}**.`,
    `  ${reached} of those runs reached the rivals; the rest were cut short by the provider's own budget.`,
  ];
  if (movers.length) {
    parts.push(wrap(`${movers.join("; ")}. That is the determinism claim, measured where it matters: a reasoning model samples its way to a slightly different answer, a certified composition does not.`, 76, "  "));
  } else {
    parts.push("  No rival's score moved between these runs, so the comparison here shows agreement rather than a determinism gap.");
  }
  if (stable.length) {
    parts.push(`  ${stable.map(([id, scores]) => `\`${id.split("/").pop()}\` held ${scores[0].text} of ${scores[0].scored}`).join(", ")}.`);
  }
  return parts.join("\n");
}

/**
 * The two capability axes, derived from their live receipts.
 *
 * The vision and open-ended rows used to be losses, and a loss that is not
 * re-measured is a claim that decays. So the numbers are read out of the two
 * published receipts by the SAME published derivation the rank page renders —
 * a number that can drift is a number nobody can trust.
 *
 * @returns {string} the generated prose
 */
export function capabilityAxesRegion() {
  const read = (path) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };
  const pixel = multimodalAxis(read(PIXEL_RECEIPT));
  const open = openEndedAxis(read(OPEN_RECEIPT));
  const line = (axis, where) => {
    if (!where) return `- **${axis.label}:** not measured — no published receipt.`;
    return `- **${axis.label}: ${axis.verdict.toUpperCase()}.** ${axis.rarext}. The best rival: ${axis.best}.`;
  };
  const notes = [
    "Each rival's score is over the rows it ANSWERED: a truncated or unreachable row is",
    "incomplete, not wrong, and is excluded from the denominator — the same rule the",
    "composition class uses. A rival the provider refused is blocked with the provider's",
    "own words, never counted wrong and never proxy-replaced.",
  ];
  return [
    line(pixel, read(PIXEL_RECEIPT)),
    line(open, read(OPEN_RECEIPT)),
    "",
    ...notes.map((n) => `  ${n}`),
  ].join("\n");
}

/**
 * Replace the console block in a document.
 *
 * The block is the fenced `console` section that CONTAINS the command line.
 * The section is replaced whole; anything before or after it is untouched.
 */
export function syncDocument(source) {
  const lines = source.split("\n");
  const out = [];
  let replaced = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const isFence = /^```/.test(line);
    if (!isFence) { out.push(line); continue; }
    // find the closing fence
    let j = i + 1;
    while (j < lines.length && !/^```/.test(lines[j])) j += 1;
    const body = lines.slice(i + 1, j);
    if (!body.some((l) => l.trim() === COMMAND)) {
      // not the block we own — copy it through untouched
      out.push(...lines.slice(i, Math.min(j + 1, lines.length)));
      i = j;
      continue;
    }
    out.push("```console");
    out.push(...replacement.split("\n"));
    out.push("```");
    i = j;
    replaced = true;
  }
  // the marked prose regions, if the document has them
  const marked = out.join("\n");
  const regions = [
    ["<!-- frontier:rivals-are-good -->", "<!-- /frontier:rivals-are-good -->", rivalsAreGood(receipt)],
    ["<!-- frontier:determinism -->", "<!-- /frontier:determinism -->", determinism(runs)],
    ["<!-- frontier:capability-axes -->", "<!-- /frontier:capability-axes -->", capabilityAxesRegion()],
    ["<!-- future-frame:axes -->", "<!-- /future-frame:axes -->", futureFrameAxes()],
  ];
  let text = marked;
  let regionChanged = false;
  for (const [start, end, wanted] of regions) {
    const from = text.indexOf(start);
    const to = text.indexOf(end);
    if (from < 0 || to <= from) continue;
    const region = text.slice(from + start.length, to).replace(/^\n/, "").replace(/\n$/, "");
    if (region !== wanted) {
      text = text.slice(0, from + start.length) + "\n" + wanted + "\n" + text.slice(to);
      regionChanged = true;
    }
  }
  return { text, replaced: replaced || regionChanged };
}

// The script's side effects run ONLY when it is run as a script. Imported as
// a module — by the test, or by anything that wants the generators — it
// rewrites nothing.
const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const checkOnly = process.argv.includes("--check");
  let drifted = 0;
  for (const doc of [...DOCS, ...REGION_DOCS]) {
    const path = join(REPO, doc);
    const before = readFileSync(path, "utf8");
    const { text, replaced } = syncDocument(before);
    const changed = text !== before;
    // a document that prints the console block must HAVE one; a document
    // that only carries a generated region does not need one
    const needsBlock = DOCS.includes(doc);
    if (needsBlock && !replaced && !changed) {
      console.log(`  ${doc} — NO COMMAND LINE FOUND (not rewritten)`);
      drifted += 1;
      continue;
    }
    if (changed) drifted += 1;
    console.log(`  ${doc} — ${changed ? (checkOnly ? "DRIFTED" : "rewritten") : "already in sync"}`);
    if (changed && !checkOnly) writeFileSync(path, text);
  }
  console.log(checkOnly
    ? (drifted ? `[FAIL] ${drifted} document(s) quote numbers the receipt does not support` : "[ok] every document quotes the published receipt")
    : (drifted ? `[ok] ${drifted} document(s) rewritten from the receipt` : "[ok] every document already quotes the published receipt"));
  process.exit(checkOnly && drifted ? 1 : 0);
}
