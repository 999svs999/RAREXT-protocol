#!/usr/bin/env node
/**
 * rescore-capability-receipts.mjs — re-derive a live comparison's SCORE columns
 * from its own raw answer text after the shared scoring rule changes.
 *
 * This is not a new measurement and it never changes one: the timestamp, the
 * questions, the golds, every provider response, every truncation and every
 * provider refusal stay byte-for-byte intact. Only the fields that claim to be
 * DERIVED from those rows move. `--check` refuses to let a published receipt
 * drift from the current rule; `--write` records the re-derivation.
 *
 *   node tools/rank/rescore-capability-receipts.mjs apps/web/public/openended-head-to-head.json --check
 *   node tools/rank/rescore-capability-receipts.mjs apps/web/public/openended-head-to-head.json --write
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { FAMILIES as PIXEL_FAMILIES, pixelAnswerOk } from "./multimodal-tasks.mjs";
import { openEndedAnswerOk } from "./openended-tasks.mjs";

const PIXEL_CONTRACT = Object.fromEntries(PIXEL_FAMILIES.map((f) => [f.kind, f.contract]));
const answered = (row) => !row.truncated && !row.error && Boolean(String(row.got ?? "").trim());

/**
 * Re-derive every rival's row verdict, score, family totals and coverage.
 * RAREXT's proof-carrying column is deliberately untouched: the gate re-runs
 * those certificates rather than trusting a scorer to reproduce them.
 */
export function rescoreCapabilityReceipt(input) {
  const receipt = structuredClone(input);
  const pixel = receipt.kind === "rarext.multimodal-head-to-head.v1";
  const open = receipt.kind === "rarext.openended-head-to-head.v1";
  if (!pixel && !open) throw new Error(`unknown capability receipt kind: ${receipt.kind}`);
  for (const rival of receipt.rivals ?? []) {
    if (rival.blocked) continue;
    const rows = rival.rows ?? [];
    for (const row of rows) {
      const scored = answered(row);
      row.correct = scored && (pixel
        ? pixelAnswerOk(row.got, row.gold, { contract: PIXEL_CONTRACT[row.family] })
        : openEndedAnswerOk(row.got, row.gold));
    }
    rival.answered = rows.filter(answered).length;
    rival.correct = rows.filter((row) => row.correct).length;
    rival.coverage = rival.asked ? rival.answered / rival.asked : 0;
    rival.truncated = rows.filter((row) => row.truncated).length;
    rival.errors = rows.filter((row) => row.error).length;
    const byFamily = {};
    for (const row of rows) {
      const family = byFamily[row.family] ?? { asked: 0, answered: 0, correct: 0 };
      family.asked += 1;
      if (answered(row)) family.answered += 1;
      if (row.correct) family.correct += 1;
      byFamily[row.family] = family;
    }
    rival.byFamily = byFamily;
  }
  receipt.scoring = pixel
    ? "the final non-negated number, colour or yes/no token is scored by the shared rule in tools/rank/multimodal-tasks.mjs — tolerant of formatting, strict of content"
    : "the final non-negated numeric value is scored by the shared rule in tools/rank/openended-tasks.mjs — tolerant of formatting, strict of content";
  return receipt;
}

const cli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (cli) {
  const args = process.argv.slice(2);
  const path = args.find((arg) => !arg.startsWith("--"));
  const write = args.includes("--write");
  const check = args.includes("--check");
  if (!path || (write && check) || (!write && !check)) {
    console.error("usage: node tools/rank/rescore-capability-receipts.mjs <receipt.json> (--check | --write)");
    process.exit(2);
  }
  const before = JSON.parse(readFileSync(path, "utf8"));
  const after = rescoreCapabilityReceipt(before);
  let changes = 0;
  for (let i = 0; i < (before.rivals ?? []).length; i += 1) {
    const oldRival = before.rivals[i];
    const newRival = after.rivals[i];
    if (oldRival.correct !== newRival.correct) {
      changes += 1;
      console.log(`  ${oldRival.id}: correct ${oldRival.correct} → ${newRival.correct}; answered ${newRival.answered}/${newRival.asked}; raw answers unchanged`);
    }
  }
  const changed = JSON.stringify(before) !== JSON.stringify(after);
  if (check) {
    if (changed) {
      console.error(`DRIFT: ${path} does not re-derive under the current scoring rule (${changes} rival column(s) differ)`);
      process.exit(1);
    }
    console.log(`[ok] ${path} re-derives under the current scoring rule`);
  } else {
    const temporary = `${path}.rescore.tmp`;
    writeFileSync(temporary, `${JSON.stringify(after, null, 2)}\n`);
    renameSync(temporary, path);
    console.log(`re-derived ${path}: ${changes} rival column(s) changed; raw answers preserved`);
  }
}
