#!/usr/bin/env node
/**
 * eval-context-extension.mjs — measure what a longer DECLARED context does to
 * the SAME weights, on CPU, against the frozen suites.
 *
 * The question is not "can the container declare 4096" (it can) but "does the
 * model, running the shipped engine, still answer the frozen 200-task suite and
 * the loss probe when the window is longer". A derived container is only
 * interesting if the measurements say so; this file is the measurement.
 *
 * It compares the shipped artifact with one or more derived containers on:
 *
 *   1. the frozen 200-task held-out suite (exact match, per family),
 *   2. the 14 in-page skill prompts (the page's own self-test),
 *   3. the context loss probe (400 rows; the frontier comparison's own prompt),
 *   4. the 10,000-row probe (the scorecard's own long prompt),
 *   5. prefill latency and resident memory for the long probe.
 *
 * It never writes to the shipped bytes and never promotes anything. It prints a
 * table and writes a JSON receipt.
 *
 *   node tools/rank/eval-context-extension.mjs
 *   node tools/rank/eval-context-extension.mjs --artifacts shipped,tools/entangle/derived/ctx4096.gguf
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const abs = (p) => (isAbsolute(p) ? p : resolve(root, p));

const SHIPPED = "apps/web/public/rarext-entangled-chi48.gguf";
const ARTIFACTS = arg("artifacts", `${SHIPPED},tools/entangle/derived/ctx4096.gguf`)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const OUT = abs(arg("out", "tools/rank/context-extension.json"));
const N = Number(arg("n", 200));
const SEED = Number(arg("seed", 20261123));
const PROBE_ROWS = Number(arg("probe-rows", 400));
const LONG_ROWS = Number(arg("long-rows", 10000));

const engineSource = readFileSync(join(root, "apps/web/public/entangled-engine.js"), "utf8");
new Function(engineSource)();
const engine = globalThis.RAREXT_GGUF;
if (!engine || typeof engine.run !== "function") throw new Error("the engine did not register itself");

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

/** The same call the page makes: temperature 0, caller's step budget. */
function answer(model, prompt, steps = 32) {
  const t0 = performance.now();
  const run = engine.run(model, { prompt, steps, temperature: 0 });
  return { text: run.text, ms: performance.now() - t0, run };
}

// ── the frozen suite (the same generator and seed eval-neural uses) ─────────
execFileSync("node", ["tools/rank/gen-tasks.mjs", "--n", String(N), "--seed", String(SEED), "--json"], { cwd: root });
const suite = JSON.parse(readFileSync(join(root, "tools/rank/tasks.json"), "utf8"));

// ── the page's own 14 skill prompts, read from the page's source ────────────
const entangledSource = readFileSync(join(root, "apps/web/public/entangled.js"), "utf8");
const skills = [];
{
  const re = /\{ skill: "([^"]+)", prompt: "((?:[^"\\]|\\.)*)", want: "((?:[^"\\]|\\.)*)" \}/g;
  let m;
  while ((m = re.exec(entangledSource)) !== null) {
    const unescape = (s) => s.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    skills.push({ skill: m[1], prompt: unescape(m[2]), want: unescape(m[3]) });
  }
}
if (skills.length !== 14) throw new Error(`expected 14 skill prompts, found ${skills.length}`);

// ── the probes ──────────────────────────────────────────────────────────────
const probeRows = Array.from({ length: PROBE_ROWS }, (_, i) => `-item ${i} label|$${10 + ((i * 977) % 9000)}`);
const probePrompt = `rows: ${probeRows.join("\n")}\nq: which is cheapest?\na: `;
const longRows = Array.from({ length: LONG_ROWS }, (_, i) => `-item ${i} label|$${10 + ((i * 977) % 9000)}`);
const longPrompt = `rows: ${longRows.join("\n")}\nq: which is cheapest?\na: `;
const probeGold = "The price is $10 delivered.";
const semantic = (text) => /The price is \$10 delivered\./.test(String(text ?? ""));

const results = [];
for (const rel of ARTIFACTS) {
  const path = abs(rel);
  if (!existsSync(path)) throw new Error(`no artifact at ${rel}`);
  const weightsBytes = new Uint8Array(readFileSync(path));
  const model = { kind: "gguf", bytes: weightsBytes };
  const parsed = engine.parseGguf(weightsBytes);
  const kv = parsed.kv;
  const arch = kv["general.architecture"];
  const declared = Number(kv[arch + ".context_length"] ?? 0);
  const scaling = Number(kv[arch + ".rope.scaling.factor"] ?? 1);

  const rss0 = process.memoryUsage().rss;

  // 1. the frozen suite
  const byFamily = new Map();
  const rows = [];
  const suiteT0 = Date.now();
  for (const task of suite.tasks) {
    const got = answer(model, task.prompt, 32);
    const ok = got.text === task.gold;
    rows.push({ id: task.id, family: task.family, ok, got: got.text });
    const cur = byFamily.get(task.family) ?? [0, 0];
    byFamily.set(task.family, [cur[0] + (ok ? 1 : 0), cur[1] + 1]);
  }
  const suiteMs = Date.now() - suiteT0;
  const passed = rows.filter((r) => r.ok).length;

  // 2. the page self-test
  const selfTest = skills.map(({ skill, prompt, want }) => {
    const got = answer(model, prompt, 32).text;
    return { skill, ok: got === want, got, want };
  });

  // 3. the frontier probe (400 rows)
  const probe = answer(model, probePrompt, 8);
  // 4. the scorecard probe (10,000 rows)
  const long = answer(model, longPrompt, 8);
  const rss1 = process.memoryUsage().rss;

  const record = {
    artifact: rel,
    sha256: sha256(weightsBytes),
    bytes: weightsBytes.length,
    declaredContext: declared,
    ropeScalingFactor: scaling,
    effectiveWindow: declared,
    suite: {
      passed,
      n: rows.length,
      accuracy: passed / rows.length,
      ms: suiteMs,
      byFamily: Object.fromEntries(byFamily),
    },
    selfTest: {
      passed: selfTest.filter((s) => s.ok).length,
      n: selfTest.length,
      failures: selfTest.filter((s) => !s.ok).map((s) => ({ skill: s.skill, got: s.got, want: s.want })),
    },
    probe400: {
      promptTokens: probe.run.promptTokens,
      contextLength: probe.run.contextLength,
      truncated: probe.run.promptTruncated,
      text: probe.text,
      correct: semantic(probe.text),
      ms: Math.round(probe.ms),
    },
    probe10000: {
      promptTokens: long.run.promptTokens,
      contextLength: long.run.contextLength,
      truncated: long.run.promptTruncated,
      text: long.text,
      correct: semantic(long.text),
      ms: Math.round(long.ms),
    },
    rssDeltaMb: Math.round((rss1 - rss0) / (1024 * 1024)),
  };
  results.push(record);

  console.log(`\n${rel}`);
  console.log(`  sha256 ${record.sha256.slice(0, 16)}… · ${record.bytes.toLocaleString()} bytes · declared ctx ${declared} · rope factor ${scaling}`);
  console.log(`  suite      ${passed}/${rows.length} exact (${(record.suite.accuracy * 100).toFixed(1)}%) · ${suiteMs} ms`);
  console.log(`  families   ${Object.entries(record.suite.byFamily).map(([f, [ok, n]]) => `${f} ${ok}/${n}`).join(" · ")}`);
  console.log(`  self-test  ${record.selfTest.passed}/${record.selfTest.n}`);
  console.log(`  probe 400  tokens ${record.probe400.promptTokens}/${record.probe400.contextLength} truncated=${record.probe400.truncated} correct=${record.probe400.correct} · ${record.probe400.ms} ms · ${JSON.stringify(record.probe400.text.slice(0, 60))}`);
  console.log(`  probe 10k  tokens ${record.probe10000.promptTokens}/${record.probe10000.contextLength} truncated=${record.probe10000.truncated} correct=${record.probe10000.correct} · ${record.probe10000.ms} ms`);
  console.log(`  rss delta  ${record.rssDeltaMb} MiB`);
}

const baseline = results[0];
const verdicts = results.map((r) => {
  const suiteDelta = r.suite.passed - baseline.suite.passed;
  return {
    artifact: r.artifact,
    suiteDelta,
    selfTestPassed: r.selfTest.passed,
    probe400Held: !r.probe400.truncated,
    probe400Correct: r.probe400.correct,
    probe10000Held: !r.probe10000.truncated,
    noRegression: suiteDelta >= 0 && r.selfTest.passed === r.selfTest.n,
  };
});

const receipt = {
  kind: "rarext.context-extension.v1",
  generatedAt: new Date().toISOString(),
  command: "node tools/rank/eval-context-extension.mjs",
  baseline: SHIPPED,
  suite: { n: N, seed: SEED },
  results,
  verdicts,
};
writeFileSync(OUT, JSON.stringify(receipt, null, 2) + "\n");

console.log(`\nVERDICT`);
for (const v of verdicts) {
  console.log(`  ${v.artifact.padEnd(44)} suite ${v.suiteDelta >= 0 ? "+" : ""}${v.suiteDelta} · self-test ${v.selfTestPassed}/14 · 400-row held=${v.probe400Held} correct=${v.probe400Correct} · 10k-row held=${v.probe10000Held} · ${v.noRegression ? "NO REGRESSION" : "REGRESSION"}`);
}
console.log(`wrote ${OUT}`);
