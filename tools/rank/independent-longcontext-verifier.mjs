#!/usr/bin/env node
/**
 * independent-longcontext-verifier.mjs — a SECOND implementation of the
 * long-context certificate protocol.
 *
 * It writes its own question patterns LONGHAND, stores facts in nested Maps
 * rather than the page's flat list, and finds a rank by repeatedly removing
 * the largest entry rather than sorting. A disagreement between the two is a
 * real defect, not a rounding difference.
 */
import { createHash } from "node:crypto";

const hash = (text) => createHash("sha256").update(String(text), "utf8").digest("hex");
const safe = (value) => Number.isSafeInteger(value) ? value : null;
const HEADER = "document:\n";
const FOOTER = "\na: ";
const MARKER = "\nq: ";

const QUESTIONS = [
  { kind: "fact-lookup", contract: "number", steps: 1, slots: ["object", "name"], re: /^How many ([a-z]+) does ([A-Z][a-z]+(?:[A-Z][a-z]+)*) have\?$/i },
  { kind: "fact-max-name", contract: "name", steps: 2, slots: ["object"], re: /^Who has the most ([a-z]+)\?$/i },
  { kind: "fact-min-name", contract: "name", steps: 2, slots: ["object"], re: /^Who has the fewest ([a-z]+)\?$/i },
  { kind: "fact-total", contract: "number", steps: 2, slots: ["object"], re: /^How many ([a-z]+) are there in total\?$/i },
  { kind: "fact-rank-name", contract: "name", steps: 3, slots: ["ordinal", "object"], re: /^Who has the ([a-z]+) most ([a-z]+)\?$/i },
  { kind: "fact-count-above", contract: "number", steps: 2, slots: ["threshold", "object"], re: /^How many people have more than (\d+) ([a-z]+)\?$/i },
  { kind: "fact-difference", contract: "number", steps: 2, slots: ["object", "name1", "name2"], re: /^How many more ([a-z]+) does ([A-Z][a-z]+(?:[A-Z][a-z]+)*) have than ([A-Z][a-z]+(?:[A-Z][a-z]+)*)\?$/i },
];
const ORDINALS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const CONTRACT_TEXT = { number: "answer with only the number.", name: "answer with only the name." };

function parseDocument(text) {
  const raw = String(text ?? "");
  if (!raw || raw.length > 8 * 1024 * 1024) return null;
  const lines = raw.split("\n");
  if (!lines.length || lines.length > 100000) return null;
  const byObject = new Map();
  const seen = new Set();
  const re = /^([A-Z][a-z]+(?:[A-Z][a-z]+)*) has (\d+) ([a-z]+)\.$/;
  let malformed = false;
  for (let line = 0; line < lines.length; line += 1) {
    const rawLine = lines[line];
    const value = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const m = re.exec(value);
    if (!m) { malformed = true; continue; }
    const count = safe(Number(m[2]));
    if (count === null) { malformed = true; continue; }
    const key = `${m[3]}|${m[1]}`;
    if (seen.has(key)) return null; // the shipped parser refuses ambiguity too
    seen.add(key);
    if (!byObject.has(m[3])) byObject.set(m[3], []);
    byObject.get(m[3]).push({ name: m[1], count, line });
  }
  if (malformed) return null;
  if (!byObject.size) return null;
  return { text: raw, lines: lines.length, chars: raw.length, byObject };
}

function parsePrompt(prompt) {
  const text = String(prompt ?? "");
  const marker = text.lastIndexOf(MARKER);
  if (marker < 0 || !text.startsWith(HEADER) || !text.endsWith(FOOTER)) return null;
  const documentText = text.slice(HEADER.length, marker);
  const document = parseDocument(documentText);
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
  for (const q of QUESTIONS) {
    const m = q.re.exec(question);
    if (!m) continue;
    const params = {};
    let coherent = true;
    q.slots.forEach((slot, i) => {
      const captured = m[i + 1];
      let value = captured;
      if (slot === "threshold") {
        value = safe(Number(captured));
        if (value === null) coherent = false;
      } else if (slot === "object" || slot === "ordinal") value = captured.toLowerCase();
      else if (!/^[A-Z][a-z]+(?:[A-Z][a-z]+)*$/.test(captured)) coherent = false;
      if (Object.prototype.hasOwnProperty.call(params, slot) && params[slot] !== value) coherent = false;
      params[slot] = value;
    });
    if (!coherent || instruction !== q.contract) continue;
    if (q.kind === "fact-rank-name" && !ORDINALS[params.ordinal]) continue;
    return { prompt: text, document, question, kind: q.kind, contract: q.contract, steps: q.steps, params };
  }
  return null;
}

/** Derive the answer and evidence by a different algorithm than the page. */
function derive(parsed) {
  const facts = parsed.document.byObject.get(parsed.params.object) ?? [];
  const selected = facts.map((f) => f.line);
  const counts = facts.map((f) => f.count);
  if (parsed.kind === "fact-lookup") {
    const found = facts.filter((f) => f.name === parsed.params.name);
    return found.length === 1 ? { text: String(found[0].count), selection: [found[0].line] } : null;
  }
  if (parsed.kind === "fact-max-name" || parsed.kind === "fact-min-name") {
    if (!facts.length || new Set(counts).size !== counts.length) return null;
    let chosen = facts[0];
    for (const f of facts.slice(1)) {
      if (parsed.kind === "fact-max-name" ? f.count > chosen.count : f.count < chosen.count) chosen = f;
    }
    return { text: chosen.name, selection: selected };
  }
  if (parsed.kind === "fact-total") {
    if (!facts.length) return null;
    let total = 0;
    for (const count of counts) {
      total = safe(total + count);
      if (total === null) return null;
    }
    return { text: String(total), selection: selected };
  }
  if (parsed.kind === "fact-rank-name") {
    if (!facts.length || new Set(counts).size !== counts.length) return null;
    const pool = [...facts];
    const wanted = ORDINALS[parsed.params.ordinal];
    if (!wanted || wanted > pool.length) return null;
    for (let i = 1; i < wanted; i += 1) {
      let largest = 0;
      for (let j = 1; j < pool.length; j += 1) if (pool[j].count > pool[largest].count) largest = j;
      pool.splice(largest, 1);
    }
    let largest = 0;
    for (let j = 1; j < pool.length; j += 1) if (pool[j].count > pool[largest].count) largest = j;
    return { text: pool[largest].name, selection: selected };
  }
  if (parsed.kind === "fact-count-above") {
    return { text: String(facts.filter((f) => f.count > parsed.params.threshold).length), selection: selected };
  }
  if (parsed.kind === "fact-difference") {
    const a = facts.filter((f) => f.name === parsed.params.name1);
    const b = facts.filter((f) => f.name === parsed.params.name2);
    if (a.length !== 1 || b.length !== 1 || a[0].count < b[0].count) return null;
    const difference = safe(a[0].count - b[0].count);
    return difference === null ? null : {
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

/** Returns null when it verifies, or the reason it refuses. */
export function independentVerifyLongContext(prompt, cert) {
  const parsed = parsePrompt(prompt);
  if (!parsed) return "question or document not recognised";
  if (!cert?.proof) return "no proof";
  if (cert.proof.prompt !== hash(parsed.prompt)) return "prompt digest mismatch";
  if (cert.proof.document !== hash(parsed.document.text)) return "document digest mismatch";
  if (cert.proof.lines !== parsed.document.lines || cert.proof.chars !== parsed.document.chars) return "document shape mismatch";
  if (cert.proof.kind !== parsed.kind || cert.proof.contract !== parsed.contract) return "family mismatch";
  if (cert.proof.steps !== parsed.steps) return "reasoning-depth mismatch";
  if (!paramsMatch(cert.proof.params, parsed.params)) return "parameter mismatch";
  const mine = derive(parsed);
  if (!mine) return "no decidable answer";
  if (JSON.stringify(cert.proof.selection) !== JSON.stringify(mine.selection)) return "evidence selection mismatch";
  if (cert.proof.answer !== mine.text || cert.text !== mine.text) return "answer mismatch";
  return null;
}

/** The answer this implementation derives from a prompt, or null. */
export function independentLongContextAnswer(prompt) {
  const parsed = parsePrompt(prompt);
  if (!parsed) return null;
  return derive(parsed)?.text ?? null;
}

export { parsePrompt as independentParseLongContext, parseDocument as independentParseLongContextDocument };
