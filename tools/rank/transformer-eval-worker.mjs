/**
 * transformer-eval-worker.mjs — one worker of the transformer-run eval pool. Loads the page
 * module and the independent verifier module ONCE, then serves "task" and
 * "mutation" jobs through the shared functions — the same code the sequential
 * path runs, so results cannot differ.
 */
import { parentPort } from "node:worker_threads";
import { loadModules, computeTask, computeMutation } from "./transformer-eval-shared.mjs";

const { page, ind } = await loadModules();

// The valid certificate envelope is broadcast once per worker instead of
// re-serialized with every mutation job.
let storedEnvelope = null;

parentPort.on("message", (job) => {
  try {
    if (job.kind === "init") {
      storedEnvelope = job.envelope;
      parentPort.postMessage({ id: "init", ok: true });
    } else if (job.kind === "task") {
      parentPort.postMessage(computeTask(page, ind, job.task));
    } else if (job.kind === "mutation") {
      const envelope = job.envelope ?? storedEnvelope;
      const result = computeMutation(page, ind, envelope, job.label);
      result.id = job.label;
      parentPort.postMessage(result);
    } else {
      parentPort.postMessage({ id: job.id ?? null, error: `unknown job kind: ${job.kind}` });
    }
  } catch (error) {
    parentPort.postMessage({ id: job.id ?? job.label ?? null, error: String(error) });
  }
});
