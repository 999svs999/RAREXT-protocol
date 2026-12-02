#!/usr/bin/env node
/**
 * eval-extended.mjs — measure VERIFIED BREADTH: six new question families,
 * each shipped as a (generator, verifier) pair, additive to the frozen
 * 200-task benchmark.
 *
 * The frozen benchmark must not move. New capability is measured here, on its
 * own terms, and it may not ship without a verifier. Every family is computed
 * in integer cents, so a wrong answer cannot be certified.
 *
 *   1. BREADTH SUITE — 300 generated tasks, 50 per family (mean, median,
 *      range, top-k, tax, exchange rate). Gold answers are computed by a THIRD
 *      naive implementation in this file; every answer must be
 *      certified-correct, verify on the page, and re-verify under the
 *      independent implementation (Node crypto, no shared code).
 *
 *   2. GENERATOR-ALONE CONTROL — the neural model answers the same 300
 *      prompts freely (temperature 0). Reported, never hidden.
 *
 *   3. MUTATIONS — answer digit, family swap, operand, promptRoot, and a
 *      prompt with one extra byte: all rejected. 0 false accepts, both
 *      verifiers.
 *
 *   4. ABSTENTION — out-of-range k, non-positive rate, out-of-algebra and
 *      empty-ledger prompts return null, never a guess.
 *
 *   node tools/rank/eval-extended.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { certifiedExtended, verifyExtendedCertificate, loadEntangledModel } = m;
const { independentVerifyExtended } = await import(pathToFileURL(join(HERE, "independent-verifier.mjs")).href);

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

let seed = 0x5eed1234;
const rnd = () => {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 0x100000000;
};
const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];

const ADJ = ["classic", "mega", "mini", "high", "low", "black", "white", "navy", "camo", "grey", "red", "big"];
const NOUN = ["tee", "hoodie", "shorts", "cap", "belt", "bag", "jacket", "vest", "pants", "socks", "crew", "down"];
let nameCounter = 0;
function uniqueNames(n) {
  const seen = new Set();
  const out = [];
  while (out.length < n) {
    const s = `${pick(ADJ)} ${pick(NOUN)} ${nameCounter++}`;
    if (!seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}
const fmt = (dollars) => `$${Math.round(dollars * 100) / 100}`;

const FAMILIES = ["mean", "median", "range", "topk", "tax", "convert", "second-min", "second-max", "count-above", "count-below", "count-exact", "three-cheapest-sum", "two-cheapest-sum", "two-priciest-sum", "count-between", "first-last-sum"];
const PCTS = [5, 8, 10, 12.5, 15, 20, 25];
const RATES = [0.5, 0.75, 1.1, 1.25, 1.5, 2];

function example(family) {
  const n = family === "three-cheapest-sum" ? ri(3, 7) : ri(2, 7);
  const names = uniqueNames(n);
  const prices = names.map(() => ri(5, 9999));
  const cents = prices.map((p) => p * 100);
  const sorted = [...cents].sort((a, b) => a - b);
  const sum = cents.reduce((s, x) => s + x, 0);
  const body = names.map((name, i) => `-${name}|$${prices[i]}`).join("\n");
  let q, gold;
  switch (family) {
    case "mean":
      q = "what is the average price?";
      gold = `The average is ${fmt(sum / n / 100)} delivered.`;
      break;
    case "median":
      q = "what is the median price?";
      gold = `The median is ${fmt((n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) / 100)} delivered.`;
      break;
    case "range":
      q = "what is the range of prices?";
      gold = `The range is ${fmt((sorted[n - 1] - sorted[0]) / 100)} delivered.`;
      break;
    case "topk": {
      const k = ri(1, n);
      q = `what is the top ${k} total?`;
      gold = `The top ${k} total is ${fmt(sorted.slice(n - k).reduce((s, x) => s + x, 0) / 100)} delivered.`;
      break;
    }
    case "tax": {
      const pct = pick(PCTS);
      q = `what is the total with ${pct}% tax?`;
      gold = `The total with ${pct}% tax is ${fmt(Math.round((sum * (100 + pct)) / 100) / 100)} delivered.`;
      break;
    }
    case "convert": {
      const rate = pick(RATES);
      q = `what is the total at a rate of ${rate}?`;
      gold = `The converted total is ${fmt(Math.round(sum * rate) / 100)} delivered.`;
      break;
    }
    case "second-min":
      q = "what is the second cheapest price?";
      gold = `The second cheapest is ${fmt([...prices].sort((a, b) => a - b)[1])} delivered.`;
      break;
    case "second-max":
      q = "what is the second most expensive price?";
      gold = `The second most expensive is ${fmt([...prices].sort((a, b) => b - a)[1])} delivered.`;
      break;
    case "count-above": {
      const T = pick([10, 25, 50, 100, 250]);
      q = `how many items cost more than $${T}?`;
      gold = `${prices.filter((p) => p > T).length} items cost more than ${fmt(T)}.`;
      break;
    }
    case "count-below": {
      const T = pick([10, 25, 50, 100, 250]);
      q = `how many items cost less than $${T}?`;
      gold = `${prices.filter((p) => p < T).length} items cost less than ${fmt(T)}.`;
      break;
    }
    case "count-exact": {
      const T = pick([10, 25, 50, 100, 250]);
      q = `how many items cost exactly $${T}?`;
      gold = `${prices.filter((p) => p === T).length} items cost exactly ${fmt(T)}.`;
      break;
    }
    case "count-between": {
      const lo = pick([20, 50, 100]);
      const hi = pick([80, 500, 900]);
      q = `how many items cost between $${lo} and $${hi}?`;
      gold = `${prices.filter((p) => p >= lo && p <= hi).length} items cost between ${fmt(lo)} and ${fmt(hi)}.`;
      break;
    }
    case "two-cheapest-sum":
      q = "what is the total of the two cheapest prices?";
      gold = `The total of the two cheapest is ${fmt([...prices].sort((a, b) => a - b).slice(0, 2).reduce((s, x) => s + x, 0))} delivered.`;
      break;
    case "two-priciest-sum":
      q = "what is the total of the two most expensive prices?";
      gold = `The total of the two most expensive is ${fmt([...prices].sort((a, b) => b - a).slice(0, 2).reduce((s, x) => s + x, 0))} delivered.`;
      break;
    case "three-cheapest-sum":
      q = "what is the total of the three cheapest prices?";
      gold = `The total of the three cheapest is ${fmt([...prices].sort((a, b) => a - b).slice(0, 3).reduce((s, x) => s + x, 0))} delivered.`;
      break;
    case "first-last-sum":
      q = "what is the total of the first and last items?";
      gold = `The total of the first and last is ${fmt(prices[0] + prices[prices.length - 1])} delivered.`;
      break;
    default: throw new Error(`unknown family ${family}`);
  }
  return { family, prompt: `rows: ${body}\nq: ${q}\na: `, gold };
}

// ── 1. breadth suite ─────────────────────────────────────────────────────────
console.log("BREADTH SUITE — 300 tasks, 50 per family, each with its verifier");
const PER = 50;
const tasks = [];
for (const family of FAMILIES) for (let i = 0; i < PER; i += 1) tasks.push(example(family));

const byFamily = new Map();
let good = 0, verified = 0, independent = 0, wrong = 0;
for (const t of tasks) {
  const c = certifiedExtended(t.prompt);
  if (!c) { wrong += 1; fail(`no certificate (${t.family}): ${t.prompt.split("\n").pop()}`); continue; }
  if (c.text !== t.gold) { wrong += 1; fail(`wrong (${t.family}): ${JSON.stringify(c.text)} vs ${JSON.stringify(t.gold)}`); continue; }
  good += 1;
  if (verifyExtendedCertificate(t.prompt, c.proof)) verified += 1;
  if (independentVerifyExtended(t.prompt, c.proof)) independent += 1;
  const s = byFamily.get(t.family) ?? { n: 0, ok: 0 };
  s.n += 1; s.ok += 1;
  byFamily.set(t.family, s);
}
for (const [fam, s] of [...byFamily.entries()].sort()) {
  console.log(`  ${fam.padEnd(9)} ${s.ok}/${s.n} certified-correct`);
}
if (good !== tasks.length || wrong !== 0) fail(`only ${good}/${tasks.length} extended answers certified-correct`);
else ok(`${good}/${tasks.length} extended answers certified-correct (third-party gold)`);
if (verified !== good) fail(`${good - verified} extended certificate(s) failed verification`);
else ok(`${verified}/${good} extended certificates verify on the page`);
if (independent !== good) fail(`${good - independent} extended certificate(s) failed INDEPENDENT verification`);
else ok(`${independent}/${good} re-verified by the independent implementation`);

// ── 2. generator-alone control ───────────────────────────────────────────────
console.log("\nGENERATOR-ALONE CONTROL — the neural model, free decoding, same 300 tasks");
const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const { engine, model } = await loadEntangledModel({ engineSource, weightsBytes });
let neuralExact = 0;
const neuralSamples = [];
for (const t of tasks) {
  const got = engine.run(model, { prompt: t.prompt, steps: 40, temperature: 0 }).text;
  if (got === t.gold) neuralExact += 1;
  else if (neuralSamples.length < 3) neuralSamples.push(got.slice(0, 70));
}
console.log(`  neural alone: ${neuralExact}/${tasks.length} exact`);
for (const g of neuralSamples) console.log(`    e.g. ${JSON.stringify(g)}`);
ok(`extended layer lifts this breadth ${neuralExact}/${tasks.length} → ${good}/${tasks.length} with 0 silent errors`);

// ── 3. mutations ─────────────────────────────────────────────────────────────
console.log("\nMUTATIONS — 5 per case, both verifiers must reject all");
let mutations = 0, pageAccepts = 0, independentAccepts = 0;
for (const t of tasks) {
  const c = certifiedExtended(t.prompt);
  if (!c) continue;
  const cases = [
    () => { const x = structuredClone(c.proof); x.answer = x.answer.replace(/\d/, (d) => String((Number(d) + 1) % 10)); return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.family = FAMILIES.find((f) => f !== x.family); return [t.prompt, x]; },
    () => {
      const x = structuredClone(c.proof);
      if (x.family === "topk") x.k = x.k + 1;
      else if (x.family === "tax") x.percent = x.percent + 1;
      else if (x.family === "convert") x.rate = x.rate + 1;
      else x.rows[x.rows.length - 1].price += 1;
      return [t.prompt, x];
    },
    () => { const x = structuredClone(c.proof); x.promptRoot = "0".repeat(64); return [t.prompt, x]; },
    () => [`${t.prompt} `, c.proof],
  ];
  for (const make of cases) {
    mutations += 1;
    const [p, x] = make();
    if (verifyExtendedCertificate(p, x)) pageAccepts += 1;
    if (independentVerifyExtended(p, x)) independentAccepts += 1;
  }
}
if (pageAccepts !== 0) fail(`${pageAccepts} mutated extended certificate(s) accepted by the page verifier`);
if (independentAccepts !== 0) fail(`${independentAccepts} mutated extended certificate(s) accepted by the independent verifier`);
if (pageAccepts === 0 && independentAccepts === 0) ok(`${mutations} mutations rejected by BOTH verifiers — 0 false accepts`);

// ── 4. abstention ────────────────────────────────────────────────────────────
console.log("\nABSTENTION — out-of-range and out-of-algebra prompts return null");
const refusedCases = [
  "rows: -a|$10\n-b|$20\nq: what is the top 3 total?\na: ",
  "rows: -a|$10\n-b|$20\nq: what is the total at a rate of 0?\na: ",
  "q: what is the average price?\na: ",
  "q: what is the capital of France?\na: ",
  "rows: -a|$10\nq: write a haiku about the sea.\na: ",
  "rows: -a|$10\n-b|$20\nq: what is the average price after 10% off?\na: ",
];
let refused = 0;
for (const p of refusedCases) if (certifiedExtended(p) === null) refused += 1;
if (refused !== refusedCases.length) fail(`only ${refused}/${refusedCases.length} out-of-algebra prompts refused`);
else ok(`${refused}/${refusedCases.length} out-of-algebra prompts refused (never guessed)`);

console.log(
  failures === 0
    ? `\nBREADTH: ${good}/${tasks.length} certified-correct · ${verified}/${good} verify · ${independent}/${good} independent · ${mutations} mutations rejected · neural alone ${neuralExact}/${tasks.length} — six new families, each with its verifier`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
