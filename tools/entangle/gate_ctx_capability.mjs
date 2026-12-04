#!/usr/bin/env node
/**
 * gate_ctx_capability.mjs — the two-part ctx-512 acceptance gate.
 *
 * Floors are necessary but not sufficient: the metadata-only artifact (two
 * changed bytes) passes every floor and adds no usable depth. A ctx-512
 * promotion also requires engine-side depth the 192-token window cannot
 * reach. This tool runs both checks on one checkpoint snapshot and refuses
 * unless BOTH pass:
 *
 *   floors  page 14/14, lookup >= 34, cheapest >= 34, priciest >= 32,
 *           diff >= 4, total >= 0, pct >= 3, total >= 107/200
 *   depth   >= 3/12 at 8 rows AND >= 1/12 at 12 rows
 *
 * Controls, measured with the same harness:
 *   shipped ctx 192        8 rows 0/12, 12 rows 0/12
 *   metadata-only ctx 512  8 rows 1/12, 12 rows 0/12
 *
 *   node tools/entangle/gate_ctx_capability.mjs \
 *     --snapshot /tmp/ctx-extend-v5/ctx-v5-snap-1200.pt \
 *     --out /tmp/ctx-extend-v5/capability-1200.json
 *
 * Or pass an already-exported GGUF with --candidate.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve, isAbsolute, dirname } from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const root = resolve(new URL("../..", import.meta.url).pathname);
const PY = process.env.RAREXT_PY ?? "/tmp/rarext-py/bin/python";
const SNAP = arg("snapshot");
const CAND = arg("candidate");
const OUT = resolve(arg("out", "/tmp/ctx-capability.json"));
if (!SNAP && !CAND) {
  console.error("usage: --snapshot <checkpoint.pt> | --candidate <exported.gguf> [--out json]");
  process.exit(2);
}

// Floors come from the PUBLISHED record (110/200 after the 2026-12-04
// promotion), not a constant - a candidate must match what ships, not the
// retired pre-promotion line. Falls back to the constants if absent.
let BASELINE = {
  lookup: [34, 34], cheapest: [34, 34], priciest: [32, 33],
  diff: [4, 33], total: [0, 33], pct: [3, 33],
};
let FLOOR_TOTAL = 107;
try {
  const rec = JSON.parse(readFileSync(join(root, "tools/rank/neural-heldout.json"), "utf8"));
  if (rec?.byFamily && rec?.passed) {
    BASELINE = rec.byFamily;
    FLOOR_TOTAL = rec.passed;
    console.log(`floors from the published record: ${rec.passed}/${rec.n}`);
  }
} catch { /* fall back */ }
const DEPTH8_FLOOR = 3;   // of 12
const DEPTH12_FLOOR = 1;  // of 12
mkdirSync(dirname(OUT), { recursive: true });

let candidate;
if (SNAP) {
  const snap = isAbsolute(SNAP) ? SNAP : join(root, SNAP);
  const exportDir = OUT.replace(/\.json$/, "") + "-export";
  mkdirSync(exportDir, { recursive: true });
  const exp = spawnSync(PY, ["tools/entangle/export_ctx.py", "--ckpt", snap,
    "--chi", "48", "--skip-refine", "--out", exportDir], { cwd: root, encoding: "utf8" });
  if (exp.status !== 0) {
    console.error(`export failed: ${(exp.stderr || exp.stdout).trim().split("\n").slice(-2).join(" ")}`);
    process.exit(2);
  }
  candidate = join(exportDir, "entangled-factored-ctx.gguf");
} else {
  candidate = isAbsolute(CAND) ? CAND : join(root, CAND);
}
if (!existsSync(candidate)) {
  console.error(`candidate missing: ${candidate}`);
  process.exit(2);
}

// Floors.
const neuralPath = OUT.replace(/\.json$/, "") + "-neural.json";
const gate = spawnSync("node", ["tools/entangle/measure_candidate.mjs",
  "--candidate", candidate, "--out", neuralPath], { cwd: root, encoding: "utf8" });
const text = `${gate.stdout ?? ""}\n${gate.stderr ?? ""}`;
const self = text.match(/skill self-test: (\d+)\/(\d+)/);
const load = text.match(/loads: (\d+) MPO factor pairs · context (\d+)/);
const neural = existsSync(neuralPath) ? JSON.parse(readFileSync(neuralPath, "utf8")) : null;
const pageOk = self ? self[1] === self[2] : false;
const by = neural?.byFamily ?? {};
const familyOk = Object.fromEntries(Object.entries(BASELINE).map(([f, [b]]) =>
  [f, (by[f]?.[0] ?? 0) >= b]));
const floorsPass = Boolean(neural) && pageOk && neural.passed >= FLOOR_TOTAL
  && Object.values(familyOk).every(Boolean);

// Depth (identical seeded ledgers for every candidate).
const depthPath = OUT.replace(/\.json$/, "") + "-depth.json";
const depthRun = spawnSync("node", ["tools/entangle/measure_depth.mjs",
  "--candidate", candidate, "--out", depthPath], { cwd: root, encoding: "utf8" });
const depth = existsSync(depthPath) ? JSON.parse(readFileSync(depthPath, "utf8")) : null;
const at = (rows) => {
  const r = depth?.results?.find((x) => x.depth === rows);
  return r ? [r.exact, r.n] : [0, 0];
};
const d8 = at(8), d12 = at(12);
const depthPass = d8[0] >= DEPTH8_FLOOR && d12[0] >= DEPTH12_FLOOR;

const pass = floorsPass && depthPass;
const result = {
  kind: "rarext.ctx-capability.v1",
  candidate,
  snapshot: SNAP ?? null,
  context: load ? Number(load[2]) : null,
  factors: load ? Number(load[1]) : null,
  floors: {
    pageSelfTest: self ? `${self[1]}/${self[2]}` : "missing",
    passed: neural?.passed ?? null, n: neural?.n ?? null,
    byFamily: by, familyOk, pass: floorsPass,
  },
  depth: {
    gates: { "8": DEPTH8_FLOOR, "12": DEPTH12_FLOOR },
    measured: { "8": d8, "12": d12 },
    all: depth?.results?.map((r) => ({ rows: r.depth, exact: r.exact, n: r.n })) ?? [],
    pass: depthPass,
    controls: { shippedCtx192: { "8": [0, 12], "12": [0, 12] },
                metadataCtx512: { "8": [1, 12], "12": [0, 12] } },
  },
  pass,
};
writeFileSync(OUT, JSON.stringify(result, null, 1) + "\n");

console.log(`candidate ${candidate}`);
console.log(`  ctx ${result.context} · ${result.factors} pairs · page ${result.floors.pageSelfTest}`);
console.log(`  floors ${result.floors.passed}/${result.floors.n} · `
  + Object.entries(by).map(([f, v]) => `${f} ${v[0]}/${v[1]}`).join(" · "));
console.log(`  depth 8 rows ${d8[0]}/${d8[1]} · 12 rows ${d12[0]}/${d12[1]}`);
console.log(`  verdict: ${pass ? "PASS (floors + depth)" : "REFUSED"}`
  + (floorsPass ? "" : " — floors") + (depthPass ? "" : " — depth"));
console.log(`wrote ${OUT}`);
process.exitCode = pass ? 0 : 1;
