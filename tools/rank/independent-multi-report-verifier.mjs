#!/usr/bin/env node
/**
 * independent-multi-report-verifier.mjs — a SECOND implementation of the
 * certified multi-report join protocol.
 *
 * Different algorithms from the page: report splitting and question parsing
 * are hand-written line/word scans (no regular expressions), each report is
 * parsed by the independent prose scanner (`independentParseProseContextDocument`),
 * aggregation lives in nested Maps/lists, rank is found by counting strictly
 * higher aggregated totals rather than sorting, and ties are detected by
 * pairwise comparison rather than a Set. It re-hashes every report with Node
 * crypto. A disagreement between the two implementations is a real defect.
 */
import { createHash } from "node:crypto";
import {
  independentParseProseContextDocument,
} from "./independent-prose-context-verifier.mjs";

const hash = (text) => createHash("sha256").update(String(text), "utf8").digest("hex");
const safe = (value) => (Number.isSafeInteger(value) ? value : null);

const HEADER = "reports:\n";
const FOOTER = "\na: ";
const MARKER = "\nq: ";
const SEPARATOR = "---";
const MAX_CHARS = 8 * 1024 * 1024;
const MAX_REPORTS = 256;
const SHAPES = ["band", "close", "lanterns", "open", "weather"];
const CONTRACT_TEXT = { number: "answer with only the number.", name: "answer with only the name." };
const ORDINALS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};
const FAMILY = {
  "multi-fact-lookup": { contract: "number", steps: 2 },
  "multi-fact-count-reports": { contract: "number", steps: 2 },
  "multi-fact-max-name": { contract: "name", steps: 3 },
  "multi-fact-min-name": { contract: "name", steps: 3 },
  "multi-fact-total": { contract: "number", steps: 2 },
  "multi-fact-rank-name": { contract: "name", steps: 4 },
  "multi-fact-count-above": { contract: "number", steps: 3 },
  "multi-fact-difference": { contract: "number", steps: 3 },
};
const PROOF_KEYS = [
  "answer", "contract", "distractors", "kind", "params",
  "prompt", "reports", "selection", "shape", "steps",
];
const REPORT_KEYS = ["chars", "distractors", "document", "lines"];

const isUpperLetter = (ch) => ch >= "A" && ch <= "Z";
const isLowerLetter = (ch) => ch >= "a" && ch <= "z";
const isLowerWord = (s) => s.length > 0 && [...s].every(isLowerLetter);
const isDigitString = (s) => s.length > 0 && [...s].every((ch) => ch >= "0" && ch <= "9");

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

function sameKeys(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const got = Object.keys(value).sort();
  if (got.length !== keys.length) return false;
  for (let i = 0; i < got.length; i += 1) {
    if (got[i] !== keys[i]) return false;
  }
  return true;
}

function splitReports(text) {
  const raw = String(text ?? "");
  if (!raw || raw.length > MAX_CHARS) return null;
  const lines = raw.split("\n");
  const chunks = [];
  let start = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].endsWith("\r") ? lines[i].slice(0, -1) : lines[i];
    if (line === SEPARATOR) {
      chunks.push(lines.slice(start, i).join("\n"));
      start = i + 1;
    }
  }
  chunks.push(lines.slice(start).join("\n"));
  if (chunks.length < 2 || chunks.length > MAX_REPORTS) return null;
  return chunks;
}

function parseQuestion(question) {
  const w = question.split(" ");
  const low = (s) => s.toLowerCase();
  const endsQuestion = (s) => s.length > 1 && s.endsWith("?");
  const objectToken = (s) => (endsQuestion(s) && isLowerWord(low(s.slice(0, -1)))
    ? low(s.slice(0, -1)) : null);

  if (w.length === 11 && low(w[0]) === "how" && low(w[1]) === "many"
    && isLowerWord(low(w[2])) && low(w[3]) === "does" && isNameToken(w[4])
    && low(w[5]) === "have" && low(w[6]) === "in" && low(w[7]) === "total"
    && low(w[8]) === "across" && low(w[9]) === "all" && low(w[10]) === "reports?") {
    return {
      kind: "multi-fact-lookup",
      params: { object: low(w[2]), name: w[4] },
    };
  }
  if (w.length === 8 && low(w[0]) === "in" && low(w[1]) === "how" && low(w[2]) === "many"
    && low(w[3]) === "reports" && low(w[4]) === "does" && isNameToken(w[5])
    && low(w[6]) === "have" && objectToken(w[7]) !== null) {
    return {
      kind: "multi-fact-count-reports",
      params: { object: objectToken(w[7]), name: w[5] },
    };
  }
  if (w.length === 10 && low(w[0]) === "who" && low(w[1]) === "has" && low(w[2]) === "the"
    && (low(w[3]) === "most" || low(w[3]) === "fewest") && isLowerWord(low(w[4]))
    && low(w[5]) === "in" && low(w[6]) === "total" && low(w[7]) === "across"
    && low(w[8]) === "all" && low(w[9]) === "reports?") {
    return {
      kind: low(w[3]) === "most" ? "multi-fact-max-name" : "multi-fact-min-name",
      params: { object: low(w[4]) },
    };
  }
  if (w.length === 10 && low(w[0]) === "how" && low(w[1]) === "many"
    && isLowerWord(low(w[2])) && low(w[3]) === "are" && low(w[4]) === "there"
    && low(w[5]) === "in" && low(w[6]) === "total" && low(w[7]) === "across"
    && low(w[8]) === "all" && low(w[9]) === "reports?") {
    return { kind: "multi-fact-total", params: { object: low(w[2]) } };
  }
  if (w.length === 11 && low(w[0]) === "who" && low(w[1]) === "has" && low(w[2]) === "the"
    && isLowerWord(low(w[3])) && low(w[4]) === "most" && isLowerWord(low(w[5]))
    && low(w[6]) === "in" && low(w[7]) === "total" && low(w[8]) === "across"
    && low(w[9]) === "all" && low(w[10]) === "reports?") {
    return {
      kind: "multi-fact-rank-name",
      params: { ordinal: low(w[3]), object: low(w[5]) },
    };
  }
  if (w.length === 13 && low(w[0]) === "how" && low(w[1]) === "many"
    && low(w[2]) === "people" && low(w[3]) === "have" && low(w[4]) === "more"
    && low(w[5]) === "than" && isDigitString(w[6]) && isLowerWord(low(w[7]))
    && low(w[8]) === "in" && low(w[9]) === "total" && low(w[10]) === "across"
    && low(w[11]) === "all" && low(w[12]) === "reports?") {
    const threshold = safe(Number(w[6]));
    if (threshold === null) return null;
    return {
      kind: "multi-fact-count-above",
      params: { threshold, object: low(w[7]) },
    };
  }
  if (w.length === 14 && low(w[0]) === "how" && low(w[1]) === "many" && low(w[2]) === "more"
    && isLowerWord(low(w[3])) && low(w[4]) === "does" && isNameToken(w[5])
    && low(w[6]) === "have" && low(w[7]) === "than" && isNameToken(w[8])
    && low(w[9]) === "in" && low(w[10]) === "total" && low(w[11]) === "across"
    && low(w[12]) === "all" && low(w[13]) === "reports?") {
    return {
      kind: "multi-fact-difference",
      params: { object: low(w[3]), name1: w[5], name2: w[8] },
    };
  }
  return null;
}

function parsePrompt(prompt) {
  const text = String(prompt ?? "");
  const marker = text.lastIndexOf(MARKER);
  if (marker < HEADER.length || !text.startsWith(HEADER) || !text.endsWith(FOOTER)) return null;
  const chunks = splitReports(text.slice(HEADER.length, marker));
  if (!chunks) return null;
  const reports = [];
  const distractors = { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 };
  for (const chunk of chunks) {
    const parsed = independentParseProseContextDocument(chunk);
    if (!parsed) return null;
    reports.push(parsed);
    for (const shape of SHAPES) distractors[shape] += parsed.distractors[shape];
  }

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
  if (q.kind === "multi-fact-rank-name" && !ORDINALS[q.params.ordinal]) return null;
  return {
    prompt: text,
    reports,
    distractors,
    question,
    kind: q.kind,
    contract: family.contract,
    steps: family.steps,
    params: q.params,
  };
}

function pairCompare(a, b) {
  return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1];
}

function pairsOf(facts) {
  const pairs = facts.map((fact) => [fact.report, fact.line]);
  for (let i = 1; i < pairs.length; i += 1) {
    let j = i;
    while (j > 0 && pairCompare(pairs[j - 1], pairs[j]) > 0) {
      const tmp = pairs[j - 1];
      pairs[j - 1] = pairs[j];
      pairs[j] = tmp;
      j -= 1;
    }
  }
  return pairs;
}

/** Derive the answer and evidence by a different algorithm than the page. */
function derive(parsed) {
  const object = parsed.params.object;
  const relevant = [];
  for (let report = 0; report < parsed.reports.length; report += 1) {
    const facts = parsed.reports[report].byObject.get(object) ?? [];
    for (const fact of facts) {
      relevant.push({ report, name: fact.name, count: fact.count, line: fact.line });
    }
  }
  const byName = new Map();
  for (const fact of relevant) {
    let entry = byName.get(fact.name);
    if (!entry) {
      entry = { total: 0, facts: [], reports: [] };
      byName.set(fact.name, entry);
    }
    const next = safe(entry.total + fact.count);
    if (next === null) return null;
    entry.total = next;
    entry.facts.push(fact);
    if (!entry.reports.includes(fact.report)) entry.reports.push(fact.report);
  }
  const allPairs = pairsOf(relevant);
  const names = [...byName.keys()];
  let tied = false;
  for (let i = 0; i < names.length && !tied; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      if (byName.get(names[i]).total === byName.get(names[j]).total) {
        tied = true;
        break;
      }
    }
  }
  const p = parsed.params;

  if (parsed.kind === "multi-fact-lookup") {
    const entry = byName.get(p.name);
    return entry ? { text: String(entry.total), selection: pairsOf(entry.facts) } : null;
  }
  if (parsed.kind === "multi-fact-count-reports") {
    const entry = byName.get(p.name);
    return entry ? { text: String(entry.reports.length), selection: pairsOf(entry.facts) } : null;
  }
  if (parsed.kind === "multi-fact-max-name" || parsed.kind === "multi-fact-min-name") {
    if (!relevant.length || tied) return null;
    let chosen = null;
    for (const name of names) {
      const total = byName.get(name).total;
      if (chosen === null
        || (parsed.kind === "multi-fact-max-name" ? total > chosen.total : total < chosen.total)) {
        chosen = { name, total };
      }
    }
    return chosen ? { text: chosen.name, selection: allPairs } : null;
  }
  if (parsed.kind === "multi-fact-total") {
    if (!relevant.length) return null;
    let total = 0;
    for (const fact of relevant) {
      total = safe(total + fact.count);
      if (total === null) return null;
    }
    return { text: String(total), selection: allPairs };
  }
  if (parsed.kind === "multi-fact-rank-name") {
    if (!relevant.length || tied) return null;
    const wanted = ORDINALS[p.ordinal];
    if (!wanted || wanted > names.length) return null;
    let found = null;
    for (const name of names) {
      let higher = 0;
      for (const other of names) {
        if (byName.get(other).total > byName.get(name).total) higher += 1;
      }
      if (higher + 1 === wanted) {
        if (found !== null) return null;
        found = name;
      }
    }
    return found ? { text: found, selection: allPairs } : null;
  }
  if (parsed.kind === "multi-fact-count-above") {
    if (!relevant.length) return null;
    let count = 0;
    for (const name of names) if (byName.get(name).total > p.threshold) count += 1;
    return { text: String(count), selection: allPairs };
  }
  if (parsed.kind === "multi-fact-difference") {
    const first = byName.get(p.name1);
    const second = byName.get(p.name2);
    if (!first || !second || first.total < second.total) return null;
    const difference = safe(first.total - second.total);
    if (difference === null) return null;
    const selected = relevant.filter((fact) => fact.name === p.name1 || fact.name === p.name2);
    return { text: String(difference), selection: pairsOf(selected) };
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

function pairsMatch(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Array.isArray(a[i]) || a[i].length !== 2) return false;
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
  }
  return true;
}

/** Returns null when it verifies, or the reason it refuses. */
export function independentVerifyMultiReport(prompt, cert) {
  const parsed = parsePrompt(prompt);
  if (!parsed) return "multi-report prompt or question not recognised";
  if (!sameKeys(cert, ["proof", "text"])) return "certificate envelope mismatch";
  const proof = cert.proof;
  if (!sameKeys(proof, PROOF_KEYS)) return "wrong certificate keys";
  if (proof.shape !== "multi-report") return "wrong certificate shape";
  if (proof.prompt !== hash(parsed.prompt)) return "prompt digest mismatch";
  if (!Array.isArray(proof.reports) || proof.reports.length !== parsed.reports.length) {
    return "report count mismatch";
  }
  for (let i = 0; i < parsed.reports.length; i += 1) {
    const entry = proof.reports[i];
    const report = parsed.reports[i];
    if (!sameKeys(entry, REPORT_KEYS)) return `report ${i} shape mismatch`;
    if (entry.document !== hash(report.text)) return `report ${i} digest mismatch`;
    if (entry.lines !== report.lines || entry.chars !== report.chars) return `report ${i} shape mismatch`;
    if (!distractorsMatch(entry.distractors, report.distractors)) return `report ${i} distractor census mismatch`;
  }
  if (proof.kind !== parsed.kind || proof.contract !== parsed.contract) return "family mismatch";
  if (proof.steps !== parsed.steps) return "reasoning-depth mismatch";
  if (!paramsMatch(proof.params, parsed.params)) return "parameter mismatch";
  if (!distractorsMatch(proof.distractors, parsed.distractors)) return "aggregate distractor census mismatch";
  const mine = derive(parsed);
  if (!mine) return "no decidable answer";
  if (!pairsMatch(proof.selection, mine.selection)) return "evidence selection mismatch";
  if (proof.answer !== mine.text || cert.text !== mine.text) return "answer mismatch";
  return null;
}

/** The answer this implementation derives from a prompt, or null. */
export function independentMultiReportAnswer(prompt) {
  const parsed = parsePrompt(prompt);
  if (!parsed) return null;
  return derive(parsed)?.text ?? null;
}
