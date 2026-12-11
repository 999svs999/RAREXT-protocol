#!/usr/bin/env node
/**
 * composition-tasks.mjs — the SHARED multi-hop task generator.
 *
 * This file exists so that two measurements cannot disagree about what was
 * asked: the composition suite that certifies RAREXT
 * (tools/rank/eval-multihop.mjs) and the live frontier head-to-head
 * (tools/rank/eval-frontier-head-to-head.mjs) must put the SAME prompts in
 * front of both sides. A generator forked into two files is two measuring
 * sticks, and the comparison between them would be meaningless.
 *
 * The task set: forty certified plans over a ledger grammar, each with its own
 * base (aggregate, breadth primitive, or an exactly-named row) and its own
 * ordered tail (discount, tax, exchange rate). Hop order is part of the
 * claim, so the plan list carries order-sensitive pairs.
 *
 * The gold is computed HERE, in integer cents, from the generator's own
 * numbers — never from the page's implementation. If the two agree to the
 * cent on every plan, the page's arithmetic and this file's arithmetic are
 * independently correct.
 *
 *   node tools/rank/composition-tasks.mjs --n 8   # print a sample
 *
 *   import { compositionTasks, COMPOSITION_PLAN_COUNT } from "./composition-tasks.mjs";
 */
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));

// ── the seeded generator ────────────────────────────────────────────────────
// One module-level seed, one call order. Both consumers call
// compositionTasks() the same way, so they get byte-identical prompts.
let seed = 0x10f1aa55;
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

// ── integer-cents hop arithmetic (the independent gold) ─────────────────────
// Round half-up to the cent at every hop, never float dollars between hops:
// a two-step float chain lands an ulp below .5 and rounds the wrong way on
// ~0.31% of operand combinations (measured). The page's plan walker rounds in
// cents too, so page and gold agree to the cent on every plan.
const pctOfCents = (c, pct) => Math.round((c * (100 - pct)) / 100);
const taxOnCents = (c, tax) => Math.round((c * (100 + tax)) / 100);
const convertOfCents = (c, rate) => Math.round(c * rate);
const moneyCents = (c) => `$${c / 100}`;
const afterPct = (v, pct) => moneyCents(pctOfCents(v * 100, pct));
const afterPctTax = (v, pct, tax) => moneyCents(taxOnCents(pctOfCents(v * 100, pct), tax));
const afterTwoPct = (v, p1, p2) => moneyCents(pctOfCents(pctOfCents(v * 100, p1), p2));
const taxThenPct = (v, tax, pct) => moneyCents(pctOfCents(taxOnCents(v * 100, tax), pct));
const afterPctTaxPct = (v, p1, tax, p2) => moneyCents(pctOfCents(taxOnCents(pctOfCents(v * 100, p1), tax), p2));
const afterTwoPctTax = (v, p1, p2, tax) => moneyCents(taxOnCents(pctOfCents(pctOfCents(v * 100, p1), p2), tax));
// Breadth bases, in integer cents, computed here and never from the page.
const centsOf = (xs) => xs.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
const meanCents = (xs) => {
  const c = centsOf(xs);
  return Math.round(c.reduce((s, x) => s + x, 0) / c.length);
};
const medianCents = (xs) => {
  const c = centsOf(xs);
  const n = c.length;
  return Math.round(n % 2 ? c[(n - 1) / 2] : (c[n / 2 - 1] + c[n / 2]) / 2);
};
const topCents = (xs, k) => {
  const c = centsOf(xs);
  return c.slice(c.length - k).reduce((s, x) => s + x, 0);
};
const twoCheapestCents = (xs) => { const c = centsOf(xs); return c[0] + c[1]; };
const twoPriciestCents = (xs) => { const c = centsOf(xs); return c[c.length - 1] + c[c.length - 2]; };
const threeCheapestCents = (xs) => { const c = centsOf(xs); return c[0] + c[1] + c[2]; };
const firstLastCents = (xs) => { const c = xs.map((x) => Math.round(x * 100)); return c[0] + c[c.length - 1]; };
const rangeCents = (xs) => { const c = centsOf(xs); return c[c.length - 1] - c[0]; };
// Which ITEM a plan selects, when it selects one. A rival that answers with
// the item's NAME instead of its price is answering a different (weaker) thing,
// so the item is recorded separately and scored on its own bar — never folded
// into the price bar, and never used to soften a rival's miss. A tie makes the
// item ambiguous, so it is null: an ambiguous item is not scored.
const itemByAscRank = (prices, ascRank) => {
  const sorted = [...prices].sort((a, b) => a - b);
  if (ascRank < 0 || ascRank >= sorted.length) return -1;
  const value = sorted[ascRank];
  const hits = prices.filter((p) => p === value);
  return hits.length === 1 ? prices.indexOf(value) : -1;
};
// A ledger name ends with the generator's counter ("navy shorts 2"). The PHRASE
// is the name without it — which is what a human (or a rival model) writes
// when it names the item. If two rows share a phrase, the phrase is ambiguous
// and the item is not scored.
const itemPhrase = (name) => String(name).replace(/\s+\d+$/, "");
const phraseIsUnique = (names, index) => {
  if (index < 0) return false;
  const phrase = itemPhrase(names[index]);
  return names.filter((n) => itemPhrase(n) === phrase).length === 1;
};

// ── the forty plans ─────────────────────────────────────────────────────────
const PLANS = [
  { key: "cheapest-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the cheapest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct(Math.min(...prices), pct)} delivered.` },
  { key: "priciest-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the priciest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct(Math.max(...prices), pct)} delivered.` },
  { key: "total-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the total after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct(prices.reduce((s, x) => s + x, 0), pct)} delivered.` },
  { key: "diff-pct", rows: () => 2, ask: (names, prices, pct) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct(Math.abs(prices[0] - prices[1]), pct)} delivered.` },
  { key: "second-min-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the second cheapest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct([...prices].sort((a, b) => a - b)[1], pct)} delivered.` },
  { key: "second-max-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the second most expensive after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct([...prices].sort((a, b) => b - a)[1], pct)} delivered.` },
  // Three-hop plans: aggregate → discount → tax. Depth, not another flat family.
  { key: "cheapest-pct-tax", rows: () => ri(2, 6), ask: (names, prices, pct, tax) => `what is the cheapest after ${pct}% off with ${tax}% tax?`, gold: (names, prices, pct, tax) => `The price is ${afterPctTax(Math.min(...prices), pct, tax)} delivered.` },
  { key: "total-pct-tax", rows: () => ri(2, 6), ask: (names, prices, pct, tax) => `what is the total after ${pct}% off with ${tax}% tax?`, gold: (names, prices, pct, tax) => `The price is ${afterPctTax(prices.reduce((s, x) => s + x, 0), pct, tax)} delivered.` },
  { key: "diff-pct-tax", rows: () => 2, ask: (names, prices, pct, tax) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off with ${tax}% tax?`, gold: (names, prices, pct, tax) => `The price is ${afterPctTax(Math.abs(prices[0] - prices[1]), pct, tax)} delivered.` },
  // Stacked discounts: aggregate → discount → discount.
  { key: "cheapest-stack", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the cheapest after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(Math.min(...prices), pct, extra)} delivered.` },
  { key: "priciest-stack", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the priciest after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(Math.max(...prices), pct, extra)} delivered.` },
  { key: "total-stack", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the total after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(prices.reduce((s, x) => s + x, 0), pct, extra)} delivered.` },
  { key: "diff-stack", rows: () => 2, ask: (names, prices, pct, tax, extra) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(Math.abs(prices[0] - prices[1]), pct, extra)} delivered.` },
  // Breadth bases composed with the discount/tax engine.
  { key: "mean-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the average after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(meanCents(prices), pct))} delivered.` },
  { key: "median-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the median after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(medianCents(prices), pct))} delivered.` },
  { key: "topk-pct", rows: () => ri(3, 6), ask: (names, prices, pct) => `what is the top 2 total after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(topCents(prices, 2), pct))} delivered.` },
  { key: "median-pct-tax", rows: () => ri(2, 6), ask: (names, prices, pct, tax) => `what is the median after ${pct}% off with ${tax}% tax?`, gold: (names, prices, pct, tax) => `The price is ${moneyCents(taxOnCents(pctOfCents(medianCents(prices), pct), tax))} delivered.` },
  // Ranked-subset and range bases — the remaining breadth primitives.
  { key: "two-cheapest-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the total of the two cheapest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(twoCheapestCents(prices), pct))} delivered.` },
  { key: "two-priciest-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the total of the two most expensive after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(twoPriciestCents(prices), pct))} delivered.` },
  { key: "three-cheapest-pct", rows: () => ri(3, 6), ask: (names, prices, pct) => `what is the total of the three cheapest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(threeCheapestCents(prices), pct))} delivered.` },
  { key: "first-last-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the total of the first and last after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(firstLastCents(prices), pct))} delivered.` },
  { key: "range-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the range after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(rangeCents(prices), pct))} delivered.` },
  // Rate tails: the convert operator joins composition, in both orders.
  { key: "total-pct-rate", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra, rate) => `what is the total after ${pct}% off at a rate of ${rate}?`, gold: (names, prices, pct, tax, extra, rate) => `The price is ${moneyCents(convertOfCents(pctOfCents(prices.reduce((s, x) => s + x, 0) * 100, pct), rate))} delivered.` },
  { key: "cheapest-pct-rate", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra, rate) => `what is the cheapest after ${pct}% off at a rate of ${rate}?`, gold: (names, prices, pct, tax, extra, rate) => `The price is ${moneyCents(convertOfCents(pctOfCents(Math.min(...prices) * 100, pct), rate))} delivered.` },
  { key: "diff-pct-rate", rows: () => 2, ask: (names, prices, pct, tax, extra, rate) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off at a rate of ${rate}?`, gold: (names, prices, pct, tax, extra, rate) => `The price is ${moneyCents(convertOfCents(pctOfCents(Math.abs(prices[0] - prices[1]) * 100, pct), rate))} delivered.` },
  { key: "total-rate-pct", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra, rate) => `what is the total at a rate of ${rate} then ${pct}% off?`, gold: (names, prices, pct, tax, extra, rate) => `The price is ${moneyCents(pctOfCents(convertOfCents(prices.reduce((s, x) => s + x, 0) * 100, rate), pct))} delivered.` },
  { key: "cheapest-rate-pct", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra, rate) => `what is the cheapest at a rate of ${rate} then ${pct}% off?`, gold: (names, prices, pct, tax, extra, rate) => `The price is ${moneyCents(pctOfCents(convertOfCents(Math.min(...prices) * 100, rate), pct))} delivered.` },
  { key: "diff-rate-pct", rows: () => 2, ask: (names, prices, pct, tax, extra, rate) => `how much more is ${names[0]} than ${names[1]} at a rate of ${rate} then ${pct}% off?`, gold: (names, prices, pct, tax, extra, rate) => `The price is ${moneyCents(pctOfCents(convertOfCents(Math.abs(prices[0] - prices[1]) * 100, rate), pct))} delivered.` },
  // Tax-first plans: base → tax → pct. The order is bound in the plan.
  { key: "total-tax-pct", rows: () => ri(2, 6), ask: (names, prices, pct, tax) => `what is the total with ${tax}% tax then ${pct}% off?`, gold: (names, prices, pct, tax) => `The price is ${taxThenPct(prices.reduce((s, x) => s + x, 0), tax, pct)} delivered.` },
  { key: "cheapest-tax-pct", rows: () => ri(2, 6), ask: (names, prices, pct, tax) => `what is the cheapest with ${tax}% tax then ${pct}% off?`, gold: (names, prices, pct, tax) => `The price is ${taxThenPct(Math.min(...prices), tax, pct)} delivered.` },
  { key: "diff-tax-pct", rows: () => 2, ask: (names, prices, pct, tax) => `how much more is ${names[0]} than ${names[1]} with ${tax}% tax then ${pct}% off?`, gold: (names, prices, pct, tax) => `The price is ${taxThenPct(Math.abs(prices[0] - prices[1]), tax, pct)} delivered.` },
  // Named-item bases: one row resolved EXACTLY, then the same ordered tails.
  { key: "name-pct-tax", rows: () => ri(1, 4), ask: (names, prices, pct, tax) => `what is the price of ${names[0]} after ${pct}% off with ${tax}% tax?`, gold: (names, prices, pct, tax) => `The price is ${afterPctTax(prices[0], pct, tax)} delivered.` },
  { key: "name-stack", rows: () => ri(1, 4), ask: (names, prices, pct, tax, extra) => `what is the price of ${names[0]} after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(prices[0], pct, extra)} delivered.` },
  { key: "name-tax-pct", rows: () => ri(1, 4), ask: (names, prices, pct, tax) => `what is the price of ${names[0]} with ${tax}% tax then ${pct}% off?`, gold: (names, prices, pct, tax) => `The price is ${taxThenPct(prices[0], tax, pct)} delivered.` },
  // Four-hop plans: three tail hops — two discounts and one tax — in both orders.
  { key: "total-4hop-a", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the total after ${pct}% off with ${tax}% tax then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterPctTaxPct(prices.reduce((s, x) => s + x, 0), pct, tax, extra)} delivered.` },
  { key: "cheapest-4hop-a", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the cheapest after ${pct}% off with ${tax}% tax then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterPctTaxPct(Math.min(...prices), pct, tax, extra)} delivered.` },
  { key: "diff-4hop-a", rows: () => 2, ask: (names, prices, pct, tax, extra) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off with ${tax}% tax then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterPctTaxPct(Math.abs(prices[0] - prices[1]), pct, tax, extra)} delivered.` },
  { key: "total-4hop-b", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the total after ${pct}% off then an extra ${extra}% off with ${tax}% tax?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPctTax(prices.reduce((s, x) => s + x, 0), pct, extra, tax)} delivered.` },
  { key: "cheapest-4hop-b", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the cheapest after ${pct}% off then an extra ${extra}% off with ${tax}% tax?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPctTax(Math.min(...prices), pct, extra, tax)} delivered.` },
  { key: "diff-4hop-b", rows: () => 2, ask: (names, prices, pct, tax, extra) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off then an extra ${extra}% off with ${tax}% tax?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPctTax(Math.abs(prices[0] - prices[1]), pct, extra, tax)} delivered.` },
];

export const COMPOSITION_PLAN_COUNT = PLANS.length;
export const COMPOSITION_PLAN_KEYS = PLANS.map((p) => p.key);

// ── the extension plans (ADDITIVE — the published forty do not move) ────────
//
// The published comparison set is frozen: the receipt pins it at forty plans,
// and the live frontier head-to-head asks exactly those prompts. New
// capability is therefore measured on its OWN plan list, here, in the same
// file — one measuring stick, two lists.
//
// The nine plans below are the ones the gap map measured as REFUSED while
// their siblings were answered (tools/rank/capability-gap-probe.mjs):
//
//   four NEW bases        third-min, four-cheapest, three-priciest, min-max
//   three NEW tails       tax and rate on the breadth bases (mean, median)
//   one NEW depth         total → pct → tax → pct → rate  (five hops)
//   one NEW named plan    name → pct → pct → tax
//
// This list has its OWN seed. `compositionTasks()` must return byte-identical
// prompts whether or not the extension list has been generated first, so the
// two generators cannot share a PRNG state.
const EXT_SEED = 0x5eed2a11;
let extSeed = EXT_SEED;
const extRnd = () => {
  extSeed ^= extSeed << 13; extSeed >>>= 0;
  extSeed ^= extSeed >> 17;
  extSeed ^= extSeed << 5; extSeed >>>= 0;
  return extSeed / 0x100000000;
};
const extRi = (lo, hi) => lo + Math.floor(extRnd() * (hi - lo + 1));
const extPick = (xs) => xs[Math.floor(extRnd() * xs.length)];
let extNameCounter = 0;
function extUniqueNames(n) {
  const seen = new Set();
  const out = [];
  while (out.length < n) {
    const s = `${extPick(ADJ)} ${extPick(NOUN)} ${extNameCounter++}`;
    if (!seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}

// The extension bases, in integer cents, computed here and never from the page.
const extCentsOf = (xs) => xs.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
const extMeanCents = (xs) => {
  const c = extCentsOf(xs);
  return Math.round(c.reduce((s, x) => s + x, 0) / c.length);
};
const extMedianCents = (xs) => {
  const c = extCentsOf(xs);
  const n = c.length;
  return Math.round(n % 2 ? c[(n - 1) / 2] : (c[n / 2 - 1] + c[n / 2]) / 2);
};
const extThirdMinCents = (xs) => { const c = extCentsOf(xs); return c.length < 3 ? null : c[2]; };
const extFourCheapestCents = (xs) => {
  const c = extCentsOf(xs);
  return c.length < 4 ? null : c.slice(0, 4).reduce((s, x) => s + x, 0);
};
const extThreePriciestCents = (xs) => {
  const c = extCentsOf(xs);
  return c.length < 3 ? null : c.slice(c.length - 3).reduce((s, x) => s + x, 0);
};
const extMinMaxCents = (xs) => {
  const c = extCentsOf(xs);
  return c.length < 2 ? null : c[0] + c[c.length - 1];
};
// The five-hop chain: pct → tax → pct → rate, each hop rounding to the cent.
const extPctTaxPctRate = (c, pct, tax, extra, rate) => Math.round(
  convertOfCents(pctOfCents(taxOnCents(pctOfCents(c, pct), tax), extra), rate),
);

const EXT_PLANS = [
  // ── the four new bases ──
  { key: "third-min-pct", rows: () => extRi(3, 6), ask: (names, prices, pct) => `what is the third cheapest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(extThirdMinCents(prices), pct))} delivered.` },
  { key: "four-cheapest-pct", rows: () => extRi(4, 6), ask: (names, prices, pct) => `what is the total of the four cheapest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(extFourCheapestCents(prices), pct))} delivered.` },
  { key: "three-priciest-pct", rows: () => extRi(3, 6), ask: (names, prices, pct) => `what is the total of the three most expensive after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(extThreePriciestCents(prices), pct))} delivered.` },
  { key: "min-max-pct", rows: () => extRi(2, 6), ask: (names, prices, pct) => `what is the total of the cheapest and the most expensive after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(extMinMaxCents(prices), pct))} delivered.` },
  // ── the three new tails: tax and rate on the breadth bases ──
  { key: "mean-tax", rows: () => extRi(2, 6), ask: (names, prices, pct, tax) => `what is the average with ${tax}% tax?`, gold: (names, prices, pct, tax) => `The price is ${moneyCents(taxOnCents(extMeanCents(prices), tax))} delivered.` },
  { key: "median-tax", rows: () => extRi(2, 6), ask: (names, prices, pct, tax) => `what is the median with ${tax}% tax?`, gold: (names, prices, pct, tax) => `The price is ${moneyCents(taxOnCents(extMedianCents(prices), tax))} delivered.` },
  { key: "median-rate", rows: () => extRi(2, 6), ask: (names, prices, pct, tax, extra, rate) => `what is the median at a rate of ${rate}?`, gold: (names, prices, pct, tax, extra, rate) => `The price is ${moneyCents(convertOfCents(extMedianCents(prices), rate))} delivered.` },
  // ── the new depth: five hops, four tail hops, three roundings ──
  { key: "total-5hop", rows: () => extRi(2, 6), ask: (names, prices, pct, tax, extra, rate) => `what is the total after ${pct}% off with ${tax}% tax then an extra ${extra}% off at a rate of ${rate}?`, gold: (names, prices, pct, tax, extra, rate) => `The price is ${moneyCents(extPctTaxPctRate(prices.reduce((s, x) => s + x, 0) * 100, pct, tax, extra, rate))} delivered.` },
  // ── the new named plan: one row resolved exactly, then three tail hops ──
  { key: "name-pct-pct-tax", rows: () => extRi(1, 4), ask: (names, prices, pct, tax, extra) => `what is the price of ${names[0]} after ${pct}% off then an extra ${extra}% off with ${tax}% tax?`, gold: (names, prices, pct, tax, extra) => `The price is ${moneyCents(taxOnCents(pctOfCents(pctOfCents(prices[0] * 100, pct), extra), tax))} delivered.` },
];

export const COMPOSITION_EXTENSION_PLAN_COUNT = EXT_PLANS.length;
export const COMPOSITION_EXTENSION_PLAN_KEYS = EXT_PLANS.map((p) => p.key);

/**
 * Build `n` tasks from the EXTENSION plans. Round-robin, so every extension
 * plan is measured on every run. The seed is this list's own, so the
 * published forty are unaffected by whether this function has been called.
 */
export function compositionExtensionTasks(n) {
  const out = [];
  for (let index = 0; index < n; index += 1) {
    const plan = EXT_PLANS[index % EXT_PLANS.length];
    const count = plan.rows();
    const names = extUniqueNames(count);
    const prices = names.map(() => extRi(5, 9999));
    const pct = extPick([10, 20, 25, 30, 40, 50, 60, 75]);
    const tax = extPick([5, 6, 8, 10, 12, 15, 20]);
    // Keep the second discount different from the first so a swap is a real
    // mutation, not an identity.
    const extra = pct === 10 ? 15 : 10;
    const rate = extPick([0.5, 0.75, 0.9, 1.1, 1.25, 1.5]);
    const body = names.map((name, i) => `-${name}|$${prices[i]}`).join("\n");
    out.push({
      plan: plan.key,
      prompt: `rows: ${body}\nq: ${plan.ask(names, prices, pct, tax, extra, rate)}\na: `,
      gold: plan.gold(names, prices, pct, tax, extra, rate),
    });
  }
  return out;
}

/**
 * The plans that resolve to ONE named item rather than an aggregate. For these
 * the item's identity is recorded, so a live rival's answer can be scored on
 * "named the right item" as its own bar — separately from the price bar, and
 * never counted as a price answer.
 */
const ITEM_PLANS = {
  "cheapest-pct": (names, prices) => itemByAscRank(prices, 0),
  "priciest-pct": (names, prices) => itemByAscRank(prices, prices.length - 1),
  "second-min-pct": (names, prices) => itemByAscRank(prices, 1),
  "second-max-pct": (names, prices) => itemByAscRank(prices, prices.length - 2),
  "cheapest-pct-tax": (names, prices) => itemByAscRank(prices, 0),
  "cheapest-stack": (names, prices) => itemByAscRank(prices, 0),
  "priciest-stack": (names, prices) => itemByAscRank(prices, prices.length - 1),
  "cheapest-pct-rate": (names, prices) => itemByAscRank(prices, 0),
  "cheapest-rate-pct": (names, prices) => itemByAscRank(prices, 0),
  "cheapest-tax-pct": (names, prices) => itemByAscRank(prices, 0),
  "name-pct-tax": (names) => 0,
  "name-stack": (names) => 0,
  "name-tax-pct": (names) => 0,
  "cheapest-4hop-a": (names, prices) => itemByAscRank(prices, 0),
  "cheapest-4hop-b": (names, prices) => itemByAscRank(prices, 0),
};

/**
 * Build `n` composition tasks, round-robin over the plans so every plan is
 * measured on every run. The seed is module-level, so the sequence is fixed:
 * two calls in the same order produce the same tasks.
 */
export function compositionTasks(n) {
  const out = [];
  for (let index = 0; index < n; index += 1) {
    const plan = PLANS[index % PLANS.length];
    const count = plan.rows();
    const names = uniqueNames(count);
    const prices = names.map(() => ri(5, 9999));
    const pct = pick([10, 20, 25, 30, 40, 50, 60, 75]);
    const tax = pick([5, 6, 8, 10, 12, 15, 20]);
    // Keep the second discount different from the first so a swap is a real
    // mutation, not an identity.
    const extra = pct === 10 ? 15 : 10;
    const rate = pick([0.5, 0.75, 0.9, 1.1, 1.25, 1.5]);
    const body = names.map((name, i) => `-${name}|$${prices[i]}`).join("\n");
    const selector = ITEM_PLANS[plan.key];
    const itemIndex = selector ? selector(names, prices) : -1;
    out.push({
      plan: plan.key,
      prompt: `rows: ${body}\nq: ${plan.ask(names, prices, pct, tax, extra, rate)}\na: `,
      gold: plan.gold(names, prices, pct, tax, extra, rate),
      // null when the plan aggregates, when the selected price is tied, or when
      // two rows share the item's phrase (an ambiguous item is not scored).
      item: phraseIsUnique(names, itemIndex) ? names[itemIndex] : null,
      itemPhrase: phraseIsUnique(names, itemIndex) ? itemPhrase(names[itemIndex]) : null,
    });
  }
  return out;
}

// CLI: print a sample so the task set can be eyeballed without the page.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf("--n");
  const n = i >= 0 ? Number(process.argv[i + 1]) : 8;
  const tasks = compositionTasks(n);
  console.log(`${tasks.length} composition tasks across ${COMPOSITION_PLAN_COUNT} plans\n`);
  for (const t of tasks) {
    console.log(`[${t.plan}] ${t.prompt.replace(/\n/g, "\\n")}`);
    console.log(`  gold: ${t.gold}`);
  }
}
