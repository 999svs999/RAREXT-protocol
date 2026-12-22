/**
 * glassbox-eval-shared.mjs — the SINGLE implementation of every expensive call
 * in the glassbox eval, used by BOTH the sequential path and the worker pool
 * (stacked-eval-pool.mjs). The worker and the eval script call exactly these
 * functions, so the two paths cannot drift: same calls, same order, same
 * results, byte-identical receipt.
 *
 * Nothing here trusts the certificate: the page verifier recomputes the whole
 * trace from the verified weights, the independent verifier re-reads the GGUF
 * and rebuilds the dense factors itself, and the engine re-runs the prompt.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "..", "..", "apps", "web", "public");

/**
 * Every expensive per-task call, in the harness's order: certify, page-verify,
 * independent-verify, the prompt token ids, and the engine's own greedy run
 * for agreement. Pure given (page, ind, engine, model, weightsBytes, task).
 */
export function computeTask(page, ind, engine, model, weightsBytes, task) {
  const cert = page.certifiedGlassboxRun(engine, model, task.prompt, task.steps);
  const result = {
    id: task.id,
    cert,
    ids: cert ? engine.encode(model, task.prompt) : null,
    pageOk: false,
    indWhy: "not verified",
    engineRun: null,
  };
  if (!cert) return result;
  result.pageOk = page.verifyGlassboxCertificate(engine, model, task.prompt, cert);
  result.indWhy = ind.independentVerifyGlassbox(task.prompt, cert, weightsBytes);
  result.engineRun = engine.run(model, {
    prompt: task.prompt, steps: task.steps, temperature: 0, logprobs: true, topLogprobs: 8,
  });
  return result;
}

/**
 * The 19 mutations of a valid glassbox certificate (× 3 representative tasks
 * in the harness). Each entry mutates the envelope in place; both
 * implementations must refuse the result.
 */
export const glassboxMutations = [
  ["answer text", (c) => { c.text = `${c.text}0`; }],
  ["prompt digest", (c) => { c.proof.prompt = "0".repeat(64); }],
  ["shape", (c) => { c.proof.shape = "latent-step"; }],
  ["token id", (c) => { c.proof.tokens[0].id = (c.proof.tokens[0].id + 1) % c.proof.model.vocab; }],
  ["token logprob", (c) => { c.proof.tokens[0].logprob += 1e-9; }],
  ["top token", (c) => { c.proof.tokens[1].top[1].token = (c.proof.tokens[1].top[1].token + 1) % c.proof.model.vocab; }],
  ["top logprob", (c) => { c.proof.tokens[1].top[1].logprob += 1e-9; }],
  ["top-8 last logprob", (c) => { c.proof.tokens[1].top[7].logprob += 1e-9; }],
  ["full-vocabulary logit digest", (c) => {
    const d = c.proof.tokens[0].logitRoot;
    c.proof.tokens[0].logitRoot = (d[0] === "0" ? "1" : "0") + d.slice(1);
  }],
  ["first position layer witness", (c) => {
    const d = c.proof.positions[0].layers[0];
    c.proof.positions[0].layers[0] = (d[0] === "0" ? "1" : "0") + d.slice(1);
  }],
  ["first position attention witness", (c) => {
    const d = c.proof.positions[0].attention[0];
    c.proof.positions[0].attention[0] = (d[0] === "0" ? "1" : "0") + d.slice(1);
  }],
  ["last position last layer witness", (c) => {
    const i = c.proof.positions.length - 1;
    const j = c.proof.positions[i].layers.length - 1;
    const d = c.proof.positions[i].layers[j];
    c.proof.positions[i].layers[j] = d.slice(0, -1) + (d.endsWith("0") ? "1" : "0");
  }],
  ["position token", (c) => { c.proof.positions[0].token = (c.proof.positions[0].token + 1) % c.proof.model.vocab; }],
  ["compute total MACs", (c) => { c.proof.compute.totalMacs += 1; }],
  ["compute witnesses", (c) => { c.proof.compute.witnesses += 1; }],
  ["compute attention witnesses", (c) => { c.proof.compute.attentionWitnesses += 1; }],
  ["trace root", (c) => { c.proof.traceRoot = "0".repeat(64); }],
  ["provenance training data", (c) => { c.proof.model.provenance.trainingData = "public"; }],
  ["extra envelope key", (c) => { c.extra = true; }],
];

/**
 * One mutation check against one representative prompt: clone the valid
 * certificate envelope, apply the named mutation, and ask BOTH implementations
 * to refuse it. Pure given (page, ind, engine, model, weightsBytes, prompt,
 * envelope, label).
 */
export function computeMutation(page, ind, engine, model, weightsBytes, prompt, envelope, label) {
  const changed = JSON.parse(JSON.stringify(envelope));
  const entry = glassboxMutations.find(([name]) => name === label);
  if (!entry) throw new Error(`unknown mutation label: ${label}`);
  entry[1](changed);
  return {
    id: label,
    pageRejected: page.verifyGlassboxCertificate(engine, model, prompt, changed) === false,
    independentRejected: ind.independentVerifyGlassbox(prompt, changed, weightsBytes) !== null,
  };
}

/** Load every module and artifact once (used by the worker). */
export async function loadModules() {
  const page = await import(pathToFileURL(join(WEB, "entangled.js")).href);
  const ind = await import(pathToFileURL(join(HERE, "independent-glassbox-verifier.mjs")).href);
  const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
  const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
  const loaded = await page.loadEntangledModel({ engineSource, weightsBytes });
  return { page, ind, engine: loaded.engine, model: loaded.model, weightsBytes };
}
