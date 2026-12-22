#!/usr/bin/env node
/**
 * derive-context-gguf.mjs — build a DERIVED GGUF whose declared context is
 * longer, by rewriting the KV header only. The tensor data is copied verbatim,
 * so the weights are byte-identical; only metadata changes.
 *
 * WHY THIS EXISTS
 *
 * The context limit is not a property of the weights. The engine reads
 * `${arch}.context_length` and `${arch}.rope.scaling.*` from the container and
 * derives its window and its RoPE scaling from them. A container that declares
 * a longer context is therefore a *different artifact* — a derived one — and
 * it can be measured against the frozen suites before anyone thinks about
 * promoting it. This tool builds that artifact without touching the shipped
 * bytes.
 *
 * It refuses to guess: it parses the real header, copies every KV entry it does
 * not own byte-for-byte (so tokenizer arrays survive exactly), and writes the
 * new entries with explicit GGUF types. The derived file records the sha256 of
 * its source, so provenance travels with it.
 *
 *   node tools/rank/derive-context-gguf.mjs --ctx 4096 --out tools/entangle/derived-ctx4096.gguf
 *   node tools/rank/derive-context-gguf.mjs --inspect
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const abs = (p) => (isAbsolute(p) ? p : resolve(root, p));

const IN = abs(arg("in", "apps/web/public/rarext-entangled-chi48.gguf"));
const OUT = abs(arg("out", "tools/entangle/derived-context.gguf"));
const CTX = Number(arg("ctx", 4096));
const ORIG = Number(arg("orig", 512));
const METHOD = arg("method", "linear");
const INSPECT = args.includes("--inspect");

// GGUF scalar type ids (the engine's readScalar accepts exactly these).
const T = { U8: 0, I8: 1, U16: 2, I16: 3, U32: 4, I32: 5, F32: 6, BOOL: 7, STRING: 8, ARRAY: 9, U64: 10, I64: 11, F64: 12 };

class Reader {
  constructor(buf, offset = 0) { this.buf = buf; this.offset = offset; }
  u8() { const v = this.buf.readUInt8(this.offset); this.offset += 1; return v; }
  i8() { const v = this.buf.readInt8(this.offset); this.offset += 1; return v; }
  u16() { const v = this.buf.readUInt16LE(this.offset); this.offset += 2; return v; }
  i16() { const v = this.buf.readInt16LE(this.offset); this.offset += 2; return v; }
  u32() { const v = this.buf.readUInt32LE(this.offset); this.offset += 4; return v; }
  i32() { const v = this.buf.readInt32LE(this.offset); this.offset += 4; return v; }
  u64() { const v = this.buf.readBigUInt64LE(this.offset); this.offset += 8; return Number(v); }
  i64() { const v = this.buf.readBigInt64LE(this.offset); this.offset += 8; return Number(v); }
  f32() { const v = this.buf.readFloatLE(this.offset); this.offset += 4; return v; }
  f64() { const v = this.buf.readDoubleLE(this.offset); this.offset += 8; return v; }
  str() {
    const n = this.u64();
    const s = this.buf.toString("utf8", this.offset, this.offset + n);
    this.offset += n;
    return s;
  }
}

/** Read one scalar value and return it (arrays returned as JS arrays). */
function readValue(reader, type) {
  switch (type) {
    case T.U8: return reader.u8();
    case T.I8: return reader.i8();
    case T.U16: return reader.u16();
    case T.I16: return reader.i16();
    case T.U32: return reader.u32();
    case T.I32: return reader.i32();
    case T.F32: return reader.f32();
    case T.BOOL: return reader.u8() !== 0;
    case T.STRING: return reader.str();
    case T.U64: return reader.u64();
    case T.I64: return reader.i64();
    case T.F64: return reader.f64();
    case T.ARRAY: {
      const elementType = reader.u32();
      const length = reader.u64();
      const out = new Array(length);
      for (let i = 0; i < length; i += 1) out[i] = readValue(reader, elementType);
      return out;
    }
    default: throw new Error(`unsupported GGUF scalar type ${type}`);
  }
}

function serializeValue(type, value) {
  const parts = [];
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v, 0); return b; };
  const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v), 0); return b; };
  const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v, 0); return b; };
  const str = (v) => { const raw = Buffer.from(String(v), "utf8"); return Buffer.concat([u64(raw.length), raw]); };
  switch (type) {
    case T.U32: return u32(value);
    case T.I32: { const b = Buffer.alloc(4); b.writeInt32LE(value, 0); return b; }
    case T.F32: return f32(value);
    case T.U64: return u64(value);
    case T.I64: { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(value), 0); return b; }
    case T.F64: { const b = Buffer.alloc(8); b.writeDoubleLE(value, 0); return b; }
    case T.U8: return Buffer.from([value & 0xff]);
    case T.BOOL: return Buffer.from([value ? 1 : 0]);
    case T.STRING: return str(value);
    default: throw new Error(`cannot serialize GGUF type ${type}`);
  }
}

const bytes = readFileSync(IN);
const reader = new Reader(bytes);
const magic = bytes.toString("latin1", 0, 4);
if (magic !== "GGUF") throw new Error(`not a GGUF file (magic ${JSON.stringify(magic)})`);
reader.offset = 4;
const version = reader.u32();
if (version < 2 || version > 3) throw new Error(`unsupported GGUF version ${version}`);
const tensorCount = reader.u64();
const kvCount = reader.u64();

const entries = [];
for (let i = 0; i < kvCount; i += 1) {
  const start = reader.offset;
  const key = reader.str();
  const type = reader.u32();
  const valueStart = reader.offset;
  const value = readValue(reader, type);
  entries.push({ key, type, value, start, end: reader.offset, valueStart });
}
const kvEnd = reader.offset;

// Tensor infos: keep the raw bytes so names/dims/types/offsets survive exactly.
const tensorInfoStart = reader.offset;
for (let t = 0; t < tensorCount; t += 1) {
  reader.str();
  const nDims = reader.u32();
  for (let d = 0; d < nDims; d += 1) reader.u64();
  reader.u32();
  reader.u64();
}
const headerEnd = reader.offset;
const alignmentEntry = entries.find((e) => e.key === "general.alignment");
const alignment = alignmentEntry && Number.isInteger(alignmentEntry.value) && alignmentEntry.value > 0 ? alignmentEntry.value : 32;
const dataStart = Math.ceil(headerEnd / alignment) * alignment;

const byKey = new Map(entries.map((e) => [e.key, e]));

if (INSPECT) {
  console.log(`GGUF v${version} · ${tensorCount} tensors · ${kvCount} kv entries · ${bytes.length} bytes`);
  console.log(`header ${headerEnd} bytes · data starts at ${dataStart} (alignment ${alignment}) · data ${bytes.length - dataStart} bytes`);
  console.log(`sha256 ${createHash("sha256").update(bytes).digest("hex")}`);
  for (const e of entries) {
    const shown = Array.isArray(e.value) ? `[array ${e.value.length}]` : typeof e.value === "string" ? JSON.stringify(e.value.slice(0, 60)) : String(e.value);
    if (/context|rope|scaling|name|architecture|alignment/i.test(e.key)) console.log(`  ${e.key} (type ${e.type}) = ${shown}`);
  }
  process.exit(0);
}

if (!Number.isInteger(CTX) || CTX < 2) throw new Error(`--ctx must be an integer >= 2 (got ${arg("ctx")})`);
if (!Number.isInteger(ORIG) || ORIG < 2) throw new Error(`--orig must be an integer >= 2 (got ${arg("orig")})`);
if (METHOD !== "linear" && METHOD !== "ntk") throw new Error(`unsupported --method ${METHOD} (this build knows: linear, ntk)`);

const arch = byKey.get("general.architecture")?.value;
if (typeof arch !== "string" || !arch) throw new Error("container declares no general.architecture");
const ctxKey = `${arch}.context_length`;
const ctxEntry = byKey.get(ctxKey);
if (!ctxEntry) throw new Error(`container declares no ${ctxKey}; refusing to guess`);
if (ctxEntry.type !== T.U32 && ctxEntry.type !== T.U64) {
  throw new Error(`${ctxKey} has type ${ctxEntry.type}, not an integer; refusing to rewrite it`);
}

const overrides = new Map();
overrides.set(ctxKey, { type: ctxEntry.type, value: CTX });
if (METHOD === "linear") {
  // Position interpolation: multiply every position by orig/ctx. The engine
  // reads `rope.scaling.factor` and applies it inside rope().
  overrides.set(`${arch}.rope.scaling.type`, { type: T.STRING, value: "linear" });
  overrides.set(`${arch}.rope.scaling.original_context_length`, { type: T.U32, value: ORIG });
  overrides.set(`${arch}.rope.scaling.factor`, { type: T.F32, value: ORIG / CTX });
} else {
  // NTK-aware scaling: raise the RoPE base so high-frequency dimensions are
  // barely moved and low-frequency dimensions stretch to the new window.
  // The engine reads `rope.freq_base` directly, so no code change is needed.
  const baseKey = `${arch}.rope.freq_base`;
  const baseEntry = byKey.get(baseKey);
  if (!baseEntry || baseEntry.type !== T.F32) throw new Error(`container declares no float ${baseKey}`);
  const nRotEntry = byKey.get(`${arch}.rope.dimension_count`);
  const nRot = nRotEntry ? Number(nRotEntry.value) : 32;
  if (!(nRot > 2)) throw new Error(`rope.dimension_count ${nRot} is not usable for NTK`);
  const scaled = Number(baseEntry.value) * Math.pow(CTX / ORIG, nRot / (nRot - 2));
  overrides.set(baseKey, { type: T.F32, value: scaled });
  overrides.set(`${arch}.rope.scaling.type`, { type: T.STRING, value: "ntk" });
  overrides.set(`${arch}.rope.scaling.original_context_length`, { type: T.U32, value: ORIG });
}
// Provenance: which bytes this was derived from, and how.
overrides.set("rarext.derived.from_sha256", { type: T.STRING, value: createHash("sha256").update(bytes).digest("hex") });
overrides.set("rarext.derived.method", { type: T.STRING, value: `${METHOD} ${ORIG}->${CTX}` });

const newEntries = [];
for (const entry of entries) {
  const override = overrides.get(entry.key);
  if (override) {
    newEntries.push({ key: entry.key, type: override.type, value: override.value });
  } else {
    // Copy the original bytes verbatim (key + type + value).
    newEntries.push({ raw: bytes.subarray(entry.start, entry.end) });
  }
}
for (const [key, { type, value }] of overrides) {
  if (!byKey.has(key)) newEntries.push({ key, type, value });
}

const headerParts = [];
const magicBuf = Buffer.from("GGUF", "latin1");
const u32buf = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v, 0); return b; };
const u64buf = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v), 0); return b; };
headerParts.push(magicBuf, u32buf(version), u64buf(tensorCount), u64buf(newEntries.length));
for (const entry of newEntries) {
  if (entry.raw) {
    headerParts.push(entry.raw);
  } else {
    const keyBuf = Buffer.from(entry.key, "utf8");
    headerParts.push(u64buf(keyBuf.length), keyBuf, u32buf(entry.type), serializeValue(entry.type, entry.value));
  }
}
headerParts.push(bytes.subarray(tensorInfoStart, headerEnd));
let header = Buffer.concat(headerParts);
const newDataStart = Math.ceil(header.length / alignment) * alignment;
if (newDataStart > header.length) header = Buffer.concat([header, Buffer.alloc(newDataStart - header.length)]);
const out = Buffer.concat([header, bytes.subarray(dataStart)]);
writeFileSync(OUT, out);

const digest = createHash("sha256").update(out).digest("hex");
console.log(`derived ${OUT}`);
console.log(`  ${out.length} bytes sha256:${digest}`);
console.log(`  source ${IN}`);
console.log(`  ${ctxKey}: ${ctxEntry.value} -> ${CTX} · ${METHOD} scaling (orig ${ORIG})`);
console.log(`  weights region ${bytes.length - dataStart} bytes copied verbatim`);
