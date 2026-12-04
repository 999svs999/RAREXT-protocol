#!/usr/bin/env node
/**
 * intake_gpu_zip.mjs — score a GPU campaign's returned checkpoints locally.
 *
 * The user runs colab-gpu-ctx512.ipynb on a Colab/Kaggle T4 and downloads
 * rarext-ctx512-gpu.zip (the best + last checkpoint and the training record).
 * This script is the whole local intake: it unpacks the zip, runs every
 * checkpoint through the ctx floors gate, then runs the two-part capability
 * gate on the best floors-passing candidate. Both gates read the published
 * record (110/200) themselves. It makes no shipped-artifact claim; a passing
 * candidate still promotes through scripts/promote-entangled.mjs.
 *
 *   node tools/entangle/intake_gpu_zip.mjs <returned.zip> [--out dir]
 */
import { spawnSync } from "node:child_process";
import {
  readFileSync, existsSync, mkdirSync, readdirSync, statSync,
} from "node:fs";
import { isAbsolute, join, resolve, dirname } from "node:path";

const args = process.argv.slice(2);
const arg = (n, fb) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : fb;
};
const zipArg = args.find((a) => !a.startsWith("--")) ?? arg("zip");
const OUT = resolve(arg("out", "/tmp/gpu-ctx512-intake"));
const root = resolve(new URL("../..", import.meta.url).pathname);
if (!zipArg || !existsSync(zipArg)) {
  console.error("usage: node tools/entangle/intake_gpu_zip.mjs <returned.zip> [--out dir]");
  process.exit(2);
}
const zip = isAbsolute(zipArg) ? zipArg : join(process.cwd(), zipArg);
const stage = join(OUT, "ctx512-gpu");
console.log(`unzipping ${zip} -> ${OUT}`);
mkdirSync(OUT, { recursive: true });
spawnSync("unzip", ["-o", zip, "-d", OUT], { stdio: "inherit" });

// run the floors gate over the checkpoint dir
const snapOut = join(OUT, "gate.json");
// The gate exits non-zero when no candidate passes; that is a valid result,
// not a failure. Only a missing JSON means the zip held no .pt.
spawnSync("node", ["tools/entangle/gate_ctx_snapshots.mjs",
  "--dir", stage, "--out", snapOut], { cwd: root, stdio: "inherit" });
if (!existsSync(snapOut)) {
  console.error("floors gate produced no result (no .pt found in the zip?)");
  process.exit(2);
}
const gate = JSON.parse(readFileSync(snapOut, "utf8"));
const passing = gate.results.filter((r) => r.pass);
console.log(`\nfloors: ${passing.length}/${gate.results.length} candidates pass`);
for (const r of passing) {
  console.log(`  PASS ${r.snapshot} ${r.passed}/${r.n}`);
}

if (!passing.length) {
  console.log("\nno candidate clears the floors; nothing to capability-gate.");
  process.exit(0);
}

// capability-gate the best floors-passing candidate (highest score first).
// The floors gate writes each export next to its .pt (in the checkpoint dir):
// <stage>/export-<step>/entangled-factored-ctx.gguf
const best = passing.sort((a, b) => b.passed - a.passed)[0];
const exportDir = join(stage, `export-${best.step ?? snapshotNum(best.snapshot)}`);
const candidate = join(exportDir, "entangled-factored-ctx.gguf");
if (!existsSync(candidate)) {
  console.error(`floors passed but its export dir was not found: ${candidate}`);
  process.exit(2);
}
const capOut = join(OUT, "capability.json");
console.log(`\nrunning the two-part capability gate on ${best.snapshot}`);
const c = spawnSync("node", ["tools/entangle/gate_ctx_capability.mjs",
  "--candidate", candidate, "--out", capOut], { cwd: root, stdio: "inherit" });
const verdict = c.status === 0 ? "PASS (floors + depth)" : "REFUSED (depth or floors)";
console.log(`\nverdict: ${verdict}`);
console.log("next, only if PASS: node scripts/promote-entangled.mjs --candidate " +
  "tools/entangle/entangled-ctx512.gguf  (after staging the winning checkpoint)");

function snapshotNum(name) {
  const m = String(name).match(/(\d+)\.pt$/);
  return m ? m[1] : "0";
}
