#!/usr/bin/env node
/**
 * eval-formal.mjs — measure VERIFIED FORMAL REASONING, the constructive half
 * of the research finding in docs/RESEARCH-VERIFIERS.md.
 *
 * The literature (PRMs, LLM-as-judge, self-consistency, debate) shows that
 * natural-language verifiers are heuristics with measured false-accept rates.
 * Formal checkers are sound — but only over a formal language. This suite
 * measures two fragments where soundness AND completeness are decidable:
 *
 *   1. PROPOSITIONAL LOGIC (≤ 8 variables) — a truth-table certificate. 200
 *      generated formulas across tautology / contradiction / satisfiable. The
 *      test computes the table from the AST that generated the string; the
 *      page must re-parse the string and reproduce every row.
 *
 *   2. LINEAR INTEGER EQUATIONS over a declared interval — an enumeration
 *      certificate. 100 generated equations, including degenerate a=0 cases.
 *
 *   3. NEGATIVE CLAIMS — a formula is asked about a property it does NOT have.
 *      The system must refuse, never certify a false claim. This is the
 *      soundness direction, measured separately.
 *
 *   4. MUTATIONS — table row, claim, formula, solution set, equation, range,
 *      roots, and one extra prompt byte: all rejected.
 *
 *   5. GENERATOR-ALONE CONTROL — the neural model answers the same prompts.
 *
 *   node tools/rank/eval-formal.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { certifiedLogic, verifyLogicCertificate, certifiedLinear, verifyLinearCertificate, loadEntangledModel } = m;

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

let seed = 0xf0f0c0de;
const rnd = () => {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 0x100000000;
};
const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];

// ── an independent evaluator over the generating AST ────────────────────────
const OPS = ["and", "or", "imp", "iff"];
const OP_TEXT = { and: "&", or: "|", imp: "->", iff: "<->" };
const VARS3 = ["p", "q", "r"];

function randomAst(depth = 0) {
  if (depth >= 3 || rnd() < 0.35) return { k: "var", name: pick(VARS3) };
  if (rnd() < 0.2) return { k: "not", a: randomAst(depth + 1) };
  return { k: pick(OPS), a: randomAst(depth + 1), b: randomAst(depth + 1) };
}

const render = (n) => (
  n.k === "var" ? n.name
    : n.k === "not" ? `!(${render(n.a)})`
      : `(${render(n.a)} ${OP_TEXT[n.k]} ${render(n.b)})`
);

function astVars(n, set = new Set()) {
  if (n.k === "var") set.add(n.name);
  else if (n.k === "not") astVars(n.a, set);
  else { astVars(n.a, set); astVars(n.b, set); }
  return [...set].sort();
}

function evalAst(n, env) {
  switch (n.k) {
    case "var": return env[n.name];
    case "not": return !evalAst(n.a, env);
    case "and": return evalAst(n.a, env) && evalAst(n.b, env);
    case "or": return evalAst(n.a, env) || evalAst(n.b, env);
    case "imp": return !evalAst(n.a, env) || evalAst(n.b, env);
    case "iff": return evalAst(n.a, env) === evalAst(n.b, env);
    default: throw new Error("bad node");
  }
}

function goldTable(ast, vars) {
  const rows = [];
  const n = vars.length;
  for (let mask = 0; mask < (1 << n); mask += 1) {
    const env = {};
    const values = [];
    for (let i = 0; i < n; i += 1) {
      const v = !!((mask >> (n - 1 - i)) & 1);
      env[vars[i]] = v;
      values.push(v);
    }
    rows.push({ values, result: evalAst(ast, env) });
  }
  return rows;
}

const CLAIM_TEXT = {
  tautology: "The formula is a tautology.",
  contradiction: "The formula is a contradiction.",
  satisfiable: "The formula is satisfiable.",
};

// ── 1. propositional logic ──────────────────────────────────────────────────
console.log("PROPOSITIONAL LOGIC — 200 formulas, truth-table certificates, ≤ 8 variables");
const logicCases = [];
for (let i = 0; i < 200; i += 1) {
  const f = randomAst();
  const claim = i % 3 === 0 ? "tautology" : i % 3 === 1 ? "contradiction" : "satisfiable";
  let ast;
  if (claim === "tautology") ast = { k: "or", a: f, b: { k: "not", a: f } };
  else if (claim === "contradiction") ast = { k: "and", a: f, b: { k: "not", a: f } };
  else {
    ast = f;
    if (goldTable(ast, astVars(ast)).every((r) => !r.result)) {
      ast = { k: "or", a: ast, b: { k: "var", name: "p" } };
    }
  }
  const vars = astVars(ast);
  const table = goldTable(ast, vars);
  logicCases.push({
    prompt: `formula: ${render(ast)}\nq: is it a ${claim}?\na: `,
    claim,
    gold: CLAIM_TEXT[claim],
    table,
    formula: render(ast),
  });
}

let logicGood = 0, logicSilent = 0;
const logicCerts = [];
for (const c of logicCases) {
  const cert = certifiedLogic(c.prompt);
  if (!cert) { fail(`logic: no certificate for ${c.formula} (${c.claim})`); continue; }
  const good = cert.text === c.gold
    && JSON.stringify(cert.proof.table) === JSON.stringify(c.table)
    && verifyLogicCertificate(c.prompt, cert.proof);
  if (!good) { logicSilent += 1; fail(`logic: wrong/unverified ${c.formula} (${c.claim})`); continue; }
  logicGood += 1;
  logicCerts.push({ c, cert });
}
if (logicSilent === 0) ok(`0 silent errors on ${logicCases.length} logic formulas`);
if (logicGood === logicCases.length) ok(`${logicGood}/${logicCases.length} logic answers certified-correct (table matches the generating AST)`);

// ── 2. linear integer equations ─────────────────────────────────────────────
console.log("\nLINEAR INTEGER EQUATIONS — 100 equations over declared intervals");
const linCases = [];
for (let i = 0; i < 100; i += 1) {
  const a = i % 10 === 0 ? 0 : pick([-5, -3, -2, -1, 1, 2, 3, 5]);
  const b = ri(-50, 50);
  const c = ri(-100, 100);
  const lo = ri(-50, -1);
  const hi = ri(1, 50);
  const solutions = [];
  for (let x = lo; x <= hi; x += 1) if (a * x + b === c) solutions.push(x);
  const answer = solutions.length === 0
    ? `No integer solutions in [${lo}, ${hi}].`
    : solutions.length === hi - lo + 1
      ? `Every integer in [${lo}, ${hi}] is a solution.`
      : `x in {${solutions.join(", ")}}`;
  const sign = b >= 0 ? "+" : "-";
  linCases.push({
    prompt: `eq: ${a}x ${sign} ${Math.abs(b)} = ${c}\nq: solve for integer x in [${lo}, ${hi}]\na: `,
    gold: answer,
    solutions,
    lo, hi, a, b, c,
  });
}

let linGood = 0, linSilent = 0;
const linCerts = [];
for (const c of linCases) {
  const cert = certifiedLinear(c.prompt);
  if (!cert) { fail(`linear: no certificate for ${c.a}x+${c.b}=${c.c} on [${c.lo},${c.hi}]`); continue; }
  const good = cert.text === c.gold
    && JSON.stringify(cert.proof.solutions) === JSON.stringify(c.solutions)
    && verifyLinearCertificate(c.prompt, cert.proof);
  if (!good) { linSilent += 1; fail(`linear: wrong/unverified ${c.a}x+${c.b}=${c.c} on [${c.lo},${c.hi}]`); continue; }
  linGood += 1;
  linCerts.push({ c, cert });
}
if (linSilent === 0) ok(`0 silent errors on ${linCases.length} equations`);
if (linGood === linCases.length) ok(`${linGood}/${linCases.length} linear answers certified-correct (interval re-enumerated)`);

// ── 3. negative claims — must refuse, never certify a false claim ───────────
console.log("\nNEGATIVE CLAIMS — a property the formula does not have must be refused");
const negatives = [
  ["formula: p & !(p)\nq: is it a tautology?\na: ", "contingency claimed as tautology"],
  ["formula: p | !(p)\nq: is it a contradiction?\na: ", "tautology claimed as contradiction"],
  ["formula: p & !(p)\nq: is it satisfiable?\na: ", "contradiction claimed as satisfiable"],
  ["formula: p\nq: is it a tautology?\na: ", "atom claimed as tautology"],
  ["formula: p\nq: is it a contradiction?\na: ", "atom claimed as contradiction"],
];
let negRefused = 0;
for (const [p, why] of negatives) {
  if (certifiedLogic(p) === null) negRefused += 1;
  else fail(`negative claim certified: ${why}`);
}
if (negRefused === negatives.length) ok(`${negRefused}/${negatives.length} false claims refused (soundness direction)`);

const malformed = [
  "formula: p &\nq: is it a tautology?\na: ",
  "formula: (p | q\nq: is it satisfiable?\na: ",
  "formula: p <-> q ->\nq: is it satisfiable?\na: ",
  "formula: a & b & c & d & e & f & g & h & i\nq: is it satisfiable?\na: ",
  "q: is it a tautology?\na: ",
];
let malformedRefused = 0;
for (const p of malformed) if (certifiedLogic(p) === null) malformedRefused += 1;
if (malformedRefused !== malformed.length) fail(`only ${malformedRefused}/${malformed.length} malformed/oversized formulas refused`);
else ok(`${malformedRefused}/${malformed.length} malformed or >8-variable formulas refused`);

const badLinear = [
  "eq: 3x + = 8\nq: solve for integer x in [-10, 10]\na: ",
  "eq: 3x + 4 = 8\nq: solve for x\na: ",
  "eq: 3x + 4 = 8\nq: solve for integer x in [-20000, 20000]\na: ",
  "eq: 3y + 4 = 8\nq: solve for integer x in [-10, 10]\na: ",
];
let badLinearRefused = 0;
for (const p of badLinear) if (certifiedLinear(p) === null) badLinearRefused += 1;
if (badLinearRefused !== badLinear.length) fail(`only ${badLinearRefused}/${badLinear.length} malformed/out-of-bound equations refused`);
else ok(`${badLinearRefused}/${badLinear.length} malformed or out-of-bound equations refused`);

// ── 4. mutations ────────────────────────────────────────────────────────────
console.log("\nMUTATIONS — table row, claim, formula, solutions, equation, roots, prompt byte");
let mutations = 0, accepted = 0;
for (const { c, cert } of logicCerts) {
  const cases = [
    () => { const x = structuredClone(cert.proof); x.table[0].result = !x.table[0].result; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.claim = c.claim === "tautology" ? "contradiction" : "tautology"; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.formula = `${x.formula} & p`; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.inputRoot = "0".repeat(64); return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.promptRoot = "0".repeat(64); return [c.prompt, x]; },
    () => [`${c.prompt} `, cert.proof],
  ];
  for (const make of cases) {
    mutations += 1;
    const [p, x] = make();
    if (verifyLogicCertificate(p, x)) accepted += 1;
  }
}
for (const { c, cert } of linCerts) {
  const cases = [
    () => { const x = structuredClone(cert.proof); x.solutions = [...x.solutions, 9999]; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.eq = `${x.eq}0`; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.lo = x.lo - 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.inputRoot = "0".repeat(64); return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.promptRoot = "0".repeat(64); return [c.prompt, x]; },
    () => [`${c.prompt} `, cert.proof],
  ];
  for (const make of cases) {
    mutations += 1;
    const [p, x] = make();
    if (verifyLinearCertificate(p, x)) accepted += 1;
  }
}
if (accepted !== 0) fail(`${accepted} mutated certificate(s) accepted`);
else ok(`${mutations} mutations rejected — 0 false accepts`);

// ── 5. generator-alone control ──────────────────────────────────────────────
console.log("\nGENERATOR-ALONE CONTROL — the neural model, free decoding, 50 + 50 prompts");
const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const { engine, model } = await loadEntangledModel({ engineSource, weightsBytes });
let neuralExact = 0;
const sample = [...logicCases.slice(0, 50), ...linCases.slice(0, 50)];
const neuralSamples = [];
for (const c of sample) {
  const got = engine.run(model, { prompt: c.prompt, steps: 32, temperature: 0 }).text;
  if (got === c.gold) neuralExact += 1;
  else if (neuralSamples.length < 3) neuralSamples.push(got.slice(0, 60));
}
console.log(`  neural alone: ${neuralExact}/${sample.length} exact`);
for (const g of neuralSamples) console.log(`    e.g. ${JSON.stringify(g)}`);
ok(`formal layer lifts this class ${neuralExact}/${sample.length} → ${logicGood + linGood}/${logicCases.length + linCases.length} with 0 silent errors`);

console.log(
  failures === 0
    ? `\nFORMAL: ${logicGood}/${logicCases.length} logic · ${linGood}/${linCases.length} linear · ${negRefused + malformedRefused + badLinearRefused} false/malformed refused · ${mutations} mutations rejected · 0 false accepts — sound inside the fragment, refusing outside`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
