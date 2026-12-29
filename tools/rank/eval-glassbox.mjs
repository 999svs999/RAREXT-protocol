#!/usr/bin/env node
/**
 * eval-glassbox.mjs — measure CERTIFIED GLASSBOX RUNS.
 *
 * A glassbox certificate opens one deterministic run of the pinned GGUF
 * artifact: its container metadata/tokenizer/tensor manifest digests, every
 * evaluated position's token, per-layer attention-distribution digests and
 * post-layer activation digest for every layer, every generated token's
 * id/logprob/top-8 alternatives and full-vocabulary logit digest, exact MAC
 * accounting, and a Merkle trace root. This suite measures four separate
 * things:
 *
 *   1. trace certification: the shipped page and the independent
 *      implementation both recompute byte-identical proofs; determinism;
 *   2. coverage: positions, layer witnesses, token alternatives and MACs;
 *   3. mutations rejected by BOTH implementations, refusals of malformed,
 *      out-of-fragment and cross-shape inputs;
 *   4. model answer accuracy against the generator's OWN golds, reported
 *      separately from trace certification, plus engine-vs-trace agreement.
 *
 *   node tools/rank/eval-glassbox.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = resolve(REPO, arg("out", "tools/rank/glassbox.json"));

const page = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const gen = await import(pathToFileURL(join(HERE, "glassbox-tasks.mjs")).href);
const ind = await import(pathToFileURL(join(HERE, "independent-glassbox-verifier.mjs")).href);
const { glassboxMutations, computeTask, computeMutation } = await import(
  pathToFileURL(join(HERE, "glassbox-eval-shared.mjs")).href
);
const pins = JSON.parse(readFileSync(join(HERE, "artifact-pins.json"), "utf8"));

let failures = 0;
const fail = (message) => { failures += 1; console.log(`  [FAIL] ${message}`); };
const ok = (message) => console.log(`  [ok] ${message}`);

const PROOF_KEYS = [
  "compute", "model", "positions", "prompt", "shape", "steps", "tokens", "traceRoot",
];
const MODEL_KEYS = [
  "config", "context", "denseParameters", "embedding", "engine", "heads",
  "layers", "provenance", "storedWeights", "tensors", "tokenizer", "vocab", "weights",
];
const TOP_KEYS = ["logprob", "token"];
const canonical = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
};
const sameKeys = (value, keys) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const got = Object.keys(value).sort();
  return got.length === keys.length && got.every((key, i) => key === keys[i]);
};
const hex64 = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

// Load the same digest-pinned artifacts the browser loads.
const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const loaded = await page.loadEntangledModel({ engineSource, weightsBytes });
const { engine, model } = loaded;
const manifest = page.glassboxModelManifest(engine, model);
if (!manifest) {
  fail("the shipped page refused to build the glassbox model manifest");
  process.exit(1);
}

const suiteTasks = gen.glassboxTasks(8);
const SAMPLE = suiteTasks[0];

console.log(`\nCERTIFIED GLASSBOX RUNS — ${suiteTasks.length} held-out ledger tasks over ${gen.FAMILIES.length} families`);
console.log(`MANIFEST — layers ${manifest.layers} · embedding ${manifest.embedding} · heads ${manifest.heads} · vocab ${manifest.vocab} · context ${manifest.context} · stored weights ${manifest.storedWeights.toLocaleString("en-US")} · dense parameters ${manifest.denseParameters.toLocaleString("en-US")}`);

// Parallel harness: the same shared functions run in a fixed worker pool
// (results aggregated in input order) or sequentially with --sequential.
// The receipt and stdout are byte-identical either way.
const sequential = args.includes("--sequential");
const POOL_SIZE = sequential ? 0 : Math.max(1, Math.min(8, availableParallelism() - 1));
let pool = null;
if (POOL_SIZE > 0) {
  const { createPool } = await import(pathToFileURL(join(HERE, "stacked-eval-pool.mjs")).href);
  pool = createPool(join(HERE, "glassbox-eval-worker.mjs"), POOL_SIZE);
}
const runJobs = async (jobs) => {
  if (pool) return pool.run(jobs);
  return jobs.map((job) => job.kind === "task"
    ? computeTask(page, ind, engine, model, weightsBytes, job.task)
    : computeMutation(page, ind, engine, model, weightsBytes,
        job.prompt, job.envelope, job.label));
};

// ── 1. certification, coverage and engine agreement ─────────────────────────
const byFamily = new Map();
let certified = 0, pageVerified = 0, independentVerified = 0, exact = 0, engineAgreed = 0;
let maxLogprobDiff = 0, maxTopLogprobDiff = 0, tokenIdsMatched = 0, topIdsMatched = 0;
let positionsChecked = 0, layerWitnessesChecked = 0, attentionWitnessesChecked = 0;
let tokenEntriesChecked = 0, topEntriesChecked = 0, logitRootsChecked = 0;
let totalPositions = 0, totalWitnesses = 0, totalGenerated = 0, totalLinearMacs = 0;
let totalAttentionMacs = 0, totalMacs = 0, minPositions = Infinity, maxPositions = 0;
let linearMacsPerPositionSeen = null;
const familySlot = (name) => {
  const slot = byFamily.get(name) ?? { n: 0, certified: 0, exact: 0 };
  byFamily.set(name, slot);
  return slot;
};
let sampleCoverage = null;

// Phase 1 — every task's expensive calls (certify, both verifiers, the
// engine's own greedy run), computed by the pool or the identical
// in-process fallback, then checked and aggregated in input order below.
const taskResults = await runJobs(suiteTasks.map((task) => ({ kind: "task", task })));

for (const [taskIndex, task] of suiteTasks.entries()) {
  const pre = taskResults[taskIndex];
  if (!pre || pre.error) { fail(`${task.id}: a worker failed to process this task (${pre?.error ?? "no result"})`); continue; }
  const slot = familySlot(task.family);
  slot.n += 1;
  const cert = pre.cert;
  if (!cert) { fail(`${task.id}: the glassbox layer refused its own task`); continue; }
  const proof = cert.proof;
  if (!sameKeys(cert, ["proof", "text"])) { fail(`${task.id}: certificate envelope keys changed`); continue; }
  if (!sameKeys(proof, PROOF_KEYS)) { fail(`${task.id}: proof keys do not match the glassbox-run shape`); continue; }
  if (proof.shape !== "glassbox-run") { fail(`${task.id}: wrong shape ${proof.shape}`); continue; }
  if (proof.prompt !== page.sha256HexSync(task.prompt)) { fail(`${task.id}: prompt digest mismatch`); continue; }
  if (!sameKeys(proof.model, MODEL_KEYS)) { fail(`${task.id}: model manifest keys changed`); continue; }
  if (!sameKeys(proof.model.provenance, ["license", "trainingData"])) { fail(`${task.id}: provenance keys changed`); continue; }
  if (canonical(proof.model) !== canonical(manifest)) { fail(`${task.id}: manifest does not match the shipped artifact`); continue; }
  if (!hex64(proof.traceRoot)) { fail(`${task.id}: trace root is not a 64-hex digest`); continue; }
  if (!Number.isSafeInteger(proof.steps) || proof.steps < 1
    || proof.steps > proof.model.context
    || proof.tokens.length < 1 || proof.tokens.length > proof.steps) {
    fail(`${task.id}: steps/token count outside the model context`); continue;
  }
  if (proof.model.provenance.trainingData !== null) {
    fail(`${task.id}: provenance claims training data the repository does not contain`); continue;
  }

  // Coverage arithmetic checked from the certificate's own operands.
  // `steps` is the generation cap. When the cap stops the run, the final
  // generated token was not fed back as a position; when EOS stops the run
  // early (tokens.length < steps), the final generated token WAS evaluated to
  // discover the EOS logit, so positions = prompt + tokens.length.
  const ids = pre.ids;
  const N = proof.positions.length;
  const layers = proof.model.layers;
  const generatedPositions = N - ids.length;
  const expectedGeneratedPositions = proof.tokens.length === proof.steps
    ? proof.tokens.length - 1
    : proof.tokens.length;
  const positionsOk = proof.compute.positions === N
    && generatedPositions === expectedGeneratedPositions
    && (generatedPositions === proof.tokens.length
      || generatedPositions === proof.tokens.length - 1);
  if (!positionsOk) { fail(`${task.id}: position count does not cover prompt + generated positions`); continue; }
  for (let i = 0; i < ids.length; i += 1) {
    if (proof.positions[i].token !== ids[i]) {
      fail(`${task.id}: prompt position ${i} token mismatch`); break;
    }
  }
  for (let j = 0; j < generatedPositions; j += 1) {
    if (proof.positions[ids.length + j].token !== proof.tokens[j].id) {
      fail(`${task.id}: generated position ${j} token mismatch`); break;
    }
  }
  let shapeOk = proof.positions.every((entry) =>
    sameKeys(entry, ["attention", "layers", "token"])
    && Array.isArray(entry.layers) && entry.layers.length === layers
    && entry.layers.every(hex64)
    && Array.isArray(entry.attention) && entry.attention.length === layers
    && entry.attention.every(hex64));
  if (!shapeOk) { fail(`${task.id}: a position lacks a layer or attention witness for every layer`); continue; }
  const headDim = proof.model.embedding / proof.model.heads;
  const expectedWitnesses = N * layers;
  const expectedLinear = N * proof.compute.linearMacsPerPosition;
  const expectedAttention = ((N * (N + 1)) / 2) * layers * proof.model.heads * 2 * headDim;
  const computeOk = proof.compute.layers === layers
    && proof.compute.witnesses === expectedWitnesses
    && proof.compute.attentionWitnesses === expectedWitnesses
    && proof.compute.linearMacs === expectedLinear
    && proof.compute.attentionMacs === expectedAttention
    && proof.compute.totalMacs === expectedLinear + expectedAttention;
  if (!computeOk) { fail(`${task.id}: compute accounting does not follow the tensor shapes`); continue; }
  let tokensOk = true;
  for (const entry of proof.tokens) {
    if (!sameKeys(entry, ["id", "logitRoot", "logprob", "top"])
      || !Number.isSafeInteger(entry.id) || entry.id < 0 || entry.id >= proof.model.vocab
      || !hex64(entry.logitRoot)
      || !Number.isFinite(entry.logprob)
      || !Array.isArray(entry.top) || entry.top.length !== Math.min(8, proof.model.vocab)) {
      tokensOk = false; break;
    }
    for (const alt of entry.top) {
      if (!sameKeys(alt, TOP_KEYS) || !Number.isSafeInteger(alt.token)
        || alt.token < 0 || alt.token >= proof.model.vocab
        || !Number.isFinite(alt.logprob)) { tokensOk = false; break; }
    }
    if (!tokensOk) break;
    if (entry.top[0].token !== entry.id || entry.top[0].logprob !== entry.logprob) {
      tokensOk = false; break;
    }
  }
  if (!tokensOk) { fail(`${task.id}: token/alternative evidence malformed`); continue; }

  positionsChecked += N;
  layerWitnessesChecked += proof.positions.reduce((sum, entry) => sum + entry.layers.length, 0);
  attentionWitnessesChecked += proof.positions.reduce((sum, entry) => sum + entry.attention.length, 0);
  tokenEntriesChecked += proof.tokens.length;
  topEntriesChecked += proof.tokens.reduce((sum, entry) => sum + entry.top.length, 0);
  logitRootsChecked += proof.tokens.reduce((sum, entry) => sum + (hex64(entry.logitRoot) ? 1 : 0), 0);
  totalPositions += N;
  totalWitnesses += proof.compute.witnesses;
  totalGenerated += proof.tokens.length;
  totalLinearMacs += proof.compute.linearMacs;
  totalAttentionMacs += proof.compute.attentionMacs;
  totalMacs += proof.compute.totalMacs;
  minPositions = Math.min(minPositions, N);
  maxPositions = Math.max(maxPositions, N);
  linearMacsPerPositionSeen = proof.compute.linearMacsPerPosition;
  certified += 1;
  slot.certified += 1;
  if (!sampleCoverage) {
    sampleCoverage = {
      promptType: "held-out ledger lookup",
      positions: N,
      promptTokens: ids.length,
      generatedTokens: proof.tokens.length,
      layerWitnesses: proof.compute.witnesses,
      attentionWitnesses: proof.compute.attentionWitnesses,
      logitRoots: proof.tokens.length,
      linearMacs: proof.compute.linearMacs,
      attentionMacs: proof.compute.attentionMacs,
      totalMacs: proof.compute.totalMacs,
      traceRoot: proof.traceRoot,
    };
  }

  if (!pre.pageOk) {
    fail(`${task.id}: the page verifier refused its own certificate`); continue;
  }
  pageVerified += 1;
  const why = pre.indWhy;
  if (why === null) independentVerified += 1;
  else { fail(`${task.id}: the independent verifier refused — ${why}`); continue; }

  const answerOk = gen.glassboxAnswerOk(cert.text, task.gold);
  if (answerOk) { exact += 1; slot.exact += 1; }
  else console.log(`  [note] ${task.id}: certified trace of a non-gold answer ${JSON.stringify(cert.text)} (gold ${JSON.stringify(task.gold)})`);

  // Engine agreement: a real model run over the same bytes and prompt must
  // produce the same greedy tokens as the canonical trace (within FP32 drift).
  const run = pre.engineRun;
  let agreed = run.text === cert.text
    && run.tokens.length === proof.tokens.length
    && run.logprobs.length >= proof.tokens.length;
  if (agreed) {
    for (let i = 0; i < proof.tokens.length; i += 1) {
      if (run.tokens[i] !== proof.tokens[i].id
        || run.logprobs[i].token !== proof.tokens[i].id
        || run.logprobs[i].top.length !== proof.tokens[i].top.length) {
        agreed = false; break;
      }
      tokenIdsMatched += 1;
      maxLogprobDiff = Math.max(maxLogprobDiff,
        Math.abs(run.logprobs[i].logprob - proof.tokens[i].logprob));
      for (let k = 0; k < proof.tokens[i].top.length; k += 1) {
        if (run.logprobs[i].top[k].token !== proof.tokens[i].top[k].token) {
          agreed = false; break;
        }
        topIdsMatched += 1;
        maxTopLogprobDiff = Math.max(maxTopLogprobDiff,
          Math.abs(run.logprobs[i].top[k].logprob - proof.tokens[i].top[k].logprob));
      }
      if (!agreed) break;
      // The engine stores/runs FP32 weights while the canonical glassbox trace
      // is dense binary64; measured drift on the pinned artifact is recorded
      // in the receipt. Greedy token ids must match exactly; logprobs are
      // compared within 1e-5 (an honest floating-point tolerance, not an
      // assertion that they are bit-identical).
      if (Math.abs(run.logprobs[i].logprob - proof.tokens[i].logprob) > 1e-5) {
        agreed = false; break;
      }
    }
  }
  if (agreed) engineAgreed += 1;
  else fail(`${task.id}: the engine run disagrees with the canonical trace`);
}

if (certified === suiteTasks.length) ok(`${certified}/${suiteTasks.length} traces certified across ${byFamily.size}/${gen.FAMILIES.length} families — ${[...byFamily.entries()].map(([k, v]) => `${k} ${v.certified}/${v.n}`).join(" · ")}`);
if (pageVerified === suiteTasks.length) ok(`${pageVerified}/${suiteTasks.length} certificates verify on the page`);
if (independentVerified === suiteTasks.length) ok(`${independentVerified}/${suiteTasks.length} certificates re-verify under the independent implementation (own GGUF reader, tokenizer, dense χ reconstruction, Merkle)`);
if (engineAgreed === suiteTasks.length) ok(`${engineAgreed}/${suiteTasks.length} engine runs match the canonical trace: ${tokenIdsMatched} greedy token ids, ${topIdsMatched} top-8 ids, max logprob diff ${maxLogprobDiff.toExponential(2)}, max alternative diff ${maxTopLogprobDiff.toExponential(2)}`);
ok(`coverage: ${totalPositions} positions · ${totalWitnesses} post-layer activation witnesses (${manifest.layers} per position) · ${attentionWitnessesChecked} layer attention-distribution witnesses · ${totalGenerated} generated-token entries · ${logitRootsChecked} full-vocabulary logit digests · ${topEntriesChecked} top-8 alternatives · ${totalMacs.toLocaleString("en-US")} MACs accounted (${totalLinearMacs.toLocaleString("en-US")} linear + ${totalAttentionMacs.toLocaleString("en-US")} attention)`);
ok(`answer accuracy (separate from trace certification): ${exact}/${suiteTasks.length} certified runs equal the generator's own golds — ${[...byFamily.entries()].map(([k, v]) => `${k} ${v.exact}/${v.n}`).join(" · ")}`);

// ── 2. determinism ──────────────────────────────────────────────────────────
let determinism = { runs: 0, identical: false };
{
  const a = page.certifiedGlassboxRun(engine, model, SAMPLE.prompt, SAMPLE.steps);
  const b = page.certifiedGlassboxRun(engine, model, SAMPLE.prompt, SAMPLE.steps);
  const same = Boolean(a && b && canonical(a) === canonical(b));
  determinism = { runs: 2, identical: same };
  if (same) ok("determinism: two independent certifications of the same prompt are byte-identical");
  else fail("two certifications of the same prompt differ");
}

// ── 2b. no arbitrary step cap: a run longer than 64 steps certifies ─────────
let longRun = { steps: 0, tokens: 0, positions: 0, pageVerified: false, independentVerified: false, attentionWitnesses: 0, logitRoots: 0 };
{
  const LONG_PROMPT = "x: 1 2 3 4 5 6 7 8 9 10";
  const longCert = page.certifiedGlassboxRun(engine, model, LONG_PROMPT, 128);
  if (!longCert) {
    fail("step cap removed: a 128-step run was refused");
  } else {
    const proof = longCert.proof;
    const ids = engine.encode(model, LONG_PROMPT);
    const runOk = proof.steps === 128 && proof.tokens.length === 128
      && proof.positions.length === ids.length + 127
      && proof.compute.positions === proof.positions.length
      && proof.compute.attentionWitnesses === proof.positions.length * proof.model.layers
      && proof.tokens.every((entry) => hex64(entry.logitRoot) && entry.top.length === 8)
      && proof.positions.every((entry) =>
        entry.attention.length === proof.model.layers && entry.attention.every(hex64));
    if (runOk) {
      ok(`step cap removed: a 128-step run certifies (64 < 128 <= context) — ${proof.tokens.length} generated tokens, ${proof.positions.length} positions, ${proof.compute.attentionWitnesses} attention witnesses`);
    } else {
      fail("a 128-step run did not commit the expected 128 tokens and witnesses");
    }
    longRun = {
      steps: proof.steps,
      tokens: proof.tokens.length,
      positions: proof.positions.length,
      pageVerified: page.verifyGlassboxCertificate(engine, model, LONG_PROMPT, longCert),
      independentVerified: ind.independentVerifyGlassbox(LONG_PROMPT, longCert, weightsBytes) === null,
      attentionWitnesses: proof.compute.attentionWitnesses,
      logitRoots: proof.tokens.length,
    };
    if (!longRun.pageVerified) fail("the page refused its own 128-step run");
    if (!longRun.independentVerified) fail("the independent implementation refused the 128-step run");
  }
  const over = page.certifiedGlassboxRun(engine, model, SAMPLE.prompt, 513);
  const overInd = ind.independentGlassboxRun(SAMPLE.prompt, 513, weightsBytes);
  if (over === null && overInd === null) {
    ok("steps beyond the model context (513) are refused by both implementations");
  } else {
    fail("steps beyond the model context were accepted");
  }
}

// ── 3. mutations rejected by BOTH implementations ───────────────────────────
let mutationTotal = 0, mutationRejected = 0;
{
  // The same deterministic certificates phase 1 already computed.
  const representatives = suiteTasks.slice(0, 3).map((task, index) => ({
    task, cert: taskResults[index].cert,
  }));
  const mutations = glassboxMutations;
  if (pool) await pool.broadcast({ kind: "init", representatives: representatives.map(
    ({ task, cert }) => ({ prompt: task.prompt, envelope: cert })
  ) });
  const mutationJobs = [];
  representatives.forEach(({ task, cert }, repIndex) => {
    for (const [label] of mutations) {
      mutationJobs.push({
        kind: "mutation", repIndex, label,
        prompt: task.prompt, envelope: pool ? undefined : cert,
      });
    }
  });
  const mutationResults = await runJobs(mutationJobs);
  let jobIndex = 0;
  for (const { task } of representatives) {
    for (const [label] of mutations) {
      mutationTotal += 1;
      const result = mutationResults[jobIndex];
      jobIndex += 1;
      if (!result || result.error) {
        fail(`${task.id}: a ${label} mutation check failed to run (${result?.error ?? "no result"})`);
        continue;
      }
      if (result.pageRejected && result.independentRejected) mutationRejected += 1;
      else fail(`${task.id}: a ${label} mutation was accepted (page=${!result.pageRejected}, independent=${!result.independentRejected})`);
    }
  }
  if (mutationRejected === mutationTotal) ok(`${mutationRejected}/${mutationTotal} mutations rejected by both implementations — 0 false accepts`);
}
if (pool) await pool.close();

// ── 4. refusals: malformed, out-of-fragment and cross-shape ────────────────
let refusalTotal = 0, refusalCount = 0;
const refusal = (label, refused) => {
  refusalTotal += 1;
  if (refused) refusalCount += 1;
  else fail(`${label}: accepted instead of refusing`);
};
{
  const sampleCert = page.certifiedGlassboxRun(engine, model, SAMPLE.prompt, SAMPLE.steps);
  const clone = () => JSON.parse(JSON.stringify(sampleCert));
  const malformed = [
    ["null certificate", null],
    ["empty certificate", {}],
    ["envelope without text", { proof: clone().proof }],
    ["envelope extra key", (() => { const c = clone(); c.extra = 1; return c; })()],
    ["missing proof", { proof: null, text: SAMPLE.gold }],
    ["wrong shape", (() => { const c = clone(); c.proof.shape = "latent-step"; return c; })()],
    ["prompt digest changed", (() => { const c = clone(); c.proof.prompt = "0".repeat(64); return c; })()],
    ["steps zero", (() => { const c = clone(); c.proof.steps = 0; return c; })()],
    ["steps above context", (() => { const c = clone(); c.proof.steps = 513; return c; })()],
    ["steps below token count", (() => { const c = clone(); c.proof.steps = c.proof.tokens.length - 1; return c; })()],
    ["tokens truncated against steps", (() => { const c = clone(); c.proof.tokens.pop(); return c; })()],
    ["token id out of range", (() => { const c = clone(); c.proof.tokens[0].id = c.proof.model.vocab; return c; })()],
    ["token logit digest not a digest", (() => { const c = clone(); c.proof.tokens[0].logitRoot = "not-a-root"; return c; })()],
    ["token logprob not numeric", (() => { const c = clone(); c.proof.tokens[0].logprob = "x"; return c; })()],
    ["token alternatives absent", (() => { const c = clone(); c.proof.tokens[0].top = []; return c; })()],
    ["position layers short", (() => { const c = clone(); c.proof.positions[0].layers.pop(); return c; })()],
    ["position attention short", (() => { const c = clone(); c.proof.positions[0].attention.pop(); return c; })()],
    ["position count mismatch", (() => { const c = clone(); c.proof.positions.pop(); return c; })()],
    ["compute extra key", (() => { const c = clone(); c.proof.compute.extra = 1; return c; })()],
    ["manifest extra key", (() => { const c = clone(); c.proof.model.extra = 1; return c; })()],
    ["provenance extra key", (() => { const c = clone(); c.proof.model.provenance.extra = 1; return c; })()],
    ["weights digest changed", (() => { const c = clone(); c.proof.model.weights = "0".repeat(64); return c; })()],
    ["trace root not a digest", (() => { const c = clone(); c.proof.traceRoot = "not-a-root"; return c; })()],
  ];
  for (const [label, cert] of malformed) {
    const pageRejected = page.verifyGlassboxCertificate(engine, model, SAMPLE.prompt, cert) === false;
    const independentRejected = ind.independentVerifyGlassbox(SAMPLE.prompt, cert, weightsBytes) !== null;
    refusal(`malformed certificate (${label})`, pageRejected && independentRejected);
  }
  // A certificate for another prompt is refused in both directions.
  const otherPrompt = suiteTasks[1].prompt;
  const otherCert = page.certifiedGlassboxRun(engine, model, otherPrompt, suiteTasks[1].steps);
  refusal("prompt binding (page)",
    page.verifyGlassboxCertificate(engine, model, otherPrompt, sampleCert) === false
    && page.verifyGlassboxCertificate(engine, model, SAMPLE.prompt, otherCert) === false);
  refusal("prompt binding (independent)",
    ind.independentVerifyGlassbox(otherPrompt, sampleCert, weightsBytes) !== null
    && ind.independentVerifyGlassbox(SAMPLE.prompt, otherCert, weightsBytes) !== null);

  // Out-of-fragment prompts/steps/inputs: both implementations refuse.
  const overContext = "a".repeat(520);
  const oneFlip = weightsBytes.slice();
  oneFlip[1000] ^= 0x01;
  const badModel = { kind: "gguf", bytes: oneFlip };
  const tooLong = "a".repeat(2 * 1024 * 1024 + 1);
  const generationCases = [
    ["empty prompt", () => page.certifiedGlassboxRun(engine, model, "", 12) === null && ind.independentGlassboxRun("", 12, weightsBytes) === null],
    ["non-string prompt", () => page.certifiedGlassboxRun(engine, model, null, 12) === null && ind.independentGlassboxRun(null, 12, weightsBytes) === null],
    ["prompt tokenizes past context", () => page.certifiedGlassboxRun(engine, model, overContext, 1) === null && ind.independentGlassboxRun(overContext, 1, weightsBytes) === null],
    ["prompt leaves no room to generate", () => page.certifiedGlassboxRun(engine, model, "a".repeat(500), 14) === null && ind.independentGlassboxRun("a".repeat(500), 14, weightsBytes) === null],
    ["prompt over 2 MiB", () => page.certifiedGlassboxRun(engine, model, tooLong, 1) === null && ind.independentGlassboxRun(tooLong, 1, weightsBytes) === null],
    ["steps zero", () => page.certifiedGlassboxRun(engine, model, SAMPLE.prompt, 0) === null && ind.independentGlassboxRun(SAMPLE.prompt, 0, weightsBytes) === null],
    ["steps beyond context", () => page.certifiedGlassboxRun(engine, model, SAMPLE.prompt, 513) === null && ind.independentGlassboxRun(SAMPLE.prompt, 513, weightsBytes) === null],
    ["steps negative", () => page.certifiedGlassboxRun(engine, model, SAMPLE.prompt, -1) === null && ind.independentGlassboxRun(SAMPLE.prompt, -1, weightsBytes) === null],
    ["steps fractional", () => page.certifiedGlassboxRun(engine, model, SAMPLE.prompt, 1.5) === null && ind.independentGlassboxRun(SAMPLE.prompt, 1.5, weightsBytes) === null],
    ["steps string", () => page.certifiedGlassboxRun(engine, model, SAMPLE.prompt, "12") === null && ind.independentGlassboxRun(SAMPLE.prompt, "12", weightsBytes) === null],
    ["changed weight byte (page)", () => page.certifiedGlassboxRun(engine, badModel, SAMPLE.prompt, SAMPLE.steps) === null && page.verifyGlassboxCertificate(engine, badModel, SAMPLE.prompt, sampleCert) === false],
    ["changed weight byte (independent)", () => ind.independentGlassboxRun(SAMPLE.prompt, SAMPLE.steps, oneFlip) === null && ind.independentVerifyGlassbox(SAMPLE.prompt, sampleCert, oneFlip) !== null],
    ["non-GGUF model spec", () => page.certifiedGlassboxRun(engine, { kind: "json" }, SAMPLE.prompt, SAMPLE.steps) === null],
    ["truncated weights bytes", () => ind.independentGlassboxRun(SAMPLE.prompt, SAMPLE.steps, weightsBytes.slice(0, 16)) === null],
  ];
  for (const [label, test] of generationCases) refusal(`out-of-fragment (${label})`, test());

  // Cross-shape in both directions with shipped non-glassbox layers.
  const alice = "The AliceAbleAlpha stall has 4 apples for sale.";
  const num = "answer with only the number.";
  const prosePrompt = `report:\n${alice}\nq: How many apples does AliceAbleAlpha have? ${num}\na: `;
  const longPrompt = `document:\nAliceAbleAlpha has 4 apples.\nq: How many apples does AliceAbleAlpha have? ${num}\na: `;
  const multiPrompt = `reports:\n${alice}\n---\n${alice}\nq: How many apples are there in total across all reports? ${num}\na: `;
  const latentPrompt = "machine:\nx = 1\ny = 2\nz = 3\nprogram:\ninc x\nq: What is x after all steps? answer with only the number.\na: ";
  const proseCert = page.certifiedProseContext(prosePrompt);
  const longCert = page.certifiedLongContext(longPrompt);
  const multiCert = page.certifiedMultiReport(multiPrompt);
  const latentCert = page.certifiedLatentStep(latentPrompt);
  refusal("glassbox layer refuses prose certificate",
    proseCert !== null && page.verifyGlassboxCertificate(engine, model, prosePrompt, proseCert) === false
    && ind.independentVerifyGlassbox(prosePrompt, proseCert, weightsBytes) !== null);
  refusal("glassbox layer refuses long-context certificate",
    longCert !== null && page.verifyGlassboxCertificate(engine, model, longPrompt, longCert) === false
    && ind.independentVerifyGlassbox(longPrompt, longCert, weightsBytes) !== null);
  refusal("glassbox layer refuses multi-report certificate",
    multiCert !== null && page.verifyGlassboxCertificate(engine, model, multiPrompt, multiCert) === false
    && ind.independentVerifyGlassbox(multiPrompt, multiCert, weightsBytes) !== null);
  refusal("glassbox layer refuses latent-step certificate",
    latentCert !== null && page.verifyGlassboxCertificate(engine, model, latentPrompt, latentCert) === false
    && ind.independentVerifyGlassbox(latentPrompt, latentCert, weightsBytes) !== null);
  refusal("prose verifier refuses glassbox certificate",
    page.verifyProseContextCertificate(prosePrompt, sampleCert) === false);
  refusal("long-context verifier refuses glassbox certificate",
    page.verifyLongContextCertificate(longPrompt, sampleCert) === false);
  refusal("multi-report verifier refuses glassbox certificate",
    page.verifyMultiReportCertificate(multiPrompt, sampleCert) === false);
  refusal("latent-step verifier refuses glassbox certificate",
    page.verifyLatentStepCertificate(latentPrompt, sampleCert) === false);
}
if (refusalCount === refusalTotal) ok(`${refusalCount}/${refusalTotal} malformed, out-of-fragment and cross-shape cases refused by both implementations`);

// ── receipt ─────────────────────────────────────────────────────────────────
const receipt = {
  kind: "rarext.glassbox-eval.v1",
  generatedAt: new Date().toISOString(),
  command: "node tools/rank/eval-glassbox.mjs",
  artifact: {
    weights: pins.weights,
    engine: pins.engine,
    weightsBytes: pins.weightsBytes,
    context: pins.context,
  },
  manifest,
  suite: {
    n: suiteTasks.length,
    certified,
    pageVerified,
    independentVerified,
    modelExact: exact,
    modelAccuracy: suiteTasks.length ? exact / suiteTasks.length : 0,
    families: Object.fromEntries(byFamily),
  },
  coverage: {
    totalPositions,
    totalWitnesses,
    attentionWitnessesPerPosition: manifest.layers,
    totalAttentionWitnesses: attentionWitnessesChecked,
    layersPerPosition: manifest.layers,
    totalGeneratedTokens: totalGenerated,
    totalLogitRoots: logitRootsChecked,
    topAlternativesPerToken: Math.min(8, manifest.vocab),
    totalTopAlternativeEntries: topEntriesChecked,
    totalLinearMacs,
    totalAttentionMacs,
    totalMacs,
    linearMacsPerPosition: linearMacsPerPositionSeen,
    minPositions,
    maxPositions,
    positionsChecked,
    layerWitnessesChecked,
    attentionWitnessesChecked,
    tokenEntriesChecked,
    sample: sampleCoverage,
  },
  longRun,
  determinism,
  engineAgreement: {
    runs: engineAgreed,
    greedyTokenIdsMatched: tokenIdsMatched,
    topTokenIdsMatched: topIdsMatched,
    maxLogprobDiff,
    maxTopLogprobDiff,
  },
  mutations: { total: mutationTotal, rejectedByBoth: mutationRejected, representatives: 3 },
  refusals: { total: refusalTotal, refusedByBoth: refusalCount },
  failures,
};
writeFileSync(OUT, JSON.stringify(receipt, null, 2) + "\n");

console.log(`\nGLASSBOX RUNS: ${certified}/${suiteTasks.length} traces certified · ${pageVerified}/${suiteTasks.length} page-verified · ${independentVerified}/${suiteTasks.length} independently re-verified · ${mutationRejected}/${mutationTotal} mutations rejected · ${refusalCount}/${refusalTotal} refusals · model exact ${exact}/${suiteTasks.length} · ${failures === 0 ? "0 false accepts" : `${failures} FAILURES`}`);
console.log(`wrote ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
