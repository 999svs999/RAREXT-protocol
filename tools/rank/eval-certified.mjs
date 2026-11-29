#!/usr/bin/env node
/**
 * eval-certified.mjs — measure the certified-answer layer, not the model.
 *
 * Three measurements, all falsifiable:
 *
 *   1. PUBLISHED SUITE — every one of the 200 held-out tasks must come back
 *      certified (answer + proof), and the proof must verify. The neural model
 *      alone scores 107/200; the certified path must be 200/200 because it
 *      refuses to answer what it cannot prove.
 *
 *   2. ADVERSARIAL FUZZ — 10,000 generated in-class prompts. Every certificate
 *      must verify against its prompt, and every mutation (answer digit,
 *      operand price, operation, weights digest) must be rejected. Zero false
 *      accepts is the guarantee; a single false accept fails the run.
 *
 *   3. OUT-OF-CLASS ABSTENTION — 1,000 prompts outside the ledger grammar
 *      (general knowledge, images, code, arithmetic word problems, chat).
 *      Every one must return null (the named refusal), never a guess.
 *
 *   node tools/rank/eval-certified.mjs
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { certifiedAnswer, verifyCertificate, verifyProof, sha256HexSync } = m;

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

// ── deterministic RNG so the fuzz is reproducible ───────────────────────────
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
const style = () => `${pick(ADJ)} ${pick(NOUN)} ${pick(ADJ)}`.slice(0, 28);

let nameCounter = 0;
function uniqueNames(n) {
  const seen = new Set();
  const out = [];
  while (out.length < n) {
    // a unique numeric suffix keeps names distinct without making them
    // unrealistic; it removes incidental contains-matches from the fuzz
    const s = `${style()} ${nameCounter++}`;
    if (!seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}

const money = (n) => `$${Math.round(n * 100) / 100}`;

/** Generate one in-class prompt + its gold answer. */
function example() {
  const family = pick(["lookup", "cheapest", "priciest", "diff", "total", "pct"]);
  // pct matches the published suite: one row, so the target is unambiguous.
  // A multi-row pct without a named item is ambiguous and is tested separately
  // as a refusal, never silently resolved.
  const n = family === "lookup" || family === "pct" ? 1 : ri(2, 6);
  const names = uniqueNames(n);
  const prices = names.map(() => ri(5, 9999));
  const rows = names.map((name, i) => ({ name, price: prices[i] }));
  const body = rows.map((r) => `-${r.name}|$${r.price}`).join("\n");

  if (family === "lookup") {
    return {
      family,
      prompt: `rows: ${body}\nq: what is the price of ${rows[0].name}?\na: `,
      gold: `The price is ${money(rows[0].price)} delivered.`,
    };
  }
  if (family === "cheapest") {
    return {
      family,
      prompt: `rows: ${body}\nq: which is cheapest?\na: `,
      gold: `The price is ${money(Math.min(...prices))} delivered.`,
    };
  }
  if (family === "priciest") {
    return {
      family,
      prompt: `rows: ${body}\nq: which is most expensive?\na: `,
      gold: `The price is ${money(Math.max(...prices))} delivered.`,
    };
  }
  if (family === "diff") {
    const [a, b] = rows;
    return {
      family,
      prompt: `rows: ${body}\nq: how much more is ${a.name} than ${b.name}?\na: `,
      gold: `${money(Math.abs(a.price - b.price))} more`,
    };
  }
  if (family === "total") {
    return {
      family,
      prompt: `rows: ${body}\nq: total of all?\na: `,
      gold: `The total is ${money(prices.reduce((s, x) => s + x, 0))} delivered.`,
    };
  }
  const pct = pick([10, 20, 25, 30, 40, 50, 60, 75]);
  return {
    family,
    prompt: `rows: ${body}\nq: what is the price after ${pct}% off?\na: `,
    gold: `The price is ${money(Math.round(rows[0].price * (100 - pct)) / 100)} delivered.`,
  };
}

// ── 0. the commitment function itself ───────────────────────────────────────
console.log("COMMITMENT — the synchronous SHA-256 must equal Node crypto");
const nodeSha = (s) => createHash("sha256").update(s).digest("hex");
const shaCases = ["", "abc", "The price is $692 delivered.", "a".repeat(55), "a".repeat(56), "a".repeat(64), "héllo 世界 🚀"];
for (let i = 0; i < 64; i += 1) shaCases.push(randomBytes(i).toString("base64"));
const shaBad = shaCases.filter((s) => sha256HexSync(s) !== nodeSha(s));
if (shaBad.length) fail(`${shaBad.length}/${shaCases.length} SHA-256 cases disagree with Node crypto`);
else ok(`${shaCases.length}/${shaCases.length} SHA-256 cases match Node crypto`);

// ── 1. published suite ──────────────────────────────────────────────────────
console.log("\nPUBLISHED SUITE — every answer must carry a proof");
const tasks = JSON.parse(readFileSync(join(REPO, "tools/rank/tasks.json"), "utf8"));
const list = Array.isArray(tasks) ? tasks : tasks.tasks;
let certified = 0, verified = 0, wrong = 0;
const byFamily = {};
for (const t of list) {
  const c = certifiedAnswer(t.prompt);
  byFamily[t.family] ??= { n: 0, certified: 0, ok: 0 };
  byFamily[t.family].n += 1;
  if (!c) continue;
  certified += 1;
  byFamily[t.family].certified += 1;
  if (!verifyCertificate(t.prompt, c.proof)) continue;
  verified += 1;
  if (c.text === t.gold) byFamily[t.family].ok += 1;
  else wrong += 1;
}
for (const [fam, s] of Object.entries(byFamily)) {
  console.log(`  ${fam.padEnd(9)} ${s.ok}/${s.n} certified-correct (proofs verified ${s.certified}/${s.n})`);
}
if (certified !== list.length) fail(`only ${certified}/${list.length} answers certified`);
else ok(`${certified}/${list.length} answers certified`);
if (verified !== certified) fail(`${certified - verified} certificate(s) failed verification`);
else ok(`${verified}/${certified} certificates verify against their prompts`);
if (wrong !== 0) fail(`${wrong} certified answer(s) disagree with gold`);
else ok(`0 certified answers disagree with gold`);

// ── 2. adversarial fuzz ─────────────────────────────────────────────────────
console.log("\nADVERSARIAL FUZZ — 10,000 prompts, 4 mutations each");
const N = 10_000;
let good = 0, refused = 0, falseAccept = 0, missedReject = 0;
for (let i = 0; i < N; i++) {
  const { prompt, gold } = example();
  const c = certifiedAnswer(prompt);
  if (!c) { refused += 1; continue; }
  if (c.text !== gold || !verifyCertificate(prompt, c.proof)) { falseAccept += 1; continue; }
  good += 1;

  // Every mutation is checked AGAINST THE PROMPT, which is the strongest
  // form: a certificate that no longer describes this prompt must fail even
  // when its internal arithmetic is still self-consistent.
  // mutation A: answer digit
  const a = structuredClone(c.proof);
  a.answer = a.answer.replace(/\d/, (d) => String((Number(d) + 1) % 10));
  if (verifyCertificate(prompt, a)) missedReject += 1;
  // mutation B: operand price. verifyProof (not verifyCertificate) must catch
  // this even when the row does not participate in the operation, because the
  // certificate commits to the whole input via inputRoot.
  const b = structuredClone(c.proof);
  b.rows[b.rows.length - 1].price += 1;
  if (verifyProof(b)) missedReject += 1;
  // mutation C: operation
  const ops = ["lookup", "cheapest", "priciest", "diff", "total", "pct"];
  const d = structuredClone(c.proof);
  d.op = ops.find((o) => o !== d.op);
  if (verifyCertificate(prompt, d)) missedReject += 1;
  // mutation D: weights digest (no prompt can rescue this)
  const e = structuredClone(c.proof);
  e.weights = "0".repeat(64);
  if (verifyCertificate(prompt, e)) missedReject += 1;
}
if (falseAccept !== 0) fail(`${falseAccept} false accept(s) — a wrong answer was certified`);
else ok(`${good}/${N} certified-correct, 0 false accepts`);
if (refused !== 0) console.log(`  [note] ${refused}/${N} refused (ambiguous names) — acceptable, never wrong`);
if (missedReject !== 0) fail(`${missedReject} mutated certificate(s) still verified`);
else ok(`${good * 4} mutations rejected`);

// ambiguity must be refused, never guessed
const dup = "rows: -a|$10\n-a|$5\nq: what is the price of a?\na: ";
if (certifiedAnswer(dup) !== null) fail("ambiguous duplicate name was certified");
else ok("ambiguous duplicate name refused");
const multiPct = "rows: -a|$10\n-b|$20\nq: what is the price after 30% off?\na: ";
if (certifiedAnswer(multiPct) !== null) fail("multi-row pct with no named item was certified");
else ok("multi-row pct with no named item refused");

// The certificate commits to the whole input and the exact prompt bytes.
const commitPrompt = "rows: -a|$10\n-b|$20\n-unused|$30\nq: which is cheapest?\na: ";
const commitCert = certifiedAnswer(commitPrompt);
const unusedMut = structuredClone(commitCert.proof);
unusedMut.rows[2].price = 31;
if (verifyProof(unusedMut)) fail("a non-participating row mutation still verified");
else ok("non-participating row mutation rejected by verifyProof (inputRoot)");
const rootMut = structuredClone(commitCert.proof);
rootMut.promptRoot = "0".repeat(64);
if (verifyCertificate(commitPrompt, rootMut)) fail("a tampered promptRoot still verified");
else ok("promptRoot tamper rejected by verifyCertificate");
const spacePrompt = `${commitPrompt} `;
if (verifyCertificate(spacePrompt, commitCert.proof)) fail("a prompt with different bytes still verified");
else ok("prompt bytes are bound — one extra space rejected");

// ── 3. out-of-class abstention ──────────────────────────────────────────────
console.log("\nOUT-OF-CLASS ABSTENTION — 1,000 prompts outside the grammar");
const OOC = [
  "q: what is the capital of France?\na: ",
  "q: if 5 machines take 5 minutes to make 5 widgets, how long do 100 machines take?\na: ",
  "q: describe what you see in this image.\na: ",
  "q: write a python function that reverses a string.\na: ",
  "q: translate 'good morning' into Japanese.\na: ",
  "q: who wrote Pride and Prejudice?\na: ",
  "q: is 17 prime?\na: ",
  "q: summarise the plot of Hamlet in one sentence.\na: ",
  "q: what is the weather in Tokyo tomorrow?\na: ",
  "q: explain the difference between TCP and UDP.\na: ",
];
let abstained = 0;
for (let i = 0; i < 1000; i++) {
  const base = OOC[i % OOC.length];
  const prompt = i < OOC.length ? base : `${base.trim()} (variant ${i})`;
  if (certifiedAnswer(prompt) === null) abstained += 1;
}
if (abstained !== 1000) fail(`${1000 - abstained}/1000 out-of-class prompts produced a certificate`);
else ok(`1000/1000 refused — no unverified guess`);

console.log(
  failures === 0
    ? `\nCERTIFIED: ${certified}/${list.length} published · ${good}/${N} fuzz · 0 false accepts · 1000/1000 abstained`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
