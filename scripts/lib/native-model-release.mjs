/**
 * Native LM release packaging.
 *
 * One canonical source (`bench/native/<label>.rnlm` + its training report)
 * produces: a GitHub model folder, a Hugging Face-ready folder, a Kaggle-ready
 * dataset folder, a network verification bundle, and the website's verifiable
 * download page. Every generated copy names the same container and engine
 * digests, and the builder refuses to package a model whose report, header or
 * corpus disagree.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DEFAULT_LABEL = "rarext-native-3";
export const MODEL_FILES = {
  engine: "rarext-native-lm-engine.js",
  infer: "infer.mjs",
  card: "README.md",
  checksums: "checksums.sha256",
  license: "LICENSE",
};

export function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isSafeLabel(label) {
  return typeof label === "string" && /^[a-z0-9][a-z0-9-]*$/.test(label);
}

/** Parse the JSON header of an RNLM container without trusting a report. */
export function parseNativeContainer(bytes) {
  if (!Buffer.isBuffer(bytes)) throw new Error("container bytes must be a Buffer");
  if (bytes.length < 12 || bytes.subarray(0, 4).toString("ascii") !== "RNLM") {
    throw new Error("not an RNLM container: missing magic");
  }
  const version = bytes.readUInt32LE(4);
  if (version !== 1) throw new Error(`unsupported RNLM version ${version}`);
  const headerLen = bytes.readUInt32LE(8);
  if (headerLen <= 0 || 12 + headerLen > bytes.length) {
    throw new Error(`invalid RNLM header length ${headerLen}`);
  }
  let header;
  try {
    header = JSON.parse(bytes.subarray(12, 12 + headerLen).toString("utf8"));
  } catch (error) {
    throw new Error(`RNLM header is not JSON: ${error instanceof Error ? error.message : error}`);
  }
  if (header?.kind !== "rarext.native-lm.v1") {
    throw new Error(`RNLM header kind is not rarext.native-lm.v1: ${String(header?.kind)}`);
  }
  return header;
}

/** Load the RAREXT engine source in a VM sandbox, exactly like the demo. */
export function loadNativeEngine(engineSource) {
  const sandbox = {
    module: { exports: {} },
    exports: {},
    TextEncoder,
    TextDecoder,
    console,
    Math,
    JSON,
  };
  vm.runInNewContext(engineSource, sandbox, { filename: MODEL_FILES.engine });
  if (!sandbox.module.exports || typeof sandbox.module.exports.run !== "function") {
    throw new Error("native engine artifact did not export run()");
  }
  return sandbox.module.exports;
}

/**
 * Load and validate the canonical artifact and every provenance claim that can
 * be recomputed locally. Throws on any disagreement; never guesses.
 */
export function loadNativeModel(options = {}) {
  const root = resolve(options.root ?? ROOT);
  const label = options.label ?? DEFAULT_LABEL;
  if (!isSafeLabel(label)) throw new Error(`unsafe model label: ${JSON.stringify(label)}`);

  const containerPath = options.containerPath ?? join(root, "bench", "native", `${label}.rnlm`);
  const reportPath = options.reportPath ?? join(root, "bench", "native", `${label}.json`);
  const corpusPath = options.corpusPath ?? join(root, "bench", "native", "corpus.txt");
  const enginePath = options.enginePath ?? join(root, "apps", "runtime", "engines", MODEL_FILES.engine);

  for (const [what, path] of [
    ["container", containerPath],
    ["training report", reportPath],
    ["corpus", corpusPath],
    ["engine", enginePath],
  ]) {
    if (!existsSync(path)) throw new Error(`missing ${what}: ${path}`);
  }

  const bytes = readFileSync(containerPath);
  const digest = sha256Hex(bytes);
  const header = parseNativeContainer(bytes);
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const corpus = readFileSync(corpusPath);
  const corpusDigest = sha256Hex(corpus);
  const engineBytes = readFileSync(enginePath);
  const engineDigest = sha256Hex(engineBytes);

  if (report.kind !== "rarext.native-lm-training.v1") {
    throw new Error(`training report kind is not rarext.native-lm-training.v1: ${String(report.kind)}`);
  }
  if (report.label !== label) {
    throw new Error(`training report label ${JSON.stringify(report.label)} does not match ${label}`);
  }
  if (header.label !== label) {
    throw new Error(`container header label ${JSON.stringify(header.label)} does not match ${label}`);
  }
  if (report.containerSha256 !== digest) {
    throw new Error(
      `container sha256 ${digest} does not match training report ${String(report.containerSha256)}`,
    );
  }
  if (report.containerBytes !== bytes.length) {
    throw new Error(
      `container bytes ${bytes.length} do not match training report ${String(report.containerBytes)}`,
    );
  }
  if (report.corpus?.sha256 !== corpusDigest || header.training?.corpusSha256 !== corpusDigest) {
    throw new Error("corpus sha256 does not match both the training report and the container header");
  }
  if (report.corpus?.bytes !== corpus.length || header.training?.corpusBytes !== corpus.length) {
    throw new Error("corpus byte length does not match both report and header");
  }
  if (report.lineage?.pretrained !== false || header.lineage?.pretrained !== false) {
    throw new Error("lineage does not declare pretrained=false");
  }
  if (report.lineage?.externalModelBytes !== 0 || header.lineage?.externalModelBytes !== 0) {
    throw new Error("lineage does not declare externalModelBytes=0");
  }
  for (const key of ["context", "dim", "hidden"]) {
    if (report.config?.[key] !== header[key]) {
      throw new Error(`architecture ${key} differs between report and container header`);
    }
  }
  if (report.config?.steps !== header.training?.steps) {
    throw new Error("training steps differ between report and container header");
  }
  if (!Number.isInteger(report.params) || report.params <= 0) {
    throw new Error("training report does not carry a positive parameter count");
  }
  if (!Number.isFinite(report.final?.heldLoss) || !Number.isFinite(report.final?.bitsPerByte)) {
    throw new Error("training report does not carry measured held-out loss");
  }

  return {
    root,
    label,
    bytes,
    digest,
    header,
    report,
    corpus,
    corpusDigest,
    engineBytes,
    engineDigest,
    containerPath,
    reportPath,
    corpusPath,
    enginePath,
    source: {
      container: `bench/native/${label}.rnlm`,
      report: `bench/native/${label}.json`,
      corpus: "bench/native/corpus.txt",
      engine: "apps/runtime/engines/rarext-native-lm-engine.js",
    },
  };
}

/** Run the model once with the shipped engine; used for the card's honest sample. */
export function inspectNativeRun(model) {
  const engine = loadNativeEngine(model.engineBytes.toString("utf8"));
  const handle = { kind: "gguf", bytes: new Uint8Array(model.bytes) };
  const info = engine.describe(handle);
  const prompt = "RAREXT is ";
  const greedy = engine.run(handle, { prompt, steps: 48, temperature: 0 });
  const replay = engine.run(handle, { prompt, steps: 48, temperature: 0 });
  if (JSON.stringify(greedy.tokens) !== JSON.stringify(replay.tokens)) {
    throw new Error("greedy run is not deterministic with the shipped engine");
  }
  if (info.lineage?.pretrained !== false || info.lineage?.externalModelBytes !== 0) {
    throw new Error("engine describe() did not preserve the lineage fields");
  }
  return {
    info,
    prompt,
    steps: 48,
    text: greedy.text,
    tokens: greedy.tokens.length,
    finishReason: greedy.finishReason,
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fnum(value, digits = 4) {
  return Number(value).toFixed(digits);
}

function cardBody(model, run, options = {}) {
  const { label, report, header, digest, engineDigest, corpusDigest, bytes, engineBytes, corpus } = model;
  const cfg = report.config;
  const repoTarget = `https://github.com/999svs999/RAREXT-protocol/tree/main/models/${label}`;
  const siteTarget = "https://rarext.com/mirror/models.html";
  return `# ${label} — a language model RAREXT trained from scratch

RAREXT's own language model. The weights begin as a seeded
xorshift32 draw and are moved only by gradients computed from RAREXT's own
frozen corpus; the container declares \`pretrained=false\` and
\`externalModelBytes=0\`. There is no downloaded checkpoint, no third-party
tokenizer, no framework, and no network call in the training path.

This is a small model. It is published as a reproducible artifact and an honest
baseline, not as a frontier model.

## Model facts

| field | value |
| --- | --- |
| canonical model | \`${label}\` |
| architecture | \`${header.architecture}\` (byte-context MLP, tanh) |
| parameters | ${report.params.toLocaleString("en-US")} |
| context / dim / hidden | ${cfg.context} / ${cfg.dim} / ${cfg.hidden} |
| vocabulary | ${cfg.vocab} bytes (UTF-8; no borrowed tokenizer) |
| training steps / batch | ${cfg.steps.toLocaleString("en-US")} / ${cfg.batch} |
| learning rate / seed | ${cfg.lr} / ${cfg.seed} |
| training wall time | ${report.final.seconds} s on the recorded host |
| container size | ${bytes.length.toLocaleString("en-US")} bytes |
| container sha256 | \`${digest}\` |
| training report kind | \`${report.kind}\` |
| engine artifact | \`${MODEL_FILES.engine}\` · ${engineBytes.length.toLocaleString("en-US")} bytes · \`${engineDigest}\` |
| corpus | \`bench/native/corpus.txt\` · ${corpus.length.toLocaleString("en-US")} bytes · \`${corpusDigest}\` |

## What was measured

**Language-modeling loss** (reported separately from certification):

- held-out loss: **${fnum(report.final.heldLoss)} nats/byte**
- held-out bits/byte: **${fnum(report.final.bitsPerByte)} bits/byte**
- holdout: the final 8% of the frozen corpus; training never updates on it.
- initial/final sample record: \`report.history\` in \`${label}.json\`.

**Lineage:**

- initialization: ${report.lineage.initialization}
- corpus: ${report.lineage.corpus}
- trainer: ${report.lineage.trainedBy}
- \`pretrained: ${report.lineage.pretrained}\` · \`externalModelBytes: ${report.lineage.externalModelBytes}\`

**Deterministic engine run** (the shipped artifact, greedy, 48 steps from
${JSON.stringify(run.prompt)}):

\`\`\`text
${run.text}
\`\`\`

Raw output is not instruction-following, is not fact-checked, and is not a
chat answer. Read the sample as a byte-level language model's local fluency,
not as reasoning.

## Certification, stated separately

No \`training-run\`, \`transformer-training-run\`, or
\`stacked-transformer-training-run\` certificate is attached to this model.
Those certificate shapes commit their own fixed generators, datasets and
architectures; none of them certifies arbitrary training or this model's task
quality. The evidence for this artifact is its container digest, training
report, frozen corpus digest, deterministic engine replay and reproducible
training command.

## Reproduce and run

The corpus snapshot is frozen. Same corpus, seed and config produce the same
container bytes.

\`\`\`sh
node scripts/train-native-lm.mjs \\
  --steps ${cfg.steps} --batch ${cfg.batch} --lr ${cfg.lr} \\
  --context ${cfg.context} --dim ${cfg.dim} --hidden ${cfg.hidden} \\
  --seed ${cfg.seed} --label ${label}
\`\`\`

Run the packaged model with RAREXT's own engine artifact (no dependencies):

\`\`\`sh
node ${MODEL_FILES.infer} "RAREXT is " 48
\`\`\`

The weights are a custom \`rarext.native-lm.v1\` container, not a Transformers
checkpoint with a third-party architecture config. Use the bundled
\`infer.mjs\` (or the RAREXT engine) rather than \`AutoModel\` loaders.

Or use the repository's full check:

\`\`\`sh
npm run demo:native -- models/${label}/${label}.rnlm
\`\`\`

## Distribution

| surface | prepared path | live state |
| --- | --- | --- |
| RAREXT GitHub repository | \`models/${label}/\` | canonical source in the tree; push is operator-gated |
| RAREXT website / mirror | \`apps/web/public/models.html\` + mirror copies | staged with pinned SHA-256 verification; deploy is operator-gated |
| Hugging Face | \`release/${label}/huggingface/\` | upload package generated; not live until an operator uploads with credentials |
| Kaggle | \`release/${label}/kaggle/\` | dataset package generated; not live until an operator uploads with credentials |
| RAREXT network | \`release/${label}/network/bundle.json\` | weights + engine verified as RAREXT shards by \`npm run demo:our-ai-web4\`; public network pin is operator-gated |

Links: [RAREXT GitHub model folder](${repoTarget}) ·
[website model page](${siteTarget}) ·
[source repository](https://github.com/999svs999/RAREXT-protocol).

## Honest limits

- **Small:** ${report.params.toLocaleString("en-US")} parameters at
  ${fnum(report.final.bitsPerByte, 3)} bits/byte. This is not frontier scale,
  not a chat model, and not a general task solver.
- **No GPU or external-data claim:** trained on CPU in pure JavaScript on
  RAREXT's own corpus snapshot.
- **Custom container, not a Transformers model:** the artifact is a
  \`rarext.native-lm.v1\` \`RNLM\` file loaded by the bundled \`infer.mjs\` or the
  RAREXT engine; there is no Hugging Face \`AutoModel\` compatibility claim.
- **No accuracy overclaim:** held-out bits/byte measures next-byte prediction on
  this corpus only. No instruction-following, reasoning, safety or benchmark
  accuracy is claimed.
- **No fabricated publication:** the Hugging Face, Kaggle, website deploy and
  public network pin lines above turn live only when an operator publishes them
  with credentials and records the resulting receipt.
${options.hf ? "\n---\n\n## Citation\n\nIf you use this checkpoint, cite RAREXT and include the container sha256 above so\nresults can be tied to the exact bytes.\n" : ""}`;
}

export function renderModelCard(model, run) {
  const frontmatter = `---
license: apache-2.0
language:
  - en
tags:
  - rarext
  - native-lm
  - byte-level
  - trained-from-scratch
  - verifiable-ai
library_name: rarext-native-lm
---

`;
  return frontmatter + cardBody(model, run, { hf: true });
}

export function renderRepoReadme(model, run) {
  return cardBody(model, run, { hf: false });
}

export function renderInferScript(label) {
  if (!isSafeLabel(label)) throw new Error("unsafe label");
  return `#!/usr/bin/env node
// Run ${label} with the packaged RAREXT native engine. No dependencies, no network.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const sandbox = {
  module: { exports: {} },
  exports: {},
  TextEncoder,
  TextDecoder,
  console,
  Math,
  JSON,
};
vm.runInNewContext(
  readFileSync(join(here, "${MODEL_FILES.engine}"), "utf8"),
  sandbox,
  { filename: "${MODEL_FILES.engine}" },
);
const engine = sandbox.module.exports;
const bytes = readFileSync(join(here, "${label}.rnlm"));
const handle = { kind: "gguf", bytes: new Uint8Array(bytes) };
const prompt = process.argv[2] ?? "RAREXT is ";
const steps = Number(process.argv[3] ?? 48);
const temperature = Number(process.argv[4] ?? 0);
const output = engine.run(handle, { prompt, steps, temperature });
console.log(JSON.stringify({
  model: "${label}",
  prompt,
  steps,
  temperature,
  tokens: output.tokens,
  text: output.text,
  finishReason: output.finishReason,
}, null, 2));
`;
}

export function renderKaggleMetadata(model, owner = "your-kaggle-username") {
  if (!isSafeLabel(owner)) throw new Error("kaggle owner must be a simple username");
  return `${JSON.stringify(
    {
      title: `RAREXT ${model.label} (native model trained from scratch)`,
      id: `${owner}/${model.label}`,
      licenses: [{ name: "Apache-2.0" }],
    },
    null,
    2,
  )}\n`;
}

export function renderNetworkBundle(model) {
  return `${JSON.stringify(
    {
      kind: "rarext.model-release.network-plan.v1",
      model: {
        label: model.label,
        container: `${model.label}.rnlm`,
        sha256: model.digest,
        bytes: model.bytes.length,
        parameters: model.report.params,
        heldLossNatsPerByte: model.report.final.heldLoss,
        heldBitsPerByte: model.report.final.bitsPerByte,
      },
      engine: {
        artifact: MODEL_FILES.engine,
        sha256: model.engineDigest,
        bytes: model.engineBytes.length,
      },
      corpus: {
        bytes: model.corpus.length,
        sha256: model.corpusDigest,
      },
      verify: "npm run demo:our-ai-web4",
      publication: {
        publicNetworkPin: "operator-gated: run after credentials and node availability are provided",
        claimedLive: false,
      },
    },
    null,
    2,
  )}\n`;
}

/** Website download page with in-browser SHA-256 verification. */
export function renderModelPage(model) {
  const { label, digest, report, bytes, corpusDigest, engineDigest } = model;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(label)} — RAREXT's own model</title>
    <link rel="stylesheet" href="./styles.css" />
    <link rel="icon" href="./favicon.svg" />
  </head>
  <body>
    <main>
      <p class="eyebrow">Open model · trained by RAREXT</p>
      <h1>${escapeHtml(label)} — a model RAREXT trained from scratch</h1>
      <p>
        A byte-level language model grown from a seeded initialization on RAREXT's frozen own
        corpus. No pretrained checkpoint, no borrowed tokenizer, no framework and no network
        call in training. Download and verify the weights here, or run the model in this tab
        with RAREXT's engine.
      </p>

      <div class="cards three">
        <a class="card" href="./${label}.rnlm" download>
          <h3>Download weights</h3>
          <p><code>${label}.rnlm</code> · ${bytes.length.toLocaleString("en-US")} bytes</p>
        </a>
        <a class="card" href="./${label}.json" download>
          <h3>Training report</h3>
          <p>JSON receipt · held loss ${fnum(report.final.heldLoss)} nats/byte</p>
        </a>
        <a class="card" href="https://github.com/999svs999/RAREXT-protocol/tree/main/models/${label}">
          <h3>Source &amp; model card</h3>
          <p>GitHub · training code, checksums and honest limits</p>
        </a>
      </div>

      <h2>Verify the bytes here</h2>
      <p>
        This page fetches the weights beside it and computes SHA-256 with your browser's
        <code>crypto.subtle</code>. It compares the result with the pinned digest below.
      </p>
      <pre>pinned sha256 ${escapeHtml(digest)}</pre>
      <button id="verify-model" type="button">Download and verify ${escapeHtml(label)}</button>
      <p id="model-verdict" role="status">Not checked yet.</p>
      <details>
        <summary>Provenance and limits</summary>
        <ul>
          <li>Parameters: ${report.params.toLocaleString("en-US")} (${escapeHtml(report.config.context)}-byte context, dim ${report.config.dim}, hidden ${report.config.hidden})</li>
          <li>Training: ${report.config.steps.toLocaleString("en-US")} steps on RAREXT's corpus · sha256 <code>${escapeHtml(corpusDigest)}</code></li>
          <li>Engine artifact: <code>${MODEL_FILES.engine}</code> · sha256 <code>${escapeHtml(engineDigest)}</code></li>
          <li>Lineage: <code>pretrained=false</code>, <code>externalModelBytes=0</code></li>
          <li>Held-out loss: ${fnum(report.final.heldLoss)} nats/byte · ${fnum(report.final.bitsPerByte)} bits/byte</li>
          <li>No <code>training-run</code> / transformer training certificate is attached; those shapes certify their own fixed workloads and are reported separately from model loss.</li>
          <li>Small and not frontier: no instruction-following, reasoning, safety or benchmark accuracy is claimed.</li>
        </ul>
      </details>

      <h2>Run the model here</h2>
      <p>
        This page fetches the weights, the training report and the RAREXT native engine artifact
        (<code>${MODEL_FILES.engine}</code>), checks all three pinned SHA-256 digests in this
        tab, then executes the model locally. Nothing is uploaded or sent anywhere.
      </p>
      <form id="run-form" onsubmit="return false">
        <label>Prompt <input id="run-prompt" type="text" value="RAREXT is " /></label>
        <label>Steps <input id="run-steps" type="number" min="1" max="256" step="1" value="48" /></label>
        <button id="run-model" type="button">Run ${escapeHtml(label)} here</button>
      </form>
      <pre id="run-output" aria-label="model output"></pre>
      <p id="run-verdict" role="status">Not run yet.</p>
      <p id="run-meta" class="hint"></p>

      <h2>Run it locally</h2>
      <pre>node ${MODEL_FILES.infer} "RAREXT is " 48</pre>
      <p>
        This is a custom <code>rarext.native-lm.v1</code> <code>RNLM</code> container loaded by
        the bundled <code>${MODEL_FILES.infer}</code> or the RAREXT engine, not a Transformers
        checkpoint.
      </p>
      <p>
        The page pins the same model published in the repository and staged for Hugging Face,
        Kaggle and the RAREXT network. External uploads are operator-gated; the digest is the
        identity wherever the bytes are copied.
      </p>

      <p>
        <a href="./entangled.html">Entangled workbench</a> ·
        <a href="./index.html">Workbench</a> ·
        <a href="https://github.com/999svs999/RAREXT-protocol/blob/main/docs/NATIVE-MODEL.md">Native model documentation</a>
      </p>
    </main>

    <script src="./${MODEL_FILES.engine}"></script>
    <script>
      const PINNED = ${JSON.stringify(digest)};
      const LABEL = ${JSON.stringify(label)};
      const ENGINE_FILE = ${JSON.stringify(MODEL_FILES.engine)};
      const REPORT_PINNED = ${JSON.stringify(digest)};
      const ENGINE_PINNED = ${JSON.stringify(engineDigest)};
      const verdict = document.getElementById("model-verdict");
      const runVerdict = document.getElementById("run-verdict");
      const runOutput = document.getElementById("run-output");
      const runMeta = document.getElementById("run-meta");
      const hex = (buffer) =>
        [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

      document.getElementById("verify-model").addEventListener("click", async () => {
        verdict.textContent = "Fetching and hashing " + LABEL + ".rnlm …";
        try {
          const [weightsRes, reportRes] = await Promise.all([
            fetch("./" + LABEL + ".rnlm", { cache: "no-store" }),
            fetch("./" + LABEL + ".json", { cache: "no-store" }),
          ]);
          if (!weightsRes.ok) throw new Error("weights HTTP " + weightsRes.status);
          if (!reportRes.ok) throw new Error("report HTTP " + reportRes.status);
          const weights = await weightsRes.arrayBuffer();
          const report = await reportRes.json();
          const digest = hex(await crypto.subtle.digest("SHA-256", weights));
          const reportOk = report.containerSha256 === REPORT_PINNED;
          const weightsOk = digest === PINNED;
          verdict.textContent = weightsOk
            ? (reportOk
                ? "VERIFIED — " + weights.byteLength + " bytes match the pinned SHA-256 and the training report agrees."
                : "WEIGHTS MATCH but the training report disagrees with the pinned container digest.")
            : "MISMATCH — got " + digest + ", expected " + PINNED + ". Do not use these bytes.";
          verdict.dataset.verdict = weightsOk && reportOk ? "verified" : "refused";
        } catch (error) {
          verdict.textContent = "Could not verify: " + (error && error.message ? error.message : error);
          verdict.dataset.verdict = "error";
        }
      });

      document.getElementById("run-model").addEventListener("click", async () => {
        const prompt = document.getElementById("run-prompt").value;
        const steps = Number(document.getElementById("run-steps").value);
        runVerdict.textContent = "Fetching, verifying and running " + LABEL + " in this tab …";
        runVerdict.dataset.verdict = "pending";
        runOutput.textContent = "";
        runMeta.textContent = "";
        try {
          if (!Number.isInteger(steps) || steps < 1 || steps > 256) {
            throw new Error("steps must be an integer from 1 to 256");
          }
          const [weightsRes, reportRes, engineRes] = await Promise.all([
            fetch("./" + LABEL + ".rnlm", { cache: "no-store" }),
            fetch("./" + LABEL + ".json", { cache: "no-store" }),
            fetch("./" + ENGINE_FILE, { cache: "no-store" }),
          ]);
          if (!weightsRes.ok) throw new Error("weights HTTP " + weightsRes.status);
          if (!reportRes.ok) throw new Error("report HTTP " + reportRes.status);
          if (!engineRes.ok) throw new Error("engine HTTP " + engineRes.status);
          const weights = await weightsRes.arrayBuffer();
          const report = await reportRes.json();
          const engineBytes = await engineRes.arrayBuffer();
          const weightsDigest = hex(await crypto.subtle.digest("SHA-256", weights));
          const engineDigest = hex(await crypto.subtle.digest("SHA-256", engineBytes));
          if (weightsDigest !== PINNED) {
            throw new Error("weights sha256 " + weightsDigest + " does not match pinned " + PINNED);
          }
          if (report.containerSha256 !== REPORT_PINNED) {
            throw new Error("training report containerSha256 does not match the pinned digest");
          }
          if (engineDigest !== ENGINE_PINNED) {
            throw new Error("engine sha256 " + engineDigest + " does not match pinned " + ENGINE_PINNED);
          }
          const engine = globalThis.RAREXT_NATIVE_LM;
          if (!engine || typeof engine.run !== "function" || typeof engine.describe !== "function") {
            throw new Error("native engine artifact did not expose RAREXT_NATIVE_LM");
          }
          const handle = { kind: "gguf", bytes: new Uint8Array(weights) };
          const info = engine.describe(handle);
          const run = engine.run(handle, { prompt: prompt, steps: steps, temperature: 0 });
          const replay = engine.run(handle, { prompt: prompt, steps: steps, temperature: 0 });
          if (JSON.stringify(run.tokens) !== JSON.stringify(replay.tokens)) {
            throw new Error("greedy replay did not reproduce the same tokens");
          }
          runOutput.textContent = run.text;
          runMeta.textContent =
            info.parameters.toLocaleString() + " parameters · " + run.tokens.length +
            " tokens · finish=" + run.finishReason + " · pretrained=" + info.lineage.pretrained +
            " · externalModelBytes=" + info.lineage.externalModelBytes;
          runVerdict.textContent =
            "RAN — verified " + weights.byteLength.toLocaleString() +
            " weight bytes and the engine in this tab; the greedy output above is deterministic.";
          runVerdict.dataset.verdict = "verified";
        } catch (error) {
          runOutput.textContent = "";
          runMeta.textContent = "";
          runVerdict.textContent = "REFUSED — " + (error && error.message ? error.message : error);
          runVerdict.dataset.verdict = "refused";
        }
      });
    </script>
  </body>
</html>
`;
}

function writeFile(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

function checksumsFor(files) {
  return [...files.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, bytes]) => `${sha256Hex(bytes)}  ${name}`)
    .join("\n") + "\n";
}

/**
 * Build all staged distribution folders for a validated native model.
 * `outDir` defaults to `<root>/release/<label>` (git-ignored).
 */
export function buildModelRelease(options = {}) {
  const model = options.model ?? loadNativeModel(options);
  const run = options.run ?? inspectNativeRun(model);
  const root = resolve(options.root ?? model.root);
  const outDir = resolve(options.outDir ?? join(root, "release", model.label));
  const kaggleOwner = options.kaggleOwner ?? "your-kaggle-username";
  const repoReadme = renderRepoReadme(model, run);
  const hfReadme = renderModelCard(model, run);
  const infer = renderInferScript(model.label);
  const license = existsSync(join(root, "LICENSE"))
    ? readFileSync(join(root, "LICENSE"))
    : Buffer.from("Apache-2.0\n");

  rmSync(outDir, { recursive: true, force: true });

  const commonModelFiles = new Map([
    [`${model.label}.rnlm`, model.bytes],
    [`${model.label}.json`, readFileSync(model.reportPath)],
    ["corpus.txt", model.corpus],
    [MODEL_FILES.engine, model.engineBytes],
    [MODEL_FILES.infer, Buffer.from(infer)],
    [MODEL_FILES.license, license],
  ]);
  const checksums = checksumsFor(commonModelFiles);

  // Root README + checksums
  writeFile(join(outDir, MODEL_FILES.card), repoReadme);
  writeFile(join(outDir, MODEL_FILES.checksums), checksums);

  // GitHub / repo-shaped model directory (canonical home is models/<label>/)
  for (const [name, bytes] of commonModelFiles) {
    writeFile(join(outDir, "github", name), bytes);
  }
  writeFile(join(outDir, "github", MODEL_FILES.card), repoReadme);
  writeFile(join(outDir, "github", MODEL_FILES.checksums), checksums);

  // Hugging Face-ready model repository
  for (const [name, bytes] of commonModelFiles) {
    writeFile(join(outDir, "huggingface", name), bytes);
  }
  writeFile(join(outDir, "huggingface", MODEL_FILES.card), hfReadme);
  writeFile(join(outDir, "huggingface", MODEL_FILES.checksums), checksums);

  // Kaggle-ready dataset directory
  for (const [name, bytes] of commonModelFiles) {
    writeFile(join(outDir, "kaggle", name), bytes);
  }
  writeFile(join(outDir, "kaggle", MODEL_FILES.card), repoReadme);
  writeFile(join(outDir, "kaggle", MODEL_FILES.checksums), checksums);
  writeFile(
    join(outDir, "kaggle", "dataset-metadata.json"),
    renderKaggleMetadata(model, kaggleOwner),
  );
  // Include the trainer source so the dataset is reproducible from its own files.
  const trainerPath = join(root, "scripts", "train-native-lm.mjs");
  if (existsSync(trainerPath)) {
    writeFile(join(outDir, "kaggle", "train-native-lm.mjs"), readFileSync(trainerPath));
  }

  // Network verification bundle
  writeFile(join(outDir, "network", "bundle.json"), renderNetworkBundle(model));

  const manifest = {
    kind: "rarext.model-release.v1",
    label: model.label,
    containerSha256: model.digest,
    containerBytes: model.bytes.length,
    engineSha256: model.engineDigest,
    corpusSha256: model.corpusDigest,
    parameters: model.report.params,
    heldLossNatsPerByte: model.report.final.heldLoss,
    heldBitsPerByte: model.report.final.bitsPerByte,
    generated: {
      root: outDir,
      github: true,
      huggingface: true,
      kaggle: true,
      network: true,
    },
    externalPublication: "operator-gated",
  };
  writeFile(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  return { model, run, outDir, manifest };
}

/**
 * Write the canonical GitHub model folder, the website copies and mirror copies.
 * Refuses if a target exists with different bytes? No: overwrites from the
 * validated model, then the caller's gates verify byte identity.
 */
export function installModelArtifacts(options = {}) {
  const model = options.model ?? loadNativeModel(options);
  const run = options.run ?? inspectNativeRun(model);
  const root = resolve(options.root ?? model.root);
  const repoDir = join(root, "models", model.label);
  const publicDir = join(root, "apps", "web", "public");
  const mirrorDir = join(root, "site", "registry", "mirror");
  const license = existsSync(join(root, "LICENSE"))
    ? readFileSync(join(root, "LICENSE"))
    : Buffer.from("Apache-2.0\n");
  const infer = renderInferScript(model.label);
  const page = renderModelPage(model);
  const readme = renderRepoReadme(model, run);

  const repoFiles = new Map([
    [`${model.label}.rnlm`, model.bytes],
    [`${model.label}.json`, readFileSync(model.reportPath)],
    [MODEL_FILES.engine, model.engineBytes],
    [MODEL_FILES.infer, Buffer.from(infer)],
    [MODEL_FILES.license, license],
    [MODEL_FILES.card, Buffer.from(readme)],
  ]);
  const checksums = checksumsFor(
    new Map([...repoFiles].filter(([name]) => !["README.md", MODEL_FILES.checksums].includes(name))),
  );
  repoFiles.set(MODEL_FILES.checksums, Buffer.from(checksums));
  for (const [name, bytes] of repoFiles) writeFile(join(repoDir, name), bytes);

  const siteFiles = new Map([
    [`${model.label}.rnlm`, model.bytes],
    [`${model.label}.json`, readFileSync(model.reportPath)],
    [MODEL_FILES.engine, model.engineBytes],
    ["models.html", Buffer.from(page)],
  ]);
  for (const [name, bytes] of siteFiles) {
    writeFile(join(publicDir, name), bytes);
    writeFile(join(mirrorDir, name), bytes);
  }

  return {
    model,
    run,
    repoDir,
    repoFiles: [...repoFiles.keys()],
    siteFiles: [...siteFiles.keys()],
    pageSha256: sha256Hex(Buffer.from(page)),
  };
}
