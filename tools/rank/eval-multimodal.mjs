#!/usr/bin/env node
/**
 * eval-multimodal.mjs — measure VERIFIED PIXEL PERCEPTION.
 *
 * The bounded visual format (RLEDV1) was RAREXT's own code: only this
 * module could read it. That is fine for a tamper-evident format and fatal
 * for a fair comparison against a rival's vision tower — a rival handed an
 * RLEDV1 code sees nothing, so "RAREXT sees better" would be the harness
 * handing one side a private key.
 *
 * So this suite measures the capability that CAN be compared fairly: reading
 * a STANDARD PNG — the same bytes a browser, a phone or a hosted vision model
 * reads — and answering questions about it whose answers are a function of
 * the pixels.
 *
 *   1. THE SUITE — generated scenes (tools/rank/multimodal-tasks.mjs, the
 *      SAME generator the live rival comparison uses), three questions each,
 *      every family covered. The gold is computed by the generator from the
 *      scene's own raster, before the PNG is encoded.
 *   2. THE PAGE — the shipped module must certify every answer, and the
 *      certificate must verify.
 *   3. THE SECOND IMPLEMENTATION — the certificate must re-verify under a
 *      decoder that shares no code with the page (node's zlib inflate).
 *   4. MUTATIONS — a flipped pixel, a flipped answer, a swapped image, a
 *      swapped question, a tampered parameter: all rejected.
 *   5. REFUSALS — bytes that are not a PNG, a truncated PNG, a PNG this
 *      reader does not cover, a question that is not one of the families.
 *   6. GENERATOR-ALONE CONTROL — the neural model answers the same prompts.
 *
 *   node tools/rank/eval-multimodal.mjs
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { multimodalTasks, FAMILIES, pixelAnswerOk, encodePng } = await import(pathToFileURL(join(HERE, "multimodal-tasks.mjs")).href);
const { independentVerifyPixel, independentPixelAnswer } = await import(pathToFileURL(join(HERE, "independent-multimodal-verifier.mjs")).href);

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

const SCENES = Number(process.env.MM_SCENES ?? 12);
const tasks = multimodalTasks(SCENES);

// ── 1. the suite ────────────────────────────────────────────────────────────
console.log(`\nPIXEL PERCEPTION — ${tasks.length} questions over ${SCENES} standard PNG scenes (${FAMILIES.length} families)`);
const byFamily = new Map();
let certified = 0, pageVerified = 0, independentVerified = 0, goldMatched = 0;
for (const t of tasks) {
  const slot = byFamily.get(t.family) ?? { n: 0, ok: 0 };
  slot.n += 1;
  byFamily.set(t.family, slot);
  const cert = m.certifiedPixelAnswer(t.png, t.question);
  if (!cert) { fail(`${t.id}: refused its own question`); continue; }
  if (cert.text === t.gold) goldMatched += 1;
  else {
    fail(`${t.id}: answered ${JSON.stringify(cert.text)}, gold ${JSON.stringify(t.gold)}`);
    continue; // a wrong answer is never counted as certified-correct
  }
  if (!pixelAnswerOk(cert.text, t.gold, { contract: t.contract })) fail(`${t.id}: its own answer does not pass its own scoring rule`);
  if (!m.verifyPixelCertificate(t.png, t.question, cert)) { fail(`${t.id}: the page refuses its own certificate`); continue; }
  pageVerified += 1;
  certified += 1;
  slot.ok += 1;
  if (independentVerifyPixel(t.png, t.question, cert) === null) independentVerified += 1;
  else fail(`${t.id}: the independent implementation refuses the certificate — ${independentVerifyPixel(t.png, t.question, cert)}`);
}
if (certified === tasks.length) ok(`${certified}/${tasks.length} certified-correct on the shipped page (the generator's third-party gold)`);
if (goldMatched === tasks.length) ok(`${goldMatched}/${tasks.length} answers equal the gold computed from the scene's own raster`);
if (pageVerified === tasks.length) ok(`${pageVerified}/${tasks.length} certificates verify on the page`);
if (independentVerified === tasks.length) ok(`${independentVerified}/${tasks.length} certificates re-verify under the second implementation (node zlib decode)`);
{
  const families = [...byFamily.keys()].sort();
  const missing = FAMILIES.map((f) => f.kind).filter((k) => !byFamily.has(k));
  if (missing.length) fail(`families never exercised: ${missing.join(", ")}`);
  else ok(`every family is exercised: ${families.length}/${FAMILIES.length}`);
  const per = [...byFamily.entries()].map(([k, v]) => `${k} ${v.ok}/${v.n}`).join(" · ");
  ok(`per family — ${per}`);
}

// ── 2. the second implementation derives the same answers ───────────────────
{
  let same = 0;
  for (const t of tasks) {
    const mine = independentPixelAnswer(t.png, t.question);
    if (mine === t.gold) same += 1;
    else fail(`${t.id}: the independent implementation derives ${JSON.stringify(mine)}, gold ${JSON.stringify(t.gold)}`);
  }
  if (same === tasks.length) ok(`the independent implementation derives the same answer on ${same}/${tasks.length} questions`);
}

// ── 3. mutations ────────────────────────────────────────────────────────────
console.log("\nMUTATIONS — every change must be refused");
{
  let rejected = 0, total = 0;
  for (const t of tasks) {
    const cert = m.certifiedPixelAnswer(t.png, t.question);
    if (!cert) continue;

    // (a) the answer changed
    total += 1;
    if (!m.verifyPixelCertificate(t.png, t.question, { ...cert, text: `${cert.text}9` })) rejected += 1;
    else fail(`${t.id}: a changed answer was accepted`);

    // (b) a pixel changed
    total += 1;
    const decoded = m.decodePng(t.png);
    const rgb = new Uint8Array(decoded.width * decoded.height * 3);
    for (let i = 0, p = 0; i < decoded.pixels.length; i += 4, p += 3) {
      rgb[p] = decoded.pixels[i]; rgb[p + 1] = decoded.pixels[i + 1]; rgb[p + 2] = decoded.pixels[i + 2];
    }
    rgb[0] ^= 0xff; // one actual RGB pixel, re-encoded with valid length and CRC
    const flipped = encodePng(rgb, decoded.width, decoded.height);
    if (!m.verifyPixelCertificate(flipped, t.question, cert)) rejected += 1;
    else fail(`${t.id}: a flipped pixel was accepted`);

    // (c) the image swapped for another one
    total += 1;
    const other = tasks.find((x) => x.sceneId !== t.sceneId);
    if (other && !m.verifyPixelCertificate(other.png, t.question, cert)) rejected += 1;
    else if (!other) fail(`${t.id}: no other scene to swap in`);

    // (d) the question swapped for another one
    total += 1;
    const otherQ = tasks.find((x) => x.question !== t.question);
    if (otherQ && !m.verifyPixelCertificate(t.png, otherQ.question, cert)) rejected += 1;
    else if (!otherQ) fail(`${t.id}: no other question to swap in`);

    // (e) a parameter changed in the proof — always to a DIFFERENT value
    total += 1;
    const originalColor = cert.proof.params?.color;
    const otherColor = ["red", "green", "blue", "yellow", "cyan", "magenta", "black", "white"].find((c) => c !== originalColor) ?? "red";
    const tampered = { ...cert, proof: { ...cert.proof, params: { ...cert.proof.params, color: otherColor } } };
    if (!m.verifyPixelCertificate(t.png, t.question, tampered)) rejected += 1;
    else fail(`${t.id}: a tampered parameter was accepted`);

    // (f) the family changed in the proof
    total += 1;
    const otherKind = FAMILIES.find((f) => f.kind !== cert.proof.kind)?.kind ?? "png-total";
    const refamilied = { ...cert, proof: { ...cert.proof, kind: otherKind } };
    if (!m.verifyPixelCertificate(t.png, t.question, refamilied)) rejected += 1;
    else fail(`${t.id}: a tampered family was accepted`);

    // (g) the image digest changed in the proof
    total += 1;
    const redigested = { ...cert, proof: { ...cert.proof, image: "0".repeat(64) } };
    if (!m.verifyPixelCertificate(t.png, t.question, redigested)) rejected += 1;
    else fail(`${t.id}: a tampered image digest was accepted`);
  }
  if (rejected === total) ok(`${rejected}/${total} mutations rejected — 0 false accepts`);
}

// ── 4. refusals ─────────────────────────────────────────────────────────────
console.log("\nREFUSALS — what this layer does NOT own");
{
  const t = tasks[0];
  const cases = [
    ["bytes that are not a PNG", new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])],
    ["an empty buffer", new Uint8Array(0)],
    ["a truncated PNG", t.png.subarray(0, 30)],
    ["a missing IEND", t.png.subarray(0, t.png.length - 12)],
    ["a corrupt IEND CRC", (() => { const c = Uint8Array.from(t.png); c[c.length - 1] ^= 1; return c; })()],
    ["trailing bytes after IEND", (() => { const c = new Uint8Array(t.png.length + 1); c.set(t.png); return c; })()],
    ["a PNG whose deflate stream is damaged", (() => {
      const c = Uint8Array.from(t.png);
      for (let i = 8; i < c.length - 4; i += 1) {
        if (c[i] === 73 && c[i + 1] === 68 && c[i + 2] === 65 && c[i + 3] === 84) { c[i + 4] ^= 0x40; break; }
      }
      return c;
    })()],
  ];
  let refused = 0;
  for (const [name, bytes] of cases) {
    if (m.certifiedPixelAnswer(bytes, t.question) === null) refused += 1;
    else fail(`${name}: answered instead of refusing`);
  }
  if (refused === cases.length) ok(`${refused}/${cases.length} malformed images refused`);

  // questions outside the families — including ones the layer used to answer
  // by keyword, and ones a CAPTION request falls into
  const questions = [
    "what is in this image?",
    "describe the image in one short phrase",
    "how many pixels wide is the image and what color is the sky?",
    "how many red pixels are in the image? answer with only the number, and explain",
    "count the red pixels",
    "what color is the biggest shape?",
    "is there a dog in this image?",
  ];
  let qRefused = 0;
  for (const q of questions) {
    if (m.certifiedPixelAnswer(t.png, q) === null) qRefused += 1;
    else fail(`question ${JSON.stringify(q)} was answered instead of refused`);
  }
  if (qRefused === questions.length) ok(`${qRefused}/${questions.length} out-of-family questions refused — the layer does not caption and does not name objects`);
}

// ── 5. the neural model alone ───────────────────────────────────────────────
console.log("\nGENERATOR-ALONE CONTROL — the neural model, free decoding, the same prompts");
{
  const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
  const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
  const loaded = await m.loadEntangledModel({ engineSource, weightsBytes });
  let exact = 0;
  const samples = [];
  for (const t of tasks.slice(0, 8)) {
    const out = loaded.engine.run(loaded.model, { prompt: t.question, steps: 24, temperature: 0 }).text;
    if (String(out).trim() === t.gold) exact += 1;
    else if (samples.length < 3) samples.push(String(out).replace(/\s+/g, " ").slice(0, 60));
  }
  if (exact === 0) ok(`neural alone: 0/${Math.min(8, tasks.length)} exact — the certified path is doing the work`);
  else fail(`neural alone scored ${exact}/${Math.min(8, tasks.length)} — the control is not a control`);
  for (const s of samples) console.log(`    e.g. ${JSON.stringify(s)}`);
}

console.log(`\nPIXEL PERCEPTION: ${certified}/${tasks.length} certified-correct · ${pageVerified}/${tasks.length} verified on the page · ${independentVerified}/${tasks.length} independently re-verified · ${failures === 0 ? "0 false accepts" : `${failures} FAILURES`}`);
process.exit(failures === 0 ? 0 : 1);
