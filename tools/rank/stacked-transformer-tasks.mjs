#!/usr/bin/env node
/**
 * stacked-transformer-tasks.mjs — the ONE generator for STACKED TRANSFORMER
 * TRAINING tasks.
 *
 * A stacked-transformer-training-run certificate certifies one full
 * multi-head, multi-layer causal-attention training trajectory (with
 * LayerNorm), not the task's answer quality. This generator builds
 * deterministic held-out training tasks and computes each probe's gold answer
 * with its OWN rule functions, its own PRNG and its own dataset/PROBE builder.
 * It never calls the page's training layer, engine, verifier or optimizers.
 *
 * The input layout is [a, b, d0, d1]: the gold depends only on the first two
 * positions, while the last two positions are per-(a, b) held-out distractor
 * pairs. A stacked causal-attention stack must route the first positions to
 * the final prediction position instead of reading only the last token.
 */
export const FAMILIES = ["copya", "copyb", "copyplus"];
export const VOCAB = 8;
export const WINDOW = 4;
export const DIM = 4;
export const HEADS = 2;
export const HIDDEN = 8;
export const LAYERS = 2;
export const NORM_EPS = 1e-5;
export const BATCH_SIZE = 8;
export const STEPS = 384;
export const LR = 0.01;

const PAIR_LIMIT = 4;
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
export function stackedTransformerGold(family, a, b) {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0
    || a >= PAIR_LIMIT || b >= PAIR_LIMIT) return null;
  if (family === "copya") return a;
  if (family === "copyb") return b;
  if (family === "copyplus") return (a + 1) % 8;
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
  const base = (0x53544143 ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  const specSeed = base === 0 ? 1 : base;
  const dataSeed = (Math.imul(base ^ 0x2545f491, 0x85ebca6b) ^ 0x9e3779b9) >>> 0;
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
        const target = stackedTransformerGold(family, a, b);
        if (target === null) throw new Error("generator gold is null");
        examples.push({ input: [a, b, d0, d1], target });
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
      probes.push({ input: [a, b, d0, d1], gold: stackedTransformerGold(family, a, b) });
    }
  }
  const spec = {
    activation: "tanh",
    attention: "causal-multi-head",
    batchSize: BATCH_SIZE,
    dim: DIM,
    heads: HEADS,
    hidden: HIDDEN,
    layers: LAYERS,
    normEps: NORM_EPS,
    optimizer: {
      beta1: 0.9,
      beta2: 0.999,
      clipNorm: 5,
      eps: 1e-8,
      lr: LR,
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
export function stackedTransformerTasks(perFamily = 8) {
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

export function stackedTransformerAnswerOk(predicted, gold) {
  return Number.isInteger(predicted) && Number.isInteger(gold) && predicted === gold;
}
