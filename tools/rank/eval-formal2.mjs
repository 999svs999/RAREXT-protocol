#!/usr/bin/env node
/**
 * eval-formal2.mjs — measure the four additive formal shapes: two-variable
 * integer equations over a box, directed-graph reachability, ISO date
 * intervals, and subset counting.
 *
 * The same contract as eval-formal.mjs: inside the fragment the answer is
 * sound AND complete, and the certificate is checked by TWO independent
 * implementations (the page's verifier and independent-formal2-verifier.mjs).
 * Every gold here is computed by an algorithm DIFFERENT from the page's:
 *
 *   linear2        solve for y by divisibility      (page: double enumeration)
 *   graph          closure + Bellman–Ford distances (page: BFS)
 *   dates          Julian Day Numbers               (page: civil-days)
 *   combinatorics  Pascal's triangle by addition    (page: multiplicative)
 *
 * Four sections per shape: 100 generated cases, mutations rejected, refusals
 * for malformed / out-of-fragment input, and the generator-alone control.
 *
 *   node tools/rank/eval-formal2.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { certifiedFormal2, verifyFormal2Certificate, loadEntangledModel } = m;
const { independentVerifyFormal2 } = await import(pathToFileURL(join(HERE, "independent-formal2-verifier.mjs")).href);

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

let seed = 0x5eed1a2b;
const rnd = () => {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 0x100000000;
};
const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];

// ── independent gold algorithms ─────────────────────────────────────────────

// linear2: solve for one variable, then the other.
const signed = (n) => (n < 0 ? String(n) : `+${n}`);
const coefX = (a) => (a === 1 ? "" : a === -1 ? "-" : String(a));
function goldPairs(a, b, c, lo, hi) {
  const pairs = [];
  if (b !== 0) {
    for (let x = lo; x <= hi; x += 1) {
      const num = c - a * x;
      if (num % b !== 0) continue;
      const y = num / b;
      if (y >= lo && y <= hi) pairs.push([x, y]);
    }
  } else if (a !== 0) {
    if (c % a === 0) {
      const x = c / a;
      if (x >= lo && x <= hi) for (let y = lo; y <= hi; y += 1) pairs.push([x, y]);
    }
  } else if (c === 0) {
    for (let x = lo; x <= hi; x += 1) for (let y = lo; y <= hi; y += 1) pairs.push([x, y]);
  }
  return pairs;
}
const goldLinear2Text = (pairs, lo, hi) => {
  const box = `[${lo}, ${hi}] x [${lo}, ${hi}]`;
  if (!pairs.length) return `No integer pair in ${box} is a solution.`;
  if (pairs.length === (hi - lo + 1) ** 2) return `Every integer pair in ${box} is a solution.`;
  return `(x, y) in {${pairs.map(([x, y]) => `(${x}, ${y})`).join(", ")}}`;
};

// graph: boolean transitive closure + Bellman–Ford shortest distances.
function goldClosure(nodes, arcs, from, to) {
  const reach = new Map(nodes.map((n) => [n, new Set()]));
  for (const [a, b] of arcs) reach.get(a).add(b);
  for (let round = 0; round < nodes.length; round += 1) {
    for (const [a, b] of arcs) for (const n of reach.get(b)) reach.get(a).add(n);
  }
  return reach.get(from).has(to) || from === to;
}
function goldDist(nodes, arcs, from) {
  const dist = new Map(nodes.map((n) => [n, Infinity]));
  dist.set(from, 0);
  for (let round = 0; round < nodes.length - 1; round += 1) {
    for (const [a, b] of arcs) {
      if (dist.get(a) + 1 < dist.get(b)) dist.set(b, dist.get(a) + 1);
    }
  }
  return dist;
}
const goldGraphText = (from, to, yes) => (yes
  ? `Yes, a path from ${from} to ${to} exists.`
  : `No path from ${from} to ${to} exists.`);

// dates: Julian Day Number.
function goldJdn(y, mo, d) {
  const a = Math.floor((14 - mo) / 12);
  const yy = y + 4800 - a;
  const mm = mo + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4)
    - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
const pad = (n, w) => String(n).padStart(w, "0");
const iso = (y, mo, d) => `${pad(y, 4)}-${pad(mo, 2)}-${pad(d, 2)}`;
const goldDatesText = (days) => `The two dates are ${days} day${days === 1 ? "" : "s"} apart.`;

// combinatorics: Pascal's triangle by addition.
function goldPascal(n, k) {
  if (k < 0 || k > n) return 0;
  const row = [1];
  for (let i = 1; i <= n; i += 1) {
    const next = [1];
    for (let j = 1; j < row.length; j += 1) next.push(row[j - 1] + row[j]);
    next.push(1);
    row.splice(0, row.length, ...next);
  }
  return row[k];
}
const goldCombText = (count, k) => `There ${count === 1 ? "is" : "are"} ${count} subset${count === 1 ? "" : "s"} of size ${k}.`;

let totalCases = 0;
let totalGood = 0;
let totalMutations = 0;
let totalRefusals = 0;
let totalNeuralExact = 0;

// ── 1. linear2 ──────────────────────────────────────────────────────────────
console.log("TWO-VARIABLE INTEGER EQUATIONS — 100 equations over declared integer boxes");
const lin2Cases = [];
for (let i = 0; i < 100; i += 1) {
  const lo = i % 7 === 0 ? 0 : ri(-8, 0);
  const hi = i % 11 === 0 ? 0 : ri(Math.max(lo + 1, 1), 10);
  let a, b, c;
  const form = i % 10;
  if (form === 0) {
    // Degenerate: 0x + 0y = c — every pair when c = 0, none otherwise.
    a = 0; b = 0; c = i % 20 === 0 ? 0 : ri(1, 5);
  } else if (form === 1) {
    // y is free: a x = c.
    b = 0; a = pick([-3, -2, 2, 3]); c = a * ri(lo, hi) + (i % 3 === 0 ? 1 : 0);
  } else if (form === 2) {
    // x is free: b y = c.
    a = 0; b = pick([-4, -2, 2, 4]); c = b * ri(lo, hi) + (i % 3 === 0 ? 1 : 0);
  } else {
    a = ri(-6, 6); b = pick([-5, -4, -3, -2, -1, 1, 2, 3, 4, 5]); c = ri(-40, 40);
  }
  const eq = `${coefX(a)}x${signed(b)}y=${c}`;
  const pairs = goldPairs(a, b, c, lo, hi);
  lin2Cases.push({
    prompt: `eq: ${eq}\nq: solve for integer x and y in [${lo}, ${hi}]\na: `,
    gold: goldLinear2Text(pairs, lo, hi),
    pairs, a, b, c, lo, hi, eq,
  });
}

let lin2Good = 0;
const lin2Certs = [];
for (const c of lin2Cases) {
  totalCases += 1;
  const cert = certifiedFormal2(c.prompt);
  if (!cert) { fail(`linear2: no certificate for ${c.eq} on [${c.lo},${c.hi}]`); continue; }
  const good = cert.text === c.gold
    && cert.proof.op === "linear2" && cert.proof.kind === "linear2"
    && JSON.stringify(cert.proof.solutions) === JSON.stringify(c.pairs)
    && verifyFormal2Certificate(c.prompt, cert.proof)
    && independentVerifyFormal2(c.prompt, cert.proof);
  if (!good) { fail(`linear2: wrong/unverified ${c.eq} on [${c.lo},${c.hi}] → ${cert.text}`); continue; }
  lin2Good += 1;
  lin2Certs.push({ c, cert });
}
totalGood += lin2Good;
if (lin2Good === lin2Cases.length) ok(`${lin2Good}/${lin2Cases.length} two-variable answers certified-correct and independently verified (solved for y by divisibility)`);

// ── 2. graph reachability ───────────────────────────────────────────────────
console.log("\nDIRECTED GRAPH REACHABILITY — 100 graphs, witness-path certificates");
const graphCases = [];
for (let i = 0; i < 100; i += 1) {
  const n = i % 10 === 0 ? 2 : i % 9 === 0 ? ri(8, 12) : ri(2, 7);
  const names = Array.from({ length: n }, (_, j) => String.fromCharCode(65 + j));
  const lines = [];
  const arcSet = new Set();
  const add = (a, b, directed) => {
    lines.push(directed ? `${a}->${b}` : `${a}-${b}`);
    arcSet.add(`${a}\u0000${b}`);
    if (!directed) arcSet.add(`${b}\u0000${a}`);
  };
  // A spanning structure so most pairs are connected, then extra edges.
  for (let j = 1; j < n; j += 1) {
    const parent = names[ri(0, j - 1)];
    const child = names[j];
    const forward = rnd() < 0.5;
    const fromNode = forward ? parent : child;
    const toNode = forward ? child : parent;
    if (i % 4 === 0) add(fromNode, toNode, true);
    else if (i % 4 === 1) add(fromNode, toNode, false);
    else add(fromNode, toNode, rnd() < 0.4);
  }
  const extra = ri(0, n * 2);
  for (let j = 0; j < extra; j += 1) {
    const a = pick(names);
    const b = pick(names);
    if (a === b) continue;
    add(a, b, rnd() < 0.45);
  }
  // An isolated component now and then: an unreachable pair must be answered.
  if (i % 6 === 0 && n >= 4) {
    lines.push(`${names[n - 1]}->${names[n - 2]}`);
    arcSet.add(`${names[n - 1]}\u0000${names[n - 2]}`);
  }
  const from = i % 5 === 0 ? names[0] : pick(names);
  const to = i % 5 === 0 ? names[n - 1] : pick(names);
  const arcs = [...arcSet].map((e) => e.split("\u0000"));
  // Rebuild the arc set from the exact lines (dedupe of duplicate lines).
  const exactArcs = new Set();
  for (const line of new Set(lines)) {
    const dir = /^([A-Za-z])->([A-Za-z])$/.exec(line);
    const und = /^([A-Za-z])-([A-Za-z])$/.exec(line);
    if (dir) exactArcs.add(`${dir[1]}\u0000${dir[2]}`);
    if (und) {
      exactArcs.add(`${und[1]}\u0000${und[2]}`);
      exactArcs.add(`${und[2]}\u0000${und[1]}`);
    }
  }
  const goldArcs = [...exactArcs].map((e) => e.split("\u0000"));
  void arcs;
  const yes = goldClosure(names, goldArcs, from, to);
  graphCases.push({
    prompt: `graph: ${lines.join("\n")}\nq: is there a path from ${from} to ${to}?\na: `,
    gold: goldGraphText(from, to, yes),
    names, arcs: goldArcs, from, to, yes,
    lines: lines.join("\n"),
  });
}

let graphGood = 0;
const graphCerts = [];
for (const c of graphCases) {
  totalCases += 1;
  const cert = certifiedFormal2(c.prompt);
  if (!cert) { fail(`graph: no certificate for ${c.lines.replace(/\n/g, " / ")} (${c.from}→${c.to})`); continue; }
  const proof = cert.proof;
  // The witness must be a real shortest path, checked with Bellman–Ford.
  const dist = goldDist(c.names, c.arcs, c.from);
  const edgeSet = new Set(c.arcs.map(([a, b]) => `${a}\u0000${b}`));
  let witnessOk = true;
  if (c.yes) {
    if (proof.path[0] !== c.from || proof.path[proof.path.length - 1] !== c.to) witnessOk = false;
    if (proof.path.length !== dist.get(c.to) + 1) witnessOk = false;
    for (let i = 0; i + 1 < proof.path.length; i += 1) {
      if (!edgeSet.has(`${proof.path[i]}\u0000${proof.path[i + 1]}`)) witnessOk = false;
    }
    if (new Set(proof.path).size !== proof.path.length) witnessOk = false;
  } else if (proof.path.length !== 0 || proof.reachable !== false) {
    witnessOk = false;
  }
  const good = cert.text === c.gold && witnessOk
    && proof.op === "graph"
    && proof.reachable === c.yes
    && verifyFormal2Certificate(c.prompt, proof)
    && independentVerifyFormal2(c.prompt, proof);
  if (!good) { fail(`graph: wrong/unverified ${c.from}→${c.to} (want ${c.gold})`); continue; }
  graphGood += 1;
  graphCerts.push({ c, cert });
}
totalGood += graphGood;
if (graphGood === graphCases.length) ok(`${graphGood}/${graphCases.length} reachability answers certified-correct, witnesses a real shortest path, independently verified (closure + Bellman–Ford)`);

// ── 3. ISO date intervals ───────────────────────────────────────────────────
console.log("\nISO DATE INTERVALS — 100 date pairs, day-count certificates");
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dim = (y, mo) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
const dateCases = [];
for (let i = 0; i < 100; i += 1) {
  const form = i % 10;
  let y1, m1, d1, y2, m2, d2;
  if (form === 0) {
    // Leap-day pairs, including the 1900/2000 century rule.
    const year = i % 20 === 0 ? 2000 : pick([1904, 1996, 2024, 2104]);
    y1 = year; m1 = 2; d1 = 28; y2 = year; m2 = 3; d2 = 1;
  } else if (form === 1) {
    // Same date: zero days apart.
    y1 = ri(1900, 2100); m1 = ri(1, 12); d1 = ri(1, dim(y1, m1));
    y2 = y1; m2 = m1; d2 = d1;
  } else if (form === 2) {
    // Reversed order: the distance is symmetric.
    y1 = ri(1900, 2100); m1 = ri(1, 12); d1 = ri(1, dim(y1, m1));
    y2 = ri(1900, 2100); m2 = ri(1, 12); d2 = ri(1, dim(y2, m2));
    [y1, y2] = [y2, y1]; [m1, m2] = [m2, m1]; [d1, d2] = [d2, d1];
  } else if (form === 3) {
    // Cross-year with a fixed day.
    y1 = ri(1900, 2090); m1 = 12; d1 = 31;
    y2 = y1 + ri(1, 5); m2 = 1; d2 = 1;
  } else {
    y1 = ri(1700, 2200); m1 = ri(1, 12); d1 = ri(1, dim(y1, m1));
    y2 = y1 + ri(0, 3); m2 = ri(1, 12); d2 = ri(1, dim(y2, m2));
  }
  const from = iso(y1, m1, d1);
  const to = iso(y2, m2, d2);
  const days = Math.abs(goldJdn(y1, m1, d1) - goldJdn(y2, m2, d2));
  dateCases.push({
    prompt: `dates: ${from}..${to}\nq: how many days are between the two dates?\na: `,
    gold: goldDatesText(days),
    from, to, days,
  });
}

let dateGood = 0;
const dateCerts = [];
for (const c of dateCases) {
  totalCases += 1;
  const cert = certifiedFormal2(c.prompt);
  if (!cert) { fail(`dates: no certificate for ${c.from}..${c.to}`); continue; }
  const good = cert.text === c.gold && cert.proof.op === "dates"
    && cert.proof.days === c.days
    && verifyFormal2Certificate(c.prompt, cert.proof)
    && independentVerifyFormal2(c.prompt, cert.proof);
  if (!good) { fail(`dates: wrong/unverified ${c.from}..${c.to} → ${cert.text}`); continue; }
  dateGood += 1;
  dateCerts.push({ c, cert });
}
totalGood += dateGood;
if (dateGood === dateCases.length) ok(`${dateGood}/${dateCases.length} date intervals certified-correct and independently verified (Julian Day Numbers)`);

// ── 4. subset counting ──────────────────────────────────────────────────────
console.log("\nSUBSET COUNTING — 100 finite sets, k-subset certificates");
const combCases = [];
for (let i = 0; i < 100; i += 1) {
  const n = i % 10 === 0 ? ri(30, 50) : ri(1, 12);
  const k = i % 7 === 0 ? ri(n + 1, n + 3) : ri(0, n + 1);
  const elements = Array.from({ length: n }, (_, j) => (n <= 26 ? String.fromCharCode(97 + j) : `e${j}`));
  const count = goldPascal(n, k);
  combCases.push({
    prompt: `set: ${elements.join(",")}\nq: how many subsets of size ${k}?\na: `,
    gold: goldCombText(count, k),
    elements, k, count,
  });
}

let combGood = 0;
const combCerts = [];
for (const c of combCases) {
  totalCases += 1;
  const cert = certifiedFormal2(c.prompt);
  if (!cert) { fail(`combinatorics: no certificate for n=${c.elements.length} k=${c.k}`); continue; }
  const good = cert.text === c.gold && cert.proof.op === "combinatorics"
    && cert.proof.count === c.count
    && verifyFormal2Certificate(c.prompt, cert.proof)
    && independentVerifyFormal2(c.prompt, cert.proof);
  if (!good) { fail(`combinatorics: wrong/unverified n=${c.elements.length} k=${c.k} → ${cert.text}`); continue; }
  combGood += 1;
  combCerts.push({ c, cert });
}
totalGood += combGood;
if (combGood === combCases.length) ok(`${combGood}/${combCases.length} counting answers certified-correct and independently verified (Pascal's triangle)`);

// ── 5. mutations ────────────────────────────────────────────────────────────
console.log("\nMUTATIONS — operands, witnesses, solutions, kinds, roots, prompt byte");
let accepted = 0;
const mutCount = { n: 0 };
const tryMut = (prompt, proof) => {
  mutCount.n += 1;
  if (verifyFormal2Certificate(prompt, proof)) accepted += 1;
  if (independentVerifyFormal2(prompt, proof)) accepted += 1;
};
const swapKind = (x) => { x.op = x.kind = x.op === "linear2" ? "dates" : "linear2"; return x; };

for (const { c, cert } of lin2Certs) {
  const p = c.prompt;
  const base = cert.proof;
  {
    const x = structuredClone(base);
    x.solutions = [...x.solutions, [9999, 9999]];
    tryMut(p, x);
  }
  { const x = structuredClone(base); x.a = x.a + 1; tryMut(p, x); }
  { const x = structuredClone(base); x.b = x.b + 1; tryMut(p, x); }
  { const x = structuredClone(base); x.c = x.c + 1; tryMut(p, x); }
  { const x = structuredClone(base); x.lo = x.lo - 1; tryMut(p, x); }
  { const x = structuredClone(base); x.hi = x.hi + 1; tryMut(p, x); }
  { const x = structuredClone(base); x.eq = `${x.eq}+0`; tryMut(p, x); }
  { const x = swapKind(structuredClone(base)); tryMut(p, x); }
  { const x = structuredClone(base); x.qa = 1; tryMut(p, x); }
  { const x = structuredClone(base); x.inputRoot = "0".repeat(64); tryMut(p, x); }
  { const x = structuredClone(base); x.promptRoot = "0".repeat(64); tryMut(p, x); }
  tryMut(`${p} `, base);
}

for (const { c, cert } of graphCerts) {
  const p = c.prompt;
  const base = cert.proof;
  {
    const x = structuredClone(base);
    x.path = [...x.path, x.to];
    tryMut(p, x);
  }
  {
    const x = structuredClone(base);
    x.reachable = !x.reachable;
    x.path = [];
    tryMut(p, x);
  }
  {
    const x = structuredClone(base);
    const e = x.edges[x.edges.length - 1];
    const flipped = [e[1], e[0]];
    if (!x.edges.some((q) => q[0] === flipped[0] && q[1] === flipped[1])) x.edges[x.edges.length - 1] = flipped;
    else x.edges.pop();
    tryMut(p, x);
  }
  { const x = structuredClone(base); x.from = x.nodes.find((n) => n !== x.from); tryMut(p, x); }
  { const x = structuredClone(base); x.to = x.nodes.find((n) => n !== x.to); tryMut(p, x); }
  { const x = structuredClone(base); x.nodes = x.nodes.slice(0, -1); tryMut(p, x); }
  { const x = structuredClone(base); x.graph = `${x.graph}\nA->Z`; tryMut(p, x); }
  { const x = swapKind(structuredClone(base)); tryMut(p, x); }
  { const x = structuredClone(base); x.lo = 0; tryMut(p, x); }
  { const x = structuredClone(base); x.inputRoot = "0".repeat(64); tryMut(p, x); }
  { const x = structuredClone(base); x.promptRoot = "0".repeat(64); tryMut(p, x); }
  tryMut(`${p} `, base);
}

for (const { c, cert } of dateCerts) {
  const p = c.prompt;
  const base = cert.proof;
  { const x = structuredClone(base); x.days = x.days + 1; tryMut(p, x); }
  {
    const x = structuredClone(base);
    x.from = x.from === c.from ? "2024-02-29" : x.from;
    if (x.from !== c.from) tryMut(p, x);
    const y = structuredClone(base);
    y.to = y.to === c.to ? "2024-02-29" : y.to;
    if (y.to !== c.to) tryMut(p, y);
  }
  {
    const x = structuredClone(base);
    const [y, mo, d] = x.from.split("-").map(Number);
    x.from = iso(y + 1, mo, d);
    tryMut(p, x);
  }
  { const x = swapKind(structuredClone(base)); tryMut(p, x); }
  { const x = structuredClone(base); x.k = 1; tryMut(p, x); }
  { const x = structuredClone(base); x.inputRoot = "0".repeat(64); tryMut(p, x); }
  { const x = structuredClone(base); x.promptRoot = "0".repeat(64); tryMut(p, x); }
  tryMut(`${p} `, base);
}

for (const { c, cert } of combCerts) {
  const p = c.prompt;
  const base = cert.proof;
  { const x = structuredClone(base); x.count = x.count + 1; tryMut(p, x); }
  { const x = structuredClone(base); x.k = x.k + 1; tryMut(p, x); }
  { const x = structuredClone(base); x.elements = x.elements.slice(0, -1); tryMut(p, x); }
  {
    const x = structuredClone(base);
    x.elements = [...x.elements, "zzz"].sort();
    tryMut(p, x);
  }
  {
    const x = structuredClone(base);
    x.elements = [...x.elements].reverse();
    if (JSON.stringify(x.elements) === JSON.stringify(base.elements)) x.elements = ["zz", ...x.elements.slice(1)];
    tryMut(p, x);
  }
  { const x = swapKind(structuredClone(base)); tryMut(p, x); }
  { const x = structuredClone(base); x.days = 1; tryMut(p, x); }
  { const x = structuredClone(base); x.inputRoot = "0".repeat(64); tryMut(p, x); }
  { const x = structuredClone(base); x.promptRoot = "0".repeat(64); tryMut(p, x); }
  tryMut(`${p} `, base);
}

totalMutations += mutCount.n;
if (accepted !== 0) fail(`${accepted} mutated certificate(s) accepted`);
else ok(`${mutCount.n} mutations rejected by BOTH verifiers — 0 false accepts`);

// ── 6. refusals — outside the grammar means refused, never guessed ──────────
console.log("\nREFUSALS — malformed and out-of-fragment inputs");
const refusedPrompts = [
  // linear2
  "eq: 2x+3y+z=4\nq: solve for integer x and y in [0, 5]\na: ",
  "eq: 2x+3y=4\nq: solve for integer x in [0, 5]\na: ",
  "eq: 2x+3=4\nq: solve for integer x and y in [0, 5]\na: ",
  "eq: 2x+3y=4\nq: solve for integer x and y in [0, 501]\na: ",
  "eq: 1001x+y=4\nq: solve for integer x and y in [0, 5]\na: ",
  "eq: 2x+3y=4\nq: solve for integer x and y in [5, 0]\na: ",
  "eq: 2x+3y=4\nq: solve for integer x and y in [0, 5]\nq: what is the total?\na: ",
  // graph
  "graph:\nq: is there a path from A to D?\na: ",
  "graph: A-B-C\nq: is there a path from A to C?\na: ",
  "graph: A-B\nB-C\nq: is there a path from A to Z?\na: ",
  "graph: A-B\nB-C\nq: is there a path from A to C\na: ",
  "graph: 1A-B\nq: is there a path from 1A to B?\na: ",
  // dates
  "dates: 2026-02-30..2026-03-01\nq: how many days are between the two dates?\na: ",
  "dates: 2025-02-29..2026-03-01\nq: how many days are between the two dates?\na: ",
  "dates: 2026-13-01..2026-03-01\nq: how many days are between the two dates?\na: ",
  "dates: 2026/01/01..2026/01/31\nq: how many days are between the two dates?\na: ",
  "dates: 2026-01-01..2026-01-31\nq: what weekday is the first date?\na: ",
  "dates: 0000-01-01..2026-01-31\nq: how many days are between the two dates?\na: ",
  // combinatorics
  "set: a,a,b\nq: how many subsets of size 1?\na: ",
  "set: a,b,c\nq: how many subsets of size -1?\na: ",
  "set: a,b,c\nq: how many subsets of size 2.5?\na: ",
  "set: a-hyphen,b\nq: how many subsets of size 1?\na: ",
  "set: \nq: how many subsets of size 1?\na: ",
  `set: ${Array.from({ length: 51 }, (_, i) => `e${i}`).join(",")}\nq: how many subsets of size 2?\na: `,
];
let refused = 0;
for (const p of refusedPrompts) {
  if (certifiedFormal2(p) === null) refused += 1;
  else fail(`accepted out-of-fragment input: ${JSON.stringify(p.slice(0, 70))}`);
}
totalRefusals = refused;
if (refused === refusedPrompts.length) ok(`${refused}/${refusedPrompts.length} malformed or out-of-fragment inputs refused`);

// ── 7. generator-alone control ──────────────────────────────────────────────
const NO_NEURAL = process.argv.includes("--no-neural");
let neuralLine = "neural control skipped (--no-neural)";
if (!NO_NEURAL) {
  console.log("\nGENERATOR-ALONE CONTROL — the neural model on the same prompts, free decoding");
  const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
  const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
  const { engine, model } = await loadEntangledModel({ engineSource, weightsBytes });
  const samples = [
    ...lin2Cases.slice(0, 25),
    ...graphCases.slice(0, 25),
    ...dateCases.slice(0, 25),
    ...combCases.slice(0, 25),
  ];
  let neuralExact = 0;
  const neuralSamples = [];
  for (const c of samples) {
    const got = engine.run(model, { prompt: c.prompt, steps: 32, temperature: 0 }).text;
    if (got === c.gold) neuralExact += 1;
    else if (neuralSamples.length < 4) neuralSamples.push(got.slice(0, 60));
  }
  totalNeuralExact = neuralExact;
  console.log(`  neural alone: ${neuralExact}/${samples.length} exact`);
  for (const g of neuralSamples) console.log(`    e.g. ${JSON.stringify(g)}`);
  neuralLine = `${neuralExact}/${samples.length} neural alone → ${totalGood}/${totalCases} certified`;
  ok(`formal2 layer lifts this class ${neuralExact}/${samples.length} → ${totalGood}/${totalCases} with 0 silent errors`);
}

console.log(
  failures === 0
    ? `\nFORMAL2: ${lin2Good}/${lin2Cases.length} two-vars · ${graphGood}/${graphCases.length} graph reachability · ${dateGood}/${dateCases.length} date intervals · ${combGood}/${combCases.length} subset counting · ${refused} refusals · ${mutCount.n} mutations rejected (both verifiers) · ${neuralLine} · 0 false accepts — sound inside the fragment, refusing outside`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
