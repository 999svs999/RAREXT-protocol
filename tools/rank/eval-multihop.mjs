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
 *   1. COMPOSITION SUITE — 200 generated multi-hop tasks across 4 plans
 *      (cheapest→pct, priciest→pct, total→pct, diff→pct). Every answer must be
 *      certified-correct and verify; the NEURAL MODEL ALONE answers the same
 *      200 freely (temperature 0) as the generator-alone control.
 *
 *   2. MUTATIONS — answer digit, percent, plan, operand row, promptRoot, and
 *      a prompt with one extra byte: all must be rejected. 0 false accepts.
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
const { certifiedMultiHop, verifyMultiHopCertificate } = m;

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
const afterPct = (v, pct) => money(Math.round(v * (100 - pct)) / 100);

const PLANS = [
  { key: "cheapest-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the cheapest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct(Math.min(...prices), pct)} delivered.` },
  { key: "priciest-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the priciest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct(Math.max(...prices), pct)} delivered.` },
  { key: "total-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the total after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct(prices.reduce((s, x) => s + x, 0), pct)} delivered.` },
  { key: "diff-pct", rows: () => 2, ask: (names, prices, pct) => `how much more is ${names[0]} than ${names[1]} after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct(Math.abs(prices[0] - prices[1]), pct)} delivered.` },
  { key: "second-min-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the second cheapest after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct([...prices].sort((a, b) => a - b)[1], pct)} delivered.` },
  { key: "second-max-pct", rows: () => ri(2, 6), ask: (names, prices, pct) => `what is the second most expensive after ${pct}% off?`, gold: (names, prices, pct) => `The price is ${afterPct([...prices].sort((a, b) => b - a)[1], pct)} delivered.` },
];

function example() {
  const plan = pick(PLANS);
  const n = plan.rows();
  const names = uniqueNames(n);
  const prices = names.map(() => ri(5, 9999));
  const pct = pick([10, 20, 25, 30, 40, 50, 60, 75]);
  const body = names.map((name, i) => `-${name}|$${prices[i]}`).join("\n");
  return {
    plan: plan.key,
    prompt: `rows: ${body}\nq: ${plan.ask(names, prices, pct)}\na: `,
    gold: plan.gold(names, prices, pct),
  };
}

// ── 1. composition suite + the generator-alone control ──────────────────────
console.log("COMPOSITION SUITE — multi-hop answers certified, plan in the proof");
const N = 200;
const tasks = Array.from({ length: N }, example);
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
console.log("\nMUTATIONS — 6 per case, all must be rejected");
let mutations = 0, falseAccepts = 0;
for (const t of tasks) {
  const c = certifiedMultiHop(t.prompt);
  if (!c) continue;
  const muts = [
    () => { const x = structuredClone(c.proof); x.answer = x.answer.replace(/\d/, (d) => String((Number(d) + 1) % 10)); return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.percent = (x.percent + 1) % 101; return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.plan = [x.plan[0] === "cheapest" ? "priciest" : "cheapest", "pct"]; return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.rows[x.rows.length - 1].price += 1; return [t.prompt, x]; },
    () => { const x = structuredClone(c.proof); x.promptRoot = "0".repeat(64); return [t.prompt, x]; },
    () => [`${t.prompt} `, c.proof],
  ];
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
];
let refused = 0;
for (const p of ooc) if (certifiedMultiHop(p) === null) refused += 1;
if (refused !== ooc.length) fail(`only ${refused}/${ooc.length} out-of-algebra prompts refused`);
else ok(`${refused}/${ooc.length} out-of-algebra prompts refused (never guessed)`);

console.log(
  failures === 0
    ? `\nCOMPOSITION: ${good}/${N} certified-correct · ${verified}/${good} verify · ${mutations} mutations rejected · neural alone ${neuralExact}/${N} — reasoning as verified chains`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
