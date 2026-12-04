#!/usr/bin/env node
/**
 * gate_ctx_snapshots.mjs — export and score every checkpoint snapshot in a
 * directory against the promotion floors, without promoting anything.
 *
 * For each `*.pt`: export through tools/entangle/export_ctx.py (the repo's
 * build/export_factored path), then run tools/entangle/measure_candidate.mjs
 * (page loader + skill self-test + published 200-item suite, restoring every
 * touched file). A candidate passes only when the page self-test is 14/14 and
 * every published family is at or above its baseline:
 *
 *   lookup >= 34, cheapest >= 34, priciest >= 32, diff >= 4,
 *   total >= 0, pct >= 3, passed >= 107/200.
 *
 *   node tools/entangle/gate_ctx_snapshots.mjs --dir /tmp/ctx-repair-v2
 */
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const root = resolve(new URL("../..", import.meta.url).pathname);
const DIR = resolve(arg("dir", "/tmp/ctx-repair-v2"));
const PY = process.env.RAREXT_PY ?? "/tmp/rarext-py/bin/python";
const OUT = arg("out", join(DIR, "gate.json"));

// The floors are the PUBLISHED record, not a constant: after the 2026-12-04
// promotion the published suite is 110/200 (diff 5, total 2), so a candidate
// must match that, not the retired 107/107/32/4/0/3 line. Falls back to the
// pre-promotion floors only if the record file is missing.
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
    console.log(`floors from the published record: ${rec.passed}/${rec.n} · ` +
      Object.entries(rec.byFamily).map(([f, [a]]) => `${f}>=${a}`).join(" "));
  }
} catch { /* fall back to the constants above */ }

const stepOf = (f) => Number((f.match(/(\d+)\.pt$/) ?? [])[1] ?? 0);
const snapshots = existsSync(DIR)
  ? readdirSync(DIR).filter((f) => f.endsWith(".pt")).sort((a, b) => stepOf(a) - stepOf(b))
  : [];
if (!snapshots.length) {
  console.error(`no .pt snapshots in ${DIR}`);
  process.exit(2);
}

const results = [];
for (const snap of snapshots) {
  const step = stepOf(snap);
  const exportDir = join(DIR, `export-${step}`);
  mkdirSync(exportDir, { recursive: true });
  const snapPath = join(DIR, snap);
  console.log(`\n=== ${snap} ===`);

  const exp = spawnSync(PY, ["tools/entangle/export_ctx.py", "--ckpt", snapPath,
    "--chi", "48", "--skip-refine", "--out", exportDir],
    { cwd: root, encoding: "utf8" });
  if (exp.status !== 0) {
    console.log(`export failed: ${(exp.stderr || exp.stdout).trim().split("\n").slice(-2).join(" ")}`);
    results.push({ snapshot: snap, step, error: "export failed" });
    continue;
  }
  const ckptLine = (exp.stdout.match(/cfg (\{.*\})/) ?? [])[1] ?? "";

  const candidate = join(exportDir, "entangled-factored-ctx.gguf");
  const neural = join(exportDir, "neural.json");
  const gate = spawnSync("node", ["tools/entangle/measure_candidate.mjs",
    "--candidate", candidate, "--out", neural], { cwd: root, encoding: "utf8" });
  const text = `${gate.stdout ?? ""}\n${gate.stderr ?? ""}`;
  const self = text.match(/skill self-test: (\d+)\/(\d+)/);
  const load = text.match(/loads: (\d+) MPO factor pairs · context (\d+)/);
  if (!existsSync(neural)) {
    console.log(`gate failed: ${text.trim().split("\n").slice(-2).join(" ")}`);
    results.push({ snapshot: snap, step, error: "measure failed" });
    continue;
  }
  const data = JSON.parse(readFileSync(neural, "utf8"));
  const by = data.byFamily ?? {};
  const familyOk = Object.fromEntries(Object.entries(BASELINE).map(([fam, [b]]) =>
    [fam, (by[fam]?.[0] ?? 0) >= b]));
  const pageOk = self ? self[1] === self[2] : false;
  const pass = pageOk && data.passed >= FLOOR_TOTAL && Object.values(familyOk).every(Boolean);
  const row = {
    snapshot: snap, step,
    config: ckptLine,
    factors: load ? Number(load[1]) : null,
    context: load ? Number(load[2]) : null,
    pageSelfTest: self ? `${self[1]}/${self[2]}` : "missing",
    passed: data.passed, n: data.n,
    byFamily: by, familyOk, pass,
  };
  results.push(row);
  console.log(`  page ${row.pageSelfTest} · ctx ${row.context} · ${data.passed}/${data.n} · `
    + Object.entries(by).map(([f, v]) => `${f} ${v[0]}/${v[1]}`).join(" · "));
  console.log(`  floors: ${Object.entries(familyOk).map(([f, ok]) => `${f} ${ok ? "ok" : "LOW"}`).join(" ")} → ${pass ? "PASS" : "refused"}`);
}

const passing = results.filter((r) => r.pass);
writeFileSync(OUT, JSON.stringify({ dir: DIR, baseline: BASELINE, results }, null, 1) + "\n");
console.log(`\n${passing.length} passing candidate(s) of ${results.length}; wrote ${OUT}`);
if (passing.length) {
  const best = passing.sort((a, b) => b.passed - a.passed)[0];
  console.log(`best: ${best.snapshot} (${best.passed}/${best.n}) → ${join(DIR, `export-${best.step}`, "entangled-factored-ctx.gguf")}`);
}
process.exitCode = passing.length ? 0 : 1;
