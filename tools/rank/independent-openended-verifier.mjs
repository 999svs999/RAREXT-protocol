#!/usr/bin/env node
/**
 * independent-openended-verifier.mjs — a SECOND implementation of the
 * open-ended certificate protocol.
 *
 * WHY A SECOND IMPLEMENTATION
 *
 * The shipped module parses the fragment by BUILDING a pattern from a
 * template table, and evaluates the formal form by recursive descent. If the
 * verifier reused either of those, "the certificate verifies" would only mean
 * "the certificate agrees with itself" — a tautology. A bug in the pattern
 * builder would be invisible, because the same bug would produce the same
 * wrong parse on both sides.
 *
 * So this file writes its own patterns out LONGHAND — one literal regular
 * expression per published sentence shape, with back-references where the
 * shape repeats a slot — and evaluates the formal form with a SHUNTING-YARD
 * algorithm onto an operator stack, which is a different algorithm from the
 * page's recursive-descent parser.
 *
 * It also shares no code with the GENERATOR: the answer it compares against is
 * recomputed here from the question, so a generator bug and a verifier bug
 * would have to agree in exactly the same way to hide a defect.
 *
 * What it checks:
 *   - the question digest in the proof is the digest of THIS question
 *   - its own parse finds the same family
 *   - its own parameters are the same parameters, with the same key set
 *   - the formal form in the proof is the canonical form for those parameters
 *   - the formal form, evaluated by its own algorithm, gives the answer
 *   - the answer it computes from the question is the certificate's answer
 */
import { createHash } from "node:crypto";

const sha256 = (text) => createHash("sha256").update(String(text), "utf8").digest("hex");

// ── the published shapes, written out longhand ──────────────────────────────
//
// slot order matches the families in the shipped module; the two files share
// no code, so a change to one that is not made to the other shows up as a
// refusal rather than as a silently different measurement.
const INDEPENDENT_PATTERNS = [
  { kind: "rate-time-distance", steps: 1, slots: ["vehicle", "v", "t"], re: /^a ([a-z]+) travels at (\d+) miles per hour for (\d+) hours\. how many miles does it travel\?$/i },
  { kind: "rate-time-distance", steps: 1, slots: ["vehicle", "v", "t"], re: /^a ([a-z]+) drives at (\d+) miles per hour for (\d+) hours\. how far does it go\?$/i },
  { kind: "unit-cost-total", steps: 1, slots: ["item", "p", "n", "items"], re: /^a ([a-z]+) costs \$(\d+)\. how much do (\d+) ([a-z]+) cost\?$/i },
  { kind: "unit-cost-total", steps: 1, slots: ["item", "p", "n", "items"], re: /^one ([a-z]+) costs \$(\d+)\. what is the total cost of (\d+) ([a-z]+)\?$/i },
  { kind: "take-away", steps: 1, slots: ["n", "objects", "k", "objects"], re: /^there are (\d+) ([a-z]+)\. (\d+) of them are taken away\. how many ([a-z]+) are left\?$/i },
  { kind: "take-away", steps: 1, slots: ["name", "n", "objects", "k", "objects"], re: /^([A-Z][a-z]+) has (\d+) ([a-z]+)\. \1 loses (\d+) of them\. how many ([a-z]+) are left\?$/i },
  { kind: "percent-of", steps: 1, slots: ["p", "n"], re: /^what is (\d+) percent of (\d+)\?$/i },
  { kind: "percent-of", steps: 1, slots: ["p", "n"], re: /^find (\d+) percent of (\d+)\.$/i },
  { kind: "average-of-three", steps: 1, slots: ["a", "b", "c"], re: /^what is the average of (\d+), (\d+) and (\d+)\?$/i },
  { kind: "average-of-three", steps: 1, slots: ["a", "b", "c"], re: /^find the mean of (\d+), (\d+) and (\d+)\.$/i },
  { kind: "difference-of-possessions", steps: 1, slots: ["name", "n", "objects", "name2", "m", "objects", "objects"], re: /^([A-Z][a-z]+) has (\d+) ([a-z]+)\. ([A-Z][a-z]+) has (\d+) ([a-z]+)\. how many more ([a-z]+) does \1 have than \4\?$/i },
  { kind: "difference-of-possessions", steps: 1, slots: ["name", "n", "objects", "name2", "m", "objects", "objects"], re: /^([A-Z][a-z]+) has (\d+) ([a-z]+) and ([A-Z][a-z]+) has (\d+) ([a-z]+)\. how many more ([a-z]+) does \1 have\?$/i },
  { kind: "discount-price", steps: 2, slots: ["item", "p", "d"], re: /^a ([a-z]+) costs \$(\d+)\. the price is reduced by (\d+) percent\. what is the new price\?$/i },
  { kind: "discount-price", steps: 2, slots: ["item", "p", "d"], re: /^a ([a-z]+) costs \$(\d+)\. it is discounted by (\d+) percent\. what does it cost now\?$/i },
  { kind: "two-step-boxes", steps: 2, slots: ["name", "b", "c", "items", "g", "items", "items"], re: /^([A-Z][a-z]+) has (\d+) boxes with (\d+) ([a-z]+) in each box\. \1 gives away (\d+) ([a-z]+)\. how many ([a-z]+) are left\?$/i },
  { kind: "two-step-boxes", steps: 2, slots: ["name", "b", "c", "items", "g", "items", "items"], re: /^([A-Z][a-z]+) fills (\d+) boxes with (\d+) ([a-z]+) in each one\. \1 then gives away (\d+) ([a-z]+)\. how many ([a-z]+) remain\?$/i },
  { kind: "arithmetic-sequence", steps: 2, slots: ["k", "a", "b", "c", "e"], re: /^what is the (\d+)th number in the sequence (\d+), (\d+), (\d+) and (\d+) and so on\?$/i },
  { kind: "arithmetic-sequence", steps: 2, slots: ["k", "a", "b", "c", "e"], re: /^find the (\d+)th term of the sequence (\d+), (\d+), (\d+) and (\d+)\.$/i },
  { kind: "equal-share-remainder", steps: 2, slots: ["n", "objects", "m", "objects"], re: /^(\d+) ([a-z]+) are shared equally among (\d+) people\. how many ([a-z]+) are left over\?$/i },
  { kind: "equal-share-remainder", steps: 2, slots: ["n", "objects", "m", "objects"], re: /^when (\d+) ([a-z]+) are shared equally among (\d+) people, how many ([a-z]+) are left over\?$/i },
  { kind: "unit-rate", steps: 2, slots: ["n", "items", "p", "k", "items"], re: /^(\d+) ([a-z]+) cost \$(\d+) in total\. what do (\d+) ([a-z]+) cost\?$/i },
  { kind: "unit-rate", steps: 2, slots: ["n", "items", "p", "k", "items"], re: /^(\d+) ([a-z]+) cost \$(\d+) altogether\. how much do (\d+) ([a-z]+) cost\?$/i },
  { kind: "change-from-cash", steps: 3, slots: ["item", "p", "item2", "q", "name", "n", "items", "m", "items2", "cash"], re: /^a ([a-z]+) costs \$(\d+) and a ([a-z]+) costs \$(\d+)\. ([A-Z][a-z]+) buys (\d+) ([a-z]+) and (\d+) ([a-z]+) and pays with \$(\d+)\. how much change is left\?$/i },
  { kind: "change-from-cash", steps: 3, slots: ["item", "p", "item2", "q", "name", "n", "items", "m", "items2", "cash"], re: /^a ([a-z]+) costs \$(\d+) and a ([a-z]+) costs \$(\d+)\. ([A-Z][a-z]+) buys (\d+) ([a-z]+) and (\d+) ([a-z]+), and pays with \$(\d+)\. how much change does \5 get\?$/i },
];

const CONTRACT_TEXT = { number: "answer with only the number." };

/**
 * Parse the question, independently.
 *
 * @returns {{kind:string, steps:number, params:object}|null}
 */
export function independentParseOpenEnded(question) {
  const raw = String(question ?? "").trim();
  if (!raw) return null;
  let text = raw;
  let instruction = null;
  const wanted = CONTRACT_TEXT.number;
  if (text.toLowerCase().endsWith(` ${wanted}`)) {
    instruction = wanted;
    text = text.slice(0, -(wanted.length + 1)).trim();
  }
  for (const pattern of INDEPENDENT_PATTERNS) {
    const match = pattern.re.exec(text);
    if (!match) continue;
    const params = {};
    let coherent = true;
    pattern.slots.forEach((name, i) => {
      const captured = match[i + 1];
      let value;
      // a proper name must be capitalized in the ORIGINAL text
      if (name === "name" || name === "name2") {
        if (!/^[A-Z]/.test(captured)) coherent = false;
        value = captured;
      } else if (name === "v" || name === "p" || name === "n" || name === "k" || name === "m"
        || name === "q" || name === "d" || name === "b" || name === "c" || name === "g"
        || name === "e" || name === "a" || name === "t" || name === "cash") {
        value = Number(captured);
        if (!Number.isSafeInteger(value)) coherent = false;
      } else {
        // every other slot is a generic noun
        value = captured.toLowerCase();
      }
      // Back-references are not enough: the take-away shape repeats a noun in
      // two independently captured positions. Both occurrences must agree.
      if (Object.prototype.hasOwnProperty.call(params, name) && params[name] !== value) coherent = false;
      params[name] = value;
    });
    if (!coherent) continue;
    if (!independentQuestionWellPosed(pattern.kind, params)) continue;
    if (instruction && instruction !== CONTRACT_TEXT.number) continue;
    return { kind: pattern.kind, steps: pattern.steps, params };
  }
  return null;
}

// Exactness has a DOMAIN. Outside the safe-integer range this implementation
// refuses too; it never turns a rounded double into a second "independent"
// proof of the same false answer.
const exact = (value) => Number.isSafeInteger(value) ? value : null;
const plus = (a, b) => Number.isSafeInteger(a) && Number.isSafeInteger(b) ? exact(a + b) : null;
const minus = (a, b) => Number.isSafeInteger(a) && Number.isSafeInteger(b) ? exact(a - b) : null;
const times = (a, b) => Number.isSafeInteger(a) && Number.isSafeInteger(b) ? exact(a * b) : null;
const pluralOf = (singular) => `${singular}s`;

/** The semantic preconditions, written separately from the shipped module. */
function independentQuestionWellPosed(kind, p) {
  if (!p) return false;
  if (kind === "unit-cost-total") return pluralOf(p.item) === p.items;
  if (kind === "take-away") return p.k <= p.n;
  if (kind === "difference-of-possessions") return p.name !== p.name2 && p.m <= p.n;
  if (kind === "discount-price") return p.d >= 0 && p.d <= 100;
  if (kind === "two-step-boxes") {
    const total = times(p.b, p.c);
    return total !== null && p.g <= total;
  }
  if (kind === "arithmetic-sequence") return p.k >= 1;
  if (kind === "equal-share-remainder") return p.m > 0;
  if (kind === "unit-rate") return p.n > 0;
  if (kind === "change-from-cash") {
    if (pluralOf(p.item) !== p.items || pluralOf(p.item2) !== p.items2 || p.item === p.item2) return false;
    const spent = plus(times(p.n, p.p), times(p.m, p.q));
    return spent !== null && p.cash >= spent;
  }
  return true;
}

/** The answer, computed here with this file's own arithmetic. */
export function independentOpenEndedAnswer(kind, params) {
  if (!independentQuestionWellPosed(kind, params)) return null;
  const whole = (value, denominator) => {
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(denominator) || denominator === 0) return null;
    return value % denominator === 0 ? exact(value / denominator) : null;
  };
  let value = null;
  switch (kind) {
    case "rate-time-distance": value = times(params.v, params.t); break;
    case "unit-cost-total": value = times(params.p, params.n); break;
    case "take-away": value = minus(params.n, params.k); break;
    case "percent-of": value = whole(times(params.p, params.n), 100); break;
    case "average-of-three": value = whole(plus(plus(params.a, params.b), params.c), 3); break;
    case "difference-of-possessions": value = minus(params.n, params.m); break;
    case "discount-price": value = whole(times(params.p, minus(100, params.d)), 100); break;
    case "two-step-boxes": value = minus(times(params.b, params.c), params.g); break;
    case "arithmetic-sequence": {
      const step = minus(params.b, params.a);
      if (step === null || minus(params.c, params.b) !== step || minus(params.e, params.c) !== step) return null;
      value = plus(params.a, times(minus(params.k, 1), step));
      break;
    }
    case "equal-share-remainder": {
      if (!Number.isSafeInteger(params.n) || !Number.isSafeInteger(params.m) || params.m <= 0) return null;
      value = minus(params.n, times(params.m, exact(Math.floor(params.n / params.m))));
      if (value !== null && value < 0) return null;
      break;
    }
    case "unit-rate": value = whole(times(params.p, params.k), params.n); break;
    case "change-from-cash": {
      value = minus(params.cash, plus(times(params.n, params.p), times(params.m, params.q)));
      if (value !== null && value < 0) return null;
      break;
    }
    default: return null;
  }
  return value === null ? null : String(value);
}

/** The canonical formal form — the protocol's format, built here independently. */
export function independentOpenEndedForm(kind, params) {
  switch (kind) {
    case "rate-time-distance": return `${params.v} * ${params.t}`;
    case "unit-cost-total": return `${params.p} * ${params.n}`;
    case "take-away": return `${params.n} - ${params.k}`;
    case "percent-of": return `(${params.p} * ${params.n}) / 100`;
    case "average-of-three": return `(${params.a} + ${params.b} + ${params.c}) / 3`;
    case "difference-of-possessions": return `${params.n} - ${params.m}`;
    case "discount-price": return `(${params.p} * (100 - ${params.d})) / 100`;
    case "two-step-boxes": return `(${params.b} * ${params.c}) - ${params.g}`;
    case "arithmetic-sequence": return `${params.a} + (${params.k} - 1) * ${params.b - params.a}`;
    case "equal-share-remainder": return `${params.n} - ${params.m} * ${Math.floor(params.n / params.m)}`;
    case "unit-rate": return `(${params.p} * ${params.k}) / ${params.n}`;
    case "change-from-cash": return `${params.cash} - (${params.n} * ${params.p} + ${params.m} * ${params.q})`;
    default: return null;
  }
}

/**
 * Evaluate a formal form with a SHUNTING-YARD algorithm.
 *
 * The page's evaluator is recursive descent; this one turns the infix form
 * into reverse polish with an operator stack and then folds it with a value
 * stack. Two different algorithms for the same expression — a disagreement
 * between them is a real defect, not a rounding difference.
 *
 * @returns {number|null}
 */
export function independentEvaluateForm(form) {
  const text = String(form ?? "");
  const output = [];
  const operators = [];
  const precedence = { "+": 1, "-": 1, "*": 2, "/": 2, "u-": 3 };
  let i = 0;
  let expectValue = true;
  while (i < text.length) {
    while (i < text.length && /\s/.test(text[i])) i += 1;
    if (i >= text.length) break;
    const ch = text[i];
    if (expectValue && /[0-9]/.test(ch)) {
      const start = i;
      while (i < text.length && /[0-9]/.test(text[i])) i += 1;
      const value = exact(Number(text.slice(start, i)));
      if (value === null) return null;
      output.push(value);
      expectValue = false;
      continue;
    }
    if (expectValue && ch === "-") {
      // Unary minus is right-associative and binds more tightly than * or /.
      // The canonical form of a decreasing sequence ends in `* -2`.
      operators.push("u-");
      i += 1;
      continue;
    }
    if (ch === "(") {
      if (!expectValue) return null;
      operators.push(ch);
      i += 1;
      expectValue = true;
      continue;
    }
    if (ch === ")") {
      if (expectValue) return null;
      while (operators.length && operators[operators.length - 1] !== "(") output.push(operators.pop());
      if (!operators.length) return null;
      operators.pop();
      while (operators.length && operators[operators.length - 1] === "u-") output.push(operators.pop());
      i += 1;
      expectValue = false;
      continue;
    }
    if (!expectValue && precedence[ch] && ch !== "u-") {
      while (operators.length && operators[operators.length - 1] !== "("
        && precedence[operators[operators.length - 1]] >= precedence[ch]) {
        output.push(operators.pop());
      }
      operators.push(ch);
      i += 1;
      expectValue = true;
      continue;
    }
    return null;
  }
  if (expectValue) return null;
  while (operators.length) {
    const op = operators.pop();
    if (op === "(") return null;
    output.push(op);
  }
  const stack = [];
  for (const token of output) {
    if (typeof token === "number") { stack.push(token); continue; }
    if (token === "u-") {
      const value = stack.pop();
      const negated = value === undefined ? null : exact(-value);
      if (negated === null) return null;
      stack.push(negated);
      continue;
    }
    const right = stack.pop();
    const left = stack.pop();
    if (left === undefined || right === undefined) return null;
    let value = null;
    if (token === "+") value = plus(left, right);
    else if (token === "-") value = minus(left, right);
    else if (token === "*") value = times(left, right);
    else if (token === "/") {
      if (right === 0 || left % right !== 0) return null;
      value = exact(left / right);
    } else return null;
    if (value === null) return null;
    stack.push(value);
  }
  return stack.length === 1 ? stack[0] : null;
}

/**
 * Verify an open-ended certificate.
 *
 * @returns {string|null} null when it verifies, or the reason it does not
 */
export function independentVerifyOpenEnded(question, cert) {
  const text = String(question ?? "");
  if (!cert || !cert.proof || typeof cert.proof.question !== "string") return "no proof";
  if (cert.proof.question !== sha256(text)) return "question digest mismatch";
  const parsed = independentParseOpenEnded(text);
  if (!parsed) return "question not recognised";
  if (cert.proof.kind !== parsed.kind) return "family mismatch";
  if (cert.proof.contract !== "number") return "answer contract mismatch";
  if (cert.proof.steps !== parsed.steps) return "reasoning-depth mismatch";
  if (cert.proof.answer === undefined) return "no proof answer";
  const carried = cert.proof.params ?? {};
  const carriedKeys = Object.keys(carried).sort();
  const wantedKeys = Object.keys(parsed.params).sort();
  if (carriedKeys.length !== wantedKeys.length) return "parameter set mismatch";
  if (carriedKeys.some((k, i) => k !== wantedKeys[i])) return "parameter set mismatch";
  for (const key of wantedKeys) if (carried[key] !== parsed.params[key]) return `parameter mismatch: ${key}`;
  const form = independentOpenEndedForm(parsed.kind, parsed.params);
  if (!form) return "no formal form";
  if (form !== cert.proof.form) return `formal form mismatch: mine ${form}, certificate ${cert.proof.form}`;
  const evaluated = independentEvaluateForm(form);
  if (evaluated === null) return "formal form does not evaluate exactly";
  const answer = independentOpenEndedAnswer(parsed.kind, parsed.params);
  if (answer === null) return "no exact answer";
  if (evaluated !== Number(answer)) return `formal form evaluates to ${evaluated}, answer is ${answer}`;
  if (answer !== cert.text) return `answer mismatch: mine ${answer}, certificate ${cert.text}`;
  if (cert.proof.answer !== answer) return "proof answer mismatch";
  return null;
}

/** The answer this implementation derives from the question, or null. */
export function independentOpenEndedAnswerOf(question) {
  const parsed = independentParseOpenEnded(question);
  if (!parsed) return null;
  return independentOpenEndedAnswer(parsed.kind, parsed.params);
}
