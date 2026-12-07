#!/usr/bin/env node
/**
 * opportunities.mjs — the measured improvement baseline, in one command.
 *
 * Every number this prints is read from a file that ships with the repository or
 * measured here on the spot, so the research in docs/IMPROVEMENT-RESEARCH.md can
 * be re-checked instead of believed. It is deliberately cheap by default: it
 * reads committed benchmarks and stats the payloads. The expensive probes (parse
 * the 182 MB state file, reproduce the gallery's main-thread verification) run
 * only when asked, because a gate that takes ten seconds stops being run.
 *
 *   node tools/ops/opportunities.mjs             # the baseline, in ~1s
 *   node tools/ops/opportunities.mjs --json      # the same, machine-readable
 *   node tools/ops/opportunities.mjs --full      # + the expensive probes
 *   node tools/ops/opportunities.mjs --check     # fail on a deterministic budget
 *
 * `--check` only asserts facts that cannot flake: bytes on disk and the numbers
 * recorded in the committed benchmarks. Wall-clock probes are reported, never
 * gated — a busy machine is not a regression.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const json = process.argv.includes("--json");
const full = process.argv.includes("--full");
const check = process.argv.includes("--check");

const bytes = (path) => (existsSync(path) ? statSync(path).size : null);
const readJson = (path) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
const mb = (n) => (n === null ? "—" : (n / 1048576).toFixed(2));
const kb = (n) => (n === null ? "—" : (n / 1024).toFixed(1));

/** One measured fact: what it is, its value, where it came from. */
const facts = [];
function fact(group, name, value, unit, source, budget = null) {
  facts.push({ group, name, value, unit, source, budget });
}

// ── the engine: recorded on the same weights, from bench/*.json ─────────────
const engineBench = existsSync(join(ROOT, "bench/engine-bench.json"))
  ? readJson("bench/engine-bench.json")
  : null;
if (engineBench?.result) {
  const r = engineBench.result;
  fact("engine", "engine ms/token (qwen05-q8)", r.engine.msPerToken, "ms", "bench/engine-bench.json");
  fact("engine", "engine tok/s", r.engine.tokensPerSecond, "tok/s", "bench/engine-bench.json");
  fact("engine", "MACs/token", r.macsPerToken, "MAC", "bench/engine-bench.json");
  fact("engine", "weights", r.model.bytes, "B", "bench/engine-bench.json");
}
const sota = existsSync(join(ROOT, "bench/sota-comparison.json"))
  ? readJson("bench/sota-comparison.json")
  : null;
if (sota) {
  fact("engine", "RAREXT ms/token", sota.throughput.rarext.msPerToken, "ms", "bench/sota-comparison.json");
  fact("engine", "llama.cpp ms/token", sota.throughput.llamaCpp.msPerToken, "ms", "bench/sota-comparison.json");
  fact("engine", "llama.cpp is faster by", sota.throughput.llamaCppFasterBy, "x", "bench/sota-comparison.json");
}
const quality = existsSync(join(ROOT, "bench/quality-ppl.json"))
  ? readJson("bench/quality-ppl.json")
  : null;
if (quality) {
  fact(
    "engine",
    "quality ppl (RAREXT vs llama.cpp)",
    `${quality.rarext?.ppl ?? "?"} vs ${quality.llamaCpp?.ppl ?? "?"}`,
    "",
    "bench/quality-ppl.json",
  );
}

// ── the browser engine: no vectorized path, so no .wasm and no host injector ─
const wasm = execFileSync("find", [join(ROOT, "apps/web/public"), "-name", "*.wasm"], { encoding: "utf8" })
  .trim().split("\n").filter(Boolean);
const webEngine = readFileSync(join(ROOT, "apps/web/public/entangled-engine.js"), "utf8");
// Only the engine itself names `hostMatvec` (as an OPTIONAL global it looks
// for). If no other shipped page/file names it, no page injects it — the
// browser runs the scalar path.
const browserInjectors = (() => {
  try {
    return execFileSync("grep", ["-rl", "hostMatvec", join(ROOT, "apps/web/public")], { encoding: "utf8" })
      .trim().split("\n").filter((p) => p && !p.endsWith("entangled-engine.js"));
  } catch {
    return [];
  }
})();
fact("engine", "browser .wasm kernels", wasm.length, "files", "find apps/web/public -name '*.wasm'", 0);
fact(
  "engine",
  "browser injects hostMatvec",
  browserInjectors.length > 0 ? "yes" : "no",
  "",
  "grep -rl hostMatvec apps/web/public (excluding the engine itself)",
);
fact(
  "engine",
  "engine.js lines",
  webEngine.split("\n").length - (webEngine.endsWith("\n") ? 1 : 0),
  "lines",
  "wc -l apps/web/public/entangled-engine.js",
);
const nativeAddon = existsSync(join(ROOT, "native/matvec.node"));
fact("engine", "server BLAS addon built", nativeAddon ? "yes" : "no", "", "native/matvec.node");

// ── the gallery: the worst local page, and the index it parses ─────────────
const ui = readJson("bench/ui-ux.json");
const gallery = ui.results.find((r) => r.id === "rarext-gallery");
const galleryBlobs = bytes(join(ROOT, "site/registry/mirror/blobs.json"));
if (gallery) {
  fact("gallery", "TBT (desktop)", gallery.desktop.metrics.tbt, "ms", "bench/ui-ux.json");
  fact("gallery", "FCP (desktop)", gallery.desktop.metrics.fcp, "ms", "bench/ui-ux.json");
  fact("gallery", "transfer bytes", gallery.desktop.metrics.transferBytes, "B", "bench/ui-ux.json");
}
fact("gallery", "blobs.json", galleryBlobs, "B", "stat site/registry/mirror/blobs.json", 5_800_000);

// ── the mirror payload: what a deploy and a first visit actually move ──────
const mirrorFiles = [
  "site/registry/mirror/blobs.json",
  "site/registry/mirror/rarext-entangled-chi48.gguf",
  "site/registry/mirror/app.js",
  "site/registry/mirror/entangled-engine.js",
];
for (const path of mirrorFiles) {
  const size = bytes(join(ROOT, path));
  const gz = size === null ? null : gzipSync(readFileSync(join(ROOT, path))).length;
  fact("payload", path.split("/").pop(), size, "B", `stat ${path}`, 5_800_000);
  fact("payload", `  gzip ${path.split("/").pop()}`, gz, "B", `gzip -c ${path}`);
}

// ── the web payload: what a first visit and an offline install move ────────
const swSource = existsSync(join(ROOT, "apps/web/public/sw.js"))
  ? readFileSync(join(ROOT, "apps/web/public/sw.js"), "utf8")
  : "";
const precacheMatch = swSource.match(/const PRECACHE = \[([\s\S]*?)\];/);
const precacheUrls = precacheMatch
  ? [...precacheMatch[1].matchAll(/"\.\/([^"]+)"/g)].map((m) => m[1])
  : [];
let precacheTotal = 0;
let precacheCount = 0;
for (const url of precacheUrls) {
  const size = bytes(join(ROOT, "site/registry/mirror", url));
  if (size !== null) {
    precacheTotal += size;
    precacheCount += 1;
  }
}
fact("web", "service-worker precache", precacheTotal, "B", "sum of PRECACHE in apps/web/public/sw.js over site/registry/mirror");
fact("web", "precache files", precacheCount, "files", "apps/web/public/sw.js PRECACHE");
fact("web", "app.js (unminified bundle)", bytes(join(ROOT, "apps/web/public/app.js")), "B", "stat apps/web/public/app.js");

// The landing page's first-visit payload, as files on disk — the node's HTTP
// server ships these bytes uncompressed (see serveStatic in apps/api/src/app.ts).
const indexHtml = existsSync(join(ROOT, "apps/web/public/index.html"))
  ? readFileSync(join(ROOT, "apps/web/public/index.html"), "utf8")
  : "";
if (indexHtml) {
  const refs = [...indexHtml.matchAll(/(?:src|href)="\.?\/?([^"#?]+)"/g)]
    .map((m) => m[1])
    .filter((ref) => !/^(https?:|\/\/|mailto:)/.test(ref));
  let raw = 0;
  let gz = 0;
  let br = 0;
  for (const ref of new Set(refs)) {
    const file = join(ROOT, "apps/web/public", ref);
    if (!existsSync(file) || !statSync(file).isFile()) continue;
    const buf = readFileSync(file);
    raw += buf.length;
    gz += gzipSync(buf, { level: 6 }).length;
    br += brotliCompressSync(buf).length;
  }
  const doc = readFileSync(join(ROOT, "apps/web/public/index.html"));
  raw += doc.length;
  gz += gzipSync(doc, { level: 6 }).length;
  br += brotliCompressSync(doc).length;
  fact("web", "landing payload, raw", raw, "B", "index.html + its local refs under apps/web/public");
  fact("web", "landing payload, gzip", gz, "B", "gzipSync level 6 over the same set");
  fact("web", "landing payload, brotli", br, "B", "brotliCompressSync over the same set");
}

// ── the state store: startup cost and the write amplification ──────────────
const storePath = join(ROOT, ".data/rarext.json");
const storeBytes = bytes(storePath);
fact("store", "state file", storeBytes, "B", "stat .data/rarext.json");
fact("store", "persist rewrites the whole snapshot", true, "", "apps/api/src/store.ts persist(): JSON.stringify(..., null, 2), 19 call sites");

const results = { facts, generatedAt: new Date().toISOString() };

// ── expensive probes, only on demand ───────────────────────────────────────
if (full) {
  if (storeBytes !== null) {
    const t = performance.now();
    const snapshot = JSON.parse(readFileSync(storePath, "utf8"));
    fact("store", "parse-only (measured)", Math.round(performance.now() - t), "ms", "JSON.parse(state)");
    const archives = Array.isArray(snapshot.stateArchives) ? snapshot.stateArchives : [];
    const archiveBytes = archives.length === 0 ? 0 : Buffer.byteLength(JSON.stringify(archives));
    fact("store", "stateArchives records", archives.length, "records", ".data/rarext.json");
    fact("store", "stateArchives bytes", archiveBytes, "B", ".data/rarext.json");
    fact("store", "hot state (everything else)", storeBytes - archiveBytes, "B", "state minus archives");
    const t2 = performance.now();
    const compact = JSON.stringify(snapshot);
    const compactMs = Math.round(performance.now() - t2);
    const t3 = performance.now();
    const indented = JSON.stringify(snapshot, null, 2);
    const indentMs = Math.round(performance.now() - t3);
    fact("store", "serialize compact (measured)", compactMs, "ms", "JSON.stringify(state)");
    fact("store", "serialize indented (measured)", indentMs, "ms", "JSON.stringify(state, null, 2)");
    fact("store", "compact bytes", compact.length, "B", "JSON.stringify(state).length");
    fact("store", "indented bytes", indented.length, "B", "JSON.stringify(state, null, 2).length");
    fact("store", "indent overhead", Math.round((indentMs / compactMs) * 100) / 100, "x time", "indented / compact ms");
  }

  // The blob store re-hashes every shard at boot. Time the real constructor.
  if (existsSync(join(ROOT, ".data/blobs"))) {
    try {
      const { BlobStore } = await import(join(ROOT, "apps/api/src/storage.ts"));
      const t = performance.now();
      const store = new BlobStore(join(ROOT, ".data/blobs"));
      fact("store", "BlobStore boot (measured)", Math.round(performance.now() - t), "ms", "new BlobStore(.data/blobs)");
      fact("store", "blob shards adopted", store.list ? store.list().length : "?", "records", "BlobStore.list()");
    } catch (error) {
      fact("store", "BlobStore boot (measured)", `unavailable: ${error?.message ?? error}`, "", "new BlobStore(.data/blobs)");
    }
  }

  // The browser model: parameters and what a quantized build would weigh.
  const modelPath = join(ROOT, "apps/web/public/rarext-entangled-chi48.gguf");
  if (existsSync(modelPath)) {
    try {
      const { loadEngine } = await import(join(ROOT, "apps/runtime/src/engine-bundle.ts"));
      const engine = loadEngine(readFileSync(join(ROOT, "apps/runtime/engines/rarext-gguf-engine.js")));
      const parsed = engine.parseGguf(new Uint8Array(readFileSync(modelPath)));
      const factors = parsed.factors ?? {};
      let factored = 0;
      let plain = 0;
      for (const f of Object.values(factors)) factored += f.a.rows * f.a.cols + f.b.rows * f.b.cols;
      for (const [name, tensor] of Object.entries(parsed.tensors ?? {})) {
        if (factors[name] || /\.(a|b)$/.test(name)) continue;
        plain += tensor.rows * tensor.cols;
      }
      const params = factored + plain;
      fact("payload", "browser model parameters", params, "params", "parseGguf(entangled-chi48)");
      fact("payload", "browser model bytes/param", Math.round((statSync(modelPath).size / params) * 100) / 100, "B/param", "file size / params");
      fact("payload", "Q8_0 estimate", Math.round((params * 34) / 32), "B", "params * 34/32");
      fact("payload", "Q4_K estimate", Math.round((params * 144) / 256), "B", "params * 144/256");
    } catch (error) {
      fact("payload", "browser model parameters", `unavailable: ${error?.message ?? error}`, "", "parseGguf(entangled-chi48)");
    }
  }

  // The gallery's main-thread work, split by step and by what is even rendered.
  if (galleryBlobs !== null) {
    const data = readJson("site/registry/mirror/blobs.json");
    const records = data.blobs ?? [];
    const HASH = /^[0-9a-f]{64}$/;
    const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const decoded = [];
    let t = performance.now();
    for (const r of records) {
      if (typeof r.content !== "string") continue;
      try { decoded.push({ r, bytes: Uint8Array.from(atob(r.content), (c) => c.charCodeAt(0)) }); } catch { /* not base64 */ }
    }
    fact("gallery", "base64 decode, all blobs (measured)", Math.round(performance.now() - t), "ms", "atob over blobs.json");
    t = performance.now();
    const digests = [];
    for (const { bytes: b } of decoded) digests.push(await crypto.subtle.digest("SHA-256", b));
    fact("gallery", "SHA-256, all blobs (measured)", Math.round(performance.now() - t), "ms", "crypto.subtle.digest over blobs.json");
    let verified = 0;
    for (let i = 0; i < decoded.length; i += 1) if (hex(digests[i]) === decoded[i].r.hash) verified += 1;
    fact("gallery", "blobs re-verified", verified, "records", "blobs.json");
    // Only image/audio/video/text ever reaches the DOM (apps/web/public/gallery.html family()).
    const renderable = decoded.filter(({ r }) => /^(image|audio|video|text)\//.test(String(r.mediaType ?? "")));
    const inlineBytes = decoded.reduce((sum, { r }) => sum + (r.content?.length ?? 0), 0);
    const renderableBytes = renderable.reduce((sum, { r }) => sum + (r.content?.length ?? 0), 0);
    fact("gallery", "inline content (base64)", inlineBytes, "B", "blobs.json records with content");
    fact("gallery", "inline content the DOM renders", renderableBytes, "B", "mediaType image/audio/video/text");
    fact("gallery", "records decoded but not rendered", decoded.length - renderable.length, "records", "family() returns null");
  }

  // The landing bundle: how much of it is locale dictionaries. Only one locale
  // is active at a time, but the bundle ships all of them.
  try {
    const metaPath = join(tmpdir(), `rarext-metafile-${process.pid}.json`);
    const outPath = join(tmpdir(), `rarext-app-${process.pid}.js`);
    execFileSync(
      join(ROOT, "node_modules/.bin/esbuild"),
      ["apps/web/src/main.ts", "--bundle", "--format=esm", "--minify", `--metafile=${metaPath}`, `--outfile=${outPath}`],
      { cwd: ROOT, stdio: "ignore" },
    );
    const meta = JSON.parse(readFileSync(metaPath, "utf8"));
    const out = Object.values(meta.outputs)[0];
    const i18nBytes = Object.entries(out.inputs ?? {})
      .filter(([name]) => /i18n/.test(name))
      .reduce((sum, [, value]) => sum + value.bytesInOutput, 0);
    fact("web", "app.js minified (measured)", out.bytes, "B", "esbuild apps/web/src/main.ts --minify --metafile");
    fact("web", "i18n bytes in app.js (measured)", i18nBytes, "B", "i18n.ts bytesInOutput");
    fact("web", "i18n share of app.js (measured)", Math.round((i18nBytes / out.bytes) * 1000) / 10, "%", "i18n.ts bytesInOutput / app.js");

    // Per-locale dictionary sizes: the bundle ships all of them, but only one
    // is active. Bundle i18n on its own and read the exported DICTIONARIES.
    const i18nOut = join(tmpdir(), `rarext-i18n-${process.pid}.mjs`);
    execFileSync(
      join(ROOT, "node_modules/.bin/esbuild"),
      ["apps/web/src/i18n.ts", "--bundle", "--format=esm", `--outfile=${i18nOut}`],
      { cwd: ROOT, stdio: "ignore" },
    );
    const i18nModule = await import(pathToFileURL(i18nOut).href);
    const dictionaries = i18nModule.DICTIONARIES ?? {};
    for (const [locale, dictionary] of Object.entries(dictionaries)) {
      fact("web", `locale ${locale} JSON`, JSON.stringify(dictionary).length, "B", "DICTIONARIES[locale] from i18n.ts");
    }
  } catch (error) {
    fact("web", "app.js minified (measured)", `unavailable: ${error?.message ?? error}`, "", "esbuild --minify --metafile");
  }
}
results.facts = facts;

const failing = check
  ? facts.filter((f) => typeof f.budget === "number" && typeof f.value === "number" && f.value > f.budget)
  : [];
results.check = check ? { ok: failing.length === 0, failing } : undefined;

if (json) {
  console.log(JSON.stringify(results, null, 2));
} else {
  console.log("RAREXT improvement baseline — every row is measured\n");
  let group = null;
  for (const f of facts) {
    if (f.group !== group) {
      group = f.group;
      console.log(`\n${group.toUpperCase()}`);
    }
    const value =
      f.unit === "B" ? `${mb(f.value)} MB (${f.value?.toLocaleString?.("en-US")})`
      : f.unit === "" ? String(f.value)
      : `${f.value} ${f.unit}`;
    const budget = typeof f.budget === "number" ? `  [budget ${f.budget.toLocaleString("en-US")}]` : "";
    console.log(`  ${f.name.padEnd(34).slice(0, 34)}  ${value}${budget}`);
    console.log(`    ${"source:".padEnd(10)} ${f.source}`);
  }
  console.log("\nRun with --full for parse/serialize/re-verify timings, --json for a machine-readable copy.");
  if (check) {
    console.log(failing.length === 0 ? "\ncheck: PASS" : `\ncheck: FAIL (${failing.length})`);
  }
}

if (check && failing.length > 0) process.exitCode = 1;
