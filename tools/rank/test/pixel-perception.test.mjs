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
import { deflateSync, inflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");

const entangled = await import(pathToFileURL(join(REPO, "apps/web/public/entangled.js")).href);
const mmTasks = await import(pathToFileURL(join(REPO, "tools/rank/multimodal-tasks.mjs")).href);
const mmIndependent = await import(pathToFileURL(join(REPO, "tools/rank/independent-multimodal-verifier.mjs")).href);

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
function chunk(type, data) {
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
function idatStream(png) {
  const parts = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString("ascii", at + 4, at + 8);
    if (type === "IDAT") parts.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  return Buffer.concat(parts);
}
function replaceIdat(png, stream) {
  const out = [png.subarray(0, 8)];
  let replaced = false;
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString("ascii", at + 4, at + 8);
    const end = at + 12 + length;
    if (type === "IDAT") {
      if (!replaced) out.push(chunk("IDAT", stream));
      replaced = true;
    } else out.push(png.subarray(at, end));
    at = end;
  }
  assert.ok(replaced, "the fixture has an IDAT to replace");
  return Buffer.concat(out);
}
function makePng(width, height, stream) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", stream), chunk("IEND", Buffer.alloc(0)),
  ]);
}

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
  assert.equal(raw.length, height * (width * 3 + 1), "the whole declared raster inflates, no more and no less");

  const raster = entangled.decodePng(scene.png);
  assert.ok(raster, "the shipped decoder read the file");
  assert.equal(raster.width, width);
  assert.equal(raster.height, height);
  const independent = mmIndependent.independentDecodePng(scene.png);
  assert.ok(independent, "node's decoder read the same file");
  assert.deepEqual(raster.pixels, new Uint8Array(independent.pixels),
    "every decoded RGBA byte agrees with the independent implementation");
  for (let i = 0, p = 0; i < width * height; i += 1, p += 4) {
    assert.equal(raster.pixels[p], scene.census.raster[i * 3]);
    assert.equal(raster.pixels[p + 1], scene.census.raster[i * 3 + 1]);
    assert.equal(raster.pixels[p + 2], scene.census.raster[i * 3 + 2]);
    assert.equal(raster.pixels[p + 3], 255);
  }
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
  const crcCorrupt = Buffer.from(bytes); crcCorrupt[crcCorrupt.length - 1] ^= 1;
  const stream = idatStream(bytes);
  const excessRaw = replaceIdat(bytes, deflateSync(Buffer.concat([inflateSync(stream), Buffer.from([0])])));
  const hugeDimensions = makePng(100000, 100000, deflateSync(Buffer.alloc(0)));
  const malformed = [
    ["bytes that are not a PNG", new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])],
    ["an empty buffer", new Uint8Array(0)],
    ["a truncated PNG", scene.png.subarray(0, 30)],
    ["a PNG whose deflate stream is damaged", damaged],
    ["a missing IEND", bytes.subarray(0, bytes.length - 12)],
    ["a corrupt chunk CRC", crcCorrupt],
    ["trailing bytes after IEND", Buffer.concat([bytes, Buffer.from([0, 0, 0, 0])])],
    ["more inflated bytes than IHDR declares", excessRaw],
    ["a decompression bomb bounded by the pixel cap", hugeDimensions],
  ];
  for (const [name, bad] of malformed) {
    assert.equal(entangled.certifiedPixelAnswer(bad, "how many pixels wide is the image?"), null,
      `${name}: answered instead of refusing`);
    assert.equal(mmIndependent.independentDecodePng(Buffer.from(bad)), null,
      `${name}: the independent decoder accepted it`);
  }
});

test("trailing bytes inside the zlib stream are refused", () => {
  const scene = mmTasks.multimodalScenes(1)[0];
  const bytes = Buffer.from(scene.png);
  const stream = idatStream(bytes);
  const polluted = Buffer.concat([
    stream.subarray(0, stream.length - 4), Buffer.from([0xde, 0xad]), stream.subarray(stream.length - 4),
  ]);
  const tampered = replaceIdat(bytes, polluted); // valid chunk length and CRC
  assert.equal(entangled.decodePng(tampered), null);
  assert.equal(entangled.certifiedPixelAnswer(tampered, "how many pixels wide is the image?"), null);
});

test("a flipped pixel changes the answer, and the certificate stops verifying", () => {
  const suite = mmTasks.multimodalTasks(8);
  const task = suite.find((t) => t.family === "png-count-color" && Number(t.gold) > 0);
  assert.ok(task, "the suite has a non-zero colour count to mutate");
  const scene = mmTasks.multimodalScenes(8).find((s) => s.id === task.sceneId);
  const raster = Uint8Array.from(scene.census.raster);
  const from = mmTasks.COLORS[task.params.color];
  const to = mmTasks.COLORS[mmTasks.COLOR_NAMES.find((name) => name !== task.params.color)];
  let changed = false;
  for (let i = 0; i < raster.length; i += 3) {
    if (raster[i] === from[0] && raster[i + 1] === from[1] && raster[i + 2] === from[2]) {
      raster[i] = to[0]; raster[i + 1] = to[1]; raster[i + 2] = to[2];
      changed = true;
      break;
    }
  }
  assert.ok(changed, "one real RGB pixel was changed");
  const tamperedBytes = mmTasks.encodePng(raster, scene.spec.width, scene.spec.height);
  const cert = entangled.certifiedPixelAnswer(task.png, task.question);
  const tampered = entangled.certifiedPixelAnswer(tamperedBytes, task.question);
  assert.ok(tampered, "the re-encoded, CRC-valid image still decodes");
  assert.equal(tampered.text, String(Number(cert.text) - 1), "the answer changed by exactly the flipped pixel");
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
  const missingAnswer = structuredClone(cert);
  delete missingAnswer.proof.answer;
  assert.equal(entangled.verifyPixelCertificate(a.png, a.question, missingAnswer), false);
  assert.notEqual(mmIndependent.independentVerifyPixel(a.png, a.question, missingAnswer), null,
    "the independent verifier must not accept a proof with its answer removed");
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

test("pixel scoring refuses contradictory answers instead of finding the gold anywhere", () => {
  assert.equal(mmTasks.pixelAnswerOk("400 is wrong; the answer is 401", "400", { contract: "number" }), false);
  assert.equal(mmTasks.pixelAnswerOk("not red; the answer is blue", "red", { contract: "color" }), false);
  assert.equal(mmTasks.pixelAnswerOk("red, not blue", "red", { contract: "color" }), true);
  assert.equal(mmTasks.pixelAnswerOk("yes at first, but no", "yes", { contract: "yesno" }), false);
  assert.equal(mmTasks.pixelAnswerOk("No, there is no green pixel", "no", { contract: "yesno" }), true);
});
