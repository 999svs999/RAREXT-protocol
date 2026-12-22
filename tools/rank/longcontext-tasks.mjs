#!/usr/bin/env node
/**
 * longcontext-tasks.mjs — the ONE generator for certified long-context QA.
 *
 * The shipped page and the live evaluator must ask the SAME question, over the
 * SAME document bytes, with a gold computed independently of the page's parser.
 * This file owns the documents and the golds; `entangled.js` owns the answer
 * layer and the proof; `independent-longcontext-verifier.mjs` checks the proof
 * with its own parser and ranking algorithm.
 *
 * The document is a CONTROLLED natural language, not arbitrary prose: every
 * non-empty line has one sentence shape. That boundary is honest. What is
 * genuinely new is the SCALE — the document is far larger than the model's
 * 512-token window, and the certificate binds every byte of it.
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { finalWordAnswerOk, numericAnswerOk } from "./rival-fairness.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "..", "..", "apps", "web", "public");
const { LONG_CONTEXT_FAMILIES } = await import(pathToFileURL(join(WEB, "entangled.js")).href);

export const FAMILIES = LONG_CONTEXT_FAMILIES.map((f) => ({
  kind: f.kind,
  contract: f.contract,
  steps: f.steps,
  variants: f.variants.length,
}));

const OBJECTS = ["apples", "oranges", "marbles", "tickets", "cards", "shells"];
const BASE_NAMES = ["Alice", "Ben", "Cara", "Dan", "Elle", "Finn", "Gina", "Hugo", "Iris", "Jose", "Kai", "Lena", "Milo", "Nia", "Omar", "Pia", "Quinn", "Rex", "Sana", "Theo"];
const MIDDLE_NAMES = ["Able", "Baker", "Clark", "Drew", "Evans", "Frost", "Gale", "Hart", "Ives", "Jones", "Klein", "Lake", "Moss", "North", "Oak", "Pike", "Quill", "Reed", "Stone", "Tate"];
const TAIL_NAMES = ["Alpha", "Beta", "Cedar", "Dawn", "Elm", "Fern", "Glen", "Harbor", "Iris", "Jade", "Kite", "Lark", "Maple", "Nova", "Olive", "Pearl", "Quartz", "River", "Sage", "Tide", "Umber", "Vale", "Willow", "Yarrow", "Zephyr"];
const CONTRACT_TEXT = {
  number: "answer with only the number.",
  name: "answer with only the name.",
};
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Three CamelCase components give 20 × 20 × 25 = 10,000 unique names. */
export function longContextName(index) {
  const i = index % 10000;
  return BASE_NAMES[i % 20]
    + MIDDLE_NAMES[Math.floor(i / 20) % 20]
    + TAIL_NAMES[Math.floor(i / 400) % 25];
}

function shuffled(n, rnd) {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Build a document and its own fact table, without using the page's parser. */
export function makeLongContextDocument(n, seed, object) {
  if (!Number.isInteger(n) || n < 2 || n > 10000) throw new Error("document size outside 2..10000");
  const rnd = mulberry32(seed);
  const order = shuffled(n, rnd);
  const lines = order.map((index) => `${longContextName(index)} has ${index + 1} ${object}.`);
  const facts = order.map((index) => ({ name: longContextName(index), count: index + 1, object, index }));
  const text = lines.join("\n");
  return { text, facts, lines, lineCount: lines.length, chars: text.length };
}

/** The generator's OWN arithmetic, never the shipped module's. */
function goldFor(kind, facts, params) {
  const relevant = facts.filter((f) => f.object === params.object);
  if (!relevant.length) return null;
  if (kind === "fact-lookup") {
    return String(relevant.find((f) => f.name === params.name)?.count ?? null);
  }
  if (kind === "fact-max-name" || kind === "fact-min-name") {
    const counts = relevant.map((f) => f.count);
    if (new Set(counts).size !== counts.length) return null;
    return relevant.reduce((best, f) => kind === "fact-max-name"
      ? (f.count > best.count ? f : best)
      : (f.count < best.count ? f : best)).name;
  }
  if (kind === "fact-total") {
    const total = relevant.reduce((sum, f) => sum + f.count, 0);
    return Number.isSafeInteger(total) ? String(total) : null;
  }
  if (kind === "fact-rank-name") {
    const wanted = ORDINALS.indexOf(params.ordinal) + 1;
    const pool = [...relevant];
    for (let rank = 1; rank < wanted; rank += 1) {
      if (!pool.length) return null;
      const highest = pool.reduce((best, f) => f.count > best.count ? f : best);
      pool.splice(pool.indexOf(highest), 1);
    }
    if (!pool.length) return null;
    return pool.reduce((best, f) => f.count > best.count ? f : best).name;
  }
  if (kind === "fact-count-above") {
    return String(relevant.filter((f) => f.count > params.threshold).length);
  }
  if (kind === "fact-difference") {
    const first = relevant.find((f) => f.name === params.name1);
    const second = relevant.find((f) => f.name === params.name2);
    if (!first || !second || first.count < second.count) return null;
    return String(first.count - second.count);
  }
  return null;
}

function questionFor(kind, params) {
  switch (kind) {
    case "fact-lookup": return `How many ${params.object} does ${params.name} have?`;
    case "fact-max-name": return `Who has the most ${params.object}?`;
    case "fact-min-name": return `Who has the fewest ${params.object}?`;
    case "fact-total": return `How many ${params.object} are there in total?`;
    case "fact-rank-name": return `Who has the ${params.ordinal} most ${params.object}?`;
    case "fact-count-above": return `How many people have more than ${params.threshold} ${params.object}?`;
    case "fact-difference": return `How many more ${params.object} does ${params.name1} have than ${params.name2}?`;
    default: return null;
  }
}

function taskFrom(family, document, params, id) {
  const question = questionFor(family.kind, params);
  if (!question) return null;
  const gold = goldFor(family.kind, document.facts, params);
  if (gold === null) return null;
  const prompt = `${"document:\n"}${document.text}\nq: ${question} ${CONTRACT_TEXT[family.contract]}\na: `;
  return {
    id,
    family: family.kind,
    contract: family.contract,
    steps: family.steps,
    params,
    documentLines: document.lineCount,
    documentChars: document.chars,
    prompt,
    gold,
  };
}

/** A balanced suite: every family, with independently computed golds. */
export function longContextTasks(perFamily = 5, seed = 0x10c0a17) {
  const tasks = [];
  for (const family of LONG_CONTEXT_FAMILIES) {
    for (let i = 0; i < perFamily; i += 1) {
      const n = 12 + ((i * 3) % 9);
      const object = OBJECTS[(i + FAMILIES.findIndex((f) => f.kind === family.kind)) % OBJECTS.length];
      const document = makeLongContextDocument(n, seed + tasks.length * 977, object);
      const relevant = document.facts.filter((f) => f.object === object);
      const ranked = [...relevant].sort((a, b) => b.count - a.count);
      let params;
      switch (family.kind) {
        case "fact-lookup": params = { name: relevant[Math.floor(n / 2)].name, object }; break;
        case "fact-max-name":
        case "fact-min-name":
        case "fact-total": params = { object }; break;
        case "fact-rank-name": params = { object, ordinal: ORDINALS[1 + (i % 3)] }; break;
        case "fact-count-above": params = { object, threshold: 4 + i }; break;
        case "fact-difference": params = { object, name1: ranked[0].name, name2: ranked[1].name }; break;
        default: params = { object };
      }
      const task = taskFrom(family, document, params, `${family.kind}-${i + 1}`);
      if (task) tasks.push(task);
    }
  }
  return tasks;
}

/** 10,000 sentences: the model cannot hold this; the certificate can. */
export function longContextScaleTasks(n = 10000, seed = 0x10c0a17) {
  const document = makeLongContextDocument(n, seed, "apples");
  const relevant = document.facts;
  const ranked = [...relevant].sort((a, b) => b.count - a.count);
  const specs = [
    { kind: "fact-lookup", params: { object: "apples", name: document.facts[document.facts.length - 1].name } },
    { kind: "fact-max-name", params: { object: "apples" } },
    { kind: "fact-min-name", params: { object: "apples" } },
    { kind: "fact-total", params: { object: "apples" } },
    { kind: "fact-rank-name", params: { object: "apples", ordinal: "tenth" } },
    { kind: "fact-count-above", params: { object: "apples", threshold: 9800 } },
    { kind: "fact-difference", params: { object: "apples", name1: ranked[0].name, name2: ranked[1].name } },
  ];
  return specs.map(({ kind, params }, i) => taskFrom(
    LONG_CONTEXT_FAMILIES.find((f) => f.kind === kind), document, params, `scale-${i + 1}-${kind}`,
  )).filter(Boolean);
}

/** Every name the generator can place in a document. */
export const ALL_NAMES = Array.from({ length: 10000 }, (_, i) => longContextName(i));

/** The same final-value rule as every other live comparison. */
export function longContextAnswerOk(got, gold, contract) {
  return contract === "name"
    ? finalWordAnswerOk(got, gold, ALL_NAMES)
    : numericAnswerOk(got, gold);
}
