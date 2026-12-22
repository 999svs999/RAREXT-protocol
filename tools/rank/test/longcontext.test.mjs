#!/usr/bin/env node
/**
 * longcontext.test.mjs — long documents, exact answers, hard refusal boundary.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const page = await import(pathToFileURL(join(REPO, "apps/web/public/entangled.js")).href);
const generator = await import(pathToFileURL(join(REPO, "tools/rank/longcontext-tasks.mjs")).href);
const independent = await import(pathToFileURL(join(REPO, "tools/rank/independent-longcontext-verifier.mjs")).href);

test("every published family certifies and independently re-verifies", () => {
  const tasks = generator.longContextTasks(2);
  assert.equal(tasks.length, generator.FAMILIES.length * 2);
  for (const task of tasks) {
    const cert = page.certifiedLongContext(task.prompt);
    assert.ok(cert, `refused its own question: ${task.id}`);
    assert.equal(cert.text, task.gold, `wrong answer: ${task.id}`);
    assert.equal(page.verifyLongContextCertificate(task.prompt, cert), true);
    assert.equal(independent.independentVerifyLongContext(task.prompt, cert), null,
      `independent verifier refused: ${task.id}`);
    assert.equal(generator.longContextAnswerOk(cert.text, task.gold, task.contract), true);
  }
});

test("a 10,000-sentence proof commits to every line and can answer at the end", () => {
  const tasks = generator.longContextScaleTasks();
  assert.equal(tasks.length, 7);
  for (const task of tasks) {
    const cert = page.certifiedLongContext(task.prompt);
    assert.ok(cert, `refused the scale question: ${task.id}`);
    assert.equal(cert.proof.lines, 10000);
    assert.equal(cert.proof.chars, 307293);
    assert.equal(cert.text, task.gold);
    assert.equal(independent.independentVerifyLongContext(task.prompt, cert), null);
  }
  const lookup = tasks[0];
  const cert = page.certifiedLongContext(lookup.prompt);
  const last = page.parseLongContextDocument(lookup.prompt.slice(
    lookup.prompt.indexOf("document:\n") + 10, lookup.prompt.lastIndexOf("\nq: "),
  )).facts.at(-1);
  assert.equal(cert.proof.selection[0], last.line, "the proof names the final line as evidence");
  assert.ok(last.line > 9000, "the answer is not in the first few thousand lines");
});

test("a mutated certificate is refused by both verifiers", () => {
  const task = generator.longContextTasks(1)[0];
  const cert = page.certifiedLongContext(task.prompt);
  const mutations = [
    (c) => { c.text = `${c.text}9`; },
    (c) => { c.proof.answer = `${c.text}9`; },
    (c) => { c.proof.prompt = "0".repeat(64); },
    (c) => { c.proof.document = "0".repeat(64); },
    (c) => { c.proof.lines = 1; },
    (c) => { c.proof.chars = 1; },
    (c) => { c.proof.steps += 1; },
    (c) => { c.proof.selection = [0]; },
    (c) => { c.proof.params.object = "oranges"; },
  ];
  for (const mutate of mutations) {
    const changed = JSON.parse(JSON.stringify(cert));
    mutate(changed);
    assert.equal(page.verifyLongContextCertificate(task.prompt, changed), false);
    assert.notEqual(independent.independentVerifyLongContext(task.prompt, changed), null);
  }
});

test("ambiguous, malformed and out-of-fragment documents are refused", () => {
  const prompt = (document, question) => `document:\n${document}\nq: ${question}\na: `;
  const refused = [
    prompt("AliceAbleAlpha has 4 apples.\nAliceAbleAlpha has 9 apples.", "How many apples does AliceAbleAlpha have? answer with only the number."),
    prompt("AliceAbleAlpha owns 4 apples.", "How many apples does AliceAbleAlpha have? answer with only the number."),
    prompt("AliceAbleAlpha has 4 apples.\nBenAbleAlpha has 4 apples.", "Who has the most apples? answer with only the name."),
    prompt("AliceAbleAlpha has 4 apples.", "What is the capital of France? answer with only the number."),
    prompt("AliceAbleAlpha has 4 apples.", "How many apples does AliceAbleAlpha have? answer with only the name."),
    "q: How many apples does AliceAbleAlpha have? answer with only the number.\na: ",
  ];
  for (const text of refused) {
    assert.equal(page.certifiedLongContext(text), null);
    assert.equal(independent.independentLongContextAnswer(text), null);
  }
});

test("the independent rank algorithm agrees without sorting", () => {
  const task = generator.longContextTasks(1).find((t) => t.family === "fact-rank-name");
  const cert = page.certifiedLongContext(task.prompt);
  assert.equal(cert.text, task.gold);
  assert.equal(independent.independentVerifyLongContext(task.prompt, cert), null);
  assert.equal(cert.proof.selection.length, task.documentLines);
});

test("the free-form losses stay refused outside this controlled language", () => {
  for (const question of [
    "q: what is the capital of France?\na: ",
    "q: who wrote Hamlet?\na: ",
    "q: what is 17 multiplied by 23?\na: ",
  ]) {
    assert.equal(page.certifiedLongContext(question), null);
  }
});
