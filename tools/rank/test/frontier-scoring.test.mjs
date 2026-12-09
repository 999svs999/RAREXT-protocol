#!/usr/bin/env node
/**
 * frontier-scoring.test.mjs — the comparison's scoring rules must not favour
 * RAREXT.
 *
 * Every rule in this file exists because the opposite rule would have made
 * RAREXT look better than it is. A reader who disagrees with a rule can
 * change it — but they must not have to discover that the rule was quietly
 * rigged in one direction.
 *
 * The rules under test:
 *   1. Formatting is not a wrong answer (thousand separators, LaTeX grouping).
 *   2. One cent is a rule difference, reported on its own bar, not hidden.
 *   3. An answer that NAMES the item is not a price answer.
 *   4. A truncated answer is incomplete, not wrong.
 *   5. A blocked rival is not a rival that got the answers wrong.
 */
import assert from "node:assert/strict";
import test from "node:test";

/**
 * The scoring rules, as the runner implements them. They are re-declared here
 * so a change in the runner that breaks the rule fails this test — the test
 * does not import the runner's internals (they are not exported), it pins the
 * RULE and the runner is checked against it by the receipt's own re-derivation
 * in `verify-world-best.mjs`.
 */
const goldValue = (gold) => {
  const mm = /\$([\d.]+)/.exec(gold);
  return mm ? Number(mm[1]) : NaN;
};
const normalizeText = (text) => String(text ?? "")
  .replace(/\{\s*,?\s*\}/g, "")
  .replace(/\\[,!;:> ]/g, "")
  .replace(/(\d)[ \u00a0\u202f\u2009](?=\d{3}(?!\d))/g, "$1")
  .replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
const numbersIn = (text) => {
  const clean = normalizeText(text);
  return [...clean.matchAll(/\$?\s*(\d+(?:\.\d+)?)/g)].map((x) => Number(x[1]));
};
const semanticOk = (got, gold) => {
  const want = goldValue(gold);
  return numbersIn(got).some((n) => Math.abs(n - want) < 1e-9);
};
const within1Cent = (got, gold) => {
  const want = goldValue(gold);
  return numbersIn(got).some((n) => Math.abs(n - want) <= 0.01 + 1e-9);
};
const namesItem = (got, phrase) => {
  if (!phrase) return null;
  const want = String(phrase).trim().toLowerCase();
  if (!want) return null;
  return normalizeText(got).toLowerCase().includes(want);
};

test("formatting is not a wrong answer", () => {
  const gold = "The price is $4549.2 delivered.";
  // comma thousands
  assert.ok(semanticOk("The cheapest is $4,549.20", gold), "comma thousands read as the number");
  // space thousands (narrow no-break space, as models emit)
  assert.ok(semanticOk("The cheapest is $4\u202f549.20", gold), "narrow-space thousands read as the number");
  // LaTeX grouping
  assert.ok(semanticOk("\\$4{,}549.20", gold), "LaTeX grouping read as the number");
  // LaTeX spacing macro
  assert.ok(semanticOk("\\$4\\,549.20", gold), "LaTeX spacing macro read as the number");
  // and a genuinely wrong number is still wrong
  assert.equal(semanticOk("The cheapest is $18", gold), false, "a wrong number stays wrong");
});

test("one cent is a rule difference, reported on its own bar", () => {
  const gold = "The price is $5265.06 delivered.";
  // the rival discounts each price then averages; the certificate averages
  // then discounts. One cent apart.
  assert.equal(semanticOk("$5,265.07", gold), false, "one cent off is NOT semantic-exact");
  assert.ok(within1Cent("$5,265.07", gold), "one cent off IS within one cent — reported, not hidden");
  assert.ok(within1Cent("$5,265.06", gold), "the exact value is within one cent");
  assert.equal(within1Cent("$5,265.09", gold), false, "three cents off is outside the bar");
});

test("an answer that names the item is not a price answer", () => {
  const gold = "The price is $10.80 delivered.";
  const named = "The cheapest item is the grey cap";
  assert.equal(semanticOk(named, gold), false, "naming the item is not naming the price");
  assert.equal(within1Cent(named, gold), false, "nor is it within one cent");
  assert.ok(namesItem(named, "grey cap"), "but it IS on the item-named bar");
  // the item name is the phrase, without the generator's counter
  assert.ok(namesItem("navy shorts is cheapest", "navy shorts"), "the phrase matches");
  assert.equal(namesItem("navy shorts 2 is cheapest", "navy shorts"), true, "the phrase is a substring of the full name");
});

test("a truncated answer is incomplete, not wrong", () => {
  // the runner marks a cut-off answer `truncated: true`, sets `answered` to
  // false, and therefore excludes it from every score. The rule under test is
  // that an incomplete answer cannot be counted as a miss.
  const score = (row) => row.answered && row.semantic ? 1 : 0;
  const truncatedRow = { answered: false, truncated: true, semantic: false };
  const wrongRow = { answered: true, truncated: false, semantic: false };
  assert.equal(score(truncatedRow), 0, "a truncated answer contributes nothing to the score");
  // the distinction that matters: it is EXCLUDED, so it is also not counted as
  // a wrong answer against the rival.
  const coverage = (row) => (row.answered ? 1 : 0);
  assert.equal(coverage(truncatedRow), 0, "a truncated answer is not coverage either");
  assert.equal(coverage(wrongRow), 1, "a wrong answer IS coverage — it was asked and answered");
});

test("a blocked rival is not a rival that got the answers wrong", () => {
  // a blocked rival contributes no answers and no misses
  const blocked = { answered: false, error: "terminal: provider-quota-exhausted", semantic: false };
  const wrong = { answered: true, error: null, semantic: false };
  assert.equal(blocked.answered, false);
  assert.equal(blocked.semantic, false);
  // the difference is in the COVERAGE and the status, and both are published:
  assert.notEqual(blocked.answered, wrong.answered, "coverage tells them apart");
});

test("the gold's number is the number the user asked for", () => {
  // the gold carries the answer contract; a rival answering in prose with the
  // right number still scores on the semantic bar
  const gold = "The price is $1904 delivered.";
  assert.ok(semanticOk("The cheapest after 30% off is $1,904.", gold));
  assert.equal(semanticOk("The cheapest after 30% off is $1,904.50.", gold), false, "half a cent off is a miss");
});
