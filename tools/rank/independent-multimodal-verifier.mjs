#!/usr/bin/env node
/**
 * independent-multimodal-verifier.mjs — a SECOND implementation of the pixel
 * certificate protocol.
 *
 * WHY A SECOND IMPLEMENTATION
 *
 * The shipped module decodes a PNG with its own pure-JS inflate. If the
 * verifier used the SAME code, then "the certificate verifies" would only
 * mean "the certificate agrees with itself" — a tautology. A bug in the
 * inflate would be invisible, because the same bug would produce the same
 * wrong pixels on both sides.
 *
 * So this file decodes the PNG with node's `zlib.inflateSync` — a different
 * implementation of DEFLATE, by different authors, in a different language —
 * and re-derives the census, the answer and the question's family with its
 * OWN code. It shares no code with the page.
 *
 * It also shares no code with the GENERATOR: the gold it compares against is
 * recomputed from the image here, so a generator bug and a verifier bug would
 * have to agree in exactly the same way to hide a defect.
 *
 * What it checks:
 *   - the image digest in the proof is the digest of THESE bytes
 *   - the raster digest in the proof is the digest of ITS OWN decode
 *   - the family and parameters in the proof are the ones the question names
 *   - the answer it computes from the pixels is the certificate's answer
 */
import { inflateSync } from "node:zlib";
import { createHash } from "node:crypto";

const COLORS = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 255, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  cyan: [0, 255, 255],
  magenta: [255, 0, 255],
};
const COLOR_NAMES = Object.keys(COLORS);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const MAX_PIXELS = 16777216;
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Decode a standard PNG with node's inflate. Returns null when refused. */
function decode(bytes) {
  bytes = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes ?? []);
  if (bytes.length < 8) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i += 1) if (bytes[i] !== sig[i]) return null;

  let width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  let sawIhdr = false, sawIend = false, idatEnded = false;
  const idat = [];
  let idatBytes = 0;
  let palette = null;
  let trns = null;

  let at = 8;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) return null;
    const len = bytes.readUInt32BE(at);
    const type = bytes.toString("ascii", at + 4, at + 8);
    const dataAt = at + 8;
    const crcAt = dataAt + len;
    if (crcAt + 4 > bytes.length) return null;
    const data = bytes.subarray(dataAt, crcAt);
    if (crc32(bytes.subarray(at + 4, crcAt)) !== bytes.readUInt32BE(crcAt)) return null;

    if (!sawIhdr && type !== "IHDR") return null;
    if (type === "IHDR") {
      if (sawIhdr || at !== 8 || len !== 13) return null;
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8]; colorType = data[9];
      if (data[10] !== 0 || data[11] !== 0) return null;
      interlace = data[12];
      sawIhdr = true;
    } else if (type === "PLTE") {
      if (palette || idatBytes || len === 0 || len % 3 !== 0 || len > 768) return null;
      palette = Buffer.from(data);
    } else if (type === "tRNS") {
      if (trns || idatBytes) return null;
      trns = Buffer.from(data);
    } else if (type === "IDAT") {
      if (idatEnded) return null;
      idat.push(Buffer.from(data));
      idatBytes += len;
      if (!Number.isSafeInteger(idatBytes)) return null;
    } else if (type === "IEND") {
      if (len !== 0 || !idatBytes) return null;
      sawIend = true;
      at = crcAt + 4;
      break;
    } else {
      if ((type.charCodeAt(0) & 0x20) === 0) return null;
      if (idatBytes) idatEnded = true;
    }
    at = crcAt + 4;
  }
  if (!sawIhdr || !sawIend || at !== bytes.length || !width || !height || interlace !== 0 || depth !== 8) return null;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) return null;
  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount) || pixelCount > MAX_PIXELS) return null;
  if (colorType === 3 && !palette) return null;
  if (colorType !== 3 && trns && ((colorType === 0 && trns.length !== 2)
    || (colorType === 2 && trns.length !== 6) || colorType === 4 || colorType === 6)) return null;
  if (colorType === 3 && trns && palette && trns.length > palette.length / 3) return null;

  const stride = width * channels;
  const expected = height * (stride + 1);
  if (!Number.isSafeInteger(expected) || expected <= 0) return null;
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat, idatBytes), { maxOutputLength: expected });
  } catch { return null; }
  if (raw.length !== expected) return null;

  const lines = Buffer.alloc(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const rowAt = y * (stride + 1) + 1;
    const dst = y * stride;
    const prev = dst - stride;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? lines[dst + x - channels] : 0;
      const b = y > 0 ? lines[prev + x] : 0;
      const c = (x >= channels && y > 0) ? lines[prev + x - channels] : 0;
      const v = raw[rowAt + x];
      if (filter === 0) lines[dst + x] = v;
      else if (filter === 1) lines[dst + x] = (v + a) & 0xff;
      else if (filter === 2) lines[dst + x] = (v + b) & 0xff;
      else if (filter === 3) lines[dst + x] = (v + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) lines[dst + x] = (v + paeth(a, b, c)) & 0xff;
      else return null;
    }
  }

  const pixels = Buffer.alloc(pixelCount * 4);
  for (let i = 0, p = 0; i < pixelCount; i += 1, p += 4) {
    const o = i * channels;
    let r = 0, g = 0, b = 0, a = 255;
    if (colorType === 0) { r = g = b = lines[o]; if (trns && lines[o] === (trns[0] << 8 | trns[1])) a = 0; }
    else if (colorType === 2) {
      r = lines[o]; g = lines[o + 1]; b = lines[o + 2];
      if (trns) {
        const kr = trns[0] << 8 | trns[1], kg = trns[2] << 8 | trns[3], kb = trns[4] << 8 | trns[5];
        if (r === kr && g === kg && b === kb) a = 0;
      }
    } else if (colorType === 3) {
      const idx = lines[o];
      if (idx * 3 + 2 >= palette.length) return null;
      r = palette[idx * 3]; g = palette[idx * 3 + 1]; b = palette[idx * 3 + 2];
      if (trns && idx < trns.length) a = trns[idx];
    } else if (colorType === 4) { r = g = b = lines[o]; a = lines[o + 1]; }
    else { r = lines[o]; g = lines[o + 1]; b = lines[o + 2]; a = lines[o + 3]; }
    pixels[p] = r; pixels[p + 1] = g; pixels[p + 2] = b; pixels[p + 3] = a;
  }
  return { width, height, pixels };
}

const INSTRUCTIONS = [
  "answer with only the number.",
  "answer with only the color name.",
  "answer with only yes or no.",
];

/** The family and parameters a question names — this file's own parser. */
function parseQuestion(question) {
  let q = String(question ?? "").trim().toLowerCase();
  for (const ins of INSTRUCTIONS) {
    if (q.endsWith(` ${ins}`)) { q = q.slice(0, -(ins.length + 1)).trim(); break; }
  }
  q = q.replace(/[?!.]+\s*$/, "").trim();
  const alt = COLOR_NAMES.join("|");
  if (/^how many pixels wide is the image$/.test(q)) return { kind: "png-width" };
  if (/^how many pixels tall is the image$/.test(q)) return { kind: "png-height" };
  if (/^how many pixels are there in total$/.test(q)) return { kind: "png-total" };
  if (/^how many distinct colors are in the image$/.test(q)) return { kind: "png-distinct" };
  let m = new RegExp(`^how many (${alt}) pixels are in the image$`).exec(q);
  if (m) return { kind: "png-count-color", color: m[1] };
  if (/^what is the most common color in the image$/.test(q)) return { kind: "png-dominant" };
  m = new RegExp(`^does the image contain any (${alt}) pixels$`).exec(q);
  if (m) return { kind: "png-contains", color: m[1] };
  m = new RegExp(`^are there more (${alt}) pixels than (${alt}) pixels$`).exec(q);
  if (m) return { kind: "png-more", a: m[1], b: m[2] };
  return null;
}

/** The census — this file's own. */
function census(img) {
  const counts = new Map();
  for (let i = 0; i < img.pixels.length; i += 4) {
    if (img.pixels[i + 3] < 128) continue;
    const key = `${img.pixels[i]},${img.pixels[i + 1]},${img.pixels[i + 2]}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const named = new Map();
  for (const name of COLOR_NAMES) {
    const c = COLORS[name];
    named.set(name, counts.get(`${c[0]},${c[1]},${c[2]}`) ?? 0);
  }
  let dominant = null, dominantCount = 0, tie = false;
  for (const [key, n] of counts) {
    if (n > dominantCount) { dominant = key; dominantCount = n; tie = false; }
    else if (n === dominantCount) tie = true;
  }
  let dominantName = null;
  if (dominant && !tie) {
    const [r, g, b] = dominant.split(",").map(Number);
    for (const name of COLOR_NAMES) {
      const c = COLORS[name];
      if (c[0] === r && c[1] === g && c[2] === b) { dominantName = name; break; }
    }
  }
  return { named, distinct: counts.size, dominantName, tie };
}

/** The answer — this file's own. */
function answer(img, params) {
  if (!img || !params) return null;
  const c = census(img);
  switch (params.kind) {
    case "png-width": return String(img.width);
    case "png-height": return String(img.height);
    case "png-total": return String(img.width * img.height);
    case "png-distinct": return String(c.distinct);
    case "png-count-color": return String(c.named.get(params.color));
    case "png-dominant": return c.tie ? null : c.dominantName;
    case "png-contains": return c.named.get(params.color) > 0 ? "yes" : "no";
    case "png-more": return c.named.get(params.a) > c.named.get(params.b) ? "yes" : "no";
    default: return null;
  }
}

/**
 * Verify a pixel certificate. Returns null when it verifies, or the reason it
 * does not — a refusal with a reason is more useful than a boolean.
 */
export function independentVerifyPixel(pngBytes, question, cert) {
  const bytes = Buffer.from(pngBytes);
  if (!cert || !cert.proof || typeof cert.proof.image !== "string") return "no proof";
  if (cert.proof.image !== sha256(bytes)) return "image digest mismatch";
  const img = decode(bytes);
  if (!img) return "image refused by the independent decoder";
  if (cert.proof.raster !== sha256(img.pixels)) return "raster digest mismatch";
  const params = parseQuestion(question);
  if (!params) return "question not recognised";
  if (cert.proof.kind !== params.kind) return "family mismatch";
  const carried = cert.proof.params ?? {};
  const carriedKeys = Object.keys(carried).sort();
  const wantedKeys = Object.keys(params).sort();
  if (carriedKeys.length !== wantedKeys.length) return "parameter set mismatch";
  if (carriedKeys.some((k, i) => k !== wantedKeys[i])) return "parameter set mismatch";
  for (const k of wantedKeys) if (carried[k] !== params[k]) return `parameter mismatch: ${k}`;
  const mine = answer(img, params);
  if (!mine) return "no decidable answer";
  if (mine !== cert.text) return `answer mismatch: mine ${mine}, certificate ${cert.text}`;
  if (cert.proof.answer === undefined) return "no proof answer";
  if (cert.proof.answer !== mine) return "proof answer mismatch";
  return null;
}

/** The answer this implementation derives from the image, or null. */
export function independentPixelAnswer(pngBytes, question) {
  const img = decode(Buffer.from(pngBytes));
  if (!img) return null;
  const params = parseQuestion(question);
  if (!params) return null;
  return answer(img, params);
}

export { decode as independentDecodePng, parseQuestion as independentParseQuestion };
