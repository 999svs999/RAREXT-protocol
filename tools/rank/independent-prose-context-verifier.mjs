#!/usr/bin/env node
/**
 * independent-prose-context-verifier.mjs — a SECOND implementation of the
 * certified prose-context protocol.
 *
 * Different algorithms from the page: lines and questions are classified by a
 * hand-written word/token scanner (no regular expressions), facts live in
 * nested Maps keyed by object then name, distractors are counted by token
 * shape, and a rank is found by counting strictly-higher facts rather than
 * sorting. A disagreement between the two implementations is a real defect.
 */
import { createHash } from "node:crypto";

const hash = (text) => createHash("sha256").update(String(text), "utf8").digest("hex");
const safe = (value) => (Number.isSafeInteger(value) ? value : null);

const HEADER = "report:\n";
const FOOTER = "\na: ";
const MARKER = "\nq: ";
const MAX_CHARS = 8 * 1024 * 1024;
const MAX_LINES = 100000;
const SHAPES = ["band", "close", "lanterns", "open", "weather"];
const CONTRACT_TEXT = { number: "answer with only the number.", name: "answer with only the name." };
const ORDINALS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};

const isUpperLetter = (ch) => ch >= "A" && ch <= "Z";
const isLowerLetter = (ch) => ch >= "a" && ch <= "z";
const isLowerWord = (s) => s.length > 0 && [...s].every(isLowerLetter);
const isDigitString = (s) => s.length > 0 && [...s].every((ch) => ch >= "0" && ch <= "9");

/** A Name is one or more Upper+Lower runs, e.g. AliceAbleAlpha. */
function isNameToken(s) {
  if (!s.length || !isUpperLetter(s[0])) return false;
  let i = 0;
  while (i < s.length) {
    if (!isUpperLetter(s[i])) return false;
    i += 1;
    const start = i;
    while (i < s.length && isLowerLetter(s[i])) i += 1;
    if (i === start) return false;
  }
  return true;
}

function classifyDistractor(line) {
  const w = line.split(" ");
  if (w.length === 8 && w[0] === "The" && w[1] === "market" && w[3] === "at"
    && w[5] === "in" && w[6] === "the" && w[7] === "morning.") {
    if (w[2] === "opens" && isDigitString(w[4])) {
      const hour = Number(w[4]);
      if (Number.isSafeInteger(hour) && hour >= 1 && hour <= 12 && String(hour) === w[4]) return "open";
    }
  }
  if (w.length === 8 && w[0] === "The" && w[1] === "market" && w[3] === "at"
    && w[5] === "in" && w[6] === "the" && w[7] === "evening.") {
    if (w[2] === "closes" && isDigitString(w[4])) {
      const hour = Number(w[4]);
      if (Number.isSafeInteger(hour) && hour >= 1 && hour <= 12 && String(hour) === w[4]) return "close";
    }
  }
  if (w.length === 5 && w[0] === "The" && w[1] === "weather" && w[2] === "is"
    && w[4] === "today." && isLowerWord(w[3])) return "weather";
  if (w.length === 7 && w[0] === "A" && w[1] === "band" && w[2] === "plays"
    && w[4] === "near" && w[5] === "the" && w[6] === "gate." && isLowerWord(w[3])) return "band";
  if (w.length === 6 && w[0] === "The" && w[1] === "lanterns" && w[2] === "are"
    && w[4] === "this" && w[5] === "week." && isLowerWord(w[3])) return "lanterns";
  return null;
}

function parseDocument(text) {
  const raw = String(text ?? "");
  if (!raw || raw.length > MAX_CHARS) return null;
  const lines = raw.split("\n");
  if (!lines.length || lines.length > MAX_LINES) return null;
  const byObject = new Map();
  const seen = new Set();
  const distractors = { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 };
  let distractorLines = 0;
  for (let line = 0; line < lines.length; line += 1) {
    const rawLine = lines[line];
    const value = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const w = value.split(" ");
    // Fact: The <Name> stall has <count> <object> for sale.
    if (w.length === 8 && w[0] === "The" && w[2] === "stall" && w[3] === "has"
      && w[6] === "for" && w[7] === "sale." && isNameToken(w[1])
      && isDigitString(w[4]) && isLowerWord(w[5])) {
      const count = safe(Number(w[4]));
      if (count === null) return null;
      const key = `${w[5]}|${w[1]}`;
      if (seen.has(key)) return null;
      seen.add(key);
      if (!byObject.has(w[5])) byObject.set(w[5], []);
      byObject.get(w[5]).push({ name: w[1], count, line });
      continue;
    }
    const shape = classifyDistractor(value);
    if (shape === null) return null;
    distractors[shape] += 1;
    distractorLines += 1;
  }
  return { text: raw, lines: lines.length, chars: raw.length, byObject, distractors, distractorLines };
}

function parseQuestion(question) {
  const w = question.split(" ");
  const low = (s) => s.toLowerCase();
  const endsQuestion = (s) => s.length > 1 && s.endsWith("?");
  const objectToken = (s) => (endsQuestion(s) && isLowerWord(low(s.slice(0, -1))) ? low(s.slice(0, -1)) : null);
  if (w.length === 6 && low(w[0]) === "how" && low(w[1]) === "many" && low(w[3]) === "does"
    && low(w[5]) === "have?" && isLowerWord(low(w[2])) && isNameToken(w[4])) {
    return { kind: "prose-fact-lookup", params: { object: low(w[2]), name: w[4] } };
  }
  if (w.length === 5 && low(w[0]) === "who" && low(w[1]) === "has" && low(w[2]) === "the"
    && low(w[3]) === "most" && objectToken(w[4]) !== null) {
    return { kind: "prose-fact-max-name", params: { object: objectToken(w[4]) } };
  }
  if (w.length === 5 && low(w[0]) === "who" && low(w[1]) === "has" && low(w[2]) === "the"
    && low(w[3]) === "fewest" && objectToken(w[4]) !== null) {
    return { kind: "prose-fact-min-name", params: { object: objectToken(w[4]) } };
  }
  if (w.length === 7 && low(w[0]) === "how" && low(w[1]) === "many" && low(w[2]) !== ""
    && low(w[3]) === "are" && low(w[4]) === "there" && low(w[5]) === "in"
    && low(w[6]) === "total?" && isLowerWord(low(w[2]))) {
    return { kind: "prose-fact-total", params: { object: low(w[2]) } };
  }
  if (w.length === 6 && low(w[0]) === "who" && low(w[1]) === "has" && low(w[2]) === "the"
    && low(w[4]) === "most" && objectToken(w[5]) !== null && isLowerWord(low(w[3]))) {
    return { kind: "prose-fact-rank-name", params: { ordinal: low(w[3]), object: objectToken(w[5]) } };
  }
  if (w.length === 8 && low(w[0]) === "how" && low(w[1]) === "many" && low(w[2]) === "people"
    && low(w[3]) === "have" && low(w[4]) === "more" && low(w[5]) === "than"
    && isDigitString(w[6]) && objectToken(w[7]) !== null) {
    const threshold = safe(Number(w[6]));
    if (threshold === null) return null;
    return { kind: "prose-fact-count-above", params: { threshold, object: objectToken(w[7]) } };
  }
  if (w.length === 9 && low(w[0]) === "how" && low(w[1]) === "many" && low(w[2]) === "more"
    && low(w[4]) === "does" && low(w[6]) === "have" && low(w[7]) === "than"
    && isLowerWord(low(w[3])) && isNameToken(w[5]) && endsQuestion(w[8]) && isNameToken(w[8].slice(0, -1))) {
    return {
      kind: "prose-fact-difference",
      params: { object: low(w[3]), name1: w[5], name2: w[8].slice(0, -1) },
    };
  }
  return null;
}

const FAMILY = {
  "prose-fact-lookup": { contract: "number", steps: 1 },
  "prose-fact-max-name": { contract: "name", steps: 2 },
  "prose-fact-min-name": { contract: "name", steps: 2 },
  "prose-fact-total": { contract: "number", steps: 2 },
  "prose-fact-rank-name": { contract: "name", steps: 3 },
  "prose-fact-count-above": { contract: "number", steps: 2 },
  "prose-fact-difference": { contract: "number", steps: 2 },
};

function parsePrompt(prompt) {
  const text = String(prompt ?? "");
  const marker = text.lastIndexOf(MARKER);
  if (marker < 0 || !text.startsWith(HEADER) || !text.endsWith(FOOTER)) return null;
  const document = parseDocument(text.slice(HEADER.length, marker));
  if (!document) return null;
  let question = text.slice(marker + MARKER.length, text.length - FOOTER.length);
  if (!question || question.includes("\n")) return null;
  let instruction = null;
  for (const [contract, wording] of Object.entries(CONTRACT_TEXT)) {
    if (question.toLowerCase().endsWith(` ${wording}`)) {
      instruction = contract;
      question = question.slice(0, -(wording.length + 1)).trim();
      break;
    }
  }
  const q = parseQuestion(question);
  if (!q) return null;
  const family = FAMILY[q.kind];
  if (!family) return null;
  if (instruction !== null && instruction !== family.contract) return null;
  if (q.kind === "prose-fact-rank-name" && !ORDINALS[q.params.ordinal]) return null;
  return {
    prompt: text, document, question, kind: q.kind,
    contract: family.contract, steps: family.steps, params: q.params,
  };
}

/** Derive the answer and evidence by a different algorithm than the page. */
function derive(parsed) {
  const facts = parsed.document.byObject.get(parsed.params.object) ?? [];
  const selected = facts.map((f) => f.line);
  const p = parsed.params;
  if (parsed.kind === "prose-fact-lookup") {
    const found = facts.filter((f) => f.name === p.name);
    return found.length === 1 ? { text: String(found[0].count), selection: [found[0].line] } : null;
  }
  if (parsed.kind === "prose-fact-max-name" || parsed.kind === "prose-fact-min-name") {
    if (!facts.length) return null;
    for (let i = 0; i < facts.length; i += 1) {
      for (let j = i + 1; j < facts.length; j += 1) {
        if (facts[i].count === facts[j].count) return null;
      }
    }
    let chosen = facts[0];
    for (const f of facts) {
      if (parsed.kind === "prose-fact-max-name" ? f.count > chosen.count : f.count < chosen.count) chosen = f;
    }
    return { text: chosen.name, selection: selected };
  }
  if (parsed.kind === "prose-fact-total") {
    if (!facts.length) return null;
    let total = 0;
    for (const f of facts) {
      total = safe(total + f.count);
      if (total === null) return null;
    }
    return { text: String(total), selection: selected };
  }
  if (parsed.kind === "prose-fact-rank-name") {
    if (!facts.length) return null;
    for (let i = 0; i < facts.length; i += 1) {
      for (let j = i + 1; j < facts.length; j += 1) {
        if (facts[i].count === facts[j].count) return null;
      }
    }
    const wanted = ORDINALS[p.ordinal];
    if (!wanted) return null;
    let found = null;
    for (const f of facts) {
      let higher = 0;
      for (const g of facts) if (g.count > f.count) higher += 1;
      if (higher + 1 === wanted) {
        if (found !== null) return null;
        found = f;
      }
    }
    return found ? { text: found.name, selection: selected } : null;
  }
  if (parsed.kind === "prose-fact-count-above") {
    let count = 0;
    for (const f of facts) if (f.count > p.threshold) count += 1;
    return { text: String(count), selection: selected };
  }
  if (parsed.kind === "prose-fact-difference") {
    const a = facts.filter((f) => f.name === p.name1);
    const b = facts.filter((f) => f.name === p.name2);
    if (a.length !== 1 || b.length !== 1 || a[0].count < b[0].count) return null;
    const difference = safe(a[0].count - b[0].count);
    if (difference === null) return null;
    return {
      text: String(difference),
      selection: [a[0].line, b[0].line].sort((x, y) => x - y),
    };
  }
  return null;
}

function paramsMatch(a, b) {
  const left = Object.keys(a ?? {}).sort();
  const right = Object.keys(b ?? {}).sort();
  return left.length === right.length
    && left.every((key, i) => key === right[i] && a[key] === b[key]);
}

function distractorsMatch(a, b) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return false;
  const keys = Object.keys(a).sort();
  if (keys.length !== SHAPES.length) return false;
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i] !== SHAPES[i]) return false;
    if (a[keys[i]] !== b[SHAPES[i]]) return false;
  }
  return true;
}

/** Returns null when it verifies, or the reason it refuses. */
export function independentVerifyProseContext(prompt, cert) {
  const parsed = parsePrompt(prompt);
  if (!parsed) return "report or question not recognised";
  if (!cert?.proof) return "no proof";
  if (cert.proof.shape !== "prose-context") return "wrong certificate shape";
  if (cert.proof.prompt !== hash(parsed.prompt)) return "prompt digest mismatch";
  if (cert.proof.document !== hash(parsed.document.text)) return "document digest mismatch";
  if (cert.proof.lines !== parsed.document.lines || cert.proof.chars !== parsed.document.chars) return "document shape mismatch";
  if (cert.proof.kind !== parsed.kind || cert.proof.contract !== parsed.contract) return "family mismatch";
  if (cert.proof.steps !== parsed.steps) return "reasoning-depth mismatch";
  if (!paramsMatch(cert.proof.params, parsed.params)) return "parameter mismatch";
  if (!distractorsMatch(cert.proof.distractors, parsed.document.distractors)) return "distractor census mismatch";
  const mine = derive(parsed);
  if (!mine) return "no decidable answer";
  if (JSON.stringify(cert.proof.selection) !== JSON.stringify(mine.selection)) return "evidence selection mismatch";
  if (cert.proof.answer !== mine.text || cert.text !== mine.text) return "answer mismatch";
  return null;
}

/** The answer this implementation derives from a prompt, or null. */
export function independentProseContextAnswer(prompt) {
  const parsed = parsePrompt(prompt);
  if (!parsed) return null;
  return derive(parsed)?.text ?? null;
}

export { parsePrompt as independentParseProseContext, parseDocument as independentParseProseContextDocument };
