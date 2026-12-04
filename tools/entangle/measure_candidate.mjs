#!/usr/bin/env node
/**
 * measure_candidate.mjs — score a candidate GGUF through the page loader and the
 * published held-out suite, then restore every touched file byte-for-byte.
 *
 * This is the measurement half of promote-entangled.mjs: it installs the
 * candidate where the page loads it, repins the digests, runs the page's own
 * loader + skill self-test, scores tools/rank/eval-neural.mjs, and always
 * restores — so a training campaign can gate many snapshots without promoting
 * anything or leaving the tree dirty.
 *
 *   node tools/entangle/measure_candidate.mjs \
 *     --candidate /tmp/ctx-repair/ctx-suite-snap-800.gguf \
 *     --out /tmp/ctx-repair/snap-800-neural.json
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const root = new URL("../..", import.meta.url).pathname;
const CANDIDATE = arg("candidate");
const OUT = arg("out", "/tmp/candidate-neural.json");
const candidatePath = CANDIDATE && (isAbsolute(CANDIDATE) ? CANDIDATE : join(root, CANDIDATE));
if (!candidatePath || !existsSync(candidatePath)) {
  console.error("usage: --candidate <path or absolute path> [--out <path>]");
  process.exit(2);
}

const SHIPPED = "apps/web/public/rarext-entangled-chi48.gguf";
const TARGETS = [SHIPPED, "site/registry/mirror/rarext-entangled-chi48.gguf",
  "tools/entangle/entangled-factored.gguf"];
const PINNED = ["apps/web/public/entangled.js", "site/registry/mirror/entangled.js",
  "bench/ai-capability.json", "docs/AI-BRAND-PARITY.md",
  "docs/quantum-entanglement-rebuild.md", ".ai-proof/web4-model/receipt.json"];

const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const read = (p) => readFileSync(join(root, p));
const write = (p, b) => writeFileSync(join(root, p), b);

const newBytes = readFileSync(candidatePath);
const oldDigest = sha256(read(SHIPPED));
const newDigest = sha256(newBytes);

const snapshot = new Map();
for (const p of [...TARGETS, ...PINNED]) if (existsSync(join(root, p))) snapshot.set(p, read(p));
const restore = () => {
  for (const [p, bytes] of snapshot) write(p, bytes);
};
process.on("uncaughtException", (e) => { restore(); console.error(e); process.exit(1); });
process.on("unhandledRejection", (e) => { restore(); console.error(e); process.exit(1); });

try {
  for (const target of TARGETS) write(target, newBytes);
  for (const file of PINNED) {
    if (!existsSync(join(root, file))) continue;
    const before = read(file).toString("utf8");
    if (!before.includes(oldDigest)) continue;
    write(file, before.split(oldDigest).join(newDigest));
  }

  const fresh = await import(pathToFileURL(join(root, "apps/web/public/entangled.js")).href + `?v=${Date.now()}`);
  const loaded = await fresh.loadEntangledModel({
    engineSource: read("apps/web/public/entangled-engine.js").toString("utf8"),
    weightsBytes: new Uint8Array(newBytes),
  });
  const factors = loaded.factors;
  const ctx = Number(loaded.parsed.kv["qwen2.context_length"] ?? 0);
  const results = fresh.skillSelfTest(loaded.engine, loaded.model);
  const failed = results.filter((r) => !r.ok);
  console.log(`candidate sha256:${newDigest}`);
  console.log(`loads: ${factors} MPO factor pairs · context ${ctx} · ${loaded.parsed.kv["general.name"]}`);
  console.log(`skill self-test: ${results.length - failed.length}/${results.length}`);
  for (const f of failed) console.log(`  FAIL ${f.skill}: want ${JSON.stringify(f.want)} got ${JSON.stringify(f.got)}`);

  execFileSync("node", ["tools/rank/eval-neural.mjs", "--n", "200", "--seed", "20261123",
    "--weights", SHIPPED, "--out", OUT], { cwd: root, stdio: "inherit" });

  const outPath = isAbsolute(OUT) ? OUT : join(root, OUT);
  const cand = JSON.parse(readFileSync(outPath, "utf8"));
  const ok = failed.length === 0;
  console.log(`\nverdict: ${ok ? "page-verified" : "PAGE SELF-TEST FAILED"} · suite ${cand.passed}/${cand.n}`);
  process.exitCode = ok ? 0 : 1;
} finally {
  restore();
  console.log("restored every touched file");
}
