#!/usr/bin/env node
/**
 * capability-rescore.test.mjs — a scoring-rule correction may re-derive the
 * score, but it may never rewrite the live evidence underneath it.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { rescoreCapabilityReceipt } from "../rescore-capability-receipts.mjs";

function fixture(kind) {
  return {
    kind,
    at: "2026-12-13T20:40:35.287Z",
    rarext: { answered: 1, correct: 1, certified: 1 },
    rivals: [{
      id: "rival",
      asked: 2,
      answered: 2,
      correct: 2,
      coverage: 1,
      blocked: false,
      rows: [
        { id: "a", family: "rate-time-distance", gold: "60", got: "The answer is 60.60", correct: true, truncated: false, error: null },
        { id: "b", family: "rate-time-distance", gold: "60", got: "30 × 2 = 60", correct: true, truncated: false, error: null },
      ],
    }],
  };
}

test("re-scoring corrects contradictory final values and preserves the raw evidence", () => {
  const before = fixture("rarext.openended-head-to-head.v1");
  const after = rescoreCapabilityReceipt(before);
  assert.equal(after.rivals[0].correct, 1, "60.60 is not 60; the derivation row stays correct");
  assert.equal(after.rivals[0].rows[0].correct, false);
  assert.equal(after.rivals[0].rows[1].correct, true);
  assert.equal(after.rivals[0].answered, 2, "a wrong answer is still an answered row");
  assert.equal(after.rivals[0].coverage, 1);
  assert.deepEqual(after.rivals[0].rows.map((r) => r.got), before.rivals[0].rows.map((r) => r.got));
  assert.equal(after.at, before.at, "the live measurement timestamp is not rewritten");
  assert.deepEqual(after.rarext, before.rarext, "RAREXT's proof column is re-run by the gate, not edited here");
});

test("truncated and unreachable rows stay out of the denominator", () => {
  const before = fixture("rarext.openended-head-to-head.v1");
  before.rivals[0].rows[0].truncated = true;
  before.rivals[0].rows[1].error = "HTTP 503";
  const after = rescoreCapabilityReceipt(before);
  assert.equal(after.rivals[0].answered, 0);
  assert.equal(after.rivals[0].correct, 0);
  assert.equal(after.rivals[0].coverage, 0);
  assert.equal(after.rivals[0].truncated, 1);
  assert.equal(after.rivals[0].errors, 1);
});
