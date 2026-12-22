#!/usr/bin/env node
/**
 * latent-step.test.mjs — certified latent-step machines.
 *
 * A prompt declares three integer registers and a program with at most one
 * `repeat N` block; questions ask about latent states the prompt does not
 * contain. Every answer is certified by the shipped layer and re-verified by
 * an independent implementation that uses different algorithms (hand-written
 * parser, array states, Floyd's cycle finding, BigInt arithmetic).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const page = await import(pathToFileURL(join(REPO, "apps/web/public/entangled.js")).href);
const generator = await import(pathToFileURL(join(REPO, "tools/rank/latent-step-tasks.mjs")).href);
const independent = await import(pathToFileURL(join(REPO, "tools/rank/independent-latent-step-verifier.mjs")).href);

const CONTRACT = "answer with only the number.";
const PROOF_KEYS = [
  "answer", "contract", "initial", "kind", "loop", "params",
  "prefix", "prompt", "repeat", "shape", "steps", "suffix", "trace",
];
const machinePrompt = (body, question, contract = CONTRACT) =>
  `machine:\n${body}\nq: ${question} ${contract}\na: `;
const sorted = (value) => Object.keys(value).sort();

test("every latent-step family certifies and independently re-verifies", () => {
  const tasks = generator.latentStepTasks(5);
  assert.equal(tasks.length, generator.FAMILIES.length * 5);
  assert.equal(generator.FAMILIES.length, 8);
  const familyCounts = new Map();

  for (const task of tasks) {
    familyCounts.set(task.family, (familyCounts.get(task.family) ?? 0) + 1);
    const cert = page.certifiedLatentStep(task.prompt);
    assert.ok(cert, `refused its own machine: ${task.id}`);
    assert.equal(cert.text, task.gold, `wrong answer: ${task.id}`);
    assert.equal(cert.proof.shape, "latent-step");
    assert.equal(cert.proof.kind, task.family);
    assert.equal(cert.proof.contract, task.contract);
    assert.equal(cert.proof.steps, task.steps);
    assert.deepEqual(cert.proof.params, task.params);
    assert.equal(cert.proof.prompt, page.sha256HexSync(task.prompt));
    assert.deepEqual(sorted(cert), ["proof", "text"]);
    assert.deepEqual(sorted(cert.proof), PROOF_KEYS);
    assert.deepEqual(sorted(cert.proof.initial), ["x", "y", "z"]);
    assert.deepEqual(sorted(cert.proof.repeat), ["body", "count"]);
    assert.deepEqual(sorted(cert.proof.trace), ["final", "prefix", "suffix"]);
    assert.equal(cert.proof.repeat.count, task.repeatCount);
    assert.equal(cert.proof.repeat.body.length, task.bodyLength);
    assert.equal(cert.proof.trace.prefix.length, task.prefixLength);
    assert.equal(cert.proof.trace.suffix.length, task.suffixLength);

    assert.ok(cert.proof.loop, `loop witness missing: ${task.id}`);
    assert.deepEqual(sorted(cert.proof.loop), ["boundaries", "final", "lambda", "mu"]);
    if (task.loop.lambda !== null) {
      assert.equal(cert.proof.loop.mu, task.loop.mu, task.id);
      assert.equal(cert.proof.loop.lambda, task.loop.lambda, task.id);
      assert.equal(cert.proof.loop.boundaries.length, cert.proof.loop.mu + cert.proof.loop.lambda + 1, task.id);
      assert.deepEqual(cert.proof.loop.boundaries[cert.proof.loop.mu],
        cert.proof.loop.boundaries[cert.proof.loop.mu + cert.proof.loop.lambda], task.id);
    } else {
      assert.equal(cert.proof.loop.mu, null, task.id);
      assert.equal(cert.proof.loop.lambda, null, task.id);
    }

    assert.equal(page.verifyLatentStepCertificate(task.prompt, cert), true, task.id);
    assert.equal(independent.independentVerifyLatentStep(task.prompt, cert), null, task.id);
    assert.equal(independent.independentLatentStepAnswer(task.prompt), task.gold, task.id);
    assert.equal(generator.latentStepAnswerOk(cert.text, task.gold), true, task.id);

    const parsed = page.parseLatentStepPrompt(task.prompt);
    assert.ok(parsed, task.id);
    assert.equal(parsed.totalSteps, task.totalSteps, task.id);
    assert.equal(page.computeLatentStepAnswer(parsed).text, task.gold, task.id);
    assert.equal(cert.proof.answer, cert.text, task.id);
  }

  assert.equal(familyCounts.size, 8);
  for (const [family, count] of familyCounts) assert.equal(count, 5, family);

  const huge = tasks.filter((task) => task.repeatCount >= 1000000000);
  const small = tasks.filter((task) => task.repeatCount < 1000000000);
  assert.equal(huge.length, 24, "three huge loops per family");
  assert.equal(small.length, 16, "two small loops per family");
  for (const task of huge) {
    assert.ok(task.repeatCount <= 1000000000000);
    assert.ok(Number.isInteger(task.loop.mu) && task.loop.mu >= 0, task.id);
    assert.ok(Number.isInteger(task.loop.lambda) && task.loop.lambda >= 1, task.id);
    assert.ok(task.loop.boundaries <= 41, `${task.id}: witness grew with the repeat count`);
    assert.ok(task.totalSteps > 1000000000, task.id);
  }
  for (const task of small) {
    assert.ok(task.repeatCount >= 2 && task.repeatCount <= 11, task.id);
  }
});

test("a 10^12-iteration preperiod loop compresses to a four-boundary witness", () => {
  const N = 1000000000000;
  const body = `x = 0\ny = 0\nz = 0\nprogram:\nrepeat ${N}:\n  swap x y\n  set x 2\n  add y x`;
  const ask = (question) => {
    const prompt = machinePrompt(body, question);
    const cert = page.certifiedLatentStep(prompt);
    assert.ok(cert, `refused: ${question}`);
    assert.equal(page.verifyLatentStepCertificate(prompt, cert), true, question);
    assert.equal(independent.independentVerifyLatentStep(prompt, cert), null, question);
    assert.equal(independent.independentLatentStepAnswer(prompt), cert.text, question);
    return cert;
  };

  const deepStep = 3 * (N - 2) + 1;
  const expect = (question, answer) => {
    const cert = ask(question);
    assert.equal(cert.text, answer, question);
  };

  expect("What is y after all steps?", "4");
  expect("What is y after step 2?", "0");
  expect(`What is y after step ${deepStep}?`, "2");
  expect("At which step does y first equal 4?", "6");
  expect("What is the sum of y after each step?", "7999999999994");
  expect("How many distinct states are visited after each step?", "5");
  expect("What is the largest value y reaches after any step?", "4");
  expect("What is the smallest value y reaches after any step?", "0");
  expect("How many steps change y?", "1999999999998");

  const cert = ask("What is y after all steps?");
  const proof = cert.proof;
  assert.equal(proof.repeat.count, N);
  assert.equal(proof.repeat.body.length, 3);
  assert.equal(proof.repeat.count * proof.repeat.body.length, 3000000000000);
  assert.equal(proof.loop.mu, 2);
  assert.equal(proof.loop.lambda, 1);
  assert.equal(proof.loop.boundaries.length, 4);
  assert.deepEqual(proof.loop.boundaries, [
    { x: 0, y: 0, z: 0 },
    { x: 2, y: 2, z: 0 },
    { x: 2, y: 4, z: 0 },
    { x: 2, y: 4, z: 0 },
  ]);
  assert.deepEqual(proof.loop.final, { x: 2, y: 4, z: 0 });
  assert.equal(proof.trace.final.y, 4);
  assert.ok(proof.loop.boundaries.length <= 4, "the proof commits to the cycle witness, not every step");

  // A huge loop that never closes a cycle in budget and an unreachable target
  // are refused outright rather than guessed.
  for (const [text, question] of [
    ["x = 0\ny = 0\nz = 0\nprogram:\nrepeat 1000000000000:\n  inc x", "What is z after all steps?"],
    [body, "At which step does y first equal 99?"],
  ]) {
    const prompt = machinePrompt(text, question);
    assert.equal(page.certifiedLatentStep(prompt), null);
    assert.equal(independent.independentLatentStepAnswer(prompt), null);
  }
});

test("first-hit halts adaptively and step queries land in prefix, loop and suffix", () => {
  const body = [
    "x = 1",
    "y = 2",
    "z = 3",
    "program:",
    "inc x",
    "repeat 5:",
    "  inc x",
    "  inc y",
    "dec z",
  ].join("\n");
  const ask = (question) => {
    const prompt = machinePrompt(body, question);
    const cert = page.certifiedLatentStep(prompt);
    assert.ok(cert, `refused: ${question}`);
    assert.equal(page.verifyLatentStepCertificate(prompt, cert), true, question);
    assert.equal(independent.independentVerifyLatentStep(prompt, cert), null, question);
    assert.equal(independent.independentLatentStepAnswer(prompt), cert.text, question);
    return cert;
  };

  // Prefix (step 1), loop (steps 2..11), suffix (step 12): total 12 steps.
  assert.equal(ask("What is x after step 1?").text, "2");
  assert.equal(ask("What is x after step 2?").text, "3");
  assert.equal(ask("What is x after step 11?").text, "7");
  assert.equal(ask("What is x after step 12?").text, "7");
  assert.equal(ask("What is y after step 3?").text, "3");
  assert.equal(ask("What is z after step 12?").text, "2");

  // First-hit uses the first post-step state at which the register equals the
  // target; it reaches into prefix, loop and suffix and is independently checked.
  assert.equal(ask("At which step does x first equal 5?").text, "6");
  assert.equal(ask("At which step does y first equal 3?").text, "3");
  assert.equal(ask("At which step does z first equal 2?").text, "12");

  // Steps outside the 12-step run and a target matching only the initial state
  // refuse in both implementations.
  for (const [question, text] of [
    ["What is x after step 0?", body],
    ["What is x after step 13?", body],
    ["At which step does x first equal 1?", body],
    ["At which step does x first equal 99?", body],
  ]) {
    const prompt = machinePrompt(text, question);
    assert.equal(page.certifiedLatentStep(prompt), null, question);
    assert.equal(independent.independentLatentStepAnswer(prompt), null, question);
  }
});

test("mutated certificates are rejected by both implementations", () => {
  const tasks = [...generator.latentStepTasks(5), ...generator.latentStepScaleTasks()];
  const mutations = [
    ["text", (c) => { c.text = `${c.text}0`; }],
    ["answer", (c) => { c.proof.answer = `${c.proof.answer}0`; }],
    ["prompt hash", (c) => { c.proof.prompt = "0".repeat(64); }],
    ["shape", (c) => { c.proof.shape = "multi-report"; }],
    ["kind", (c) => { c.proof.kind = c.proof.kind === "latent-max" ? "latent-min" : "latent-max"; }],
    ["steps", (c) => { c.proof.steps += 1; }],
    ["params extra key", (c) => { c.proof.params.extra = 1; }],
    ["params toggle", (c) => {
      if (c.proof.params.register) c.proof.params.register = c.proof.params.register === "x" ? "y" : "x";
      else c.proof.params.target = 0;
    }],
    ["initial x", (c) => { c.proof.initial.x += 1; }],
    ["initial extra register", (c) => { c.proof.initial.w = 0; }],
    ["prefix op", (c) => {
      if (c.proof.prefix.length) c.proof.prefix[0] = c.proof.prefix[0] === "inc x" ? "dec x" : "inc x";
      else c.proof.prefix.push("inc x");
    }],
    ["repeat count", (c) => {
      if (c.proof.repeat) c.proof.repeat.count += 1;
      else c.proof.repeat = { count: 1, body: ["inc x"] };
    }],
    ["suffix op", (c) => {
      if (c.proof.suffix.length) {
        const last = c.proof.suffix.length - 1;
        c.proof.suffix[last] = c.proof.suffix[last] === "dec z" ? "inc z" : "dec z";
      } else c.proof.suffix.push("dec z");
    }],
    ["loop mu", (c) => {
      if (c.proof.loop) c.proof.loop.mu = (c.proof.loop.mu ?? 0) + 1;
      else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } };
    }],
    ["loop lambda", (c) => {
      if (c.proof.loop) c.proof.loop.lambda = (c.proof.loop.lambda ?? 0) + 1;
      else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } };
    }],
    ["loop boundaries", (c) => {
      if (c.proof.loop) c.proof.loop.boundaries.push({ x: 0, y: 0, z: 0 });
      else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } };
    }],
    ["loop final", (c) => {
      if (c.proof.loop) c.proof.loop.final.x += 1;
      else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } };
    }],
    ["loop extra key", (c) => {
      if (c.proof.loop) c.proof.loop.extra = true;
      else c.proof.loop = { mu: 0, lambda: 1, boundaries: [], final: { x: 0, y: 0, z: 0 } };
    }],
    ["trace prefix", (c) => {
      if (c.proof.trace.prefix.length) c.proof.trace.prefix[0].x += 1;
      else c.proof.trace.prefix.push({ x: 0, y: 0, z: 0 });
    }],
    ["trace suffix", (c) => {
      if (c.proof.trace.suffix.length) c.proof.trace.suffix[0].y += 1;
      else c.proof.trace.suffix.push({ x: 0, y: 0, z: 0 });
    }],
    ["trace final", (c) => { c.proof.trace.final.z += 1; }],
    ["delete trace suffix", (c) => { delete c.proof.trace.suffix; }],
    ["delete repeat", (c) => {
      if (c.proof.repeat) delete c.proof.repeat;
      else c.proof.repeat = { count: 1, body: ["inc x"] };
    }],
    ["delete answer", (c) => { delete c.proof.answer; }],
    ["envelope extra key", (c) => { c.extra = true; }],
    ["params null", (c) => { c.proof.params = null; }],
  ];

  for (const task of tasks) {
    const cert = page.certifiedLatentStep(task.prompt);
    assert.ok(cert, task.id);
    for (const [label, mutate] of mutations) {
      const changed = JSON.parse(JSON.stringify(cert));
      mutate(changed);
      assert.equal(page.verifyLatentStepCertificate(task.prompt, changed), false,
        `${task.id}: page accepted a ${label} mutation`);
      assert.notEqual(independent.independentVerifyLatentStep(task.prompt, changed), null,
        `${task.id}: independent verifier accepted a ${label} mutation`);
    }
  }

  // The certificate binds the prompt bytes: a changed machine cannot reuse it.
  const prompt = tasks[0].prompt;
  const cert = page.certifiedLatentStep(prompt);
  const changedPrompt = prompt.replace(/^x = (-?\d+)$/m, (_, value) => `x = ${Number(value) + 1}`);
  assert.notEqual(changedPrompt, prompt);
  assert.equal(page.verifyLatentStepCertificate(changedPrompt, cert), false);
  assert.notEqual(independent.independentVerifyLatentStep(changedPrompt, cert), null);
  const fresh = page.certifiedLatentStep(changedPrompt);
  assert.ok(fresh);
  assert.equal(page.verifyLatentStepCertificate(changedPrompt, fresh), true);
  assert.equal(independent.independentVerifyLatentStep(changedPrompt, fresh), null);
});

test("malformed, out-of-fragment and cross-shape inputs are refused", () => {
  const base = "x = 1\ny = 2\nz = 3\nprogram:\ninc x";
  const refused = [
    "x = 1\ny = 2\nz = 3\nprogram:\ninc x",
    `report:\nThe AliceAbleAlpha stall has 4 apples for sale.\nq: How many apples does AliceAbleAlpha have? ${CONTRACT}\na: `,
    machinePrompt("x = 1\nx = 2\ny = 3\nprogram:\ninc x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nprogram:\ninc x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nw = 3\nprogram:\ninc x", "What is x after all steps?"),
    machinePrompt(base, "What is w after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\nmul x y", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\nrepeat 2:\n  repeat 3:\n    inc x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\nrepeat 2:\ninc x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\nrepeat 0:\n  inc x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\nrepeat -2:\n  inc x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\nrepeat 2:\n  inc x\nrepeat 3:\n  inc y", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\n  inc x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\nrepeat 2:\n    inc x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\n\ninc x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\nset x 5 now", "What is x after all steps?"),
    machinePrompt("x = 1000001\ny = 2\nz = 3\nprogram:\ninc x", "What is x after all steps?"),
    machinePrompt("x = 600000\ny = 2\nz = 3\nprogram:\ndouble x", "What is x after all steps?"),
    machinePrompt("x = 1\ny = 2\nz = 3\nprogram:\nrepeat 1000000000001:\n  inc x", "What is x after all steps?"),
    machinePrompt("x = 0\ny = 2\nz = 3\nprogram:\nrepeat 1000000000000:\n  inc x", "What is z after all steps?"),
    machinePrompt(base, "What is x after step 0?"),
    machinePrompt(base, "What is x after step 2?"),
    machinePrompt(base, "At which step does x first equal -500?"),
    machinePrompt(base, "What is x after all steps?", "answer with only the name."),
    machinePrompt(base, "What is the capital of France?"),
    `machine:\n${base}\nq: What is x after all steps? ${CONTRACT}`,
    "machine:\n\nq: What is x after all steps? answer with only the number.\na: ",
  ];
  for (const prompt of refused) {
    assert.equal(page.certifiedLatentStep(prompt), null, `page accepted: ${prompt.slice(0, 100)}`);
    assert.equal(independent.independentLatentStepAnswer(prompt), null,
      `independent accepted: ${prompt.slice(0, 100)}`);
  }

  // Cross-shape prompts and certificates are refused in both directions.
  const alice = "The AliceAbleAlpha stall has 4 apples for sale.";
  const prosePrompt = `report:\n${alice}\nq: How many apples does AliceAbleAlpha have? ${CONTRACT}\na: `;
  const longPrompt = `document:\nAliceAbleAlpha has 4 apples.\nq: How many apples does AliceAbleAlpha have? ${CONTRACT}\na: `;
  const multiPrompt = `reports:\n${alice}\n---\n${alice}\nq: How many apples are there in total across all reports? ${CONTRACT}\na: `;
  const latentPrompt = generator.latentStepTasks(1)[0].prompt;
  const proseCert = page.certifiedProseContext(prosePrompt);
  const longCert = page.certifiedLongContext(longPrompt);
  const multiCert = page.certifiedMultiReport(multiPrompt);
  const latentCert = page.certifiedLatentStep(latentPrompt);
  assert.ok(proseCert && longCert && multiCert && latentCert);

  for (const prompt of [prosePrompt, longPrompt, multiPrompt]) {
    assert.equal(page.certifiedLatentStep(prompt), null);
    assert.equal(independent.independentLatentStepAnswer(prompt), null);
  }
  assert.equal(page.certifiedProseContext(latentPrompt), null);
  assert.equal(page.certifiedLongContext(latentPrompt), null);
  assert.equal(page.certifiedMultiReport(latentPrompt), null);

  for (const [prompt, cert] of [
    [prosePrompt, proseCert],
    [longPrompt, longCert],
    [multiPrompt, multiCert],
  ]) {
    assert.equal(page.verifyLatentStepCertificate(prompt, latentCert), false);
    assert.equal(page.verifyLatentStepCertificate(latentPrompt, cert), false);
    assert.notEqual(independent.independentVerifyLatentStep(latentPrompt, cert), null);
    assert.notEqual(independent.independentVerifyLatentStep(prompt, latentCert), null);
  }
  assert.equal(page.verifyProseContextCertificate(prosePrompt, latentCert), false);
  assert.equal(page.verifyLongContextCertificate(longPrompt, latentCert), false);
  assert.equal(page.verifyMultiReportCertificate(multiPrompt, latentCert), false);
});

test("the scale machine certifies 3,000,000,000,002 steps from six committed boundaries", () => {
  const tasks = generator.latentStepScaleTasks();
  assert.equal(tasks.length, 8);
  const expected = {
    "latent-final": "3",
    "latent-step": "2",
    "latent-first-hit": "7",
    "latent-sum": "7999999999998",
    "latent-distinct": "6",
    "latent-max": "4",
    "latent-min": "0",
    "latent-changes": "1999999999998",
  };
  assert.equal(tasks[0].totalSteps, 3000000000002);
  assert.equal(tasks[0].repeatCount, 1000000000000);
  assert.equal(tasks[0].bodyLength, 3);
  assert.equal(tasks[0].prefixLength, 1);
  assert.equal(tasks[0].suffixLength, 1);
  assert.deepEqual(tasks[0].loop, { mu: 2, lambda: 1, boundaries: 4 });

  for (const task of tasks) {
    assert.equal(task.family, task.kind);
    assert.equal(task.gold, expected[task.kind], task.id);
    assert.equal(task.totalSteps, 3000000000002, task.id);
    const cert = page.certifiedLatentStep(task.prompt);
    assert.ok(cert, task.id);
    assert.equal(cert.text, expected[task.kind], task.id);
    assert.equal(page.verifyLatentStepCertificate(task.prompt, cert), true, task.id);
    assert.equal(independent.independentVerifyLatentStep(task.prompt, cert), null, task.id);
    assert.equal(independent.independentLatentStepAnswer(task.prompt), task.gold, task.id);
    assert.equal(generator.latentStepAnswerOk(cert.text, task.gold), true, task.id);

    const proof = cert.proof;
    assert.deepEqual(proof.initial, { x: 0, y: 0, z: 0 });
    assert.deepEqual(proof.prefix, ["inc z"]);
    assert.deepEqual(proof.suffix, ["add z x"]);
    assert.deepEqual(proof.repeat, {
      count: 1000000000000,
      body: ["swap x y", "set x 2", "add y x"],
    });
    assert.equal(proof.loop.mu, 2);
    assert.equal(proof.loop.lambda, 1);
    assert.equal(proof.loop.boundaries.length, 4);
    assert.deepEqual(proof.loop.boundaries[2], proof.loop.boundaries[3]);
    assert.deepEqual(proof.loop.final, { x: 2, y: 4, z: 1 });
    assert.equal(proof.trace.prefix.length, 1);
    assert.equal(proof.trace.suffix.length, 1);
    assert.deepEqual(proof.trace.final, { x: 2, y: 4, z: 3 });

    const committed = proof.trace.prefix.length + proof.loop.boundaries.length + proof.trace.suffix.length;
    assert.equal(committed, 6, task.id);
    assert.equal(Math.floor(task.totalSteps / committed), 500000000000, task.id);
  }
});

test("the generator builds its own machines and golds across families", () => {
  const tasks = generator.latentStepTasks(3);
  assert.equal(tasks.length, 24);
  for (const task of tasks) {
    assert.equal(task.machine.totalSteps, task.totalSteps, task.id);
    assert.equal(task.totalSteps,
      task.prefixLength + task.repeatCount * task.bodyLength + task.suffixLength, task.id);
    assert.equal(task.machine.prefixLength, task.prefixLength, task.id);
    assert.equal(task.machine.repeatCount, task.repeatCount, task.id);
    assert.equal(task.machine.bodyLength, task.bodyLength, task.id);
    assert.equal(task.machine.suffixLength, task.suffixLength, task.id);
    assert.equal(task.machine.totalSteps,
      task.machine.prefixLength + task.machine.repeatCount * task.machine.bodyLength
      + task.machine.suffixLength, task.id);
    assert.equal(typeof task.gold, "string", task.id);
    assert.match(task.gold, /^-?\d+$/, task.id);
    assert.ok(task.prompt.startsWith("machine:\n"), task.id);
    assert.ok(task.prompt.endsWith("\na: "), task.id);
    assert.equal(task.prompt.includes("\nanswer:"), false, task.id);
    assert.equal(page.certifiedLatentStep(task.prompt).text, task.gold, task.id);
  }
  const scale = generator.latentStepScaleTasks();
  assert.equal(scale.length, generator.FAMILIES.length);
  for (const family of generator.FAMILIES) {
    assert.ok(scale.some((task) => task.kind === family.kind), `scale missing ${family.kind}`);
  }
  assert.deepEqual(generator.latentStepTasks(0), []);
});
