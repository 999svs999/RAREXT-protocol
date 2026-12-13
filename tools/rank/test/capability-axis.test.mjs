#!/usr/bin/env node
/**
 * capability-axis.test.mjs — the three capability axes are DERIVED, and the
 * derivation is the same one the page, the scorecard and the gates use.
 *
 * WHY A TEST FOR A DERIVATION
 *
 * The context, multimodal and open-ended-reasoning rows are the ones that used
 * to be losses. A verdict written into a source file is a claim; a verdict
 * computed from a published receipt is a measurement. This test holds the
 * measurement to three properties:
 *
 *   1. the RULE is strict — a tie is a tie, never printed as a win on one
 *      surface;
 *   2. the DENOMINATOR is the rows a rival answered, so a harness-caused
 *      truncation is never counted as a rival's miss;
 *   3. the page, the node wrapper and the gate read the SAME module, so they
 *      cannot drift apart.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");

const view = await import(pathToFileURL(join(REPO, "apps/web/public/capability-axis-view.js")).href);
const node = await import(pathToFileURL(join(REPO, "tools/rank/axis-verdicts.mjs")).href);

const {
  reachableRivals,
  bestRival,
  multimodalAxis,
  openEndedAxis,
  contextAxis,
  capabilityAxes,
  mergeAxes,
  totalsFor,
  verdictFor,
} = view;

/** A receipt shape with one rival, for the rule tests. */
const receiptWith = (rarext, rivals) => ({
  rarext: { answered: 24, correct: rarext, asked: 24, certified: 24, verified: 24, independentlyVerified: 24 },
  families: ["f1", "f2"],
  rivals,
});

test("a rival that answered is reachable; a blocked one is not", () => {
  const receipt = receiptWith(24, [
    { id: "a", label: "a", answered: 10, correct: 10, blocked: false },
    { id: "b", label: "b", answered: 0, correct: 0, blocked: true, blockReason: "HTTP 429" },
    { id: "c", label: "c", answered: 4, correct: 1, blocked: false },
  ]);
  assert.deepEqual(reachableRivals(receipt).map((r) => r.id), ["a", "c"],
    "a blocked rival is excluded; a rival that answered a single row is not");
});

test("the best rival is the one with the best share OF THE ROWS IT ANSWERED", () => {
  const receipt = receiptWith(24, [
    { id: "wide", label: "wide", answered: 24, correct: 12, blocked: false }, // 50%
    { id: "narrow", label: "narrow", answered: 4, correct: 4, blocked: false }, // 100%
  ]);
  assert.equal(bestRival(receipt).id, "narrow",
    "the denominator is the rows answered, not the rows asked — a rival that answered 4 of 24 perfectly beats one that answered 12 of 24");
});

test("strictly better is a WIN, strictly worse is a LOSS, equal is a TIE", () => {
  const win = multimodalAxis(receiptWith(24, [
    { id: "a", label: "a", answered: 24, correct: 12, blocked: false }, // 50%
  ]));
  assert.equal(win.verdict, "win");

  const loss = multimodalAxis(receiptWith(12, [
    { id: "a", label: "a", answered: 24, correct: 24, blocked: false }, // 100%
  ]));
  assert.equal(loss.verdict, "loss");

  const tie = multimodalAxis(receiptWith(24, [
    { id: "a", label: "a", answered: 24, correct: 24, blocked: false }, // 100%
  ]));
  assert.equal(tie.verdict, "tie", "a tie is a tie — never a win on one surface");
  assert.match(tie.rank, /tied/i);
});

test("no reachable rival means UNMEASURED, and the axis stays a loss", () => {
  const axis = multimodalAxis(receiptWith(24, [
    { id: "a", label: "a", answered: 0, correct: 0, blocked: true, blockReason: "HTTP 429" },
  ]));
  assert.equal(axis.verdict, "loss");
  assert.match(axis.note, /no vision rival was reachable/i);
});

test("a missing receipt is a loss with the command that would produce it", () => {
  const axis = openEndedAxis(null);
  assert.equal(axis.verdict, "loss");
  assert.match(axis.note, /eval-openended-head-to-head\.mjs/);
});

test("the notes name what is NOT claimed", () => {
  const receipt = receiptWith(24, [{ id: "a", label: "a", answered: 24, correct: 24, blocked: false }]);
  const mm = multimodalAxis(receipt);
  assert.match(mm.note, /NOT claimed/i);
  assert.match(mm.note, /captioning/i);
  assert.match(mm.note, /audio and video/i);
  assert.match(mm.note, /no vision tower/i, "the model still has no tower — the row is earned by the page's decoder");

  const oe = openEndedAxis(receipt);
  assert.match(oe.note, /NOT claimed/i);
  assert.match(oe.note, /free-form knowledge/i);
});

test("the context axis is always a loss, and says why", () => {
  const axis = contextAxis({
    rows: 10000, chars: 227720, exactOk: true,
    modelContextLength: 512, modelPromptTokens: 512, modelTruncated: true,
  });
  assert.equal(axis.verdict, "loss");
  assert.match(axis.note, /free-form text/i);
  assert.match(axis.rarext, /10,000 rows/);
  assert.match(axis.rarext, /227,720 chars/);
});

test("the derived rows REPLACE the typed ones, matched on id, and never shrink the table", () => {
  const base = [
    { id: "ledger-accuracy", verdict: "tie" },
    { id: "context", verdict: "loss" },
    { id: "multimodal", verdict: "loss" },
    { id: "open-ended-reasoning", verdict: "loss" },
  ];
  const capability = [
    contextAxis({ rows: 10, chars: 20, modelContextLength: 512 }),
    multimodalAxis(receiptWith(24, [{ id: "a", label: "a", answered: 24, correct: 12, blocked: false }])),
    openEndedAxis(receiptWith(24, [{ id: "a", label: "a", answered: 24, correct: 24, blocked: false }])),
  ];
  const merged = mergeAxes(base, capability);
  assert.equal(merged.length, 4, "the table is never short");
  assert.equal(merged.find((a) => a.id === "multimodal").verdict, "win", "the typed loss is replaced by the derived win");
  assert.equal(merged.find((a) => a.id === "open-ended-reasoning").verdict, "tie");
  assert.equal(merged.find((a) => a.id === "ledger-accuracy").verdict, "tie", "the other rows are untouched");

  const appended = mergeAxes([{ id: "ledger-accuracy", verdict: "tie" }], capability);
  assert.equal(appended.length, 4, "a derived row with no base row is appended, not dropped");
});

test("the totals count wins, ties and losses", () => {
  const t = totalsFor([
    { verdict: "win" }, { verdict: "win" }, { verdict: "tie" }, { verdict: "loss" },
  ]);
  assert.deepEqual(t, { axes: 4, wins: 2, ties: 1, losses: 1 });
  assert.match(verdictFor(t), /^2\/4 axes won, 1 tied, 1 lost/);
});

test("the node wrapper re-exports the PUBLISHED module, not a second copy", () => {
  assert.equal(node.multimodalAxis, view.multimodalAxis, "one implementation, two callers");
  assert.equal(node.openEndedAxis, view.openEndedAxis);
  assert.equal(node.mergeAxes, view.mergeAxes);
  assert.equal(node.totalsFor, view.totalsFor);
});

test("the node wrapper and the page read the SAME published receipts", () => {
  const { multimodal, openEnded } = node.liveReceipts();
  const mm = JSON.parse(readFileSync(join(REPO, "apps/web/public/multimodal-head-to-head.json"), "utf8"));
  const oe = JSON.parse(readFileSync(join(REPO, "apps/web/public/openended-head-to-head.json"), "utf8"));
  assert.deepEqual(multimodal, mm);
  assert.deepEqual(openEnded, oe);
});

test("the rank page imports the published derivation, and the gate imports the wrapper", () => {
  const page = readFileSync(join(REPO, "apps/web/public/rank.html"), "utf8");
  assert.match(page, /from "\.\/capability-axis-view\.js"/, "the page renders the derivation, not a typed table");

  const gate = readFileSync(join(REPO, "tools/rank/verify-world-best.mjs"), "utf8");
  assert.match(gate, /axis-verdicts\.mjs/, "the gate reads the wrapper");
  assert.match(gate, /9 won \/ 2 tied \/ 1 lost/, "the gate asserts the derived totals");

  const asi = readFileSync(join(REPO, "tools/rank/verify-asi-claim.mjs"), "utf8");
  assert.match(asi, /axis-verdicts\.mjs/, "the ASI gate reads the same wrapper");

  const card = readFileSync(join(REPO, "tools/rank/scorecard.mjs"), "utf8");
  assert.match(card, /axis-verdicts\.mjs/, "the scorecard generator reads the same wrapper");
});

test("the published receipts produce the published totals: 9 won / 2 tied / 1 lost", () => {
  const card = JSON.parse(readFileSync(join(REPO, "bench/top100-scorecard.json"), "utf8"));
  const table = node.derivedAxisTable(card.axes, card.runtime.deployedContext);
  assert.deepEqual(table.totals, { axes: 12, wins: 9, ties: 2, losses: 1 });
  assert.deepEqual(table.axes.filter((a) => a.verdict === "loss").map((a) => a.id), ["context"]);
  assert.deepEqual(table.axes.filter((a) => a.verdict === "tie").map((a) => a.id).sort(), ["ledger-accuracy", "open-ended-reasoning"]);
});
