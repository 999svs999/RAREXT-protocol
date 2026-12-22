#!/usr/bin/env node
/**
 * training.test.mjs — verifier-backed training certificates (`training-run`).
 *
 * A training certificate commits to one deterministic training run of a tiny
 * tanh MLP language model: the pre-committed spec and dataset roots, seeded
 * initialization, every step's batch, per-example forward witnesses, loss,
 * gradient norm, gradient/update/optimizer/parameter roots, the final
 * parameters and a Merkle trace root. The page recomputes every step from the
 * committed spec and dataset; the independent implementation uses its own
 * SHA-256, canonical serializer, Merkle pairing, PRNG, forward/backward/AdamW
 * code and must agree byte-for-byte. Trace certification is reported separately
 * from the model's task accuracy against the generator's own golds.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const page = await import(pathToFileURL(join(REPO, "apps", "web", "public", "entangled.js")).href);
const generator = await import(pathToFileURL(join(REPO, "tools", "rank", "training-tasks.mjs")).href);
const independent = await import(
  pathToFileURL(join(REPO, "tools", "rank", "independent-training-verifier.mjs")).href
);

const PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const SPEC_KEYS = [
  "activation", "batchSize", "dim", "hidden", "optimizer", "seed", "steps", "vocab", "window",
];
const OPTIMIZER_KEYS = [
  "beta1", "beta2", "clipNorm", "eps", "lr", "name", "weightDecay",
];
const COMPUTE_KEYS = [
  "backwardMacs", "examplesProcessed", "forwardMacs",
  "optimizerUpdates", "parameters", "steps", "totalMacs",
];
const STEP_KEYS = [
  "batch", "forward", "forwardRoot", "gradNorm", "gradRoot",
  "index", "loss", "optimizerRoot", "paramRoot", "updateRoot",
];
const FORWARD_KEYS = ["example", "hidden", "logits", "loss", "probs"];

const sorted = (value) => Object.keys(value).sort();
const canonical = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort()
    .map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
};
const clone = (value) => JSON.parse(JSON.stringify(value));
const flip = (digest) => (digest[0] === "0" ? "1" : "0") + digest.slice(1);
const hex64 = (value) => /^[0-9a-f]{64}$/.test(value);

const tasks = generator.trainingTasks(8);
const task = tasks[0];
const cert = page.certifiedTrainingRun(task.spec, task.dataset);

test("a training run certifies its plan, every step witness, parameters and MAC accounting", () => {
  assert.ok(cert, "the shipped layer refused its own task");
  assert.deepEqual(sorted(cert), ["proof"]);
  const proof = cert.proof;
  assert.deepEqual(sorted(proof), PROOF_KEYS);
  assert.equal(proof.shape, "training-run");
  assert.deepEqual(sorted(proof.spec), SPEC_KEYS);
  assert.deepEqual(sorted(proof.spec.optimizer), OPTIMIZER_KEYS);
  assert.equal(proof.spec.activation, "tanh");
  assert.equal(proof.spec.optimizer.name, "adamw");
  assert.equal(canonical(proof.spec), canonical(task.spec));
  assert.equal(canonical(proof.dataset.examples), canonical(task.dataset));
  assert.equal(proof.dataset.examples.length, 128);

  // Pre-commitment root covers spec, dataset and seeded initialization.
  const plan = page.trainingPlanRoot(task.spec, task.dataset);
  assert.match(plan, /^[0-9a-f]{64}$/);
  assert.equal(proof.planRoot, plan);
  assert.equal(independent.independentTrainingPlanRoot(task.spec, task.dataset), plan);
  for (const digest of [
    proof.dataset.root, proof.init.paramRoot, proof.final.paramRoot,
    proof.planRoot, proof.traceRoot,
  ]) assert.match(digest, /^[0-9a-f]{64}$/);

  // Parameters: 440 per task, seeded initialization moved by training.
  assert.deepEqual(sorted(proof.init), ["paramRoot", "parameters"]);
  assert.deepEqual(sorted(proof.final), ["paramRoot", "parameters"]);
  assert.deepEqual(sorted(proof.init.parameters), ["E", "W1", "W2", "b1", "b2"]);
  assert.notEqual(proof.init.paramRoot, proof.final.paramRoot);
  assert.equal(proof.final.parameters.E.length, 32);
  assert.equal(proof.final.parameters.W1.length, 256);
  assert.equal(proof.final.parameters.b1.length, 16);
  assert.equal(proof.final.parameters.W2.length, 128);
  assert.equal(proof.final.parameters.b2.length, 8);

  // Every step: cyclic batch, forward witness per example, roots and loss.
  assert.equal(proof.steps.length, 180);
  for (let t = 0; t < proof.steps.length; t += 1) {
    const step = proof.steps[t];
    assert.deepEqual(sorted(step), STEP_KEYS);
    assert.equal(step.index, t);
    assert.equal(step.batch.length, 8);
    for (let j = 0; j < step.batch.length; j += 1) {
      assert.equal(step.batch[j], (t * 8 + j) % 128);
    }
    assert.equal(step.forward.length, 8);
    for (let j = 0; j < step.forward.length; j += 1) {
      const witness = step.forward[j];
      assert.deepEqual(sorted(witness), FORWARD_KEYS);
      assert.equal(witness.example, step.batch[j]);
      for (const digest of [witness.hidden, witness.logits, witness.probs]) {
        assert.match(digest, /^[0-9a-f]{64}$/);
      }
      assert.ok(Number.isFinite(witness.loss));
    }
    for (const digest of [
      step.forwardRoot, step.gradRoot, step.updateRoot, step.optimizerRoot, step.paramRoot,
    ]) assert.match(digest, /^[0-9a-f]{64}$/);
    assert.ok(Number.isFinite(step.loss));
    assert.ok(Number.isFinite(step.gradNorm) && step.gradNorm >= 0);
  }

  // Exact MAC accounting follows the fragment shapes.
  assert.deepEqual(sorted(proof.compute), COMPUTE_KEYS);
  const perExample = 4 * 4 * 16 + 16 * 8;
  assert.equal(perExample, 384);
  assert.equal(proof.compute.parameters, 440);
  assert.equal(proof.compute.examplesProcessed, 180 * 8);
  assert.equal(proof.compute.steps, 180);
  assert.equal(proof.compute.forwardMacs, 180 * 8 * perExample);
  assert.equal(proof.compute.backwardMacs, 180 * 8 * 2 * perExample);
  assert.equal(proof.compute.totalMacs, proof.compute.forwardMacs + proof.compute.backwardMacs);
  assert.equal(proof.compute.optimizerUpdates, 180 * 440);

  // Two implementations recompute the same proof from the same spec and data.
  assert.equal(page.verifyTrainingCertificate(cert), true);
  assert.equal(independent.independentVerifyTraining(cert), null);
  const mine = independent.independentTrainingRun(task.spec, task.dataset);
  assert.ok(mine);
  assert.equal(canonical(mine.proof), canonical(proof));
  assert.equal(
    independent.independentTrainingPlanRoot(task.spec, task.dataset),
    page.trainingPlanRoot(task.spec, task.dataset),
  );

  // Determinism: the same plan yields a byte-identical certificate.
  assert.equal(canonical(page.certifiedTrainingRun(task.spec, task.dataset)), canonical(cert));
});

test("the certified model learns the generator's own held-out golds", () => {
  let before = 0;
  let after = 0;
  for (const probe of task.probes) {
    const initPred = page.trainingModelPredict(task.spec, cert.proof.init.parameters, probe.input);
    const finalPred = page.trainingModelPredict(task.spec, cert.proof.final.parameters, probe.input);
    const indPred = independent.independentTrainingPredict(task.spec, cert.proof.final.parameters, probe.input);
    assert.equal(finalPred, indPred);
    if (initPred === probe.gold) before += 1;
    if (finalPred === probe.gold) after += 1;
  }
  assert.equal(after, 16, "trained model agrees with the generator's own golds on all probes");
  assert.ok(after > before, "training improves probe accuracy over the seeded init");
  assert.ok(cert.proof.steps.at(-1).loss < cert.proof.steps[0].loss, "training loss falls");

  // Prediction refuses out-of-fragment inputs.
  assert.equal(page.trainingModelPredict(task.spec, cert.proof.final.parameters, [0, 0, 0]), null);
  assert.equal(page.trainingModelPredict(task.spec, cert.proof.final.parameters, [0, 0, 0, 8]), null);
  assert.equal(independent.independentTrainingPredict(task.spec, cert.proof.final.parameters, [8, 0, 0, 0]), null);
  const brokenParams = clone(cert.proof.final.parameters);
  brokenParams.E.pop();
  assert.equal(page.trainingModelPredict(task.spec, brokenParams, [0, 0, 0, 0]), null);
  assert.equal(independent.independentTrainingPredict(task.spec, brokenParams, [0, 0, 0, 0]), null);
});

test("mutated training certificates are rejected by both implementations", () => {
  assert.ok(cert);
  const mutations = [
    ["shape", (c) => { c.proof.shape = "glassbox-run"; }],
    ["plan root", (c) => { c.proof.planRoot = flip(c.proof.planRoot); }],
    ["trace root", (c) => { c.proof.traceRoot = flip(c.proof.traceRoot); }],
    ["spec lr", (c) => { c.proof.spec.optimizer.lr += 0.001; }],
    ["spec seed", (c) => { c.proof.spec.seed += 1; }],
    ["spec batchSize", (c) => { c.proof.spec.batchSize += 1; }],
    ["dataset example", (c) => { c.proof.dataset.examples[0].target = (c.proof.dataset.examples[0].target + 1) % 8; }],
    ["dataset root", (c) => { c.proof.dataset.root = flip(c.proof.dataset.root); }],
    ["init parameter", (c) => { c.proof.init.parameters.E[0] += 1e-6; }],
    ["init root", (c) => { c.proof.init.paramRoot = flip(c.proof.init.paramRoot); }],
    ["final parameter", (c) => { c.proof.final.parameters.W2[0] += 1e-6; }],
    ["final root", (c) => { c.proof.final.paramRoot = flip(c.proof.final.paramRoot); }],
    ["step loss", (c) => { c.proof.steps[0].loss += 1e-9; }],
    ["step gradNorm", (c) => { c.proof.steps[0].gradNorm += 1e-9; }],
    ["step batch index", (c) => { c.proof.steps[0].batch[0] += 1; }],
    ["step forwardRoot", (c) => { c.proof.steps[0].forwardRoot = flip(c.proof.steps[0].forwardRoot); }],
    ["step gradRoot", (c) => { c.proof.steps[0].gradRoot = flip(c.proof.steps[0].gradRoot); }],
    ["step updateRoot", (c) => { c.proof.steps[0].updateRoot = flip(c.proof.steps[0].updateRoot); }],
    ["step optimizerRoot", (c) => { c.proof.steps[0].optimizerRoot = flip(c.proof.steps[0].optimizerRoot); }],
    ["step paramRoot", (c) => { c.proof.steps[0].paramRoot = flip(c.proof.steps[0].paramRoot); }],
    ["forward hidden digest", (c) => { c.proof.steps[0].forward[0].hidden = flip(c.proof.steps[0].forward[0].hidden); }],
    ["forward logits digest", (c) => { c.proof.steps[0].forward[0].logits = flip(c.proof.steps[0].forward[0].logits); }],
    ["forward probs digest", (c) => { c.proof.steps[0].forward[0].probs = flip(c.proof.steps[0].forward[0].probs); }],
    ["forward example loss", (c) => { c.proof.steps[0].forward[0].loss += 1e-9; }],
    ["last step witness", (c) => {
      c.proof.steps[c.proof.steps.length - 1].forward.at(-1).probs =
        flip(c.proof.steps[c.proof.steps.length - 1].forward.at(-1).probs);
    }],
    ["compute forwardMacs", (c) => { c.proof.compute.forwardMacs += 1; }],
    ["compute backwardMacs", (c) => { c.proof.compute.backwardMacs += 1; }],
    ["compute optimizerUpdates", (c) => { c.proof.compute.optimizerUpdates += 1; }],
    ["compute totalMacs", (c) => { c.proof.compute.totalMacs += 1; }],
    ["steps truncated", (c) => { c.proof.steps.pop(); }],
    ["extra proof key", (c) => { c.proof.extra = true; }],
    ["extra envelope key", (c) => { c.extra = true; }],
  ];
  for (const [label, mutate] of mutations) {
    const changed = clone(cert);
    mutate(changed);
    assert.equal(page.verifyTrainingCertificate(changed), false,
      `page accepted a ${label} mutation`);
    assert.notEqual(independent.independentVerifyTraining(changed), null,
      `independent verifier accepted a ${label} mutation`);
  }
});

test("malformed, out-of-fragment and cross-shape inputs are refused", () => {
  assert.ok(cert);
  const malformed = [
    null,
    {},
    { proof: null },
    { proof: [] },
    { certificate: cert.proof },
    { proof: cert.proof, text: "x" },
    (() => { const c = clone(cert); c.proof.shape = "prose-context"; return c; })(),
    (() => { const c = clone(cert); c.proof.shape = "glassbox-run"; return c; })(),
    (() => { const c = clone(cert); delete c.proof.dataset; return c; })(),
    (() => { const c = clone(cert); delete c.proof.compute; return c; })(),
    (() => { const c = clone(cert); delete c.proof.steps; return c; })(),
    (() => { const c = clone(cert); c.proof.dataset.root = "not-a-root"; return c; })(),
    (() => { const c = clone(cert); c.proof.traceRoot = "not-a-root"; return c; })(),
    (() => { const c = clone(cert); c.proof.final.parameters.E.pop(); return c; })(),
    (() => { const c = clone(cert); c.proof.init.parameters.E[0] = "x"; return c; })(),
  ];
  for (const bad of malformed) {
    assert.equal(page.verifyTrainingCertificate(bad), false);
    assert.notEqual(independent.independentVerifyTraining(bad), null);
  }

  // Producer refusals: malformed plans never certify or produce a plan root.
  const baseSpec = task.spec;
  const baseData = task.dataset;
  const specWith = (patch) => ({ ...clone(baseSpec), ...patch });
  const optWith = (patch) => ({
    ...clone(baseSpec),
    optimizer: { ...clone(baseSpec.optimizer), ...patch },
  });
  const dataWith = (index, patch) => {
    const data = clone(baseData);
    data[index] = { ...data[index], ...patch };
    return data;
  };
  const refused = [
    [null, clone(baseData)],
    [specWith({ activation: "relu" }), clone(baseData)],
    [specWith({ vocab: 17 }), clone(baseData)],
    [specWith({ window: 0 }), clone(baseData)],
    [specWith({ dim: 9 }), clone(baseData)],
    [specWith({ hidden: 0 }), clone(baseData)],
    [specWith({ batchSize: 33 }), clone(baseData)],
    [specWith({ batchSize: 0 }), clone(baseData)],
    [specWith({ steps: 257 }), clone(baseData)],
    [specWith({ steps: 0 }), clone(baseData)],
    [specWith({ seed: 0 }), clone(baseData)],
    [specWith({ seed: 1.5 }), clone(baseData)],
    [specWith({ extra: 1 }), clone(baseData)],
    [optWith({ name: "sgd" }), clone(baseData)],
    [optWith({ lr: 0 }), clone(baseData)],
    [optWith({ lr: 2 }), clone(baseData)],
    [optWith({ beta1: 1 }), clone(baseData)],
    [optWith({ beta2: -0.1 }), clone(baseData)],
    [optWith({ eps: 0 }), clone(baseData)],
    [optWith({ weightDecay: -0.1 }), clone(baseData)],
    [optWith({ clipNorm: 0 }), clone(baseData)],
    [optWith({ lr: Number.NaN }), clone(baseData)],
    [clone(baseSpec), null],
    [clone(baseSpec), []],
    [clone(baseSpec), clone(baseData).slice(0, 4)],
    [clone(baseSpec), dataWith(0, { note: "x" })],
    [clone(baseSpec), dataWith(0, { input: [-1, 0, 0, 0] })],
    [clone(baseSpec), dataWith(0, { input: [8, 0, 0, 0] })],
    [clone(baseSpec), dataWith(0, { input: [0.5, 0, 0, 0] })],
    [clone(baseSpec), dataWith(0, { input: [0, 0, 0] })],
    [clone(baseSpec), dataWith(0, { target: 8 })],
  ];
  for (const [spec, data] of refused) {
    assert.equal(page.certifiedTrainingRun(spec, data), null);
    assert.equal(independent.independentTrainingRun(spec, data), null);
    assert.equal(page.trainingPlanRoot(spec, data), null);
    assert.equal(independent.independentTrainingPlanRoot(spec, data), null);
  }

  // Cross-shape: another layer's certificate is refused by training verifiers.
  const prosePrompt = "report:\nThe AliceAbleAlpha stall has 4 apples for sale.\nq: How many apples does AliceAbleAlpha have? answer with only the number.\na: ";
  const proseCert = page.certifiedProseContext(prosePrompt);
  assert.ok(proseCert);
  assert.equal(page.verifyTrainingCertificate(proseCert), false);
  assert.notEqual(independent.independentVerifyTraining(proseCert), null);
  assert.equal(page.verifyProseContextCertificate(prosePrompt, cert), false);
});

test("the generator computes its own golds deterministically across families", () => {
  assert.equal(tasks.length, 24);
  const counts = new Map();
  for (const t of tasks) {
    counts.set(t.family, (counts.get(t.family) ?? 0) + 1);
    assert.equal(t.spec.steps, 180);
    assert.equal(t.spec.vocab, 8);
    assert.equal(t.spec.window, 4);
    assert.equal(t.spec.dim, 4);
    assert.equal(t.spec.hidden, 16);
    assert.equal(t.spec.batchSize, 8);
    assert.equal(t.spec.optimizer.name, "adamw");
    assert.equal(t.dataset.length, 128);
    assert.equal(t.probes.length, 16);
    for (const example of t.dataset) {
      assert.equal(example.input.length, 4);
      assert.equal(example.target, generator.trainingGold(t.family, example.input[2], example.input[3]));
    }
    for (const probe of t.probes) {
      assert.equal(probe.gold, generator.trainingGold(t.family, probe.input[2], probe.input[3]));
      assert.deepEqual(sorted(probe), ["gold", "input"]);
    }
    // Held-out per (a, b) pair: no probe's distractor pair (d0, d1) appears in
    // training with that same (a, b) pair.
    const trainKeysByPair = new Map();
    for (const example of t.dataset) {
      const pair = example.input[2] + "," + example.input[3];
      const set = trainKeysByPair.get(pair) ?? new Set();
      set.add(example.input[0] + "," + example.input[1]);
      trainKeysByPair.set(pair, set);
    }
    for (const probe of t.probes) {
      const pair = probe.input[2] + "," + probe.input[3];
      const key = probe.input[0] + "," + probe.input[1];
      assert.equal(trainKeysByPair.get(pair)?.has(key) ?? false, false);
    }
  }
  assert.deepEqual([...counts.keys()].sort(), [...generator.FAMILIES].sort());
  for (const count of counts.values()) assert.equal(count, 8);
  assert.equal(generator.trainingGold("sum8", 3, 3), 6);
  assert.equal(generator.trainingGold("copyb", 3, 2), 2);
  assert.equal(generator.trainingGold("diff8", 1, 2), 7);
  assert.equal(generator.trainingGold("sum8", 4, 0), null);
  assert.equal(generator.trainingGold("sum8", 3, 4), null);
  assert.equal(generator.trainingAnswerOk(7, 7), true);
  assert.equal(generator.trainingAnswerOk(7, 6), false);
  assert.deepEqual(generator.trainingTasks(2), generator.trainingTasks(2));
  assert.equal(generator.trainingTasks(2).length, 6);
  assert.deepEqual(generator.trainingTasks(3).slice(0, 3).map((t) => t.id), ["sum8-0", "copyb-1", "diff8-2"]);
  assert.equal(generator.trainingTasks(2)[0].spec.seed, generator.trainingTasks(3)[0].spec.seed);
  assert.deepEqual(generator.trainingTasks(0), []);
});
