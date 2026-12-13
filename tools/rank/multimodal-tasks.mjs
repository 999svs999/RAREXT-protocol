#!/usr/bin/env node
/**
 * multimodal-tasks.mjs — the ONE generator for the pixel-perception surface.
 *
 * WHY A SHARED GENERATOR
 *
 * The certified suite and the live rival comparison must not use two
 * measuring sticks. If the suite generated its own images and the live probe
 * generated its own, a difference between the two numbers could be a
 * difference between the suites rather than a difference between the
 * systems. So both import THIS file: the same scenes, the same PNG bytes,
 * the same questions, the same golds, the same scoring rule.
 *
 * WHAT IS MEASURED
 *
 * A STANDARD PNG — the same bytes a browser, a phone or a hosted vision model
 * reads. The scenes are deliberately simple and HARD-EDGED (no anti-aliasing),
 * so every pixel is exactly one of the eight named colors and every question
 * has a single decidable answer computed from the raster itself.
 *
 * The GOLD is computed HERE, from the scene's own raster, before the PNG is
 * encoded — not by running the system under test. That is what makes it a
 * third-party gold: if the shipped reader mis-decodes a pixel, the gold does
 * not move with it.
 *
 * THE QUESTION SET is deliberately MIXED, and the mix is published:
 *
 *   families a vision model is naturally good at   → dominant color,
 *                                                       contains-a-color,
 *                                                       more-A-than-B
 *   families that need PIXEL PRECISION             → exact counts, exact
 *                                                       distinct-color count
 *   families that need only the header              → width, height, total
 *
 * A suite built only out of the hard families would be a suite rigged to
 * lose to a rival; one built only out of the easy ones would be a brochure.
 * Both are in, and the per-family breakdown is published with the result.
 */
import { deflateSync } from "node:zlib";

// ── the named colors ────────────────────────────────────────────────────────
export const COLORS = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 255, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  cyan: [0, 255, 255],
  magenta: [255, 0, 255],
};
export const COLOR_NAMES = Object.keys(COLORS);

// ── the question families ───────────────────────────────────────────────────
/**
 * Each family names the question STEM, the short-answer contract the same
 * question is put under when it is asked of a free-text rival, and how the
 * answer is scored. The contract text is part of the question, so both sides
 * are asked the SAME question and scored by the SAME rule.
 */
export const FAMILIES = [
  { kind: "png-width", stem: "how many pixels wide is the image", contract: "number" },
  { kind: "png-height", stem: "how many pixels tall is the image", contract: "number" },
  { kind: "png-total", stem: "how many pixels are there in total", contract: "number" },
  { kind: "png-distinct", stem: "how many distinct colors are in the image", contract: "number" },
  { kind: "png-count-color", stem: "how many {color} pixels are in the image", contract: "number" },
  { kind: "png-dominant", stem: "what is the most common color in the image", contract: "color" },
  { kind: "png-contains", stem: "does the image contain any {color} pixels", contract: "yesno" },
  { kind: "png-more", stem: "are there more {a} pixels than {b} pixels", contract: "yesno" },
];

export const CONTRACT_TEXT = {
  number: "answer with only the number.",
  color: "answer with only the color name.",
  yesno: "answer with only yes or no.",
};

/** Build the question text for a family, with its contract. */
export function buildQuestion(family, params) {
  const filled = family.stem.replace(/\{(\w+)\}/g, (_, k) => String(params?.[k] ?? ""));
  const contract = CONTRACT_TEXT[family.contract];
  return `${filled}? ${contract}`;
}

// ── the scoring rule ────────────────────────────────────────────────────────
/**
 * Score a free-text answer against the gold, by the family's contract.
 *
 * This is deliberately TOLERANT of FORMATTING and STRICT of CONTENT:
 *
 *   number — the gold's number appears in the answer. "There are 400 red
 *            pixels." is right; "about 400" is right; "many" is wrong.
 *   color  — the gold's color name appears in the answer. "The most common
 *            color is white." is right. The color names are never a
 *            substring of one another, so "red" cannot be satisfied by
 *            "reddish" in the other direction.
 *   yesno  — the FIRST standalone yes/no token in the answer decides. A
 *            rival that writes "No, there is no green pixel" is wrong, not
 *            right, and one that writes "yes, definitely" is right.
 *
 * @returns {boolean}
 */
export function pixelAnswerOk(got, gold, family) {
  const text = String(got ?? "").toLowerCase().trim();
  if (!text) return false;
  const contract = family?.contract ?? "number";
  if (contract === "number") {
    const want = Number(gold);
    if (!Number.isFinite(want)) return false;
    // every number in the answer, with thousands separators normalized away
    const clean = text.replace(/(\d)[ \u00a0\u202f\u2009](?=\d{3}(?!\d))/g, "$1").replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
    for (const m of clean.matchAll(/(\d+(?:\.\d+)?)/g)) {
      if (Math.abs(Number(m[1]) - want) < 1e-9) return true;
    }
    return false;
  }
  if (contract === "color") {
    const want = String(gold).toLowerCase();
    return new RegExp(`(^|[^a-z])${want}([^a-z]|$)`).test(text);
  }
  // yesno
  const tokens = text.replace(/[^a-z]+/g, " ").trim().split(/\s+/).filter(Boolean);
  for (const t of tokens) {
    if (t === "yes" || t === "no") return t === String(gold).toLowerCase();
  }
  return false;
}

// ── a PNG writer (node zlib — a DIFFERENT encoder than the shipped reader) ──
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const pngChunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/** Encode an RGB raster as a standard 8-bit truecolour PNG. */
export function encodePng(raster, width, height) {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (1 + stride));
  for (let y = 0; y < height; y += 1) {
    raw[y * (1 + stride)] = 0; // filter: none
    Buffer.from(raster.buffer, raster.byteOffset + y * stride, stride).copy(raw, y * (1 + stride) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ── the scenes ──────────────────────────────────────────────────────────────
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Draw a scene into a raster and census it — the census IS the gold. */
function drawScene(spec) {
  const { width, height, background, shapes } = spec;
  const raster = new Uint8Array(width * height * 3);
  const put = (x, y, color) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const o = (y * width + x) * 3;
    raster[o] = color[0]; raster[o + 1] = color[1]; raster[o + 2] = color[2];
  };
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) put(x, y, COLORS[background]);
  for (const shape of shapes) {
    const color = COLORS[shape.color];
    if (shape.kind === "rect") {
      for (let y = shape.y; y < shape.y + shape.h; y += 1) for (let x = shape.x; x < shape.x + shape.w; x += 1) put(x, y, color);
    } else {
      const r2 = shape.r * shape.r;
      for (let y = shape.cy - shape.r; y <= shape.cy + shape.r; y += 1) {
        for (let x = shape.cx - shape.r; x <= shape.cx + shape.r; x += 1) {
          const dx = x - shape.cx, dy = y - shape.cy;
          if (dx * dx + dy * dy <= r2) put(x, y, color);
        }
      }
    }
  }
  // the census — computed from the raster, NOT from the system under test
  const counts = new Map();
  for (let i = 0; i < width * height; i += 1) {
    const key = `${raster[i * 3]},${raster[i * 3 + 1]},${raster[i * 3 + 2]}`;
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
  return { raster, named, distinct: counts.size, dominantName, dominantCount, tie };
}

/**
 * The scene set: deterministic, seeded, and free of ties.
 *
 * A scene whose dominant color is tied has NO single correct answer to "what
 * is the most common color", so such a scene is not generated — the question
 * would be ill-posed, and an ill-posed question is not a fair test of
 * anybody.
 */
export function multimodalScenes(n = 12, seed = 0x9a17e5b3) {
  const rnd = mulberry32(seed);
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const scenes = [];
  let guard = 0;
  while (scenes.length < n && guard < n * 50) {
    guard += 1;
    const width = ri(40, 88);
    const height = ri(32, 72);
    const background = pick(["white", "black", "yellow", "cyan"]);
    const shapeColors = COLOR_NAMES.filter((c) => c !== background);
    const shapeCount = ri(1, 2);
    const shapes = [];
    const used = new Set();
    for (let i = 0; i < shapeCount; i += 1) {
      let color = pick(shapeColors);
      let tries = 0;
      while (used.has(color) && tries < 10) { color = pick(shapeColors); tries += 1; }
      if (used.has(color)) continue;
      used.add(color);
      if (rnd() < 0.5) {
        const w = ri(Math.floor(width * 0.15), Math.floor(width * 0.4));
        const h = ri(Math.floor(height * 0.15), Math.floor(height * 0.4));
        shapes.push({ kind: "rect", color, x: ri(0, width - w - 1), y: ri(0, height - h - 1), w, h });
      } else {
        const r = ri(Math.floor(Math.min(width, height) * 0.12), Math.floor(Math.min(width, height) * 0.28));
        shapes.push({ kind: "circle", color, cx: ri(r, width - r - 1), cy: ri(r, height - r - 1), r });
      }
    }
    if (!shapes.length) continue;
    const spec = { width, height, background, shapes };
    const scene = drawScene(spec);
    if (scene.tie || !scene.dominantName) continue; // an ill-posed scene: skipped
    // the scene must actually contain a color OTHER than the background, so
    // "does the image contain any X pixels" has both a yes and a no available
    const present = [...scene.named.entries()].filter(([, n]) => n > 0).map(([name]) => name);
    if (present.length < 3) continue;
    const png = new Uint8Array(encodePng(scene.raster, width, height));
    scenes.push({ id: `scene-${scenes.length + 1}`, spec, png, census: scene, colors: present });
  }
  return scenes;
}

/**
 * The questions for a scene: THREE of them, rotating through the families so
 * that the whole family set is covered across the scene set, and every family
 * is asked of a rival with the same contract RAREXT is scored on.
 *
 * @param {object} scene   from multimodalScenes()
 * @param {number} index   the scene's index, for the rotation
 */
export function sceneQuestions(scene, index) {
  const c = scene.census;
  const present = scene.colors;
  const absent = COLOR_NAMES.find((name) => !present.includes(name));
  const [a, b] = [present[0], present[present.length - 1]];

  // a rotating assignment so every family is exercised across the set
  const rotation = index % 8;
  const picks = [];
  const take = (kind) => {
    const fam = FAMILIES.find((f) => f.kind === kind);
    picks.push(fam);
  };
  take("png-width");
  take("png-height");
  take("png-count-color");
  take("png-dominant");
  take("png-contains");
  take("png-more");
  take("png-distinct");
  take("png-total");
  // three per scene: the first, a middle one, and one more, rotated
  const chosen = [picks[rotation % picks.length], picks[(rotation + 3) % picks.length], picks[(rotation + 5) % picks.length]];

  return chosen.map((fam, i) => {
    let params = {};
    let gold;
    switch (fam.kind) {
      case "png-width": gold = String(scene.spec.width); break;
      case "png-height": gold = String(scene.spec.height); break;
      case "png-total": gold = String(scene.spec.width * scene.spec.height); break;
      case "png-distinct": gold = String(c.distinct); break;
      case "png-count-color": {
        const color = present[(index + i) % present.length];
        params = { color };
        gold = String(c.named.get(color));
        break;
      }
      case "png-dominant": gold = c.dominantName; break;
      case "png-contains": {
        // alternate between a present color (yes) and an absent one (no)
        const color = i % 2 === 0 ? present[(index + i) % present.length] : absent;
        params = { color };
        gold = c.named.get(color) > 0 ? "yes" : "no";
        break;
      }
      case "png-more": {
        const x = present[(index + i) % present.length];
        const y = present[(index + i + 1) % present.length];
        params = { a: x, b: y };
        gold = c.named.get(x) > c.named.get(y) ? "yes" : "no";
        break;
      }
      default: gold = null;
    }
    const question = buildQuestion(fam, params);
    return { id: `${scene.id}/${fam.kind}${params.color ? `-${params.color}` : params.a ? `-${params.a}-${params.b}` : ""}-${i}`, family: fam.kind, contract: fam.contract, params, question, gold };
  });
}

/** The whole task set: scenes with their questions. */
export function multimodalTasks(n = 12, seed = 0x9a17e5b3) {
  const out = [];
  for (const [i, scene] of multimodalScenes(n, seed).entries()) {
    for (const q of sceneQuestions(scene, i)) out.push({ ...q, sceneId: scene.id, png: scene.png });
  }
  return out;
}
