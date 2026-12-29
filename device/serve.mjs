#!/usr/bin/env node
/**
 * serve.mjs — RAREXT Pocket device runtime.
 *
 * A pocket device is a small ARM computer (Raspberry Pi Zero 2 W class; see
 * docs/DEVICE.md for the bill of materials and assembly) running exactly the
 * artifacts that ship on the web: the committed engine, the committed weights,
 * the certified-answer path. No cloud, no account, no telemetry — the device
 * is the same verifier the page is, in a case with a battery.
 *
 * Boot contract, all of it checked before the server accepts a connection:
 *
 *   1. the weights digest equals the published pin (9621170a…);
 *   2. the page self-test is 14/14 on this hardware;
 *   3. the attestation file (device-attestation.json) is written with the
 *      digests, the self-test result, and the boot time — the device's
 *      boot proof, recomputable by anyone who takes the file.
 *
 * Then it serves the offline page on port 8080 (or --port) and answers
 * /answer?q=…&rows=… through the certified path.
 *
 *   node device/serve.mjs --selftest          # boot checks only, then exit
 *   node device/serve.mjs --port 8080         # run the device
 */
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { cpus } from "node:os";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join, dirname, extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const deviceDir = dirname(new URL(import.meta.url).pathname);
const repoRoot = resolve(deviceDir, "..");
const PINNED_WEIGHTS = "1e341d1ea566095288233350ddf29407aa02ccd97069797ec8a20af13cc30247";

const args = process.argv.slice(2);
const arg = (n, fb) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : fb;
};

// Where the artifacts live: the repo tree when run from a checkout, /opt/rarext
// on the device (install.sh stages web/ there). A wrong path is a refusal.
const WEB = (() => {
  const candidates = [
    arg("web", null),
    join(repoRoot, "apps", "web", "public"),
    "/opt/rarext/web",
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(join(c, "rarext-entangled-chi48.gguf"))) return c;
  }
  console.error(`REFUSED: no artifact directory with rarext-entangled-chi48.gguf in: ${candidates.join(", ")}`);
  process.exit(2);
})();
const root = repoRoot;
const PORT = Number(arg("port", 8080));
const SELFTEST_ONLY = args.includes("--selftest");

const WEIGHTS = join(WEB, "rarext-entangled-chi48.gguf");
const ENGINE = join(WEB, "entangled-engine.js");
if (!existsSync(WEIGHTS) || !existsSync(ENGINE)) {
  console.error(`device artifacts missing: ${WEIGHTS} / ${ENGINE}`);
  process.exit(2);
}

// ── boot check 1: the weights are the published ones ────────────────────────
const weightsBytes = readFileSync(WEIGHTS);
const weightsDigest = createHash("sha256").update(weightsBytes).digest("hex");
if (weightsDigest !== PINNED_WEIGHTS) {
  console.error(`REFUSED: weights digest ${weightsDigest.slice(0, 16)}… != published ${PINNED_WEIGHTS.slice(0, 16)}…`);
  process.exit(1);
}
console.log(`weights sha256:${weightsDigest.slice(0, 16)}… — matches the published pin`);

// ── boot check 2: the engine loads and the page self-test passes here ───────
const entangled = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const loaded = await entangled.loadEntangledModel({
  engineSource: readFileSync(ENGINE, "utf8"),
  weightsBytes: new Uint8Array(weightsBytes),
});
const results = entangled.skillSelfTest(loaded.engine, loaded.model);
const passed = results.filter((r) => r.ok).length;
console.log(`page self-test on this hardware: ${passed}/${results.length}`);
if (passed !== results.length) {
  for (const f of results.filter((r) => !r.ok)) {
    console.error(`  FAIL ${f.skill}: want ${JSON.stringify(f.want)} got ${JSON.stringify(f.got)}`);
  }
  process.exit(1);
}

// ── boot check 3: write the device's attestation ────────────────────────────
// The attestation says WHERE it ran. A boot proof that does not name the
// architecture it executed on is a claim waiting to be misread as "runs on the
// Pi" when it only ever ran on a laptop.
let suiteRecord = "published record unavailable (tools/rank/artifact-pins.json missing)";
try {
  const pins = JSON.parse(readFileSync(join(repoRoot, "tools/rank/artifact-pins.json"), "utf8"));
  if (pins.suite) suiteRecord = `published record ${pins.suite} (tools/rank/neural-heldout.json)`;
} catch { /* the attestation still records the device's own measurements */ }
const attestation = {
  kind: "rarext.device-attestation.v1",
  device: arg("name", "rarext-pocket"),
  bootedAt: new Date().toISOString(),
  hardware: {
    arch: process.arch,
    platform: process.platform,
    cpu: cpus()[0]?.model ?? "unknown",
    node: process.version,
  },
  weights: { sha256: weightsDigest, bytes: weightsBytes.length, context: loaded.parsed.kv["qwen2.context_length"] },
  engine: { sha256: createHash("sha256").update(readFileSync(ENGINE)).digest("hex") },
  selfTest: `${passed}/${results.length}`,
  suite: suiteRecord,
};
const attestPath = arg("attest", join(deviceDir, "device-attestation.json"));
writeFileSync(attestPath, JSON.stringify(attestation, null, 1) + "\n");
console.log(`attestation written: ${attestPath}`);

if (SELFTEST_ONLY) {
  console.log("selftest OK — this hardware runs the committed model.");
  process.exit(0);
}

// ── serve the offline page + the certified-answer API ───────────────────────
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png",
  ".gguf": "application/octet-stream", ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};
const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === "/attestation.json") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(attestation, null, 1));
  }
  if (url.pathname === "/answer") {
    // The certified path: rows + question in, exact answer + proof out.
    // This endpoint exists for the device's local UI and scripts; the page
    // itself computes the same thing in-process.
    const rowsRaw = url.searchParams.get("rows") ?? "";
    const q = url.searchParams.get("q") ?? "";
    const rows = rowsRaw.split("\n").filter(Boolean).map((l) => {
      const m = /^-([^|]+)\|\$(\d+)$/.exec(l.trim());
      return m ? { name: m[1], price: Number(m[2]) } : null;
    }).filter(Boolean);
    const prompt = `rows: ${rows.map((r) => `-${r.name}|$${r.price}`).join("\n")}\nq: ${q}\na: `;
    try {
      const cert = entangled.certifiedAnswer(prompt);
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({
        certified: cert != null,
        answer: cert ? (cert.answer ?? cert.text ?? null) : null,
        prompt,
      }, null, 1));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: String(e) }));
    }
  }
  // static files from the web tree (mirror-safe subset)
  const rel = url.pathname === "/" ? "entangled.html" : url.pathname.replace(/^\//, "");
  const file = join(WEB, rel);
  if (!file.startsWith(WEB) || !existsSync(file) || extname(file) === "") {
    res.writeHead(404); return res.end("not found");
  }
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
});

server.listen(PORT, () => {
  console.log(`RAREXT Pocket serving on http://localhost:${PORT} — offline, certified, tamper-evident.`);
});
