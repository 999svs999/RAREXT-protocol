#!/usr/bin/env node
/**
 * capability-gap-probe.test.mjs — the gap map is a GATE, not a picture.
 *
 * tools/rank/capability-gap-probe.mjs asks the DEPLOYED path (the shipped
 * module, in the page's own routing order) a wide set of question shapes and
 * records, for each one, whether the system certified a correct answer,
 * refused, or certified something FALSE.
 *
 * This test makes that measurement binding, so a silent wrong answer cannot
 * come back:
 *
 *   1. NO WRONG, NO PARTIAL, NO THREW — ever. A certificate that disagrees
 *      with the probe's independent reference answer is a defect, and a
 *      defect is a failure of the build, not a curiosity.
 *   2. Every shape with a reference answer must be CERTIFIED (the answer
 *      matches) or GAP (the path refused). Those are the only two acceptable
 *      outcomes: a refusal is a named gap, a match is a verified capability.
 *   3. Every shape marked `want: null` must be REFUSED — that shape has no
 *      certified answer, so answering it at all is the defect.
 *
 * The invariant survives new capabilities: a gap that later becomes a
 * certified answer passes as CERTIFIED, because the text must equal the
 * reference. Only a WRONG answer fails.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { runProbe, summarize, SHAPES } from "../capability-gap-probe.mjs";

const results = runProbe();
const { CERTIFIED, REFUSED, WRONG, PARTIAL, GAP, THREW } = summarize(results);
const byId = new Map(results.map((r) => [r.id, r]));

test("the deployed path never certifies a false answer", () => {
  assert.deepEqual(
    WRONG.map((r) => `${r.id}: got ${JSON.stringify(r.text)} want ${JSON.stringify(r.want)}`),
    [],
    "the gap map found certified-but-wrong answers"
  );
});

test("the deployed path never certifies a narrower answer than the question asked", () => {
  assert.deepEqual(PARTIAL.map((r) => r.id), [], "the gap map found partial answers");
});

test("no shape throws", () => {
  assert.deepEqual(THREW.map((r) => `${r.id}: ${r.text}`), []);
});

test("every shape with a reference answer is CERTIFIED or GAP — never anything else", () => {
  for (const s of SHAPES) {
    const r = byId.get(s.id);
    assert.ok(r, `shape ${s.id} produced no result`);
    if (s.want === null) continue;              // a must-refuse shape: checked below
    if (s.partial) continue;                    // a narrower answer is allowed
    assert.ok(
      r.state === "CERTIFIED" || r.state === "GAP",
      `${s.id} was ${r.state} — only CERTIFIED (answer matches the reference) or GAP (refused) are acceptable`
    );
  }
});

test("every shape with no certified answer is refused", () => {
  for (const s of SHAPES) {
    if (s.want !== null) continue;
    const r = byId.get(s.id);
    assert.equal(r.state, "REFUSED", `${s.id} was answered (${JSON.stringify(r.text)}) — it has no certified answer`);
  }
});

test("the measured frontier has no named gaps left, and still refuses what it does not own", () => {
  assert.deepEqual(GAP.map((r) => r.id), [],
    "a named gap regressed back to a refusal; either add the capability or update the measured frontier honestly");
  assert.ok(REFUSED.length > 0, "the probe found no refusals at all; it would not be measuring the boundary");
});

test("the measured shadow is gone: the two-cheapest sum is not answered by the flat layer", () => {
  const r = byId.get("agg/sum-two-cheapest");
  assert.equal(r.state, "CERTIFIED");
  assert.equal(r.layer, "breadth");
  assert.equal(r.text, "The total of the two cheapest is $63 delivered.");
});

test("the measured shadow is gone: the three-cheapest sum is not answered by the flat layer", () => {
  const r = byId.get("agg/sum-three-cheapest");
  assert.equal(r.state, "CERTIFIED");
  assert.equal(r.layer, "breadth");
  assert.equal(r.text, "The total of the three cheapest is $138 delivered.");
});

test("the measured shadow is gone: the two-priciest sum is not answered by the flat layer", () => {
  const r = byId.get("agg/sum-two-priciest");
  assert.equal(r.state, "CERTIFIED");
  assert.equal(r.layer, "breadth");
  assert.equal(r.text, "The total of the two most expensive is $390 delivered.");
});

test("the composed and formal surfaces still certify their answers", () => {
  const certified = new Set(CERTIFIED.map((r) => r.id));
  for (const id of [
    "comp/total-pct-tax",
    "comp/total-4hop",
    "comp/total-pct-pct-tax",
    "comp/name-pct-tax",
    "formal/logic-tautology",
    "formal/logic-satisfiable",
    "formal/logic-contradiction",
    "formal/linear",
    "formal/linear-none",
    "formal/quadratic",
    "formal/quadratic-none",
    "formal/modular",
    "formal/modular-empty",
    "agg/name-of-cheapest",
    "agg/name-of-priciest",
    "agg/name-of-second-cheapest",
    "agg/name-of-third-cheapest",
    "agg/name-of-second-priciest",
  ]) {
    assert.ok(certified.has(id), `${id} regressed: it is no longer certified`);
  }
});

test("the named-item questions are answered with NAMES, never with prices", () => {
  for (const id of [
    "agg/name-of-cheapest",
    "agg/name-of-priciest",
    "agg/name-of-second-cheapest",
    "agg/name-of-third-cheapest",
    "agg/name-of-second-priciest",
  ]) {
    const r = byId.get(id);
    assert.equal(r.layer, "breadth", `${id} was answered by the ${r.layer} layer`);
    assert.match(r.text, /item is /, `${id} answered with a price, not a name: ${r.text}`);
  }
});

test("the shapes that were silently wrong are now REFUSED, not answered", () => {
  // Each of these was answered, with a certificate, by an answer to a
  // DIFFERENT question. A refusal is now the correct behaviour.
  for (const id of [
    "refuse/count-two-bounds",
    "refuse/mean-including-tax",
    "refuse/total-and-tax",
    "refuse/topk-including-tax",
    "refuse/tax-and-discount",
    "refuse/mean-of-cheapest",
    "refuse/second-cheapest-of-item",
    "refuse/count-vs-rank",
    "refuse/name-both-ends",
    "refuse/substring-name",
    "refuse/substring-name-diff",
  ]) {
    const r = byId.get(id);
    assert.equal(r.state, "REFUSED", `${id} was answered (${JSON.stringify(r.text)}) — it must be refused`);
  }
});

test("the six named gap-map limits are now certified, not guessed", () => {
  for (const id of [
    "gap/mean-of-three-cheapest",
    "gap/median-of-three-cheapest",
    "gap/range-of-two-cheapest",
    "gap/average-of-two-cheapest-pct",
    "formal/cubic",
    "formal/exponential",
  ]) {
    const r = byId.get(id);
    assert.equal(r.state, "CERTIFIED", `${id} was ${r.state} — the named gap did not close`);
  }
});

test("the four formal2 shapes are certified by the formal2 layer, not guessed", () => {
  for (const [id, kind] of [
    ["formal/two-vars", "linear2"],
    ["formal/graph", "graph"],
    ["formal/dates", "dates"],
    ["formal/combinatorics", "combinatorics"],
  ]) {
    const r = byId.get(id);
    assert.equal(r.state, "CERTIFIED", `${id} was ${r.state} — the shape is not certified`);
    assert.equal(r.layer, "formal2", `${id} was answered by ${r.layer}, not the formal2 layer`);
    assert.equal(r.kind, kind, `${id} certified as ${r.kind}, not ${kind}`);
  }
});

test("the probe can measure the module at any git ref, without touching the tree", async () => {
  // `--at <ref>` is what makes the campaign's "before" number reproducible
  // rather than remembered: the same shapes and the same reference answers,
  // measured against a different deployed module. The working tree must not
  // be modified by the measurement.
  //
  // The ref is PINNED to the module the campaign actually measured. It used to
  // be `HEAD`, which silently stopped meaning "before" the moment the fix
  // landed: at the fixed commit the probe certifies nothing false, and this
  // test then failed — correctly, the comparison had lost its evidence — while
  // blaming the wrong commit. docs/RESEARCH-CAPABILITY-GAP.md records the 39
  // false certificates measured at this ref.
  const BEFORE_REF = "91217c9";
  const { execFileSync } = await import("node:child_process");
  const { statSync } = await import("node:fs");
  const { dirname, join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");

  const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const shipped = join(REPO, "apps", "web", "public", "entangled.js");
  const before = statSync(shipped).mtimeMs;

  // The probe exits 1 when it finds a wrong answer — which is exactly what it
  // must do at BEFORE_REF. So a non-zero exit is the EXPECTED result here, not
  // a failure of the command; the JSON on stdout is what is asserted.
  let out = "";
  try {
    out = execFileSync(process.execPath, [
      join(REPO, "tools", "rank", "capability-gap-probe.mjs"), "--at", BEFORE_REF, "--json",
    ], { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) {
    out = e.stdout ?? "";
    if (!out.trim()) throw e;
  }
  const j = JSON.parse(out);

  assert.equal(j.shapes, SHAPES.length, "the --at run measured a different number of shapes");
  assert.equal(statSync(shipped).mtimeMs, before, "the --at run modified the working tree");

  // The point of the campaign: the OLD module certified false answers on these
  // very shapes, and the CURRENT one does not. If this ever reads 0 wrong at
  // BEFORE_REF, the "before" measurement is no longer evidence of anything.
  assert.equal(j.wrong, 39, `the module at ${BEFORE_REF} must still certify the 39 documented false answers`);
  assert.equal(WRONG.length, 0, "the current module must certify nothing false");
  assert.ok(j.certified < CERTIFIED.length, `the module at ${BEFORE_REF} certified at least as much as the current one — the campaign's growth is not measured`);
});
