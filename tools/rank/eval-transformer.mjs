#!/usr/bin/env node
/**
 * eval-transformer.mjs — measure CERTIFIED TRANSFORMER TRAINING RUNS.
 *
 * A `transformer-training-run` certificate commits to one complete
 * deterministic training run of a tiny single-head causal Transformer block:
 * the pre-committed spec and dataset roots, seeded token/positional embeddings,
 * every step's batch and per-example witnesses (attention matrix, context,
 * hidden, logits, probs, loss), gradient norm, gradient/update/optimizer/
 * parameter roots, the final parameters and a Merkle trace root. This suite
 * measures five separate things:
 *
 *   1. trace certification: the page and the independent implementation both
 *      recompute byte-identical proofs; determinism;
 *   2. coverage: tasks, steps, examples, witnesses, tensor digests and MACs;
 *   3. the certified model's accuracy on the generator's OWN held-out golds,
 *      before and after training, reported separately from certification;
 *   4. mutations of a valid certificate rejected by BOTH implementations;
 *   5. malformed, out-of-fragment and cross-shape inputs refused by both.
 *
 *   node tools/rank/eval-transformer.mjs
 */
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { availableParallelism } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = resolve(REPO, arg("out", "tools/rank/transformer-training.json"));

const page = await import(pathToFileURL(join(REPO, "apps", "web", "public", "entangled.js")).href);
const gen = await import(pathToFileURL(join(HERE, "transformer-tasks.mjs")).href);
const ind = await import(pathToFileURL(join(HERE, "independent-transformer-verifier.mjs")).href);
const { canonical, transformerMutations, computeTask, computeMutation } = await import(
  pathToFileURL(join(HERE, "transformer-eval-shared.mjs")).href
);


// Parallel harness: the same shared functions run in a fixed worker pool
// (results aggregated in input order) or sequentially with --sequential.
// The receipt and stdout are byte-identical either way.
const sequential = args.includes("--sequential");
const POOL_SIZE = sequential ? 0 : Math.max(1, Math.min(8, availableParallelism() - 1));
let pool = null;
if (POOL_SIZE > 0) {
  const { createPool } = await import(pathToFileURL(join(HERE, "stacked-eval-pool.mjs")).href);
  pool = createPool(join(HERE, "transformer-eval-worker.mjs"), POOL_SIZE);
}
const runJobs = async (jobs) => {
  if (pool) return pool.run(jobs);
  return jobs.map((job) => job.kind === "task"
    ? computeTask(page, ind, job.task)
    : computeMutation(page, ind, job.envelope, job.label));
};

let failures = 0;
const fail = (message) => { failures += 1; console.log(`  [FAIL] ${message}`); };
const ok = (message) => console.log(`  [ok] ${message}`);

const PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const SPEC_KEYS = [
  "activation", "attention", "batchSize", "dim", "hidden", "optimizer", "seed", "steps", "vocab", "window",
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
const FORWARD_KEYS = ["attn", "context", "example", "hidden", "logits", "loss", "probs"];

const sameKeys = (value, keys) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const got = Object.keys(value).sort();
  return got.length === keys.length && got.every((key, i) => key === keys[i]);
};
const hex64 = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const clone = (value) => JSON.parse(JSON.stringify(value));
const flip = (digest) => (digest[0] === "0" ? "1" : "0") + digest.slice(1);

const suiteTasks = gen.transformerTasks(8);
console.log(`\nCERTIFIED TRANSFORMER TRAINING RUNS — ${suiteTasks.length} held-out tasks over ${gen.FAMILIES.length} families`);

// ── 1. certification, coverage, agreement and model accuracy ────────────────
const byFamily = new Map();
const familySlot = (name) => {
  const slot = byFamily.get(name) ?? {
    tasks: 0, certified: 0, pageVerified: 0, independentVerified: 0,
    probes: 0, exact: 0, beforeExact: 0, lossStartSum: 0, lossEndSum: 0,
  };
  byFamily.set(name, slot);
  return slot;
};
let certified = 0, pageVerified = 0, independentVerified = 0, independentCanonicalEqual = 0;
let deterministic = 0, probeTotal = 0, probeExact = 0, beforeExact = 0;
let predictionAgreement = 0, predictionsChecked = 0;
let totalSteps = 0, totalDatasetExamples = 0, totalExamplesProcessed = 0;
let totalForwardWitnesses = 0, totalVectorDigests = 0, totalTensorDigests = 0;
let totalForwardMacs = 0, totalBackwardMacs = 0, totalMacs = 0, totalOptimizerUpdates = 0;
let parametersPerTask = null, totalParameterInstances = 0;
let lossStartSum = 0, lossEndSum = 0, lossDecreaseTasks = 0;
let minSteps = Infinity, maxSteps = 0, minExamples = Infinity, maxExamples = 0;
let sampleCert = null, sampleTask = null, sampleCoverage = null;
let allProbesAgree = true;


// Phase 1 — every task's expensive checks, computed by the pool (or the
// identical in-process fallback), then aggregated in input order below.
const taskResults = await runJobs(suiteTasks.map((task) => ({ kind: "task", task })));

for (const [taskIndex, task] of suiteTasks.entries()) {
  const pre = taskResults[taskIndex];
  if (!pre || pre.error) { fail(`${task.id}: a worker failed to process this task (${pre?.error ?? "no result"})`); continue; }
  const slot = familySlot(task.family);
  slot.tasks += 1;
  const cert = pre.cert;
  if (!cert) { fail(`${task.id}: the page refused its own transformer training task`); continue; }
  const proof = cert.proof;
  if (!sameKeys(cert, ["proof"])) { fail(`${task.id}: certificate envelope keys changed`); continue; }
  if (!sameKeys(proof, PROOF_KEYS)) { fail(`${task.id}: proof keys do not match the transformer shape`); continue; }
  if (proof.shape !== "transformer-training-run") { fail(`${task.id}: wrong shape ${proof.shape}`); continue; }
  if (!sameKeys(proof.spec, SPEC_KEYS)) { fail(`${task.id}: spec keys do not match the transformer shape`); continue; }
  if (!sameKeys(proof.spec.optimizer, OPTIMIZER_KEYS)) { fail(`${task.id}: optimizer keys changed`); continue; }
  if (proof.spec.attention !== "causal-single-head") { fail(`${task.id}: attention declaration changed`); continue; }
  if (canonical(proof.spec) !== canonical(task.spec)) { fail(`${task.id}: spec does not match the generator task`); continue; }
  if (proof.dataset.examples.length !== task.dataset.length
    || canonical(proof.dataset.examples) !== canonical(task.dataset)) {
    fail(`${task.id}: dataset does not match the generator task`); continue;
  }
  if (!hex64(proof.dataset.root) || !hex64(proof.init.paramRoot) || !hex64(proof.final.paramRoot)
    || !hex64(proof.planRoot) || !hex64(proof.traceRoot)) {
    fail(`${task.id}: a top-level digest is malformed`); continue;
  }
  const planPage = pre.planPage;
  const planInd = pre.planInd;
  if (!hex64(planPage) || planPage !== planInd || proof.planRoot !== planPage) {
    fail(`${task.id}: plan pre-commitment root disagreement`); continue;
  }
  if (!sameKeys(proof.steps[0], STEP_KEYS)) { fail(`${task.id}: step keys changed`); continue; }
  if (proof.steps.length !== task.spec.steps) { fail(`${task.id}: step count mismatch`); continue; }
  if (proof.init.paramRoot === proof.final.paramRoot) {
    fail(`${task.id}: training did not move the parameters`); continue;
  }
  const paramCount = 328;
  const K = task.spec.window, D = task.spec.dim, H = task.spec.hidden, V = task.spec.vocab;
  const forwardMacsPerExample = 3 * K * D * D + K * (K + 1) * D + D * D + D * H + H * V;
  const expectedProcessed = task.spec.steps * task.spec.batchSize;
  const expectedForward = expectedProcessed * forwardMacsPerExample;
  const expectedBackward = expectedProcessed * 2 * forwardMacsPerExample;
  const expectedCompute = {
    backwardMacs: expectedBackward,
    examplesProcessed: expectedProcessed,
    forwardMacs: expectedForward,
    optimizerUpdates: task.spec.steps * paramCount,
    parameters: paramCount,
    steps: task.spec.steps,
    totalMacs: expectedForward + expectedBackward,
  };
  if (!sameKeys(proof.compute, COMPUTE_KEYS) || canonical(proof.compute) !== canonical(expectedCompute)) {
    fail(`${task.id}: compute accounting does not follow the fragment shapes`); continue;
  }
  let shapeOk = true;
  for (let t = 0; t < proof.steps.length && shapeOk; t += 1) {
    const step = proof.steps[t];
    if (!sameKeys(step, STEP_KEYS) || step.index !== t) { shapeOk = false; break; }
    if (!Array.isArray(step.batch) || step.batch.length !== task.spec.batchSize) { shapeOk = false; break; }
    if (!Array.isArray(step.forward) || step.forward.length !== task.spec.batchSize) { shapeOk = false; break; }
    for (let j = 0; j < step.batch.length; j += 1) {
      const expected = (t * task.spec.batchSize + j) % task.dataset.length;
      if (step.batch[j] !== expected) { shapeOk = false; break; }
      const witness = step.forward[j];
      if (!sameKeys(witness, FORWARD_KEYS) || witness.example !== step.batch[j]
        || !hex64(witness.attn) || !hex64(witness.context) || !hex64(witness.hidden)
        || !hex64(witness.logits) || !hex64(witness.probs)
        || !Number.isFinite(witness.loss)) { shapeOk = false; break; }
    }
    for (const key of ["forwardRoot", "gradRoot", "updateRoot", "optimizerRoot", "paramRoot"]) {
      if (!hex64(step[key])) { shapeOk = false; break; }
    }
    if (!Number.isFinite(step.loss) || !Number.isFinite(step.gradNorm) || step.gradNorm < 0) {
      shapeOk = false;
    }
  }
  if (!shapeOk) { fail(`${task.id}: a step or witness is malformed`); continue; }
  const lossStart = proof.steps[0].loss;
  const lossEnd = proof.steps[proof.steps.length - 1].loss;
  if (!(lossEnd < lossStart)) { fail(`${task.id}: training loss did not fall`); continue; }

  const verifiedPage = pre.verifiedPage;
  if (!verifiedPage) { fail(`${task.id}: the page refused its own certificate`); continue; }
  const whyInd = pre.whyInd;
  if (whyInd !== null) { fail(`${task.id}: independent verifier refused: ${whyInd}`); continue; }
  if (!pre.indEqual) {
    fail(`${task.id}: independent run is not byte-identical`); continue;
  }
  if (!pre.againEqual) {
    fail(`${task.id}: repeated certification is not deterministic`); continue;
  }

  // Probe accuracy against the generator's OWN golds, before and after training.
  let exact = 0, before = 0;
  for (let probeIndex = 0; probeIndex < task.probes.length; probeIndex += 1) {
    const probe = task.probes[probeIndex];
    const beforePred = pre.predictions[probeIndex].beforePred;
    const afterPage = pre.predictions[probeIndex].afterPage;
    const afterInd = pre.predictions[probeIndex].afterInd;
    predictionsChecked += 1;
    if (afterPage === afterInd) predictionAgreement += 1;
    else allProbesAgree = false;
    if (afterPage === probe.gold) exact += 1;
    if (beforePred === probe.gold) before += 1;
  }

  certified += 1; pageVerified += 1; independentVerified += 1;
  independentCanonicalEqual += 1; deterministic += 1;
  slot.certified += 1; slot.pageVerified += 1; slot.independentVerified += 1;
  slot.probes += task.probes.length;
  slot.exact += exact;
  slot.beforeExact += before;
  slot.lossStartSum += lossStart;
  slot.lossEndSum += lossEnd;
  probeTotal += task.probes.length;
  probeExact += exact;
  beforeExact += before;
  const nSteps = proof.spec.steps;
  const batch = proof.spec.batchSize;
  const nExamples = proof.dataset.examples.length;
  totalSteps += nSteps;
  totalDatasetExamples += nExamples;
  totalExamplesProcessed += proof.compute.examplesProcessed;
  totalForwardWitnesses += nSteps * batch;
  totalVectorDigests += nSteps * batch * 5;
  totalTensorDigests += nSteps * 50;
  totalForwardMacs += proof.compute.forwardMacs;
  totalBackwardMacs += proof.compute.backwardMacs;
  totalMacs += proof.compute.totalMacs;
  totalOptimizerUpdates += proof.compute.optimizerUpdates;
  parametersPerTask = proof.compute.parameters;
  totalParameterInstances += proof.compute.parameters;
  lossStartSum += lossStart;
  lossEndSum += lossEnd;
  if (lossEnd < lossStart) lossDecreaseTasks += 1;
  minSteps = Math.min(minSteps, nSteps);
  maxSteps = Math.max(maxSteps, nSteps);
  minExamples = Math.min(minExamples, nExamples);
  maxExamples = Math.max(maxExamples, nExamples);
  if (!sampleCert) {
    sampleCert = cert;
    sampleTask = task;
    sampleCoverage = {
      task: task.id,
      family: task.family,
      datasetExamples: nExamples,
      steps: nSteps,
      batchSize: batch,
      parameters: proof.compute.parameters,
      forwardWitnesses: nSteps * batch,
      vectorDigests: nSteps * batch * 5,
      tensorDigests: nSteps * 50,
      forwardMacs: proof.compute.forwardMacs,
      backwardMacs: proof.compute.backwardMacs,
      optimizerUpdates: proof.compute.optimizerUpdates,
      totalMacs: proof.compute.totalMacs,
      lossStart,
      lossEnd,
      planRoot: proof.planRoot,
      traceRoot: proof.traceRoot,
    };
  }
  if (task.id === suiteTasks[0].id) sampleCert = cert;
}

if (certified === suiteTasks.length) {
  ok(`${certified}/${suiteTasks.length} runs certified across ${gen.FAMILIES.length}/${gen.FAMILIES.length} families`);
  ok(`${pageVerified}/${suiteTasks.length} certificates verify on the page`);
  ok(`${independentVerified}/${suiteTasks.length} certificates re-verify under the independent implementation (own crypto, Merkle, PRNG, causal attention forward/backward/AdamW)`);
  ok(`${independentCanonicalEqual}/${suiteTasks.length} independent runs are byte-identical to the certified proof`);
  ok(`${deterministic}/${suiteTasks.length} repeated certifications are byte-identical`);
  ok(`coverage: ${totalSteps} training steps · ${totalDatasetExamples} dataset examples · ${totalExamplesProcessed} example passes · ${totalForwardWitnesses} per-example forward witnesses · ${totalVectorDigests} vector digests · ${totalTensorDigests} tensor digests · ${totalMacs.toLocaleString("en-US")} MACs (${totalForwardMacs.toLocaleString("en-US")} forward + ${totalBackwardMacs.toLocaleString("en-US")} backward) · ${totalOptimizerUpdates.toLocaleString("en-US")} optimizer parameter updates`);
  ok(`answer accuracy (separate from trace certification): ${probeExact}/${probeTotal} held-out probes equal the generator's own golds after training; ${beforeExact}/${probeTotal} before training`);
  ok(`model-prediction agreement between page and independent implementation: ${predictionAgreement}/${predictionsChecked} probes agree; loss fell on ${lossDecreaseTasks}/${suiteTasks.length} runs (mean ${(lossStartSum / certified).toFixed(3)} → ${(lossEndSum / certified).toFixed(4)})`);
}

// ── 2. mutations rejected by BOTH implementations ───────────────────────────
const M = sampleCert;
const mutations = transformerMutations;

if (pool) await pool.broadcast({ kind: "init", envelope: M });
const mutationResults = await runJobs(mutations.map(([label]) => ({
  kind: "mutation",
  label,
  envelope: pool ? undefined : M,
})));

let mutationRejected = 0;
const mutationFailures = [];
for (let mutationIndex = 0; mutationIndex < mutations.length; mutationIndex += 1) {
  const [label] = mutations[mutationIndex];
  const result = mutationResults[mutationIndex];
  if (!result || result.error) {
    fail(`mutation check failed to run: ${label} (${result?.error ?? "no result"})`);
    continue;
  }
  const pageRejected = result.pageRejected;
  const indWhy = result.indWhy;
  const indRejected = typeof indWhy === "string" && indWhy.length > 0;
  if (pageRejected && indRejected) mutationRejected += 1;
  else {
    mutationFailures.push({ label, pageRejected, indWhy });
    fail(`mutation not rejected by both: ${label} (page ${pageRejected ? "rejected" : "ACCEPTED"}, independent ${indWhy ?? "ACCEPTED"})`);
  }
}
if (mutationRejected === mutations.length) {
  ok(`${mutationRejected}/${mutations.length} mutations rejected by both implementations — 0 false accepts`);
}
if (pool) await pool.close();

// ── 3. producer refusals: malformed/out-of-fragment plans ───────────────────
const baseSpec = sampleTask.spec;
const baseData = sampleTask.dataset;
const specWith = (patch) => ({ ...clone(baseSpec), ...patch });
const optWith = (patch) => ({ ...clone(baseSpec), optimizer: { ...clone(baseSpec.optimizer), ...patch } });
const dataWith = (index, patch) => {
  const data = clone(baseData);
  data[index] = { ...data[index], ...patch };
  return data;
};
const producerRefusals = [
  ["null spec", () => [null, clone(baseData)]],
  ["spec missing attention", () => { const s = specWith({}); delete s.attention; return [s, clone(baseData)]; }],
  ["spec extra field", () => [specWith({ extra: 1 }), clone(baseData)]],
  ["unsupported activation", () => [specWith({ activation: "relu" }), clone(baseData)]],
  ["unsupported attention", () => [specWith({ attention: "multi-head" }), clone(baseData)]],
  ["unsupported optimizer", () => [optWith({ name: "sgd" }), clone(baseData)]],
  ["optimizer extra key", () => { const s = optWith({}); s.optimizer.extra = 1; return [s, clone(baseData)]; }],
  ["vocab below bound", () => [specWith({ vocab: 1 }), clone(baseData)]],
  ["vocab above bound", () => [specWith({ vocab: 17 }), clone(baseData)]],
  ["window zero", () => [specWith({ window: 0 }), clone(baseData)]],
  ["window above bound", () => [specWith({ window: 9 }), clone(baseData)]],
  ["dim above bound", () => [specWith({ dim: 9 }), clone(baseData)]],
  ["hidden zero", () => [specWith({ hidden: 0 }), clone(baseData)]],
  ["hidden above bound", () => [specWith({ hidden: 33 }), clone(baseData)]],
  ["batchSize zero", () => [specWith({ batchSize: 0 }), clone(baseData)]],
  ["batchSize above bound", () => [specWith({ batchSize: 33 }), clone(baseData)]],
  ["steps zero", () => [specWith({ steps: 0 }), clone(baseData)]],
  ["steps above bound", () => [specWith({ steps: 257 }), clone(baseData)]],
  ["seed zero", () => [specWith({ seed: 0 }), clone(baseData)]],
  ["fractional seed", () => [specWith({ seed: 1.5 }), clone(baseData)]],
  ["lr zero", () => [optWith({ lr: 0 }), clone(baseData)]],
  ["lr above one", () => [optWith({ lr: 2 }), clone(baseData)]],
  ["beta1 one", () => [optWith({ beta1: 1 }), clone(baseData)]],
  ["beta2 negative", () => [optWith({ beta2: -0.1 }), clone(baseData)]],
  ["eps zero", () => [optWith({ eps: 0 }), clone(baseData)]],
  ["weightDecay negative", () => [optWith({ weightDecay: -0.1 }), clone(baseData)]],
  ["clipNorm zero", () => [optWith({ clipNorm: 0 }), clone(baseData)]],
  ["non-finite lr", () => [optWith({ lr: Number.NaN }), clone(baseData)]],
  ["dataset not array", () => [clone(baseSpec), null]],
  ["empty dataset", () => [clone(baseSpec), []]],
  ["dataset larger than bound", () => [clone(baseSpec), Array.from({ length: 513 }, () => ({ input: [0, 0, 0, 0], target: 0 }))]],
  ["batch larger than dataset", () => [clone(baseSpec), clone(baseData).slice(0, 4)]],
  ["example missing target", () => { const d = clone(baseData); delete d[0].target; return [clone(baseSpec), d]; }],
  ["example extra key", () => [clone(baseSpec), dataWith(0, { note: "x" })]],
  ["token negative", () => [clone(baseSpec), dataWith(0, { input: [-1, 0, 0, 0] })]],
  ["token at vocab", () => [clone(baseSpec), dataWith(0, { input: [8, 0, 0, 0] })]],
  ["token fractional", () => [clone(baseSpec), dataWith(0, { input: [0.5, 0, 0, 0] })]],
  ["wrong input length", () => [clone(baseSpec), dataWith(0, { input: [0, 0, 0] })]],
  ["target at vocab", () => [clone(baseSpec), dataWith(0, { target: 8 })]],
];

let producerRefused = 0;
for (const [label, build] of producerRefusals) {
  const [s, d] = build();
  const pageOut = page.certifiedTransformerTrainingRun(s, d);
  const indOut = ind.independentTransformerTrainingRun(s, d);
  const pagePlan = page.transformerTrainingPlanRoot(s, d);
  const indPlan = ind.independentTransformerTrainingPlanRoot(s, d);
  if (pageOut === null && indOut === null && pagePlan === null && indPlan === null) {
    producerRefused += 1;
  } else {
    fail(`producer did not refuse out-of-fragment input: ${label} (page ${pageOut ? "ACCEPTED" : "null"}, independent ${indOut ? "ACCEPTED" : "null"})`);
  }
}

// ── 4. certificate refusals: malformed, cross-shape, wrong envelope ─────────
const certificateRefusals = [
  ["null", () => null],
  ["empty object", () => ({})],
  ["proof null", () => ({ proof: null })],
  ["proof array", () => ({ proof: [] })],
  ["envelope missing proof key", () => ({ certificate: clone(M.proof) })],
  ["envelope with extra key", () => ({ proof: clone(M.proof), text: "x" })],
  ["cross-shape glassbox-run", () => { const c = clone(M); c.proof.shape = "glassbox-run"; return c; }],
  ["cross-shape training-run", () => { const c = clone(M); c.proof.shape = "training-run"; return c; }],
  ["cross-shape prose-context", () => { const c = clone(M); c.proof.shape = "prose-context"; return c; }],
  ["proof missing dataset", () => { const c = clone(M); delete c.proof.dataset; return c; }],
  ["proof missing compute", () => { const c = clone(M); delete c.proof.compute; return c; }],
  ["proof missing steps", () => { const c = clone(M); delete c.proof.steps; return c; }],
  ["dataset root not digest", () => { const c = clone(M); c.proof.dataset.root = "not-a-root"; return c; }],
  ["trace root not digest", () => { const c = clone(M); c.proof.traceRoot = "not-a-root"; return c; }],
  ["final parameters truncated", () => { const c = clone(M); c.proof.final.parameters.E.pop(); return c; }],
  ["init parameters non-numeric", () => { const c = clone(M); c.proof.init.parameters.E[0] = "x"; return c; }],
];

let certificateRefused = 0;
for (const [label, build] of certificateRefusals) {
  const c = build();
  const pageOut = page.verifyTransformerTrainingCertificate(c);
  const indOut = ind.independentVerifyTransformerTraining(c);
  if (pageOut === false && typeof indOut === "string" && indOut.length > 0) certificateRefused += 1;
  else fail(`certificate verifier did not refuse malformed/cross-shape input: ${label} (page ${pageOut}, independent ${indOut})`);
}
const refusalTotal = producerRefusals.length + certificateRefusals.length;
const refusalPassed = producerRefused + certificateRefused;
if (refusalPassed === refusalTotal) {
  ok(`${refusalPassed}/${refusalTotal} malformed, out-of-fragment and cross-shape cases refused by both implementations (${producerRefusals.length} producer inputs, ${certificateRefusals.length} certificate inputs)`);
}

// ── receipt ─────────────────────────────────────────────────────────────────
const familyRows = [...byFamily.entries()].map(([family, slot]) => ({
  family,
  tasks: slot.tasks,
  certified: slot.certified,
  pageVerified: slot.pageVerified,
  independentVerified: slot.independentVerified,
  probes: slot.probes,
  exact: slot.exact,
  beforeExact: slot.beforeExact,
  meanLossStart: slot.tasks ? slot.lossStartSum / slot.tasks : null,
  meanLossEnd: slot.tasks ? slot.lossEndSum / slot.tasks : null,
}));

const receipt = {
  suite: "transformer-training",
  generatedBy: "tools/rank/eval-transformer.mjs",
  tasks: suiteTasks.length,
  families: gen.FAMILIES,
  certified,
  pageVerified,
  independentVerified,
  independentCanonicalEqual,
  deterministic,
  probes: {
    total: probeTotal,
    exact: probeExact,
    beforeExact,
    byFamily: familyRows,
  },
  predictionAgreement: {
    pageAndIndependentChecked: predictionsChecked,
    matched: predictionAgreement,
    allProbesAgree,
  },
  coverage: {
    totalSteps,
    totalDatasetExamples,
    totalExamplesProcessed,
    parametersPerTask,
    totalParameterInstances,
    totalForwardWitnesses,
    totalVectorDigests,
    totalTensorDigests,
    totalForwardMacs,
    totalBackwardMacs,
    totalMacs,
    totalOptimizerUpdates,
    lossDecreaseTasks,
    minSteps,
    maxSteps,
    minExamples,
    maxExamples,
    meanLossStart: certified ? lossStartSum / certified : null,
    meanLossEnd: certified ? lossEndSum / certified : null,
    sample: sampleCoverage,
  },
  mutations: {
    total: mutations.length,
    rejectedByBoth: mutationRejected,
    representatives: 3,
    failures: mutationFailures,
  },
  refusals: {
    total: refusalTotal,
    refusedByBoth: refusalPassed,
    producer: { total: producerRefusals.length, refused: producerRefused },
    certificate: { total: certificateRefusals.length, refused: certificateRefused },
  },
};

writeFileSync(OUT, JSON.stringify(receipt, null, 2) + "\n");
console.log(`\nRECEIPT ${OUT}`);
if (failures > 0) {
  console.log(`FAILED: ${failures} check(s) failed`);
  process.exit(1);
}
console.log("CERTIFIED TRANSFORMER TRAINING RUNS: all checks passed");
