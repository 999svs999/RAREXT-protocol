#!/usr/bin/env node
/**
 * independent-transformer-verifier.mjs — a SECOND implementation of the
 * `transformer-training-run` verifier-backed training certificate shape.
 *
 * Different code path from the shipped page layer: its own Node crypto SHA-256
 * and canonical serializer, its own Merkle pairing and digest domains, its own
 * xorshift32 initializer, its own causal self-attention forward/backward and
 * AdamW recomputation written from the canonical arithmetic specification, and
 * a structural validator that refuses with a named reason. The certificate is
 * accepted only if recomputing the entire run from the committed spec and
 * dataset reproduces a byte-identical proof.
 *
 *   node tools/rank/independent-transformer-verifier.mjs
 */
import { createHash } from "node:crypto";

export const TRANSFORMER_TRAINING_SHAPE = "transformer-training-run";
const TENSOR_ORDER = ["E", "P", "Wq", "Wk", "Wv", "Wo", "W1", "b1", "W2", "b2"];
const PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const SPEC_KEYS = [
  "activation", "attention", "batchSize", "dim", "hidden", "optimizer", "seed", "steps", "vocab", "window",
];
const OPTIMIZER_KEYS = ["beta1", "beta2", "clipNorm", "eps", "lr", "name", "weightDecay"];
const DATASET_KEYS = ["examples", "root"];
const EXAMPLE_KEYS = ["input", "target"];
const STATE_KEYS = ["paramRoot", "parameters"];
const PARAM_KEYS = ["E", "P", "W1", "W2", "Wk", "Wo", "Wq", "Wv", "b1", "b2"];
const COMPUTE_KEYS = [
  "backwardMacs", "examplesProcessed", "forwardMacs",
  "optimizerUpdates", "parameters", "steps", "totalMacs",
];
const STEP_KEYS = [
  "batch", "forward", "forwardRoot", "gradNorm", "gradRoot",
  "index", "loss", "optimizerRoot", "paramRoot", "updateRoot",
];
const FORWARD_KEYS = ["attn", "context", "example", "hidden", "logits", "loss", "probs"];
const BOUNDS = {
  vocabMin: 2, vocabMax: 16,
  windowMin: 1, windowMax: 8,
  dimMin: 1, dimMax: 8,
  hiddenMin: 1, hiddenMax: 32,
  batchMin: 1, batchMax: 32,
  stepsMin: 1, stepsMax: 256,
  examplesMin: 1, examplesMax: 512,
};

const digest = (text) => createHash("sha256").update(text, "utf8").digest("hex");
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

function serialize(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(serialize).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + serialize(value[key])).join(",") + "}";
}

function tensorDigest(name, values) {
  return digest("rarext.transformer.train.tensor.v1\n" + name + "\n"
    + JSON.stringify(Array.from(values)));
}

function vectorDigest(label, values) {
  return digest("rarext.transformer.train.vector.v1\n" + label + "\n"
    + JSON.stringify(Array.from(values)));
}

function leaf(tag, value) {
  return digest("rarext.transformer.train.leaf.v1\n" + tag + "\n" + serialize(value));
}

function merkleRoot(leaves) {
  let level = leaves.slice();
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) {
        next.push(digest("rarext.transformer.train.node.v1\n" + level[i] + "\n" + level[i + 1]));
      } else {
        next.push(level[i]);
      }
    }
    level = next;
  }
  return level[0];
}

function tensorsRoot(tag, tensors) {
  return merkleRoot(TENSOR_ORDER.map((name) =>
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
  return merkleRoot(leaves);
}

function shapesFor(spec) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  return {
    E: V * D, P: K * D,
    Wq: D * D, Wk: D * D, Wv: D * D, Wo: D * D,
    W1: D * H, b1: H, W2: H * V, b2: V,
  };
}

function specError(spec) {
  if (!sameKeys(spec, SPEC_KEYS)) return "spec keys do not match the transformer-training-run shape";
  if (spec.activation !== "tanh") return "unsupported activation";
  if (spec.attention !== "causal-single-head") return "unsupported attention";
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
  if (!sameKeys(opt, OPTIMIZER_KEYS)) return "optimizer keys do not match the shape";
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
    if (!sameKeys(example, EXAMPLE_KEYS)) return "example keys do not match the shape";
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
    attention: spec.attention,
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
  return examples.map((example) => ({ input: example.input.slice(), target: example.target }));
}

function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0x100000000;
  };
}

function initialize(spec) {
  const shapes = shapesFor(spec);
  const next = prng(spec.seed);
  const draw = (scale) => (next() * 2 - 1) * scale;
  const params = {};
  for (const name of TENSOR_ORDER) params[name] = new Float64Array(shapes[name]);
  const fill = (name, scale) => {
    const array = params[name];
    for (let i = 0; i < array.length; i += 1) array[i] = draw(scale);
  };
  const scaleAttention = Math.sqrt(6 / (spec.dim + spec.dim));
  const scaleW1 = Math.sqrt(6 / (spec.dim + spec.hidden));
  const scaleW2 = Math.sqrt(6 / spec.hidden);
  fill("E", 0.1);
  fill("P", 0.1);
  fill("Wq", scaleAttention);
  fill("Wk", scaleAttention);
  fill("Wv", scaleAttention);
  fill("Wo", scaleAttention);
  fill("W1", scaleW1);
  fill("W2", scaleW2);
  return params;
}

function plain(params) {
  const out = {};
  for (const name of TENSOR_ORDER) out[name] = Array.from(params[name]);
  return out;
}

function allFinite(values) {
  for (let i = 0; i < values.length; i += 1) if (!Number.isFinite(values[i])) return false;
  return true;
}

function softmaxRowInPlace(values, length) {
  let high = -Infinity;
  for (let i = 0; i < length; i += 1) {
    if (values[i] > high) high = values[i];
  }
  let total = 0;
  for (let i = 0; i < length; i += 1) {
    const e = Math.exp(values[i] - high);
    values[i] = e;
    total += e;
  }
  for (let i = 0; i < length; i += 1) values[i] /= total;
  return total;
}

function forwardExample(spec, params, input) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const h = new Float64Array(K * D);
  for (let i = 0; i < K; i += 1) {
    for (let d = 0; d < D; d += 1) {
      h[i * D + d] = params.E[input[i] * D + d] + params.P[i * D + d];
    }
  }
  const q = new Float64Array(K * D);
  const k = new Float64Array(K * D);
  const v = new Float64Array(K * D);
  for (let i = 0; i < K; i += 1) {
    for (let d = 0; d < D; d += 1) {
      let qAcc = 0, kAcc = 0, vAcc = 0;
      for (let e = 0; e < D; e += 1) {
        const he = h[i * D + e];
        qAcc += he * params.Wq[e * D + d];
        kAcc += he * params.Wk[e * D + d];
        vAcc += he * params.Wv[e * D + d];
      }
      q[i * D + d] = qAcc;
      k[i * D + d] = kAcc;
      v[i * D + d] = vAcc;
    }
  }
  const attn = new Float64Array(K * K);
  const scale = 1 / Math.sqrt(D);
  for (let i = 0; i < K; i += 1) {
    const row = new Float64Array(i + 1);
    for (let j = 0; j <= i; j += 1) {
      let dot = 0;
      for (let d = 0; d < D; d += 1) dot += q[i * D + d] * k[j * D + d];
      row[j] = dot * scale;
    }
    softmaxRowInPlace(row, i + 1);
    for (let j = 0; j <= i; j += 1) attn[i * K + j] = row[j];
  }
  const context = new Float64Array(K * D);
  for (let i = 0; i < K; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      const weight = attn[i * K + j];
      for (let d = 0; d < D; d += 1) context[i * D + d] += weight * v[j * D + d];
    }
  }
  const last = K - 1;
  const residual = new Float64Array(D);
  for (let d = 0; d < D; d += 1) {
    let out = 0;
    for (let e = 0; e < D; e += 1) out += context[last * D + e] * params.Wo[e * D + d];
    residual[d] = h[last * D + d] + out;
  }
  const hidden = new Float64Array(H);
  for (let hh = 0; hh < H; hh += 1) {
    let acc = params.b1[hh];
    for (let d = 0; d < D; d += 1) acc += residual[d] * params.W1[d * H + hh];
    hidden[hh] = Math.tanh(acc);
  }
  const logits = new Float64Array(V);
  for (let vv = 0; vv < V; vv += 1) {
    let acc = params.b2[vv];
    for (let hh = 0; hh < H; hh += 1) acc += hidden[hh] * params.W2[hh * V + vv];
    logits[vv] = acc;
  }
  const probs = Float64Array.from(logits);
  const denom = softmaxRowInPlace(probs, V);
  if (!allFinite(h) || !allFinite(q) || !allFinite(k) || !allFinite(v)
    || !allFinite(attn) || !allFinite(context) || !allFinite(residual)
    || !allFinite(hidden) || !allFinite(logits) || !allFinite(probs)
    || !Number.isFinite(denom) || denom <= 0) return null;
  return { h, q, k, v, attn, context, residual, hidden, logits, probs };
}

function datasetRoot(examples) {
  return merkleRoot(examples.map((example, index) =>
    leaf("example", { index, input: example.input, target: example.target })));
}

function planRootFor(spec, examples, initParamRoot) {
  return digest("rarext.transformer.train.plan.v1\n" + serialize({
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
  return merkleRoot(leaves);
}

function backwardExample(spec, params, row, example, grads, weight) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const dlogits = new Float64Array(V);
  for (let vi = 0; vi < V; vi += 1) {
    dlogits[vi] = (row.probs[vi] - (vi === example.target ? 1 : 0)) / weight;
  }
  const dz1 = new Float64Array(H);
  for (let hh = 0; hh < H; hh += 1) {
    let acc = 0;
    for (let vi = 0; vi < V; vi += 1) {
      const dv = dlogits[vi];
      grads.W2[hh * V + vi] += row.hidden[hh] * dv;
      acc += params.W2[hh * V + vi] * dv;
    }
    dz1[hh] = acc * (1 - row.hidden[hh] * row.hidden[hh]);
  }
  for (let vi = 0; vi < V; vi += 1) grads.b2[vi] += dlogits[vi];

  const dr = new Float64Array(D);
  for (let d = 0; d < D; d += 1) {
    let acc = 0;
    for (let hh = 0; hh < H; hh += 1) {
      const dz = dz1[hh];
      grads.W1[d * H + hh] += row.residual[d] * dz;
      acc += params.W1[d * H + hh] * dz;
    }
    dr[d] = acc;
  }
  for (let hh = 0; hh < H; hh += 1) grads.b1[hh] += dz1[hh];

  const last = K - 1;
  for (let e = 0; e < D; e += 1) {
    for (let d = 0; d < D; d += 1) {
      grads.Wo[e * D + d] += row.context[last * D + e] * dr[d];
    }
  }
  const dContext = new Float64Array(K * D);
  for (let e = 0; e < D; e += 1) {
    let acc = 0;
    for (let d = 0; d < D; d += 1) acc += params.Wo[e * D + d] * dr[d];
    dContext[last * D + e] = acc;
  }
  const dh = new Float64Array(K * D);
  for (let d = 0; d < D; d += 1) dh[last * D + d] = dr[d];

  const da = new Float64Array(K);
  for (let j = 0; j <= last; j += 1) {
    let acc = 0;
    for (let d = 0; d < D; d += 1) acc += dContext[last * D + d] * row.v[j * D + d];
    da[j] = acc;
  }
  let weighted = 0;
  for (let j = 0; j <= last; j += 1) weighted += row.attn[last * K + j] * da[j];
  const dq = new Float64Array(K * D);
  const dk = new Float64Array(K * D);
  const dv = new Float64Array(K * D);
  const scale = 1 / Math.sqrt(D);
  for (let j = 0; j <= last; j += 1) {
    const weightAttn = row.attn[last * K + j];
    const dScore = weightAttn * (da[j] - weighted) * scale;
    for (let d = 0; d < D; d += 1) {
      dq[last * D + d] += dScore * row.k[j * D + d];
      dk[j * D + d] += dScore * row.q[last * D + d];
      dv[j * D + d] += weightAttn * dContext[last * D + d];
    }
  }
  const projectBack = (source, grad, matrix, key) => {
    for (let i = 0; i < K; i += 1) {
      for (let e = 0; e < D; e += 1) {
        const he = source[i * D + e];
        for (let d = 0; d < D; d += 1) grads[key][e * D + d] += he * grad[i * D + d];
      }
      for (let e = 0; e < D; e += 1) {
        let acc = 0;
        for (let d = 0; d < D; d += 1) acc += matrix[e * D + d] * grad[i * D + d];
        dh[i * D + e] += acc;
      }
    }
  };
  projectBack(row.h, dq, params.Wq, "Wq");
  projectBack(row.h, dk, params.Wk, "Wk");
  projectBack(row.h, dv, params.Wv, "Wv");

  for (let i = 0; i < K; i += 1) {
    const token = example.input[i];
    for (let d = 0; d < D; d += 1) {
      const g = dh[i * D + d];
      grads.E[token * D + d] += g;
      grads.P[i * D + d] += g;
    }
  }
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
        attn: vectorDigest("attn", row.attn),
        context: vectorDigest("context", row.context),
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
      backwardExample(s, params, rows[j], data[batch[j]], grads, batch.length);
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
    const forwardRoot = merkleRoot(forward.map((entry, j) =>
      leaf("forward", {
        position: j,
        example: entry.example,
        attn: entry.attn,
        context: entry.context,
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
  const perExample = 3 * K * D * D + K * (K + 1) * D + D * D + D * H + H * V;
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
    shape: TRANSFORMER_TRAINING_SHAPE,
    spec: s,
    steps,
    traceRoot: "",
  };
  proof.traceRoot = traceRootFor(proof);
  return { proof };
}

export function independentTransformerTrainingRun(spec, examples) {
  try {
    return runTraining(spec, examples);
  } catch {
    return null;
  }
}

export function independentTransformerTrainingPlanRoot(spec, examples) {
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
  if (!sameKeys(parameters, PARAM_KEYS)) return "parameter keys do not match the transformer shape";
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
  if (!sameKeys(proof, PROOF_KEYS)) return "proof does not carry exactly the transformer-training-run operands";
  if (proof.shape !== TRANSFORMER_TRAINING_SHAPE) return "wrong proof shape";
  const sErr = specError(proof.spec);
  if (sErr) return `spec: ${sErr}`;
  if (!sameKeys(proof.dataset, DATASET_KEYS)) return "dataset keys do not match the transformer shape";
  if (!isHex64(proof.dataset.root)) return "dataset root is not a digest";
  const eErr = examplesError(proof.dataset.examples, proof.spec);
  if (eErr) return `dataset: ${eErr}`;
  if (!sameKeys(proof.init, STATE_KEYS)) return "init keys do not match the transformer shape";
  if (!isHex64(proof.init.paramRoot)) return "init parameter root is not a digest";
  const initErr = paramsError(proof.init.parameters, proof.spec);
  if (initErr) return `init: ${initErr}`;
  if (!sameKeys(proof.final, STATE_KEYS)) return "final keys do not match the transformer shape";
  if (!isHex64(proof.final.paramRoot)) return "final parameter root is not a digest";
  const finalErr = paramsError(proof.final.parameters, proof.spec);
  if (finalErr) return `final: ${finalErr}`;
  if (!isHex64(proof.planRoot)) return "plan root is not a digest";
  if (!isHex64(proof.traceRoot)) return "trace root is not a digest";
  if (!sameKeys(proof.compute, COMPUTE_KEYS)) return "compute keys do not match the transformer shape";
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
    if (!sameKeys(step, STEP_KEYS)) return `step ${t}: keys do not match the transformer shape`;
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
      if (!isHex64(entry.attn) || !isHex64(entry.context) || !isHex64(entry.hidden)
        || !isHex64(entry.logits) || !isHex64(entry.probs)) {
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

export function independentVerifyTransformerTraining(cert) {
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
  if (serialize(recomputed.init) !== serialize(proof.init)) return "initial parameters or root mismatch";
  if (recomputed.planRoot !== proof.planRoot) return "plan root mismatch";
  for (let t = 0; t < recomputed.steps.length; t += 1) {
    if (serialize(recomputed.steps[t]) !== serialize(proof.steps[t])) {
      return `step ${t}: witness does not match recomputation`;
    }
  }
  if (serialize(recomputed.final) !== serialize(proof.final)) return "final parameters or root mismatch";
  if (serialize(recomputed.compute) !== serialize(proof.compute)) return "compute accounting mismatch";
  if (recomputed.traceRoot !== proof.traceRoot) return "trace root mismatch";
  if (serialize(recomputed) !== serialize(proof)) return "proof differs from recomputation";
  return null;
}

export function independentTransformerTrainingPredict(spec, parameters, input) {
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
    for (let vv = 1; vv < spec.vocab; vv += 1) {
      if (row.logits[vv] > row.logits[best]) best = vv;
    }
    return best;
  } catch {
    return null;
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  console.log("independent transformer training verifier: import and call independentVerifyTransformerTraining(cert)");
}
