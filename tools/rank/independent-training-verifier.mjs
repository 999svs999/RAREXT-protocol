#!/usr/bin/env node
/**
 * independent-training-verifier.mjs — a SECOND implementation of the
 * `training-run` verifier-backed training certificate shape.
 *
 * Different code path from the shipped page layer:
 *   - Node crypto SHA-256 and its own canonical serializer;
 *   - its own Merkle pairing, tensor/vector/leaf digests;
 *   - its own xorshift32 initializer and AdamW update loop written from the
 *     canonical arithmetic specification (ascending-index binary64 sums,
 *     batch-order gradient accumulation, deterministic cyclic batch schedule);
 *   - its own structural validator and independent forward/backward/optimizer
 *     recomputation of every step.
 *
 * The certificate is accepted only if recomputing the entire run from the
 * committed spec and dataset produces a byte-identical proof. Any changed
 * example, witness, loss, gradient norm, root, parameter, count or trace root
 * is refused with a named reason.
 *
 *   node tools/rank/independent-training-verifier.mjs
 */
import { createHash } from "node:crypto";

export const TRAINING_SHAPE = "training-run";
const TENSOR_ORDER = ["E", "W1", "b1", "W2", "b2"];
const PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const SPEC_KEYS = [
  "activation", "batchSize", "dim", "hidden", "optimizer", "seed", "steps", "vocab", "window",
];
const OPTIMIZER_KEYS = ["beta1", "beta2", "clipNorm", "eps", "lr", "name", "weightDecay"];
const DATASET_KEYS = ["examples", "root"];
const EXAMPLE_KEYS = ["input", "target"];
const STATE_KEYS = ["paramRoot", "parameters"];
const PARAM_KEYS = ["E", "W1", "W2", "b1", "b2"];
const COMPUTE_KEYS = [
  "backwardMacs", "examplesProcessed", "forwardMacs",
  "optimizerUpdates", "parameters", "steps", "totalMacs",
];
const STEP_KEYS = [
  "batch", "forward", "forwardRoot", "gradNorm", "gradRoot",
  "index", "loss", "optimizerRoot", "paramRoot", "updateRoot",
];
const FORWARD_KEYS = ["example", "hidden", "logits", "loss", "probs"];
const BOUNDS = {
  vocabMin: 2, vocabMax: 16,
  windowMin: 1, windowMax: 8,
  dimMin: 1, dimMax: 8,
  hiddenMin: 1, hiddenMax: 32,
  batchMin: 1, batchMax: 32,
  stepsMin: 1, stepsMax: 256,
  examplesMin: 1, examplesMax: 512,
};

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isHex64 = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

function sameKeys(value, keys) {
  if (!isObject(value)) return false;
  const got = Object.keys(value).sort();
  if (got.length !== keys.length) return false;
  for (let i = 0; i < keys.length; i += 1) if (got[i] !== keys[i]) return false;
  return true;
}

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
}

function tensorDigest(name, values) {
  return sha256("rarext.train.tensor.v1\n" + name + "\n"
    + JSON.stringify(Array.from(values)));
}

function vectorDigest(label, values) {
  return sha256("rarext.train.vector.v1\n" + label + "\n"
    + JSON.stringify(Array.from(values)));
}

function leaf(tag, value) {
  return sha256("rarext.train.leaf.v1\n" + tag + "\n" + canonical(value));
}

function merkle(leaves) {
  let level = leaves.slice();
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) {
        next.push(sha256("rarext.train.node.v1\n" + level[i] + "\n" + level[i + 1]));
      } else {
        next.push(level[i]);
      }
    }
    level = next;
  }
  return level[0];
}

function tensorsRoot(tag, tensors) {
  return merkle(TENSOR_ORDER.map((name) =>
    leaf(tag, { name, digest: tensorDigest(name, tensors[name]) })));
}

function optimizerRoot(m, v) {
  const leaves = [];
  for (const name of TENSOR_ORDER) {
    leaves.push(leaf("m", { name, digest: tensorDigest("m." + name, m[name]) }));
  }
  for (const name of TENSOR_ORDER) {
    leaves.push(leaf("v", { name, digest: tensorDigest("v." + name, v[name]) }));
  }
  return merkle(leaves);
}

function shapesFor(spec) {
  const { vocab: V, window: K, dim: D, hidden: H } = spec;
  return { E: V * D, W1: K * D * H, b1: H, W2: H * V, b2: V };
}

function specError(spec) {
  if (!sameKeys(spec, SPEC_KEYS)) return "spec keys do not match the training-run shape";
  if (spec.activation !== "tanh") return "unsupported activation";
  const integerIn = (value, lo, hi) =>
    Number.isSafeInteger(value) && value >= lo && value <= hi;
  if (!integerIn(spec.vocab, BOUNDS.vocabMin, BOUNDS.vocabMax)) return "vocab out of bounds";
  if (!integerIn(spec.window, BOUNDS.windowMin, BOUNDS.windowMax)) return "window out of bounds";
  if (!integerIn(spec.dim, BOUNDS.dimMin, BOUNDS.dimMax)) return "dim out of bounds";
  if (!integerIn(spec.hidden, BOUNDS.hiddenMin, BOUNDS.hiddenMax)) return "hidden out of bounds";
  if (!integerIn(spec.batchSize, BOUNDS.batchMin, BOUNDS.batchMax)) return "batchSize out of bounds";
  if (!integerIn(spec.steps, BOUNDS.stepsMin, BOUNDS.stepsMax)) return "steps out of bounds";
  if (!Number.isSafeInteger(spec.seed) || spec.seed < 1 || spec.seed > 0xffffffff) {
    return "seed out of bounds";
  }
  const opt = spec.optimizer;
  if (!sameKeys(opt, OPTIMIZER_KEYS)) return "optimizer keys do not match the training-run shape";
  if (opt.name !== "adamw") return "unsupported optimizer";
  if (!isFiniteNumber(opt.lr) || opt.lr <= 0 || opt.lr > 1) return "lr out of bounds";
  if (!isFiniteNumber(opt.beta1) || opt.beta1 < 0 || opt.beta1 >= 1) return "beta1 out of bounds";
  if (!isFiniteNumber(opt.beta2) || opt.beta2 < 0 || opt.beta2 >= 1) return "beta2 out of bounds";
  if (!isFiniteNumber(opt.eps) || opt.eps <= 0) return "eps out of bounds";
  if (!isFiniteNumber(opt.weightDecay) || opt.weightDecay < 0 || opt.weightDecay > 1) {
    return "weightDecay out of bounds";
  }
  if (!isFiniteNumber(opt.clipNorm) || opt.clipNorm <= 0 || opt.clipNorm > 1e6) {
    return "clipNorm out of bounds";
  }
  return null;
}

function examplesError(examples, spec) {
  if (!Array.isArray(examples)) return "dataset examples are not an array";
  if (examples.length < BOUNDS.examplesMin || examples.length > BOUNDS.examplesMax) {
    return "dataset example count out of bounds";
  }
  if (spec.batchSize > examples.length) return "batch size exceeds dataset size";
  for (const example of examples) {
    if (!sameKeys(example, EXAMPLE_KEYS)) return "example keys do not match the training-run shape";
    if (!Array.isArray(example.input) || example.input.length !== spec.window) {
      return "example input length does not equal window";
    }
    for (const token of example.input) {
      if (!Number.isSafeInteger(token) || token < 0 || token >= spec.vocab) {
        return "example input token out of range";
      }
    }
    if (!Number.isSafeInteger(example.target)
      || example.target < 0 || example.target >= spec.vocab) {
      return "example target out of range";
    }
  }
  return null;
}

function normalizeSpec(spec) {
  return {
    activation: spec.activation,
    batchSize: spec.batchSize,
    dim: spec.dim,
    hidden: spec.hidden,
    optimizer: {
      beta1: spec.optimizer.beta1,
      beta2: spec.optimizer.beta2,
      clipNorm: spec.optimizer.clipNorm,
      eps: spec.optimizer.eps,
      lr: spec.optimizer.lr,
      name: spec.optimizer.name,
      weightDecay: spec.optimizer.weightDecay,
    },
    seed: spec.seed,
    steps: spec.steps,
    vocab: spec.vocab,
    window: spec.window,
  };
}

function normalizeExamples(examples) {
  return examples.map((example) => ({
    input: example.input.slice(),
    target: example.target,
  }));
}

function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

function initialize(spec) {
  const shapes = shapesFor(spec);
  const next = prng(spec.seed);
  const draw = (scale) => (next() * 2 - 1) * scale;
  const params = {
    E: new Float64Array(shapes.E),
    W1: new Float64Array(shapes.W1),
    b1: new Float64Array(shapes.b1),
    W2: new Float64Array(shapes.W2),
    b2: new Float64Array(shapes.b2),
  };
  const spanW1 = Math.sqrt(6 / (spec.window * spec.dim));
  const spanW2 = Math.sqrt(6 / spec.hidden);
  for (let i = 0; i < params.E.length; i += 1) params.E[i] = draw(0.1);
  for (let i = 0; i < params.W1.length; i += 1) params.W1[i] = draw(spanW1);
  for (let i = 0; i < params.W2.length; i += 1) params.W2[i] = draw(spanW2);
  return params;
}

function plain(params) {
  return {
    E: Array.from(params.E),
    W1: Array.from(params.W1),
    b1: Array.from(params.b1),
    W2: Array.from(params.W2),
    b2: Array.from(params.b2),
  };
}

function allFinite(values) {
  for (let i = 0; i < values.length; i += 1) if (!Number.isFinite(values[i])) return false;
  return true;
}

function forwardExample(spec, params, input) {
  const { vocab: V, window: K, dim: D, hidden: H } = spec;
  const xcat = new Float64Array(K * D);
  for (let k = 0; k < K; k += 1) {
    const token = input[k];
    for (let d = 0; d < D; d += 1) xcat[k * D + d] = params.E[token * D + d];
  }
  const hidden = new Float64Array(H);
  for (let h = 0; h < H; h += 1) {
    let acc = params.b1[h];
    for (let i = 0; i < K * D; i += 1) acc += xcat[i] * params.W1[i * H + h];
    hidden[h] = Math.tanh(acc);
  }
  const logits = new Float64Array(V);
  let high = -Infinity;
  for (let v = 0; v < V; v += 1) {
    let acc = params.b2[v];
    for (let h = 0; h < H; h += 1) acc += hidden[h] * params.W2[h * V + v];
    logits[v] = acc;
    if (acc > high) high = acc;
  }
  const probs = new Float64Array(V);
  let sum = 0;
  for (let v = 0; v < V; v += 1) {
    probs[v] = Math.exp(logits[v] - high);
    sum += probs[v];
  }
  for (let v = 0; v < V; v += 1) probs[v] /= sum;
  if (!allFinite(hidden) || !allFinite(logits) || !allFinite(probs)
    || !Number.isFinite(sum) || sum <= 0) return null;
  return { xcat, hidden, logits, probs };
}

function datasetRoot(examples) {
  return merkle(examples.map((example, index) =>
    leaf("example", { index, input: example.input, target: example.target })));
}

function planRootFor(spec, examples, initParamRoot) {
  return sha256("rarext.train.plan.v1\n" + canonical({
    spec,
    datasetRoot: datasetRoot(examples),
    initParamRoot,
  }));
}

function traceRootFor(proof) {
  const leaves = [
    leaf("plan", { planRoot: proof.planRoot }),
    leaf("spec", proof.spec),
    leaf("dataset", { root: proof.dataset.root, count: proof.dataset.examples.length }),
    leaf("init", { paramRoot: proof.init.paramRoot }),
    leaf("compute", proof.compute),
  ];
  for (const step of proof.steps) {
    leaves.push(leaf("step", {
      index: step.index,
      batch: step.batch,
      loss: step.loss,
      gradNorm: step.gradNorm,
      forwardRoot: step.forwardRoot,
      gradRoot: step.gradRoot,
      updateRoot: step.updateRoot,
      optimizerRoot: step.optimizerRoot,
      paramRoot: step.paramRoot,
    }));
  }
  leaves.push(leaf("final", { paramRoot: proof.final.paramRoot }));
  return merkle(leaves);
}

function runTraining(spec, examples) {
  if (specError(spec) !== null || examplesError(examples, spec) !== null) return null;
  const s = normalizeSpec(spec);
  const data = normalizeExamples(examples);
  const shapes = shapesFor(s);
  const { vocab: V, window: K, dim: D, hidden: H } = s;
  const opt = s.optimizer;
  let parameterCount = 0;
  for (const name of TENSOR_ORDER) parameterCount += shapes[name];

  const examplesRoot = datasetRoot(data);
  const params = initialize(s);
  const initPlain = plain(params);
  const initParamRoot = tensorsRoot("param", params);
  const planRoot = planRootFor(s, data, initParamRoot);
  const m = {};
  const v = {};
  for (const name of TENSOR_ORDER) {
    m[name] = new Float64Array(shapes[name]);
    v[name] = new Float64Array(shapes[name]);
  }
  const steps = [];
  let examplesProcessed = 0;

  for (let t = 0; t < s.steps; t += 1) {
    const batch = [];
    for (let j = 0; j < s.batchSize; j += 1) {
      batch.push((t * s.batchSize + j) % data.length);
    }
    const forward = [];
    const rows = [];
    let lossTotal = 0;
    for (let j = 0; j < batch.length; j += 1) {
      const exampleIndex = batch[j];
      const example = data[exampleIndex];
      const row = forwardExample(s, params, example.input);
      if (!row) return null;
      const p = row.probs[example.target];
      if (!(p > 0)) return null;
      const loss = -Math.log(p);
      if (!Number.isFinite(loss)) return null;
      lossTotal += loss;
      rows.push(row);
      forward.push({
        example: exampleIndex,
        hidden: vectorDigest("hidden", row.hidden),
        logits: vectorDigest("logits", row.logits),
        loss,
        probs: vectorDigest("probs", row.probs),
      });
    }
    const loss = lossTotal / batch.length;
    if (!Number.isFinite(loss)) return null;

    const grads = {};
    const updates = {};
    for (const name of TENSOR_ORDER) {
      grads[name] = new Float64Array(shapes[name]);
      updates[name] = new Float64Array(shapes[name]);
    }
    for (let j = 0; j < batch.length; j += 1) {
      const example = data[batch[j]];
      const row = rows[j];
      const dlogits = new Float64Array(V);
      for (let vi = 0; vi < V; vi += 1) {
        dlogits[vi] = (row.probs[vi] - (vi === example.target ? 1 : 0)) / batch.length;
      }
      const dz = new Float64Array(H);
      for (let h = 0; h < H; h += 1) {
        let acc = 0;
        for (let vi = 0; vi < V; vi += 1) {
          const dv = dlogits[vi];
          grads.W2[h * V + vi] += row.hidden[h] * dv;
          acc += params.W2[h * V + vi] * dv;
        }
        dz[h] = acc * (1 - row.hidden[h] * row.hidden[h]);
      }
      for (let vi = 0; vi < V; vi += 1) grads.b2[vi] += dlogits[vi];
      for (let i = 0; i < K * D; i += 1) {
        const xi = row.xcat[i];
        for (let h = 0; h < H; h += 1) grads.W1[i * H + h] += xi * dz[h];
      }
      for (let h = 0; h < H; h += 1) grads.b1[h] += dz[h];
      const dxcat = new Float64Array(K * D);
      for (let i = 0; i < K * D; i += 1) {
        let acc = 0;
        const base = i * H;
        for (let h = 0; h < H; h += 1) acc += params.W1[base + h] * dz[h];
        dxcat[i] = acc;
      }
      for (let k = 0; k < K; k += 1) {
        for (let d = 0; d < D; d += 1) {
          grads.E[example.input[k] * D + d] += dxcat[k * D + d];
        }
      }
    }
    let squared = 0;
    for (const name of TENSOR_ORDER) {
      const g = grads[name];
      for (let i = 0; i < g.length; i += 1) squared += g[i] * g[i];
    }
    const gradNorm = Math.sqrt(squared);
    if (!Number.isFinite(gradNorm)) return null;
    const factor = gradNorm > opt.clipNorm ? opt.clipNorm / gradNorm : 1;
    const beta1Pow = Math.pow(opt.beta1, t + 1);
    const beta2Pow = Math.pow(opt.beta2, t + 1);
    for (const name of TENSOR_ORDER) {
      const g = grads[name];
      const mm = m[name];
      const vv = v[name];
      const p = params[name];
      const u = updates[name];
      for (let i = 0; i < p.length; i += 1) {
        const gi = g[i] * factor;
        mm[i] = opt.beta1 * mm[i] + (1 - opt.beta1) * gi;
        vv[i] = opt.beta2 * vv[i] + (1 - opt.beta2) * gi * gi;
        const mhat = mm[i] / (1 - beta1Pow);
        const vhat = vv[i] / (1 - beta2Pow);
        const prior = p[i];
        const next = prior - opt.lr * (mhat / (Math.sqrt(vhat) + opt.eps))
          - opt.lr * opt.weightDecay * prior;
        if (!Number.isFinite(next)) return null;
        p[i] = next;
        u[i] = next - prior;
      }
    }
    const forwardRoot = merkle(forward.map((entry, j) =>
      leaf("forward", {
        position: j,
        example: entry.example,
        hidden: entry.hidden,
        logits: entry.logits,
        loss: entry.loss,
        probs: entry.probs,
      })));
    steps.push({
      batch,
      forward,
      forwardRoot,
      gradNorm,
      gradRoot: tensorsRoot("grad", grads),
      index: t,
      loss,
      optimizerRoot: optimizerRoot(m, v),
      paramRoot: tensorsRoot("param", params),
      updateRoot: tensorsRoot("update", updates),
    });
    examplesProcessed += batch.length;
  }

  const finalPlain = plain(params);
  const finalParamRoot = tensorsRoot("param", params);
  const perExample = K * D * H + H * V;
  const forwardMacs = examplesProcessed * perExample;
  const backwardMacs = examplesProcessed * 2 * perExample;
  const compute = {
    backwardMacs,
    examplesProcessed,
    forwardMacs,
    optimizerUpdates: s.steps * parameterCount,
    parameters: parameterCount,
    steps: s.steps,
    totalMacs: forwardMacs + backwardMacs,
  };
  const proof = {
    compute,
    dataset: { examples: data, root: examplesRoot },
    final: { parameters: finalPlain, paramRoot: finalParamRoot },
    init: { parameters: initPlain, paramRoot: initParamRoot },
    planRoot,
    shape: TRAINING_SHAPE,
    spec: s,
    steps,
    traceRoot: "",
  };
  proof.traceRoot = traceRootFor(proof);
  return { proof };
}

export function independentTrainingRun(spec, examples) {
  try {
    return runTraining(spec, examples);
  } catch {
    return null;
  }
}

export function independentTrainingPlanRoot(spec, examples) {
  try {
    if (specError(spec) !== null || examplesError(examples, spec) !== null) return null;
    const s = normalizeSpec(spec);
    const data = normalizeExamples(examples);
    const params = initialize(s);
    return planRootFor(s, data, tensorsRoot("param", params));
  } catch {
    return null;
  }
}

function paramsError(parameters, spec) {
  if (!sameKeys(parameters, PARAM_KEYS)) return "parameter keys do not match the training-run shape";
  const shapes = shapesFor(spec);
  for (const name of TENSOR_ORDER) {
    const values = parameters[name];
    if (!Array.isArray(values) || values.length !== shapes[name]) {
      return `parameter tensor ${name} has the wrong shape`;
    }
    for (const value of values) {
      if (!isFiniteNumber(value)) return `parameter tensor ${name} has a non-finite value`;
    }
  }
  return null;
}

function structureError(proof) {
  if (!sameKeys(proof, PROOF_KEYS)) return "proof does not carry exactly the training-run operands";
  if (proof.shape !== TRAINING_SHAPE) return "wrong proof shape";
  const sErr = specError(proof.spec);
  if (sErr) return `spec: ${sErr}`;
  if (!sameKeys(proof.dataset, DATASET_KEYS)) return "dataset keys do not match the training-run shape";
  if (!isHex64(proof.dataset.root)) return "dataset root is not a digest";
  const eErr = examplesError(proof.dataset.examples, proof.spec);
  if (eErr) return `dataset: ${eErr}`;
  if (!sameKeys(proof.init, STATE_KEYS)) return "init keys do not match the training-run shape";
  if (!isHex64(proof.init.paramRoot)) return "init parameter root is not a digest";
  const initErr = paramsError(proof.init.parameters, proof.spec);
  if (initErr) return `init: ${initErr}`;
  if (!sameKeys(proof.final, STATE_KEYS)) return "final keys do not match the training-run shape";
  if (!isHex64(proof.final.paramRoot)) return "final parameter root is not a digest";
  const finalErr = paramsError(proof.final.parameters, proof.spec);
  if (finalErr) return `final: ${finalErr}`;
  if (!isHex64(proof.planRoot)) return "plan root is not a digest";
  if (!isHex64(proof.traceRoot)) return "trace root is not a digest";
  if (!sameKeys(proof.compute, COMPUTE_KEYS)) return "compute keys do not match the training-run shape";
  for (const key of COMPUTE_KEYS) {
    if (!Number.isSafeInteger(proof.compute[key]) || proof.compute[key] < 0) {
      return `compute.${key} is not a non-negative integer`;
    }
  }
  if (!Array.isArray(proof.steps)) return "steps is not an array";
  if (proof.steps.length !== proof.spec.steps) return "step count does not equal spec.steps";
  const stepCount = proof.steps.length;
  const exampleCount = proof.dataset.examples.length;
  for (let t = 0; t < stepCount; t += 1) {
    const step = proof.steps[t];
    if (!sameKeys(step, STEP_KEYS)) return `step ${t}: keys do not match the training-run shape`;
    if (step.index !== t) return `step ${t}: index mismatch`;
    if (!Array.isArray(step.batch) || step.batch.length !== proof.spec.batchSize) {
      return `step ${t}: batch length mismatch`;
    }
    for (let j = 0; j < step.batch.length; j += 1) {
      const expected = (t * proof.spec.batchSize + j) % exampleCount;
      if (!Number.isSafeInteger(step.batch[j]) || step.batch[j] !== expected) {
        return `step ${t}: batch index does not follow the canonical cyclic schedule`;
      }
    }
    if (!Array.isArray(step.forward) || step.forward.length !== proof.spec.batchSize) {
      return `step ${t}: forward witness count mismatch`;
    }
    for (let j = 0; j < step.forward.length; j += 1) {
      const entry = step.forward[j];
      if (!sameKeys(entry, FORWARD_KEYS)) return `step ${t}: forward witness keys changed`;
      if (entry.example !== step.batch[j]) return `step ${t}: forward witness example mismatch`;
      if (!isHex64(entry.hidden) || !isHex64(entry.logits) || !isHex64(entry.probs)) {
        return `step ${t}: forward witness digest malformed`;
      }
      if (!isFiniteNumber(entry.loss)) return `step ${t}: forward witness loss is not finite`;
    }
    for (const key of ["forwardRoot", "gradRoot", "updateRoot", "optimizerRoot", "paramRoot"]) {
      if (!isHex64(step[key])) return `step ${t}: ${key} is malformed`;
    }
    if (!isFiniteNumber(step.loss)) return `step ${t}: loss is not finite`;
    if (!isFiniteNumber(step.gradNorm) || step.gradNorm < 0) return `step ${t}: gradNorm invalid`;
  }
  return null;
}

export function independentVerifyTraining(cert) {
  if (!sameKeys(cert, ["proof"])) return "malformed certificate envelope";
  const proof = cert.proof;
  const sErr = structureError(proof);
  if (sErr) return sErr;
  let computed;
  try {
    computed = runTraining(proof.spec, proof.dataset.examples);
  } catch {
    return "recomputation failed";
  }
  if (!computed) return "recomputation refused the committed spec or dataset";
  const recomputed = computed.proof;
  if (recomputed.dataset.root !== proof.dataset.root) return "dataset root mismatch";
  if (canonical(recomputed.init) !== canonical(proof.init)) return "initial parameters or root mismatch";
  if (recomputed.planRoot !== proof.planRoot) return "plan root mismatch";
  for (let t = 0; t < recomputed.steps.length; t += 1) {
    if (canonical(recomputed.steps[t]) !== canonical(proof.steps[t])) {
      return `step ${t}: witness does not match recomputation`;
    }
  }
  if (canonical(recomputed.final) !== canonical(proof.final)) return "final parameters or root mismatch";
  if (canonical(recomputed.compute) !== canonical(proof.compute)) return "compute accounting mismatch";
  if (recomputed.traceRoot !== proof.traceRoot) return "trace root mismatch";
  if (canonical(recomputed) !== canonical(proof)) return "proof differs from recomputation";
  return null;
}

export function independentTrainingPredict(spec, parameters, input) {
  try {
    if (specError(spec) !== null) return null;
    if (!Array.isArray(input) || input.length !== spec.window) return null;
    for (const token of input) {
      if (!Number.isSafeInteger(token) || token < 0 || token >= spec.vocab) return null;
    }
    if (paramsError(parameters, spec) !== null) return null;
    const params = {};
    for (const name of TENSOR_ORDER) params[name] = Float64Array.from(parameters[name]);
    const row = forwardExample(spec, params, input);
    if (!row) return null;
    let best = 0;
    for (let v = 1; v < spec.vocab; v += 1) if (row.logits[v] > row.logits[best]) best = v;
    return best;
  } catch {
    return null;
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  console.log("independent training verifier: import and call independentVerifyTraining(cert)");
}
