/**
 * stacked-eval-pool.mjs — a minimal fixed-size worker pool. Jobs are posted to
 * idle workers; results resolve in INPUT ORDER regardless of completion order,
 * so the harness's deterministic aggregation and stdout are unchanged.
 */
import { Worker } from "node:worker_threads";

export function createPool(workerFile, size) {
  const workers = Array.from({ length: size }, () => new Worker(workerFile));
  const idle = workers.slice();
  return {
    /** Run jobs (arrays of plain postable objects); results in input order. */
    run(jobs) {
      return new Promise((resolveAll, rejectAll) => {
        const results = new Array(jobs.length);
        let next = 0;
        let done = 0;
        let failed = false;
        const finish = () => {
          if (done === jobs.length) resolveAll(results);
        };
        const dispatch = () => {
          while (!failed && idle.length > 0 && next < jobs.length) {
            const worker = idle.pop();
            const index = next;
            next += 1;
            const cleanup = () => {
              worker.off("message", onMessage);
              worker.off("error", onError);
              idle.push(worker);
            };
            const onMessage = (message) => {
              cleanup();
              results[index] = message;
              done += 1;
              finish();
              dispatch();
            };
            const onError = (error) => {
              cleanup();
              failed = true;
              rejectAll(error);
            };
            worker.on("message", onMessage);
            worker.on("error", onError);
            worker.postMessage(jobs[index]);
          }
        };
        dispatch();
      });
    },
    /** Post one job to every worker and wait for all acknowledgements. */
    broadcast(job) {
      return Promise.all(workers.map((worker) => new Promise((resolve, reject) => {
        const cleanup = () => {
          worker.off("message", onMessage);
          worker.off("error", onError);
        };
        const onMessage = () => { cleanup(); resolve(); };
        const onError = (error) => { cleanup(); reject(error); };
        worker.once("message", onMessage);
        worker.once("error", onError);
        worker.postMessage(job);
      })));
    },
    async close() {
      await Promise.all(workers.map((worker) => worker.terminate()));
    },
  };
}
