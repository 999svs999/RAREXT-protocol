#!/usr/bin/env node
/**
 * stacked-transformer.test.mjs — verifier-backed stacked transformer training
 * certificates (`stacked-transformer-training-run`).
 *
 * A stacked-transformer certificate commits to one deterministic training run
 * of a stacked causal multi-head Transformer with LayerNorm: token and
 * positional embeddings, L causal multi-head attention blocks (Q/K/V/O per
 * layer), residual + LayerNorm, tanh feed-forward + second residual +
 * LayerNorm, final-position projection to vocab logits, AdamW and a cyclic
 * batch schedule. The proof commits the pre-committed spec/dataset/init plan
 * root, every step's batch, per-example per-layer attention/context/hidden/out
 * digests plus logits/probs/loss, gradient norm, forward/gradient/update/
 * optimizer/parameter roots, final parameters, exact MAC accounting and a
 * Merkle trace root. The page recomputes every step; the independent
 * implementation uses its own SHA-256, canonical serializer, Merkle pairing,
 * PRNG, stacked multi-head causal-attention forward/backward with LayerNorm
 * and AdamW code and must agree byte-for-byte. Trace certification is reported
 * separately from the model's task accuracy against the generator's own golds.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const page = await import(pathToFileURL(join(REPO, "apps", "web", "public", "entangled.js")).href);
const generator = await import(pathToFileURL(join(REPO, "tools", "rank", "stacked-transformer-tasks.mjs")).href);
const independent = await import(
  pathToFileURL(join(REPO, "tools", "rank", "independent-stacked-transformer-verifier.mjs")).href
);
const indTransformer = await import(
  pathToFileURL(join(REPO, "tools", "rank", "independent-transformer-verifier.mjs")).href
);

const PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const SPEC_KEYS = [
  "activation", "attention", "batchSize", "dim", "heads", "hidden", "layers", "normEps",
  "optimizer", "seed", "steps", "vocab", "window",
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
const FORWARD_KEYS = ["example", "layers", "logits", "loss", "probs"];
const LAYER_KEYS = ["attn", "context", "hidden", "out"];

const sorted = (value) => Object.keys(value).sort();
const canonical = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort()
    .map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
};
const clone = (value) => JSON.parse(JSON.stringify(value));
const flip = (digest) => (digest[0] === "0" ? "1" : "0") + digest.slice(1);
const paramKeysFor = (spec) => {
  const keys = ["E", "P", "Wout", "bout"];
  for (let l = 0; l < spec.layers; l += 1) {
    keys.push(
      `L${l}.Wq`, `L${l}.Wk`, `L${l}.Wv`, `L${l}.Wo`,
      `L${l}.W1`, `L${l}.b1`, `L${l}.W2`, `L${l}.b2`,
      `L${l}.ln1g`, `L${l}.ln1b`, `L${l}.ln2g`, `L${l}.ln2b`,
    );
  }
  return keys.sort();
};

const tasks = generator.stackedTransformerTasks(8);
const task = tasks[0];
const cert = page.certifiedStackedTransformerTrainingRun(task.spec, task.dataset);

test("a stacked transformer run certifies its plan, every layer witness, parameters and MAC accounting", () => {
  assert.ok(cert, "the shipped layer refused its own task");
  assert.deepEqual(sorted(cert), ["proof"]);
  const proof = cert.proof;
  assert.deepEqual(sorted(proof), PROOF_KEYS);
  assert.equal(proof.shape, "stacked-transformer-training-run");
  assert.deepEqual(sorted(proof.spec), SPEC_KEYS);
  assert.deepEqual(sorted(proof.spec.optimizer), OPTIMIZER_KEYS);
  assert.equal(proof.spec.activation, "tanh");
  assert.equal(proof.spec.attention, "causal-multi-head");
  assert.equal(proof.spec.optimizer.name, "adamw");
  assert.equal(proof.spec.layers, 2);
  assert.equal(proof.spec.heads, 2);
  assert.equal(proof.spec.normEps, 1e-5);
  assert.equal(canonical(proof.spec), canonical(task.spec));
  assert.equal(canonical(proof.dataset.examples), canonical(task.dataset));
  assert.equal(proof.dataset.examples.length, 128);

  // Pre-commitment root covers spec, dataset and seeded initialization.
  const plan = page.stackedTransformerTrainingPlanRoot(task.spec, task.dataset);
  assert.match(plan, /^[0-9a-f]{64}$/);
  assert.equal(proof.planRoot, plan);
  assert.equal(independent.independentStackedTransformerTrainingPlanRoot(task.spec, task.dataset), plan);
  for (const digest of [
    proof.dataset.root, proof.init.paramRoot, proof.final.paramRoot,
    proof.planRoot, proof.traceRoot,
  ]) assert.match(digest, /^[0-9a-f]{64}$/);

  // Parameters: token/positional embeddings + two stacked attention/FFN/LayerNorm
  // blocks + output projection.
  assert.deepEqual(sorted(proof.init), ["paramRoot", "parameters"]);
  assert.deepEqual(sorted(proof.final), ["paramRoot", "parameters"]);
  assert.deepEqual(sorted(proof.init.parameters), paramKeysFor(task.spec));
  assert.deepEqual(sorted(proof.final.parameters), paramKeysFor(task.spec));
  assert.notEqual(proof.init.paramRoot, proof.final.paramRoot);
  const { vocab: V, window: K, dim: D, hidden: H, layers: L, heads: M } = task.spec;
  assert.equal(proof.final.parameters.E.length, V * D);
  assert.equal(proof.final.parameters.P.length, K * D);
  for (let l = 0; l < L; l += 1) {
    for (const name of [`L${l}.Wq`, `L${l}.Wk`, `L${l}.Wv`, `L${l}.Wo`]) {
      assert.equal(proof.final.parameters[name].length, D * D);
    }
    assert.equal(proof.final.parameters[`L${l}.W1`].length, D * H);
    assert.equal(proof.final.parameters[`L${l}.b1`].length, H);
    assert.equal(proof.final.parameters[`L${l}.W2`].length, H * D);
    assert.equal(proof.final.parameters[`L${l}.b2`].length, D);
    for (const name of [`ln1g`, `ln1b`, `ln2g`, `ln2b`]) {
      assert.equal(proof.final.parameters[`L${l}.${name}`].length, D);
    }
    // LayerNorm gamma starts at 1 and beta at 0; training may move them.
    for (const d of [0, D - 1]) {
      assert.equal(proof.init.parameters[`L${l}.ln1g`][d], 1);
      assert.equal(proof.init.parameters[`L${l}.ln1b`][d], 0);
      assert.equal(proof.init.parameters[`L${l}.ln2g`][d], 1);
      assert.equal(proof.init.parameters[`L${l}.ln2b`][d], 0);
    }
  }
  assert.equal(proof.final.parameters.Wout.length, D * V);
  assert.equal(proof.final.parameters.bout.length, V);

  // Every step: cyclic batch, per-example per-layer witnesses, roots.
  assert.equal(proof.steps.length, 384);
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
      assert.equal(witness.layers.length, L);
      for (const layer of witness.layers) {
        assert.deepEqual(sorted(layer), LAYER_KEYS);
        for (const digest of [layer.attn, layer.context, layer.hidden, layer.out]) {
          assert.match(digest, /^[0-9a-f]{64}$/);
        }
      }
      for (const digest of [witness.logits, witness.probs]) {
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

  // Exact MAC accounting follows the stacked multi-head + LayerNorm fragment shapes.
  assert.deepEqual(sorted(proof.compute), COMPUTE_KEYS);
  const perExample = L * (4 * K * D * D + K * (K + 1) * D + 2 * K * D * H + 6 * K * D) + D * V;
  assert.equal(perExample, 1408);
  const paramCount = V * D + K * D + L * (4 * D * D + 5 * D + 2 * D * H + H) + D * V + V;
  assert.equal(paramCount, 400);
  assert.equal(proof.compute.parameters, paramCount);
  assert.equal(proof.compute.examplesProcessed, 384 * 8);
  assert.equal(proof.compute.steps, 384);
  assert.equal(proof.compute.forwardMacs, 384 * 8 * perExample);
  assert.equal(proof.compute.backwardMacs, 384 * 8 * 2 * perExample);
  assert.equal(proof.compute.totalMacs, proof.compute.forwardMacs + proof.compute.backwardMacs);
  assert.equal(proof.compute.optimizerUpdates, 384 * paramCount);
  assert.ok(M > 1 && D % M === 0, "multi-head fragment has divisible heads");

  // Two implementations recompute the same proof from the same spec and data.
  assert.equal(page.verifyStackedTransformerTrainingCertificate(cert), true);
  assert.equal(independent.independentVerifyStackedTransformerTraining(cert), null);
  const mine = independent.independentStackedTransformerTrainingRun(task.spec, task.dataset);
  assert.ok(mine);
  assert.equal(canonical(mine.proof), canonical(proof));
  assert.equal(
    independent.independentStackedTransformerTrainingPlanRoot(task.spec, task.dataset),
    page.stackedTransformerTrainingPlanRoot(task.spec, task.dataset),
  );

  // Determinism: the same plan yields a byte-identical certificate.
  assert.equal(canonical(page.certifiedStackedTransformerTrainingRun(task.spec, task.dataset)), canonical(cert));
});

test("the certified stacked model learns the generator's own held-out golds", () => {
  assert.ok(cert);
  let before = 0;
  let after = 0;
  for (const probe of task.probes) {
    const initPred = page.stackedTransformerTrainingModelPredict(task.spec, cert.proof.init.parameters, probe.input);
    const finalPred = page.stackedTransformerTrainingModelPredict(task.spec, cert.proof.final.parameters, probe.input);
    const indPred = independent.independentStackedTransformerTrainingPredict(
      task.spec, cert.proof.final.parameters, probe.input,
    );
    assert.equal(finalPred, indPred);
    if (initPred === probe.gold) before += 1;
    if (finalPred === probe.gold) after += 1;
  }
  assert.equal(after, 16, "trained model agrees with the generator's own golds on all probes");
  assert.ok(after > before, "training improves probe accuracy over the seeded init");
  assert.ok(cert.proof.steps.at(-1).loss < cert.proof.steps[0].loss, "training loss falls");

  // Prediction refuses out-of-fragment inputs and malformed parameters.
  assert.equal(page.stackedTransformerTrainingModelPredict(task.spec, cert.proof.final.parameters, [0, 0, 0]), null);
  assert.equal(page.stackedTransformerTrainingModelPredict(task.spec, cert.proof.final.parameters, [0, 0, 0, 8]), null);
  assert.equal(
    independent.independentStackedTransformerTrainingPredict(task.spec, cert.proof.final.parameters, [8, 0, 0, 0]),
    null,
  );
  const brokenParams = clone(cert.proof.final.parameters);
  brokenParams.E.pop();
  assert.equal(page.stackedTransformerTrainingModelPredict(task.spec, brokenParams, [0, 0, 0, 0]), null);
  assert.equal(
    independent.independentStackedTransformerTrainingPredict(task.spec, brokenParams, [0, 0, 0, 0]),
    null,
  );
  const extraParams = clone(cert.proof.final.parameters);
  extraParams.extra = [];
  assert.equal(page.stackedTransformerTrainingModelPredict(task.spec, extraParams, [0, 0, 0, 0]), null);
  const missingLayerNorm = clone(cert.proof.final.parameters);
  delete missingLayerNorm["L1.ln2b"];
  assert.equal(page.stackedTransformerTrainingModelPredict(task.spec, missingLayerNorm, [0, 0, 0, 0]), null);
  assert.equal(
    independent.independentStackedTransformerTrainingPredict(task.spec, missingLayerNorm, [0, 0, 0, 0]),
    null,
  );
});

test("mutated stacked transformer certificates are rejected by both implementations", () => {
  assert.ok(cert);
  const mutations = [
    ["shape", (c) => { c.proof.shape = "transformer-training-run"; }],
    ["plan root", (c) => { c.proof.planRoot = flip(c.proof.planRoot); }],
    ["trace root", (c) => { c.proof.traceRoot = flip(c.proof.traceRoot); }],
    ["spec attention", (c) => { c.proof.spec.attention = "causal-single-head"; }],
    ["spec heads", (c) => { c.proof.spec.heads += 1; }],
    ["spec layers", (c) => { c.proof.spec.layers += 1; }],
    ["spec hidden", (c) => { c.proof.spec.hidden += 1; }],
    ["spec normEps", (c) => { c.proof.spec.normEps *= 2; }],
    ["spec lr", (c) => { c.proof.spec.optimizer.lr += 0.001; }],
    ["spec seed", (c) => { c.proof.spec.seed += 1; }],
    ["spec batchSize", (c) => { c.proof.spec.batchSize += 1; }],
    ["dataset example", (c) => { c.proof.dataset.examples[0].target = (c.proof.dataset.examples[0].target + 1) % 8; }],
    ["dataset root", (c) => { c.proof.dataset.root = flip(c.proof.dataset.root); }],
    ["init positional embedding", (c) => { c.proof.init.parameters.P[0] += 1e-6; }],
    ["init layernorm beta", (c) => { c.proof.init.parameters["L0.ln1b"][0] += 1e-6; }],
    ["init root", (c) => { c.proof.init.paramRoot = flip(c.proof.init.paramRoot); }],
    ["final query weight", (c) => { c.proof.final.parameters["L0.Wq"][0] += 1e-6; }],
    ["final second layer value weight", (c) => { c.proof.final.parameters["L1.Wv"][0] += 1e-6; }],
    ["final layernorm gamma", (c) => { c.proof.final.parameters["L1.ln2g"][0] += 1e-6; }],
    ["final root", (c) => { c.proof.final.paramRoot = flip(c.proof.final.paramRoot); }],
    ["step loss", (c) => { c.proof.steps[0].loss += 1e-9; }],
    ["step gradNorm", (c) => { c.proof.steps[0].gradNorm += 1e-9; }],
    ["step batch index", (c) => { c.proof.steps[0].batch[0] += 1; }],
    ["step forwardRoot", (c) => { c.proof.steps[0].forwardRoot = flip(c.proof.steps[0].forwardRoot); }],
    ["step gradRoot", (c) => { c.proof.steps[0].gradRoot = flip(c.proof.steps[0].gradRoot); }],
    ["step updateRoot", (c) => { c.proof.steps[0].updateRoot = flip(c.proof.steps[0].updateRoot); }],
    ["step optimizerRoot", (c) => { c.proof.steps[0].optimizerRoot = flip(c.proof.steps[0].optimizerRoot); }],
    ["step paramRoot", (c) => { c.proof.steps[0].paramRoot = flip(c.proof.steps[0].paramRoot); }],
    ["forward attention digest", (c) => { c.proof.steps[0].forward[0].layers[0].attn = flip(c.proof.steps[0].forward[0].layers[0].attn); }],
    ["forward context digest", (c) => { c.proof.steps[0].forward[0].layers[0].context = flip(c.proof.steps[0].forward[0].layers[0].context); }],
    ["forward hidden digest", (c) => { c.proof.steps[0].forward[0].layers[0].hidden = flip(c.proof.steps[0].forward[0].layers[0].hidden); }],
    ["forward out digest", (c) => { c.proof.steps[0].forward[0].layers[0].out = flip(c.proof.steps[0].forward[0].layers[0].out); }],
    ["forward second layer attn", (c) => { c.proof.steps[0].forward[0].layers[1].attn = flip(c.proof.steps[0].forward[0].layers[1].attn); }],
    ["forward logits digest", (c) => { c.proof.steps[0].forward[0].logits = flip(c.proof.steps[0].forward[0].logits); }],
    ["forward probs digest", (c) => { c.proof.steps[0].forward[0].probs = flip(c.proof.steps[0].forward[0].probs); }],
    ["forward example loss", (c) => { c.proof.steps[0].forward[0].loss += 1e-9; }],
    ["forward layer removed", (c) => { c.proof.steps[0].forward[0].layers.pop(); }],
    ["last step witness", (c) => {
      const last = c.proof.steps[c.proof.steps.length - 1];
      last.forward.at(-1).layers[1].attn = flip(last.forward.at(-1).layers[1].attn);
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
    assert.equal(page.verifyStackedTransformerTrainingCertificate(changed), false,
      `page accepted a ${label} mutation`);
    assert.notEqual(independent.independentVerifyStackedTransformerTraining(changed), null,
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
    (() => { const c = clone(cert); c.proof.shape = "training-run"; return c; })(),
    (() => { const c = clone(cert); c.proof.shape = "transformer-training-run"; return c; })(),
    (() => { const c = clone(cert); c.proof.shape = "glassbox-run"; return c; })(),
    (() => { const c = clone(cert); delete c.proof.dataset; return c; })(),
    (() => { const c = clone(cert); delete c.proof.compute; return c; })(),
    (() => { const c = clone(cert); delete c.proof.steps; return c; })(),
    (() => { const c = clone(cert); c.proof.dataset.root = "not-a-root"; return c; })(),
    (() => { const c = clone(cert); c.proof.traceRoot = "not-a-root"; return c; })(),
    (() => { const c = clone(cert); c.proof.final.parameters.E.pop(); return c; })(),
    (() => { const c = clone(cert); c.proof.init.parameters.E[0] = "x"; return c; })(),
    (() => { const c = clone(cert); delete c.proof.final.parameters["L1.ln2b"]; return c; })(),
  ];
  for (const bad of malformed) {
    assert.equal(page.verifyStackedTransformerTrainingCertificate(bad), false);
    assert.notEqual(independent.independentVerifyStackedTransformerTraining(bad), null);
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
    [specWith({ attention: "causal-single-head" }), clone(baseData)],
    [specWith({ activation: "relu" }), clone(baseData)],
    [specWith({ vocab: 17 }), clone(baseData)],
    [specWith({ window: 0 }), clone(baseData)],
    [specWith({ dim: 9 }), clone(baseData)],
    [specWith({ heads: 0 }), clone(baseData)],
    [specWith({ heads: 5, dim: 8 }), clone(baseData)],
    [specWith({ dim: 4, heads: 3 }), clone(baseData)],
    [specWith({ hidden: 0 }), clone(baseData)],
    [specWith({ hidden: 33 }), clone(baseData)],
    [specWith({ layers: 0 }), clone(baseData)],
    [specWith({ layers: 4 }), clone(baseData)],
    [specWith({ normEps: 0 }), clone(baseData)],
    [specWith({ normEps: 0.5 }), clone(baseData)],
    [specWith({ normEps: Number.NaN }), clone(baseData)],
    [specWith({ batchSize: 33 }), clone(baseData)],
    [specWith({ batchSize: 0 }), clone(baseData)],
    [specWith({ steps: 513 }), clone(baseData)],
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
    assert.equal(page.certifiedStackedTransformerTrainingRun(spec, data), null);
    assert.equal(independent.independentStackedTransformerTrainingRun(spec, data), null);
    assert.equal(page.stackedTransformerTrainingPlanRoot(spec, data), null);
    assert.equal(independent.independentStackedTransformerTrainingPlanRoot(spec, data), null);
  }

  // Cross-shape: another layer's certificate is refused by both verifiers and
  // the other training shape's cert is refused here, and vice versa.
  const prosePrompt = "report:\nThe AliceAbleAlpha stall has 4 apples for sale.\nq: How many apples does AliceAbleAlpha have? answer with only the number.\na: ";
  const proseCert = page.certifiedProseContext(prosePrompt);
  assert.ok(proseCert);
  assert.equal(page.verifyStackedTransformerTrainingCertificate(proseCert), false);
  assert.notEqual(independent.independentVerifyStackedTransformerTraining(proseCert), null);
  assert.equal(page.verifyProseContextCertificate(prosePrompt, cert), false);

  const transformerSpec = {
    activation: "tanh", attention: "causal-single-head", batchSize: 8, dim: 4, hidden: 16,
    optimizer: { beta1: 0.9, beta2: 0.999, clipNorm: 5, eps: 1e-8, lr: 0.05, name: "adamw", weightDecay: 0.0001 },
    seed: 7, steps: 1, vocab: 8, window: 4,
  };
  const transformerCert = page.certifiedTransformerTrainingRun(transformerSpec, task.dataset);
  assert.ok(transformerCert);
  assert.equal(page.verifyStackedTransformerTrainingCertificate(transformerCert), false);
  assert.notEqual(independent.independentVerifyStackedTransformerTraining(transformerCert), null);
  assert.equal(page.verifyTransformerTrainingCertificate(cert), false);
  assert.notEqual(indTransformer.independentVerifyTransformerTraining(cert), null);
});

test("the generator computes its own golds deterministically across families", () => {
  assert.equal(tasks.length, 24);
  const counts = new Map();
  for (const t of tasks) {
    counts.set(t.family, (counts.get(t.family) ?? 0) + 1);
    assert.equal(t.spec.steps, 384);
    assert.equal(t.spec.vocab, 8);
    assert.equal(t.spec.window, 4);
    assert.equal(t.spec.dim, 4);
    assert.equal(t.spec.heads, 2);
    assert.equal(t.spec.hidden, 8);
    assert.equal(t.spec.layers, 2);
    assert.equal(t.spec.normEps, 1e-5);
    assert.equal(t.spec.batchSize, 8);
    assert.equal(t.spec.attention, "causal-multi-head");
    assert.equal(t.spec.optimizer.name, "adamw");
    assert.equal(t.spec.optimizer.lr, 0.01);
    assert.equal(t.dataset.length, 128);
    assert.equal(t.probes.length, 16);
    for (const example of t.dataset) {
      assert.equal(example.input.length, 4);
      assert.equal(example.target, generator.stackedTransformerGold(t.family, example.input[0], example.input[1]));
    }
    for (const probe of t.probes) {
      assert.equal(probe.gold, generator.stackedTransformerGold(t.family, probe.input[0], probe.input[1]));
      assert.deepEqual(sorted(probe), ["gold", "input"]);
    }
    // Held-out per (a, b) pair: no probe's distractor pair (d0, d1) appears in
    // training with that same (a, b) pair.
    const trainKeysByPair = new Map();
    for (const example of t.dataset) {
      const pair = example.input[0] + "," + example.input[1];
      const set = trainKeysByPair.get(pair) ?? new Set();
      set.add(example.input[2] + "," + example.input[3]);
      trainKeysByPair.set(pair, set);
    }
    for (const probe of t.probes) {
      const pair = probe.input[0] + "," + probe.input[1];
      const key = probe.input[2] + "," + probe.input[3];
      assert.equal(trainKeysByPair.get(pair)?.has(key) ?? false, false);
    }
  }
  assert.deepEqual([...counts.keys()].sort(), [...generator.FAMILIES].sort());
  for (const count of counts.values()) assert.equal(count, 8);
  assert.equal(generator.stackedTransformerGold("copya", 3, 0), 3);
  assert.equal(generator.stackedTransformerGold("copyb", 3, 2), 2);
  assert.equal(generator.stackedTransformerGold("copyplus", 3, 1), 4);
  assert.equal(generator.stackedTransformerGold("copyplus", 7, 0), null);
  assert.equal(generator.stackedTransformerGold("copya", 4, 0), null);
  assert.equal(generator.stackedTransformerAnswerOk(4, 4), true);
  assert.equal(generator.stackedTransformerAnswerOk(4, 3), false);
  assert.deepEqual(generator.stackedTransformerTasks(2), generator.stackedTransformerTasks(2));
  assert.equal(generator.stackedTransformerTasks(2).length, 6);
  assert.deepEqual(generator.stackedTransformerTasks(3).slice(0, 3).map((t) => t.id),
    ["copya-0", "copyb-1", "copyplus-2"]);
  assert.deepEqual(generator.stackedTransformerTasks(0), []);
});
