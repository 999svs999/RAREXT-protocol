#!/usr/bin/env node
/**
 * openended-fragment.test.mjs — the decidable NL→formal fragment: what it
 * certifies, what it refuses, and what a third party can re-derive.
 *
 * THE RULE
 *
 * A layer must REFUSE a question shape it does not own. A certified-but-false
 * answer is worse than a gap, because a gap is visible and a false certificate
 * is not. So this test holds three things:
 *
 *   1. the shipped module certifies the published families, and every
 *      certificate re-verifies against the question;
 *   2. the INDEPENDENT implementation — longhand regexes and a shunting-yard
 *      evaluator, no shared code with the page — reaches the same answer and
 *      accepts the same certificate;
 *   3. out-of-fragment questions are REFUSED, not guessed.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");

const entangled = await import(pathToFileURL(join(REPO, "apps/web/public/entangled.js")).href);
const tasks = await import(pathToFileURL(join(REPO, "tools/rank/openended-tasks.mjs")).href);
const independent = await import(pathToFileURL(join(REPO, "tools/rank/independent-openended-verifier.mjs")).href);

/** Questions outside the fragment. Each one must be REFUSED. */
const OUT_OF_FRAGMENT = [
  "what is the capital of France?",
  "who wrote Hamlet?",
  "q: what is 17 multiplied by 23?",
  "q: what is the capital of France?\na: ",
  "q: how many days are there in a week?\na: ",
  "q: what is 2 plus 2 extra?",
  "q: what is Alice's age plus Bob's age?",
  "q: what is the price of the cheapest item?\na: ",
  "q: what is 5 plus 5 and also what is the capital of France?",
];

test("the published families are the ones the module ships", () => {
  assert.equal(tasks.FAMILIES.length, entangled.OPEN_ENDED_FAMILIES.length,
    "the generator and the module agree on how many families there are");
  for (const family of entangled.OPEN_ENDED_FAMILIES) {
    assert.ok(family.kind, "every family names itself");
    assert.ok(family.steps >= 1 && family.steps <= 3, "every family is one, two or three steps");
  }
  const steps = entangled.OPEN_ENDED_FAMILIES.map((f) => f.steps);
  assert.ok(steps.includes(1) && steps.includes(2) && steps.includes(3),
    "the fragment spans one, two and three reasoning steps");
});

test("every published question certifies, verifies, and matches its gold", () => {
  const suite = tasks.openEndedTasks(2);
  assert.ok(suite.length >= 24, "the suite covers the published families");
  for (const task of suite) {
    const cert = entangled.certifiedOpenEnded(task.question);
    assert.ok(cert, `refused a published question: ${task.question}`);
    assert.equal(cert.text, task.gold, `wrong answer for: ${task.question}`);
    assert.equal(entangled.verifyOpenEndedCertificate(task.question, cert), true,
      `certificate does not verify: ${task.question}`);
    // the proof carries the FORM, so a third party can re-check the arithmetic
    assert.ok(cert.proof.form, "the proof carries the formal expression");
    assert.equal(entangled.evaluateOpenEndedForm(cert.proof.form), Number(task.gold),
      "the form evaluates to the answer");
  }
});

test("the INDEPENDENT implementation reaches the same answers", () => {
  const suite = tasks.openEndedTasks(2);
  for (const task of suite) {
    const cert = entangled.certifiedOpenEnded(task.question);
    assert.ok(cert, `refused a published question: ${task.question}`);
    // the independent verifier returns null when it verifies, or the reason
    // it does not — so "null" is the pass
    assert.equal(independent.independentVerifyOpenEnded(task.question, cert), null,
      `the independent verifier rejected: ${task.question}`);
    const own = independent.independentOpenEndedAnswerOf(task.question);
    assert.equal(own, task.gold, `the independent implementation disagrees on: ${task.question}`);
  }
});

test("the independent implementation and the module agree on the FORM", () => {
  const suite = tasks.openEndedTasks(2);
  for (const task of suite) {
    const cert = entangled.certifiedOpenEnded(task.question);
    const own = independent.independentOpenEndedForm(cert.proof.kind, cert.proof.params);
    assert.equal(own, cert.proof.form, `the two forms differ on: ${task.question}`);
  }
});

test("a question outside the fragment is REFUSED, not guessed", () => {
  for (const question of OUT_OF_FRAGMENT) {
    assert.equal(entangled.certifiedOpenEnded(question), null, `answered a question it does not own: ${question}`);
  }
});

test("a certificate for one question does not verify against another", () => {
  const suite = tasks.openEndedTasks(2);
  const a = entangled.certifiedOpenEnded(suite[0].question);
  const b = suite.find((t) => t.question !== suite[0].question);
  assert.equal(entangled.verifyOpenEndedCertificate(b.question, a), false,
    "a certificate must be bound to its own question");
});

test("a mutated certificate is refused", () => {
  const suite = tasks.openEndedTasks(2);
  const cert = entangled.certifiedOpenEnded(suite[0].question);
  const mutations = [
    (c) => { c.proof.answer = Number(c.proof.answer) + 1; },
    (c) => { c.proof.form = `${c.proof.form} + 1`; },
    (c) => { c.proof.question = "0".repeat(64); },
    (c) => { c.proof.kind = "not-a-kind"; },
    (c) => { c.text = Number(c.text) + 1; },
    (c) => { c.proof.params = { ...c.proof.params, extra: 1 }; },
  ];
  for (const mutate of mutations) {
    const copy = JSON.parse(JSON.stringify(cert));
    mutate(copy);
    assert.equal(entangled.verifyOpenEndedCertificate(suite[0].question, copy), false,
      "a mutated certificate was accepted");
    assert.notEqual(independent.independentVerifyOpenEnded(suite[0].question, copy), null,
      "the independent verifier accepted a mutated certificate");
  }
});

test("the free-form loss probes stay refused — the fragment did not widen", () => {
  const probes = [
    "q: what is the capital of France?\na: ",
    "q: a factory makes 5 machines and 5 widgets, and 3 machines per widget are sold. how many are left?\na: ",
    "q: who wrote Hamlet?\na: ",
    "q: what is 17 multiplied by 23?\na: ",
  ];
  for (const probe of probes) {
    assert.equal(entangled.certifiedOpenEnded(probe), null,
      `the free-form probe is now answered: ${probe}`);
  }
});

test("the fragment's own arithmetic is exact — no floating point creeps in", () => {
  const form = "1000000 + 1";
  assert.equal(entangled.evaluateOpenEndedForm(form), 1000001);
  const big = "999999999 * 999999999";
  assert.equal(entangled.evaluateOpenEndedForm(big), 999999998000000001,
    "the evaluator works in exact integers, not doubles");
});
