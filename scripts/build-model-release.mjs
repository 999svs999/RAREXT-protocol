#!/usr/bin/env node
/**
 * build-model-release.mjs — validate and stage RAREXT's own native model.
 *
 * Recomputes the container/report/corpus digests, rejects any mismatch, then
 * writes:
 *   - release/<label>/                 root card + checksums + manifest
 *   - release/<label>/huggingface/     HF model repo layout
 *   - release/<label>/kaggle/          Kaggle dataset layout + metadata
 *   - release/<label>/github/          GitHub model-folder layout
 *   - release/<label>/network/         RAREXT network verification bundle
 *
 * Optional local installs (still no network):
 *   --install-repo   write models/<label>/ in this repository
 *   --install-site   write the model page + artifact into apps/web/public and
 *                    site/registry/mirror (deployment remains operator-gated)
 *
 * External upload is NOT performed here. Use publish-model-release.mjs with
 * credentials and --confirm for Hugging Face / Kaggle.
 *
 *   node scripts/build-model-release.mjs --model rarext-native-2
 *   node scripts/build-model-release.mjs --model rarext-native-2 --install-repo --install-site
 */
import {
  DEFAULT_LABEL,
  buildModelRelease,
  inspectNativeRun,
  installModelArtifacts,
  loadNativeModel,
} from "./lib/native-model-release.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};

if (flag("help")) {
  console.log(
    "usage: node scripts/build-model-release.mjs [--model LABEL] [--out DIR] [--kaggle-owner USER] [--install-repo] [--install-site]",
  );
  process.exit(0);
}

const label = arg("model", DEFAULT_LABEL);
const kaggleOwner = arg("kaggle-owner", "your-kaggle-username");
const outDir = arg("out", undefined);

try {
  const model = loadNativeModel({ label });
  const run = inspectNativeRun(model);
  console.log(`validated ${label}`);
  console.log(`  container ${model.bytes.length.toLocaleString("en-US")} bytes · sha256 ${model.digest}`);
  console.log(`  corpus    ${model.corpus.length.toLocaleString("en-US")} bytes · sha256 ${model.corpusDigest}`);
  console.log(
    `  model     ${model.report.params.toLocaleString("en-US")} params · ${model.report.config.steps} steps · ` +
      `held ${model.report.final.heldLoss} nats/byte · ${model.report.final.bitsPerByte} bits/byte`,
  );
  console.log(
    `  engine    ${model.engineBytes.length.toLocaleString("en-US")} bytes · sha256 ${model.engineDigest}`,
  );
  console.log(
    `  greedy    deterministic ${run.tokens}-token run through the packaged engine · finish=${run.finishReason}`,
  );

  if (flag("install-repo") || flag("install-site")) {
    const installed = installModelArtifacts({ model, run });
    if (flag("install-repo")) {
      console.log(`installed GitHub model folder models/${label}/ (${installed.repoFiles.length} files)`);
    }
    if (flag("install-site")) {
      console.log(
        `installed website page + artifacts (${installed.siteFiles.length} files) · page sha256 ${installed.pageSha256}`,
      );
    }
  }

  const built = buildModelRelease({ model, run, outDir, kaggleOwner });
  console.log(`staged release at ${built.outDir}`);
  console.log("  huggingface/  model, config-free README card, checksums, standalone infer.mjs");
  console.log("  kaggle/       dataset, metadata, trainer copy, README card, checksums");
  console.log("  github/       release-shaped copy of the repo model folder");
  console.log("  network/      bundle.json for RAREXT network verification");
  console.log("external publication: operator-gated (no uploads performed)");
} catch (error) {
  console.error(`refused: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
