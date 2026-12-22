#!/usr/bin/env node
/**
 * prose-context.test.mjs — prose reports with named distractors, certified.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const page = await import(pathToFileURL(join(REPO, "apps/web/public/entangled.js")).href);
const generator = await import(pathToFileURL(join(REPO, "tools/rank/prose-context-tasks.mjs")).href);
const independent = await import(pathToFileURL(join(REPO, "tools/rank/independent-prose-context-verifier.mjs")).href);

test("every prose family certifies and independently re-verifies", () => {
  const tasks = generator.proseContextTasks(3);
  assert.equal(tasks.length, generator.FAMILIES.length * 3);
  for (const task of tasks) {
    const cert = page.certifiedProseContext(task.prompt);
    assert.ok(cert, `refused its own report: ${task.id}`);
    assert.equal(cert.text, task.gold, `wrong answer: ${task.id}`);
    assert.equal(cert.proof.shape, "prose-context");
    assert.equal(cert.proof.kind, task.family);
    assert.equal(page.verifyProseContextCertificate(task.prompt, cert), true);
    assert.equal(independent.independentVerifyProseContext(task.prompt, cert), null,
      `independent verifier refused: ${task.id}`);
    assert.equal(generator.proseContextAnswerOk(cert.text, task.gold, task.contract), true);
    // the census counts exactly the distractors the generator placed
    const total = Object.values(cert.proof.distractors).reduce((a, b) => a + b, 0);
    assert.equal(total, task.distractorCount, `distractor census total: ${task.id}`);
    assert.deepEqual(cert.proof.distractors, task.distractors, `distractor census shapes: ${task.id}`);
    // selection names only fact lines, never a distractor line
    const document = task.prompt.slice("report:\n".length, task.prompt.lastIndexOf("\nq: "));
    const lines = document.split("\n");
    for (const line of cert.proof.selection) {
      assert.match(lines[line], / stall has \d+ [a-z]+ for sale\.$/, `selection pointed at a non-fact line: ${task.id}`);
    }
  }
});

test("a 10,000-sentence prose report commits to every line and every distractor", () => {
  const tasks = generator.proseContextScaleTasks();
  assert.equal(tasks.length, 7);
  assert.equal(tasks[0].documentLines, 10000);
  assert.equal(tasks[0].factsCount + tasks[0].distractorCount, 10000);
  for (const task of tasks) {
    const cert = page.certifiedProseContext(task.prompt);
    assert.ok(cert, `refused the scale report: ${task.id}`);
    assert.equal(cert.proof.lines, 10000);
    assert.equal(cert.proof.chars, task.documentChars);
    assert.equal(cert.text, task.gold);
    const total = Object.values(cert.proof.distractors).reduce((a, b) => a + b, 0);
    assert.equal(total, task.distractorCount);
    assert.equal(independent.independentVerifyProseContext(task.prompt, cert), null);
  }
  const lookup = tasks.find((t) => t.family === "prose-fact-lookup");
  const cert = page.certifiedProseContext(lookup.prompt);
  assert.ok(cert.proof.selection[0] > 9000, "the answer is not in the first few thousand lines");
});

test("a mutated certificate or a mutated report is refused by both verifiers", () => {
  const task = {
    prompt: "report:\nThe AliceAbleAlpha stall has 4 apples for sale.\nThe weather is sunny today.\nq: How many apples does AliceAbleAlpha have? answer with only the number.\na: ",
  };
  const cert = page.certifiedProseContext(task.prompt);
  const mutations = [
    (c) => { c.text = `${c.text}9`; },
    (c) => { c.proof.answer = `${c.text}9`; },
    (c) => { c.proof.prompt = "0".repeat(64); },
    (c) => { c.proof.document = "0".repeat(64); },
    (c) => { c.proof.lines = 1; },
    (c) => { c.proof.chars = 1; },
    (c) => { c.proof.steps += 1; },
    (c) => { c.proof.selection = [0, ...c.proof.selection]; },
    (c) => { c.proof.params.object = "oranges"; },
    (c) => { c.proof.shape = "long-context"; },
    (c) => { c.proof.kind = c.proof.kind.replace(/^prose-/, ""); },
    (c) => { c.proof.distractors.weather += 1; },
    (c) => { delete c.proof.distractors.band; },
    (c) => { c.proof.distractors.extra = 0; },
  ];
  for (const mutate of mutations) {
    const changed = JSON.parse(JSON.stringify(cert));
    mutate(changed);
    assert.equal(page.verifyProseContextCertificate(task.prompt, changed), false);
    assert.notEqual(independent.independentVerifyProseContext(task.prompt, changed), null);
  }
  // moving a single distractor sentence changes the document the proof binds.
  const moved = task.prompt.replace("The weather is ", "The weather was ");
  assert.equal(page.certifiedProseContext(moved), null);
  assert.equal(independent.independentProseContextAnswer(moved), null);
});

test("ambiguous, malformed, out-of-fragment and cross-shape inputs are refused", () => {
  const report = (document, question) => `report:\n${document}\nq: ${question}\na: `;
  const fact = "The AliceAbleAlpha stall has 4 apples for sale.";
  const refused = [
    report("AliceAbleAlpha sells 4 apples for sale.", "How many apples does AliceAbleAlpha have? answer with only the number."),
    report(`${fact}\n${fact}`, "How many apples does AliceAbleAlpha have? answer with only the number."),
    report(`${fact}\nThe AliceAbleAlpha stall has 9 apples for sale.`, "How many apples does AliceAbleAlpha have? answer with only the number."),
    report(`${fact}\nThe weather is sunny and warm today.`, "How many apples does AliceAbleAlpha have? answer with only the number."),
    report(`${fact}\nThe market opens at 13 in the morning.`, "How many apples does AliceAbleAlpha have? answer with only the number."),
    report(`${fact}\nThe market opens at 0 in the morning.`, "How many apples does AliceAbleAlpha have? answer with only the number."),
    report(`${fact}\nThe BenAbleAlpha stall has 4 apples for sale.`, "Who has the most apples? answer with only the name."),
    report(fact, "What is the capital of France? answer with only the number."),
    report(fact, "Who has the eleventy most apples? answer with only the name."),
    report(fact, "How many apples does ZedAbleAlpha have? answer with only the number."),
    report(fact, "How many apples does AliceAbleAlpha have? answer with only the name."),
    `document:\n${fact}\nq: How many apples does AliceAbleAlpha have? answer with only the number.\na: `,
    "q: How many apples does AliceAbleAlpha have? answer with only the number.\na: ",
  ];
  for (const text of refused) {
    assert.equal(page.certifiedProseContext(text), null, `page accepted: ${text.slice(0, 80)}`);
    assert.equal(independent.independentProseContextAnswer(text), null, `independent accepted: ${text.slice(0, 80)}`);
  }
  // cross-shape: a valid long-context document is not a prose report and vice versa.
  const longPrompt = `document:\nAliceAbleAlpha has 4 apples.\nq: How many apples does AliceAbleAlpha have? answer with only the number.\na: `;
  const proseTask = generator.proseContextTasks(1)[0];
  assert.ok(page.certifiedLongContext(longPrompt));
  assert.equal(page.certifiedProseContext(longPrompt), null);
  assert.ok(page.certifiedProseContext(proseTask.prompt));
  assert.equal(page.certifiedLongContext(proseTask.prompt), null);
  const longCert = page.certifiedLongContext(longPrompt);
  assert.equal(page.verifyProseContextCertificate(longPrompt, longCert), false);
});

test("distractors are parsed, not ignored: removing them is valid prose and changes the proof", () => {
  const task = generator.proseContextTasks(1).find((t) => t.family === "prose-fact-total");
  const cert = page.certifiedProseContext(task.prompt);
  const document = task.prompt.slice("report:\n".length, task.prompt.lastIndexOf("\nq: "));
  const factLines = document.split("\n").filter((line) => / stall has \d+ [a-z]+ for sale\.$/.test(line));
  const question = task.prompt.slice(task.prompt.lastIndexOf("\nq: ") + 1);
  const clean = `report:\n${factLines.join("\n")}\n${question}`;
  const cleanCert = page.certifiedProseContext(clean);
  assert.ok(cert && cleanCert);
  assert.equal(cleanCert.text, cert.text, "distractors must not change the answer");
  assert.deepEqual(cleanCert.proof.distractors, { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 });
  assert.notEqual(cleanCert.proof.document, cert.proof.document);
  assert.equal(page.verifyProseContextCertificate(clean, cert), false, "a proof for the distractored report cannot verify the clean one");
  assert.equal(independent.independentVerifyProseContext(task.prompt, cert), null);
  const independentClean = independent.independentProseContextAnswer(clean);
  assert.equal(independentClean, cert.text);
});

test("the independent rank algorithm agrees without sorting", () => {
  const task = generator.proseContextTasks(2).find((t) => t.family === "prose-fact-rank-name");
  const cert = page.certifiedProseContext(task.prompt);
  assert.equal(cert.text, task.gold);
  assert.equal(independent.independentVerifyProseContext(task.prompt, cert), null);
  assert.equal(cert.proof.selection.length, task.factsCount);
});

test("free-form prose outside the grammar stays refused", () => {
  for (const question of [
    "q: what is the capital of France?\na: ",
    "q: who wrote Hamlet?\na: ",
    "q: what is 17 multiplied by 23?\na: ",
  ]) {
    assert.equal(page.certifiedProseContext(question), null);
    assert.equal(independent.independentProseContextAnswer(question), null);
  }
});
