#!/usr/bin/env node
/**
 * formal2.test.mjs — the four additive formal shapes as a gate.
 *
 * Every shape certifies its own grammar, is verified by BOTH implementations
 * (the page's verifier and the independent second one), refuses outside its
 * fragment, and refuses a certificate whose shape was swapped under it.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const page = await import(pathToFileURL(join(REPO, "apps/web/public/entangled.js")).href);
const independent = await import(pathToFileURL(join(REPO, "tools/rank/independent-formal2-verifier.mjs")).href);

const CASES = [
  {
    prompt: "eq: x+y=4\nq: solve for integer x and y in [0, 5]\na: ",
    text: "(x, y) in {(0, 4), (1, 3), (2, 2), (3, 1), (4, 0)}",
    op: "linear2",
  },
  {
    prompt: "graph: A-B\nB-C\nC-D\nq: is there a path from A to D?\na: ",
    text: "Yes, a path from A to D exists.",
    op: "graph",
  },
  {
    prompt: "graph: A->B\nC->D\nq: is there a path from A to D?\na: ",
    text: "No path from A to D exists.",
    op: "graph",
  },
  {
    prompt: "dates: 2026-01-01..2026-01-31\nq: how many days are between the two dates?\na: ",
    text: "The two dates are 30 days apart.",
    op: "dates",
  },
  {
    prompt: "dates: 2024-02-28..2024-03-01\nq: how many days are between the two dates?\na: ",
    text: "The two dates are 2 days apart.",
    op: "dates",
  },
  {
    prompt: "set: a,b,c,d\nq: how many subsets of size 2?\na: ",
    text: "There are 6 subsets of size 2.",
    op: "combinatorics",
  },
  {
    prompt: "set: a,b,c\nq: how many subsets of size 4?\na: ",
    text: "There are 0 subsets of size 4.",
    op: "combinatorics",
  },
];

test("all four additive shapes certify, verify in both implementations, and recompute", () => {
  for (const c of CASES) {
    const cert = page.certifiedFormal2(c.prompt);
    assert.ok(cert, `refused its own grammar: ${c.prompt}`);
    assert.equal(cert.text, c.text);
    assert.equal(cert.proof.op, c.op);
    assert.equal(cert.proof.kind, c.op);
    assert.equal(page.verifyFormal2Certificate(c.prompt, cert.proof), true, `page verifier refused ${c.op}`);
    assert.equal(page.recomputeFormal2(cert.proof), c.text, `recompute disagreed for ${c.op}`);
    assert.equal(independent.independentVerifyFormal2(c.prompt, cert.proof), true,
      `independent verifier refused ${c.op}`);
  }
});

test("every shape refuses a certificate relabelled as another shape", () => {
  for (const c of CASES) {
    const cert = page.certifiedFormal2(c.prompt);
    const other = c.op === "linear2" ? "graph" : "linear2";
    const swapped = structuredClone(cert.proof);
    swapped.op = other;
    swapped.kind = other;
    assert.equal(page.verifyFormal2Certificate(c.prompt, swapped), false, `page accepted swapped ${c.op}→${other}`);
    assert.equal(independent.independentVerifyFormal2(c.prompt, swapped), false, `independent accepted swapped ${c.op}→${other}`);
  }
});

test("every shape refuses its own operands under a different prompt byte", () => {
  for (const c of CASES) {
    const cert = page.certifiedFormal2(c.prompt);
    assert.equal(page.verifyFormal2Certificate(`${c.prompt} `, cert.proof), false);
    assert.equal(independent.independentVerifyFormal2(`${c.prompt} `, cert.proof), false);
  }
});

test("a graph witness must be a real shortest path in the certificate's own edges", () => {
  const prompt = "graph: A-B\nB-C\nC-D\nq: is there a path from A to D?\na: ";
  const cert = page.certifiedFormal2(prompt);
  assert.deepEqual(cert.proof.path, ["A", "B", "C", "D"]);
  const longer = structuredClone(cert.proof);
  longer.path = ["A", "B", "C", "B", "C", "D"];
  assert.equal(page.verifyFormal2Certificate(prompt, longer), false);
  assert.equal(independent.independentVerifyFormal2(prompt, longer), false);
  const skip = structuredClone(cert.proof);
  skip.path = ["A", "D"];
  assert.equal(page.verifyFormal2Certificate(prompt, skip), false, "A-D is not an edge");
  assert.equal(independent.independentVerifyFormal2(prompt, skip), false);
});

test("malformed and out-of-fragment inputs are refused, never guessed", () => {
  for (const prompt of [
    "eq: 2x+3y=4\nq: solve for integer x in [0, 5]\na: ",
    "eq: 2x+3y=4\nq: solve for integer x and y in [0, 501]\na: ",
    "graph: A-B-C\nq: is there a path from A to C?\na: ",
    "graph: A-B\nB-C\nq: is there a path from A to Z?\na: ",
    "dates: 2026-02-30..2026-03-01\nq: how many days are between the two dates?\na: ",
    "dates: 2026-01-01..2026-01-31\nq: what weekday is the first date?\na: ",
    "set: a,a,b\nq: how many subsets of size 1?\na: ",
    "set: a,b,c\nq: how many subsets of size 2.5?\na: ",
  ]) {
    assert.equal(page.certifiedFormal2(prompt), null, `answered out of fragment: ${prompt}`);
  }
});
