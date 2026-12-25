#!/usr/bin/env node
/**
 * publish-model-release.mjs — explicitly publish a staged native-model release.
 *
 * Nothing here runs by accident:
 *   - the release must already be built by build-model-release.mjs;
 *   - --confirm is required;
 *   - credentials/config must already exist in the environment or home config;
 *   - the target CLI must be installed;
 *   - failures exit non-zero and never print a fabricated success receipt.
 *
 * Supported targets:
 *   --target huggingface --repo <owner>/<name>     uses `hf upload`
 *   --target kaggle --kaggle-owner <username>      uses `kaggle datasets create`
 *
 * This helper deliberately does not commit, push, deploy the website, or pin
 * the public RAREXT network. Those remain separate operator actions documented
 * in docs/MODEL-DISTRIBUTION.md.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { DEFAULT_LABEL, ROOT, isSafeLabel } from "./lib/native-model-release.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};

if (flag("help")) {
  console.log(`usage:
  node scripts/publish-model-release.mjs --target huggingface --repo OWNER/NAME --confirm
  node scripts/publish-model-release.mjs --target kaggle --kaggle-owner USERNAME --confirm

Without --confirm this prints the staged package and the exact required inputs,
and exits non-zero without touching the network.`);
  process.exit(0);
}

const label = arg("model", DEFAULT_LABEL);
const target = arg("target", "");
const confirm = flag("confirm");

if (!isSafeLabel(label)) {
  console.error(`refused: unsafe model label ${JSON.stringify(label)}`);
  process.exit(1);
}
if (!["huggingface", "kaggle"].includes(target)) {
  console.error("refused: pass --target huggingface or --target kaggle");
  process.exit(1);
}

const releaseDir = resolve(arg("release", join(ROOT, "release", label)));
const packageDir =
  target === "huggingface" ? join(releaseDir, "huggingface") : join(releaseDir, "kaggle");
const manifestPath = join(releaseDir, "manifest.json");
if (!existsSync(manifestPath) || !existsSync(packageDir)) {
  console.error(
    `refused: staged release missing at ${releaseDir} — run: node scripts/build-model-release.mjs --model ${label}`,
  );
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const containerCopy = readFileSync(join(packageDir, `${label}.rnlm`));
if (manifest.containerSha256 !== (await import("node:crypto")).createHash("sha256").update(containerCopy).digest("hex")) {
  console.error("refused: staged container no longer matches manifest containerSha256");
  process.exit(1);
}

if (target === "huggingface") {
  const repo = arg("repo", "");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(repo)) {
    console.error("refused: pass --repo OWNER/NAME (Hugging Face repository id)");
    process.exit(1);
  }
  const tokenPresent = Boolean(process.env.HF_TOKEN || process.env.HUGGING_FACE_HUB_TOKEN);
  const configPresent = existsSync(join(process.env.HOME ?? "", ".cache", "huggingface", "token"));
  console.log(`Hugging Face target: ${repo}`);
  console.log(`  package: ${packageDir} · container sha256 ${manifest.containerSha256}`);
  console.log("  command: hf upload " + repo + " " + packageDir + " . --repo-type model");
  if (!confirm) {
    console.error("refused: --confirm is required; nothing was uploaded");
    process.exit(1);
  }
  if (!tokenPresent && !configPresent) {
    console.error("refused: no HF_TOKEN / HUGGING_FACE_HUB_TOKEN or stored huggingface token");
    process.exit(1);
  }
  const probe = spawnSync("hf", ["version"], { encoding: "utf8" });
  if (probe.error || probe.status !== 0) {
    console.error("refused: `hf` CLI not available on PATH (pip install -U huggingface_hub)");
    process.exit(1);
  }
  const upload = spawnSync("hf", ["upload", repo, packageDir, ".", "--repo-type", "model"], {
    stdio: "inherit",
  });
  if (upload.status !== 0) {
    console.error("refused: hf upload failed; no publication recorded");
    process.exit(upload.status ?? 1);
  }
  const receipt = {
    kind: "rarext.model-release.publication.v1",
    target: "huggingface",
    repo,
    model: label,
    containerSha256: manifest.containerSha256,
    engineSha256: manifest.engineSha256,
    corpusSha256: manifest.corpusSha256,
    publishedAt: new Date().toISOString(),
    command: `hf upload ${repo} <staged-package> . --repo-type model`,
  };
  writeFileSync(join(releaseDir, "publication-huggingface.json"), `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(`recorded ${join(releaseDir, "publication-huggingface.json")}`);
  process.exit(0);
}

const owner = arg("kaggle-owner", "");
if (!isSafeLabel(owner)) {
  console.error("refused: pass --kaggle-owner USERNAME (lowercase letters, digits, hyphens)");
  process.exit(1);
}
const metadataPath = join(packageDir, "dataset-metadata.json");
const metadata = JSON.parse(readFileSync(metadataPath, "utf8"));
metadata.id = `${owner}/${label}`;
console.log(`Kaggle dataset target: ${metadata.id}`);
console.log(`  package: ${packageDir} · container sha256 ${manifest.containerSha256}`);
console.log(`  command: kaggle datasets create -p ${packageDir}`);
if (!confirm) {
  console.error("refused: --confirm is required; metadata was not rewritten and nothing was uploaded");
  process.exit(1);
}
const credPresent = existsSync(join(process.env.HOME ?? "", ".kaggle", "kaggle.json"));
if (!credPresent && !(process.env.KAGGLE_USERNAME && process.env.KAGGLE_KEY)) {
  console.error("refused: no ~/.kaggle/kaggle.json and no KAGGLE_USERNAME/KAGGLE_KEY");
  process.exit(1);
}
const probe = spawnSync("kaggle", ["--version"], { encoding: "utf8" });
if (probe.error || probe.status !== 0) {
  console.error("refused: `kaggle` CLI not available on PATH (pip install kaggle)");
  process.exit(1);
}
writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`);
const upload = spawnSync("kaggle", ["datasets", "create", "-p", packageDir], { stdio: "inherit" });
if (upload.status !== 0) {
  console.error("refused: kaggle datasets create failed; no publication recorded");
  process.exit(upload.status ?? 1);
}
const receipt = {
  kind: "rarext.model-release.publication.v1",
  target: "kaggle",
  dataset: metadata.id,
  model: label,
  containerSha256: manifest.containerSha256,
  engineSha256: manifest.engineSha256,
  corpusSha256: manifest.corpusSha256,
  publishedAt: new Date().toISOString(),
  command: `kaggle datasets create -p <staged-package>`,
};
writeFileSync(join(releaseDir, "publication-kaggle.json"), `${JSON.stringify(receipt, null, 2)}\n`);
console.log(`recorded ${join(releaseDir, "publication-kaggle.json")}`);
