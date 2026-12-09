#!/usr/bin/env node
/**
 * independent-frontier-scorer.test.mjs — the second scorer must agree with
 * the first, and must agree on the RIVALS' numbers.
 *
 * Two implementations that agree are evidence. One implementation that agrees
 * with itself is a tautology. These tests pin the agreement on the real
 * published receipt, and pin the cases where the two would be tempted to
 * disagree.
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  answerNumbers,
  goldNumber,
  semanticHit,
  withinOneCent,
  namesItem,
  scoreRival,
  deriveStatus,
} from "../independent-frontier-scorer.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const RECEIPT = join(REPO, "tools", "rank", "frontier-head-to-head.json");

test("the gold's number is read from the answer contract", () => {
  assert.equal(goldNumber("The price is $1904 delivered."), 1904);
  assert.equal(goldNumber("The price is $4549.2 delivered."), 4549.2);
  assert.ok(Number.isNaN(goldNumber("no number here")));
});

test("formatting is not content: separators, spaces and LaTeX are normalised", () => {
  // comma thousands
  assert.deepEqual(answerNumbers("The cheapest is $1,904."), [1904]);
  // narrow-space thousands
  assert.deepEqual(answerNumbers("The cheapest is $1\u202f904."), [1904]);
  // LaTeX grouping
  assert.deepEqual(answerNumbers("\\boxed{\\$29{,}706}"), [29706]);
  // LaTeX spacing macro
  assert.deepEqual(answerNumbers("\\$4\\,549.20"), [4549.2]);
  // markdown emphasis around the number
  assert.deepEqual(answerNumbers("costing **$2,941.40**"), [2941.4]);
  // a decimal with two places
  assert.deepEqual(answerNumbers("$5,265.06"), [5265.06]);
});

test("the semantic bar accepts formatting and rejects a different number", () => {
  const gold = "The price is $1904 delivered.";
  assert.ok(semanticHit("costing **$1,904**", gold));
  assert.ok(semanticHit("$1 904", gold));
  assert.equal(semanticHit("costing $1,905", gold), false);
});

test("one cent is its own bar, not the semantic bar", () => {
  const gold = "The price is $5265.06 delivered.";
  assert.equal(semanticHit("$5,265.07", gold), false, "one cent off is not semantic");
  assert.ok(withinOneCent("$5,265.07", gold), "one cent off is within one cent");
  assert.equal(withinOneCent("$5,265.09", gold), false, "three cents off is outside");
});

test("naming the item is not naming the price", () => {
  const gold = "The price is $10.80 delivered.";
  const named = "The cheapest item is the grey cap";
  assert.equal(semanticHit(named, gold), false);
  assert.equal(withinOneCent(named, gold), false);
  assert.equal(namesItem(named, "grey cap"), true);
  assert.equal(namesItem("navy shorts 2 is cheapest", "navy shorts"), true);
  assert.equal(namesItem("nothing relevant", "grey cap"), false);
  assert.equal(namesItem("anything", null), null, "no phrase, no bar");
});

test("the second scorer re-derives every published rival column", () => {
  if (!existsSync(RECEIPT)) {
    assert.ok(true, "no receipt to re-score");
    return;
  }
  const receipt = JSON.parse(readFileSync(RECEIPT, "utf8"));
  for (const rival of receipt.rivals) {
    const mine = scoreRival(receipt, rival.id);
    for (const key of ["exact", "semantic", "within1c", "itemNamed", "itemScored", "answered", "truncated", "errors"]) {
      assert.equal(mine[key], rival[key], `${rival.id}.${key}: re-scored ${mine[key]} vs published ${rival[key]}`);
    }
    // the denominator is the rows the rival answered
    assert.equal(mine.scored, rival.scored ?? rival.answered, `${rival.id}.scored`);
  }
});

test("a truncated answer is excluded from every score, not counted as a miss", () => {
  const receipt = {
    rows: [
      { gold: "The price is $10 delivered.", itemPhrase: "grey cap", rivals: { m: { text: "The price is $10 delivered.", error: null, truncated: false } } },
      { gold: "The price is $20 delivered.", itemPhrase: "navy cap", rivals: { m: { text: "The price is $20 deliv", error: null, truncated: true } } },
      { gold: "The price is $30 delivered.", itemPhrase: "red cap", rivals: { m: { text: "", error: "terminal: blocked", truncated: false } } },
    ],
  };
  const counts = scoreRival(receipt, "m");
  assert.equal(counts.answered, 1, "only the complete answer is coverage");
  assert.equal(counts.scored, 1, "the denominator is the rows answered");
  assert.equal(counts.semantic, 1, "the truncated and blocked rows contribute nothing");
  assert.equal(counts.truncated, 1);
  assert.equal(counts.errors, 1);
});

test("the status is re-derived: a rival that answered some rows cannot be published as blocked", () => {
  // The status is a published claim about the rival's REACHABILITY, and it is
  // the claim most likely to flatter RAREXT if it is wrong. MEASURED: a live
  // run had a rival answer 35 of the 40 questions and the runner published it
  // as "BLOCKED" — because an unrecognised provider window had eaten the
  // attempt budget. That made a rival that answered most of the questions
  // look like one that answered none.
  const answered = {
    rows: [
      { gold: "$10", itemPhrase: "a", rivals: { m: { text: "$10", error: null, truncated: false } } },
      { gold: "$20", itemPhrase: "b", rivals: { m: { text: "$20", error: null, truncated: false } } },
      { gold: "$30", itemPhrase: "c", rivals: { m: { text: "", error: "terminal: window-wait-budget-exceeded", truncated: false } } },
    ],
  };
  const derived = deriveStatus(answered, "m", { status: "blocked: request-failed-after-5-attempts", blocked: { reason: "request-failed-after-5-attempts", evidence: "TPD window 200000/200000 used" } });
  assert.equal(derived.answered, 2, "the rival answered two rows");
  assert.equal(derived.errors, 1, "and one row failed");
  // with a `blocked` field the derivation follows it, but the block must
  // carry the provider's own words
  assert.equal(derived.evidenceOk, true);

  // and without one, a rival with failed rows but answers is `partial`
  const partial = deriveStatus(answered, "m", { status: "ok" });
  assert.equal(partial.status, "partial", "it was reachable, so it is not blocked");
  assert.equal(partial.answered, 2);

  // a block with no provider message is an assertion, not a measurement
  const bare = deriveStatus(answered, "m", { status: "blocked: credentials-rejected", blocked: { reason: "credentials-rejected", evidence: "" } });
  assert.equal(bare.evidenceOk, false, "a block with no evidence fails");
});

test("a truncated answer that already contained the right number is still excluded", () => {
  // The answer was cut off, so the model never finished its reasoning — the
  // number being present is not evidence it concluded correctly. Excluding it
  // is the conservative choice: it neither credits nor penalises the rival.
  const receipt = {
    rows: [
      { gold: "The price is $312.75 delivered.", itemPhrase: "grey cap", rivals: { m: { text: "…the difference is $312.75, usually", error: null, truncated: true } } },
    ],
  };
  const counts = scoreRival(receipt, "m");
  assert.equal(counts.answered, 0, "a cut-off answer is not coverage");
  assert.equal(counts.scored, 0, "nor is it in the denominator");
  assert.equal(counts.semantic, 0, "and it is not credited as a hit");
  assert.equal(counts.truncated, 1, "it is reported as truncated");
});
