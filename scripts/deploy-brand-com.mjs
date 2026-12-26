#!/usr/bin/env node
/**
 * deploy-brand-com.mjs — publish the committed `site/` tree to the brand front
 * door (Cloudflare Pages project `rarext-com`, https://rarext.com) and verify
 * the bytes it actually serves match the committed release.
 *
 * Operator-gated: when CLOUDFLARE_API_TOKEN is available (process environment
 * or ~/.hermes/.env) this deploys and verifies; when it is absent it prints a
 * skip line and exits 0 so the normal gh-pages ship is not blocked. Pass
 * `--require` to make a missing token a failure. The token is never printed.
 *
 *   node scripts/deploy-brand-com.mjs            # ship step
 *   node scripts/deploy-brand-com.mjs --require  # operator run that must deploy
 *   node scripts/deploy-brand-com.mjs --dry-run  # print what would be checked
 */
import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  BRAND_ORIGIN,
  BRAND_PROJECT,
  brandExpectation,
  resolveCloudflareToken,
  verifyBrandMirror,
} from "./lib/brand-deploy.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const requireToken = process.argv.includes("--require");
const dryRun = process.argv.includes("--dry-run");
const token = resolveCloudflareToken();
const expected = brandExpectation(ROOT);

if (!token) {
  const message = "brand: skipped — operator-gated (CLOUDFLARE_API_TOKEN not set)";
  if (requireToken) {
    console.error(message);
    process.exit(1);
  }
  console.log(message);
  process.exit(0);
}

if (dryRun) {
  console.log(
    `brand: would deploy ${BRAND_PROJECT} and verify ${expected.label} on ${BRAND_ORIGIN} ` +
      `(root ${expected.root.slice(0, 16)}…, weights ${expected.weightsSha256.slice(0, 16)}…, ` +
      `engine ${expected.engineSha256.slice(0, 16)}…)`,
  );
  process.exit(0);
}

try {
  execFileSync("npm", ["run", "deploy:brand:com"], {
    cwd: ROOT,
    env: { ...process.env, CLOUDFLARE_API_TOKEN: token },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
} catch (error) {
  const text = `${error?.stdout ?? ""}\n${error?.stderr ?? ""}\n${error?.message ?? ""}`;
  const tail = text.split("\n").map((line) => line.trim()).filter(Boolean).slice(-6).join("\n");
  console.error(`brand: deploy failed: ${tail || "no output"}`);
  process.exit(1);
}

const result = await verifyBrandMirror({ expected });
if (!result.ok) {
  console.error(`brand: live verification failed after ${result.attempts} attempt(s):`);
  for (const problem of result.problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(
  `brand: verified ${expected.label} on ${BRAND_ORIGIN} — ` +
    `root ${expected.root.slice(0, 16)}…, weights ${expected.weightsSha256.slice(0, 16)}…, ` +
    `engine ${expected.engineSha256.slice(0, 16)}… (attempt ${result.attempts})`,
);
