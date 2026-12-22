/**
 * stacked-eval-shared.mjs — the SINGLE implementation of every expensive check
 * in the stacked-transformer eval, used by BOTH the sequential path and the
 * worker pool. The worker file and the eval script call exactly these
 * functions, so the two paths cannot drift: same calls, same order, same
 * results, byte-identical receipt.
 *
 * Nothing here trusts the certificate: every value is recomputed from the
 * committed spec and dataset by the page implementation and the independent
 * implementation, exactly as the sequential harness did.
 */
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");

export const canonical = (value) => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
};

/**
 * The 69 mutations of a valid stacked certificate. Each entry mutates the
 * certificate envelope in place; both implementations must refuse the result.
 * The LayerNorm-beta entry deletes the tensor key outright (that defect is the
 * mutation), matching the original harness's special case.
 */
export const stackedMutations = [
  ["proof shape", (c) => { c.proof.shape = "transformer-training-run"; }],
  ["plan root", (c) => { c.proof.planRoot = flip(c.proof.planRoot); }],
  ["trace root", (c) => { c.proof.traceRoot = flip(c.proof.traceRoot); }],
  ["spec activation", (c) => { c.proof.spec.activation = "relu"; }],
  ["spec attention", (c) => { c.proof.spec.attention = "causal-single-head"; }],
  ["spec batchSize", (c) => { c.proof.spec.batchSize += 1; }],
  ["spec dim", (c) => { c.proof.spec.dim += 1; }],
  ["spec heads", (c) => { c.proof.spec.heads += 1; }],
  ["spec hidden", (c) => { c.proof.spec.hidden += 1; }],
  ["spec layers", (c) => { c.proof.spec.layers += 1; }],
  ["spec normEps", (c) => { c.proof.spec.normEps *= 2; }],
  ["spec seed", (c) => { c.proof.spec.seed += 1; }],
  ["spec steps", (c) => { c.proof.spec.steps += 1; }],
  ["spec vocab", (c) => { c.proof.spec.vocab += 1; }],
  ["spec window", (c) => { c.proof.spec.window += 1; }],
  ["optimizer name", (c) => { c.proof.spec.optimizer.name = "sgd"; }],
  ["optimizer lr", (c) => { c.proof.spec.optimizer.lr += 0.001; }],
  ["optimizer beta1", (c) => { c.proof.spec.optimizer.beta1 += 0.001; }],
  ["optimizer beta2", (c) => { c.proof.spec.optimizer.beta2 += 0.0001; }],
  ["optimizer eps", (c) => { c.proof.spec.optimizer.eps *= 2; }],
  ["optimizer weightDecay", (c) => { c.proof.spec.optimizer.weightDecay += 0.001; }],
  ["optimizer clipNorm", (c) => { c.proof.spec.optimizer.clipNorm += 0.1; }],
  ["dataset root", (c) => { c.proof.dataset.root = flip(c.proof.dataset.root); }],
  ["dataset example input", (c) => {
    c.proof.dataset.examples[0].input[0] =
      (c.proof.dataset.examples[0].input[0] + 1) % c.proof.spec.vocab;
  }],
  ["dataset example target", (c) => {
    c.proof.dataset.examples[0].target =
      (c.proof.dataset.examples[0].target + 1) % c.proof.spec.vocab;
  }],
  ["dataset example removed", (c) => { c.proof.dataset.examples.pop(); }],
  ["dataset example extra key", (c) => { c.proof.dataset.examples[0].note = "x"; }],
  ["init paramRoot", (c) => { c.proof.init.paramRoot = flip(c.proof.init.paramRoot); }],
  ["init token embedding", (c) => { c.proof.init.parameters.E[0] += 1e-6; }],
  ["init positional embedding", (c) => { c.proof.init.parameters.P[0] += 1e-6; }],
  ["init attention weight", (c) => { c.proof.init.parameters["L0.Wq"][0] += 1e-6; }],
  ["init layernorm gamma", (c) => { c.proof.init.parameters["L0.ln1g"][0] += 1e-6; }],
  ["init second-layer value weight", (c) => { c.proof.init.parameters["L1.Wv"][0] += 1e-6; }],
  ["final paramRoot", (c) => { c.proof.final.paramRoot = flip(c.proof.final.paramRoot); }],
  ["final token embedding", (c) => { c.proof.final.parameters.E[0] += 1e-6; }],
  ["final output weight", (c) => { c.proof.final.parameters.Wout[0] += 1e-6; }],
  ["final layer2 key weight", (c) => { c.proof.final.parameters["L1.Wk"][0] += 1e-6; }],
  ["final layer2 layernorm beta", (c) => { delete c.proof.final.parameters["L1.ln2b"]; }],
  ["final output bias", (c) => { c.proof.final.parameters.bout[0] += 1e-6; }],
  ["step index", (c) => { c.proof.steps[0].index = 1; }],
  ["step batch index", (c) => {
    c.proof.steps[0].batch[0] = (c.proof.steps[0].batch[0] + 1) % c.proof.dataset.examples.length;
  }],
  ["step loss", (c) => { c.proof.steps[0].loss += 1e-9; }],
  ["step gradNorm", (c) => { c.proof.steps[0].gradNorm += 1e-9; }],
  ["step forwardRoot", (c) => { c.proof.steps[0].forwardRoot = flip(c.proof.steps[0].forwardRoot); }],
  ["step gradRoot", (c) => { c.proof.steps[0].gradRoot = flip(c.proof.steps[0].gradRoot); }],
  ["step updateRoot", (c) => { c.proof.steps[0].updateRoot = flip(c.proof.steps[0].updateRoot); }],
  ["step optimizerRoot", (c) => { c.proof.steps[0].optimizerRoot = flip(c.proof.steps[0].optimizerRoot); }],
  ["step paramRoot", (c) => { c.proof.steps[0].paramRoot = flip(c.proof.steps[0].paramRoot); }],
  ["forward attention digest", (c) => { c.proof.steps[0].forward[0].layers[0].attn = flip(c.proof.steps[0].forward[0].layers[0].attn); }],
  ["forward context digest", (c) => { c.proof.steps[0].forward[0].layers[0].context = flip(c.proof.steps[0].forward[0].layers[0].context); }],
  ["forward hidden digest", (c) => { c.proof.steps[0].forward[0].layers[0].hidden = flip(c.proof.steps[0].forward[0].layers[0].hidden); }],
  ["forward out digest", (c) => { c.proof.steps[0].forward[0].layers[0].out = flip(c.proof.steps[0].forward[0].layers[0].out); }],
  ["forward second-layer attn", (c) => { c.proof.steps[0].forward[0].layers[1].attn = flip(c.proof.steps[0].forward[0].layers[1].attn); }],
  ["forward logits digest", (c) => { c.proof.steps[0].forward[0].logits = flip(c.proof.steps[0].forward[0].logits); }],
  ["forward probs digest", (c) => { c.proof.steps[0].forward[0].probs = flip(c.proof.steps[0].forward[0].probs); }],
  ["forward example loss", (c) => { c.proof.steps[0].forward[0].loss += 1e-9; }],
  ["forward example index", (c) => {
    c.proof.steps[0].forward[0].example =
      (c.proof.steps[0].forward[0].example + 1) % c.proof.dataset.examples.length;
  }],
  ["forward layer removed", (c) => { c.proof.steps[0].forward[0].layers.pop(); }],
  ["last step loss", (c) => {
    const last = c.proof.steps[c.proof.steps.length - 1];
    last.loss += 1e-9;
  }],
  ["last forward attention", (c) => {
    const last = c.proof.steps[c.proof.steps.length - 1].forward.at(-1);
    last.layers[1].attn = flip(last.layers[1].attn);
  }],
  ["last step paramRoot", (c) => {
    const last = c.proof.steps[c.proof.steps.length - 1];
    last.paramRoot = flip(last.paramRoot);
  }],
  ["compute forwardMacs", (c) => { c.proof.compute.forwardMacs += 1; }],
  ["compute backwardMacs", (c) => { c.proof.compute.backwardMacs += 1; }],
  ["compute optimizerUpdates", (c) => { c.proof.compute.optimizerUpdates += 1; }],
  ["compute parameters", (c) => { c.proof.compute.parameters += 1; }],
  ["compute totalMacs", (c) => { c.proof.compute.totalMacs += 1; }],
  ["steps truncated", (c) => { c.proof.steps.pop(); }],
  ["extra proof key", (c) => { c.proof.extra = true; }],
  ["extra certificate key", (c) => { c.extra = true; }],
];

function flip(digest) {
  return (digest[0] === "0" ? "1" : "0") + digest.slice(1);
}

/**
 * Every expensive per-task call, in the harness's order: certify, page-verify,
 * independent-verify, independent re-run (byte-compare), repeat certification
 * (determinism), both plan roots, and the before/after page + independent
 * predictions for every held-out probe. Pure given (page, ind, task).
 */
export function computeTask(page, ind, task) {
  const cert = page.certifiedStackedTransformerTrainingRun(task.spec, task.dataset);
  const result = {
    id: task.id,
    cert,
    verifiedPage: false,
    whyInd: null,
    indEqual: false,
    againEqual: false,
    planPage: null,
    planInd: null,
    predictions: [],
  };
  if (!cert) return result;
  result.verifiedPage = page.verifyStackedTransformerTrainingCertificate(cert);
  result.whyInd = ind.independentVerifyStackedTransformerTraining(cert);
  const indRun = ind.independentStackedTransformerTrainingRun(task.spec, task.dataset);
  result.indEqual = !!indRun && canonical(indRun.proof) === canonical(cert.proof);
  const again = page.certifiedStackedTransformerTrainingRun(task.spec, task.dataset);
  result.againEqual = !!again && canonical(again.proof) === canonical(cert.proof);
  result.planPage = page.stackedTransformerTrainingPlanRoot(task.spec, task.dataset);
  result.planInd = ind.independentStackedTransformerTrainingPlanRoot(task.spec, task.dataset);
  result.predictions = task.probes.map((probe) => ({
    beforePred: page.stackedTransformerTrainingModelPredict(task.spec, cert.proof.init.parameters, probe.input),
    afterPage: page.stackedTransformerTrainingModelPredict(task.spec, cert.proof.final.parameters, probe.input),
    afterInd: ind.independentStackedTransformerTrainingPredict(task.spec, cert.proof.final.parameters, probe.input),
  }));
  return result;
}

/**
 * One mutation check: clone the valid certificate envelope, apply the named
 * mutation, and ask BOTH implementations to refuse it. Pure given
 * (page, ind, envelope, label).
 */
export function computeMutation(page, ind, envelope, label) {
  const changed = JSON.parse(JSON.stringify(envelope));
  const entry = stackedMutations.find(([name]) => name === label);
  if (!entry) throw new Error(`unknown mutation label: ${label}`);
  entry[1](changed);
  return {
    id: label,
    pageRejected: page.verifyStackedTransformerTrainingCertificate(changed) === false,
    indWhy: ind.independentVerifyStackedTransformerTraining(changed),
  };
}

/** Resolve the page and independent modules once (used by the worker). */
export async function loadModules() {
  const page = await import(pathToFileURL(join(REPO, "apps", "web", "public", "entangled.js")).href);
  const ind = await import(pathToFileURL(join(HERE, "independent-stacked-transformer-verifier.mjs")).href);
  return { page, ind };
}
