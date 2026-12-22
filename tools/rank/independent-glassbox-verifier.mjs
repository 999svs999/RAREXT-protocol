#!/usr/bin/env node
/**
 * independent-glassbox-verifier.mjs — a SECOND implementation of the
 * `glassbox-run` open-blackbox certificate shape.
 *
 * Different code path from the shipped page layer:
 *   - its own GGUF binary reader (DataView, little-endian, no engine.parseGguf
 *     and no engine.dequantRows);
 *   - its own byte-level tokenizer (its own bytes-to-unicode table and
 *     special-token scanner, no engine.encode / engine.decode);
 *   - its own dense reconstruction of the χ-factor weights, written from the
 *     canonical arithmetic specification (ascending-index binary64 sums);
 *   - its own Merkle pairing and canonical JSON serializer.
 *
 * The certificate is only accepted if this implementation independently
 * recomputes a byte-identical trace from the same committed GGUF bytes. Any
 * disagreement — a changed token, logprob, layer activation witness, compute
 * count, manifest field, prompt digest, or trace root — is a rejection.
 *
 *   node tools/rank/independent-glassbox-verifier.mjs "<prompt>" [steps]
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const PINS = JSON.parse(
  readFileSync(join(REPO, "tools", "rank", "artifact-pins.json"), "utf8"),
);
const DEFAULT_WEIGHTS_PATH = join(REPO, PINS.weightsPath);

export const GLASSBOX_SHAPE = "glassbox-run";
const MAX_PROMPT_CHARS = 2 * 1024 * 1024;
const TOP_COUNT = 8;
const LINEAR_NAMES = [
  "attn_q", "attn_k", "attn_v", "attn_output",
  "ffn_gate", "ffn_up", "ffn_down",
];
const PROOF_KEYS = [
  "compute", "model", "positions", "prompt", "shape", "steps", "tokens", "traceRoot",
];
const MODEL_KEYS = [
  "config", "context", "denseParameters", "embedding", "engine", "heads",
  "layers", "provenance", "storedWeights", "tensors", "tokenizer", "vocab", "weights",
];
const PROVENANCE_KEYS = ["license", "trainingData"];
const COMPUTE_KEYS = [
  "attentionMacs", "attentionWitnesses", "layers", "linearMacs",
  "linearMacsPerPosition", "positions", "totalMacs", "witnesses",
];
const POSITION_KEYS = ["attention", "layers", "token"];
const TOKEN_KEYS = ["id", "logitRoot", "logprob", "top"];
const TOP_KEYS = ["logprob", "token"];

const hashBytes = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hashText = (text) => hashBytes(Buffer.from(text, "utf8"));
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

function sameKeys(value, keys) {
  if (!isRecord(value)) return false;
  const got = Object.keys(value).sort();
  if (got.length !== keys.length) return false;
  for (let i = 0; i < keys.length; i += 1) {
    if (got[i] !== keys[i]) return false;
  }
  return true;
}

function isHex64(value) {
  return typeof value === "string" && value.length === 64 && /^[0-9a-f]+$/.test(value);
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) =>
    JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
}

function leafDigest(tag, value) {
  return hashText("rarext.glassbox.leaf.v1\n" + tag + "\n" + canonicalJson(value));
}

function merkleRoot(leaves) {
  let level = leaves.slice();
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(i + 1 < level.length
        ? hashText("rarext.glassbox.node.v1\n" + level[i] + "\n" + level[i + 1])
        : level[i]);
    }
    level = next;
  }
  return level[0];
}

function traceRoot(proof) {
  const leaves = [
    leafDigest("model", proof.model),
    leafDigest("compute", proof.compute),
  ];
  for (let i = 0; i < proof.positions.length; i += 1) {
    leaves.push(leafDigest("position", {
      index: i,
      token: proof.positions[i].token,
      attention: proof.positions[i].attention,
      layers: proof.positions[i].layers,
    }));
  }
  for (let j = 0; j < proof.tokens.length; j += 1) {
    leaves.push(leafDigest("token", {
      index: j,
      id: proof.tokens[j].id,
      logitRoot: proof.tokens[j].logitRoot,
      logprob: proof.tokens[j].logprob,
      top: proof.tokens[j].top,
    }));
  }
  return merkleRoot(leaves);
}

// ── own GGUF reader ────────────────────────────────────────────────────────
function parseContainer(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 32) {
    throw new Error("not a GGUF container");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Uint8Array.toString ignores (encoding, start, end); normalise to a Buffer
  // view over the same bytes so both Buffer and plain Uint8Array callers work.
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = 0;
  const u8 = () => {
    const value = view.getUint8(cursor);
    cursor += 1;
    return value;
  };
  const i8 = () => {
    const value = view.getInt8(cursor);
    cursor += 1;
    return value;
  };
  const u16 = () => {
    const value = view.getUint16(cursor, true);
    cursor += 2;
    return value;
  };
  const i16 = () => {
    const value = view.getInt16(cursor, true);
    cursor += 2;
    return value;
  };
  const u32 = () => {
    const value = view.getUint32(cursor, true);
    cursor += 4;
    return value;
  };
  const i32 = () => {
    const value = view.getInt32(cursor, true);
    cursor += 4;
    return value;
  };
  const f32 = () => {
    const value = view.getFloat32(cursor, true);
    cursor += 4;
    return value;
  };
  const u64 = () => {
    const value = view.getBigUint64(cursor, true);
    cursor += 8;
    const n = Number(value);
    if (!Number.isSafeInteger(n)) throw new Error("u64 out of safe range");
    return n;
  };
  const i64 = () => {
    const value = view.getBigInt64(cursor, true);
    cursor += 8;
    return Number(value);
  };
  const f64 = () => {
    const value = view.getFloat64(cursor, true);
    cursor += 8;
    return value;
  };
  const text = () => {
    const length = u64();
    if (cursor + length > bytes.length) throw new Error("truncated string");
    const out = source.toString("utf8", cursor, cursor + length);
    cursor += length;
    return out;
  };
  const readValue = (type) => {
    switch (type) {
      case 0: return u8();
      case 1: return i8();
      case 2: return u16();
      case 3: return i16();
      case 4: return u32();
      case 5: return i32();
      case 6: return f32();
      case 7: return u8() !== 0;
      case 8: return text();
      case 9: {
        const elementType = u32();
        const length = u64();
        const array = [];
        for (let i = 0; i < length; i += 1) array.push(readValue(elementType));
        return array;
      }
      case 10: return u64();
      case 11: return i64();
      case 12: return f64();
      default: throw new Error(`unsupported GGUF value type ${type}`);
    }
  };

  const magic = source.toString("latin1", cursor, cursor + 4);
  cursor += 4;
  if (magic !== "GGUF") throw new Error("not a GGUF file");
  const version = u32();
  if (version !== 2 && version !== 3) throw new Error(`unsupported GGUF version ${version}`);
  const tensorCount = u64();
  const kvCount = u64();
  const kv = {};
  for (let i = 0; i < kvCount; i += 1) {
    const key = text();
    const type = u32();
    kv[key] = readValue(type);
  }
  const stored = new Map();
  for (let t = 0; t < tensorCount; t += 1) {
    const name = text();
    const nDims = u32();
    if (nDims < 1 || nDims > 4) throw new Error(`bad tensor rank for ${name}`);
    const dims = [];
    for (let d = 0; d < nDims; d += 1) dims.push(u64());
    const type = u32();
    if (type !== 0) throw new Error(`glassbox reader only opens F32 tensors (${name})`);
    const offset = u64();
    const cols = dims[0];
    let rows = 1;
    for (let r = 1; r < dims.length; r += 1) rows *= dims[r];
    if (![cols, rows].every((value) => Number.isSafeInteger(value) && value > 0)) {
      throw new Error(`bad tensor shape for ${name}`);
    }
    stored.set(name, {
      name, type, dims, cols, rows, offset, rowBytes: cols * 4,
    });
  }
  const headerEnd = cursor;
  const alignment =
    typeof kv["general.alignment"] === "number" && kv["general.alignment"] > 0
      ? kv["general.alignment"]
      : 32;
  const dataStart = Math.ceil(headerEnd / alignment) * alignment;

  const factorMap = new Map();
  for (const [name, aTensor] of stored) {
    if (!name.endsWith(".a")) continue;
    const base = name.slice(0, -2);
    const bTensor = stored.get(base + ".b");
    if (bTensor === undefined || aTensor.rows !== bTensor.cols) continue;
    factorMap.set(base + ".weight", { a: aTensor, b: bTensor });
  }
  const readRowArea = (tensor) => {
    const count = tensor.rows * tensor.cols;
    const out = new Float64Array(count);
    const start = dataStart + tensor.offset;
    if (start + count * 4 > bytes.length) throw new Error(`tensor ${tensor.name} out of range`);
    for (let i = 0; i < count; i += 1) {
      out[i] = view.getFloat32(start + i * 4, true);
    }
    return out;
  };
  return { kv, stored, factorMap, readRowArea };
}

// ── own byte-level tokenizer ───────────────────────────────────────────────
function buildTokenizer(kv) {
  const tokens = kv["tokenizer.ggml.tokens"];
  const types = kv["tokenizer.ggml.token_type"];
  if (!Array.isArray(tokens)) throw new Error("missing tokenizer tokens");
  const byToken = new Map();
  for (let i = 0; i < tokens.length; i += 1) {
    if (typeof tokens[i] === "string" && !byToken.has(tokens[i])) byToken.set(tokens[i], i);
  }
  const bs = [];
  const cs = [];
  for (let b = 33; b <= 126; b += 1) { bs.push(b); cs.push(b); }
  for (let b = 161; b <= 172; b += 1) { bs.push(b); cs.push(b); }
  for (let b = 174; b <= 255; b += 1) { bs.push(b); cs.push(b); }
  let extra = 0;
  for (let b = 0; b < 256; b += 1) {
    if (!bs.includes(b)) { bs.push(b); cs.push(256 + extra); extra += 1; }
  }
  const byteToChar = new Array(256);
  const charToByte = new Map();
  for (let i = 0; i < bs.length; i += 1) {
    const ch = String.fromCodePoint(cs[i]);
    byteToChar[bs[i]] = ch;
    charToByte.set(ch, bs[i]);
  }
  const specials = [];
  if (Array.isArray(types)) {
    for (let i = 0; i < tokens.length; i += 1) {
      if ((types[i] === 3 || types[i] === 4) && typeof tokens[i] === "string" && tokens[i].length > 0) {
        specials.push({ text: tokens[i], id: i });
      }
    }
    specials.sort((a, b) => b.text.length - a.text.length);
  }
  const encodePlain = (chunk, out) => {
    const bytes = Buffer.from(chunk, "utf8");
    for (const byte of bytes) {
      const token = byteToChar[byte];
      const id = byToken.get(token);
      if (id === undefined) throw new Error(`tokenizer has no token for byte ${byte}`);
      out.push(id);
    }
  };
  const encode = (textValue) => {
    const out = [];
    let rest = textValue;
    while (rest.length > 0) {
      let bestAt = -1;
      let best = null;
      for (const special of specials) {
        const at = rest.indexOf(special.text);
        if (at < 0) continue;
        if (bestAt < 0 || at < bestAt || (at === bestAt && special.text.length > best.text.length)) {
          bestAt = at;
          best = special;
        }
      }
      if (best === null) break;
      if (bestAt > 0) encodePlain(rest.slice(0, bestAt), out);
      out.push(best.id);
      rest = rest.slice(bestAt + best.text.length);
    }
    if (rest.length > 0) encodePlain(rest, out);
    return out;
  };
  const decode = (ids) => {
    const raw = ids.map((id) => tokens[id] ?? "").join("");
    const bytes = [];
    for (const ch of raw) {
      const byte = charToByte.get(ch);
      if (byte === undefined) return raw;
      bytes.push(byte);
    }
    return Buffer.from(bytes).toString("utf8");
  };
  return { encode, decode };
}

// ── canonical dense forward (same arithmetic specification) ────────────────
function matvec(w, rows, cols, x) {
  const y = new Float64Array(rows);
  for (let r = 0; r < rows; r += 1) {
    let acc = 0;
    const base = r * cols;
    for (let i = 0; i < cols; i += 1) acc += w[base + i] * x[i];
    y[r] = acc;
  }
  return y;
}

function rope(vec, heads, headDim, nRot, position, base) {
  const half = nRot / 2;
  for (let h = 0; h < heads; h += 1) {
    const off = h * headDim;
    for (let i = 0; i < half; i += 1) {
      const theta = position * Math.pow(base, (-2 * i) / nRot);
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const a = off + i;
      const b = off + i + half;
      const v0 = vec[a];
      const v1 = vec[b];
      vec[a] = v0 * c - v1 * s;
      vec[b] = v0 * s + v1 * c;
    }
  }
}

function chooseToken(logits) {
  const n = logits.length;
  let max = -Infinity;
  for (let i = 0; i < n; i += 1) if (logits[i] > max) max = logits[i];
  if (!Number.isFinite(max)) return null;
  let expSum = 0;
  for (let i = 0; i < n; i += 1) expSum += Math.exp(logits[i] - max);
  if (!(expSum > 0) || !Number.isFinite(expSum)) return null;
  const logDenom = max + Math.log(expSum);
  let chosen = 0;
  for (let i = 1; i < n; i += 1) if (logits[i] > logits[chosen]) chosen = i;
  const used = new Uint8Array(n);
  const top = [];
  const limit = Math.min(TOP_COUNT, n);
  for (let k = 0; k < limit; k += 1) {
    let pick = -1;
    for (let i = 0; i < n; i += 1) {
      if (used[i]) continue;
      if (pick < 0 || logits[i] > logits[pick] || (logits[i] === logits[pick] && i < pick)) {
        pick = i;
      }
    }
    if (pick < 0) break;
    used[pick] = 1;
    top.push({ token: pick, logprob: logits[pick] - logDenom });
  }
  const logprob = logits[chosen] - logDenom;
  if (!Number.isFinite(logprob)) return null;
  for (const alt of top) if (!Number.isFinite(alt.logprob)) return null;
  const logitRoot = hashText(
    "rarext.glassbox.logits.v1\n" + JSON.stringify(Array.from(logits)),
  );
  return { id: chosen, logprob, top, logitRoot };
}

const PREPARED_CACHE = new WeakMap();

function prepare(bytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  const cached = PREPARED_CACHE.get(bytes);
  if (cached !== undefined) return cached;
  let prepared = null;
  try {
    prepared = buildPrepared(bytes);
  } catch {
    prepared = null;
  }
  PREPARED_CACHE.set(bytes, prepared);
  return prepared;
}

function buildPrepared(bytes) {
  const weightsDigest = hashBytes(bytes);
  if (weightsDigest !== PINS.weights) return null;
  const parsed = parseContainer(bytes);
  const kv = parsed.kv;
  if (kv["general.architecture"] !== "qwen2") return null;
  if (kv["tokenizer.ggml.model"] !== "gpt2") return null;
  if (!Array.isArray(kv["tokenizer.ggml.tokens"])) return null;
  if (!Array.isArray(kv["tokenizer.ggml.merges"]) || kv["tokenizer.ggml.merges"].length !== 0) {
    return null;
  }
  const nEmbd = Number(kv["qwen2.embedding_length"]);
  const nHead = Number(kv["qwen2.attention.head_count"]);
  const nHeadKv = Number(kv["qwen2.attention.head_count_kv"]);
  const nFfn = Number(kv["qwen2.feed_forward_length"]);
  const nLayer = Number(kv["qwen2.block_count"]);
  const context = Number(kv["qwen2.context_length"]);
  const eps = Number(kv["qwen2.attention.layer_norm_rms_epsilon"] ?? 1e-6);
  const base = Number(kv["qwen2.rope.freq_base"] ?? 10000);
  const nRot = Number(kv["qwen2.rope.dimension_count"] ?? nEmbd / nHead);
  if (![nEmbd, nHead, nHeadKv, nFfn, nLayer, context, nRot].every(
    (value) => Number.isSafeInteger(value) && value > 0,
  )) return null;
  if (nHeadKv > nHead || nHead % nHeadKv !== 0) return null;
  const headDim = nEmbd / nHead;
  if (!Number.isSafeInteger(headDim) || headDim <= 0) return null;
  if (nRot > headDim || nRot % 2 !== 0) return null;
  if (!Number.isFinite(eps) || eps <= 0 || !Number.isFinite(base) || base <= 0) return null;
  if (kv["tokenizer.ggml.token_type"].length !== kv["tokenizer.ggml.tokens"].length) {
    return null;
  }
  const kvDim = nHeadKv * headDim;

  const expected = new Set(["token_embd.weight", "output_norm.weight"]);
  const factorNames = [];
  for (let l = 0; l < nLayer; l += 1) {
    const prefix = `blk.${l}.`;
    expected.add(prefix + "attn_norm.weight");
    expected.add(prefix + "ffn_norm.weight");
    for (const name of LINEAR_NAMES) {
      expected.add(prefix + name + ".a");
      expected.add(prefix + name + ".b");
      factorNames.push(prefix + name + ".weight");
    }
  }
  factorNames.sort();
  const storedNames = [...parsed.stored.keys()].sort();
  if (storedNames.length !== expected.size) return null;
  for (const name of storedNames) if (!expected.has(name)) return null;
  for (const name of expected) if (!parsed.stored.has(name)) return null;
  const actualFactors = [...parsed.factorMap.keys()].sort();
  if (actualFactors.length !== factorNames.length) return null;
  for (let i = 0; i < factorNames.length; i += 1) {
    if (actualFactors[i] !== factorNames[i]) return null;
  }

  const tensor = (name) => parsed.stored.get(name);
  const embedT = tensor("token_embd.weight");
  const outputNormT = tensor("output_norm.weight");
  if (embedT.cols !== nEmbd || outputNormT.cols !== nEmbd || outputNormT.rows !== 1) {
    return null;
  }
  const vocab = embedT.rows;
  if (kv["tokenizer.ggml.tokens"].length !== vocab) return null;
  const linearShapes = [
    ["attn_q", nEmbd, nEmbd],
    ["attn_k", kvDim, nEmbd],
    ["attn_v", kvDim, nEmbd],
    ["attn_output", nEmbd, nEmbd],
    ["ffn_gate", nFfn, nEmbd],
    ["ffn_up", nFfn, nEmbd],
    ["ffn_down", nEmbd, nFfn],
  ];
  for (let l = 0; l < nLayer; l += 1) {
    const prefix = `blk.${l}.`;
    const an = tensor(prefix + "attn_norm.weight");
    const fn = tensor(prefix + "ffn_norm.weight");
    if (an.cols !== nEmbd || an.rows !== 1 || fn.cols !== nEmbd || fn.rows !== 1) return null;
    for (const [name, out, inn] of linearShapes) {
      const a = tensor(prefix + name + ".a");
      const b = tensor(prefix + name + ".b");
      if (a.cols !== inn || b.rows !== out || a.rows !== b.cols) return null;
      const factor = parsed.factorMap.get(prefix + name + ".weight");
      if (!factor || factor.a.name !== prefix + name + ".a" || factor.b.name !== prefix + name + ".b") {
        return null;
      }
    }
  }

  const kvConfig = {};
  const kvTokenizer = {};
  for (const key of Object.keys(kv).sort()) {
    if (key.startsWith("tokenizer.")) kvTokenizer[key] = kv[key];
    else kvConfig[key] = kv[key];
  }
  const tensorDoc = {
    tensors: storedNames.map((name) => {
      const t = tensor(name);
      return {
        name, type: t.type, cols: t.cols, rows: t.rows, offset: t.offset, rowBytes: t.rowBytes,
      };
    }),
    factors: factorNames.map((name) => {
      const factor = parsed.factorMap.get(name);
      return { name, a: factor.a.name, b: factor.b.name };
    }),
  };
  let storedWeights = 0;
  let factorStored = 0;
  let denseWeights = 0;
  for (const name of storedNames) {
    const t = tensor(name);
    storedWeights += t.rows * t.cols;
  }
  for (const name of factorNames) {
    const factor = parsed.factorMap.get(name);
    factorStored += factor.a.rows * factor.a.cols + factor.b.rows * factor.b.cols;
    denseWeights += factor.b.rows * factor.a.cols;
  }
  const denseParameters = storedWeights - factorStored + denseWeights;
  if (!Number.isSafeInteger(storedWeights) || !Number.isSafeInteger(denseParameters)) return null;
  let linearMacsPerPosition = vocab * nEmbd;
  for (const name of factorNames) {
    const factor = parsed.factorMap.get(name);
    linearMacsPerPosition += factor.a.rows * factor.a.cols + factor.b.rows * factor.b.cols;
  }
  if (!Number.isSafeInteger(linearMacsPerPosition)) return null;

  const manifest = {
    weights: weightsDigest,
    engine: PINS.engine,
    config: hashText("rarext.glassbox.config.v1\n" + canonicalJson(kvConfig)),
    tokenizer: hashText("rarext.glassbox.tokenizer.v1\n" + canonicalJson(kvTokenizer)),
    tensors: hashText("rarext.glassbox.tensors.v1\n" + canonicalJson(tensorDoc)),
    layers: nLayer,
    embedding: nEmbd,
    heads: nHead,
    vocab,
    context,
    storedWeights,
    denseParameters,
    provenance: {
      license: typeof kv["general.license"] === "string" ? kv["general.license"] : null,
      trainingData: null,
    },
  };

  const embed = parsed.readRowArea(embedT);
  const outputNorm = parsed.readRowArea(outputNormT);
  const denseLinear = (baseName, out, inn) => {
    const aT = tensor(baseName + ".a");
    const chi = aT.rows;
    const a = parsed.readRowArea(aT);
    const b = parsed.readRowArea(tensor(baseName + ".b"));
    const w = new Float64Array(out * inn);
    for (let o = 0; o < out; o += 1) {
      const ob = o * chi;
      for (let i = 0; i < inn; i += 1) {
        let acc = 0;
        for (let k = 0; k < chi; k += 1) acc += b[ob + k] * a[k * inn + i];
        w[o * inn + i] = acc;
      }
    }
    return w;
  };
  const layers = [];
  for (let l = 0; l < nLayer; l += 1) {
    const prefix = `blk.${l}.`;
    layers.push({
      attnNorm: parsed.readRowArea(tensor(prefix + "attn_norm.weight")),
      ffnNorm: parsed.readRowArea(tensor(prefix + "ffn_norm.weight")),
      q: denseLinear(prefix + "attn_q", nEmbd, nEmbd),
      k: denseLinear(prefix + "attn_k", kvDim, nEmbd),
      v: denseLinear(prefix + "attn_v", kvDim, nEmbd),
      o: denseLinear(prefix + "attn_output", nEmbd, nEmbd),
      gate: denseLinear(prefix + "ffn_gate", nFfn, nEmbd),
      up: denseLinear(prefix + "ffn_up", nFfn, nEmbd),
      down: denseLinear(prefix + "ffn_down", nEmbd, nFfn),
    });
  }
  const tokenizer = buildTokenizer(kv);
  return {
    dims: {
      nLayer, nEmbd, nHead, nHeadKv, headDim, kvDim, nFfn, nRot,
      base, eps, vocab, context,
    },
    eos: Number(kv["tokenizer.ggml.eos_token_id"] ?? -1),
    manifest,
    embed,
    outputNorm,
    layers,
    linearMacsPerPosition,
    tokenizer,
  };
}

function computeProof(prepared, prompt, steps) {
  try {
    if (!prepared) return null;
    if (typeof prompt !== "string" || prompt.length === 0 || prompt.length > MAX_PROMPT_CHARS) {
      return null;
    }
    if (!Number.isSafeInteger(steps) || steps < 1) return null;
    const {
      nLayer, nEmbd, nHead, nHeadKv, headDim, kvDim, nFfn, nRot,
      base, eps, vocab, context,
    } = prepared.dims;
    const ids = prepared.tokenizer.encode(prompt);
    if (!Array.isArray(ids) || ids.length === 0) return null;
    for (const id of ids) {
      if (!Number.isSafeInteger(id) || id < 0 || id >= vocab) return null;
    }
    if (steps > context) return null;
    if (ids.length + steps - 1 > context) return null;

    const cacheK = prepared.layers.map(() => []);
    const cacheV = prepared.layers.map(() => []);
    const scale = 1 / Math.sqrt(headDim);
    const group = nHead / nHeadKv;

    const forward = (tokenId, position) => {
      const x = new Float64Array(nEmbd);
      const embOff = tokenId * nEmbd;
      for (let i = 0; i < nEmbd; i += 1) x[i] = prepared.embed[embOff + i];
      const witnesses = [];
      const attentionWitnesses = [];
      for (let l = 0; l < nLayer; l += 1) {
        const layer = prepared.layers[l];
        const norm = new Float64Array(nEmbd);
        let squares = 0;
        for (let i = 0; i < nEmbd; i += 1) squares += x[i] * x[i];
        const invRms = 1 / Math.sqrt(squares / nEmbd + eps);
        for (let i = 0; i < nEmbd; i += 1) {
          norm[i] = x[i] * invRms * layer.attnNorm[i];
        }
        const q = matvec(layer.q, nEmbd, nEmbd, norm);
        const k = matvec(layer.k, kvDim, nEmbd, norm);
        const v = matvec(layer.v, kvDim, nEmbd, norm);
        rope(q, nHead, headDim, nRot, position, base);
        rope(k, nHeadKv, headDim, nRot, position, base);
        cacheK[l].push(k);
        cacheV[l].push(v);
        const attn = new Float64Array(nEmbd);
        const count = cacheK[l].length;
        const attentionRows = [];
        for (let h = 0; h < nHead; h += 1) {
          const kvh = Math.floor(h / group);
          const qb = h * headDim;
          const kb = kvh * headDim;
          let maxScore = -Infinity;
          const scores = new Float64Array(count);
          for (let p = 0; p < count; p += 1) {
            const kp = cacheK[l][p];
            let score = 0;
            for (let d = 0; d < headDim; d += 1) score += q[qb + d] * kp[kb + d];
            score *= scale;
            scores[p] = score;
            if (score > maxScore) maxScore = score;
          }
          let denom = 0;
          for (let p = 0; p < count; p += 1) {
            const e = Math.exp(scores[p] - maxScore);
            scores[p] = e;
            denom += e;
          }
          const probs = new Float64Array(count);
          for (let p = 0; p < count; p += 1) probs[p] = scores[p] / denom;
          attentionRows.push(Array.from(probs));
          for (let d = 0; d < headDim; d += 1) {
            let weighted = 0;
            for (let p = 0; p < count; p += 1) {
              weighted += probs[p] * cacheV[l][p][kb + d];
            }
            attn[qb + d] = weighted;
          }
        }
        attentionWitnesses.push(hashText(
          "rarext.glassbox.attention.v1\n" + JSON.stringify(attentionRows),
        ));
        const hidden = matvec(layer.o, nEmbd, nEmbd, attn);
        for (let i = 0; i < nEmbd; i += 1) x[i] += hidden[i];

        const norm2 = new Float64Array(nEmbd);
        squares = 0;
        for (let i = 0; i < nEmbd; i += 1) squares += x[i] * x[i];
        const invRms2 = 1 / Math.sqrt(squares / nEmbd + eps);
        for (let i = 0; i < nEmbd; i += 1) {
          norm2[i] = x[i] * invRms2 * layer.ffnNorm[i];
        }
        const gate = matvec(layer.gate, nFfn, nEmbd, norm2);
        const up = matvec(layer.up, nFfn, nEmbd, norm2);
        for (let i = 0; i < nFfn; i += 1) {
          gate[i] = (gate[i] / (1 + Math.exp(-gate[i]))) * up[i];
        }
        const down = matvec(layer.down, nEmbd, nFfn, gate);
        for (let i = 0; i < nEmbd; i += 1) x[i] += down[i];
        for (let i = 0; i < nEmbd; i += 1) {
          if (!Number.isFinite(x[i])) throw new Error("non-finite activation");
        }
        witnesses.push(hashText("rarext.glassbox.layer.v1\n" + JSON.stringify(Array.from(x))));
      }
      const outNorm = new Float64Array(nEmbd);
      let squares = 0;
      for (let i = 0; i < nEmbd; i += 1) squares += x[i] * x[i];
      const invRms = 1 / Math.sqrt(squares / nEmbd + eps);
      for (let i = 0; i < nEmbd; i += 1) {
        outNorm[i] = x[i] * invRms * prepared.outputNorm[i];
      }
      const logits = matvec(prepared.embed, vocab, nEmbd, outNorm);
      return { witnesses, attention: attentionWitnesses, logits };
    };

    const positions = [];
    const tokens = [];
    const generated = [];
    let logits = null;
    for (let i = 0; i < ids.length; i += 1) {
      const out = forward(ids[i], i);
      positions.push({
        token: ids[i], layers: out.witnesses, attention: out.attention,
      });
      logits = out.logits;
    }
    while (generated.length < steps) {
      const evidence = chooseToken(logits);
      if (!evidence) return null;
      if (evidence.id === prepared.eos) break;
      generated.push(evidence.id);
      tokens.push(evidence);
      if (generated.length >= steps) break;
      const position = ids.length + generated.length - 1;
      if (position >= context) return null;
      const out = forward(evidence.id, position);
      positions.push({
        token: evidence.id, layers: out.witnesses, attention: out.attention,
      });
      logits = out.logits;
    }
    if (generated.length === 0) return null;
    const text = prepared.tokenizer.decode(generated);
    if (typeof text !== "string") return null;
    const N = positions.length;
    const linearMacs = N * prepared.linearMacsPerPosition;
    const attentionMacs = ((N * (N + 1)) / 2) * nLayer * nHead * 2 * headDim;
    const totalMacs = linearMacs + attentionMacs;
    const witnesses = N * nLayer;
    const attentionWitnessCount = N * nLayer;
    if (![linearMacs, attentionMacs, totalMacs, witnesses, attentionWitnessCount]
      .every(Number.isSafeInteger)) return null;
    const proof = {
      shape: GLASSBOX_SHAPE,
      prompt: hashText(prompt),
      // Committed generation cap; tokens.length <= steps when EOS stops early.
      steps,
      model: {
        ...prepared.manifest,
        provenance: { ...prepared.manifest.provenance },
      },
      compute: {
        positions: N,
        layers: nLayer,
        witnesses,
        attentionWitnesses: attentionWitnessCount,
        linearMacsPerPosition: prepared.linearMacsPerPosition,
        linearMacs,
        attentionMacs,
        totalMacs,
      },
      positions: positions.map((entry) => ({
        token: entry.token, layers: entry.layers.slice(), attention: entry.attention.slice(),
      })),
      tokens: tokens.map((entry) => ({
        id: entry.id,
        logitRoot: entry.logitRoot,
        logprob: entry.logprob,
        top: entry.top.map((alt) => ({ token: alt.token, logprob: alt.logprob })),
      })),
      traceRoot: "",
    };
    proof.traceRoot = traceRoot(proof);
    return { text, proof };
  } catch {
    return null;
  }
}

/** Independently compute the canonical glassbox trace for a prompt. */
export function independentGlassboxRun(prompt, steps = 12, weightsBytes = null) {
  const bytes = weightsBytes ?? readFileSync(DEFAULT_WEIGHTS_PATH);
  return computeProof(prepare(bytes), prompt, steps);
}

export function independentGlassboxManifest(weightsBytes = null) {
  const bytes = weightsBytes ?? readFileSync(DEFAULT_WEIGHTS_PATH);
  const prepared = prepare(bytes);
  if (!prepared) return null;
  return { ...prepared.manifest, provenance: { ...prepared.manifest.provenance } };
}

/** Returns null when the certificate re-verifies, or a rejection reason. */
export function independentVerifyGlassbox(prompt, cert, weightsBytes = null) {
  if (!sameKeys(cert, ["proof", "text"])) return "malformed certificate envelope";
  if (typeof cert.text !== "string") return "certificate text is not a string";
  const proof = cert.proof;
  if (!sameKeys(proof, PROOF_KEYS)) return "proof does not carry exactly the glassbox-run operands";
  if (proof.shape !== GLASSBOX_SHAPE) return "wrong proof shape";
  if (typeof prompt !== "string" || prompt.length === 0 || prompt.length > MAX_PROMPT_CHARS) {
    return "invalid prompt";
  }
  if (proof.prompt !== hashText(prompt)) return "prompt digest mismatch";
  if (!Number.isSafeInteger(proof.steps) || proof.steps < 1) {
    return "invalid steps";
  }
  if (!isHex64(proof.traceRoot)) return "invalid trace root";
  if (!sameKeys(proof.model, MODEL_KEYS)) return "model manifest keys changed";
  if (!sameKeys(proof.model.provenance, PROVENANCE_KEYS)) return "provenance keys changed";
  if (proof.model.weights !== PINS.weights) return "weights digest is not the pinned artifact";
  if (proof.model.engine !== PINS.engine) return "engine digest is not the pinned artifact";
  if (!Number.isSafeInteger(proof.model.layers) || proof.model.layers < 1) return "invalid layer count";
  if (!Number.isSafeInteger(proof.model.vocab) || proof.model.vocab < 1) return "invalid vocab size";
  if (!Number.isSafeInteger(proof.model.context) || proof.model.context < 1
    || proof.steps > proof.model.context) return "steps outside the model context";
  if (!sameKeys(proof.compute, COMPUTE_KEYS)) return "compute accounting keys changed";
  if (!Number.isSafeInteger(proof.compute.positions) || proof.compute.positions < 1) {
    return "invalid position count";
  }
  if (!Array.isArray(proof.positions) || proof.positions.length !== proof.compute.positions) {
    return "position witnesses do not match the committed count";
  }
  for (const entry of proof.positions) {
    if (!sameKeys(entry, POSITION_KEYS)) return "position entry keys changed";
    if (!Number.isSafeInteger(entry.token) || entry.token < 0 || entry.token >= proof.model.vocab) {
      return "position token out of range";
    }
    if (!Array.isArray(entry.layers) || entry.layers.length !== proof.model.layers) {
      return "position layer witness count mismatch";
    }
    for (const digest of entry.layers) if (!isHex64(digest)) return "invalid layer witness digest";
    if (!Array.isArray(entry.attention) || entry.attention.length !== proof.model.layers) {
      return "position attention witness count mismatch";
    }
    for (const digest of entry.attention) if (!isHex64(digest)) return "invalid attention witness digest";
  }
  if (!Array.isArray(proof.tokens) || proof.tokens.length < 1
    || proof.tokens.length > proof.steps) {
    return "generated token entries fall outside the committed step cap";
  }
  const expectedTop = Math.min(TOP_COUNT, proof.model.vocab);
  for (const entry of proof.tokens) {
    if (!sameKeys(entry, TOKEN_KEYS)) return "token entry keys changed";
    if (!Number.isSafeInteger(entry.id) || entry.id < 0 || entry.id >= proof.model.vocab) {
      return "token id out of range";
    }
    if (!isHex64(entry.logitRoot)) return "invalid full-vocabulary logit digest";
    if (typeof entry.logprob !== "number" || !Number.isFinite(entry.logprob)) {
      return "invalid token logprob";
    }
    if (!Array.isArray(entry.top) || entry.top.length !== expectedTop) return "top alternatives changed";
    for (const alt of entry.top) {
      if (!sameKeys(alt, TOP_KEYS)) return "top entry keys changed";
      if (!Number.isSafeInteger(alt.token) || alt.token < 0 || alt.token >= proof.model.vocab) {
        return "alternative token out of range";
      }
      if (typeof alt.logprob !== "number" || !Number.isFinite(alt.logprob)) {
        return "invalid alternative logprob";
      }
    }
  }

  const bytes = weightsBytes ?? readFileSync(DEFAULT_WEIGHTS_PATH);
  const prepared = prepare(bytes);
  if (!prepared) return "model bytes are not the pinned glassbox artifact";
  if (canonicalJson(proof.model) !== canonicalJson(prepared.manifest)) {
    return "model manifest does not equal the recomputed manifest";
  }
  const recomputed = computeProof(prepared, prompt, proof.steps);
  if (!recomputed) return "trace is outside the glassbox fragment";
  if (recomputed.text !== cert.text) return "answer text does not match the recomputed trace";
  if (canonicalJson(recomputed.proof) !== canonicalJson(proof)) {
    return "certificate fields do not match the recomputed trace";
  }
  return null;
}

if (process.argv[1] && process.argv[1].endsWith("independent-glassbox-verifier.mjs")) {
  const prompt = process.argv[2] ?? "rows: -alpha|$10\nq: what is the price of the alpha?\na: ";
  const steps = Number(process.argv[3] ?? 12);
  const t0 = performance.now();
  const result = independentGlassboxRun(prompt, steps);
  console.log(JSON.stringify({
    text: result?.text ?? null,
    traceRoot: result?.proof?.traceRoot ?? null,
    compute: result?.proof?.compute ?? null,
    ms: Math.round(performance.now() - t0),
  }, null, 2));
}
