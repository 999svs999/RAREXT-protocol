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

const read = (p: string) => readFileSync(p, "utf8");
const readJson = (p: string) => JSON.parse(read(p));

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
  const rank = readJson(join(root, "apps", "web", "public", "rank.json"));
  assert.equal(receipt.kind, "rarext.future-frame.v1");
  assert.equal(receipt.verdict, "VERIFIED");
  assert.ok(receipt.axes.length >= 20, "the receipt carries the whole frame");
  for (const axis of receipt.axes) assert.equal(axis.ok, true, `axis ${axis.id} is not green`);
  // the TODAY frame travels with it: the losses are named, not hidden. The
  // receipt must restate the published scorecard (never a hand-typed count),
  // and the free-form context loss must still be named as a loss.
  const lossIds = (rank.axes as Array<{ id: string; verdict: string }>)
    .filter((a) => a.verdict === "loss").map((a) => a.id).sort();
  assert.equal(receipt.todayFrame.wins,
    (rank.axes as Array<{ verdict: string }>).filter((a) => a.verdict === "win").length);
  assert.equal(receipt.todayFrame.ties,
    (rank.axes as Array<{ verdict: string }>).filter((a) => a.verdict === "tie").length);
  assert.equal(receipt.todayFrame.losses, lossIds.length);
  assert.ok(lossIds.includes("context"), `the context loss disappeared from the scorecard: ${lossIds.join(", ")}`);
  assert.deepEqual(
    receipt.todayFrame.lossDetail.map((l: { id: string }) => l.id).sort(),
    lossIds,
    "the receipt's named losses must be exactly the scorecard's losses",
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

/**
 * The page's OWN script, run.
 *
 * The checks above cover the shared measurement function. This one runs the
 * published page's inline module — the exact bytes a reader downloads — with
 * a minimal DOM and a fetch that serves the repo's files, and then presses the
 * button. So the page cannot claim seven checks it does not make, and cannot
 * render a receipt it does not have.
 */
test("the published page's own script runs: it renders the receipt and re-measures", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { pathToFileURL } = await import("node:url");

  const page = read(join(WEB, "future.html"));
  const script = /<script type="module">([\s\S]*?)<\/script>/.exec(page)?.[1];
  assert.ok(script, "the page has an inline module script");

  // resolve the page's own import to the real file, then run it from a temp dir
  const measureUrl = pathToFileURL(join(WEB, "future-frame-measure.js")).href;
  const modulePath = join(mkdtempSync(join(tmpdir(), "rarext-page-")), "page.mjs");
  writeFileSync(modulePath, script.replace('"./future-frame-measure.js"', JSON.stringify(measureUrl)));

  // minimal DOM
  const elements = new Map<string, { textContent: string; innerHTML: string; className: string; handler?: () => Promise<void> }>();
  const el = (id: string) => {
    if (!elements.has(id)) {
      elements.set(id, {
        textContent: "",
        innerHTML: "",
        className: "",
        handler: undefined,
      });
    }
    return elements.get(id)!;
  };
  (globalThis as any).document = {
    getElementById: (id: string) => {
      const node = el(id);
      if (!node.handler) {
        node.handler = async () => {};
        (node as any).addEventListener = (_event: string, fn: () => Promise<void>) => { node.handler = fn; };
      }
      return node;
    },
  };

  // fetch serves the repo's own files, exactly as the mirror does
  const realFetch = globalThis.fetch;
  (globalThis as any).fetch = async (url: string) => {
    const name = String(url).replace(/^\.\//, "");
    const file = join(WEB, name);
    if (!existsSync(file)) throw new Error(`no such file: ${name}`);
    const bytes = readFileSync(file);
    return {
      ok: true,
      status: 200,
      text: async () => bytes.toString("utf8"),
      json: async () => JSON.parse(bytes.toString("utf8")),
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    } as unknown as Response;
  };

  try {
    await import(pathToFileURL(modulePath).href);
    // the receipt rendered
    assert.match(el("future-count").textContent, /^\d+\/\d+ axes$/);
    assert.ok(el("receipt").innerHTML.includes("proof-carrying"), "the receipt table lists the axes");
    // today's losses are named on the page — rendered from the published scorecard
    const rank = readJson(join(WEB, "rank.json"));
    const t = rank.totals;
    assert.equal(el("today-count").textContent, `${t.wins} won · ${t.ties} tied · ${t.losses} lost`);
    assert.ok((rank.axes as Array<{ id: string; verdict: string }>)
      .some((a) => a.verdict === "loss" && a.id === "context"), "the scorecard no longer names the context loss");
    assert.ok(el("today-note").innerHTML.includes("context"), "the today frame names the context loss");

    // and the button runs the measurement
    await el("remeasure").handler!();
    const live = el("live");
    assert.match(live.textContent, /MEASURED HERE, NOW/, `the page's own measurement failed: ${live.textContent}`);
    assert.match(live.textContent, /✓ digest pin/);
    assert.match(live.textContent, /✓ tamper-evident/);
    assert.equal(live.className, "status ok");
  } finally {
    (globalThis as any).fetch = realFetch;
    delete (globalThis as any).document;
  }
});
