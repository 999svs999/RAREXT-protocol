#!/usr/bin/env node
/**
 * training-tasks.mjs — the ONE generator for TRAINING RUN tasks.
 *
 * A training certificate certifies the run, not the task's answer quality:
 * the pre-committed spec, the dataset Merkle root, the seeded initialization,
 * every step's forward witnesses, gradients, optimizer state, parameter
 * updates, the final parameters and a Merkle trace root. This generator builds
 * deterministic held-out training tasks and computes each probe's gold answer
 * with its OWN rule functions, its own PRNG and its own dataset/PROBE builder.
 * It never calls the page's training layer, engine, verifier or optimizers.
 *
 * Two numbers are kept separate by the eval:
 *   - trace certification: whether a run certifies and independently verifies;
 *   - task accuracy: whether the certified final model predicts the
 *     generator's own golds on probes whose distractor pairs were never seen
 *     with that (a, b) pair in training.
 */
export const FAMILIES = ["sum8", "copyb", "diff8"];
export const VOCAB = 8;
export const WINDOW = 4;
export const DIM = 4;
export const HIDDEN = 16;
export const BATCH_SIZE = 8;
export const STEPS = 180;

const PAIR_LIMIT = 4; // a, b in 0..3
const DISTRACTORS_PER_PAIR = 8;

function generatorRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function intBelow(rng, n) {
  return Math.floor(rng() * n);
}

/** The generator's OWN gold arithmetic — no imported model or parser. */
export function trainingGold(family, a, b) {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0
    || a >= PAIR_LIMIT || b >= PAIR_LIMIT) return null;
  if (family === "sum8") return (a + b) % 8;
  if (family === "copyb") return b;
  if (family === "diff8") return (a - b + 8) % 8;
  return null;
}

function shuffle(rng, items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = intBelow(rng, i + 1);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

function buildTask(index, family) {
  const base = (0x52415245 ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  const specSeed = base === 0 ? 1 : base;
  const dataSeed = (Math.imul(base ^ 0x51ed270b, 0x85ebca6b) ^ 0xc2b2ae35) >>> 0;
  const rng = generatorRng(dataSeed);
  const examples = [];
  const seenByPair = new Map();
  for (let a = 0; a < PAIR_LIMIT; a += 1) {
    for (let b = 0; b < PAIR_LIMIT; b += 1) {
      const seen = new Set();
      for (let r = 0; r < DISTRACTORS_PER_PAIR; r += 1) {
        let d0, d1, key;
        do {
          d0 = intBelow(rng, VOCAB);
          d1 = intBelow(rng, VOCAB);
          key = d0 + "," + d1;
        } while (seen.has(key));
        seen.add(key);
        const target = trainingGold(family, a, b);
        if (target === null) throw new Error("generator gold is null");
        examples.push({ input: [d0, d1, a, b], target });
      }
      seenByPair.set(a + "," + b, seen);
    }
  }
  shuffle(rng, examples);
  const probes = [];
  for (let a = 0; a < PAIR_LIMIT; a += 1) {
    for (let b = 0; b < PAIR_LIMIT; b += 1) {
      const seen = seenByPair.get(a + "," + b);
      let d0, d1, key;
      do {
        d0 = intBelow(rng, VOCAB);
        d1 = intBelow(rng, VOCAB);
        key = d0 + "," + d1;
      } while (seen.has(key));
      seen.add(key);
      probes.push({ input: [d0, d1, a, b], gold: trainingGold(family, a, b) });
    }
  }
  const spec = {
    activation: "tanh",
    batchSize: BATCH_SIZE,
    dim: DIM,
    hidden: HIDDEN,
    optimizer: {
      beta1: 0.9,
      beta2: 0.999,
      clipNorm: 5,
      eps: 1e-8,
      lr: 0.05,
      name: "adamw",
      weightDecay: 0.0001,
    },
    seed: specSeed,
    steps: STEPS,
    vocab: VOCAB,
    window: WINDOW,
  };
  return {
    id: `${family}-${index}`,
    family,
    spec,
    dataset: examples,
    probes,
  };
}

/** Deterministic held-out suite: `perFamily` tasks for each family. */
export function trainingTasks(perFamily = 8) {
  if (!Number.isSafeInteger(perFamily) || perFamily < 0) return [];
  const tasks = [];
  let offset = 0;
  for (let round = 0; round < perFamily; round += 1) {
    for (const family of FAMILIES) {
      tasks.push(buildTask(offset, family));
      offset += 1;
    }
  }
  return tasks;
}

export function trainingAnswerOk(predicted, gold) {
  return Number.isInteger(predicted) && Number.isInteger(gold) && predicted === gold;
}
