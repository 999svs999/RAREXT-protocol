import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  buildModelRelease,
  inspectNativeRun,
  loadNativeModel,
  renderModelPage,
  renderNetworkBundle,
  renderRepoReadme,
} from "../../../scripts/lib/native-model-release.mjs";

/**
 * RAREXT's own published model. These tests hold the release pipeline to the
 * same standard as the model itself: digests are recomputed, copies are
 * byte-identical, provenance is not asserted without matching bytes, and an
 * external upload cannot happen without both --confirm and credentials.
 */
const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const LABEL = "rarext-native-3";
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

test("native-2 validates its report, corpus, lineage and deterministic engine run", () => {
  const model = loadNativeModel({ root: REPO, label: LABEL });
  assert.equal(model.label, LABEL);
  assert.equal(model.report.kind, "rarext.native-lm-training.v1");
  assert.equal(model.header.kind, "rarext.native-lm.v1");
  assert.equal(model.report.lineage.pretrained, false);
  assert.equal(model.report.lineage.externalModelBytes, 0);
  assert.equal(model.report.containerSha256, sha(model.bytes));
  assert.equal(model.report.corpus.sha256, sha(model.corpus));
  assert.equal(model.header.training.corpusSha256, sha(model.corpus));
  assert.ok(model.report.config.steps > 18000, "new run is longer than rarext-native-2");
  assert.ok(model.report.final.heldLoss < 1.9867, "new run improves held-out loss over rarext-native-2");

  const run = inspectNativeRun(model);
  assert.equal(run.finishReason, "length");
  assert.ok(run.text.length > 0, "the model emits a deterministic sample");
  assert.equal(run.info.lineage.pretrained, false);
  assert.equal(run.info.lineage.externalModelBytes, 0);
});

test("a tampered container or mismatched corpus is refused, never packaged", () => {
  const source = loadNativeModel({ root: REPO, label: LABEL });
  const tmp = mkdtempSync(join(tmpdir(), "rarext-native-tamper-"));
  try {
    const modelCopy = join(tmp, `${LABEL}.rnlm`);
    copyFileSync(source.containerPath, modelCopy);
    const bytes = readFileSync(modelCopy);
    bytes[Math.floor(bytes.length / 2)] ^= 0x01;
    writeFileSync(modelCopy, bytes);
    assert.throws(
      () =>
        loadNativeModel({
          root: REPO,
          label: LABEL,
          containerPath: modelCopy,
          reportPath: source.reportPath,
          corpusPath: source.corpusPath,
          enginePath: source.enginePath,
        }),
      /does not match training report/,
      "a one-bit change breaks validation",
    );

    const corpusCopy = join(tmp, "corpus.txt");
    copyFileSync(source.corpusPath, corpusCopy);
    const corpus = readFileSync(corpusCopy);
    corpus[0] ^= 0x01;
    writeFileSync(corpusCopy, corpus);
    assert.throws(
      () =>
        loadNativeModel({
          root: REPO,
          label: LABEL,
          containerPath: source.containerPath,
          reportPath: source.reportPath,
          corpusPath: corpusCopy,
          enginePath: source.enginePath,
        }),
      /corpus sha256/,
      "a changed corpus breaks validation",
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("GitHub, HF, Kaggle, network and website copies are byte-identical and checksummed", () => {
  const model = loadNativeModel({ root: REPO, label: LABEL });
  const repoReadme = readFileSync(join(REPO, "models", LABEL, "README.md"), "utf8");
  assert.equal(repoReadme, renderRepoReadme(model, inspectNativeRun(model)));
  assert.match(repoReadme, /not as a frontier model/);
  assert.match(repoReadme, /No `training-run`/);
  assert.doesNotMatch(repoReadme, /best AI in the world/i);

  const canonical = readFileSync(join(REPO, "models", LABEL, `${LABEL}.rnlm`));
  assert.deepEqual(canonical, model.bytes);
  assert.deepEqual(readFileSync(join(REPO, "bench", "native", `${LABEL}.rnlm`)), model.bytes);
  assert.deepEqual(readFileSync(join(REPO, "apps", "web", "public", `${LABEL}.rnlm`)), model.bytes);
  assert.deepEqual(readFileSync(join(REPO, "site", "registry", "mirror", `${LABEL}.rnlm`)), model.bytes);
  assert.deepEqual(
    readFileSync(join(REPO, "apps", "web", "public", `${LABEL}.json`)),
    readFileSync(join(REPO, "models", LABEL, `${LABEL}.json`)),
  );
  assert.deepEqual(
    readFileSync(join(REPO, "models", LABEL, "rarext-native-lm-engine.js")),
    readFileSync(join(REPO, "apps", "runtime", "engines", "rarext-native-lm-engine.js")),
  );

  const sitePage = readFileSync(join(REPO, "apps", "web", "public", "models.html"), "utf8");
  assert.equal(sitePage, readFileSync(join(REPO, "site", "registry", "mirror", "models.html"), "utf8"));
  assert.equal(sitePage, renderModelPage(model));
  assert.match(sitePage, new RegExp(model.digest));
  assert.match(sitePage, new RegExp(model.engineDigest));
  assert.match(sitePage, /crypto\.subtle\.digest/);
  assert.match(sitePage, /dataset\.verdict/);
  assert.match(sitePage, /pretrained=false/);
  assert.match(sitePage, /not frontier/);
  assert.match(sitePage, /src="\.\/rarext-native-lm-engine\.js"/);
  assert.match(sitePage, /RAREXT_NATIVE_LM/);
  assert.match(sitePage, /engine\.run\(handle/);
  assert.match(sitePage, /Run rarext-native-3 here/);
  assert.deepEqual(
    readFileSync(join(REPO, "apps", "web", "public", "rarext-native-lm-engine.js")),
    model.engineBytes,
  );
  assert.deepEqual(
    readFileSync(join(REPO, "site", "registry", "mirror", "rarext-native-lm-engine.js")),
    model.engineBytes,
  );

  const bundle = JSON.parse(renderNetworkBundle(model)) as {
    model: { sha256: string };
    engine: { sha256: string };
    publication: { claimedLive: boolean };
  };
  assert.equal(bundle.model.sha256, model.digest);
  assert.equal(bundle.engine.sha256, model.engineDigest);
  assert.equal(bundle.publication.claimedLive, false);
});

test("the standalone package decodes through its own engine and the builder is reproducible", () => {
  const model = loadNativeModel({ root: REPO, label: LABEL });
  const run = inspectNativeRun(model);
  const outDir = mkdtempSync(join(tmpdir(), "rarext-native-release-"));
  try {
    const built = buildModelRelease({ model, run, outDir, kaggleOwner: "test-owner" });
    assert.equal(built.manifest.containerSha256, model.digest);

    const hfReadme = readFileSync(join(outDir, "huggingface", "README.md"), "utf8");
    assert.equal(hfReadme.startsWith("---\nlicense: apache-2.0\n"), true);
    assert.match(hfReadme, new RegExp(model.digest));
    assert.match(hfReadme, /not as a frontier model/);
    assert.match(hfReadme, /No `training-run`/);
    assert.doesNotMatch(hfReadme, /best AI in the world/i);

    const hfInfer = join(outDir, "huggingface", "infer.mjs");
    const stdout = execFileSync(process.execPath, [hfInfer, "RAREXT is ", "8"], {
      encoding: "utf8",
    });
    const decoded = JSON.parse(stdout) as { model: string; text: string; tokens: number[] };
    assert.equal(decoded.model, LABEL);
    assert.equal(decoded.tokens.length, 8);
    assert.equal(decoded.text.length > 0, true);

    for (const target of ["huggingface", "kaggle", "github"]) {
      assert.deepEqual(readFileSync(join(outDir, target, `${LABEL}.rnlm`)), model.bytes);
      assert.equal(existsSync(join(outDir, target, "checksums.sha256")), true);
    }
    const metadata = JSON.parse(readFileSync(join(outDir, "kaggle", "dataset-metadata.json"), "utf8")) as {
      id: string;
      licenses: { name: string }[];
    };
    assert.equal(metadata.id, `test-owner/${LABEL}`);
    assert.deepEqual(metadata.licenses, [{ name: "Apache-2.0" }]);
    assert.equal(existsSync(join(outDir, "network", "bundle.json")), true);

    const checksums = readFileSync(join(outDir, "huggingface", "checksums.sha256"), "utf8");
    for (const line of checksums.trim().split("\n")) {
      const [digest, name] = line.split(/\s+/);
      assert.equal(sha(readFileSync(join(outDir, "huggingface", name))), digest, name);
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test("external publication refuses without --confirm and never writes a receipt", () => {
  const script = join(REPO, "scripts", "publish-model-release.mjs");
  const model = loadNativeModel({ root: REPO, label: LABEL });
  const releaseDir = mkdtempSync(join(tmpdir(), "rarext-native-publish-gate-"));
  try {
    buildModelRelease({ model, run: inspectNativeRun(model), outDir: releaseDir });
    const result = spawnSync(
      process.execPath,
      [
        script,
        "--target",
        "huggingface",
        "--repo",
        "example/rarext-native",
        "--model",
        LABEL,
        "--release",
        releaseDir,
      ],
      { encoding: "utf8", env: { ...process.env, HF_TOKEN: "", HUGGING_FACE_HUB_TOKEN: "" } },
    );
    assert.notEqual(result.status, 0, "must refuse without --confirm");
    assert.match(result.stderr, /--confirm is required/);
    assert.equal(
      existsSync(join(releaseDir, "publication-huggingface.json")),
      false,
      "no fabricated publication receipt",
    );

    const bad = spawnSync(
      process.execPath,
      [script, "--target", "github", "--confirm", "--release", releaseDir],
      { encoding: "utf8" },
    );
    assert.notEqual(bad.status, 0, "unsupported targets are refused");
  } finally {
    rmSync(releaseDir, { recursive: true, force: true });
  }
});
