#!/usr/bin/env node
/**
 * probes.mjs — the three runtime measurements quoted in
 * docs/IMPROVEMENT-RESEARCH.md that are too expensive (or too stateful) to run
 * inside the default audit.
 *
 *   node tools/ops/probes.mjs startup    # boot the real server, time to listen
 *   node tools/ops/probes.mjs write      # one mutation on a COPY of the state
 *   node tools/ops/probes.mjs entangled  # browser model load + answer timings
 *
 * `startup` and `write` read the real state; `write` mutates only a throwaway
 * copy under the OS temp directory, never `.data/rarext.json`.
 */
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const what = process.argv[2] ?? "startup";

/** Boot the real API and report milliseconds from spawn to the listen line. */
async function startup() {
  const started = performance.now();
  const child = spawn(process.execPath, [join(ROOT, "apps/api/src/server.ts")], {
    cwd: ROOT,
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not listen in 120s")), 120_000);
    child.stdout.on("data", (chunk) => {
      output += String(chunk);
      if (/listening/.test(output)) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited ${code}: ${output.slice(0, 300)}`));
    });
  });
  try {
    await ready;
    const ms = Math.round(performance.now() - started);
    console.log(`startup to listen: ${ms} ms`);
    console.log(`store: ${statSync(join(ROOT, ".data/rarext.json")).size} bytes`);
    const blobDir = join(ROOT, ".data/blobs");
    if (existsSync(blobDir)) {
      const { readdirSync } = await import("node:fs");
      let total = 0;
      let shards = 0;
      for (const entry of readdirSync(blobDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        if (!/^[0-9a-f]{64}$/.test(entry.name)) continue;
        total += statSync(join(blobDir, entry.name)).size;
        shards += 1;
      }
      console.log(`blobs: ${shards} shards, ${(total / 1048576).toFixed(2)} MB`);
    }
  } finally {
    child.kill("SIGTERM");
  }
}

/** One mutation on a copy of the state: the write amplification, measured. */
async function write() {
  const source = join(ROOT, ".data/rarext.json");
  const target = join(tmpdir(), `rarext-probe-${process.pid}.json`);
  copyFileSync(source, target);
  try {
    const { RarextStore } = await import(join(ROOT, "apps/api/src/store.ts"));
    let t = performance.now();
    const store = new RarextStore(target);
    const loadMs = Math.round(performance.now() - t);
    t = performance.now();
    store.addCredit({ id: `research-probe-${Date.now()}` });
    const writeMs = Math.round(performance.now() - t);
    console.log(`load: ${loadMs} ms | one mutation (push + persist): ${writeMs} ms`);
    console.log(`snapshot size: ${statSync(target).size} bytes`);
  } finally {
    try { unlinkSync(target); } catch { /* best effort */ }
  }
}

/** The browser model: load cost and the neural vs. exact answer. */
async function entangled() {
  const web = join(ROOT, "apps/web/public");
  const { loadEntangledModel, answerWith, certifiedAnswer } = await import(join(web, "entangled.js"));
  const engineSource = readFileSync(join(web, "entangled-engine.js"), "utf8");
  const weightsBytes = new Uint8Array(readFileSync(join(web, "rarext-entangled-chi48.gguf")));
  let t = performance.now();
  const loaded = await loadEntangledModel({ engineSource, weightsBytes });
  console.log(`model load: ${(performance.now() - t).toFixed(1)} ms`);
  const ledger = "rows: -shark|$951\n-red shorts college|$692\nq: which is cheapest?\na: ";
  for (let i = 0; i < 3; i += 1) answerWith(loaded.engine, loaded.model, ledger, 16);
  t = performance.now();
  const N = 30;
  for (let i = 0; i < N; i += 1) answerWith(loaded.engine, loaded.model, ledger, 16);
  console.log(`neural answerWith (16 steps): ${((performance.now() - t) / N).toFixed(1)} ms/run`);
  t = performance.now();
  const M = 50;
  for (let i = 0; i < M; i += 1) certifiedAnswer(ledger);
  console.log(`certifiedAnswer (exact): ${((performance.now() - t) / M).toFixed(3)} ms/run`);
}

const commands = { startup, write, entangled };
if (!(what in commands)) {
  console.error(`unknown probe: ${what}. Use one of ${Object.keys(commands).join(", ")}.`);
  process.exit(2);
}
await commands[what]();
