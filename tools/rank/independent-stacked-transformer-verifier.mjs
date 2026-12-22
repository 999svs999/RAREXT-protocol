#!/usr/bin/env node
/**
 * independent-stacked-transformer-verifier.mjs — a SECOND implementation of the
 * `stacked-transformer-training-run` verifier-backed training certificate shape.
 *
 * Different code path from the shipped page layer: Node crypto SHA-256, its own
 * canonical serializer and Merkle pairing, its own xorshift32 initializer, its
 * own stacked multi-head causal-attention forward/backward (with LayerNorm) and
 * AdamW recomputation written from the canonical arithmetic specification, and a
 * structural validator that refuses with a named reason. The certificate is
 * accepted only if recomputing the entire run from the committed spec and
 * dataset reproduces a byte-identical proof.
 *
 *   node tools/rank/independent-stacked-transformer-verifier.mjs
 */
import { createHash } from "node:crypto";

export const STACKED_SHAPE = "stacked-transformer-training-run";
const PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const SPEC_KEYS = [
  "activation", "attention", "batchSize", "dim", "heads", "hidden", "layers", "normEps",
  "optimizer", "seed", "steps", "vocab", "window",
];
const OPTIMIZER_KEYS = ["beta1", "beta2", "clipNorm", "eps", "lr", "name", "weightDecay"];
const DATASET_KEYS = ["examples", "root"];
const EXAMPLE_KEYS = ["input", "target"];
const STATE_KEYS = ["paramRoot", "parameters"];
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
const BOUNDS = {
  vocabMin: 2, vocabMax: 16,
  windowMin: 1, windowMax: 8,
  dimMin: 1, dimMax: 8,
  headsMin: 1, headsMax: 4,
  hiddenMin: 1, hiddenMax: 32,
  layersMin: 1, layersMax: 3,
  batchMin: 1, batchMax: 32,
  stepsMin: 1, stepsMax: 512,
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
  return digest("rarext.stacked.train.tensor.v1\n" + name + "\n"
    + JSON.stringify(Array.from(values)));
}
function vectorDigest(label, values) {
  return digest("rarext.stacked.train.vector.v1\n" + label + "\n"
    + JSON.stringify(Array.from(values)));
}
function leaf(tag, value) {
  return digest("rarext.stacked.train.leaf.v1\n" + tag + "\n" + serialize(value));
}
function merkleRoot(leaves) {
  let level = leaves.slice();
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) {
        next.push(digest("rarext.stacked.train.node.v1\n" + level[i] + "\n" + level[i + 1]));
      } else {
        next.push(level[i]);
      }
    }
    level = next;
  }
  return level[0];
}

function tensorOrder(spec) {
  const order = ["E", "P"];
  for (let l = 0; l < spec.layers; l += 1) {
    order.push(
      `L${l}.Wq`, `L${l}.Wk`, `L${l}.Wv`, `L${l}.Wo`,
      `L${l}.W1`, `L${l}.b1`, `L${l}.W2`, `L${l}.b2`,
    );
  }
  order.push("Wout", "bout");
  return order;
}
function paramKeys(spec) {
  const keys = tensorOrder(spec).slice();
  for (let l = 0; l < spec.layers; l += 1) {
    keys.push(`L${l}.ln1g`, `L${l}.ln1b`, `L${l}.ln2g`, `L${l}.ln2b`);
  }
  return keys.sort();
}
function shapesFor(spec) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const shapes = { E: V * D, P: K * D, Wout: D * V, bout: V };
  for (let l = 0; l < spec.layers; l += 1) {
    shapes[`L${l}.Wq`] = D * D;
    shapes[`L${l}.Wk`] = D * D;
    shapes[`L${l}.Wv`] = D * D;
    shapes[`L${l}.Wo`] = D * D;
    shapes[`L${l}.W1`] = D * H;
    shapes[`L${l}.b1`] = H;
    shapes[`L${l}.W2`] = H * D;
    shapes[`L${l}.b2`] = D;
    shapes[`L${l}.ln1g`] = D;
    shapes[`L${l}.ln1b`] = D;
    shapes[`L${l}.ln2g`] = D;
    shapes[`L${l}.ln2b`] = D;
  }
  return shapes;
}
function forwardMacsPerExample(spec) {
  const K = spec.window, D = spec.dim, H = spec.hidden, L = spec.layers, V = spec.vocab;
  const perLayer = 4 * K * D * D + K * (K + 1) * D + 2 * K * D * H + 6 * K * D;
  return L * perLayer + D * V;
}
function tensorsRoot(spec, tag, tensors) {
  return merkleRoot(tensorOrder(spec).map((name) =>
    leaf(tag, { name, digest: tensorDigest(name, tensors[name]) })));
}
function optimizerRoot(spec, m, v) {
  const leaves = [];
  for (const name of tensorOrder(spec)) {
    leaves.push(leaf("m", { name, digest: tensorDigest("m." + name, m[name]) }));
  }
  for (const name of tensorOrder(spec)) {
    leaves.push(leaf("v", { name, digest: tensorDigest("v." + name, v[name]) }));
  }
  return merkleRoot(leaves);
}

function specError(spec) {
  if (!sameKeys(spec, SPEC_KEYS)) return "spec keys do not match the stacked-transformer shape";
  if (spec.activation !== "tanh") return "unsupported activation";
  if (spec.attention !== "causal-multi-head") return "unsupported attention";
  const integerIn = (value, lo, hi) => Number.isSafeInteger(value) && value >= lo && value <= hi;
  if (!integerIn(spec.vocab, BOUNDS.vocabMin, BOUNDS.vocabMax)) return "vocab out of bounds";
  if (!integerIn(spec.window, BOUNDS.windowMin, BOUNDS.windowMax)) return "window out of bounds";
  if (!integerIn(spec.dim, BOUNDS.dimMin, BOUNDS.dimMax)) return "dim out of bounds";
  if (!integerIn(spec.heads, BOUNDS.headsMin, BOUNDS.headsMax)) return "heads out of bounds";
  if (spec.dim % spec.heads !== 0) return "dim must be divisible by heads";
  if (!integerIn(spec.hidden, BOUNDS.hiddenMin, BOUNDS.hiddenMax)) return "hidden out of bounds";
  if (!integerIn(spec.layers, BOUNDS.layersMin, BOUNDS.layersMax)) return "layers out of bounds";
  if (!integerIn(spec.batchSize, BOUNDS.batchMin, BOUNDS.batchMax)) return "batchSize out of bounds";
  if (!integerIn(spec.steps, BOUNDS.stepsMin, BOUNDS.stepsMax)) return "steps out of bounds";
  if (!Number.isSafeInteger(spec.seed) || spec.seed < 1 || spec.seed > 0xffffffff) {
    return "seed out of bounds";
  }
  if (!isFiniteNumber(spec.normEps) || spec.normEps <= 0 || spec.normEps > 1e-2) {
    return "normEps out of bounds";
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
    heads: spec.heads,
    hidden: spec.hidden,
    layers: spec.layers,
    normEps: spec.normEps,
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
  for (const name of paramKeys(spec)) params[name] = new Float64Array(shapes[name]);
  for (const name of paramKeys(spec)) {
    if (name.endsWith(".ln1g") || name.endsWith(".ln2g")) params[name].fill(1);
  }
  const fill = (name, scale) => {
    const array = params[name];
    for (let i = 0; i < array.length; i += 1) array[i] = draw(scale);
  };
  const D = spec.dim, H = spec.hidden, V = spec.vocab;
  fill("E", 0.1);
  fill("P", 0.1);
  const scaleAttention = Math.sqrt(6 / (D + D));
  for (let l = 0; l < spec.layers; l += 1) {
    fill(`L${l}.Wq`, scaleAttention);
    fill(`L${l}.Wk`, scaleAttention);
    fill(`L${l}.Wv`, scaleAttention);
    fill(`L${l}.Wo`, scaleAttention);
    fill(`L${l}.W1`, Math.sqrt(6 / (D + H)));
    fill(`L${l}.W2`, Math.sqrt(6 / (H + D)));
  }
  fill("Wout", Math.sqrt(6 / (D + V)));
  return params;
}

function plain(spec, params) {
  const out = {};
  for (const name of paramKeys(spec)) out[name] = Array.from(params[name]);
  return out;
}

function allFinite(values) {
  for (let i = 0; i < values.length; i += 1) if (!Number.isFinite(values[i])) return false;
  return true;
}

function layerNormForward(x, gamma, beta, K, D, eps) {
  const out = new Float64Array(K * D);
  const mean = new Float64Array(K);
  const inv = new Float64Array(K);
  for (let i = 0; i < K; i += 1) {
    let m = 0;
    for (let d = 0; d < D; d += 1) m += x[i * D + d];
    m /= D;
    let variance = 0;
    for (let d = 0; d < D; d += 1) {
      const c = x[i * D + d] - m;
      variance += c * c;
    }
    variance /= D;
    const iv = 1 / Math.sqrt(variance + eps);
    mean[i] = m;
    inv[i] = iv;
    for (let d = 0; d < D; d += 1) {
      out[i * D + d] = (x[i * D + d] - m) * iv * gamma[d] + beta[d];
    }
  }
  return { out, mean, inv };
}

function layerNormBackward(x, mean, inv, gamma, dy, dgamma, dbeta, K, D) {
  const dx = new Float64Array(K * D);
  const dxhat = new Float64Array(D);
  for (let i = 0; i < K; i += 1) {
    const base = i * D;
    let sumDxhat = 0;
    let sumCentered = 0;
    for (let d = 0; d < D; d += 1) {
      const c = x[base + d] - mean[i];
      const n = c * inv[i];
      dgamma[d] += dy[base + d] * n;
      dbeta[d] += dy[base + d];
      const dxh = dy[base + d] * gamma[d];
      dxhat[d] = dxh;
      sumDxhat += dxh;
      sumCentered += dxh * c;
    }
    const invStd = inv[i];
    const invStd3 = invStd * invStd * invStd;
    const dvar = -0.5 * sumCentered * invStd3;
    const varScale = 2 * dvar / D;
    const meanTerm = -invStd * sumDxhat / D;
    for (let d = 0; d < D; d += 1) {
      dx[base + d] = dxhat[d] * invStd + varScale * (x[base + d] - mean[i]) + meanTerm;
    }
  }
  return dx;
}

function forwardExample(spec, params, input) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const L = spec.layers, M = spec.heads, Hd = D / M;
  const eps = spec.normEps;
  let h = new Float64Array(K * D);
  for (let i = 0; i < K; i += 1) {
    const token = input[i];
    for (let d = 0; d < D; d += 1) {
      h[i * D + d] = params.E[token * D + d] + params.P[i * D + d];
    }
  }
  const scale = 1 / Math.sqrt(Hd);
  const layers = [];
  for (let l = 0; l < L; l += 1) {
    const Wq = params[`L${l}.Wq`], Wk = params[`L${l}.Wk`];
    const Wv = params[`L${l}.Wv`], Wo = params[`L${l}.Wo`];
    const ln1g = params[`L${l}.ln1g`], ln1b = params[`L${l}.ln1b`];
    const ln2g = params[`L${l}.ln2g`], ln2b = params[`L${l}.ln2b`];
    const W1 = params[`L${l}.W1`], b1 = params[`L${l}.b1`];
    const W2 = params[`L${l}.W2`], b2 = params[`L${l}.b2`];
    const q = new Float64Array(K * D);
    const k = new Float64Array(K * D);
    const v = new Float64Array(K * D);
    for (let i = 0; i < K; i += 1) {
      for (let d = 0; d < D; d += 1) {
        let aq = 0, ak = 0, av = 0;
        for (let e = 0; e < D; e += 1) {
          const he = h[i * D + e];
          aq += he * Wq[e * D + d];
          ak += he * Wk[e * D + d];
          av += he * Wv[e * D + d];
        }
        q[i * D + d] = aq;
        k[i * D + d] = ak;
        v[i * D + d] = av;
      }
    }
    const attn = new Float64Array(M * K * K);
    for (let hd = 0; hd < M; hd += 1) {
      const off = hd * Hd;
      for (let i = 0; i < K; i += 1) {
        const row = new Float64Array(i + 1);
        let high = -Infinity;
        for (let j = 0; j <= i; j += 1) {
          let acc = 0;
          for (let dd = 0; dd < Hd; dd += 1) {
            acc += q[i * D + off + dd] * k[j * D + off + dd];
          }
          const s = acc * scale;
          row[j] = s;
          if (s > high) high = s;
        }
        let total = 0;
        for (let j = 0; j <= i; j += 1) {
          const e = Math.exp(row[j] - high);
          row[j] = e;
          total += e;
        }
        for (let j = 0; j <= i; j += 1) attn[(hd * K + i) * K + j] = row[j] / total;
      }
    }
    const context = new Float64Array(K * D);
    for (let hd = 0; hd < M; hd += 1) {
      const off = hd * Hd;
      for (let i = 0; i < K; i += 1) {
        for (let j = 0; j <= i; j += 1) {
          const a = attn[(hd * K + i) * K + j];
          for (let dd = 0; dd < Hd; dd += 1) {
            context[i * D + off + dd] += a * v[j * D + off + dd];
          }
        }
      }
    }
    const o = new Float64Array(K * D);
    for (let i = 0; i < K; i += 1) {
      for (let d = 0; d < D; d += 1) {
        let acc = 0;
        for (let e = 0; e < D; e += 1) acc += context[i * D + e] * Wo[e * D + d];
        o[i * D + d] = acc;
      }
    }
    const residual1 = new Float64Array(K * D);
    for (let i = 0; i < K * D; i += 1) residual1[i] = h[i] + o[i];
    const ln1 = layerNormForward(residual1, ln1g, ln1b, K, D, eps);
    const hidden = new Float64Array(K * H);
    for (let i = 0; i < K; i += 1) {
      for (let hh = 0; hh < H; hh += 1) {
        let acc = b1[hh];
        for (let d = 0; d < D; d += 1) acc += ln1.out[i * D + d] * W1[d * H + hh];
        hidden[i * H + hh] = Math.tanh(acc);
      }
    }
    const ffn = new Float64Array(K * D);
    for (let i = 0; i < K; i += 1) {
      for (let d = 0; d < D; d += 1) {
        let acc = b2[d];
        for (let hh = 0; hh < H; hh += 1) acc += hidden[i * H + hh] * W2[hh * D + d];
        ffn[i * D + d] = acc;
      }
    }
    const residual2 = new Float64Array(K * D);
    for (let i = 0; i < K * D; i += 1) residual2[i] = ln1.out[i] + ffn[i];
    const ln2 = layerNormForward(residual2, ln2g, ln2b, K, D, eps);
    layers.push({ h, q, k, v, attn, context, hidden, residual1, ln1, residual2, ln2 });
    h = ln2.out;
  }
  const last = K - 1;
  const logits = new Float64Array(V);
  let maxLogit = -Infinity;
  for (let vv = 0; vv < V; vv += 1) {
    let acc = params.bout[vv];
    for (let d = 0; d < D; d += 1) acc += h[last * D + d] * params.Wout[d * V + vv];
    logits[vv] = acc;
    if (acc > maxLogit) maxLogit = acc;
  }
  const probs = new Float64Array(V);
  let denom = 0;
  for (let vv = 0; vv < V; vv += 1) {
    const e = Math.exp(logits[vv] - maxLogit);
    probs[vv] = e;
    denom += e;
  }
  for (let vv = 0; vv < V; vv += 1) probs[vv] /= denom;
  let ok = Number.isFinite(denom) && denom > 0 && allFinite(h)
    && allFinite(logits) && allFinite(probs);
  if (ok) {
    for (const layer of layers) {
      if (!allFinite(layer.q) || !allFinite(layer.k) || !allFinite(layer.v)
        || !allFinite(layer.attn) || !allFinite(layer.context) || !allFinite(layer.ln1.out)
        || !allFinite(layer.hidden) || !allFinite(layer.ln2.out)) {
        ok = false;
        break;
      }
    }
  }
  if (!ok) return null;
  return { input, layers, finalHidden: h, logits, probs };
}

function backwardExample(spec, params, cache, example, grads, batchLen) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const L = spec.layers, M = spec.heads, Hd = D / M;
  const dlogits = new Float64Array(V);
  for (let vv = 0; vv < V; vv += 1) {
    dlogits[vv] = (cache.probs[vv] - (vv === example.target ? 1 : 0)) / batchLen;
  }
  const last = K - 1;
  let dhNext = new Float64Array(K * D);
  for (let d = 0; d < D; d += 1) {
    let acc = 0;
    for (let vv = 0; vv < V; vv += 1) acc += params.Wout[d * V + vv] * dlogits[vv];
    dhNext[last * D + d] = acc;
  }
  for (let vv = 0; vv < V; vv += 1) {
    grads.bout[vv] += dlogits[vv];
    for (let d = 0; d < D; d += 1) {
      grads.Wout[d * V + vv] += cache.finalHidden[last * D + d] * dlogits[vv];
    }
  }
  const scale = 1 / Math.sqrt(Hd);
  for (let l = L - 1; l >= 0; l -= 1) {
    const lay = cache.layers[l];
    const Wq = params[`L${l}.Wq`], Wk = params[`L${l}.Wk`];
    const Wv = params[`L${l}.Wv`], Wo = params[`L${l}.Wo`];
    const W1 = params[`L${l}.W1`], W2 = params[`L${l}.W2`];
    const ln1g = params[`L${l}.ln1g`], ln2g = params[`L${l}.ln2g`];
    const dres2 = layerNormBackward(
      lay.residual2, lay.ln2.mean, lay.ln2.inv, ln2g, dhNext,
      grads[`L${l}.ln2g`], grads[`L${l}.ln2b`], K, D,
    );
    const dln1 = new Float64Array(K * D);
    const dhidden = new Float64Array(H);
    for (let i = 0; i < K; i += 1) {
      const base = i * D, baseH = i * H;
      for (let d = 0; d < D; d += 1) grads[`L${l}.b2`][d] += dres2[base + d];
      for (let hh = 0; hh < H; hh += 1) {
        let acc = 0;
        for (let d = 0; d < D; d += 1) {
          const g = dres2[base + d];
          grads[`L${l}.W2`][hh * D + d] += lay.hidden[baseH + hh] * g;
          acc += W2[hh * D + d] * g;
        }
        const hval = lay.hidden[baseH + hh];
        const dz = acc * (1 - hval * hval);
        dhidden[hh] = dz;
        grads[`L${l}.b1`][hh] += dz;
      }
      for (let d = 0; d < D; d += 1) {
        let acc = 0;
        for (let hh = 0; hh < H; hh += 1) {
          const dz = dhidden[hh];
          acc += W1[d * H + hh] * dz;
          grads[`L${l}.W1`][d * H + hh] += lay.ln1.out[base + d] * dz;
        }
        dln1[base + d] = dres2[base + d] + acc;
      }
    }
    const dres1 = layerNormBackward(
      lay.residual1, lay.ln1.mean, lay.ln1.inv, ln1g, dln1,
      grads[`L${l}.ln1g`], grads[`L${l}.ln1b`], K, D,
    );
    const dcontext = new Float64Array(K * D);
    for (let i = 0; i < K; i += 1) {
      const base = i * D;
      for (let e = 0; e < D; e += 1) {
        let acc = 0;
        for (let d = 0; d < D; d += 1) {
          const g = dres1[base + d];
          grads[`L${l}.Wo`][e * D + d] += lay.context[base + e] * g;
          acc += Wo[e * D + d] * g;
        }
        dcontext[base + e] = acc;
      }
    }
    const da = new Float64Array(M * K * K);
    const dv = new Float64Array(K * D);
    for (let hd = 0; hd < M; hd += 1) {
      const off = hd * Hd;
      for (let i = 0; i < K; i += 1) {
        for (let j = 0; j <= i; j += 1) {
          let acc = 0;
          for (let dd = 0; dd < Hd; dd += 1) {
            acc += dcontext[i * D + off + dd] * lay.v[j * D + off + dd];
          }
          da[(hd * K + i) * K + j] = acc;
        }
      }
      for (let i = 0; i < K; i += 1) {
        for (let j = 0; j <= i; j += 1) {
          const a = lay.attn[(hd * K + i) * K + j];
          for (let dd = 0; dd < Hd; dd += 1) {
            dv[j * D + off + dd] += a * dcontext[i * D + off + dd];
          }
        }
      }
    }
    const dq = new Float64Array(K * D);
    const dk = new Float64Array(K * D);
    for (let hd = 0; hd < M; hd += 1) {
      const off = hd * Hd;
      for (let i = 0; i < K; i += 1) {
        let dot = 0;
        for (let j = 0; j <= i; j += 1) {
          dot += lay.attn[(hd * K + i) * K + j] * da[(hd * K + i) * K + j];
        }
        for (let j = 0; j <= i; j += 1) {
          const a = lay.attn[(hd * K + i) * K + j];
          const ds = a * (da[(hd * K + i) * K + j] - dot) * scale;
          for (let dd = 0; dd < Hd; dd += 1) {
            dq[i * D + off + dd] += ds * lay.k[j * D + off + dd];
            dk[j * D + off + dd] += ds * lay.q[i * D + off + dd];
          }
        }
      }
    }
    const dhIn = new Float64Array(dres1);
    for (let i = 0; i < K; i += 1) {
      const base = i * D;
      for (let e = 0; e < D; e += 1) {
        const he = lay.h[base + e];
        let aq = 0, ak = 0, av = 0;
        for (let d = 0; d < D; d += 1) {
          const gq = dq[base + d], gk = dk[base + d], gv = dv[base + d];
          grads[`L${l}.Wq`][e * D + d] += he * gq;
          aq += Wq[e * D + d] * gq;
          grads[`L${l}.Wk`][e * D + d] += he * gk;
          ak += Wk[e * D + d] * gk;
          grads[`L${l}.Wv`][e * D + d] += he * gv;
          av += Wv[e * D + d] * gv;
        }
        let acc = dhIn[base + e];
        acc += aq;
        acc += ak;
        acc += av;
        dhIn[base + e] = acc;
      }
    }
    dhNext = dhIn;
  }
  for (let i = 0; i < K; i += 1) {
    const token = example.input[i];
    for (let d = 0; d < D; d += 1) {
      const g = dhNext[i * D + d];
      grads.E[token * D + d] += g;
      grads.P[i * D + d] += g;
    }
  }
}

function datasetRoot(examples) {
  return merkleRoot(examples.map((example, index) =>
    leaf("example", { index, input: example.input, target: example.target })));
}

function planRootFor(spec, examples, initParamRoot) {
  return digest("rarext.stacked.train.plan.v1\n" + serialize({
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

function runTraining(spec, examples) {
  if (specError(spec) !== null || examplesError(examples, spec) !== null) return null;
  const s = normalizeSpec(spec);
  const data = normalizeExamples(examples);
  const shapes = shapesFor(s);
  const opt = s.optimizer;
  const keys = paramKeys(s);
  let parameterCount = 0;
  for (const name of keys) parameterCount += shapes[name];

  const examplesRoot = datasetRoot(data);
  const params = initialize(s);
  const initPlain = plain(s, params);
  const initParamRoot = tensorsRoot(s, "param", params);
  const planRoot = planRootFor(s, data, initParamRoot);
  const m = {};
  const v = {};
  for (const name of keys) {
    m[name] = new Float64Array(shapes[name]);
    v[name] = new Float64Array(shapes[name]);
  }
  const steps = [];
  let examplesProcessed = 0;

  for (let t = 0; t < s.steps; t += 1) {
    const batch = [];
    for (let j = 0; j < s.batchSize; j += 1) batch.push((t * s.batchSize + j) % data.length);
    const forward = [];
    const rows = [];
    let lossSum = 0;
    for (let j = 0; j < batch.length; j += 1) {
      const exampleIndex = batch[j];
      const example = data[exampleIndex];
      const row = forwardExample(s, params, example.input);
      if (!row) return null;
      const targetProb = row.probs[example.target];
      if (!(targetProb > 0)) return null;
      const loss = -Math.log(targetProb);
      if (!Number.isFinite(loss)) return null;
      lossSum += loss;
      rows.push(row);
      forward.push({
        example: exampleIndex,
        layers: row.layers.map((layer) => ({
          attn: vectorDigest("attn", layer.attn),
          context: vectorDigest("context", layer.context),
          hidden: vectorDigest("hidden", layer.hidden),
          out: vectorDigest("out", layer.ln2.out),
        })),
        logits: vectorDigest("logits", row.logits),
        loss,
        probs: vectorDigest("probs", row.probs),
      });
    }
    const loss = lossSum / batch.length;
    if (!Number.isFinite(loss)) return null;
    const grads = {};
    const updates = {};
    for (const name of keys) {
      grads[name] = new Float64Array(shapes[name]);
      updates[name] = new Float64Array(shapes[name]);
    }
    for (let j = 0; j < batch.length; j += 1) {
      backwardExample(s, params, rows[j], data[batch[j]], grads, batch.length);
    }
    let squared = 0;
    for (const name of keys) {
      const g = grads[name];
      for (let i = 0; i < g.length; i += 1) squared += g[i] * g[i];
    }
    const gradNorm = Math.sqrt(squared);
    if (!Number.isFinite(gradNorm)) return null;
    const clipScale = gradNorm > opt.clipNorm ? opt.clipNorm / gradNorm : 1;
    const beta1Pow = Math.pow(opt.beta1, t + 1);
    const beta2Pow = Math.pow(opt.beta2, t + 1);
    for (const name of keys) {
      const g = grads[name];
      const mm = m[name];
      const vv = v[name];
      const p = params[name];
      const u = updates[name];
      for (let i = 0; i < p.length; i += 1) {
        const gi = g[i] * clipScale;
        mm[i] = opt.beta1 * mm[i] + (1 - opt.beta1) * gi;
        vv[i] = opt.beta2 * vv[i] + (1 - opt.beta2) * gi * gi;
        const mhat = mm[i] / (1 - beta1Pow);
        const vhat = vv[i] / (1 - beta2Pow);
        const old = p[i];
        const next = old - opt.lr * (mhat / (Math.sqrt(vhat) + opt.eps))
          - opt.lr * opt.weightDecay * old;
        if (!Number.isFinite(next)) return null;
        p[i] = next;
        u[i] = next - old;
      }
    }
    const forwardRoot = merkleRoot(forward.map((entry, j) => {
      const layerLeaves = entry.layers.map((layer, li) => leaf("layer", {
        layer: li,
        attn: layer.attn,
        context: layer.context,
        hidden: layer.hidden,
        out: layer.out,
      }));
      return leaf("forward", {
        position: j,
        example: entry.example,
        layers: layerLeaves,
        logits: entry.logits,
        loss: entry.loss,
        probs: entry.probs,
      });
    }));
    steps.push({
      batch,
      forward,
      forwardRoot,
      gradNorm,
      gradRoot: tensorsRoot(s, "grad", grads),
      index: t,
      loss,
      optimizerRoot: optimizerRoot(s, m, v),
      paramRoot: tensorsRoot(s, "param", params),
      updateRoot: tensorsRoot(s, "update", updates),
    });
    examplesProcessed += batch.length;
  }

  const finalPlain = plain(s, params);
  const finalParamRoot = tensorsRoot(s, "param", params);
  const perExample = forwardMacsPerExample(s);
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
    shape: STACKED_SHAPE,
    spec: s,
    steps,
    traceRoot: "",
  };
  proof.traceRoot = traceRootFor(proof);
  return { proof };
}

export function independentStackedTransformerTrainingRun(spec, examples) {
  try {
    return runTraining(spec, examples);
  } catch {
    return null;
  }
}

export function independentStackedTransformerTrainingPlanRoot(spec, examples) {
  try {
    if (specError(spec) !== null || examplesError(examples, spec) !== null) return null;
    const s = normalizeSpec(spec);
    const data = normalizeExamples(examples);
    const params = initialize(s);
    return planRootFor(s, data, tensorsRoot(s, "param", params));
  } catch {
    return null;
  }
}

function paramsError(parameters, spec) {
  if (!sameKeys(parameters, paramKeys(spec))) return "parameter keys do not match the stacked shape";
  const shapes = shapesFor(spec);
  for (const name of paramKeys(spec)) {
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
  if (!sameKeys(proof, PROOF_KEYS)) return "proof does not carry exactly the stacked-transformer-training-run operands";
  if (proof.shape !== STACKED_SHAPE) return "wrong proof shape";
  const sErr = specError(proof.spec);
  if (sErr) return `spec: ${sErr}`;
  if (!sameKeys(proof.dataset, DATASET_KEYS)) return "dataset keys do not match the stacked shape";
  if (!isHex64(proof.dataset.root)) return "dataset root is not a digest";
  const eErr = examplesError(proof.dataset.examples, proof.spec);
  if (eErr) return `dataset: ${eErr}`;
  if (!sameKeys(proof.init, STATE_KEYS)) return "init keys do not match the stacked shape";
  if (!isHex64(proof.init.paramRoot)) return "init parameter root is not a digest";
  const initErr = paramsError(proof.init.parameters, proof.spec);
  if (initErr) return `init: ${initErr}`;
  if (!sameKeys(proof.final, STATE_KEYS)) return "final keys do not match the stacked shape";
  if (!isHex64(proof.final.paramRoot)) return "final parameter root is not a digest";
  const finalErr = paramsError(proof.final.parameters, proof.spec);
  if (finalErr) return `final: ${finalErr}`;
  if (!isHex64(proof.planRoot)) return "plan root is not a digest";
  if (!isHex64(proof.traceRoot)) return "trace root is not a digest";
  if (!sameKeys(proof.compute, COMPUTE_KEYS)) return "compute keys do not match the stacked shape";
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
    if (!sameKeys(step, STEP_KEYS)) return `step ${t}: keys do not match the stacked shape`;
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
      if (!isHex64(entry.logits) || !isHex64(entry.probs)) {
        return `step ${t}: forward witness digest malformed`;
      }
      if (!isFiniteNumber(entry.loss)) return `step ${t}: forward witness loss is not finite`;
      if (!Array.isArray(entry.layers) || entry.layers.length !== proof.spec.layers) {
        return `step ${t}: forward witness layer count mismatch`;
      }
      for (let li = 0; li < entry.layers.length; li += 1) {
        const lw = entry.layers[li];
        if (!sameKeys(lw, LAYER_KEYS)) return `step ${t}: layer witness keys changed`;
        if (!isHex64(lw.attn) || !isHex64(lw.context) || !isHex64(lw.hidden) || !isHex64(lw.out)) {
          return `step ${t}: layer witness digest malformed`;
        }
      }
    }
    for (const key of ["forwardRoot", "gradRoot", "updateRoot", "optimizerRoot", "paramRoot"]) {
      if (!isHex64(step[key])) return `step ${t}: ${key} is malformed`;
    }
    if (!isFiniteNumber(step.loss)) return `step ${t}: loss is not finite`;
    if (!isFiniteNumber(step.gradNorm) || step.gradNorm < 0) return `step ${t}: gradNorm invalid`;
  }
  return null;
}

export function independentVerifyStackedTransformerTraining(cert) {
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

export function independentStackedTransformerTrainingPredict(spec, parameters, input) {
  try {
    if (specError(spec) !== null) return null;
    if (!Array.isArray(input) || input.length !== spec.window) return null;
    for (const token of input) {
      if (!Number.isSafeInteger(token) || token < 0 || token >= spec.vocab) return null;
    }
    if (paramsError(parameters, spec) !== null) return null;
    const params = {};
    for (const name of paramKeys(spec)) params[name] = Float64Array.from(parameters[name]);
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
  console.log("independent stacked transformer training verifier: import and call independentVerifyStackedTransformerTraining(cert)");
}
