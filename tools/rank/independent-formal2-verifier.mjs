#!/usr/bin/env node
/**
 * independent-formal2-verifier.mjs — verify the four additive formal
 * certificates with a SECOND, SEPARATELY WRITTEN implementation.
 *
 * Shares NO verification code with apps/web/public/entangled.js: its parsers,
 * its algorithms, its SHA-256 (Node's crypto) and its pins are its own. The
 * only thing imported from the shipped page is the GENERATOR —
 * certifiedFormal2 — which is the system under test.
 *
 * The algorithms are deliberately DIFFERENT from the page's:
 *
 *   linear2        solve for the second variable by division instead of
 *                  scanning both loops
 *   graph          transitive closure by Floyd–Warshall instead of BFS;
 *                  the witness path is validated against the closure
 *   dates          Julian Day Numbers (Fliegel–Van Flandern) instead of
 *                  civil-days arithmetic
 *   combinatorics  Pascal's triangle by addition instead of the
 *                  multiplicative binomial
 *
 * A certificate naming any shape other than its own operands is refused, not
 * re-read. Every check refuses outside its grammar.
 *
 *   node tools/rank/independent-formal2-verifier.mjs   # self-check from the eval
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const PINS = (() => {
  const pins = JSON.parse(readFileSync(join(REPO, "tools", "rank", "artifact-pins.json"), "utf8"));
  if (pins.kind !== "rarext.artifact-pins.v1") throw new Error(`unexpected pins kind: ${pins.kind}`);
  const weightsBytes = readFileSync(join(REPO, pins.weightsPath));
  const engineBytes = readFileSync(join(REPO, pins.enginePath));
  const weights = createHash("sha256").update(weightsBytes).digest("hex");
  const engine = createHash("sha256").update(engineBytes).digest("hex");
  if (weights !== pins.weights || engine !== pins.engine) throw new Error("artifact pins drifted");
  return { weights: pins.weights, engine: pins.engine };
})();

const sha256 = (s) => createHash("sha256").update(String(s), "utf8").digest("hex");

// ── the spec, restated independently ────────────────────────────────────────
const SPAN = 500;
const COEF = 1000;
const CONST = 1000000000;
const BOUND = 1000000;
const MAX_NODES = 64;
const MAX_EDGES = 256;
const MAX_ELEMENTS = 50;
const NODE = /^[A-Za-z][A-Za-z0-9_]{0,15}$/;
const TOKEN = /^[A-Za-z0-9_]{1,32}$/;

const COMMON = new Set(["v", "op", "kind", "answer", "inputRoot", "promptRoot", "weights", "engine"]);
const OPERANDS = {
  linear2: ["eq", "a", "b", "c", "lo", "hi", "solutions"],
  graph: ["graph", "nodes", "edges", "from", "to", "reachable", "path"],
  dates: ["from", "to", "days"],
  combinatorics: ["elements", "k", "count"],
};

const blockAfter = (prompt, header) => {
  const lines = String(prompt).split("\n");
  const re = new RegExp(`^\\s*${header}:\\s*(.*)$`, "i");
  const hit = lines.findIndex((l) => re.test(l));
  if (hit < 0) return null;
  const out = [];
  const first = re.exec(lines[hit])[1].trim();
  if (first) out.push(first);
  for (let i = hit + 1; i < lines.length; i += 1) {
    if (/^\s*(q|a):/i.test(lines[i])) break;
    if (lines[i].trim()) out.push(lines[i].trim());
  }
  return out.length ? out.join("\n") : null;
};
const questionAfter = (prompt) => {
  const parts = String(prompt).split(/\nq:\s*/i);
  return (parts[parts.length - 1] ?? "").split(/\na:/i)[0].trim();
};
const coeff = (tok) => {
  const t = String(tok ?? "");
  if (t === "" || t === "+") return 1;
  if (t === "-") return -1;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
};

// ── linear2 ─────────────────────────────────────────────────────────────────
function parseLinear2(prompt) {
  const m = /^\s*eq:\s*(.+)$/im.exec(String(prompt));
  if (!m) return null;
  const eq = m[1].trim();
  const compact = eq.replace(/\s+/g, "");
  const mm = /^([+-]?\d*)x([+-]\d*)y=([+-]?\d+)$/.exec(compact);
  if (!mm) return null;
  const a = coeff(mm[1]);
  const b = coeff(mm[2]);
  const c = Number(mm[3]);
  if (a === null || b === null || !Number.isSafeInteger(c)) return null;
  if (Math.abs(a) > COEF || Math.abs(b) > COEF || Math.abs(c) > CONST) return null;
  const q = questionAfter(prompt);
  if (!/\bx\b[^a-z]*\band\b[^a-z]*\by\b/i.test(q)) return null;
  const r = /\[(-?\d+)\s*,\s*(-?\d+)\]/.exec(q);
  if (!r) return null;
  const lo = Number(r[1]);
  const hi = Number(r[2]);
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi < lo || hi - lo > SPAN) return null;
  if (Math.abs(lo) > BOUND || Math.abs(hi) > BOUND) return null;
  return { eq, a, b, c, lo, hi };
}
function solveLinear2(a, b, c, lo, hi) {
  const pairs = [];
  if (b !== 0) {
    for (let x = lo; x <= hi; x += 1) {
      const num = c - a * x;
      if (num % b !== 0) continue;
      const y = num / b;
      if (y >= lo && y <= hi) pairs.push([x, y]);
    }
    return pairs;
  }
  if (a !== 0) {
    if (c % a !== 0) return pairs;
    const x = c / a;
    if (x < lo || x > hi) return pairs;
    for (let y = lo; y <= hi; y += 1) pairs.push([x, y]);
    return pairs;
  }
  if (c !== 0) return pairs;
  for (let x = lo; x <= hi; x += 1) for (let y = lo; y <= hi; y += 1) pairs.push([x, y]);
  return pairs;
}
function formatLinear2(pairs, lo, hi) {
  const box = `[${lo}, ${hi}] x [${lo}, ${hi}]`;
  if (pairs.length === 0) return `No integer pair in ${box} is a solution.`;
  if (pairs.length === (hi - lo + 1) ** 2) return `Every integer pair in ${box} is a solution.`;
  return `(x, y) in {${pairs.map((p) => `(${p[0]}, ${p[1]})`).join(", ")}}`;
}

// ── graph ───────────────────────────────────────────────────────────────────
function parseGraph(prompt) {
  const block = blockAfter(prompt, "graph");
  if (!block) return null;
  const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > MAX_EDGES) return null;
  const nodes = new Set();
  const arcs = new Map();
  const add = (a, b) => {
    if (!arcs.has(a)) arcs.set(a, new Set());
    arcs.get(a).add(b);
  };
  for (const line of lines) {
    const und = /^([A-Za-z][A-Za-z0-9_]{0,15})-([A-Za-z][A-Za-z0-9_]{0,15})$/.exec(line);
    const dir = /^([A-Za-z][A-Za-z0-9_]{0,15})->([A-Za-z][A-Za-z0-9_]{0,15})$/.exec(line);
    if (und) {
      nodes.add(und[1]); nodes.add(und[2]);
      add(und[1], und[2]); add(und[2], und[1]);
    } else if (dir) {
      nodes.add(dir[1]); nodes.add(dir[2]);
      add(dir[1], dir[2]);
    } else return null;
  }
  if (nodes.size > MAX_NODES) return null;
  const nodeList = [...nodes].sort();
  const edgeList = [];
  for (const a of nodeList) for (const b of [...(arcs.get(a) ?? [])].sort()) edgeList.push([a, b]);
  edgeList.sort((p, q) => (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] < q[1] ? -1 : p[1] > q[1] ? 1 : 0));
  if (edgeList.length > MAX_EDGES * 2) return null;
  const m = /is there a path from\s+(\S+)\s+to\s+(\S+?)\s*\?/i.exec(questionAfter(prompt));
  if (!m) return null;
  const from = m[1].replace(/[.?!]+$/, "");
  const to = m[2].replace(/[.?!]+$/, "");
  if (!NODE.test(from) || !NODE.test(to) || !nodes.has(from) || !nodes.has(to)) return null;
  return { graph: block, nodes: nodeList, edges: edgeList, from, to };
}
/** Floyd–Warshall distances over the graph's own node order. */
function closure(graph) {
  const n = graph.nodes.length;
  const idx = new Map(graph.nodes.map((name, i) => [name, i]));
  const d = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : Infinity)));
  for (const [a, b] of graph.edges) d[idx.get(a)][idx.get(b)] = 1;
  for (let k = 0; k < n; k += 1) {
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        const via = d[i][k] + d[k][j];
        if (via < d[i][j]) d[i][j] = via;
      }
    }
  }
  return { dist: d, idx };
}
function graphWitnessOk(graph, dist, idx, from, to, path) {
  const d = dist[idx.get(from)][idx.get(to)];
  if (d === Infinity) return Array.isArray(path) && path.length === 0;
  if (!Array.isArray(path) || path.length !== d + 1) return false;
  if (path[0] !== from || path[path.length - 1] !== to) return false;
  if (new Set(path).size !== path.length) return false;
  const edgeSet = new Set(graph.edges.map(([a, b]) => `${a}\u0000${b}`));
  for (let i = 0; i + 1 < path.length; i += 1) {
    if (!edgeSet.has(`${path[i]}\u0000${path[i + 1]}`)) return false;
  }
  return true;
}

// ── dates ───────────────────────────────────────────────────────────────────
function validIso(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1 || y > 9999 || mo < 1 || mo > 12 || d < 1) return null;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (d > dim) return null;
  return { y, m: mo, d };
}
function jdn({ y, m, d }) {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4)
    - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
function parseDates(prompt) {
  const block = blockAfter(prompt, "dates");
  if (!block) return null;
  const m = /^(\d{4}-\d{2}-\d{2})\s*(?:\.\.|\bto\b)\s*(\d{4}-\d{2}-\d{2})$/.exec(block.trim());
  if (!m) return null;
  if (!validIso(m[1]) || !validIso(m[2])) return null;
  const q = questionAfter(prompt).toLowerCase();
  if (!/(how many days (?:are|is) between|how many days separate|days apart)/.test(q)) return null;
  return { from: m[1], to: m[2] };
}
function dateAnswer(days) {
  return `The two dates are ${days} day${days === 1 ? "" : "s"} apart.`;
}

// ── combinatorics ───────────────────────────────────────────────────────────
function parseComb(prompt) {
  const block = blockAfter(prompt, "set");
  if (!block) return null;
  const raw = block.split(",").map((t) => t.trim());
  if (!raw.length || raw.length > MAX_ELEMENTS) return null;
  if (raw.some((t) => !TOKEN.test(t))) return null;
  if (new Set(raw).size !== raw.length) return null;
  const m = /how many subsets of size\s+(\d+)(?![\d.])/i.exec(questionAfter(prompt));
  if (!m) return null;
  const k = Number(m[1]);
  if (!Number.isSafeInteger(k) || k < 0) return null;
  return { elements: [...raw].sort(), k };
}
function pascal(n, k) {
  if (k < 0 || k > n) return 0;
  let row = [1];
  for (let i = 1; i <= n; i += 1) {
    const next = [1];
    for (let j = 1; j < row.length; j += 1) next.push(row[j - 1] + row[j]);
    next.push(1);
    row = next;
  }
  return row[k];
}
function combAnswer(count, k) {
  return `There ${count === 1 ? "is" : "are"} ${count} subset${count === 1 ? "" : "s"} of size ${k}.`;
}

// ── recompute from the certificate's own operands ───────────────────────────
function recomputeIndependent(proof) {
  if (!proof || typeof proof.op !== "string") return null;
  const allowed = OPERANDS[proof.op];
  if (!allowed) return null;
  const keys = Object.keys(proof);
  if (keys.some((k) => !COMMON.has(k) && !allowed.includes(k))) return null;
  if (allowed.some((k) => proof[k] === undefined)) return null;
  if (proof.kind !== proof.op) return null;
  if (proof.op === "linear2") {
    const { a, b, c, lo, hi } = proof;
    if (![a, b, c, lo, hi].every(Number.isSafeInteger)) return null;
    if (Math.abs(a) > COEF || Math.abs(b) > COEF || Math.abs(c) > CONST) return null;
    if (hi < lo || hi - lo > SPAN || Math.abs(lo) > BOUND || Math.abs(hi) > BOUND) return null;
    const pairs = solveLinear2(a, b, c, lo, hi);
    if (JSON.stringify(pairs) !== JSON.stringify(proof.solutions)) return null;
    return formatLinear2(pairs, lo, hi);
  }
  if (proof.op === "graph") {
    if (!Array.isArray(proof.nodes) || proof.nodes.length < 1 || proof.nodes.length > MAX_NODES) return null;
    if (!proof.nodes.every((n) => typeof n === "string" && NODE.test(n))) return null;
    if (new Set(proof.nodes).size !== proof.nodes.length) return null;
    if (JSON.stringify([...proof.nodes].sort()) !== JSON.stringify(proof.nodes)) return null;
    if (!Array.isArray(proof.edges) || proof.edges.length === 0 || proof.edges.length > MAX_EDGES * 2) return null;
    const nodeSet = new Set(proof.nodes);
    const seen = new Set();
    const covered = new Set();
    const edges = [];
    for (const e of proof.edges) {
      if (!Array.isArray(e) || e.length !== 2) return null;
      if (!nodeSet.has(e[0]) || !nodeSet.has(e[1])) return null;
      const key = `${e[0]}\u0000${e[1]}`;
      if (seen.has(key)) return null;
      seen.add(key);
      covered.add(e[0]); covered.add(e[1]);
      edges.push([e[0], e[1]]);
    }
    if (covered.size !== nodeSet.size) return null;
    const sorted = [...edges].sort((p, q) => (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] < q[1] ? -1 : p[1] > q[1] ? 1 : 0));
    if (JSON.stringify(sorted) !== JSON.stringify(edges)) return null;
    if (typeof proof.from !== "string" || typeof proof.to !== "string") return null;
    if (!nodeSet.has(proof.from) || !nodeSet.has(proof.to)) return null;
    if (typeof proof.reachable !== "boolean") return null;
    const graph = { nodes: proof.nodes, edges };
    const { dist, idx } = closure(graph);
    const reachable = dist[idx.get(proof.from)][idx.get(proof.to)] < Infinity;
    if (reachable !== proof.reachable) return null;
    if (!graphWitnessOk(graph, dist, idx, proof.from, proof.to, proof.path)) return null;
    return reachable
      ? `Yes, a path from ${proof.from} to ${proof.to} exists.`
      : `No path from ${proof.from} to ${proof.to} exists.`;
  }
  if (proof.op === "dates") {
    const a = validIso(proof.from);
    const b = validIso(proof.to);
    if (!a || !b) return null;
    const days = Math.abs(jdn(a) - jdn(b));
    if (proof.days !== days) return null;
    return dateAnswer(days);
  }
  if (proof.op === "combinatorics") {
    if (!Array.isArray(proof.elements) || !proof.elements.length || proof.elements.length > MAX_ELEMENTS) return null;
    if (!proof.elements.every((t) => typeof t === "string" && TOKEN.test(t))) return null;
    if (new Set(proof.elements).size !== proof.elements.length) return null;
    if (JSON.stringify([...proof.elements].sort()) !== JSON.stringify(proof.elements)) return null;
    if (!Number.isSafeInteger(proof.k) || proof.k < 0) return null;
    const count = pascal(proof.elements.length, proof.k);
    if (proof.count !== count) return null;
    return combAnswer(count, proof.k);
  }
  return null;
}

function independentVerifyFormal2(prompt, proof) {
  if (!proof || proof.v !== 1 || typeof proof.op !== "string" || !OPERANDS[proof.op]) return false;
  if (typeof proof.answer !== "string" || typeof proof.inputRoot !== "string" || typeof proof.promptRoot !== "string") return false;
  if (proof.weights !== PINS.weights || proof.engine !== PINS.engine) return false;
  if (proof.promptRoot !== sha256(String(prompt))) return false;
  if (recomputeIndependent(proof) !== proof.answer) return false;

  if (proof.op === "linear2") {
    const p = parseLinear2(prompt);
    if (!p || p.eq !== proof.eq || p.a !== proof.a || p.b !== proof.b || p.c !== proof.c) return false;
    if (p.lo !== proof.lo || p.hi !== proof.hi) return false;
    return proof.inputRoot === sha256(proof.eq);
  }
  if (proof.op === "graph") {
    const p = parseGraph(prompt);
    if (!p || p.graph !== proof.graph || p.from !== proof.from || p.to !== proof.to) return false;
    if (JSON.stringify(p.nodes) !== JSON.stringify(proof.nodes)) return false;
    if (JSON.stringify(p.edges) !== JSON.stringify(proof.edges)) return false;
    return proof.inputRoot === sha256(proof.graph);
  }
  if (proof.op === "dates") {
    const p = parseDates(prompt);
    if (!p || p.from !== proof.from || p.to !== proof.to) return false;
    return proof.inputRoot === sha256(`${proof.from}..${proof.to}`);
  }
  const p = parseComb(prompt);
  if (!p || p.k !== proof.k) return false;
  if (JSON.stringify(p.elements) !== JSON.stringify(proof.elements)) return false;
  return proof.inputRoot === sha256(`${proof.elements.join(",")}|${proof.k}`);
}

export { independentVerifyFormal2, recomputeIndependent, PINS };

// ── CLI: self-check a fixed certificate per shape against its own generator ──
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { certifiedFormal2 } = await import(pathToFileURL(join(WEB, "entangled.js")).href);
  const prompts = [
    "eq: x+y=4\nq: solve for integer x and y in [0, 5]\na: ",
    "graph: A-B\nB-C\nC-D\nq: is there a path from A to D?\na: ",
    "dates: 2026-01-01..2026-01-31\nq: how many days are between the two dates?\na: ",
    "set: a,b,c,d\nq: how many subsets of size 2?\na: ",
  ];
  let ok = 0;
  for (const prompt of prompts) {
    const cert = certifiedFormal2(prompt);
    const good = !!cert && independentVerifyFormal2(prompt, cert.proof);
    if (good) ok += 1;
    console.log(`  ${good ? "ok  " : "FAIL"} ${cert?.proof?.op ?? "?"} — ${cert?.text ?? "no certificate"}`);
  }
  console.log(`${ok}/${prompts.length} independently verified`);
  process.exit(ok === prompts.length ? 0 : 1);
}
