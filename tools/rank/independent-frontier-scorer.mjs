#!/usr/bin/env node
/**
 * independent-frontier-scorer.mjs — a SECOND implementation of the frontier
 * comparison's scoring rules.
 *
 * WHY
 *
 * The published receipt carries two kinds of numbers:
 *
 *   1. RAREXT's column, re-derivable from the certified prompts (the
 *      independent multihop verifier already does this).
 *   2. The RIVALS' columns — how many of a live model's answers were right.
 *
 * (2) was previously asserted by the runner that produced it. That means a
 * doctored receipt could claim a rival answered 30/40 when its raw text in
 * the same file actually supports 34/40, and nothing would catch it. A
 * comparison that is meant to be honest about RAREXT's wins has to be honest
 * about the rivals' losses too.
 *
 * So the scoring rules are implemented HERE a second time, deliberately
 * differently from the runner:
 *
 *   - the runner extracts numbers with ONE regex over the whole string;
 *     this one tokenises the string and pulls the numbers out of the tokens.
 *   - the runner strips formatting with a fixed set of replacements; this one
 *     normalises each token individually.
 *
 * Two implementations that agree are evidence. One implementation that agrees
 * with itself is a tautology.
 *
 * The rules being implemented (each exists because the opposite rule would
 * flatter RAREXT):
 *
 *   exact      — byte-identical to the gold answer string
 *   semantic   — the gold's number appears in the answer (formatting such as
 *                thousands separators is not a wrong answer)
 *   within1c   — the answer's number is within one cent of the gold's
 *   itemNamed  — the answer names the item ("grey cap"), which is NOT a price
 *                answer and must never be credited as one
 *
 * A truncated answer is INCOMPLETE, not wrong: it is excluded from every
 * score, and this implementation excludes it the same way.
 */
import { readFileSync } from "node:fs";

/** The number the gold answer carries. */
export const goldNumber = (gold) => {
  const match = String(gold).match(/\$([\d]+(?:\.\d+)?)/);
  return match ? Number(match[1]) : NaN;
};

/**
 * Normalise the answer so that FORMATTING is not mistaken for content.
 *
 * These are the same four formatting rules the runner applies — the rules
 * are the specification, so both implementations must implement them — but
 * the code here is written separately, and the number extraction below is a
 * different algorithm entirely (a character scan, not a regex).
 */
const normaliseAnswer = (text) => String(text ?? "")
  .replace(/\{\s*,?\s*\}/g, "")                             // LaTeX grouping: 29{,}706
  .replace(/\\[,!;:> ]/g, "")                                // LaTeX spacing macros: 4\,549
  .replace(/(\d)[ \u00a0\u202f\u2009](?=\d{3}(?!\d))/g, "$1") // spaced thousands: 4 549
  .replace(/(\d),(?=\d{3}(?!\d))/g, "$1");                   // comma thousands: 29,706

/**
 * Every number in the answer, in order.
 *
 * A character scan, not a regex: walk the string, and whenever a digit is
 * found, consume the digit run and — if one follows — a fractional part.
 * This finds numbers wherever they sit, including inside markdown emphasis
 * ("**$1,904**") and LaTeX markup ("\\boxed{\\$29{,}706}").
 */
export const answerNumbers = (answer) => {
  const clean = normaliseAnswer(answer);
  const values = [];
  let index = 0;
  while (index < clean.length) {
    const char = clean[index];
    if (char >= "0" && char <= "9") {
      let end = index;
      while (end < clean.length && clean[end] >= "0" && clean[end] <= "9") end += 1;
      if (clean[end] === "." && end + 1 < clean.length && clean[end + 1] >= "0" && clean[end + 1] <= "9") {
        end += 1;
        while (end < clean.length && clean[end] >= "0" && clean[end] <= "9") end += 1;
      }
      const value = Number(clean.slice(index, end));
      if (Number.isFinite(value)) values.push(value);
      index = end;
    } else {
      index += 1;
    }
  }
  return values;
};

/** The exact number is present. */
export const semanticHit = (answer, gold) => {
  const want = goldNumber(gold);
  if (!Number.isFinite(want)) return false;
  return answerNumbers(answer).some((value) => Math.abs(value - want) < 1e-9);
};

/** Within one cent — a real rule difference, reported on its own bar. */
export const withinOneCent = (answer, gold) => {
  const want = goldNumber(gold);
  if (!Number.isFinite(want)) return false;
  return answerNumbers(answer).some((value) => Math.abs(value - want) <= 0.01 + 1e-9);
};

/** The answer names the item — which is not naming the price. */
export const namesItem = (answer, phrase) => {
  if (!phrase) return null;
  const want = String(phrase).trim().toLowerCase();
  if (!want) return null;
  // strip the LaTeX grouping and spacing noise, then look for the phrase
  const haystack = String(answer ?? "")
    .toLowerCase()
    .replace(/\{\s*,?\s*\}/g, "")
    .replace(/\\[,!;:> ]/g, "");
  return haystack.includes(want);
};

/**
 * Score one rival's column from the receipt's own rows.
 *
 * The score is over the rows the rival ANSWERED. A truncated or unreachable
 * row is excluded from the denominator too — otherwise a harness-caused
 * truncation would be silently counted as a wrong answer, which would flatter
 * RAREXT.
 *
 * @param {object} receipt  the published receipt
 * @param {string} rivalId  the model id
 * @returns {{exact:number, semantic:number, within1c:number, itemNamed:number, itemScored:number, answered:number, scored:number, truncated:number, errors:number}}
 */
export function scoreRival(receipt, rivalId) {
  const counts = { exact: 0, semantic: 0, within1c: 0, itemNamed: 0, itemScored: 0, answered: 0, scored: 0, truncated: 0, errors: 0 };
  for (const row of receipt.rows ?? []) {
    const cell = row.rivals?.[rivalId];
    if (!cell) continue;
    if (cell.truncated) { counts.truncated += 1; continue; }   // incomplete: excluded
    if (cell.error) { counts.errors += 1; continue; }           // unreachable: excluded
    counts.answered += 1;
    counts.scored += 1;
    if (cell.text === row.gold) counts.exact += 1;
    if (semanticHit(cell.text, row.gold)) counts.semantic += 1;
    if (withinOneCent(cell.text, row.gold)) counts.within1c += 1;
    const named = namesItem(cell.text, row.itemPhrase);
    if (named !== null) {
      counts.itemScored += 1;
      if (named) counts.itemNamed += 1;
    }
  }
  return counts;
}

/**
 * Re-derive a rival's STATUS from the receipt's own rows.
 *
 * The status is a published claim about the rival's REACHABILITY, and it is
 * the claim most likely to flatter RAREXT if it is wrong:
 *
 *   "blocked" says the rival answered nothing — so a rival that actually
 *     answered 35 of the 40 questions would look like a rival that answered
 *     none, and RAREXT's certified 40/40 would look better than the
 *     measurement supports.
 *
 *   "ok" says every row was answered — so it must not hide failed rows.
 *
 * The rule is derived from the rows themselves: a rival with failed rows but
 * at least one answer was REACHABLE, so it is `partial`, never `blocked`.
 *
 * @param {object} receipt  the published receipt
 * @param {string} rivalId  the model id
 * @param {object} rival    the published rival entry
 * @returns {{status:string, errors:number, answered:number, evidenceOk:boolean}}
 */
export function deriveStatus(receipt, rivalId, rival) {
  const counts = scoreRival(receipt, rivalId);
  // A blocked rival carries the provider's own words as its evidence. A block
  // with no evidence is an assertion, and an assertion is not a measurement.
  const evidenceOk = !rival?.blocked || typeof rival.blocked.evidence === "string" && rival.blocked.evidence.trim().length > 0;
  let status;
  if (rival?.blocked && counts.answered === 0) status = `blocked: ${rival.blocked.reason}`;
  else if (counts.errors > 0) status = "partial";
  else status = "ok";
  return { status, errors: counts.errors, answered: counts.answered, evidenceOk };
}

// ── run it as a script: re-score a published receipt ────────────────────────
const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const file = process.argv[2] ?? "apps/web/public/frontier-head-to-head.json";
  const receipt = JSON.parse(readFileSync(file, "utf8"));
  console.log(`RE-SCORING ${file} with the independent implementation`);
  let mismatches = 0;
  for (const rival of receipt.rivals ?? []) {
    const mine = scoreRival(receipt, rival.id);
    const published = {
      exact: rival.exact,
      semantic: rival.semantic,
      within1c: rival.within1c,
      itemNamed: rival.itemNamed,
      itemScored: rival.itemScored,
      answered: rival.answered,
      scored: rival.scored ?? rival.answered,
      truncated: rival.truncated,
      errors: rival.errors,
    };
    const diff = Object.keys(published).filter((key) => published[key] !== mine[key]);
    // and the STATUS: a rival that answered some rows was reachable, so it
    // cannot be published as blocked — and a block must carry the provider's
    // own words as its evidence, not an assertion.
    const derived = deriveStatus(receipt, rival.id, rival);
    const publishedStatus = String(rival.status ?? "");
    if (publishedStatus !== derived.status) {
      diff.push(`status: published ${publishedStatus || "(none)"} vs re-derived ${derived.status}`);
    }
    // a rival whose own rows show answers cannot be published as blocked —
    // that would hide the answers it gave and flatter RAREXT
    if (rival?.blocked && derived.answered > 0) {
      diff.push(`status: published blocked, but the rival answered ${derived.answered} row(s)`);
    }
    if (!derived.evidenceOk) diff.push("blocked evidence: published a block with no provider message");
    const mark = diff.length ? "MISMATCH" : "ok";
    if (diff.length) mismatches += 1;
    console.log(
      `  ${rival.id.padEnd(38)} ${mark}`
      + (diff.length ? ` — ${diff.map((key) => `${key}: published ${published[key]} vs re-scored ${mine[key]}`).join(", ")}` : "")
    );
  }
  console.log(mismatches === 0
    ? "[ok] every published rival column re-derives from the receipt's own raw text"
    : `[FAIL] ${mismatches} rival column(s) do not re-derive`);
  process.exit(mismatches === 0 ? 0 : 1);
}
