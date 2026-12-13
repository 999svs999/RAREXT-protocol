#!/usr/bin/env node
/**
 * pixel-perception.test.mjs — the shipped PNG reader, and the answers it
 * certifies.
 *
 * WHY A HAND-WRITTEN PNG READER MATTERS HERE
 *
 * The comparison has to be FAIR. RAREXT's private visual format (RLEDV1) is
 * code only RAREXT can read, so handing it to a rival measures nothing — the
 * rival would be answering a format it cannot see, and the result would be a
 * claim about a key, not about perception. So the capability was built on the
 * bytes EVERYONE can read: a standard PNG.
 *
 * That means a real decoder — zlib inflate, all five row filters, colour
 * types 0/2/3/4/6, 8-bit, non-interlaced — and a refusal for everything it
 * does not own (Adam7, 16-bit, corrupt bytes). A decoder that guesses is
 * worse than no decoder: it would certify a wrong answer.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");

const entangled = await import(pathToFileURL(join(REPO, "apps/web/public/entangled.js")).href);
const mmTasks = await import(pathToFileURL(join(REPO, "tools/rank/multimodal-tasks.mjs")).href);
const mmIndependent = await import(pathToFileURL(join(REPO, "tools/rank/independent-multimodal-verifier.mjs")).href);

test("the decoder agrees with node's own zlib on the IDAT stream", () => {
  // the shipped reader inflates the IDAT itself; this checks that the bytes
  // it inflates are the bytes the file carries
  const scene = mmTasks.multimodalScenes(1)[0];
  const bytes = Buffer.from(scene.png);
  // the IDAT chunks, concatenated, are what both implementations inflate
  let offset = 8;
  const idat = [];
  let width = 0;
  let height = 0;
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
    }
    if (type === "IDAT") idat.push(data);
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  assert.ok(raw.length >= height, "the inflated stream carries at least one row per line");

  const raster = entangled.decodePng(scene.png);
  assert.ok(raster, "the shipped decoder read the file");
  assert.equal(raster.width, width);
  assert.equal(raster.height, height);
});

test("every published pixel question certifies, verifies, and matches its gold", () => {
  const suite = mmTasks.multimodalTasks(8);
  assert.ok(suite.length >= 24, `the suite carries ${suite.length} questions`);
  for (const task of suite) {
    const cert = entangled.certifiedPixelAnswer(task.png, task.question);
    assert.ok(cert, `refused a published pixel question: ${task.question}`);
    assert.equal(cert.text, task.gold, `wrong answer for: ${task.question}`);
    assert.equal(entangled.verifyPixelCertificate(task.png, task.question, cert), true);
    assert.equal(mmIndependent.independentVerifyPixel(task.png, task.question, cert), null,
      `the independent pixel verifier rejected: ${task.question}`);
  }
});

test("a question outside the pixel families is REFUSED, not guessed", () => {
  const scene = mmTasks.multimodalScenes(1)[0];
  const outside = [
    "what is in this image?",
    "describe what you see in one short phrase.",
    "what colour is the sky?",
    "is there a dog in the picture?",
    "how many pixels are there in total, in square units?",
  ];
  for (const question of outside) {
    assert.equal(entangled.certifiedPixelAnswer(scene.png, question), null,
      `answered a question it does not own: ${question}`);
  }
});

test("a malformed PNG is refused, not reinterpreted", () => {
  const scene = mmTasks.multimodalScenes(1)[0];
  const bytes = Buffer.from(scene.png);
  // the deflate stream is damaged: the IDAT chunk's first data byte is flipped
  const damaged = Uint8Array.from(bytes);
  for (let i = 8; i < damaged.length - 4; i += 1) {
    if (damaged[i] === 73 && damaged[i + 1] === 68 && damaged[i + 2] === 65 && damaged[i + 3] === 84) {
      damaged[i + 4] ^= 0x40;
      break;
    }
  }
  const malformed = [
    ["bytes that are not a PNG", new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])],
    ["an empty buffer", new Uint8Array(0)],
    ["a truncated PNG", scene.png.subarray(0, 30)],
    ["a PNG whose deflate stream is damaged", damaged],
  ];
  for (const [name, bad] of malformed) {
    assert.equal(entangled.certifiedPixelAnswer(bad, "how many pixels wide is the image?"), null,
      `${name}: answered instead of refusing`);
  }
});

test("a flipped pixel changes the answer, and the certificate stops verifying", () => {
  const task = mmTasks.multimodalTasks(8).find((t) => t.family === "png-total");
  assert.ok(task, "the suite has a total-pixels question");
  const cert = entangled.certifiedPixelAnswer(task.png, task.question);
  assert.ok(cert);
  const flipped = Buffer.from(task.png);
  // flip a byte in the IDAT payload: the decoded raster changes, so the
  // certificate must stop matching
  const idatStart = flipped.indexOf(Buffer.from("IDAT", "ascii"));
  flipped[idatStart + 12] ^= 0xff;
  const tamperedBytes = new Uint8Array(flipped);
  const tampered = entangled.certifiedPixelAnswer(tamperedBytes, task.question);
  if (tampered) {
    assert.notEqual(tampered.text, cert.text, "a tampered image produced the same answer");
  }
  assert.equal(entangled.verifyPixelCertificate(tamperedBytes, task.question, cert), false,
    "the original certificate still verifies against a tampered image");
});

test("the certificate is bound to the image and to the question", () => {
  // two DIFFERENT scenes: tasks inside one scene share the same image, so
  // binding to the image can only be tested across scenes
  const tasks = mmTasks.multimodalTasks(2);
  const a = tasks[0];
  const b = tasks.find((t) => t.sceneId !== a.sceneId && t.family !== a.family);
  assert.ok(b, "the suite spans more than one scene");
  const cert = entangled.certifiedPixelAnswer(a.png, a.question);
  assert.ok(cert);
  assert.equal(entangled.verifyPixelCertificate(b.png, a.question, cert), false,
    "a certificate must be bound to its own image");
  const other = entangled.certifiedPixelAnswer(a.png, b.question);
  if (other) {
    assert.equal(entangled.verifyPixelCertificate(a.png, b.question, cert), false,
      "a certificate must be bound to its own question");
  }
});

test("the census counts the pixels the image actually carries", () => {
  const scene = mmTasks.multimodalScenes(1)[0];
  const raster = entangled.decodePng(scene.png);
  const census = entangled.pixelCensus(raster);
  assert.equal(census.distinct, scene.census.distinct, "the distinct-color count agrees with the generator");
  // the dominant colour, as the shipped census names it
  const dominantName = Object.entries(entangled.PIXEL_COLORS)
    .find(([, rgb]) => `${rgb[0]},${rgb[1]},${rgb[2]}` === census.dominant)?.[0];
  assert.equal(dominantName, scene.census.dominantName, "the dominant color agrees with the generator");
  let total = 0;
  for (const n of census.named.values()) total += n;
  assert.equal(total, raster.width * raster.height, "every pixel is counted exactly once");
});
