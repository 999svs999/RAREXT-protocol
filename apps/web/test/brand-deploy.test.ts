import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  BRAND_ORIGIN,
  brandExpectation,
  parseEnvText,
  resolveCloudflareToken,
  verifyBrandMirror,
  type BrandExpectation,
} from "../../../scripts/lib/brand-deploy.mjs";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

/** A fake origin that serves the committed release bytes and lets a test tamper. */
function fakeOrigin(options: {
  expected: BrandExpectation;
  state?: { calls: number };
  failFirst?: number;
  tamper?: (route: string, bytes: Buffer | string) => Buffer | string | null | undefined;
}) {
  const { expected, state = { calls: 0 }, failFirst = 0, tamper } = options;
  const weights = readFileSync(join(REPO, "site/registry/mirror", `${expected.label}.rnlm`));
  const engine = readFileSync(join(REPO, "site/registry/mirror", expected.engine));
  const page = readFileSync(join(REPO, "site/registry/mirror/models.html"));
  const bundle = readFileSync(join(REPO, "site/registry/bundle.json"));
  const routes: Record<string, Buffer> = {
    "/registry/bundle.json": bundle,
    "/mirror/models.html": page,
    [`/mirror/${expected.label}.rnlm`]: weights,
    [`/mirror/${expected.engine}`]: engine,
  };
  const fetchImpl: typeof fetch = async (input) => {
    state.calls += 1;
    const path = new URL(String(input)).pathname;
    if (state.calls <= failFirst) {
      return new Response("propagating", { status: 404 });
    }
    let bytes = routes[path];
    if (!bytes) return new Response("not found", { status: 404 });
    if (tamper) {
      const changed = tamper(path, bytes);
      if (changed === null) return new Response("tampered away", { status: 404 });
      if (changed !== undefined) bytes = Buffer.from(changed);
    }
    return new Response(new Uint8Array(bytes), { status: 200 });
  };
  return { fetchImpl, state };
}

test("the operator env file is parsed without keeping comments or export prefixes", () => {
  const parsed = parseEnvText(
    [
      "# operator secrets",
      "export CLOUDFLARE_API_TOKEN=\"abc123\"",
      "OTHER='single quoted'",
      "EMPTY=",
      "not a line",
    ].join("\n"),
  );
  assert.equal(parsed.CLOUDFLARE_API_TOKEN, "abc123");
  assert.equal(parsed.OTHER, "single quoted");
  assert.equal(parsed.EMPTY, "");
});

test("the token comes from the environment first, then the operator env file", () => {
  const dir = mkdtempSync(join(tmpdir(), "rarext-brand-env-"));
  try {
    const envFile = join(dir, ".env");
    writeFileSync(envFile, "CLOUDFLARE_API_TOKEN=from-file\n");
    assert.equal(
      resolveCloudflareToken({ env: { CLOUDFLARE_API_TOKEN: "from-env" }, envFile }),
      "from-env",
    );
    assert.equal(resolveCloudflareToken({ env: {}, envFile }), "from-file");
    assert.equal(
      resolveCloudflareToken({ env: {}, envFile: join(dir, "missing.env") }),
      null,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the brand expectation is derived from the committed site tree, not from the live origin", () => {
  const expected = brandExpectation(REPO);
  const bundle = JSON.parse(readFileSync(join(REPO, "site/registry/bundle.json"), "utf8"));
  assert.equal(expected.root, bundle.manifest.root);
  assert.match(expected.root, /^[0-9a-f]{64}$/);
  const weightsPath = join(REPO, "site/registry/mirror", `${expected.label}.rnlm`);
  const enginePath = join(REPO, "site/registry/mirror", expected.engine);
  assert.ok(existsSync(weightsPath), "the committed mirror carries the current release weights");
  assert.equal(expected.weightsSha256, sha(readFileSync(weightsPath)));
  assert.equal(expected.engineSha256, sha(readFileSync(enginePath)));
});

test("rarext.com is verified against the committed release bytes, retrying propagation", async () => {
  const expected = brandExpectation(REPO);
  const { fetchImpl, state } = fakeOrigin({ expected, failFirst: 4 });
  const result = await verifyBrandMirror({ expected, fetchImpl, attempts: 4, delayMs: 0 });
  assert.equal(result.ok, true, result.problems.join("; "));
  assert.equal(result.attempts, 2, "one 404 round then success");
  assert.equal(state.calls, 8, "four resources per attempt");
  assert.equal(result.observed.root, expected.root);
  assert.equal(result.observed.weightsSha256, expected.weightsSha256);
  assert.equal(result.observed.engineSha256, expected.engineSha256);
  assert.equal(result.observed.pageNamesRelease, true);
  assert.equal(result.observed.pageRunsRelease, true);
  assert.equal(BRAND_ORIGIN, "https://rarext.com");
});

test("a stale brand page, wrong root or changed weights fail verification with named reasons", async () => {
  const expected = brandExpectation(REPO);

  const stale = fakeOrigin({ expected });
  const staleResult = await verifyBrandMirror({
    expected: { ...expected, root: "0".repeat(64), weightsSha256: "1".repeat(64), engineSha256: "2".repeat(64) },
    fetchImpl: stale.fetchImpl,
    attempts: 1,
    delayMs: 0,
  });
  assert.equal(staleResult.ok, false);
  assert.ok(staleResult.problems.some((p) => /registry root/.test(p)), staleResult.problems.join("; "));
  assert.ok(staleResult.problems.some((p) => /weights/.test(p)), staleResult.problems.join("; "));
  assert.ok(staleResult.problems.some((p) => /engine/.test(p)), staleResult.problems.join("; "));

  const oldPage = fakeOrigin({
    expected,
    tamper: (route, bytes) =>
      route === "/mirror/models.html"
        ? Buffer.from(String(bytes).replaceAll(expected.label, "rarext-native-2"))
        : bytes,
  });
  const pageResult = await verifyBrandMirror({ expected, fetchImpl: oldPage.fetchImpl, attempts: 1, delayMs: 0 });
  assert.equal(pageResult.ok, false);
  assert.ok(pageResult.problems.some((p) => /title does not name/.test(p)), pageResult.problems.join("; "));
  assert.ok(pageResult.problems.some((p) => /Run .* here/.test(p)), pageResult.problems.join("; "));

  const missingWeights = fakeOrigin({
    expected,
    tamper: (route) => (route === `/mirror/${expected.label}.rnlm` ? null : undefined),
  });
  const missingResult = await verifyBrandMirror({ expected, fetchImpl: missingWeights.fetchImpl, attempts: 1, delayMs: 0 });
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.problems.some((p) => /weights: .*HTTP 404/.test(p)), missingResult.problems.join("; "));
});
