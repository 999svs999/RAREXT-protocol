#!/usr/bin/env node
/**
 * glassbox.test.mjs — certified glassbox runs (open-blackbox layer).
 *
 * A glassbox certificate commits to one deterministic run of the pinned GGUF
 * artifact: container/tokenizer/tensor manifest digests, every evaluated
 * position's token, per-layer attention-distribution digests and post-layer
 * activation digest for every layer, every generated token's id/logprob/top-8
 * alternatives and full-vocabulary logit digest, exact MAC accounting, and a
 * Merkle trace root. `steps` is bounded only by the model context. The page
 * recomputes it; the independent implementation uses its own GGUF reader,
 * byte-level tokenizer, dense χ-weight reconstruction and Merkle code and must
 * agree byte-for-byte.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const WEB = join(REPO, "apps", "web", "public");
const page = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const generator = await import(pathToFileURL(join(REPO, "tools", "rank", "glassbox-tasks.mjs")).href);
const independent = await import(
  pathToFileURL(join(REPO, "tools", "rank", "independent-glassbox-verifier.mjs")).href
);

const PROOF_KEYS = [
  "compute", "model", "positions", "prompt", "shape", "steps", "tokens", "traceRoot",
];
const MODEL_KEYS = [
  "config", "context", "denseParameters", "embedding", "engine", "heads",
  "layers", "provenance", "storedWeights", "tensors", "tokenizer", "vocab", "weights",
];
const sorted = (value) => Object.keys(value).sort();
const canonical = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort()
    .map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
};

const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const loaded = await page.loadEntangledModel({ engineSource, weightsBytes });
const { engine, model } = loaded;
const task = generator.glassboxTasks(8)[0];
const cert = page.certifiedGlassboxRun(engine, model, task.prompt, task.steps);

test("a glassbox run certifies the manifest, every layer witness, every token and MAC accounting", () => {
  assert.ok(cert, "the shipped layer refused its own task");
  assert.deepEqual(sorted(cert), ["proof", "text"]);
  const proof = cert.proof;
  assert.deepEqual(sorted(proof), PROOF_KEYS);
  assert.equal(proof.shape, "glassbox-run");
  assert.equal(proof.prompt, page.sha256HexSync(task.prompt));
  assert.equal(proof.steps, task.steps);

  // Manifest: pinned bytes and the fresh container digests.
  const manifest = page.glassboxModelManifest(engine, model);
  assert.ok(manifest);
  assert.deepEqual(sorted(proof.model), MODEL_KEYS);
  assert.deepEqual(sorted(proof.model.provenance), ["license", "trainingData"]);
  assert.equal(canonical(proof.model), canonical(manifest));
  assert.equal(proof.model.weights, "cbb523002a4445e7b0faa00f097e68cc4b7835bfba1f11190d292b5ec796dc44");
  assert.equal(proof.model.engine, "83b666cfe3cf72f32d753c030f258eead72f139a87609b07b6708f4d07933b15");
  assert.equal(proof.model.layers, 8);
  assert.equal(proof.model.embedding, 128);
  assert.equal(proof.model.heads, 4);
  assert.equal(proof.model.vocab, 257);
  assert.equal(proof.model.context, 512);
  assert.equal(proof.model.storedWeights, 1165568);
  assert.equal(proof.model.denseParameters, 2132224);
  for (const digest of [proof.model.config, proof.model.tokenizer, proof.model.tensors]) {
    assert.match(digest, /^[0-9a-f]{64}$/);
  }
  // The repository does not carry full training-data provenance; the manifest
  // must say so rather than claim a source it does not have.
  assert.equal(proof.model.provenance.trainingData, null);
  assert.equal(proof.model.provenance.license, null);

  // Coverage: prompt positions + every generated token, with all 8 layer
  // activation digests per position.
  const ids = engine.encode(model, task.prompt);
  const N = proof.positions.length;
  assert.equal(N, ids.length + proof.tokens.length);
  for (let i = 0; i < ids.length; i += 1) {
    assert.equal(proof.positions[i].token, ids[i]);
  }
  for (let j = 0; j < proof.tokens.length; j += 1) {
    assert.equal(proof.positions[ids.length + j].token, proof.tokens[j].id);
  }
  for (const entry of proof.positions) {
    assert.deepEqual(sorted(entry), ["attention", "layers", "token"]);
    assert.equal(entry.layers.length, 8);
    for (const digest of entry.layers) assert.match(digest, /^[0-9a-f]{64}$/);
    assert.equal(entry.attention.length, 8);
    for (const digest of entry.attention) assert.match(digest, /^[0-9a-f]{64}$/);
  }
  assert.ok(new Set(proof.positions[proof.positions.length - 1].attention).size > 1,
    "later positions commit distinct attention digests across layers");
  assert.equal(proof.compute.positions, N);
  assert.equal(proof.compute.layers, 8);
  assert.equal(proof.compute.witnesses, N * 8);
  assert.equal(proof.compute.attentionWitnesses, N * 8);
  assert.equal(proof.compute.linearMacsPerPosition, 1163392);
  assert.equal(proof.compute.linearMacs, N * 1163392);
  assert.equal(proof.compute.attentionMacs, (N * (N + 1) / 2) * 8 * 4 * 2 * 32);
  assert.equal(proof.compute.totalMacs, proof.compute.linearMacs + proof.compute.attentionMacs);
  assert.equal(proof.tokens.length, 29);
  assert.ok(proof.tokens.length <= proof.steps);
  assert.ok(new Set(proof.tokens.map((entry) => entry.logitRoot)).size > 1,
    "every token commits its own full-vocabulary logit digest");
  for (const entry of proof.tokens) {
    assert.deepEqual(sorted(entry), ["id", "logitRoot", "logprob", "top"]);
    assert.ok(Number.isInteger(entry.id) && entry.id >= 0 && entry.id < 257);
    assert.ok(Number.isFinite(entry.logprob));
    assert.match(entry.logitRoot, /^[0-9a-f]{64}$/);
    assert.equal(entry.top.length, 8);
    assert.equal(entry.top[0].token, entry.id);
    assert.equal(entry.top[0].logprob, entry.logprob);
    for (const alt of entry.top) {
      assert.deepEqual(sorted(alt), ["logprob", "token"]);
      assert.ok(Number.isFinite(alt.logprob));
    }
  }
  assert.match(proof.traceRoot, /^[0-9a-f]{64}$/);
  // The certified text is also the generator's own gold — accuracy is separate
  // from certification, but this task's run is both.
  assert.equal(cert.text, task.gold);
  assert.equal(generator.glassboxAnswerOk(cert.text, task.gold), true);

  // Two implementations recompute the same proof from the same bytes.
  assert.equal(page.verifyGlassboxCertificate(engine, model, task.prompt, cert), true);
  assert.equal(independent.independentVerifyGlassbox(task.prompt, cert, weightsBytes), null);
  const mine = independent.independentGlassboxRun(task.prompt, task.steps, weightsBytes);
  assert.ok(mine);
  assert.equal(mine.text, cert.text);
  assert.equal(canonical(mine.proof), canonical(cert.proof));
});

test("a cap-limited run commits prompt + cap − 1 positions and still verifies", () => {
  const capped = page.certifiedGlassboxRun(engine, model, task.prompt, 8);
  assert.ok(capped);
  assert.equal(capped.proof.steps, 8);
  assert.equal(capped.proof.tokens.length, 8, "no EOS before the cap on this prompt");
  const ids = engine.encode(model, task.prompt);
  assert.equal(capped.proof.positions.length, ids.length + 7);
  assert.equal(capped.proof.compute.positions, capped.proof.positions.length);
  assert.equal(page.verifyGlassboxCertificate(engine, model, task.prompt, capped), true);
  assert.equal(independent.independentVerifyGlassbox(task.prompt, capped, weightsBytes), null);

  // Deterministic: certifying the same prompt twice gives an identical proof.
  const again = page.certifiedGlassboxRun(engine, model, task.prompt, 8);
  assert.equal(canonical(again), canonical(capped));

  // The engine run agrees with the canonical trace on greedy ids and text.
  const run = engine.run(model, {
    prompt: task.prompt, steps: 8, temperature: 0, logprobs: true, topLogprobs: 8,
  });
  assert.equal(run.text, capped.text);
  assert.deepEqual(run.tokens, capped.proof.tokens.map((entry) => entry.id));
  for (let i = 0; i < capped.proof.tokens.length; i += 1) {
    assert.ok(Math.abs(run.logprobs[i].logprob - capped.proof.tokens[i].logprob) <= 1e-5);
  }
});

test("no arbitrary step cap: a 128-step run certifies, context-boundary input refuses", () => {
  const long = page.certifiedGlassboxRun(engine, model, "x: 1 2 3 4 5 6 7 8 9 10", 128);
  assert.ok(long, "the old 64-step cap was removed; 128 steps inside context must certify");
  assert.equal(long.proof.steps, 128);
  assert.equal(long.proof.tokens.length, 128, "this prompt hits the cap without EOS");
  assert.equal(long.proof.compute.attentionWitnesses, long.proof.positions.length * 8);
  assert.equal(long.proof.compute.witnesses, long.proof.positions.length * 8);
  for (const entry of long.proof.tokens) {
    assert.match(entry.logitRoot, /^[0-9a-f]{64}$/);
    assert.equal(entry.top.length, 8);
  }
  for (const entry of long.proof.positions) {
    assert.equal(entry.attention.length, 8);
    for (const digest of entry.attention) assert.match(digest, /^[0-9a-f]{64}$/);
  }
  assert.equal(page.verifyGlassboxCertificate(engine, model, "x: 1 2 3 4 5 6 7 8 9 10", long), true);
  assert.equal(independent.independentVerifyGlassbox("x: 1 2 3 4 5 6 7 8 9 10", long, weightsBytes), null);

  // The only remaining bound on steps is the 512-token context.
  assert.equal(page.certifiedGlassboxRun(engine, model, task.prompt, 513), null);
  assert.equal(independent.independentGlassboxRun(task.prompt, 513, weightsBytes), null);
});

test("mutated glassbox certificates are rejected by both implementations", () => {
  assert.ok(cert);
  const mutations = [
    ["text", (c) => { c.text = `${c.text}0`; }],
    ["prompt digest", (c) => { c.proof.prompt = "0".repeat(64); }],
    ["shape", (c) => { c.proof.shape = "latent-step"; }],
    ["token id", (c) => { c.proof.tokens[0].id = (c.proof.tokens[0].id + 1) % 257; }],
    ["token logprob", (c) => { c.proof.tokens[0].logprob += 1e-9; }],
    ["top alternative", (c) => { c.proof.tokens[1].top[1].logprob += 1e-9; }],
    ["top-8 last alternative", (c) => { c.proof.tokens[1].top[7].logprob += 1e-9; }],
    ["full-vocabulary logit digest", (c) => {
      const d = c.proof.tokens[0].logitRoot;
      c.proof.tokens[0].logitRoot = (d[0] === "0" ? "1" : "0") + d.slice(1);
    }],
    ["position layer witness", (c) => {
      const d = c.proof.positions[0].layers[0];
      c.proof.positions[0].layers[0] = (d[0] === "0" ? "1" : "0") + d.slice(1);
    }],
    ["position attention witness", (c) => {
      const d = c.proof.positions[0].attention[0];
      c.proof.positions[0].attention[0] = (d[0] === "0" ? "1" : "0") + d.slice(1);
    }],
    ["compute total MACs", (c) => { c.proof.compute.totalMacs += 1; }],
    ["compute attention witnesses", (c) => { c.proof.compute.attentionWitnesses += 1; }],
    ["trace root", (c) => { c.proof.traceRoot = "0".repeat(64); }],
    ["provenance training data", (c) => { c.proof.model.provenance.trainingData = "public"; }],
    ["extra envelope key", (c) => { c.extra = true; }],
  ];
  for (const [label, mutate] of mutations) {
    const changed = JSON.parse(JSON.stringify(cert));
    mutate(changed);
    assert.equal(page.verifyGlassboxCertificate(engine, model, task.prompt, changed), false,
      `page accepted a ${label} mutation`);
    assert.notEqual(independent.independentVerifyGlassbox(task.prompt, changed, weightsBytes), null,
      `independent verifier accepted a ${label} mutation`);
  }
  // A certificate binds its prompt bytes: another prompt cannot reuse it.
  const other = generator.glassboxTasks(8)[1];
  assert.equal(page.verifyGlassboxCertificate(engine, model, other.prompt, cert), false);
  assert.notEqual(independent.independentVerifyGlassbox(other.prompt, cert, weightsBytes), null);
});

test("malformed, out-of-fragment and cross-shape inputs are refused", () => {
  assert.ok(cert);
  const malformed = [
    null,
    {},
    { proof: cert.proof },
    { ...cert, extra: true },
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.shape = "prose-context"; return c; })(),
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.prompt = "f".repeat(64); return c; })(),
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.steps = 0; return c; })(),
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.steps = 513; return c; })(),
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.tokens[0].top = []; return c; })(),
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.tokens[0].logitRoot = "not-a-root"; return c; })(),
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.positions[0].layers.pop(); return c; })(),
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.positions[0].attention.pop(); return c; })(),
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.compute.extra = 1; return c; })(),
    (() => { const c = JSON.parse(JSON.stringify(cert)); c.proof.model.weights = "0".repeat(64); return c; })(),
  ];
  for (const bad of malformed) {
    assert.equal(page.verifyGlassboxCertificate(engine, model, task.prompt, bad), false);
    assert.notEqual(independent.independentVerifyGlassbox(task.prompt, bad, weightsBytes), null);
  }

  // Out-of-fragment inputs: prompts/steps/bytes outside the committed fragment.
  const refusedGeneration = [
    ["", 12],
    [null, 12],
    ["a".repeat(520), 1],
    [task.prompt, 0],
    [task.prompt, 513],
    [task.prompt, -1],
    [task.prompt, 1.5],
    [task.prompt, "12"],
  ];
  for (const [prompt, steps] of refusedGeneration) {
    assert.equal(page.certifiedGlassboxRun(engine, model, prompt, steps), null);
    assert.equal(independent.independentGlassboxRun(prompt, steps, weightsBytes), null);
  }
  const flipped = weightsBytes.slice();
  flipped[1000] ^= 0x01;
  assert.equal(page.certifiedGlassboxRun(engine, { kind: "gguf", bytes: flipped }, task.prompt, 32), null);
  assert.equal(independent.independentGlassboxRun(task.prompt, 32, flipped), null);
  assert.notEqual(independent.independentVerifyGlassbox(task.prompt, cert, flipped), null);
  assert.equal(page.verifyGlassboxCertificate(engine, { kind: "gguf", bytes: flipped }, task.prompt, cert), false);
  assert.equal(page.certifiedGlassboxRun(engine, { kind: "json" }, task.prompt, 32), null);

  // Cross-shape: no other layer's verifier accepts a glassbox certificate,
  // and glassbox refuses other layers' certificates, in both implementations.
  const num = "answer with only the number.";
  const alice = "The AliceAbleAlpha stall has 4 apples for sale.";
  const prosePrompt = `report:\n${alice}\nq: How many apples does AliceAbleAlpha have? ${num}\na: `;
  const latentPrompt = "machine:\nx = 1\ny = 2\nz = 3\nprogram:\ninc x\nq: What is x after all steps? answer with only the number.\na: ";
  const proseCert = page.certifiedProseContext(prosePrompt);
  const latentCert = page.certifiedLatentStep(latentPrompt);
  assert.ok(proseCert && latentCert);
  assert.equal(page.verifyGlassboxCertificate(engine, model, prosePrompt, proseCert), false);
  assert.notEqual(independent.independentVerifyGlassbox(prosePrompt, proseCert, weightsBytes), null);
  assert.equal(page.verifyGlassboxCertificate(engine, model, latentPrompt, latentCert), false);
  assert.notEqual(independent.independentVerifyGlassbox(latentPrompt, latentCert, weightsBytes), null);
  assert.equal(page.verifyProseContextCertificate(prosePrompt, cert), false);
  assert.equal(page.verifyLatentStepCertificate(latentPrompt, cert), false);
});

test("the generator computes its own golds deterministically across families", () => {
  const tasks = generator.glassboxTasks(8);
  assert.equal(tasks.length, 24);
  const counts = new Map();
  for (const t of tasks) {
    counts.set(t.family, (counts.get(t.family) ?? 0) + 1);
    assert.deepEqual(generator.glassboxRows(t.ledger), t.rows);
    assert.equal(t.rows.length, t.family === "lookup" ? 1 : t.rows.length);
    if (t.family !== "lookup") assert.ok(t.rows.length >= 2 && t.rows.length <= 3);
    assert.equal(new Set(t.rows.map((row) => row.name)).size, t.rows.length);
    if (t.family !== "lookup") assert.equal(new Set(t.rows.map((row) => row.price)).size, t.rows.length);
    const prices = t.rows.map((row) => row.price);
    const chosen = t.family === "lookup"
      ? prices[0]
      : t.family === "cheapest"
        ? Math.min(...prices)
        : Math.max(...prices);
    assert.equal(t.gold, `The price is $${chosen} delivered.`, `task ${t.id}`);
    assert.equal(t.steps, 32);
    assert.ok(t.prompt.startsWith(`rows: ${t.ledger}\nq: `));
    assert.ok(t.prompt.endsWith("\na: "));
  }
  assert.deepEqual([...counts.keys()].sort(), [...generator.FAMILIES].sort());
  for (const count of counts.values()) assert.equal(count, 8);
  assert.equal(generator.glassboxAnswerOk("The price is $10 delivered.", "The price is $10 delivered."), true);
  assert.equal(generator.glassboxAnswerOk("The price is $11 delivered.", "The price is $10 delivered."), false);
  assert.deepEqual(generator.glassboxTasks(2), generator.glassboxTasks(2));
  assert.notDeepEqual(
    generator.glassboxTasks(2).map((t) => t.ledger),
    generator.glassboxTasks(2, 12345).map((t) => t.ledger),
  );
  assert.deepEqual(generator.glassboxTasks(0), []);
});
