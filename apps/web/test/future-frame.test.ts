import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { measureFutureFrame } from "../public/future-frame-measure.js";

/**
 * The "from the future" page claims seven checks it can measure in the reader's
 * browser. This file runs the SAME function the page calls — one source, no
 * page-only claims — and asserts every one of them, against the committed
 * weights and the published pin.
 *
 * It also checks the published pieces around it: the receipt (the future frame
 * as data), the page that renders it, and the pins file the second
 * implementation reads. If any of them drifts, this fails.
 */
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const WEB = join(root, "apps", "web", "public");

const read = (p) => readFileSync(p, "utf8");
const readJson = (p) => JSON.parse(read(p));

test("the future frame, measured in this runtime: every browser-measurable axis holds", async () => {
  const pins = readJson(join(root, "tools", "rank", "artifact-pins.json"));
  const measured = await measureFutureFrame({
    engineSource: read(join(WEB, "entangled-engine.js")),
    weightsBytes: new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf"))),
    pinnedWeights: pins.weights,
  });
  for (const row of measured.rows) {
    assert.ok(row.ok, `${row.id} failed: ${row.detail}`);
  }
  assert.equal(measured.rows.length, 7);
  assert.ok(measured.ok, "the measured frame must be green");
  assert.equal(measured.artifact.context, 512);
  assert.equal(measured.artifact.weights, pins.weights);
});

test("the published receipt is the future frame as data — every axis green, today's losses named", () => {
  const receipt = readJson(join(root, "apps", "web", "public", "future-frame.json"));
  assert.equal(receipt.kind, "rarext.future-frame.v1");
  assert.equal(receipt.verdict, "VERIFIED");
  assert.ok(receipt.axes.length >= 20, "the receipt carries the whole frame");
  for (const axis of receipt.axes) assert.equal(axis.ok, true, `axis ${axis.id} is not green`);
  // the TODAY frame travels with it: the losses are named, not hidden
  assert.equal(receipt.todayFrame.wins, 8);
  assert.equal(receipt.todayFrame.ties, 1);
  assert.equal(receipt.todayFrame.losses, 3);
  assert.deepEqual(
    receipt.todayFrame.lossDetail.map((l) => l.id).sort(),
    ["context", "multimodal", "open-ended-reasoning"],
  );
  // and the receipt describes the artifact that is actually shipped
  const pins = readJson(join(root, "tools", "rank", "artifact-pins.json"));
  assert.equal(receipt.artifact.weights, pins.weights);
  assert.equal(receipt.artifact.engine, pins.engine);
  assert.equal(receipt.artifact.context, pins.context);
});

test("the published page renders the receipt and runs the shared measurement", () => {
  const page = read(join(WEB, "future.html"));
  assert.ok(page.includes('fetch("./future-frame.json"'), "the page reads the published receipt");
  assert.ok(page.includes('from "./future-frame-measure.js"'), "the page calls the shared measurement");
  assert.ok(page.includes("Re-measure the future frame here"), "the page offers the live measurement");
  // the honest frame: today's losses are named on the page itself
  assert.ok(page.includes("today-frame record"), "the page prints the today-frame record");
  assert.ok(page.includes("does not claim"), "the page states what the frame does not claim");
  // and the measurement source is published next to it
  assert.ok(existsSync(join(WEB, "future-frame-measure.js")), "the measurement source is published");
});

test("the pins file matches the bytes on disk (the drift that broke the durable axis)", () => {
  const pins = readJson(join(root, "tools", "rank", "artifact-pins.json"));
  assert.equal(pins.kind, "rarext.artifact-pins.v1");
  const hash = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
  assert.equal(hash(join(root, pins.weightsPath)), pins.weights, "weights pin drifted from the shipped bytes");
  assert.equal(hash(join(root, pins.enginePath)), pins.engine, "engine pin drifted from the shipped bytes");
  assert.equal(readFileSync(join(root, pins.weightsPath)).length, pins.weightsBytes);
});
