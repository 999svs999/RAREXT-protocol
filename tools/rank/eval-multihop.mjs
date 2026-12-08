#!/usr/bin/env node
/**
 * eval-multihop.mjs — measure VERIFIED COMPOSITION: multi-step reasoning as a
 * chain of certified primitives.
 *
 * Today's answer to "the cheapest after 30% off" is sampled chain-of-thought:
 * every hop is a guess and errors compound silently. The future shape composes
 * CERTIFIED primitives — the base family recomputes from operands, the pct
 * step recomputes from the base, and the certificate carries the whole plan so
 * an independent verifier can walk it. Measured here:
 *
 *   1. COMPOSITION SUITE — 200 generated multi-hop tasks across forty plans:
 *      six two-hop over min/max/sum/diff (cheapest/priciest/total/diff/
 *      second-min/second-max → pct), nine two-hop over the breadth primitives
 *      (mean/median/top-k, two/three cheapest, two priciest, first+last, range
 *      → pct, with median → pct → tax), three three-hop with tax
 *      (cheapest/total/diff → pct → tax), four three-hop with a second discount
 *      (cheapest/priciest/total/diff → pct → pct), three order-reversed
 *      three-hop plans (total/cheapest/diff → tax → pct), three named-item
 *      plans (one row resolved exactly → pct → tax | pct → pct | tax → pct),
 *      six four-hop plans (total/cheapest/diff → pct → tax → pct and →
 *      pct → pct → tax), and six rate-tail plans (total/cheapest/diff →
 *      pct → rate and → rate → pct, the convert operator composed in both
 *      orders). The multi-hop plans apply independent rounding rules in
 *      sequence, so depth and order are measured, not asserted. Every answer
 *      must be certified-correct and verify; the NEURAL MODEL ALONE answers the
 *      same 200 freely (temperature 0) as the generator-alone control.
 *
 *   2. MUTATIONS — answer digit, percent, tax, extra discount, top-k, plan,
 *      operand row, promptRoot, a dropped tail hop, a swapped discount pair,
 *      and a prompt with one extra byte: all must be rejected. 0 false accepts.
 *
 *   3. ABSTENTION — ambiguity (duplicate names) and out-of-algebra prompts
 *      must return null, never a guess.
 *
 *   node tools/rank/eval-multihop.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { certifiedAnswer, certifiedMultiHop, certifiedExtended, verifyMultiHopCertificate } = m;

// The order the deployed page uses. The measurement must exercise THIS order,
// because a layer that wins in isolation can still be shadowed by an earlier
// layer that (wrongly) claims the same prompt.
const route = (prompt) => certifiedAnswer(prompt) ?? certifiedMultiHop(prompt) ?? certifiedExtended(prompt);

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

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
const money = (n) => `$${Math.round(n * 100) / 100}`;
// Integer-cents hop arithmetic, shared by every multi-hop gold: round half-up
// to the cent at each hop, NEVER float dollars between hops — a two-step float
// chain drifts by a cent on ~0.31% of operand combinations (e.g. rate→pct at
// pct=75 rounds 231232.5 down because 9249.3 is binary-inexact). The gold and
// the page's plan walker must agree to the cent on every hop.
const pctOfCents = (c, pct) => Math.round((c * (100 - pct)) / 100);
const taxOnCents = (c, tax) => Math.round((c * (100 + tax)) / 100);
const convertOfCents = (c, rate) => Math.round(c * rate);
const moneyCents = (c) => `$${c / 100}`;
const afterPct = (v, pct) => moneyCents(pctOfCents(v * 100, pct));
// Independent gold for the three-hop plan: discount one hop, then tax the
// result — computed here from the generator's own numbers (never from the
// page's code).
const afterPctTax = (v, pct, tax) => moneyCents(taxOnCents(pctOfCents(v * 100, pct), tax));
// Independent gold for stacked discounts: two discount hops, one rounding each.
const afterTwoPct = (v, p1, p2) => moneyCents(pctOfCents(pctOfCents(v * 100, p1), p2));
// Independent gold for the order-reversed plan: tax one hop, then discount the
// result. Order is part of the claim.
const taxThenPct = (v, tax, pct) => moneyCents(pctOfCents(taxOnCents(v * 100, tax), pct));
// Independent gold for depth-4 plans: three tail hops, one rounding each.
const afterPctTaxPct = (v, p1, tax, p2) => moneyCents(pctOfCents(taxOnCents(pctOfCents(v * 100, p1), tax), p2));
const afterTwoPctTax = (v, p1, p2, tax) => moneyCents(taxOnCents(pctOfCents(pctOfCents(v * 100, p1), p2), tax));
// Independent gold for breadth bases: mean/median/top-k computed in integer
// cents (never from the page's code), then discounted/taxed with the same
// round-to-the-cent-per-hop rule.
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
// Ranked-subset and range bases, in integer cents (never from the page).
const twoCheapestCents = (xs) => { const c = centsOf(xs); return c[0] + c[1]; };
const twoPriciestCents = (xs) => { const c = centsOf(xs); return c[c.length - 1] + c[c.length - 2]; };
const threeCheapestCents = (xs) => { const c = centsOf(xs); return c[0] + c[1] + c[2]; };
const firstLastCents = (xs) => { const c = xs.map((x) => Math.round(x * 100)); return c[0] + c[c.length - 1]; };
const rangeCents = (xs) => { const c = centsOf(xs); return c[c.length - 1] - c[0]; };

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
  // Stacked discounts: aggregate → discount → discount. A second discount is
  // a distinct plan from discount→tax; the certificate carries `extra`.
  { key: "cheapest-stack", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the cheapest after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(Math.min(...prices), pct, extra)} delivered.` },
  { key: "priciest-stack", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the priciest after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(Math.max(...prices), pct, extra)} delivered.` },
  { key: "total-stack", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the total after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(prices.reduce((s, x) => s + x, 0), pct, extra)} delivered.` },
  { key: "diff-stack", rows: () => 2, ask: (names, prices, pct, tax, extra) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(Math.abs(prices[0] - prices[1]), pct, extra)} delivered.` },
  // Breadth bases composed with the discount/tax engine: mean, median, top-k.
  { key: "mean-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the average after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(meanCents(prices), pct))} delivered.` },
  { key: "median-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the median after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(medianCents(prices), pct))} delivered.` },
  { key: "topk-pct", rows: () => ri(3, 6), ask: (names, prices, pct) => `what is the top 2 total after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${moneyCents(pctOfCents(topCents(prices, 2), pct))} delivered.` },
  { key: "median-pct-tax", rows: () => ri(2, 6), ask: (names, prices, pct, tax) => `what is the median after ${pct}% off with ${tax}% tax?`, gold: (names, prices, pct, tax) => `The price is ${moneyCents(taxOnCents(pctOfCents(medianCents(prices), pct), tax))} delivered.` },
  // Ranked-subset and range bases — the remaining breadth primitives as the
  // first hop, then pct.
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
  // Tax-first plans: base → tax → pct. The order is bound in the plan, so a
  // proof that reverses the tail is rejected even though both operands match.
  { key: "total-tax-pct", rows: () => ri(2, 6), ask: (names, prices, pct, tax) => `what is the total with ${tax}% tax then ${pct}% off?`, gold: (names, prices, pct, tax) => `The price is ${taxThenPct(prices.reduce((s, x) => s + x, 0), tax, pct)} delivered.` },
  { key: "cheapest-tax-pct", rows: () => ri(2, 6), ask: (names, prices, pct, tax) => `what is the cheapest with ${tax}% tax then ${pct}% off?`, gold: (names, prices, pct, tax) => `The price is ${taxThenPct(Math.min(...prices), tax, pct)} delivered.` },
  { key: "diff-tax-pct", rows: () => 2, ask: (names, prices, pct, tax) => `how much more is ${names[0]} than ${names[1]} with ${tax}% tax then ${pct}% off?`, gold: (names, prices, pct, tax) => `The price is ${taxThenPct(Math.abs(prices[0] - prices[1]), tax, pct)} delivered.` },
  // Named-item bases: one row resolved EXACTLY, then the same ordered tails.
  // Extra rows are present, so this exercises exact lookup, not position.
  { key: "name-pct-tax", rows: () => ri(1, 4), ask: (names, prices, pct, tax) => `what is the price of ${names[0]} after ${pct}% off with ${tax}% tax?`, gold: (names, prices, pct, tax) => `The price is ${afterPctTax(prices[0], pct, tax)} delivered.` },
  { key: "name-stack", rows: () => ri(1, 4), ask: (names, prices, pct, tax, extra) => `what is the price of ${names[0]} after ${pct}% off then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPct(prices[0], pct, extra)} delivered.` },
  { key: "name-tax-pct", rows: () => ri(1, 4), ask: (names, prices, pct, tax) => `what is the price of ${names[0]} with ${tax}% tax then ${pct}% off?`, gold: (names, prices, pct, tax) => `The price is ${taxThenPct(prices[0], tax, pct)} delivered.` },
  // Four-hop plans: three tail hops — two discounts and one tax — in both
  // orders, so depth 4 and hop order are both measured.
  { key: "total-4hop-a", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the total after ${pct}% off with ${tax}% tax then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterPctTaxPct(prices.reduce((s, x) => s + x, 0), pct, tax, extra)} delivered.` },
  { key: "cheapest-4hop-a", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the cheapest after ${pct}% off with ${tax}% tax then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterPctTaxPct(Math.min(...prices), pct, tax, extra)} delivered.` },
  { key: "diff-4hop-a", rows: () => 2, ask: (names, prices, pct, tax, extra) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off with ${tax}% tax then an extra ${extra}% off?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterPctTaxPct(Math.abs(prices[0] - prices[1]), pct, tax, extra)} delivered.` },
  { key: "total-4hop-b", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the total after ${pct}% off then an extra ${extra}% off with ${tax}% tax?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPctTax(prices.reduce((s, x) => s + x, 0), pct, extra, tax)} delivered.` },
  { key: "cheapest-4hop-b", rows: () => ri(2, 6), ask: (names, prices, pct, tax, extra) => `what is the cheapest after ${pct}% off then an extra ${extra}% off with ${tax}% tax?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPctTax(Math.min(...prices), pct, extra, tax)} delivered.` },
  { key: "diff-4hop-b", rows: () => 2, ask: (names, prices, pct, tax, extra) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off then an extra ${extra}% off with ${tax}% tax?`, gold: (names, prices, pct, tax, extra) => `The price is ${afterTwoPctTax(Math.abs(prices[0] - prices[1]), pct, extra, tax)} delivered.` },
];

function example(index = 0) {
  // Round-robin across plans so every shipped plan is measured on every run,
  // not left to chance. Rows, prices, and rates stay seeded-random.
  const plan = PLANS[index % PLANS.length];
  const n = plan.rows();
  const names = uniqueNames(n);
  const prices = names.map(() => ri(5, 9999));
  const pct = pick([10, 20, 25, 30, 40, 50, 60, 75]);
  const tax = pick([5, 6, 8, 10, 12, 15, 20]);
  // Keep the second discount different from the first so a swap is a real
  // mutation, not an identity.
  const extra = pct === 10 ? 15 : 10;
  const rate = pick([0.5, 0.75, 0.9, 1.1, 1.25, 1.5]);
  const body = names.map((name, i) => `-${name}|$${prices[i]}`).join("\n");
  return {
    plan: plan.key,
    prompt: `rows: ${body}\nq: ${plan.ask(names, prices, pct, tax, extra, rate)}\na: `,
    gold: plan.gold(names, prices, pct, tax, extra, rate),
  };
}

// ── 1. composition suite + the generator-alone control ──────────────────────
console.log("COMPOSITION SUITE — multi-hop answers certified, plan in the proof");
const N = 200;
const tasks = Array.from({ length: N }, (_, i) => example(i));
const byPlan = new Map();
let good = 0, verified = 0, wrong = 0;
for (const t of tasks) {
  const c = certifiedMultiHop(t.prompt);
  if (!c) { wrong += 1; fail(`no certificate: ${t.prompt.split("\n").pop()}`); continue; }
  if (c.text !== t.gold) { wrong += 1; fail(`wrong: ${JSON.stringify(c.text)} vs ${JSON.stringify(t.gold)}`); continue; }
  good += 1;
  if (verifyMultiHopCertificate(t.prompt, c.proof)) verified += 1;
  const s = byPlan.get(t.plan) ?? { n: 0, ok: 0 };
  s.n += 1; s.ok += 1;
  byPlan.set(t.plan, s);
}
for (const [plan, s] of [...byPlan.entries()].sort()) {
  console.log(`  ${plan.padEnd(13)} ${s.ok}/${s.n} certified-correct`);
}
if (good !== N || wrong !== 0) fail(`only ${good}/${N} compositions certified-correct`);
else ok(`${good}/${N} multi-hop answers certified-correct`);
if (verified !== good) fail(`${good - verified} composition certificate(s) failed verification`);
else ok(`${verified}/${good} composition certificates verify`);

// ── 1b. deployed routing order ──────────────────────────────────────────────
// The page tries the flat certified layer first, then composition, then the
// extended breadth layer. Earlier layers must REFUSE composition prompts, or
// they shadow the correct answer. This section runs the real order.
console.log("\nDEPLOYED ROUTING ORDER — certifiedAnswer ?? certifiedMultiHop ?? certifiedExtended");
let routed = 0, shadowed = 0;
for (const t of tasks) {
  const r = route(t.prompt);
  if (!r) { fail(`the deployed order answered nothing for: ${t.prompt.split("\n").pop()}`); continue; }
  if (r.text !== t.gold) { fail(`the deployed order answered ${JSON.stringify(r.text)} vs ${JSON.stringify(t.gold)}`); continue; }
  if (r.method !== "composition") { shadowed += 1; fail(`a non-composition layer shadowed a composition prompt: ${t.prompt.split("\n").pop()}`); continue; }
  routed += 1;
}
if (routed === N && shadowed === 0) ok(`${routed}/${N} composition prompts win through the deployed order — 0 shadowed`);
else fail(`${routed}/${N} routed, ${shadowed} shadowed by an earlier layer`);

// The exact two-hop defect this check was written to catch: the flat layer
// used to read "total" as a row name (fuzzy substring) and answer one hop.
const twoHopRegression = "rows: -a|$100\n-b|$300\nq: what is the total after 10% off?\na: ";
const twoHopRoute = route(twoHopRegression);
if (!twoHopRoute || twoHopRoute.text !== "The price is $360 delivered.") {
  fail(`2-hop total after 10% off should route to $360, got ${JSON.stringify(twoHopRoute?.text)}`);
} else if (certifiedAnswer(twoHopRegression) !== null) {
  fail("the flat layer still claims a 2-hop composition prompt");
} else ok("2-hop total after 10% off routes to $360 — flat layer refuses it");

// And the same shape at depth three.
const threeHopRegression = "rows: -a|$100\n-b|$300\nq: what is the total after 10% off with 8% tax?\na: ";
const threeHopRoute = route(threeHopRegression);
if (!threeHopRoute || threeHopRoute.text !== "The price is $388.8 delivered.") {
  fail(`3-hop total after 10% off with 8% tax should route to $388.8, got ${JSON.stringify(threeHopRoute?.text)}`);
} else if (certifiedAnswer(threeHopRegression) !== null) {
  fail("the flat layer still claims a 3-hop composition prompt");
} else ok("3-hop total after 10% off with 8% tax routes to $388.8 — flat layer refuses it");

// The order-reversed plan is a composition too — and before this increment
// the flat layer answered the bare minimum ($100) and the extended layer
// answered the tax-only total ($432), both ignoring the trailing discount.
const taxFirst = "rows: -a|$100\n-b|$300\nq: what is the total with 8% tax then 10% off?\na: ";
const taxFirstRoute = route(taxFirst);
if (!taxFirstRoute || taxFirstRoute.text !== "The price is $388.8 delivered.") {
  fail(`tax-first total should route to $388.8, got ${JSON.stringify(taxFirstRoute?.text)}`);
} else if (certifiedAnswer(taxFirst) !== null) {
  fail("the flat layer still claims a tax-first composition prompt");
} else if (certifiedExtended(taxFirst) !== null) {
  fail("the extended layer still claims a tax-first composition prompt");
} else ok("3-hop total with 8% tax then 10% off routes to $388.8 — flat and extended layers refuse it");

// A sub-part tax prompt (no trailing discount, no `total`) is refused by every
// layer rather than answered as a total: measured before the fix, the extended
// layer answered "$432" for "cheapest with 8% tax then 10% off", and after the
// total-anchoring it refuses the bare sub-part too.
const subPartTax = "rows: -a|$100\n-b|$300\nq: what is the cheapest with 8% tax?\na: ";
if (certifiedAnswer(subPartTax) !== null || certifiedMultiHop(subPartTax) !== null || certifiedExtended(subPartTax) !== null) {
  fail("a sub-part tax prompt was answered by some layer instead of refused");
} else ok("a sub-part tax prompt is refused by every layer — no silent sub-answer");

// Named-item composition closes the same shape at the base hop. Measured
// before this fix, the flat layer answered $80 (the first discount) instead
// of $72 for "price of alpha after 20% off then an extra 10% off".
const namedStack = "rows: -alpha|$100\nq: what is the price of alpha after 20% off then an extra 10% off?\na: ";
const namedStackRoute = route(namedStack);
if (!namedStackRoute || namedStackRoute.text !== "The price is $72 delivered.") {
  fail(`named stacked discount should route to $72, got ${JSON.stringify(namedStackRoute?.text)}`);
} else if (certifiedAnswer(namedStack) !== null) {
  fail("the flat layer still claims a named stacked-discount prompt");
} else ok("named stacked discount routes to $72 ($100 → $80 → $72) — flat layer refuses it");

// Depth four is reachable and ordered: the same three tail hops in two orders.
const fourHop = "rows: -a|$100\n-b|$300\nq: what is the total after 20% off with 8% tax then an extra 10% off?\na: ";
const fourHopRoute = route(fourHop);
if (!fourHopRoute || fourHopRoute.text !== "The price is $311.04 delivered.") {
  fail(`4-hop total→pct→tax→pct should route to $311.04, got ${JSON.stringify(fourHopRoute?.text)}`);
} else if (certifiedAnswer(fourHop) !== null || certifiedExtended(fourHop) !== null) {
  fail("an earlier layer still claims a 4-hop composition prompt");
} else ok("4-hop total→pct→tax→pct routes to $311.04 — flat and extended layers refuse it");

// The remaining breadth primitives compose too: two/three cheapest, two
// priciest, first+last, and range, then pct.
const subsetHop = "rows: -a|$100\n-b|$300\n-c|$200\nq: what is the total of the two cheapest after 10% off?\na: ";
const subsetRoute = route(subsetHop);
if (!subsetRoute || subsetRoute.text !== "The price is $270 delivered.") {
  fail(`two-cheapest→pct should route to $270, got ${JSON.stringify(subsetRoute?.text)}`);
} else if (certifiedAnswer(subsetHop) !== null) {
  fail("the flat layer still claims a ranked-subset composition prompt");
} else ok("two-cheapest→pct routes to $270 ($100 + $200, then 10% off) — flat layer refuses it");

// The convert operator composes too, in both orders; both earlier layers refuse.
const rateHop = "rows: -a|$100\n-b|$300\nq: what is the total after 10% off at a rate of 0.9?\na: ";
const rateRoute = route(rateHop);
if (!rateRoute || rateRoute.text !== "The price is $324 delivered.") {
  fail(`total→pct→rate should route to $324, got ${JSON.stringify(rateRoute?.text)}`);
} else if (certifiedAnswer(rateHop) !== null || certifiedExtended(rateHop) !== null) {
  fail("an earlier layer still claims a rate-tail composition prompt");
} else ok("total→pct→rate routes to $324 ($400 → $360 → ×0.9) — flat and extended layers refuse it");

// A single named item's discount is NOT a composition: the flat layer must
// still own it, so the routing split is exact in both directions.
const flatPct = "rows: -a|$100\nq: what is the price after 25% off?\na: ";
const flatRoute = route(flatPct);
if (!flatRoute || flatRoute.text !== "The price is $75 delivered." || flatRoute.method === "composition") {
  fail(`a flat single-item discount should stay flat: ${JSON.stringify(flatRoute?.text)} / ${flatRoute?.method}`);
} else ok("a flat single-item discount stays in the flat layer ($75)");

// the control: the neural model alone, free decoding, on the SAME tasks
console.log("\nGENERATOR-ALONE CONTROL — the neural model, free decoding, same 200 tasks");
const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const { engine, model } = await m.loadEntangledModel({ engineSource, weightsBytes });
let neuralExact = 0;
const neuralSample = [];
for (const t of tasks) {
  const got = engine.run(model, { prompt: t.prompt, steps: 32, temperature: 0 }).text;
  if (got === t.gold) neuralExact += 1;
  else if (neuralSample.length < 3) neuralSample.push(got);
}
console.log(`  neural alone: ${neuralExact}/${N} exact`);
for (const g of neuralSample) console.log(`    e.g. ${JSON.stringify(g.slice(0, 60))}`);
ok(`composition lifts this class ${neuralExact}/${N} → ${good}/${N} with 0 silent errors`);

// ── 2. mutations ─────────────────────────────────────────────────────────────
console.log("\nMUTATIONS — answer, percent, tax, extra, plan, operand, commitment, extra byte — all must be rejected");
let mutations = 0, falseAccepts = 0;
for (const t of tasks) {
  const c = certifiedMultiHop(t.prompt);
  if (!c) continue;
  const muts = [
    () => { const x = structuredClone(c.proof); x.answer = x.answer.replace(/\d/, (d) => String((Number(d) + 1) % 10)); return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.percent = (x.percent + 1) % 101; return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.tax = x.tax === null || x.tax === undefined ? 7 : (x.tax + 1) % 41; return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.extra = x.extra === null || x.extra === undefined ? 7 : (x.extra + 1) % 101; return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.rate = (x.rate ?? 1) + 0.15; return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.plan = [x.plan[0] === "cheapest" ? "priciest" : "cheapest", ...x.plan.slice(1)]; return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.rows[x.rows.length - 1].price += 1; return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.promptRoot = "0".repeat(64); return [t.prompt, x]; },
    () => [`${t.prompt} `, c.proof],
  ];
  // A top-k proof must bind k: changing it is a different base (or invalid).
  if (c.proof.plan[0] === "topk") {
    muts.push(() => { const x = structuredClone(c.proof); x.k = x.k === 1 ? 2 : x.k - 1; return [t.prompt, x]; });
  }
  // A named base must bind the exact row it resolved; any other name refuses.
  if (c.proof.plan[0] === "name") {
    muts.push(() => { const x = structuredClone(c.proof); x.a = `${x.a}zz`; return [t.prompt, x]; });
  }
  // A proof that drops one tail hop is a different (rejected) claim.
  if (c.proof.plan.length >= 3) {
    muts.push(() => { const x = structuredClone(c.proof); x.plan = x.plan.slice(0, -1); x.tax = null; x.extra = null; return [t.prompt, x]; });
    // Swapping the two discounts keeps both operands but changes the plan's
    // derivation, so the certificate no longer matches the prompt.
    if (c.proof.plan.filter((h) => h === "pct").length === 2) {
      muts.push(() => { const x = structuredClone(c.proof); [x.percent, x.extra] = [x.extra, x.percent]; return [t.prompt, x]; });
    }
    // Hop-order swap: same operands, reversed first two tail hops. Order is
    // part of the claim (tax-then-discount can differ from discount-then-tax
    // by a cent), so the certificate must be rejected, not re-derived.
    if (c.proof.plan[1] !== c.proof.plan[2]) {
      muts.push(() => { const x = structuredClone(c.proof); x.plan = [x.plan[0], x.plan[2], x.plan[1], ...x.plan.slice(3)]; return [t.prompt, x]; });
    }
  }
  for (const make of muts) {
    mutations += 1;
    const [p, x] = make();
    if (verifyMultiHopCertificate(p, x)) falseAccepts += 1;
  }
}
if (falseAccepts !== 0) fail(`${falseAccepts} mutated composition(s) still verified`);
else ok(`${mutations} mutations rejected — 0 false accepts`);

// ── 3. abstention ────────────────────────────────────────────────────────────
console.log("\nABSTENTION — ambiguity refused, well-defined answers certified");
// operand-resolving plans must refuse ambiguity, exactly like the flat families
const dupDiff = "rows: -a|$100\n-a|$200\n-b|$300\nq: how much more is a than b after 10% off?\na: ";
if (certifiedMultiHop(dupDiff) !== null) fail("duplicate-name operands were certified (diff-pct)");
else ok("duplicate-name operands refused (diff-pct)");
// aggregation plans are unambiguous under duplicate names — same as the flat
// families: min/max/sum are well defined, so they certify
const dupCheapest = "rows: -a|$100\n-a|$200\nq: what is the cheapest after 30% off?\na: ";
const dupCert = certifiedMultiHop(dupCheapest);
if (dupCert === null || dupCert.text !== "The price is $70 delivered.") {
  fail(`aggregation under duplicate names should certify (flat-family semantics): ${JSON.stringify(dupCert?.text)}`);
} else ok("aggregation under duplicate names certified — same semantics as the flat families");
// a named diff resolves even with extra rows present
const threeRowDiff = "rows: -a|$100\n-b|$200\n-c|$300\nq: how much more is a than b after 10% off?\na: ";
const threeCert = certifiedMultiHop(threeRowDiff);
if (threeCert === null || threeCert.text !== "The price is $90 delivered.") {
  fail(`a named diff over 3 rows should resolve: ${JSON.stringify(threeCert?.text)}`);
} else ok("named diff over 3 rows resolves");
const ooc = [
  "q: what is the capital of France?\na: ",
  "q: what is the total after 10% off?\na: ",                       // no rows
  "rows: -a|$100\nq: what is the cheapest after 30% off next week?\na: ", // out of algebra
  "rows: -a|$100\n-b|$200\nq: which is cheaper after 30% off: a or b?\na: ", // not yet a shipped plan
  "rows: -a|$100\nq: what is the cheapest after 20% off with -5% tax?\na: ", // negative tax
  "rows: -a|$100\nq: what is the cheapest after 20% off with 8% tax next week?\na: ", // trailing words
  "rows: -a|$100\nq: what is the total after 10% off then an extra -5% off?\na: ", // negative second discount
  "rows: -a|$100\nq: what is the total after 10% off then an extra 5% off next week?\na: ", // trailing words
  "rows: -a|$100\n-b|$300\nq: what is the top 3 total after 10% off?\na: ", // k > rows
  "rows: -a|$100\n-b|$300\nq: what is the top 0 total after 10% off?\na: ", // k < 1
  "rows: -a|$100\n-b|$300\nq: what is the cheapest with 8% tax?\na: ", // sub-part: tax without total, no discount hop
  "rows: -a|$100\nq: what is the total with -5% tax then 10% off?\na: ", // negative first-hop tax
  "rows: -a|$100\nq: what is the total with 8% tax then 110% off?\na: ", // discount outside 0–100%
  "rows: -a|$100\nq: what is the total with 8% tax then 10% off next week?\na: ", // trailing words
  "rows: -a|$100\n-a|$200\nq: what is the price of a after 10% off with 8% tax?\na: ", // ambiguous named base
  "rows: -a|$100\nq: what is the price of z after 10% off with 8% tax?\na: ", // missing named base
  "rows: -a|$100\nq: what is the total after 20% off with 8% tax then an extra 110% off?\na: ", // 4-hop discount > 100%
  "rows: -a|$100\nq: what is the total after 20% off with 8% tax then an extra 10% off next week?\na: ", // 4-hop trailing words
  "rows: -a|$100\nq: what is the total of the two cheapest after 10% off?\na: ", // needs 2 rows
  "rows: -a|$100\n-b|$200\nq: what is the total of the three cheapest after 10% off?\na: ", // needs 3 rows
  "rows: -a|$100\nq: what is the total after 10% off at a rate of 0?\na: ", // rate must be > 0
  "rows: -a|$100\nq: what is the total at a rate of -0.5 then 10% off?\na: ", // negative rate
];
let refused = 0;
for (const p of ooc) if (certifiedMultiHop(p) === null) refused += 1;
if (refused !== ooc.length) fail(`only ${refused}/${ooc.length} out-of-algebra prompts refused`);
else ok(`${refused}/${ooc.length} out-of-algebra prompts refused (never guessed)`);

// The three-hop boundary, both directions: 0% tax is a legitimate hop and must
// certify; the certificate must carry all three hops and verify.
const zeroTax = "rows: -a|$100\nq: what is the cheapest after 20% off with 0% tax?\na: ";
const zeroCert = certifiedMultiHop(zeroTax);
if (!zeroCert || zeroCert.text !== "The price is $80 delivered.") {
  fail(`a 0% tax hop should certify at $80: ${JSON.stringify(zeroCert?.text)}`);
} else if (zeroCert.proof.plan.join("→") !== "cheapest→pct→tax") {
  fail(`the certificate should carry three hops: ${JSON.stringify(zeroCert.proof.plan)}`);
} else ok("a 0% tax hop certifies and carries cheapest→pct→tax");

const depthPrompt = "rows: -a|$100\n-b|$300\nq: what is the total after 10% off with 8% tax?\na: ";
const depthCert = certifiedMultiHop(depthPrompt);
if (!depthCert || depthCert.text !== "The price is $388.8 delivered.") {
  fail(`3-hop total→pct→tax should be $388.8: ${JSON.stringify(depthCert?.text)}`);
} else if (!verifyMultiHopCertificate(depthPrompt, depthCert.proof)) {
  fail("the three-hop certificate does not verify");
} else ok("3-hop total→pct→tax certifies ($400 → $360 → $388.8) and verifies");

// Stacked discounts are a distinct three-hop plan: the certificate carries
// `extra`, and the same boundary holds in both directions.
const stackPrompt = "rows: -a|$100\n-b|$300\nq: what is the total after 20% off then an extra 10% off?\na: ";
const stackCert = certifiedMultiHop(stackPrompt);
if (!stackCert || stackCert.text !== "The price is $288 delivered.") {
  fail(`stacked total→pct→pct should be $288: ${JSON.stringify(stackCert?.text)}`);
} else if (!verifyMultiHopCertificate(stackPrompt, stackCert.proof)) {
  fail("the stacked-discount certificate does not verify");
} else if (stackCert.proof.plan.join("→") !== "total→pct→pct" || stackCert.proof.extra !== 10) {
  fail(`the stacked certificate should carry total→pct→pct with extra 10: ${JSON.stringify(stackCert.proof.plan)} / ${stackCert.proof.extra}`);
} else ok("stacked total→pct→pct certifies ($400 → $320 → $288) and verifies");

// Hop order is part of the claim: at $0.83, 5% tax then 10% off is $0.78,
// while discount-then-tax is $0.79. Both certify, each with its own plan.
const orderTaxFirst = "rows: -a|$0.83\nq: what is the total with 5% tax then 10% off?\na: ";
const orderPctFirst = "rows: -a|$0.83\nq: what is the total after 10% off with 5% tax?\na: ";
const orderA = certifiedMultiHop(orderTaxFirst);
const orderB = certifiedMultiHop(orderPctFirst);
if (!orderA || orderA.text !== "The price is $0.78 delivered.") {
  fail(`tax-then-pct should be $0.78: ${JSON.stringify(orderA?.text)}`);
} else if (!orderB || orderB.text !== "The price is $0.79 delivered.") {
  fail(`pct-then-tax should be $0.79: ${JSON.stringify(orderB?.text)}`);
} else if (orderA.proof.plan.join("→") !== "total→tax→pct" || orderB.proof.plan.join("→") !== "total→pct→tax") {
  fail(`hop order must be bound: ${JSON.stringify(orderA.proof.plan)} / ${JSON.stringify(orderB.proof.plan)}`);
} else if (!verifyMultiHopCertificate(orderTaxFirst, orderA.proof) || !verifyMultiHopCertificate(orderPctFirst, orderB.proof)) {
  fail("an order-bound certificate does not verify");
} else ok("hop order is bound: $0.83 at 5% tax then 10% off is $0.78; the reverse order is $0.79");

// Breadth bases compose: median→pct and topk→pct, with k bound in the proof.
const medianPrompt = "rows: -a|$100\n-b|$300\n-c|$200\nq: what is the median after 20% off?\na: ";
const medianCert = certifiedMultiHop(medianPrompt);
if (!medianCert || medianCert.text !== "The price is $160 delivered.") {
  fail(`median→pct should be $160: ${JSON.stringify(medianCert?.text)}`);
} else if (!verifyMultiHopCertificate(medianPrompt, medianCert.proof)) {
  fail("the median→pct certificate does not verify");
} else if (medianCert.proof.plan.join("→") !== "median→pct") {
  fail(`the median certificate should carry median→pct: ${JSON.stringify(medianCert.proof.plan)}`);
} else ok("median→pct certifies ($200 → $160) and verifies");

const topPrompt = "rows: -a|$100\n-b|$300\n-c|$200\nq: what is the top 2 total after 10% off?\na: ";
const topCert = certifiedMultiHop(topPrompt);
if (!topCert || topCert.text !== "The price is $450 delivered.") {
  fail(`topk→pct should be $450: ${JSON.stringify(topCert?.text)}`);
} else if (!verifyMultiHopCertificate(topPrompt, topCert.proof)) {
  fail("the topk→pct certificate does not verify");
} else if (topCert.proof.plan.join("→") !== "topk→pct" || topCert.proof.k !== 2) {
  fail(`the topk certificate should carry topk→pct with k=2: ${JSON.stringify(topCert.proof.plan)} / ${topCert.proof.k}`);
} else ok("topk→pct certifies ($500 → $450, k=2) and verifies");

// A named base resolves exactly: "a" and "aa" are different rows, and a row
// literally named "total" is a row, not the aggregate keyword.
const substr = "rows: -a|$100\n-aa|$200\nq: what is the price of aa after 10% off with 8% tax?\na: ";
const substrCert = certifiedMultiHop(substr);
if (!substrCert || substrCert.text !== "The price is $194.4 delivered." || substrCert.proof.a !== "aa") {
  fail(`the exact name "aa" should resolve to $194.4: ${JSON.stringify(substrCert?.text)} / ${substrCert?.proof.a}`);
} else if (certifiedMultiHop(substr.replace("-aa|$200", "-a|$200")) !== null) {
  fail("duplicate names must refuse, not pick one");
} else ok('named base resolves exactly: "aa" ≠ "a", and a duplicate name refuses');

const totalRow = "rows: -total|$50\n-a|$100\nq: what is the price of total after 10% off with 8% tax?\na: ";
const totalCert = certifiedMultiHop(totalRow);
if (!totalCert || totalCert.text !== "The price is $48.6 delivered." || totalCert.proof.a !== "total") {
  fail(`a row named "total" should resolve exactly: ${JSON.stringify(totalCert?.text)} / ${totalCert?.proof.a}`);
} else ok('a row named "total" resolves exactly ($50 → $48.6) — no keyword/fuzzy confusion');

// Depth four, both orders, with a value where the orders diverge by a cent:
// $0.05 at 10% off → 10% tax → 10% off is $0.05; discount twice then tax is
// $0.06. Each certificate names its own order.
const fourA = "rows: -a|$0.05\nq: what is the total after 10% off with 10% tax then an extra 10% off?\na: ";
const fourB = "rows: -a|$0.05\nq: what is the total after 10% off then an extra 10% off with 10% tax?\na: ";
const certA = certifiedMultiHop(fourA);
const certB = certifiedMultiHop(fourB);
if (!certA || certA.text !== "The price is $0.05 delivered.") {
  fail(`4-hop pct→tax→pct should be $0.05: ${JSON.stringify(certA?.text)}`);
} else if (!certB || certB.text !== "The price is $0.06 delivered.") {
  fail(`4-hop pct→pct→tax should be $0.06: ${JSON.stringify(certB?.text)}`);
} else if (certA.proof.plan.join("→") !== "total→pct→tax→pct" || certB.proof.plan.join("→") !== "total→pct→pct→tax") {
  fail(`depth-4 order must be bound: ${JSON.stringify(certA.proof.plan)} / ${JSON.stringify(certB.proof.plan)}`);
} else if (!verifyMultiHopCertificate(fourA, certA.proof) || !verifyMultiHopCertificate(fourB, certB.proof)) {
  fail("a depth-4 certificate does not verify");
} else ok("depth 4 is ordered: $0.05 at pct→tax→pct is $0.05; pct→pct→tax is $0.06");

// Ranked-subset and range bases, with known numbers over $100/$300/$200.
const subsetRows = "rows: -a|$100\n-b|$300\n-c|$200";
const subsetCases = [
  ["what is the total of the two cheapest after 10% off?", "two-cheapest→pct", "$270"],
  ["what is the total of the two most expensive after 10% off?", "two-priciest→pct", "$450"],
  ["what is the total of the three cheapest after 10% off?", "three-cheapest→pct", "$540"],
  ["what is the total of the first and last after 10% off?", "first-last→pct", "$270"],
  ["what is the range after 10% off?", "range→pct", "$180"],
];
let subsetBad = 0;
for (const [q, plan, text] of subsetCases) {
  const prompt = `${subsetRows}\nq: ${q}\na: `;
  const c = certifiedMultiHop(prompt);
  if (!c || c.text !== `The price is ${text} delivered.` || c.proof.plan.join("→") !== plan || !verifyMultiHopCertificate(prompt, c.proof)) {
    subsetBad += 1;
    fail(`subset/range base failed: ${q} → ${JSON.stringify(c?.text)} / ${c?.proof.plan.join("→")}`);
  }
}
if (subsetBad === 0) ok("ranked-subset and range bases certify exactly: $270 / $450 / $540 / $270 / $180");

// The rate tail is order-bound: at $0.01, 30% off then ×1.5 is $0.02, while
// ×1.5 then 30% off is $0.01. Each certificate names its own order.
const rateA = "rows: -a|$0.01\nq: what is the total after 30% off at a rate of 1.5?\na: ";
const rateB = "rows: -a|$0.01\nq: what is the total at a rate of 1.5 then 30% off?\na: ";
const rateCertA = certifiedMultiHop(rateA);
const rateCertB = certifiedMultiHop(rateB);
if (!rateCertA || rateCertA.text !== "The price is $0.02 delivered.") {
  fail(`pct→rate should be $0.02: ${JSON.stringify(rateCertA?.text)}`);
} else if (!rateCertB || rateCertB.text !== "The price is $0.01 delivered.") {
  fail(`rate→pct should be $0.01: ${JSON.stringify(rateCertB?.text)}`);
} else if (rateCertA.proof.plan.join("→") !== "total→pct→rate" || rateCertB.proof.plan.join("→") !== "total→rate→pct") {
  fail(`rate order must be bound: ${JSON.stringify(rateCertA.proof.plan)} / ${JSON.stringify(rateCertB.proof.plan)}`);
} else if (!verifyMultiHopCertificate(rateA, rateCertA.proof) || !verifyMultiHopCertificate(rateB, rateCertB.proof)) {
  fail("a rate-tail certificate does not verify");
} else ok("rate order is bound: $0.01 at pct→rate is $0.02; rate→pct is $0.01");

console.log(
  failures === 0
    ? `\nCOMPOSITION: ${good}/${N} certified-correct · ${verified}/${good} verify · ${mutations} mutations rejected · neural alone ${neuralExact}/${N} — reasoning as verified chains over breadth (incl. ranked subsets and range) and named bases, depth 2–4 hops, with hop order bound (tax, stacked discounts, tax-first, convert)`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
