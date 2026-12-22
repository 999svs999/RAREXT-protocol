#!/usr/bin/env node
/**
 * independent-multihop-verifier.mjs — verify COMPOSITION certificates with a
 * second, separately written implementation.
 *
 * The existing independent verifier (independent-verifier.mjs) covers the FLAT
 * families. Composition — the certified multi-hop chain — was verified only by
 * the page's own verifier, so the "the certificate is a protocol, not
 * self-attestation" claim did not yet cover RAREXT's strongest capability.
 * This file closes that gap.
 *
 * The rule is the same as the flat verifier and is enforced here literally:
 * this file shares NO verification code with apps/web/public/entangled.js. Its
 * ledger parser, its question parser, its plan derivation, its base arithmetic
 * and its hop arithmetic are written from the certificate SPEC alone, and its
 * SHA-256 is Node's crypto. The only thing imported from the shipped page is
 * the GENERATOR — the thing under test.
 *
 * Checks, per composition certificate:
 *   shape      — v, op, plan, rows, answer, roots, digests present and typed
 *   pins       — the certificate names the published weights and engine
 *   inputRoot  — sha256 over the canonical [name, price] pairs of EVERY row
 *   promptRoot — sha256 over the exact prompt bytes
 *   grammar    — the plan is a legal chain: 2–4 hops, a legal base, a legal
 *                tail with at most two discounts, one tax, one rate
 *   operands   — the certificate carries EXACTLY the operands the plan names
 *                (`percent` always, `extra` iff two discount hops, `tax` iff
 *                one tax hop, `rate` iff one rate hop)
 *   arithmetic — the chain recomputed from the certificate's OWN operands, in
 *                integer cents, equals the stated answer
 *   binding    — the plan and operands re-derived from the PROMPT ALONE match
 *                the certificate (so a proof cannot name a chain the question
 *                did not ask for, nor reorder one)
 *
 * Then, for every certificate, mutations must ALL be rejected: a changed
 * answer, a changed operand, a swapped hop pair, a dropped tail hop, a
 * rebased plan, a renamed target, a changed row price, a changed k, a changed
 * rate, a changed digest, a doctored root, and a prompt with one extra byte.
 *
 *   node tools/rank/independent-multihop-verifier.mjs
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { compositionTasks, compositionExtensionTasks, COMPOSITION_PLAN_COUNT, COMPOSITION_EXTENSION_PLAN_COUNT } from "./composition-tasks.mjs";
import { PINS } from "./independent-verifier.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const hex64 = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);

// ---- the independent implementation, written from the spec alone ------------

/** Parse the ledger rows out of a prompt. The first row shares the header line. */
function rowsOf(prompt) {
  const out = [];
  const body = String(prompt).replace(/^\s*rows:\s*/i, "");
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("-")) continue;
    const at = line.lastIndexOf("|$");
    if (at < 0) continue;
    const name = line.slice(1, at).trim();
    const price = Number(line.slice(at + 2));
    if (name && Number.isFinite(price)) out.push({ name, price });
  }
  return out;
}

/** The question text between "\nq:" and "\na:". The trailing question mark is
 *  punctuation, not part of the question — but any OTHER trailing word is
 *  ("… next week"), and it must make the prompt refuse rather than match. */
function questionOf(prompt) {
  const body = String(prompt);
  const at = body.lastIndexOf("\nq:");
  if (at < 0) return "";
  const end = body.slice(at).toLowerCase().indexOf("\na:");
  return body.slice(at + 3, end < 0 ? undefined : at + end).trim().replace(/[?.!]+$/, "").trim();
}

/** Resolve a name to EXACTLY one row (case-folded). No substring matching:
 *  "aa" is not "a", and a duplicate name is ambiguous, not a guess. */
function exactRow(rows, name) {
  const want = String(name ?? "").trim().replace(/^the\s+/i, "").toLowerCase();
  if (!want) return null;
  const hits = rows.filter((r) => r.name.toLowerCase() === want);
  return hits.length === 1 ? hits[0] : null;
}

/** The base hop, in integer cents. */
function baseCents(plan, cert) {
  const cents = cert.rows.map((r) => Math.round(r.price * 100));
  const sorted = [...cents].sort((a, b) => a - b);
  const sum = cents.reduce((s, x) => s + x, 0);
  switch (plan) {
    case "cheapest": return sorted[0];
    case "priciest": return sorted[cents.length - 1];
    case "total": return sum;
    case "diff": {
      const a = exactRow(cert.rows, cert.a);
      const b = exactRow(cert.rows, cert.b);
      if (!a || !b || a === b) return null;
      return Math.abs(Math.round(a.price * 100) - Math.round(b.price * 100));
    }
    case "second-min": return sorted.length < 2 ? null : sorted[1];
    case "second-max": return sorted.length < 2 ? null : sorted[cents.length - 2];
    case "mean": return Math.round(sum / cents.length);
    case "median": {
      const n = cents.length;
      if (!n) return null;
      const mid = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
      return Math.round(mid);
    }
    case "topk": {
      if (!Number.isInteger(cert.k) || cert.k < 1 || cert.k > cents.length) return null;
      return sorted.slice(cents.length - cert.k).reduce((s, x) => s + x, 0);
    }
    case "two-cheapest": return sorted.length < 2 ? null : sorted[0] + sorted[1];
    case "two-cheapest-mean": return sorted.length < 2 ? null : Math.round((sorted[0] + sorted[1]) / 2);
    case "two-priciest": return sorted.length < 2 ? null : sorted[sorted.length - 1] + sorted[sorted.length - 2];
    case "three-cheapest": return sorted.length < 3 ? null : sorted[0] + sorted[1] + sorted[2];
    case "first-last": return cents.length < 2 ? null : cents[0] + cents[cents.length - 1];
    case "range": return cents.length < 2 ? null : sorted[sorted.length - 1] - sorted[0];
    case "third-min": return sorted.length < 3 ? null : sorted[2];
    case "four-cheapest": return sorted.length < 4 ? null : sorted[0] + sorted[1] + sorted[2] + sorted[3];
    case "three-priciest": return sorted.length < 3 ? null : sorted[sorted.length - 1] + sorted[sorted.length - 2] + sorted[sorted.length - 3];
    case "min-max": return sorted.length < 2 ? null : sorted[0] + sorted[sorted.length - 1];
    case "name": {
      const row = exactRow(cert.rows, cert.a);
      return row ? Math.round(row.price * 100) : null;
    }
    default: return null;
  }
}

/** Walk the plan in order, rounding to the cent at every hop, in CENTS. */
function walkCents(cert) {
  let value = baseCents(cert.plan[0], cert);
  if (value === null) return null;
  let discounts = 0;
  let hops = 0;
  for (let i = 1; i < cert.plan.length; i += 1) {
    const hop = cert.plan[i];
    if (hop === "pct") {
      const rate = discounts === 0 ? cert.percent : (discounts === 1 ? cert.extra : null);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) return null;
      value = Math.round((value * (100 - rate)) / 100);
      discounts += 1;
    } else if (hop === "tax") {
      if (!Number.isFinite(cert.tax) || cert.tax < 0) return null;
      value = Math.round((value * (100 + cert.tax)) / 100);
    } else if (hop === "rate") {
      if (!Number.isFinite(cert.rate) || cert.rate <= 0) return null;
      value = Math.round(value * cert.rate);
    } else {
      return null;
    }
    hops += 1;
  }
  // A composition is a base plus at least ONE tail hop. (The earlier rule
  // demanded a discount, which made a tax-only or rate-only tail impossible;
  // the new breadth-base tails — "the average with 8% tax" — need one.)
  if (hops < 1) return null;
  return value;
}

const money = (cents) => `$${cents / 100}`;

const BASES = new Set(["cheapest", "priciest", "total", "diff", "second-min", "second-max",
  "mean", "median", "topk", "two-cheapest", "two-cheapest-mean", "two-priciest", "three-cheapest", "first-last", "range", "name",
  "third-min", "four-cheapest", "three-priciest", "min-max"]);
const TAILS = new Set(["pct", "tax", "rate"]);

/**
 * The tail grammar, written out as whole-tail patterns anchored at BOTH ends.
 * Each entry is (hops, operand layout, regex). The regex matches the ENTIRE
 * tail, so a prompt with trailing words ("… next week") matches nothing and
 * refuses — the same boundary the page enforces, reached by a different route.
 */
const TAIL_PATTERNS = [
  { hops: ["pct", "tax", "pct", "rate"], fields: { percent: 1, tax: 2, extra: 3, rate: 4 }, re: /^after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\s+at a rate of\s+(\d+(?:\.\d+)?)$/i },
  { hops: ["pct", "tax", "pct"], fields: { percent: 1, tax: 2, extra: 3 }, re: /^after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off$/i },
  { hops: ["pct", "pct", "tax"], fields: { percent: 1, extra: 2, tax: 3 }, re: /^after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax$/i },
  { hops: ["pct", "tax"], fields: { percent: 1, tax: 2 }, re: /^after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax$/i },
  { hops: ["pct", "rate"], fields: { percent: 1, rate: 2 }, re: /^after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+at a rate of\s+(\d+(?:\.\d+)?)$/i },
  { hops: ["pct", "pct"], fields: { percent: 1, extra: 2 }, re: /^after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off$/i },
  { hops: ["tax", "pct"], fields: { tax: 1, percent: 2 }, re: /^with\s+(\d+(?:\.\d+)?)\s*%\s*tax\s+then\s+(\d+(?:\.\d+)?)\s*%\s*off$/i },
  { hops: ["rate", "pct"], fields: { rate: 1, percent: 2 }, re: /^at a rate of\s+(\d+(?:\.\d+)?)\s+then\s+(\d+(?:\.\d+)?)\s*%\s*off$/i },
  { hops: ["pct"], fields: { percent: 1 }, re: /^after\s+(\d+(?:\.\d+)?)\s*%\s*off$/i },
  { hops: ["tax"], fields: { tax: 1 }, re: /^with\s+(\d+(?:\.\d+)?)\s*%\s*tax$/i },
  { hops: ["rate"], fields: { rate: 1 }, re: /^at a rate of\s+(\d+(?:\.\d+)?)$/i },
];

/** Split "<base phrase> <tail>" using the tail patterns. The base is the
 *  shortest prefix whose remainder matches a whole tail, so the tail is
 *  anchored at the end and trailing words cannot be swallowed. */
function splitBaseAndTail(text) {
  for (const t of TAIL_PATTERNS) {
    // the tail pattern, with a lazy base prefix in front of it. The tail's own
    // anchors are stripped — it is anchored by the combined pattern instead.
    const src = t.re.source.replace(/^\^/, "").replace(/\$$/, "");
    const m = new RegExp(`^(.*?)\\s+${src}$`, "i").exec(text);
    if (!m) continue;
    const base = m[1].trim();
    if (!base) continue;
    const operands = { percent: null, extra: null, tax: null, rate: null };
    // group 1 is the base prefix, so the tail's own groups start at 2
    for (const [field, group] of Object.entries(t.fields)) operands[field] = Number(m[group + 1]);
    return { base, hops: t.hops, ...operands };
  }
  return null;
}

/** The base kinds, most specific first: "total of the two cheapest" must be
 *  tried before "total", and "second cheapest" before "cheapest". */
const BASE_PATTERNS = [
  [/^total of the two cheapest$/, "two-cheapest", 2],
  [/^total of the two most expensive$/, "two-priciest", 2],
  [/^total of the three cheapest$/, "three-cheapest", 3],
  [/^total of the four cheapest$/, "four-cheapest", 4],
  [/^total of the three most expensive$/, "three-priciest", 3],
  [/^total of the cheapest and the most expensive$/, "min-max", 2],
  [/^total of the first and last$/, "first-last", 2],
  [/^top\s+(\d+)\s+total$/, "topk", null],
  [/^second cheapest$/, "second-min", 2],
  [/^third cheapest$/, "third-min", 3],
  [/^second most expensive$/, "second-max", 2],
  [/^(?:average|mean) of the two cheapest$/, "two-cheapest-mean", 2],
  [/^(?:average|mean)$/, "mean", null],
  [/^median$/, "median", null],
  [/^range$/, "range", 2],
  [/^cheapest$/, "cheapest", null],
  [/^priciest$/, "priciest", null],
  [/^total$/, "total", null],
];

/**
 * Derive the plan and operands from the PROMPT ALONE. Written independently of
 * the page's parser: it reads the question's shape, not the page's regexes.
 * Returns null when the prompt names no legal plan.
 */
function planFromPrompt(prompt) {
  const rows = rowsOf(prompt);
  if (!rows.length) return null;
  const q = questionOf(prompt);
  if (!q) return null;

  // ── the diff base: "how much more is A than B <tail>" ──
  const diffHead = /^how much more is (?:the )?(.+)$/i.exec(q);
  if (diffHead) {
    const split = splitBaseAndTail(diffHead[1]);
    if (!split) return null;
    // "A than B" — split at a " than " where BOTH sides resolve to exactly
    // one row, so a name containing " than " cannot be mis-split.
    const low = split.base.toLowerCase();
    let at = low.indexOf(" than ");
    while (at >= 0) {
      const a = exactRow(rows, split.base.slice(0, at));
      const b = exactRow(rows, split.base.slice(at + 6));
      if (a && b && a !== b) {
        return { plan: ["diff", ...split.hops], rows, a: a.name, b: b.name, percent: split.percent, extra: split.extra, tax: split.tax, rate: split.rate };
      }
      at = low.indexOf(" than ", at + 1);
    }
    return null;
  }

  // ── the named base: "what is the price of X <tail>" ──
  const namedHead = /^what is the price of (?:the )?(.+)$/i.exec(q);
  if (namedHead) {
    const split = splitBaseAndTail(namedHead[1]);
    if (!split) return null;
    const row = exactRow(rows, split.base);
    if (!row) return null;
    return { plan: ["name", ...split.hops], rows, a: row.name, percent: split.percent, extra: split.extra, tax: split.tax, rate: split.rate };
  }

  // ── the aggregate/breadth bases: "what is the <phrase> <tail>" ──
  const agg = /^(?:what is|what's) the (.+)$/i.exec(q);
  if (!agg) return null;
  const split = splitBaseAndTail(agg[1]);
  if (!split) return null;
  for (const [re, kind, need] of BASE_PATTERNS) {
    const mm = re.exec(split.base.toLowerCase());
    if (!mm) continue;
    if (need !== null && rows.length < need) return null;
    const out = { plan: [kind, ...split.hops], rows, percent: split.percent, extra: split.extra, tax: split.tax, rate: split.rate };
    if (kind === "topk") {
      const k = Number(mm[1]);
      if (!Number.isInteger(k) || k < 1 || k > rows.length) return null;
      out.k = k;
    }
    return out;
  }
  return null;
}

/** The independent verifier. True only when every check passes. */
function independentVerifyMultiHop(prompt, cert) {
  const debug = process.env.INDEPENDENT_DEBUG === "1";
  const reject = (why) => { if (debug) console.log(`    reject: ${why}`); return false; };
  if (!cert || cert.v !== 1) return reject("shape: v");
  if (cert.op !== "hop") return reject(`shape: op ${JSON.stringify(cert.op)}`);
  if (!Array.isArray(cert.plan) || cert.plan.length < 2 || cert.plan.length > 5) return reject("shape: plan length");
  if (!BASES.has(cert.plan[0])) return reject(`grammar: base ${JSON.stringify(cert.plan[0])}`);
  for (const h of cert.plan.slice(1)) if (!TAILS.has(h)) return reject(`grammar: hop ${JSON.stringify(h)}`);
  if (!Array.isArray(cert.rows) || cert.rows.length === 0) return reject("shape: rows");
  if (!cert.rows.every((r) => typeof r?.name === "string" && Number.isFinite(r?.price))) return reject("shape: row fields");
  if (typeof cert.answer !== "string") return reject("shape: answer");
  if (cert.weights !== PINS.weights || cert.engine !== PINS.engine) return reject("pins: weights/engine");
  if (!hex64(cert.inputRoot) || !hex64(cert.promptRoot)) return reject("shape: roots");
  if (cert.inputRoot !== sha256(JSON.stringify(cert.rows.map((r) => [r.name, r.price])))) return reject("inputRoot");
  if (cert.promptRoot !== sha256(String(prompt))) return reject("promptRoot");

  // the operands the plan names, and only those
  const tail = cert.plan.slice(1);
  const discounts = tail.filter((h) => h === "pct").length;
  const taxes = tail.filter((h) => h === "tax").length;
  const rates = tail.filter((h) => h === "rate").length;
  if (discounts > 2) return reject("grammar: discount count");
  if (discounts + taxes + rates < 1) return reject("grammar: no tail hop");
  if (taxes > 1) return reject("grammar: tax count");
  if (rates > 1) return reject("grammar: rate count");
  if ((cert.tax ?? null) !== null !== (taxes === 1)) return reject("operands: tax presence");
  if ((cert.extra ?? null) !== null !== (discounts === 2)) return reject("operands: extra presence");
  if ((cert.rate ?? null) !== null !== (rates === 1)) return reject("operands: rate presence");
  // The operands the plan names, and only those: a plan with NO discount
  // carries no percent at all.
  if (discounts >= 1 ? !Number.isFinite(cert.percent) : (cert.percent ?? null) !== null) return reject("operands: percent");

  // the arithmetic, recomputed from the certificate's OWN operands
  const cents = walkCents(cert);
  if (cents === null) return reject("arithmetic: chain did not walk");
  if (`The price is ${money(cents)} delivered.` !== cert.answer) {
    return reject(`arithmetic: recomputed ${JSON.stringify(`The price is ${money(cents)} delivered.`)} vs ${JSON.stringify(cert.answer)}`);
  }

  // the binding: the plan and operands re-derived from the PROMPT
  const want = planFromPrompt(prompt);
  if (!want) return reject("binding: the prompt names no legal plan");
  if (JSON.stringify(want.plan) !== JSON.stringify(cert.plan)) {
    return reject(`binding: prompt plan ${JSON.stringify(want.plan)} vs cert ${JSON.stringify(cert.plan)}`);
  }
  if (JSON.stringify(want.rows.map((r) => [r.name, r.price])) !== JSON.stringify(cert.rows.map((r) => [r.name, r.price]))) {
    return reject("binding: rows");
  }
  if ((want.percent ?? null) !== (cert.percent ?? null)) return reject("binding: percent");
  if ((want.extra ?? null) !== (cert.extra ?? null)) return reject("binding: extra");
  if ((want.tax ?? null) !== (cert.tax ?? null)) return reject("binding: tax");
  if ((want.rate ?? null) !== (cert.rate ?? null)) return reject("binding: rate");
  if ((want.a ?? null) !== (cert.a ?? null)) return reject("binding: a");
  if ((want.b ?? null) !== (cert.b ?? null)) return reject("binding: b");
  if ((want.k ?? null) !== (cert.k ?? null)) return reject("binding: k");
  return true;
}

// ---- the run (skipped when imported as a library) ---------------------------
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  let failures = 0;
  const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
  const ok = (msg) => console.log(`  [ok] ${msg}`);

  const gen = await import(pathToFileURL(join(WEB, "entangled.js")).href);
  const tasks = compositionTasks(200);

  console.log("INDEPENDENT MULTI-HOP VERIFICATION — a second implementation, Node crypto, no shared code");
  const byPlan = new Map();
  let good = 0, bad = 0;
  const certs = [];
  for (const t of tasks) {
    const cert = gen.certifiedMultiHop(t.prompt);
    if (!cert) { bad += 1; fail(`no certificate for ${t.plan}`); continue; }
    if (independentVerifyMultiHop(t.prompt, cert.proof)) {
      good += 1;
      const s = byPlan.get(t.plan) ?? { n: 0, ok: 0 };
      s.n += 1; s.ok += 1;
      byPlan.set(t.plan, s);
    } else {
      bad += 1;
      fail(`the independent verifier rejected a good certificate (${t.plan}): ${t.prompt.split("\n").pop()}`);
    }
    certs.push({ prompt: t.prompt, proof: cert.proof, plan: t.plan });
  }
  for (const [plan, s] of [...byPlan.entries()].sort()) {
    console.log(`  ${plan.padEnd(18)} ${s.ok}/${s.n} verified independently`);
  }
  if (bad === 0) ok(`${good}/${tasks.length} composition certificates verified by the independent implementation (${byPlan.size}/${COMPOSITION_PLAN_COUNT} plans)`);
  else ok(`${good}/${tasks.length} composition certificates verified`);

  // ── the EXTENSION plans ──────────────────────────────────────────────────
  // Nine additive plans (four new bases, three new tails, one five-hop chain,
  // one new named plan). They are verified by the SAME independent
  // implementation — a new plan is not a new capability until a second
  // implementation re-derives its plan and walks its arithmetic.
  console.log(`\nINDEPENDENT VERIFICATION OF THE EXTENSION PLANS — ${COMPOSITION_EXTENSION_PLAN_COUNT} additive plans`);
  const extTasks = compositionExtensionTasks(COMPOSITION_EXTENSION_PLAN_COUNT * 10);
  const extByPlan = new Map();
  let extGood = 0, extBad = 0;
  const extCerts = [];
  for (const t of extTasks) {
    const cert = gen.certifiedMultiHop(t.prompt);
    if (!cert) { extBad += 1; fail(`extension: no certificate for ${t.plan}`); continue; }
    if (cert.text !== t.gold) { extBad += 1; fail(`extension: wrong answer for ${t.plan}: ${JSON.stringify(cert.text)} vs ${JSON.stringify(t.gold)}`); continue; }
    if (!independentVerifyMultiHop(t.prompt, cert.proof)) {
      extBad += 1;
      fail(`the independent verifier rejected a good extension certificate (${t.plan}): ${t.prompt.split("\n").pop()}`);
      continue;
    }
    extGood += 1;
    const s = extByPlan.get(t.plan) ?? { n: 0, ok: 0 };
    s.n += 1; s.ok += 1;
    extByPlan.set(t.plan, s);
    extCerts.push({ prompt: t.prompt, proof: cert.proof, plan: t.plan });
  }
  for (const [plan, s] of [...extByPlan.entries()].sort()) {
    console.log(`  ${plan.padEnd(18)} ${s.ok}/${s.n} verified independently`);
  }
  if (extBad === 0) ok(`${extGood}/${extTasks.length} extension certificates verified by the independent implementation (${extByPlan.size}/${COMPOSITION_EXTENSION_PLAN_COUNT} plans)`);
  else ok(`${extGood}/${extTasks.length} extension certificates verified`);

  console.log("\nINDEPENDENT MUTATION REJECTION — every hop, operand, order and binding must be refused");
  let mutations = 0, falseAccepts = 0;
  const mutate = (cert, kind) => {
    const c = structuredClone(cert);
    switch (kind) {
      case "answer-digit": c.answer = c.answer.replace(/\d/, (d) => String((Number(d) + 1) % 10)); break;
      case "percent": c.percent = (c.percent + 1) % 101; break;
      case "extra": c.extra = c.extra === null || c.extra === undefined ? 7 : (c.extra + 1) % 101; break;
      case "tax": c.tax = c.tax === null || c.tax === undefined ? 7 : (c.tax + 1) % 41; break;
      case "rate": c.rate = (c.rate ?? 1) + 0.15; break;
      case "row-price": c.rows[c.rows.length - 1].price += 1; break;
      case "weights": c.weights = "0".repeat(64); break;
      case "prompt-root": c.promptRoot = "0".repeat(64); break;
      case "input-root": c.inputRoot = sha256("tampered"); break;
      case "rebase": c.plan = [c.plan[0] === "cheapest" ? "priciest" : "cheapest", ...c.plan.slice(1)]; break;
      case "drop-tail": if (c.plan.length >= 3) { c.plan = c.plan.slice(0, -1); c.tax = null; c.extra = null; c.rate = null; } break;
      case "swap-hops": if (c.plan.length >= 3 && c.plan[1] !== c.plan[2]) c.plan = [c.plan[0], c.plan[2], c.plan[1], ...c.plan.slice(3)]; break;
      case "swap-discounts": if (c.plan.filter((h) => h === "pct").length === 2) { const t = c.percent; c.percent = c.extra; c.extra = t; } break;
      case "rename-target": if (c.a) c.a = `${c.a}zz`; break;
      case "change-k": if (c.plan[0] === "topk") c.k = c.k === 1 ? 2 : c.k - 1; break;
      default: break;
    }
    return c;
  };
  const KINDS = ["answer-digit", "percent", "extra", "tax", "rate", "row-price", "weights",
    "prompt-root", "input-root", "rebase", "drop-tail", "swap-hops", "swap-discounts", "rename-target", "change-k"];
  for (const { prompt, proof } of certs) {
    for (const kind of KINDS) {
      // A mutation that does not apply to this certificate (no k, no two
      // discounts, a two-hop plan with nothing to drop) would be a no-op and
      // would prove nothing — so it is skipped, not counted as a rejection.
      const before = JSON.stringify(proof);
      const after = JSON.stringify(mutate(proof, kind));
      if (before === after) continue;
      mutations += 1;
      if (independentVerifyMultiHop(prompt, mutate(proof, kind))) falseAccepts += 1;
    }
    // a prompt with one extra byte is always a different question
    mutations += 1;
    if (independentVerifyMultiHop(`${prompt} `, proof)) falseAccepts += 1;
  }
  if (falseAccepts !== 0) fail(`${falseAccepts} mutated composition(s) still verified`);
  else ok(`${mutations} mutations rejected — 0 false accepts`);

  // The extension certificates get the same treatment.
  let extMutations = 0, extFalseAccepts = 0;
  for (const { prompt, proof } of extCerts) {
    for (const kind of KINDS) {
      const before = JSON.stringify(proof);
      const after = JSON.stringify(mutate(proof, kind));
      if (before === after) continue;
      extMutations += 1;
      if (independentVerifyMultiHop(prompt, mutate(proof, kind))) extFalseAccepts += 1;
    }
    extMutations += 1;
    if (independentVerifyMultiHop(`${prompt} `, proof)) extFalseAccepts += 1;
  }
  if (extFalseAccepts !== 0) fail(`${extFalseAccepts} mutated extension composition(s) still verified`);
  else ok(`${extMutations} extension mutations rejected — 0 false accepts`);

  console.log(
    failures === 0
      ? `\nINDEPENDENT MULTI-HOP: ${good}/${tasks.length} verified · ${mutations} mutations rejected · 0 false accepts — the composition certificate is a protocol, not self-attestation\nEXTENSION: ${extGood}/${extTasks.length} verified · ${extMutations} mutations rejected · 0 false accepts — ${COMPOSITION_EXTENSION_PLAN_COUNT} additive plans, independently re-derived`
      : `\nFAILED: ${failures} check(s)`
  );
  process.exit(failures === 0 ? 0 : 1);
}

export { independentVerifyMultiHop, planFromPrompt, rowsOf, questionOf, walkCents };
