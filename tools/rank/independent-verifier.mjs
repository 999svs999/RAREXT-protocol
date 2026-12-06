#!/usr/bin/env node
/**
 * independent-verifier.mjs — verify RAREXT certificates with a SECOND,
 * SEPARATELY WRITTEN implementation.
 *
 * A certificate is only a protocol if someone other than the issuer can check
 * it. This file deliberately shares NO verification code with
 * apps/web/public/entangled.js: its ledger parser, its answer arithmetic, its
 * operand resolution and its commitment check are written from the certificate
 * spec alone, and its SHA-256 is Node's crypto (not the page's synchronous
 * implementation). The only thing it imports from the shipped page is the
 * GENERATOR — certifiedAnswer — which is the system under test.
 *
 * Checks, per certificate:
 *   shape      — v, op, rows, answer, roots, digests all present and typed
 *   inputRoot  — sha256 over the canonical [name, price] pairs of EVERY row
 *   promptRoot — sha256 over the exact prompt bytes
 *   arithmetic — the answer recomputed from the rows equals the stated answer
 *   binding    — the rows/operands re-derived from the prompt match the cert
 *
 * Then 6 mutations per certificate (answer digit, unused-row price, operation,
 * weights digest, promptRoot, prompt with one extra byte) must ALL be
 * rejected. One false accept fails the run.
 *
 *   node tools/rank/independent-verifier.mjs
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

// The pins, from the certificate spec. A certificate naming any other weights
// or engine is not ours, whatever its arithmetic says.
//
// The pins live in ONE published file (tools/rank/artifact-pins.json), written
// only by scripts/promote-entangled.mjs at promotion time. They used to be a
// constant copied into this file — and the 2026-12-04 context-512 promotion
// repinned the page but not this copy, so this second implementation rejected
// 200/200 GOOD certificates and the "durable" future-frame axis was quietly
// broken. Reading the pin from the published record removes the copy that can
// drift; checking it against the bytes on disk closes the other direction (a
// swapped artifact cannot pass just by being on disk).
const PINS = (() => {
  const file = join(REPO, "tools", "rank", "artifact-pins.json");
  const pins = JSON.parse(readFileSync(file, "utf8"));
  if (pins.kind !== "rarext.artifact-pins.v1") throw new Error(`unexpected pins kind: ${pins.kind}`);
  const bytes = readFileSync(join(REPO, pins.weightsPath));
  const engineBytes = readFileSync(join(REPO, pins.enginePath));
  const onDisk = {
    weights: createHash("sha256").update(bytes).digest("hex"),
    engine: createHash("sha256").update(engineBytes).digest("hex"),
  };
  if (onDisk.weights !== pins.weights) {
    throw new Error(`artifact pins drifted: ${pins.weightsPath} hashes to ${onDisk.weights}, pins say ${pins.weights}`);
  }
  if (onDisk.engine !== pins.engine) {
    throw new Error(`artifact pins drifted: ${pins.enginePath} hashes to ${onDisk.engine}, pins say ${pins.engine}`);
  }
  return { weights: pins.weights, engine: pins.engine };
})();

const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const money = (n) => `$${Math.round(n * 100) / 100}`;
const OPS = new Set(["lookup", "cheapest", "priciest", "diff", "total", "pct"]);

// ---- the independent implementation, from the spec alone -------------------

function ledgerRows(prompt) {
  const rows = [];
  // the first row shares its line with the "rows:" header
  const body = String(prompt).replace(/^\s*rows:\s*/i, "");
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("-")) continue;
    const at = line.lastIndexOf("|$");
    if (at < 0) continue;
    const name = line.slice(1, at).trim();
    const price = Number(line.slice(at + 2));
    if (name && Number.isFinite(price)) rows.push({ name, price });
  }
  return rows;
}

function questionOf(prompt) {
  const body = String(prompt);
  const q = body.lastIndexOf("\nq:");
  if (q < 0) return body;
  // `end` is relative to body.slice(q), which begins at the newline itself
  const end = body.slice(q).toLowerCase().indexOf("\na:");
  return body.slice(q + 3, end < 0 ? undefined : q + end).trim();
}

/** Resolve a name to exactly one row, or null. Strict: exact (case-folded)
 * match, then the article-stripped form, then a unique substring match. */
function resolve(rows, name) {
  const q = String(name).trim().toLowerCase().replace(/[?.!]+$/, "");
  const one = (list) => (list.length === 1 ? list[0] : null);
  let hit = one(rows.filter((r) => r.name.toLowerCase() === q));
  if (hit) return hit;
  hit = one(rows.filter((r) => r.name.toLowerCase() === q.replace(/^(the|a|an)\s+/, "")));
  if (hit) return hit;
  return one(rows.filter((r) => r.name.toLowerCase().includes(q) || q.includes(r.name.toLowerCase())));
}

/** Recompute the answer text from the certificate's own fields. */
function recompute(cert) {
  const rows = cert.rows;
  const one = (name) => {
    const hits = rows.filter((r) => r.name === name);
    return hits.length === 1 ? hits[0] : null;
  };
  switch (cert.op) {
    case "lookup": {
      const r = one(cert.target);
      return r ? `The price is ${money(r.price)} delivered.` : null;
    }
    case "cheapest":
      return `The price is ${money(Math.min(...rows.map((r) => r.price)))} delivered.`;
    case "priciest":
      return `The price is ${money(Math.max(...rows.map((r) => r.price)))} delivered.`;
    case "diff": {
      const a = one(cert.a), b = one(cert.b);
      return a && b ? `${money(Math.abs(a.price - b.price))} more` : null;
    }
    case "total":
      return `The total is ${money(rows.reduce((s, r) => s + r.price, 0))} delivered.`;
    case "pct": {
      const r = one(cert.target);
      if (!r) return null;
      return `The price is ${money(Math.round(r.price * (100 - cert.percent)) / 100)} delivered.`;
    }
    default:
      return null;
  }
}

/** Derive what the certificate SHOULD say from the prompt alone. */
function expectFromPrompt(prompt) {
  const rows = ledgerRows(prompt);
  if (!rows.length) return null;
  const q = questionOf(prompt);
  const lower = q.toLowerCase();

  let hit = /how much more is (?:the )?(.+?) than (?:the )?(.+?)\?*$/i.exec(q);
  if (hit) {
    const a = resolve(rows, hit[1]), b = resolve(rows, hit[2]);
    if (!a || !b || a === b) return null;
    return { op: "diff", rows, a: a.name, b: b.name };
  }
  if (/total of all|sum of all|total for all/i.test(lower)) return { op: "total", rows };
  hit = /after\s+(\d+(?:\.\d+)?)\s*%\s*off/i.exec(q);
  if (hit) {
    const target = resolve(rows, q.replace(/^.*?(?:the|of)\s+/i, "").replace(/\s+after.*$/i, ""))
      ?? (rows.length === 1 ? rows[0] : null);
    if (!target) return null;
    return { op: "pct", rows, target: target.name, percent: Number(hit[1]) };
  }
  if (/cheapest|lowest price|least expensive/i.test(lower)) return { op: "cheapest", rows };
  if (/most expensive|priciest|highest price/i.test(lower)) return { op: "priciest", rows };
  hit = /(?:how much is|what is the price of|what does)\s+(?:the\s+)?(.+?)(?:\s+cost)?\?*$/i.exec(q);
  if (hit) {
    const row = resolve(rows, hit[1]);
    if (!row) return null;
    return { op: "lookup", rows, target: row.name };
  }
  if (/^price\?*$/i.test(lower) && rows.length === 1) return { op: "lookup", rows, target: rows[0].name };
  return null;
}

const hex64 = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);

/** The independent verifier. True only when every check passes. With
 * INDEPENDENT_DEBUG=1 the first failed check is printed (maintenance aid). */
function independentVerify(prompt, cert) {
  const debug = process.env.INDEPENDENT_DEBUG === "1";
  const reject = (why) => { if (debug) console.log(`    reject: ${why}`); return false; };
  if (!cert || cert.v !== 1) return reject("shape: v");
  if (!OPS.has(cert.op)) return reject(`shape: op ${JSON.stringify(cert.op)}`);
  if (!Array.isArray(cert.rows) || cert.rows.length === 0) return reject("shape: rows");
  if (!cert.rows.every((r) => typeof r?.name === "string" && Number.isFinite(r?.price))) return reject("shape: row fields");
  if (typeof cert.answer !== "string") return reject("shape: answer");
  if (cert.weights !== PINS.weights || cert.engine !== PINS.engine) return reject("pins: weights/engine");
  if (!hex64(cert.inputRoot) || !hex64(cert.promptRoot)) return reject("shape: roots");
  if (cert.inputRoot !== sha256(JSON.stringify(cert.rows.map((r) => [r.name, r.price])))) return reject("inputRoot");
  if (cert.promptRoot !== sha256(String(prompt))) return reject("promptRoot");
  const again = recompute(cert);
  if (again !== cert.answer) return reject(`arithmetic: recomputed ${JSON.stringify(again)} vs ${JSON.stringify(cert.answer)}`);
  const want = expectFromPrompt(prompt);
  if (!want) return reject("binding: prompt yielded no expectation");
  const same = JSON.stringify(want.rows.map((r) => [r.name, r.price]))
    === JSON.stringify(cert.rows.map((r) => [r.name, r.price]))
    && want.op === cert.op
    && (want.target ?? null) === (cert.target ?? null)
    && (want.a ?? null) === (cert.a ?? null)
    && (want.b ?? null) === (cert.b ?? null)
    && (want.percent ?? null) === (cert.percent ?? null);
  if (!same) return reject(`binding: want ${JSON.stringify({ op: want.op, target: want.target, a: want.a, b: want.b, percent: want.percent })}`);
  return true;
}

// ---- extended families, also from the spec alone ---------------------------
// Same rule: derive the expectation from the prompt, recompute the answer from
// the certificate's own operands, and compare. Written independently of the
// page's implementation (integer cents, its own formatter, Node crypto).

const EXT = new Set(["mean", "median", "range", "topk", "tax", "convert", "second-min", "second-max", "count-above", "count-below", "count-exact", "three-cheapest-sum", "two-cheapest-sum", "two-priciest-sum", "count-between", "first-last-sum"]);

function extExpect(prompt) {
  const rows = ledgerRows(prompt);
  if (!rows.length) return null;
  const q = questionOf(prompt).toLowerCase();
  if (/after\s+\d+(?:\.\d+)?\s*%\s*off/.test(q)) return null;
  if (/\bsecond\s+(?:cheapest|lowest)\b/.test(q)) {
    if (rows.length < 2) return null;
    return { family: "second-min", rows };
  }
  if (/\bsecond\s+(?:most\s+expensive|priciest|highest)\b/.test(q)) {
    if (rows.length < 2) return null;
    return { family: "second-max", rows };
  }
  let m = /\bhow\s+many\s+items\s+cost\s+more\s+than\s+\$(\d+(?:\.\d+)?)\b/.exec(q);
  if (m) {
    const threshold = Number(m[1]);
    if (!Number.isFinite(threshold) || threshold < 0) return null;
    return { family: "count-above", rows, threshold };
  }
  m = /\bhow\s+many\s+items\s+cost\s+less\s+than\s+\$(\d+(?:\.\d+)?)\b/.exec(q);
  if (m) {
    const threshold = Number(m[1]);
    if (!Number.isFinite(threshold) || threshold < 0) return null;
    return { family: "count-below", rows, threshold };
  }
  m = /\bhow\s+many\s+items\s+cost\s+exactly\s+\$(\d+(?:\.\d+)?)\b/.exec(q);
  if (m) {
    const threshold = Number(m[1]);
    if (!Number.isFinite(threshold) || threshold < 0) return null;
    return { family: "count-exact", rows, threshold };
  }
  m = /\bhow\s+many\s+items\s+cost\s+between\s+\$(\d+(?:\.\d+)?)\s+and\s+\$(\d+(?:\.\d+)?)\b/.exec(q);
  if (m) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi < 0) return null;
    return { family: "count-between", rows, lo, hi };
  }
  if (/\b(?:total|sum)(?:\s+cost)?\s+of\s+the\s+two\s+cheapest\b/.test(q)) {
    if (rows.length < 2) return null;
    return { family: "two-cheapest-sum", rows };
  }
  if (/\b(?:total|sum)\s+of\s+the\s+two\s+(?:most\s+expensive|priciest)\b/.test(q)) {
    if (rows.length < 2) return null;
    return { family: "two-priciest-sum", rows };
  }
  if (/\b(?:total|sum)\s+of\s+the\s+three\s+cheapest\b/.test(q)) {
    if (rows.length < 3) return null;
    return { family: "three-cheapest-sum", rows };
  }
  if (/\b(?:total|sum)\s+of\s+the\s+first\s+and\s+last\b/.test(q)) {
    if (rows.length < 2) return null;
    return { family: "first-last-sum", rows };
  }
  if (/\b(?:average|mean)\b/.test(q)) return { family: "mean", rows };
  if (/\bmedian\b/.test(q)) return { family: "median", rows };
  if (/\b(?:range|spread)\b/.test(q)) return { family: "range", rows };
  m = /\btop\s+(\d+)\b/.exec(q);
  if (m) {
    const k = Number(m[1]);
    if (!Number.isInteger(k) || k < 1 || k > rows.length) return null;
    return { family: "topk", rows, k };
  }
  m = /\b(\d+(?:\.\d+)?)\s*%\s*tax\b/.exec(q);
  if (m) {
    const percent = Number(m[1]);
    if (!Number.isFinite(percent) || percent < 0) return null;
    return { family: "tax", rows, percent };
  }
  m = /\brate(?:\s+of)?\s+(\d+(?:\.\d+)?)/.exec(q);
  if (m) {
    const rate = Number(m[1]);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    return { family: "convert", rows, rate };
  }
  return null;
}

function extRecompute(cert) {
  const cents = cert.rows.map((r) => Math.round(r.price * 100));
  const n = cents.length;
  if (!n) return null;
  const sorted = [...cents].sort((a, b) => a - b);
  const sum = cents.reduce((s, x) => s + x, 0);
  switch (cert.family) {
    case "mean": return `The average is ${money(sum / n / 100)} delivered.`;
    case "median": {
      const mid = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
      return `The median is ${money(mid / 100)} delivered.`;
    }
    case "range": return `The range is ${money((sorted[n - 1] - sorted[0]) / 100)} delivered.`;
    case "topk": {
      if (!Number.isInteger(cert.k) || cert.k < 1 || cert.k > n) return null;
      return `The top ${cert.k} total is ${money(sorted.slice(n - cert.k).reduce((s, x) => s + x, 0) / 100)} delivered.`;
    }
    case "tax": {
      if (!Number.isFinite(cert.percent) || cert.percent < 0) return null;
      const withTax = Math.round((sum * (100 + cert.percent)) / 100);
      return `The total with ${cert.percent}% tax is ${money(withTax / 100)} delivered.`;
    }
    case "convert": {
      if (!Number.isFinite(cert.rate) || cert.rate <= 0) return null;
      return `The converted total is ${money(Math.round(sum * cert.rate) / 100)} delivered.`;
    }
    case "second-min":
      if (n < 2) return null;
      return `The second cheapest is ${money(sorted[1] / 100)} delivered.`;
    case "second-max":
      if (n < 2) return null;
      return `The second most expensive is ${money(sorted[n - 2] / 100)} delivered.`;
    case "count-above": {
      if (!Number.isFinite(cert.threshold) || cert.threshold < 0) return null;
      const c = cents.filter((x) => x > Math.round(cert.threshold * 100)).length;
      return `${c} items cost more than ${money(cert.threshold)}.`;
    }
    case "count-below": {
      if (!Number.isFinite(cert.threshold) || cert.threshold < 0) return null;
      const c = cents.filter((x) => x < Math.round(cert.threshold * 100)).length;
      return `${c} items cost less than ${money(cert.threshold)}.`;
    }
    case "count-exact": {
      if (!Number.isFinite(cert.threshold) || cert.threshold < 0) return null;
      const c = cents.filter((x) => x === Math.round(cert.threshold * 100)).length;
      return `${c} items cost exactly ${money(cert.threshold)}.`;
    }
    case "count-between": {
      if (!Number.isFinite(cert.lo) || !Number.isFinite(cert.hi) || cert.lo < 0 || cert.hi < 0) return null;
      const c = cents.filter((x) => x >= Math.round(cert.lo * 100) && x <= Math.round(cert.hi * 100)).length;
      return `${c} items cost between ${money(cert.lo)} and ${money(cert.hi)}.`;
    }
    case "two-cheapest-sum":
      if (n < 2) return null;
      return `The total of the two cheapest is ${money((sorted[0] + sorted[1]) / 100)} delivered.`;
    case "two-priciest-sum":
      if (n < 2) return null;
      return `The total of the two most expensive is ${money((sorted[n - 1] + sorted[n - 2]) / 100)} delivered.`;
    case "three-cheapest-sum":
      if (n < 3) return null;
      return `The total of the three cheapest is ${money((sorted[0] + sorted[1] + sorted[2]) / 100)} delivered.`;
    case "first-last-sum":
      if (n < 2) return null;
      return `The total of the first and last is ${money((cents[0] + cents[n - 1]) / 100)} delivered.`;
    default: return null;
  }
}

function independentVerifyExtended(prompt, cert) {
  if (!cert || cert.v !== 1 || cert.op !== "ext") return false;
  if (!EXT.has(cert.family)) return false;
  if (!Array.isArray(cert.rows) || cert.rows.length === 0) return false;
  if (!cert.rows.every((r) => typeof r?.name === "string" && Number.isFinite(r?.price))) return false;
  if (typeof cert.answer !== "string") return false;
  if (cert.weights !== PINS.weights || cert.engine !== PINS.engine) return false;
  if (!hex64(cert.inputRoot) || !hex64(cert.promptRoot)) return false;
  if (cert.inputRoot !== sha256(JSON.stringify(cert.rows.map((r) => [r.name, r.price])))) return false;
  if (cert.promptRoot !== sha256(String(prompt))) return false;
  if (extRecompute(cert) !== cert.answer) return false;
  const want = extExpect(prompt);
  return !!want
    && want.family === cert.family
    && JSON.stringify(want.rows.map((r) => [r.name, r.price])) === JSON.stringify(cert.rows.map((r) => [r.name, r.price]))
    && (want.k ?? null) === (cert.k ?? null)
    && (want.percent ?? null) === (cert.percent ?? null)
    && (want.rate ?? null) === (cert.rate ?? null)
    && (want.threshold ?? null) === (cert.threshold ?? null)
    && (want.lo ?? null) === (cert.lo ?? null)
    && (want.hi ?? null) === (cert.hi ?? null);
}

// ---- the run (skipped when imported as a library) ---------------------------
// Other verifiers (e.g. verify-future-best.mjs) import independentVerify to
// prove the protocol holds under a second implementation without duplicating
// the spec. The executable run below only happens when this file is the entry.

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  let failures = 0;
  const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
  const ok = (msg) => console.log(`  [ok] ${msg}`);

  // The generator under test produces the certificates; NOTHING from it is used
  // to check them.
  const gen = await import(pathToFileURL(join(WEB, "entangled.js")).href);

  const tasks = JSON.parse(readFileSync(join(REPO, "tools/rank/tasks.json"), "utf8"));
  const list = Array.isArray(tasks) ? tasks : tasks.tasks;

  console.log("INDEPENDENT VERIFICATION — a second implementation, Node crypto, no shared code");
  const byFamily = new Map();
  let good = 0, bad = 0;
  const certs = [];
  for (const t of list) {
    const cert = gen.certifiedAnswer(t.prompt);
    if (!cert) { bad += 1; fail(`no certificate for ${t.id}`); continue; }
    if (independentVerify(t.prompt, cert.proof)) {
      good += 1;
      const s = byFamily.get(t.family) ?? { n: 0, ok: 0 };
      s.n += 1; s.ok += 1;
      byFamily.set(t.family, s);
    } else {
      bad += 1;
      fail(`independent verifier rejected a good certificate: ${t.id}`);
    }
    certs.push({ prompt: t.prompt, proof: cert.proof, family: t.family });
  }
  for (const [fam, s] of [...byFamily.entries()].sort()) {
    console.log(`  ${fam.padEnd(9)} ${s.ok}/${s.n} verified independently`);
  }
  if (bad === 0) ok(`${good}/${list.length} certificates verified by the independent implementation`);
  if (good === list.length && certs.every((c) => c.proof.inputRoot !== c.proof.promptRoot)) {
    ok("inputRoot and promptRoot are distinct commitments (rows vs prompt bytes)");
  }

  console.log("\nINDEPENDENT MUTATION REJECTION — 6 mutations per certificate");
  let mutations = 0, falseAccepts = 0;
  const mutate = (cert, kind) => {
    const c = structuredClone(cert);
    switch (kind) {
      case "answer-digit": c.answer = c.answer.replace(/\d/, (d) => String((Number(d) + 1) % 10)); break;
      case "unused-row": c.rows[c.rows.length - 1].price += 7; break;
      case "op-swap": c.op = [...OPS].find((o) => o !== c.op); break;
      case "weights-digest": c.weights = "0".repeat(64); break;
      case "prompt-root": c.promptRoot = "0".repeat(64); break;
      case "input-root": c.inputRoot = sha256("tampered"); break;
    }
    return c;
  };
  for (const { prompt, proof } of certs) {
    for (const kind of ["answer-digit", "unused-row", "op-swap", "weights-digest", "prompt-root", "input-root"]) {
      mutations += 1;
      if (independentVerify(prompt, mutate(proof, kind))) falseAccepts += 1;
    }
    if (independentVerify(`${prompt} `, proof)) falseAccepts += 1; // 7th: different prompt bytes
  }
  mutations += certs.length;
  if (falseAccepts !== 0) fail(`${falseAccepts} false accept(s) by the independent verifier`);
  else ok(`${mutations} mutations rejected — 0 false accepts`);

  console.log(
    failures === 0
      ? `\nINDEPENDENT: ${good}/${list.length} verified · ${mutations} mutations rejected · 0 false accepts — the certificate is a protocol, not self-attestation`
      : `\nFAILED: ${failures} check(s)`
  );
  process.exit(failures === 0 ? 0 : 1);
}

export { independentVerify, independentVerifyExtended, expectFromPrompt, recompute, ledgerRows, PINS };
