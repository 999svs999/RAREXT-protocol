#!/usr/bin/env node
/**
 * prose-context-tasks.mjs — the ONE generator for certified PROSE context QA.
 *
 * The long-context suite owns pure fact sentences. This suite owns prose
 * reports: fact sentences interleaved with named distractor sentences (market
 * hours, weather, a band, lanterns). The generator builds the document and its
 * gold from its own in-memory fact table, never from the page's parser; the
 * page's `certifiedProseContext` owns the certificate and the independent
 * verifier re-derives every answer with different algorithms.
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { finalWordAnswerOk, numericAnswerOk } from "./rival-fairness.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, "..", "..", "apps", "web", "public");
const { PROSE_CONTEXT_FAMILIES } = await import(pathToFileURL(join(WEB, "entangled.js")).href);

export const FAMILIES = PROSE_CONTEXT_FAMILIES.map((f) => ({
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
const DISTRACTOR_SHAPES = ["band", "close", "lanterns", "open", "weather"];
const WEATHER_WORDS = ["sunny", "cloudy", "rainy", "windy", "foggy"];
const BAND_WORDS = ["jazz", "folk", "brass", "choral", "strings"];
const LANTERN_COLORS = ["red", "gold", "blue", "green", "white"];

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
export function proseContextName(index) {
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

function makeDistractor(shape, rnd) {
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  switch (shape) {
    case "open": return { shape, text: `The market opens at ${1 + Math.floor(rnd() * 12)} in the morning.` };
    case "close": return { shape, text: `The market closes at ${1 + Math.floor(rnd() * 12)} in the evening.` };
    case "weather": return { shape, text: `The weather is ${pick(WEATHER_WORDS)} today.` };
    case "band": return { shape, text: `A band plays ${pick(BAND_WORDS)} near the gate.` };
    case "lanterns": return { shape, text: `The lanterns are ${pick(LANTERN_COLORS)} this week.` };
    default: throw new Error(`unknown distractor shape ${shape}`);
  }
}

/**
 * Build a prose report and its own fact table, without using the page's
 * parser. Every fact count is unique within the object, so max/min/rank are
 * always decidable; distractors are named and counted by shape.
 */
export function makeProseContextDocument(nFacts, seed, object, nDistractors = Math.floor(nFacts / 3)) {
  if (!Number.isInteger(nFacts) || nFacts < 2 || nFacts > 10000) throw new Error("fact count outside 2..10000");
  if (!Number.isInteger(nDistractors) || nDistractors < 1) throw new Error("need at least one distractor sentence");
  const rnd = mulberry32(seed);
  const order = shuffled(nFacts, rnd);
  const counts = shuffled(nFacts, rnd).map((c) => c + 1);
  const facts = order.map((index, i) => ({
    name: proseContextName(index),
    count: counts[i],
    object,
    index,
    line: null,
    text: `The ${proseContextName(index)} stall has ${counts[i]} ${object} for sale.`,
  }));
  const distractors = { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 };
  const distractorLines = Array.from({ length: nDistractors }, (_, i) => {
    const shape = DISTRACTOR_SHAPES[(i + Math.floor(rnd() * DISTRACTOR_SHAPES.length)) % DISTRACTOR_SHAPES.length];
    const made = makeDistractor(shape, rnd);
    distractors[made.shape] += 1;
    return made.text;
  });
  const items = [
    ...facts.map((f) => ({ kind: "fact", fact: f })),
    ...distractorLines.map((text) => ({ kind: "distractor", text })),
  ];
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  const lines = items.map((item, line) => {
    if (item.kind === "fact") {
      item.fact.line = line;
      return item.fact.text;
    }
    return item.text;
  });
  const text = lines.join("\n");
  return {
    text,
    facts: facts.map(({ text: _text, ...fact }) => fact),
    lines,
    lineCount: lines.length,
    chars: text.length,
    factsCount: facts.length,
    distractorCount: distractorLines.length,
    distractors,
  };
}

/** The generator's OWN arithmetic, never the shipped module's. */
function goldFor(kind, facts, params) {
  const relevant = facts.filter((f) => f.object === params.object);
  if (!relevant.length) return null;
  if (kind === "prose-fact-lookup") {
    return String(relevant.find((f) => f.name === params.name)?.count ?? null);
  }
  if (kind === "prose-fact-max-name" || kind === "prose-fact-min-name") {
    const counts = relevant.map((f) => f.count);
    if (new Set(counts).size !== counts.length) return null;
    return relevant.reduce((best, f) => kind === "prose-fact-max-name"
      ? (f.count > best.count ? f : best)
      : (f.count < best.count ? f : best)).name;
  }
  if (kind === "prose-fact-total") {
    const total = relevant.reduce((sum, f) => sum + f.count, 0);
    return Number.isSafeInteger(total) ? String(total) : null;
  }
  if (kind === "prose-fact-rank-name") {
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
  if (kind === "prose-fact-count-above") {
    return String(relevant.filter((f) => f.count > params.threshold).length);
  }
  if (kind === "prose-fact-difference") {
    const first = relevant.find((f) => f.name === params.name1);
    const second = relevant.find((f) => f.name === params.name2);
    if (!first || !second || first.count < second.count) return null;
    return String(first.count - second.count);
  }
  return null;
}

function questionFor(kind, params) {
  switch (kind) {
    case "prose-fact-lookup": return `How many ${params.object} does ${params.name} have?`;
    case "prose-fact-max-name": return `Who has the most ${params.object}?`;
    case "prose-fact-min-name": return `Who has the fewest ${params.object}?`;
    case "prose-fact-total": return `How many ${params.object} are there in total?`;
    case "prose-fact-rank-name": return `Who has the ${params.ordinal} most ${params.object}?`;
    case "prose-fact-count-above": return `How many people have more than ${params.threshold} ${params.object}?`;
    case "prose-fact-difference": return `How many more ${params.object} does ${params.name1} have than ${params.name2}?`;
    default: return null;
  }
}

function taskFrom(family, document, params, id) {
  const question = questionFor(family.kind, params);
  if (!question) return null;
  const gold = goldFor(family.kind, document.facts, params);
  if (gold === null) return null;
  const prompt = `report:\n${document.text}\nq: ${question} ${CONTRACT_TEXT[family.contract]}\na: `;
  return {
    id,
    family: family.kind,
    contract: family.contract,
    steps: family.steps,
    params,
    documentLines: document.lineCount,
    documentChars: document.chars,
    factsCount: document.factsCount,
    distractorCount: document.distractorCount,
    distractors: { ...document.distractors },
    prompt,
    gold,
  };
}

/** A balanced suite: every family, prose with distractors, independent golds. */
export function proseContextTasks(perFamily = 5, seed = 0x9e0c0a17) {
  const tasks = [];
  for (let familyIndex = 0; familyIndex < PROSE_CONTEXT_FAMILIES.length; familyIndex += 1) {
    const family = PROSE_CONTEXT_FAMILIES[familyIndex];
    for (let i = 0; i < perFamily; i += 1) {
      const nFacts = 12 + ((i * 3) % 9);
      const nDistractors = 4 + ((i + familyIndex) % 5);
      const object = OBJECTS[(i + familyIndex) % OBJECTS.length];
      const document = makeProseContextDocument(nFacts, seed + tasks.length * 977 + familyIndex * 101, object, nDistractors);
      const relevant = document.facts.filter((f) => f.object === object);
      const ranked = [...relevant].sort((a, b) => b.count - a.count);
      let params;
      switch (family.kind) {
        case "prose-fact-lookup": params = { name: relevant[(i * 3) % relevant.length].name, object }; break;
        case "prose-fact-max-name":
        case "prose-fact-min-name":
        case "prose-fact-total": params = { object }; break;
        case "prose-fact-rank-name": params = { object, ordinal: ORDINALS[1 + (i % 3)] }; break;
        case "prose-fact-count-above": params = { object, threshold: 2 + i * 3 }; break;
        case "prose-fact-difference": params = { object, name1: ranked[0].name, name2: ranked[1].name }; break;
        default: params = { object };
      }
      const task = taskFrom(family, document, params, `${family.kind}-${i + 1}`);
      if (task) tasks.push(task);
    }
  }
  return tasks;
}

/** 10,000 sentences (7,000 facts + 3,000 distractors): the model cannot hold this. */
export function proseContextScaleTasks(factCount = 7000, distractorCount = 3000, seed = 0x9e0c0a17) {
  const document = makeProseContextDocument(factCount, seed, "apples", distractorCount);
  const facts = document.facts;
  const byLine = [...facts].sort((a, b) => a.line - b.line);
  const ranked = [...facts].sort((a, b) => b.count - a.count);
  const specs = [
    { kind: "prose-fact-lookup", params: { object: "apples", name: byLine[byLine.length - 1].name } },
    { kind: "prose-fact-max-name", params: { object: "apples" } },
    { kind: "prose-fact-min-name", params: { object: "apples" } },
    { kind: "prose-fact-total", params: { object: "apples" } },
    { kind: "prose-fact-rank-name", params: { object: "apples", ordinal: "tenth" } },
    { kind: "prose-fact-count-above", params: { object: "apples", threshold: factCount - 50 } },
    { kind: "prose-fact-difference", params: { object: "apples", name1: ranked[0].name, name2: ranked[1].name } },
  ];
  return specs.map(({ kind, params }, i) => taskFrom(
    PROSE_CONTEXT_FAMILIES.find((f) => f.kind === kind), document, params, `prose-scale-${i + 1}-${kind}`,
  )).filter(Boolean);
}

/** Every name the generator can place in a document. */
export const ALL_NAMES = Array.from({ length: 10000 }, (_, i) => proseContextName(i));

/** The same final-value rule as every other live comparison. */
export function proseContextAnswerOk(got, gold, contract) {
  return contract === "name"
    ? finalWordAnswerOk(got, gold, ALL_NAMES)
    : numericAnswerOk(got, gold);
}
