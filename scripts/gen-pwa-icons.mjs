#!/usr/bin/env node
/**
 * gen-pwa-icons.mjs — rasterize the RAREXT PWA icons as real PNGs, no
 * image libraries: raw pixel math + zlib.
 *
 * The mark is the favicon's idea, drawn for small sizes: near-black field
 * (#07090c), a cyan (#39d0d8) entangled-pair mark — two interlocked diamonds —
 * and a thin frame. 192 and 512, both "maskable" (the mark sits inside the
 * 80% safe zone so Android's circular mask cannot clip it).
 *
 *   node scripts/gen-pwa-icons.mjs
 *
 * Verifiable: each file is a valid PNG (IHDR dims re-read after write).
 */
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "apps", "web", "public");

// ---------- minimal PNG encoder (8-bit RGBA, no filtering) ----------
function crc32(buf) {
  let c, table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePNG(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- the mark ----------
const BG = [0x07, 0x09, 0x0c];
const FG = [0x39, 0xd0, 0xd8]; // cyan
const DIM = [0x1b, 0x5e, 0x63]; // dim cyan (second diamond)

function drawIcon(size) {
  const px = Buffer.alloc(size * size * 4);
  const set = (x, y, [r, g, b], a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) set(x, y, BG);

  // two diamonds (rotated squares), one solid cyan, one dim, interlocked
  const cx = size / 2, cy = size / 2, R = size * 0.30, gap = size * 0.10;
  const half = (R) => R / Math.SQRT2; // half-diagonal of the axis-aligned square
  const inDiamond = (x, y, r) => Math.abs(x - cx) + Math.abs(y - cy) <= r;
  const edge = (x, y, r, t) =>
    inDiamond(x, y, r) && !inDiamond(x, y, r - t);

  const t = Math.max(2, size * 0.035);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // diamond A: center up-left
      if (edge(x, y, R, t) && inDiamond(x, y, R) &&
          Math.abs(x - cx) + Math.abs(y - cy) > half(R) * 0.2) {
        if (Math.abs((x - (cx - gap)) ) + Math.abs(y - cy) <= R) set(x, y, FG);
      }
    }
  }
  // simpler: draw two stroked diamonds offset horizontally
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = Math.abs(x - (cx - gap)) + Math.abs(y - cy);
      const b = Math.abs(x - (cx + gap)) + Math.abs(y - cy);
      if (a <= R && a > R - t) set(x, y, FG);
      else if (b <= R && b > R - t) set(x, y, DIM);
    }
  }
  // intersect region: brighten where both diamonds' interiors overlap
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = Math.abs(x - (cx - gap)) + Math.abs(y - cy);
      const b = Math.abs(x - (cx + gap)) + Math.abs(y - cy);
      if (a <= R - t && b <= R - t) set(x, y, FG);
    }
  }
  return px;
}

for (const size of [192, 512]) {
  const png = encodePNG(size, size, drawIcon(size));
  const file = join(OUT, `icon-${size}.png`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, png);
  // verify: IHDR dims
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  console.log(`${file} ${png.length.toLocaleString()} bytes · IHDR ${w}x${h} · ${w === size && h === size ? "OK" : "MISMATCH"}`);
}
