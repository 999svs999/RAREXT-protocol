#!/usr/bin/env node
/**
 * eval-extended.mjs — measure VERIFIED BREADTH: thirty-two question
 * families, each shipped as a (generator, verifier) pair, additive to the
 * frozen 200-task benchmark.
 *
 * The frozen benchmark must not move. New capability is measured here, on its
 * own terms, and it may not ship without a verifier. Every family is computed
 * in integer cents, so a wrong answer cannot be certified.
 *
 *   1. BREADTH SUITE — 1600 generated tasks, 50 per family. The first six
 *      (mean, median, range, top-k, tax, exchange rate) came from the
 *      self-evolution loop; thirteen more (rank-min/max, subset-sum-min/max,
 *      min-max-sum, two-cheapest-mean, all-but-priciest, rank-diff-min/max,
 *      count-items, count-distinct, name-of-min/max) came from the gap-map
 *      campaign (tools/rank/capability-gap-probe.mjs), which measured each of
 *      them as a silent wrong answer or a named gap. The final three close the
 *      last measured ranked-subset aggregates. Gold answers are computed
 *      by a THIRD naive implementation in this file; every answer must be
 *      certified-correct, verify on the page, and re-verify under the
 *      independent implementation (Node crypto, no shared code).
 *
 *   2. GENERATOR-ALONE CONTROL — the neural model answers the same 1600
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

const FAMILIES = ["mean", "median", "range", "topk", "tax", "convert", "second-min", "second-max", "count-above", "count-below", "count-exact", "three-cheapest-sum", "two-cheapest-sum", "two-priciest-sum", "count-between", "first-last-sum",
  // Families added by the gap-map campaign (tools/rank/capability-gap-probe.mjs).
  // Each answers a shape the probe measured as a silent WRONG answer or a
  // named GAP. They are additive: the sixteen promoted families above keep
  // their exact questions, answers and certificates.
  "rank-min", "rank-max", "subset-sum-min", "subset-sum-max", "min-max-sum",
  "two-cheapest-mean", "all-but-priciest", "rank-diff-min", "rank-diff-max",
  "three-cheapest-mean", "three-cheapest-median", "two-cheapest-range",
  "count-items", "count-distinct", "name-of-min", "name-of-max"];const PCTS = [5, 8, 10, 12.5, 15, 20, 25];
const RATES = [0.5, 0.75, 1.1, 1.25, 1.5, 2];
// The ordinal POSITION words and the cardinal COUNT words, stated here from
// the family contract (the page and the independent verifier state them
// separately — three implementations, one contract).
const ORD = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const CARD = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** Make every price unique — a deterministic nudge, not another random draw.
 *  The name families need the k-th price to be held by exactly ONE row (a tie
 *  has no single answer), so the generator removes ties before asking. */
function uniquePrices(prices) {
  const seen = new Set();
  const out = [];
  for (const p of prices) {
    let v = p;
    while (seen.has(v)) v += 1;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function example(family) {
  // A family that selects the k-th row needs at least k rows, so the row
  // count depends on the family. For the sixteen promoted families nothing
  // changes: kPlan is undefined, so no extra random draw happens and their
  // 800 tasks stay byte-identical.
  const kPlan = {
    "rank-min": () => ri(3, 8),
    "rank-max": () => ri(3, 8),
    "subset-sum-min": () => ri(4, 8),
    "subset-sum-max": () => ri(3, 8),
    "rank-diff-min": () => ri(2, 8),
    "rank-diff-max": () => ri(2, 8),
    "name-of-min": () => ri(1, 5),
    "name-of-max": () => ri(1, 5),
  }[family];
  const k = kPlan ? kPlan() : null;
  const n = k !== null ? ri(k, 10)
    : (family === "three-cheapest-sum" || family === "three-cheapest-mean" || family === "three-cheapest-median"
      ? ri(3, 7) : ri(2, 7));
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
      const kk = ri(1, n);
      q = `what is the top ${kk} total?`;
      gold = `The top ${kk} total is ${fmt(sorted.slice(n - kk).reduce((s, x) => s + x, 0) / 100)} delivered.`;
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
    // ── the gap-map families ───────────────────────────────────────────────
    case "rank-min":
      q = `what is the ${ORD[k - 1]} cheapest price?`;
      gold = `The ${ORD[k - 1]} cheapest is ${fmt(sorted[k - 1] / 100)} delivered.`;
      break;
    case "rank-max":
      q = `what is the ${ORD[k - 1]} most expensive price?`;
      gold = `The ${ORD[k - 1]} most expensive is ${fmt(sorted[n - k] / 100)} delivered.`;
      break;
    case "subset-sum-min":
      q = `what is the total of the ${CARD[k]} cheapest prices?`;
      gold = `The total of the ${CARD[k]} cheapest is ${fmt(sorted.slice(0, k).reduce((s, x) => s + x, 0) / 100)} delivered.`;
      break;
    case "subset-sum-max":
      q = `what is the total of the ${CARD[k]} most expensive prices?`;
      gold = `The total of the ${CARD[k]} most expensive is ${fmt(sorted.slice(n - k).reduce((s, x) => s + x, 0) / 100)} delivered.`;
      break;
    case "min-max-sum":
      q = "what is the total of the cheapest and the most expensive prices?";
      gold = `The total of the cheapest and the most expensive is ${fmt((sorted[0] + sorted[n - 1]) / 100)} delivered.`;
      break;
    case "two-cheapest-mean":
      q = "what is the average of the two cheapest prices?";
      gold = `The average of the two cheapest is ${fmt((sorted[0] + sorted[1]) / 2 / 100)} delivered.`;
      break;
    case "three-cheapest-mean":
      q = "what is the average of the three cheapest prices?";
      gold = `The average of the three cheapest is ${fmt((sorted[0] + sorted[1] + sorted[2]) / 3 / 100)} delivered.`;
      break;
    case "three-cheapest-median":
      q = "what is the median of the three cheapest prices?";
      gold = `The median of the three cheapest is ${fmt(sorted[1] / 100)} delivered.`;
      break;
    case "two-cheapest-range":
      q = "what is the range of the two cheapest prices?";
      gold = `The range of the two cheapest is ${fmt((sorted[1] - sorted[0]) / 100)} delivered.`;
      break;
    case "all-but-priciest":
      q = "what is the total of all items except the most expensive?";
      gold = `The total except the most expensive is ${fmt(sorted.slice(0, n - 1).reduce((s, x) => s + x, 0) / 100)} delivered.`;
      break;
    case "rank-diff-min":
      q = `how much more is the ${ORD[k - 1]} cheapest than the cheapest?`;
      gold = `${fmt((sorted[k - 1] - sorted[0]) / 100)} more`;
      break;
    case "rank-diff-max":
      q = `how much more is the most expensive than the ${ORD[k - 1]} most expensive?`;
      gold = `${fmt((sorted[n - 1] - sorted[n - k]) / 100)} more`;
      break;
    case "count-items":
      q = "how many items are there?";
      gold = `There are ${n} items.`;
      break;
    case "count-distinct":
      q = "how many distinct prices are there?";
      gold = `There are ${new Set(prices).size} distinct prices.`;
      break;
    case "name-of-min": {
      // The name family refuses a TIE (two items can both be the cheapest, so
      // the question would have two right answers), so the generator must
      // produce a ledger whose k-th cheapest price is held by exactly one
      // row. It does so by nudging duplicate prices — a deterministic
      // adjustment, not another random draw.
      const ps = uniquePrices(prices);
      const sorted = [...ps].sort((a, b) => a - b);
      const label = k === 1 ? "cheapest" : `${ORD[k - 1]} cheapest`;
      const rowName = names[ps.indexOf(sorted[k - 1])];
      const body2 = names.map((name, i) => `-${name}|$${ps[i]}`).join("\n");
      return { family, prompt: `rows: ${body2}\nq: which item is the ${label}?\na: `, gold: `The ${label} item is ${rowName}.` };
    }
    case "name-of-max": {
      const ps = uniquePrices(prices);
      const sorted = [...ps].sort((a, b) => a - b);
      const label = k === 1 ? "most expensive" : `${ORD[k - 1]} most expensive`;
      const rowName = names[ps.indexOf(sorted[ps.length - k])];
      const body2 = names.map((name, i) => `-${name}|$${ps[i]}`).join("\n");
      return { family, prompt: `rows: ${body2}\nq: which item is the ${label}?\na: `, gold: `The ${label} item is ${rowName}.` };
    }
    default: throw new Error(`unknown family ${family}`);
  }
  return { family, prompt: `rows: ${body}\nq: ${q}\na: `, gold };
}

// ── 1. breadth suite ─────────────────────────────────────────────────────────
console.log(`BREADTH SUITE — ${FAMILIES.length} families × 50 tasks = ${FAMILIES.length * 50} tasks, each with its verifier`);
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

// ── 1b. deployed routing order ───────────────────────────────────────────────
// The page tries the flat certified layer first, then composition, then the
// extended breadth layer. This suite calls certifiedExtended DIRECTLY, so on
// its own it cannot see a prompt that an EARLIER layer claims first — and that
// is exactly how a verified family becomes a silent wrong answer on the page.
//
// Measured by tools/rank/capability-gap-probe.mjs: the flat layer answered
// "the total of the two cheapest prices" with the bare cheapest price ($18)
// instead of the ranked-subset sum ($63) — certified, and false. The family
// was verified in isolation and shadowed in production.
//
// So: for EVERY generated task, the earlier layers must REFUSE, and the
// deployed order must land on this layer's answer.
console.log("\nDEPLOYED ROUTING ORDER — certifiedAnswer ?? certifiedMultiHop ?? certifiedExtended");
const { certifiedAnswer, certifiedMultiHop } = m;
const pageRoute = (prompt) => certifiedAnswer(prompt) ?? certifiedMultiHop(prompt) ?? certifiedExtended(prompt);
let routed = 0, shadowed = 0;
for (const t of tasks) {
  const r = pageRoute(t.prompt);
  if (!r) { fail(`the deployed order answered nothing for: ${t.prompt.split("\n").pop()}`); continue; }
  if (r.text !== t.gold) { fail(`the deployed order answered ${JSON.stringify(r.text)} vs ${JSON.stringify(t.gold)}`); continue; }
  if (r.method !== "exact" || r.kind !== "ext") {
    shadowed += 1;
    fail(`an earlier layer shadowed an extended prompt: ${t.prompt.split("\n").pop()}`);
    continue;
  }
  routed += 1;
}
if (routed === tasks.length && shadowed === 0) ok(`${routed}/${tasks.length} extended prompts win through the deployed order — 0 shadowed`);
else fail(`${routed}/${tasks.length} routed, ${shadowed} shadowed by an earlier layer`);

// The exact defect the gap-map probe measured, pinned as a named regression.
const shadowRegression = "rows: -alpha tee|$120\n-beta cap|$45\n-gamma hoodie|$230\n-delta socks|$18\nq: what is the total of the two cheapest prices?\na: ";
const shadowRoute = pageRoute(shadowRegression);
if (!shadowRoute || shadowRoute.text !== "The total of the two cheapest is $63 delivered.") {
  fail(`the two-cheapest sum should route to $63, got ${JSON.stringify(shadowRoute?.text)}`);
} else if (certifiedAnswer(shadowRegression) !== null) {
  fail("the flat layer still claims the two-cheapest sum (the measured shadow)");
} else ok("the two-cheapest sum routes to $63 — the flat layer refuses it");

// ── 2. generator-alone control ───────────────────────────────────────────────
console.log(`\nGENERATOR-ALONE CONTROL — the neural model, free decoding, same ${FAMILIES.length * 50} tasks`);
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
    ? `\nBREADTH: ${good}/${tasks.length} certified-correct · ${verified}/${good} verify · ${independent}/${good} independent · ${mutations} mutations rejected · neural alone ${neuralExact}/${tasks.length} — ${FAMILIES.length} families, each with its verifier`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
