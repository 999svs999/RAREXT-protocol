import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, "..");
const repo = join(here, "..", "..", "..");
const pageHtmlPath = join(webRoot, "public", "entangled.html");
const pageHtml = readFileSync(pageHtmlPath, "utf8");
const mirrorHtml = readFileSync(
  join(repo, "site", "registry", "mirror", "entangled.html"),
  "utf8",
);

const page = await import(
  pathToFileURL(join(webRoot, "public", "entangled.js")).href
);

// The glassbox panel runs against the same digest-pinned artifacts the page
// loads; load them once for the file.
const engineSource = readFileSync(join(webRoot, "public", "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(
  readFileSync(join(webRoot, "public", "rarext-entangled-chi48.gguf")),
);
const loaded = await page.loadEntangledModel({ engineSource, weightsBytes });

const PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const hex64 = (value: unknown): boolean =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

/** The panel's own demo dataset: same seeded PRNG, same gold rule. */
function panelDataset(): Array<{ input: number[]; target: number }> {
  let seed = 987654321;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  return Array.from({ length: 24 }, () => {
    const a = Math.floor(rnd() * 4);
    const b = Math.floor(rnd() * 4);
    const d0 = Math.floor(rnd() * 8);
    const d1 = Math.floor(rnd() * 8);
    return { input: [a, b, d0, d1], target: a };
  });
}

const panelOptimizer = {
  beta1: 0.9, beta2: 0.999, clipNorm: 5, eps: 1e-8, lr: 0.05, name: "adamw", weightDecay: 0.0001,
};

// The flow test certifies at 40 steps rather than the page button's 120: the
// guard exists to prove the certify → verify → tamper-refuse flow on every
// shape, and the suite runs many heavy files in parallel — a regression test
// must not tip a neighbouring load-sensitive test over its own bounds.
const PANEL_TEST_STEPS = 40;

test("the workbench ships the certified-training panel, wired and mirrored byte-identical", () => {
  assert.equal(pageHtml, mirrorHtml, "entangled.html and its registry mirror must be byte-identical");
  assert.match(pageHtml, /id="train"/, "the panel button is present");
  assert.match(pageHtml, /id="train-out"/, "the panel output is present");
  assert.match(pageHtml, /getElementById\("train"\)\.addEventListener/, "the button is wired");
  for (const name of [
    "certifiedTrainingRun", "certifiedTransformerTrainingRun", "certifiedStackedTransformerTrainingRun",
    "verifyTrainingCertificate", "verifyTransformerTrainingCertificate", "verifyStackedTransformerTrainingCertificate",
    "certifiedGlassboxRun", "glassboxModelManifest", "verifyGlassboxCertificate",
  ]) {
    assert.match(pageHtml, new RegExp(`\\b${name}\\b`), `the page imports ${name}`);
  }
  assert.match(pageHtml, /Trace certification and task accuracy are two/, "the panel separates trace certification from accuracy");
});

test("the panel flow certifies, verifies and tamper-refuses all three training shapes in-tab", () => {
  const data = panelDataset();
  const flows: Array<{
    name: string;
    cert: { proof: any } | null;
    verify: (cert: unknown) => boolean;
    parameters: number;
  }> = [
    {
      name: "training-run (tanh MLP)",
      cert: page.certifiedTrainingRun({
        activation: "tanh", batchSize: 4, dim: 4, hidden: 16,
        optimizer: panelOptimizer, seed: 42, steps: PANEL_TEST_STEPS, vocab: 8, window: 4,
      }, data),
      verify: page.verifyTrainingCertificate,
      parameters: 440,
    },
    {
      name: "transformer-training-run (single-head causal attention)",
      cert: page.certifiedTransformerTrainingRun({
        activation: "tanh", attention: "causal-single-head", batchSize: 4, dim: 4, hidden: 16,
        optimizer: panelOptimizer, seed: 42, steps: PANEL_TEST_STEPS, vocab: 8, window: 4,
      }, data),
      verify: page.verifyTransformerTrainingCertificate,
      parameters: 328,
    },
    {
      name: "stacked-transformer-training-run (2 heads × 2 layers + LayerNorm)",
      cert: page.certifiedStackedTransformerTrainingRun({
        activation: "tanh", attention: "causal-multi-head", batchSize: 4, dim: 4, heads: 2,
        hidden: 8, layers: 2, normEps: 1e-5,
        optimizer: panelOptimizer, seed: 42, steps: PANEL_TEST_STEPS, vocab: 8, window: 4,
      }, data),
      verify: page.verifyStackedTransformerTrainingCertificate,
      parameters: 400,
    },
  ];

  for (const flow of flows) {
    assert.ok(flow.cert, `${flow.name}: the layer refused its own panel plan`);
    const proof = flow.cert!.proof;
    assert.deepEqual(Object.keys(proof).sort(), PROOF_KEYS);
    assert.ok(hex64(proof.planRoot) && hex64(proof.traceRoot), `${flow.name}: roots are digests`);
    assert.equal(proof.compute.parameters, flow.parameters, `${flow.name}: parameter count`);
    assert.equal(proof.compute.steps, PANEL_TEST_STEPS);
    assert.ok(proof.steps[proof.steps.length - 1].loss < proof.steps[0].loss,
      `${flow.name}: training loss falls`);
    assert.equal(flow.verify(flow.cert), true, `${flow.name}: every step re-verifies in-tab`);

    // The panel's tamper demonstration: flip one hex of the final parameter
    // root; the verifier must refuse, never guess.
    const tampered = JSON.parse(JSON.stringify(flow.cert));
    const root: string = tampered.proof.final.paramRoot;
    tampered.proof.final.paramRoot = (root[0] === "0" ? "1" : "0") + root.slice(1);
    assert.notEqual(tampered.proof.final.paramRoot, root, "the flip must change the digest");
    assert.equal(flow.verify(tampered), false, `${flow.name}: tampered certificate refused`);
  }
});

test("the panel layers refuse out-of-fragment demo inputs instead of guessing", () => {
  const data = panelDataset();
  const opt = panelOptimizer;
  // Wrong attention declaration, dim not divisible by heads, and a token at
  // the vocab bound must all be refusals on every shape's producer path.
  assert.equal(page.certifiedTransformerTrainingRun({
    activation: "tanh", attention: "causal-multi-head", batchSize: 4, dim: 4, hidden: 16,
    optimizer: opt, seed: 42, steps: 120, vocab: 8, window: 4,
  }, data), null, "single-head shape must refuse the multi-head declaration");
  assert.equal(page.certifiedStackedTransformerTrainingRun({
    activation: "tanh", attention: "causal-multi-head", batchSize: 4, dim: 4, heads: 3,
    hidden: 8, layers: 2, normEps: 1e-5,
    optimizer: opt, seed: 42, steps: 120, vocab: 8, window: 4,
  }, data), null, "stacked shape must refuse dim % heads !== 0");
  const badToken = data.map((example, index) => index === 0
    ? { input: [8, 0, 0, 0], target: example.target }
    : example);
  assert.equal(page.certifiedTrainingRun({
    activation: "tanh", batchSize: 4, dim: 4, hidden: 16,
    optimizer: opt, seed: 42, steps: 120, vocab: 8, window: 4,
  }, badToken), null, "MLP shape must refuse a token at the vocab bound");
  assert.equal(page.certifiedTrainingRun({
    activation: "tanh", batchSize: 4, dim: 4, hidden: 16,
    optimizer: opt, seed: 42, steps: 120, vocab: 8, window: 4,
  }, badToken.map((example) => ({ input: example.input.slice(0, 3), target: example.target }))), null,
    "MLP shape must refuse a wrong input length");
});

test("the glassbox panel certifies, verifies and tamper-refuses a run of the loaded model", () => {
  const prompt = "rows: -BIG TEE|$89\n-RED HAT|$35\nq: which is cheapest?\na: ";
  // One generated token keeps the guard cheap: the suite runs many heavy
  // files in parallel and must not tip a load-sensitive neighbour.
  const cert = page.certifiedGlassboxRun(loaded.engine, loaded.model, prompt, 1);
  assert.ok(cert, "the glassbox layer refused its own panel prompt");
  const proof = cert.proof;
  assert.deepEqual(Object.keys(proof).sort(), [
    "compute", "model", "positions", "prompt", "shape", "steps", "tokens", "traceRoot",
  ]);
  assert.equal(proof.shape, "glassbox-run");
  assert.equal(proof.model.weights, page.ENTANGLED_DIGESTS.weights, "the proof binds the pinned weights digest");
  assert.equal(proof.model.engine, page.ENTANGLED_DIGESTS.engine, "the proof binds the pinned engine digest");
  assert.ok(proof.compute.positions >= 1, "positions are committed");
  assert.equal(proof.steps, 1);
  assert.ok(hex64(proof.traceRoot) && hex64(proof.prompt), "trace and prompt roots are digests");
  assert.equal(typeof cert.text, "string", "the run produced text");
  assert.ok(cert.text.length > 0, "the run's text is non-empty");

  assert.equal(page.verifyGlassboxCertificate(loaded.engine, loaded.model, prompt, cert), true,
    "the whole trace re-verifies in-tab");

  // The panel's tamper demonstration on the trace root.
  const tampered = JSON.parse(JSON.stringify(cert));
  const root: string = tampered.proof.traceRoot;
  tampered.proof.traceRoot = (root[0] === "0" ? "1" : "0") + root.slice(1);
  assert.equal(page.verifyGlassboxCertificate(loaded.engine, loaded.model, prompt, tampered), false,
    "tampered glassbox certificate refused");

  // The proof's manifest is honest about provenance: it certifies the run,
  // not the weights' origin (trainingData is null by design).
  assert.equal(proof.model.provenance.trainingData, null);
  assert.equal(proof.model.weights, page.ENTANGLED_DIGESTS.weights);
});
