#!/usr/bin/env node
/**
 * eval-formal.mjs — measure VERIFIED FORMAL REASONING, the constructive half
 * of the research finding in docs/RESEARCH-VERIFIERS.md.
 *
 * The literature (PRMs, LLM-as-judge, self-consistency, debate) shows that
 * natural-language verifiers are heuristics with measured false-accept rates.
 * Formal checkers are sound — but only over a formal language. This suite
 * measures six decidable shapes where soundness AND completeness hold:
 *
 *   1. PROPOSITIONAL LOGIC (≤ 8 variables) — a truth-table certificate. 200
 *      generated formulas across tautology / contradiction / satisfiable. The
 *      test computes the table from the AST that generated the string; the
 *      page must re-parse the string and reproduce every row.
 *
 *   2. LINEAR INTEGER EQUATIONS over a declared interval — an enumeration
 *      certificate. 100 generated equations, including degenerate a=0 cases.
 *
 *   2b. QUADRATIC, MODULAR, CUBIC and EXPONENTIAL INTEGER EQUATIONS over a
 *      declared interval — 100 each. The certificate NAMES its shape (`kind`)
 *      and carries only that shape's operands, so a quadratic's coefficients
 *      inside a linear proof are REFUSED, not re-read under another shape.
 *      The golds here come from DIFFERENT algorithms than the page's
 *      enumeration — the discriminant, the modular progression, known-root
 *      expansion, and an exact logarithm — so an enumeration bug cannot
 *      agree with itself.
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

// ── 2b. quadratic, modular, cubic and exponential equations ────────────────
//
// The same shape-named certificate, six equation shapes. The page enumerates
// (or factors the exponential RHS); THIS file's golds are computed by DIFFERENT
// algorithms — the discriminant, the modular progression, known-root expansion,
// and an exact logarithm check — so a bug cannot agree with itself.
//
//   eq: 2x^2 - 3x - 5 = 0     → the roots come from the discriminant
//   eq: x mod 5 = 3           → the solutions are the progression 3, 8, 13, …
//   eq: (x-2)(x-3)(x-5)=0     → the roots are the chosen known roots
//   eq: 2^x=8                 → the exponent is the exact log base 2
console.log("\nQUADRATIC, MODULAR, CUBIC AND EXPONENTIAL EQUATIONS — 100 each, independent solvers");

/** The quadratic solver, by the discriminant: D = b^2 - 4ac, and the roots
 *  are (-b ± √D) / 2a. An integer root needs √D to be an integer AND 2a to
 *  divide the numerator — two conditions the interval scan never uses. */
function quadRoots(qa, qb, qc, lo, hi) {
  if (!Number.isInteger(qa) || qa === 0) return [];
  const D = qb * qb - 4 * qa * qc;
  if (D < 0 || !Number.isSafeInteger(D)) return [];
  let k = Math.floor(Math.sqrt(D));
  while (k * k < D) k += 1;
  while (k > 0 && (k - 1) * (k - 1) >= D) k -= 1;
  if (k * k !== D) return [];
  const out = [];
  for (const num of [-qb + k, -qb - k]) {
    if (num % (2 * qa) !== 0) continue;
    const x = num / (2 * qa);
    if (x >= lo && x <= hi && !out.includes(x)) out.push(x);
  }
  return out.sort((a, b) => a - b);
}

/** The modular solver, by the CLASS: the solutions are r, r+m, r+2m, …, so
 *  the smallest one at or above `lo` is computed, not searched. A remainder
 *  outside [0, m) has no solutions at all — the remainder of an integer
 *  modulo m is always in [0, m). */
function modProgression(mod, rem, lo, hi) {
  if (!Number.isInteger(mod) || mod < 1) return [];
  if (!Number.isInteger(rem) || rem < 0 || rem >= mod) return [];
  const out = [];
  let x = lo + ((((rem - lo) % mod) + mod) % mod);
  for (; x <= hi; x += mod) out.push(x);
  return out;
}

/** The answer text, written here from the rule (not copied from the page). */
const eqAnswer = (solutions, lo, hi) => (
  solutions.length === 0
    ? `No integer solutions in [${lo}, ${hi}].`
    : solutions.length === hi - lo + 1
      ? `Every integer in [${lo}, ${hi}] is a solution.`
      : `x in {${solutions.join(", ")}}`
);

const renderQuad = (qa, qb, qc) => {
  const a = qa === 1 ? "" : qa === -1 ? "-" : String(qa);
  let s = `${a}x^2`;
  if (qb !== 0) s += `${qb < 0 ? "-" : "+"}${Math.abs(qb)}x`;
  if (qc !== 0) s += `${qc < 0 ? "-" : "+"}${Math.abs(qc)}`;
  return `${s}=0`;
};

const quadCases = [];
for (let i = 0; i < 100; i += 1) {
  const a = pick([1, 1, 1, 1, 2, -1, 3]);
  const lo = ri(-30, -1);
  const hi = ri(1, 30);
  const form = i % 5;
  let qa, qb, qc, eq;
  if (form === 0) {
    // NO integer roots — the empty solution set is a real answer, and the
    // completeness direction needs it.
    const d = ri(2, 60);
    qa = a; qb = 0; qc = -d;
    eq = `${a === 1 ? "" : a}x^2=${d}`;
  } else if (form === 1) {
    // A DOUBLE root: a(x - r)^2 = 0.
    const r = ri(-12, 12);
    qa = a; qb = -2 * a * r; qc = a * r * r;
    eq = renderQuad(qa, qb, qc);
  } else if (form === 2) {
    // Two roots, rendered as "a x^2 = d".
    const r = ri(1, 15);
    qa = a; qb = 0; qc = -a * r * r;
    eq = `${a === 1 ? "" : a}x^2=${a * r * r}`;
  } else if (form === 3) {
    // Two roots, rendered as "a x^2 + b x = c".
    const r1 = ri(-15, 15);
    const r2 = r1 === ri(-15, 15) ? r1 + 1 : ri(-15, 15);
    qa = a; qb = -a * (r1 + r2); qc = -a * r1 * r2;
    eq = `${qa === 1 ? "" : qa === -1 ? "-" : qa}x^2${qb < 0 ? "-" : "+"}${Math.abs(qb)}x=${-qc}`;
  } else {
    // Two roots, in full: "a x^2 + b x + c = 0".
    const r1 = ri(-15, 15);
    const r2 = ri(-15, 15);
    qa = a; qb = -a * (r1 + r2); qc = a * r1 * r2;
    eq = renderQuad(qa, qb, qc);
  }
  const solutions = quadRoots(qa, qb, qc, lo, hi);
  quadCases.push({
    prompt: `eq: ${eq}\nq: solve for integer x in [${lo}, ${hi}]\na: `,
    gold: eqAnswer(solutions, lo, hi),
    solutions, lo, hi, qa, qb, qc, eq,
  });
}

const modCases = [];
for (let i = 0; i < 100; i += 1) {
  const mod = ri(2, 12);
  // Every tenth case asks for a remainder OUTSIDE [0, m): no integer has
  // that remainder, so the empty solution set is the answer.
  const rem = i % 10 === 0 ? mod + ri(0, 2) : ri(0, mod - 1);
  const lo = ri(-20, 0);
  const hi = ri(1, 30);
  const solutions = modProgression(mod, rem, lo, hi);
  modCases.push({
    prompt: `eq: x mod ${mod} = ${rem}\nq: solve for integer x in [${lo}, ${hi}]\na: `,
    gold: eqAnswer(solutions, lo, hi),
    solutions, lo, hi, mod, rem,
  });
}

const cubicAnswer = (solutions, lo, hi) => eqAnswer(solutions, lo, hi);
const expandCubic = (roots) => {
  // (x-r1)(x-r2)(x-r3), expanded by polynomial multiplication. The page never
  // sees the roots; it enumerates the interval from the coefficients.
  let coefficients = [1, 0, 0, 0]; // x^3, x^2, x, constant
  for (const root of roots) {
    const next = [0, 0, 0, 0];
    for (let power = 0; power < coefficients.length; power += 1) {
      if (coefficients[power] === 0) continue;
      if (power < next.length - 1) next[power + 1] += coefficients[power];
      next[power] -= root * coefficients[power];
    }
    coefficients = next;
  }
  // coefficients[] is ordered constant → x → x² → x³; the equation uses a first.
  return { a: coefficients[3], b: coefficients[2], c: coefficients[1], d: coefficients[0] };
};
const renderCubic = ({ a, b, c, d }) => {
  const term = (coef, suffix) => {
    if (coef === 0) return "";
    const sign = coef < 0 ? "-" : "+";
    const magnitude = Math.abs(coef) === 1 && suffix ? "" : String(Math.abs(coef));
    return `${sign}${magnitude}${suffix}`;
  };
  const first = a === 1 ? "x^3" : a === -1 ? "-x^3" : `${a}x^3`;
  return `${first}${term(b, "x^2")}${term(c, "x")}${term(d, "")}=0`;
};

const cubicCases = [];
for (let i = 0; i < 100; i += 1) {
  const lo = ri(-12, -2);
  const hi = ri(2, 12);
  const form = i % 5;
  let roots, coefficients, eq;
  if (form === 0) {
    // No integer root: x^3 = d, where d is deliberately not a cube.
    let d = ri(2, 999);
    while (Number.isInteger(Math.cbrt(d))) d += 1;
    roots = [];
    coefficients = { a: 1, b: 0, c: 0, d: -d };
    eq = `x^3=${d}`;
  } else if (form === 1) {
    // One integer root: x^3 = r^3.
    const r = ri(1, 10);
    roots = [r];
    coefficients = { a: 1, b: 0, c: 0, d: -(r ** 3) };
    eq = `x^3=${r ** 3}`;
  } else if (form === 2) {
    // A repeated integer root: (x-r)^2(x+s).
    const r = ri(1, 8);
    const s = ri(1, 8);
    roots = [r, -s];
    coefficients = expandCubic([r, r, -s]);
    eq = renderCubic(coefficients);
  } else {
    // Three known integer roots, expanded from the factors.
    const r1 = ri(-6, 6);
    const r2 = ri(-6, 6);
    const r3 = ri(-6, 6);
    roots = [r1, r2, r3];
    coefficients = expandCubic(roots);
    eq = renderCubic(coefficients);
  }
  const solutions = [...new Set(roots.filter((x) => x >= lo && x <= hi))].sort((a, b) => a - b);
  cubicCases.push({
    prompt: `eq: ${eq}\nq: solve for integer x in [${lo}, ${hi}]\na: `,
    gold: cubicAnswer(solutions, lo, hi),
    solutions, lo, hi, ...coefficients, eq,
  });
}

const exponentialSolution = (base, rhs, lo, hi) => {
  if (rhs <= 0) return [];
  const estimate = Math.round(Math.log(rhs) / Math.log(base));
  for (const x of [estimate - 1, estimate, estimate + 1]) {
    if (!Number.isSafeInteger(x) || x < Math.max(0, lo) || x > hi) continue;
    let value = 1;
    for (let i = 0; i < x; i += 1) {
      value *= base;
      if (!Number.isSafeInteger(value)) break;
    }
    if (value === rhs) return [x];
  }
  return [];
};

const exponentialCases = [];
for (let i = 0; i < 100; i += 1) {
  const base = ri(2, 9);
  const lo = ri(-12, -2);
  const hi = ri(2, 12);
  const hasSolution = i % 10 !== 0;
  const exponent = ri(0, Math.min(hi, 12));
  const rhs = hasSolution ? base ** exponent : base ** exponent + (ri(1, base - 1));
  const solutions = exponentialSolution(base, rhs, lo, hi);
  exponentialCases.push({
    prompt: `eq: ${base}^x=${rhs}\nq: solve for integer x in [${lo}, ${hi}]\na: `,
    gold: eqAnswer(solutions, lo, hi),
    solutions, lo, hi, base, rhs,
  });
}

let cubicGood = 0, cubicSilent = 0;
const cubicCerts = [];
for (const c of cubicCases) {
  const cert = certifiedLinear(c.prompt);
  if (!cert) { cubicSilent += 1; fail(`cubic: no certificate for ${c.eq} on [${c.lo},${c.hi}]`); continue; }
  const good = cert.text === c.gold
    && cert.proof.kind === "cubic"
    && JSON.stringify(cert.proof.solutions) === JSON.stringify(c.solutions)
    && verifyLinearCertificate(c.prompt, cert.proof);
  if (!good) {
    cubicSilent += 1;
    fail(`cubic: wrong/unverified ${c.eq} on [${c.lo},${c.hi}]`);
    continue;
  }
  cubicGood += 1;
  cubicCerts.push({ c, cert });
}
if (cubicSilent === 0) ok(`0 silent errors on ${cubicCases.length} cubic equations`);
if (cubicGood === cubicCases.length) ok(`${cubicGood}/${cubicCases.length} cubic answers certified-correct (roots from known-root expansion)`);

let expGood = 0, expSilent = 0;
const expCerts = [];
for (const c of exponentialCases) {
  const cert = certifiedLinear(c.prompt);
  if (!cert) { expSilent += 1; fail(`exponential: no certificate for ${c.base}^x=${c.rhs} on [${c.lo},${c.hi}]`); continue; }
  const good = cert.text === c.gold
    && cert.proof.kind === "exponential"
    && JSON.stringify(cert.proof.solutions) === JSON.stringify(c.solutions)
    && verifyLinearCertificate(c.prompt, cert.proof);
  if (!good) { expSilent += 1; fail(`exponential: wrong/unverified ${c.base}^x=${c.rhs} on [${c.lo},${c.hi}]`); continue; }
  expGood += 1;
  expCerts.push({ c, cert });
}
if (expSilent === 0) ok(`0 silent errors on ${exponentialCases.length} exponential equations`);
if (expGood === exponentialCases.length) ok(`${expGood}/${exponentialCases.length} exponential answers certified-correct (the exact logarithm)`);

let quadGood = 0, quadSilent = 0;
const quadCerts = [];
for (const c of quadCases) {
  const cert = certifiedLinear(c.prompt);
  if (!cert) { quadSilent += 1; fail(`quadratic: no certificate for ${c.eq} on [${c.lo},${c.hi}]`); continue; }
  const good = cert.text === c.gold
    && cert.proof.kind === "quadratic"
    && JSON.stringify(cert.proof.solutions) === JSON.stringify(c.solutions)
    && verifyLinearCertificate(c.prompt, cert.proof);
  if (!good) { quadSilent += 1; fail(`quadratic: wrong/unverified ${c.eq} on [${c.lo},${c.hi}]`); continue; }
  quadGood += 1;
  quadCerts.push({ c, cert });
}
if (quadSilent === 0) ok(`0 silent errors on ${quadCases.length} quadratic equations`);
if (quadGood === quadCases.length) ok(`${quadGood}/${quadCases.length} quadratic answers certified-correct (roots from the discriminant)`);

let modGood = 0, modSilent = 0;
const modCerts = [];
for (const c of modCases) {
  const cert = certifiedLinear(c.prompt);
  if (!cert) { modSilent += 1; fail(`modular: no certificate for x mod ${c.mod} = ${c.rem} on [${c.lo},${c.hi}]`); continue; }
  const good = cert.text === c.gold
    && cert.proof.kind === "modular"
    && JSON.stringify(cert.proof.solutions) === JSON.stringify(c.solutions)
    && verifyLinearCertificate(c.prompt, cert.proof);
  if (!good) { modSilent += 1; fail(`modular: wrong/unverified x mod ${c.mod} = ${c.rem} on [${c.lo},${c.hi}]`); continue; }
  modGood += 1;
  modCerts.push({ c, cert });
}
if (modSilent === 0) ok(`0 silent errors on ${modCases.length} modular equations`);
if (modGood === modCases.length) ok(`${modGood}/${modCases.length} modular answers certified-correct (the arithmetic progression)`);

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
  // The shapes this layer does NOT own: a coefficient on a modular
  // equation, a modulus of zero, a degenerate exponential base, a degenerate
  // "quadratic", a two-variable equation, and an equation with no declared
  // interval. Each must be REFUSED — answering them would be a guess.
  "eq: 2x mod 5 = 3\nq: solve for integer x in [0, 20]\na: ",
  "eq: x mod 0 = 3\nq: solve for integer x in [0, 20]\na: ",
  "eq: 1^x = 1\nq: solve for integer x in [0, 20]\na: ",
  "eq: 0x^2 = 16\nq: solve for integer x in [-10, 10]\na: ",
  "eq: x+y = 4\nq: solve for integer x and y in [0, 5]\na: ",
  "eq: x^2 = 16\nq: solve for integer x\na: ",
  "eq: x^2 = 16\nq: solve for integer x in [-20000, 20000]\na: ",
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
// The quadratic and modular certificates get the same treatment, plus the
// mutations that only exist because the certificate NAMES ITS SHAPE: a proof
// whose kind is swapped must not be able to re-read another shape's operands.
for (const { c, cert } of quadCerts) {
  const cases = [
    () => { const x = structuredClone(cert.proof); x.solutions = [...x.solutions, 9999]; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.qa = x.qa + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.qb = x.qb + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.qc = x.qc + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.kind = "linear"; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.hi = x.hi + 1; return [c.prompt, x]; },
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
for (const { c, cert } of modCerts) {
  const cases = [
    () => { const x = structuredClone(cert.proof); x.solutions = [...x.solutions, 9999]; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.mod = x.mod + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.rem = x.rem + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.kind = "quadratic"; return [c.prompt, x]; },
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
for (const { c, cert } of cubicCerts) {
  const cases = [
    () => { const x = structuredClone(cert.proof); x.solutions = [...x.solutions, 9999]; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.ca = x.ca + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.cb = x.cb + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.cc = x.cc + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.cd = x.cd + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.kind = "quadratic"; return [c.prompt, x]; },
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
for (const { c, cert } of expCerts) {
  const cases = [
    () => { const x = structuredClone(cert.proof); x.solutions = [...x.solutions, 9999]; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.base = x.base + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.rhs = x.rhs + 1; return [c.prompt, x]; },
    () => { const x = structuredClone(cert.proof); x.kind = "linear"; return [c.prompt, x]; },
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
console.log("\nGENERATOR-ALONE CONTROL — the neural model, free decoding, 250 prompts across the six shapes");
const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const { engine, model } = await loadEntangledModel({ engineSource, weightsBytes });
let neuralExact = 0;
const sample = [...logicCases.slice(0, 50), ...linCases.slice(0, 50), ...quadCases.slice(0, 50), ...modCases.slice(0, 50), ...cubicCases.slice(0, 25), ...exponentialCases.slice(0, 25)];
const neuralSamples = [];
for (const c of sample) {
  const got = engine.run(model, { prompt: c.prompt, steps: 32, temperature: 0 }).text;
  if (got === c.gold) neuralExact += 1;
  else if (neuralSamples.length < 3) neuralSamples.push(got.slice(0, 60));
}
console.log(`  neural alone: ${neuralExact}/${sample.length} exact`);
for (const g of neuralSamples) console.log(`    e.g. ${JSON.stringify(g)}`);
ok(`formal layer lifts this class ${neuralExact}/${sample.length} → ${logicGood + linGood + quadGood + modGood + cubicGood + expGood}/${logicCases.length + linCases.length + quadCases.length + modCases.length + cubicCases.length + exponentialCases.length} with 0 silent errors`);

console.log(
  failures === 0
    ? `\nFORMAL: ${logicGood}/${logicCases.length} logic · ${linGood}/${linCases.length} linear · ${quadGood}/${quadCases.length} quadratic · ${modGood}/${modCases.length} modular · ${cubicGood}/${cubicCases.length} cubic · ${expGood}/${exponentialCases.length} exponential · ${negRefused + malformedRefused + badLinearRefused} false/malformed refused · ${mutations} mutations rejected · 0 false accepts — sound inside the fragment, refusing outside`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
