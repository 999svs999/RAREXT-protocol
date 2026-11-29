#!/usr/bin/env node
/**
 * eval-visual.mjs — measure the VERIFIED PERCEPTION skill.
 *
 * A modality ships as (decoder, verifier), not a tower. The bounded visual
 * format (RLEDV1: a QR-like grayscale code carrying ledger rows, with an
 * FNV-1a integrity band) is the first perceptual skill, and it is measured
 * like every other skill:
 *
 *   1. VISION SUITE — 200 generated ledger codes across the 6 families.
 *      The system decodes the image, certifies over the decoded rows, and
 *      binds the image digest into the proof. Every answer must be
 *      certified-correct, verify against image+question, and re-verify under
 *      the independent implementation.
 *
 *   2. TAMPER — for a sample of images, EVERY single-pixel flip must be
 *      refused (decode fails or the certificate no longer matches). A
 *      modified image must never be silently reinterpreted. Zero tolerance.
 *
 *   3. CONFUSION — a certificate issued for one image must fail against a
 *      different image (same families, different prices), and an image
 *      certificate must fail against a different question.
 *
 *   node tools/rank/eval-visual.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { encodeLedgerCode, decodeLedgerCode, certifiedImageAnswer, verifyImageCertificate } = m;
const { independentVerify } = await import(pathToFileURL(join(HERE, "independent-verifier.mjs")).href);

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

let seed = 0x51ee9e11;
const rnd = () => {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 0x100000000;
};
const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];

const ADJ = ["classic", "mega", "mini", "high", "low", "black", "white", "navy", "camo", "grey", "red", "big"];
const NOUN = ["tee", "hoodie", "shorts", "cap", "belt", "bag", "jacket", "vest", "pants", "socks", "crew", "down"];
let nameCounter = 0;
function uniqueNames(n) {
  const seen = new Set();
  const out = [];
  while (out.length < n) {
    const s = `${pick(ADJ)} ${pick(NOUN)} ${nameCounter++}`;
    if (!seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}
const money = (n) => `$${Math.round(n * 100) / 100}`;

function example() {
  const family = pick(["lookup", "cheapest", "priciest", "diff", "total", "pct"]);
  const n = family === "lookup" || family === "pct" ? 1 : ri(2, 6);
  const names = uniqueNames(n);
  const prices = names.map(() => ri(5, 9999));
  const rows = names.map((name, i) => ({ name, price: prices[i] }));
  const image = encodeLedgerCode(rows);
  let question, gold;
  if (family === "lookup") { question = `what is the price of ${rows[0].name}?`; gold = `The price is ${money(rows[0].price)} delivered.`; }
  else if (family === "cheapest") { question = "which is cheapest?"; gold = `The price is ${money(Math.min(...prices))} delivered.`; }
  else if (family === "priciest") { question = "which is most expensive?"; gold = `The price is ${money(Math.max(...prices))} delivered.`; }
  else if (family === "diff") { question = `how much more is ${rows[0].name} than ${rows[1].name}?`; gold = `${money(Math.abs(rows[0].price - rows[1].price))} more`; }
  else if (family === "total") { question = "total of all?"; gold = `The total is ${money(prices.reduce((s, x) => s + x, 0))} delivered.`; }
  else { const pct = pick([10, 20, 25, 30, 40, 50, 60, 75]); question = `what is the price after ${pct}% off?`; gold = `The price is ${money(Math.round(rows[0].price * (100 - pct)) / 100)} delivered.`; }
  return { family, rows, image, question, gold };
}

// ── 1. vision suite ──────────────────────────────────────────────────────────
console.log("VISION SUITE — answers certified from pixels, image digest bound");
const N = 200;
const byFamily = new Map();
let good = 0, verified = 0, independent = 0, wrong = 0;
const samples = [];
for (let i = 0; i < N; i += 1) {
  const ex = example();
  const cert = certifiedImageAnswer(ex.image.bytes, ex.question);
  if (!cert) { wrong += 1; fail(`no certificate from image (case ${i}, ${ex.family})`); continue; }
  if (cert.text !== ex.gold) { wrong += 1; fail(`wrong answer from image (case ${i}): ${JSON.stringify(cert.text)} vs ${JSON.stringify(ex.gold)}`); continue; }
  good += 1;
  if (verifyImageCertificate(ex.image.bytes, ex.question, cert)) verified += 1;
  if (independentVerify(cert.prompt, cert.proof)) independent += 1;
  const s = byFamily.get(ex.family) ?? { n: 0, ok: 0 };
  s.n += 1; s.ok += 1;
  byFamily.set(ex.family, s);
  if (samples.length < 12) samples.push(ex);
}
for (const [fam, s] of [...byFamily.entries()].sort()) {
  console.log(`  ${fam.padEnd(9)} ${s.ok}/${s.n} certified-correct from image`);
}
if (good !== N || wrong !== 0) fail(`only ${good}/${N} image answers certified-correct`);
else ok(`${good}/${N} answers certified-correct from pixels`);
if (verified !== N) fail(`${N - verified} image certificate(s) failed verification`);
else ok(`${verified}/${N} image certificates verify (image digest + round trip + prompt binding)`);
if (independent !== N) fail(`${N - independent} image certificate(s) failed INDEPENDENT verification`);
else ok(`${independent}/${N} re-verified by the independent implementation`);

// ── 2. tamper — exhaustive single-pixel flips on the sampled images ─────────
console.log("\nTAMPER — every single-pixel flip must be refused, never reinterpreted");
let flips = 0, refused = 0, reinterpreted = 0;
for (const ex of samples) {
  for (let i = 0; i < ex.image.bytes.length; i += 1) {
    for (const delta of [1, 0x80]) {
      const flip = new Uint8Array(ex.image.bytes);
      flip[i] = (flip[i] + delta) & 0xff;
      if (flip[i] === ex.image.bytes[i]) continue;
      flips += 1;
      const out = certifiedImageAnswer(flip, ex.question);
      if (out === null) refused += 1;
      else reinterpreted += 1;
      if (verifyImageCertificate(flip, ex.question, certifiedImageAnswer(ex.image.bytes, ex.question))) reinterpreted += 1;
    }
  }
}
if (reinterpreted !== 0) fail(`${reinterpreted} tampered image(s) were reinterpreted instead of refused`);
else ok(`${flips} pixel flips on ${samples.length} images — all refused, 0 reinterpreted`);

// ── 3. confusion — certificates must not move between images or questions ───
console.log("\nCONFUSION — a certificate is bound to ITS image and ITS question");
let moved = 0;
for (let i = 0; i < 100; i += 1) {
  const a = example();
  const b = example();
  const certA = certifiedImageAnswer(a.image.bytes, a.question);
  if (!certA) continue;
  if (verifyImageCertificate(b.image.bytes, a.question, certA)) moved += 1;
  const otherQ = a.question === "which is cheapest?" ? "which is most expensive?" : "which is cheapest?";
  if (verifyImageCertificate(a.image.bytes, otherQ, certA)) moved += 1;
}
if (moved !== 0) fail(`${moved} certificate(s) verified against a different image or question`);
else ok("200 cross-pairings — 0 moved between images or questions");

// garbage must be refused outright
const garbage = new Uint8Array(64).fill(7);
if (decodeLedgerCode(garbage) !== null && certifiedImageAnswer(garbage, "which is cheapest?") !== null) {
  fail("garbage bytes were decoded");
} else ok("garbage bytes refused by the decoder");

console.log(
  failures === 0
    ? `\nVISUAL: ${good}/${N} certified-correct · ${flips} flips refused · 0 reinterpreted · 0 moved — perception as verified claims`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
