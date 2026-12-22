/**
 * glassbox-eval-worker.mjs — one worker of the glassbox eval pool. Loads the
 * page module, the independent verifier and the digest-pinned artifacts ONCE,
 * then serves "task" and "mutation" jobs through the shared functions — the
 * same code the sequential path runs, so results cannot differ.
 */
import { parentPort } from "node:worker_threads";
import { loadModules, computeTask, computeMutation } from "./glassbox-eval-shared.mjs";

const { page, ind, engine, model, weightsBytes } = await loadModules();

// The three representative certificates are broadcast once per worker instead
// of re-serialized with every mutation job.
let representatives = null;

parentPort.on("message", (job) => {
  try {
    if (job.kind === "init") {
      representatives = job.representatives;
      parentPort.postMessage({ id: "init", ok: true });
    } else if (job.kind === "task") {
      parentPort.postMessage(computeTask(page, ind, engine, model, weightsBytes, job.task));
    } else if (job.kind === "mutation") {
      const rep = job.envelope !== undefined
        ? { prompt: job.prompt, envelope: job.envelope }
        : representatives[job.repIndex];
      const result = computeMutation(
        page, ind, engine, model, weightsBytes, rep.prompt, rep.envelope, job.label,
      );
      result.id = job.label;
      parentPort.postMessage(result);
    } else {
      parentPort.postMessage({ id: job.id ?? null, error: `unknown job kind: ${job.kind}` });
    }
  } catch (error) {
    parentPort.postMessage({ id: job.id ?? job.label ?? null, error: String(error) });
  }
});
