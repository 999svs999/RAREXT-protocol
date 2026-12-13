/**
 * device.test.mjs — the pocket device and the PWA are enforced, not asserted.
 *
 * PWA: the manifest parses and points at real files; the icons are valid
 * PNGs of the right dimensions; every precache URL exists; the service
 * worker pins the published weights digest.
 *
 * Device: the runtime boots the committed model on this machine — digest
 * check, 14/14 page self-test, attestation written.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const WEB = join(root, "apps", "web", "public");
const PIN = "6867538db452539ecefa8a14d8da651b18ed8f61099b91cb6db0831d719964b6";

test("PWA manifest parses and points at real files", () => {
  const p = join(WEB, "manifest.webmanifest");
  assert.ok(existsSync(p), "manifest.webmanifest exists");
  const m = JSON.parse(readFileSync(p, "utf8"));
  assert.equal(m.name, "RAREXT — Verifiable AI");
  assert.equal(m.display, "standalone");
  for (const icon of m.icons) {
    const f = join(WEB, icon.src.replace("./", ""));
    assert.ok(existsSync(f), `icon file exists: ${icon.src}`);
  }
});

test("PWA icons are valid PNGs at 192 and 512", () => {
  for (const size of [192, 512]) {
    const f = join(WEB, `icon-${size}.png`);
    const b = readFileSync(f);
    assert.equal(b.readUInt32BE(0), 0x89504e47 >>> 0, "PNG signature");
    assert.equal(b.readUInt32BE(16), size, `IHDR width ${size}`);
    assert.equal(b.readUInt32BE(20), size, `IHDR height ${size}`);
  }
});

test("service worker precaches real files and pins the published weights", () => {
  const sw = readFileSync(join(WEB, "sw.js"), "utf8");
  const list = sw.match(/PRECACHE = \[([\s\S]*?)\];/);
  assert.ok(list, "precache list present");
  const urls = [...list[1].matchAll(/"\.\/([^"]+)"/g)].map((m) => m[1]);
  assert.ok(urls.includes("rarext-entangled-chi48.gguf"), "weights precached");
  assert.ok(urls.includes("entangled-engine.js"), "engine precached");
  for (const u of urls) {
    assert.ok(existsSync(join(WEB, u)), `precache target exists: ${u}`);
  }
  assert.ok(sw.includes(PIN), "worker pins the published weights digest");
  assert.equal(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")).length, 4673760);
});

test("entangled.html registers the manifest and the offline worker", () => {
  const html = readFileSync(join(WEB, "entangled.html"), "utf8");
  assert.ok(html.includes('rel="manifest"'), "manifest linked");
  assert.ok(html.includes("serviceWorker.register"), "worker registered");
});

test("device runtime boots the committed model on this machine (selftest)", () => {
  // The attestation is an OUTPUT of the run, not a fixture: it is written to a
  // temp directory so the suite never rewrites a tracked file. It used to
  // truncate device/device-attestation.json and leave it dirty with whichever
  // machine ran the tests.
  const out = mkdtempSync(join(tmpdir(), "rarext-device-attest-"));
  const attest = join(out, "device-attestation.json");
  const r = spawnSync("node", [join(root, "device", "serve.mjs"), "--selftest",
    "--attest", attest, "--name", "rarext-pocket-test"], { cwd: root, encoding: "utf8", timeout: 120_000 });
  assert.equal(r.status, 0, `selftest exit 0, stderr: ${r.stderr?.slice(0, 400)}`);
  assert.match(r.stdout, /matches the published pin/);
  assert.match(r.stdout, /self-test on this hardware: 14\/14/);
  assert.ok(existsSync(attest), "attestation written");
  const a = JSON.parse(readFileSync(attest, "utf8"));
  assert.equal(a.weights.sha256, PIN);
  assert.equal(a.selfTest, "14/14");
  assert.equal(a.weights.context, 512);
  rmSync(out, { recursive: true, force: true });
});
