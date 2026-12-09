#!/usr/bin/env node
/**
 * frontier-rules.mjs — the runner's OWN scoring rules, in one place.
 *
 * WHY A SEPARATE FILE
 *
 * Two things need these rules: the live comparison (which scores a rival's
 * answer as it arrives) and the re-scoring of a receipt (which re-derives a
 * receipt's published columns from its own raw rows). If the two had separate
 * copies of the rules, they would be two measuring sticks — and the receipt
 * could pass its own re-derivation while disagreeing with the run that
 * produced it.
 *
 * So the rules live here, and both callers import them.
 *
 * This is the FIRST implementation. `tools/rank/independent-frontier-scorer.mjs`
 * is a deliberately DIFFERENT second implementation of the same rules, and
 * the two must agree — two implementations that agree are evidence; one
 * implementation that agrees with itself is a tautology.
 */

/**
 * The gold's number is the answer a user asked for.
 *
 * @param {string} gold  the answer contract, e.g. "The price is $1904 delivered."
 * @returns {number} the number, or NaN when there is none
 */
export const goldValue = (gold) => {
  const mm = /\$([\d.]+)/.exec(gold);
  return mm ? Number(mm[1]) : NaN;
};

/**
 * Normalize an answer's FORMATTING away.
 *
 * Formatting is not a wrong answer. Thousand separators (comma, space, narrow
 * no-break space), LaTeX grouping ("29{,}706") and LaTeX spacing macros are
 * formatting; only the digits are content. A rival that writes "$4 549.20" or
 * "$29{,}706" gave the right number and is scored as right — refusing to
 * read it would flatter RAREXT, which is the one direction this comparison
 * must never err in.
 */
export const normalizeText = (text) => String(text ?? "")
  .replace(/\{\s*,?\s*\}/g, "")                         // LaTeX grouping: 29{,}706
  .replace(/\\[,!;:> ]/g, "")                            // LaTeX spacing macros
  .replace(/(\d)[ \u00a0\u202f\u2009](?=\d{3}(?!\d))/g, "$1") // spaced thousands: 4 549.20
  .replace(/(\d),(?=\d{3}(?!\d))/g, "$1");               // comma thousands: 29,706

/** Every number in an answer, after formatting normalization. */
export const numbersIn = (text) => {
  const clean = normalizeText(text);
  return [...clean.matchAll(/\$?\s*(\d+(?:\.\d+)?)/g)].map((x) => Number(x[1]));
};

/** The answer states the gold's number exactly. */
export const semanticOk = (got, gold) => {
  const want = goldValue(gold);
  return numbersIn(got).some((n) => Math.abs(n - want) < 1e-9);
};

/** The answer is within one cent of the gold — a real rule difference, on its own bar. */
export const within1Cent = (got, gold) => {
  const want = goldValue(gold);
  return numbersIn(got).some((n) => Math.abs(n - want) <= 0.01 + 1e-9);
};

/**
 * The answer names the item — which is NOT naming the price.
 *
 * The item's phrase is the ledger name without the generator's counter, so
 * "navy shorts" is what a rival writes for "navy shorts 2".
 *
 * @returns {boolean|null} null when there is no phrase to name
 */
export const namesItem = (got, phrase) => {
  if (!phrase) return null;
  const want = String(phrase).trim().toLowerCase();
  if (!want) return null;
  return normalizeText(got).toLowerCase().includes(want);
};
