#!/usr/bin/env node
/**
 * frontier-rescore.test.mjs — the receipt's DERIVED fields must re-derive
 * from its own raw rows, and the re-derivation must REFUSE to touch a
 * measured value.
 *
 * WHY
 *
 * A receipt holds a measurement (the rivals' raw answers) and a set of
 * numbers derived from it (the scores, the denominator, the status). The
 * numbers are what the page publishes. Two things must hold:
 *
 *   1. the numbers re-derive from the raw answers — otherwise a receipt
 *      could claim a rival answered 30/40 when its own text supports 34/40;
 *
 *   2. the re-derivation can only ADD a missing derived field — it must
 *      never change a measured value, or weaken a claim, to make a gate
 *      pass. A receipt that disagrees with its own raw text is REFUSED.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { rescoreReceipt } from "../frontier-rescore.mjs";

/** A receipt shaped like the published one: one reachable rival, one blocked. */
const makeReceipt = () => ({
  n: 4,
  plans: 4,
  rarext: { certified: { exact: 4, semantic: 4, within1c: 4, certified: 4 } },
  rivals: [
    {
      id: "m/one",
      label: "one @ provider",
      status: "partial",
      blocked: null,
      n: 4,
      answered: 2,
      coverage: "2/4",
      exact: 1,
      semantic: 1,
      within1c: 1,
      itemNamed: 1,
      itemScored: 2,
      certified: 0,
      errors: 1,
      truncated: 1,
      maxTokens: 1024,
    },
    {
      id: "m/two",
      label: "two @ provider",
      status: "blocked: credentials-rejected",
      blocked: { reason: "credentials-rejected", evidence: "HTTP 403: invalid key" },
      n: 4,
      answered: 0,
      coverage: "0/4",
      exact: 0,
      semantic: 0,
      within1c: 0,
      itemNamed: 0,
      itemScored: 0,
      certified: 0,
      errors: 4,
      truncated: 0,
      maxTokens: 1024,
    },
  ],
  rows: [
    {
      plan: "p1",
      prompt: "q1",
      gold: "The price is $10 delivered.",
      itemPhrase: "grey cap",
      rivals: {
        "m/one": { text: "The price is $10 delivered.", error: null, answered: true, truncated: false, usage: null, exact: true, semantic: true, within1c: true, itemNamed: true, certificateAccepted: false },
        "m/two": { text: "", error: "not attempted: credentials-rejected", answered: false, truncated: false, usage: null, exact: false, semantic: false, within1c: false, itemNamed: null, certificateAccepted: false },
      },
    },
    {
      plan: "p2",
      prompt: "q2",
      gold: "The price is $20 delivered.",
      itemPhrase: "navy cap",
      rivals: {
        "m/one": { text: "the navy cap, $21", error: null, answered: true, truncated: false, usage: null, exact: false, semantic: false, within1c: false, itemNamed: true, certificateAccepted: false },
        "m/two": { text: "", error: "not attempted: credentials-rejected", answered: false, truncated: false, usage: null, exact: false, semantic: false, within1c: false, itemNamed: null, certificateAccepted: false },
      },
    },
    {
      plan: "p3",
      prompt: "q3",
      gold: "The price is $30 delivered.",
      itemPhrase: "red cap",
      rivals: {
        "m/one": { text: "The price is $30 deliv", error: null, answered: false, truncated: true, usage: null, exact: false, semantic: false, within1c: false, itemNamed: null, certificateAccepted: false },
        "m/two": { text: "", error: "not attempted: credentials-rejected", answered: false, truncated: false, usage: null, exact: false, semantic: false, within1c: false, itemNamed: null, certificateAccepted: false },
      },
    },
    {
      plan: "p4",
      prompt: "q4",
      gold: "The price is $40 delivered.",
      itemPhrase: "blue cap",
      rivals: {
        "m/one": { text: "", error: "terminal: window-wait-budget-exceeded", answered: false, truncated: false, usage: null, exact: false, semantic: false, within1c: false, itemNamed: null, certificateAccepted: false },
        "m/two": { text: "", error: "not attempted: credentials-rejected", answered: false, truncated: false, usage: null, exact: false, semantic: false, within1c: false, itemNamed: null, certificateAccepted: false },
      },
    },
  ],
});

test("a missing denominator is derived from the rows", () => {
  const receipt = makeReceipt();
  delete receipt.rivals[0].scored;
  const { receipt: out, changes, refusals } = rescoreReceipt(receipt);
  assert.equal(refusals.length, 0, "nothing to refuse");
  assert.equal(out.rivals[0].scored, 2, "the denominator is the rows answered");
  assert.ok(changes.some((c) => c.includes("m/one.scored")), "the change is printed");
});

test("a measured value that disagrees with the rows is REFUSED", () => {
  // The receipt claims 2 semantic; its own text supports 1. A re-derivation
  // that "fixed" this would be changing a measurement to make a gate pass.
  const receipt = makeReceipt();
  receipt.rivals[0].semantic = 2;
  const { refusals } = rescoreReceipt(receipt);
  assert.equal(refusals.length, 1);
  assert.match(refusals[0], /m\/one\.semantic: receipt says 2, re-derivation says 1/);
});

test("a rival that answered some rows cannot be published as blocked", () => {
  // MEASURED: a live run published a rival that had answered 35 of the 40
  // questions as BLOCKED. The rows are the measurement; the label must not
  // contradict them.
  const receipt = makeReceipt();
  receipt.rivals[0].status = "blocked: request-failed-after-5-attempts";
  receipt.rivals[0].blocked = { reason: "request-failed-after-5-attempts", evidence: "TPD window 200000/200000 used" };
  const { refusals } = rescoreReceipt(receipt);
  assert.ok(refusals.some((r) => /answered 2 row\(s\)/.test(r)), "the contradiction is caught");
});

test("a rival with failed rows but answers is `partial`, never `blocked`", () => {
  const receipt = makeReceipt();
  receipt.rivals[0].status = "ok";
  const { receipt: out } = rescoreReceipt(receipt);
  assert.equal(out.rivals[0].status, "partial");
});

test("a blocked rival with no answers keeps its block, and needs evidence", () => {
  const receipt = makeReceipt();
  const { receipt: out, refusals } = rescoreReceipt(receipt);
  assert.equal(refusals.length, 0);
  assert.equal(out.rivals[1].status, "blocked: credentials-rejected");
  assert.equal(out.rivals[1].scored, 0);

  // a block with no provider message is an assertion, not a measurement
  receipt.rivals[1].blocked.evidence = "";
  const again = rescoreReceipt(receipt);
  assert.ok(again.refusals.some((r) => /no provider message/.test(r)));
});

test("the re-derivation never changes a measured value", () => {
  const MEASURED = ["answered", "exact", "semantic", "within1c", "itemNamed", "itemScored", "certified", "errors", "truncated"];
  const before = makeReceipt().rivals[0];
  const receipt = makeReceipt();
  delete receipt.rivals[0].scored;
  rescoreReceipt(receipt);
  const after = receipt.rivals[0];
  for (const key of MEASURED) {
    assert.equal(after[key], before[key], `${key} was not changed`);
  }
  assert.equal(after.scored, 2, "only the absent derived field was added");
});
