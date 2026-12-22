#!/usr/bin/env node
/**
 * derive-context-gguf.test.mjs — a derived container is metadata-only.
 *
 * The rewriter is allowed to change the declared context and the RoPE fields;
 * every byte of tensor data must survive verbatim, provenance must carry the
 * source digest, and an unsupported request must exit non-zero rather than
 * guess. These are the preconditions for trusting any measurement made on a
 * derived container.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const SHIPPED = join(REPO, "apps/web/public/rarext-entangled-chi48.gguf");
const SCRIPT = join(REPO, "tools/rank/derive-context-gguf.mjs");

const engineSource = readFileSync(join(REPO, "apps/web/public/entangled-engine.js"), "utf8");
new Function(engineSource)();
const engine = globalThis.RAREXT_GGUF;

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

test("derived containers rewrite only metadata and record provenance", () => {
  const dir = mkdtempSync(join(tmpdir(), "rarext-derive-"));
  try {
    const shipped = readFileSync(SHIPPED);
    const shippedParsed = engine.parseGguf(new Uint8Array(shipped));
    const sourceData = shipped.subarray(shippedParsed.dataStart);
    const target = join(dir, "ctx1024.gguf");
    execFileSync(process.execPath, [SCRIPT, "--ctx", "1024", "--out", target], { cwd: REPO });
    const derived = readFileSync(target);
    const parsed = engine.parseGguf(new Uint8Array(derived));
    const kv = parsed.kv;
    const arch = kv["general.architecture"];

    assert.equal(kv[arch + ".context_length"], 1024);
    assert.equal(kv[arch + ".rope.scaling.type"], "linear");
    assert.equal(kv[arch + ".rope.scaling.original_context_length"], 512);
    assert.equal(kv[arch + ".rope.scaling.factor"], 0.5);
    assert.equal(kv["rarext.derived.from_sha256"], sha256(shipped));
    assert.equal(kv["rarext.derived.method"], "linear 512->1024");

    // Every tensor-data byte is identical to the shipped artifact.
    const derivedData = derived.subarray(parsed.dataStart);
    assert.equal(derivedData.length, sourceData.length);
    assert.ok(derivedData.equals(sourceData), "tensor data region must be byte-identical");

    // NTK scaling changes the base (and leaves the factor unset).
    const ntk = join(dir, "ntk2048.gguf");
    execFileSync(process.execPath, [SCRIPT, "--ctx", "2048", "--method", "ntk", "--out", ntk], { cwd: REPO });
    const ntkParsed = engine.parseGguf(new Uint8Array(readFileSync(ntk)));
    const ntkKv = ntkParsed.kv;
    assert.equal(ntkKv[arch + ".context_length"], 2048);
    assert.equal(ntkKv[arch + ".rope.scaling.factor"], undefined);
    // freq_base = 10000 * (2048/512)^(32/30)
    const wantBase = 10000 * Math.pow(4, 32 / 30);
    assert.ok(Math.abs(ntkKv[arch + ".rope.freq_base"] - wantBase) < 1e-2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unsupported derivation requests are refused, never guessed", () => {
  const dir = mkdtempSync(join(tmpdir(), "rarext-derive-"));
  try {
    assert.throws(() =>
      execFileSync(process.execPath, [SCRIPT, "--ctx", "1024", "--method", "yarn", "--out", join(dir, "x.gguf")], {
        cwd: REPO,
        stdio: "pipe",
      })
    );
    assert.throws(() =>
      execFileSync(process.execPath, [SCRIPT, "--ctx", "1", "--out", join(dir, "x.gguf")], {
        cwd: REPO,
        stdio: "pipe",
      })
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
