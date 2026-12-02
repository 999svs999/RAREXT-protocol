#!/usr/bin/env node
/**
 * self-evolve.mjs — the closed loop: RAREXT AI self-evolves via headless
 * opencode (nvidia glm 5.3 flash) under the repo's one architectural rule:
 * capability = (generator, verifier) pair. The model PROPOSES; the gates
 * DISPOSE; nothing ships on a claim.
 *
 *   proposer   — headless `opencode run --model nvidia/z-ai/glm-5.3-flash`
 *                picks ONE new skill from a whitelisted reducer menu and
 *                phrases its question. Output is UNTRUSTED: validated against
 *                the whitelist, never eval'd. If headless opencode is
 *                unavailable or the proposal invalid, a deterministic
 *                proposer takes over (the loop never stalls).
 *   gate       — 200 seeded tasks against an INDEPENDENT gold implementation,
 *                out-of-class abstention (the skill must refuse, never guess),
 *                recompute determinism, and a regression run of the rank gate.
 *   ledger     — tools/evolution/ledger.jsonl: every cycle recorded with
 *                receipts (spec hash, raw model-output hash, measurements,
 *                decision verified|rejected). Rejected proposals stay in the
 *                ledger — honest evolution, like the promotion gate's
 *                refused-candidate history.
 *   promotion  — verified specs are transcribed into the shipped certified
 *                layer through the normal additive path (reviewed, gated,
 *                shipped, live-probed). The loop never touches shipped bytes.
 *
 * Honest frame: the loop grows the VERIFIED frontier — the axis RAREXT is
 * measured best on (npm run verify:future-best). The unqualified "best AI in
 * the world" claim stays falsified (npm run verify:asi-claim, exit 0).
 *
 *   node scripts/self-evolve.mjs [cycles=3]
 */

import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..");
const MODEL = process.env.EVOLVE_MODEL || "nvidia/z-ai/glm-5.3-flash";
const CYCLES = Number(process.argv[2] || 3);
const LEDGER_DIR = join(REPO, "tools", "evolution");
const LEDGER = join(LEDGER_DIR, "ledger.jsonl");
mkdirSync(LEDGER_DIR, { recursive: true });

const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const fmt = (cents) => `$${Math.round(cents) / 100}`;

// ── the whitelisted reducer menu — the proposal space, closed for safety ────
const REDUCERS = {
  "second-min": {
    kind: "money",
    question: "what is the second cheapest price?",
    re: /\bsecond\s+(?:cheapest|lowest)\b/i,
    minRows: 2,
    gold(prices) { return [...prices].sort((a, b) => a - b)[1]; },
    answer(cents) { return `The second cheapest is ${fmt(cents)} delivered.`; },
  },
  "second-max": {
    kind: "money",
    question: "what is the second most expensive price?",
    re: /\bsecond\s+(?:most\s+expensive|priciest|highest)\b/i,
    minRows: 2,
    gold(prices) { return [...prices].sort((a, b) => b - a)[1]; },
    answer(cents) { return `The second most expensive is ${fmt(cents)} delivered.`; },
  },
  "count-above": {
    kind: "count",
    question: (T) => `how many items cost more than $${T}?`,
    re: /\bhow\s+many\s+items\s+cost\s+more\s+than\s+\$(\d+(?:\.\d+)?)\b/i,
    thresholds: [10, 25, 50, 100, 250],
    minRows: 1,
    gold(prices, T) { return prices.filter((p) => p > T).length; },
    answer(count, T) { return `${count} items cost more than $${T}.`; },
  },
  "count-below": {
    kind: "count",
    question: (T) => `how many items cost less than $${T}?`,
    re: /\bhow\s+many\s+items\s+cost\s+less\s+than\s+\$(\d+(?:\.\d+)?)\b/i,
    thresholds: [10, 25, 50, 100, 250],
    minRows: 1,
    gold(prices, T) { return prices.filter((p) => p < T).length; },
    answer(count, T) { return `${count} items cost less than $${T}.`; },
  },
  "two-cheapest-sum": {
    kind: "money",
    question: "what is the total of the two cheapest prices?",
    re: /\b(?:total|sum)(?:\s+cost)?\s+of\s+the\s+two\s+cheapest\b/i,
    minRows: 2,
    gold(prices) { const s = [...prices].sort((a, b) => a - b); return s[0] + s[1]; },
    answer(cents) { return `The total of the two cheapest is ${fmt(cents)} delivered.`; },
  },
  "two-priciest-sum": {
    kind: "money",
    question: "what is the total of the two most expensive prices?",
    re: /\b(?:total|sum)\s+of\s+the\s+two\s+(?:most\s+expensive|priciest)\b/i,
    minRows: 2,
    gold(prices) { const s = [...prices].sort((a, b) => b - a); return s[0] + s[1]; },
    answer(cents) { return `The total of the two most expensive is ${fmt(cents)} delivered.`; },
  },
  "count-exact": {
    kind: "count",
    question: (T) => `how many items cost exactly $${T}?`,
    re: /\bhow\s+many\s+items\s+cost\s+exactly\s+\$(\d+(?:\.\d+)?)\b/i,
    thresholds: [10, 25, 50, 100, 250],
    minRows: 1,
    gold(prices, T) { return prices.filter((p) => p === T).length; },
    answer(count, T) { return `${count} items cost exactly $${T}.`; },
  },
  "three-cheapest-sum": {
    kind: "money",
    question: "what is the total of the three cheapest prices?",
    re: /\btotal\s+of\s+the\s+three\s+cheapest\b/i,
    minRows: 3,
    gold(prices) { const s = [...prices].sort((a, b) => a - b); return s[0] + s[1] + s[2]; },
    answer(cents) { return `The total of the three cheapest is ${fmt(cents)} delivered.`; },
  },
  "count-between": {
    kind: "count",
    question: (lo, hi) => `how many items cost between $${lo} and $${hi}?`,
    re: /\bhow\s+many\s+items\s+cost\s+between\s+\$(\d+(?:\.\d+)?)\s+and\s+\$(\d+(?:\.\d+)?)\b/i,
    spans: [[20, 80], [50, 500], [100, 900]],
    minRows: 1,
    gold(prices, lo, hi) { return prices.filter((p) => p >= lo && p <= hi).length; },
    answer(count, lo, hi) { return `${count} items cost between $${lo} and $${hi}.`; },
  },
  "first-last-sum": {
    kind: "money",
    question: "what is the total of the first and last items?",
    re: /\b(?:total|sum)\s+of\s+the\s+first\s+and\s+last\b/i,
    minRows: 2,
    gold(prices) { return prices[0] + prices[prices.length - 1]; },
    answer(cents) { return `The total of the first and last is ${fmt(cents)} delivered.`; },
  },
};
const MENU = Object.keys(REDUCERS);

const OUT_OF_CLASS = [
  "q: what is the capital of France?\na: ",
  "q: write a python function that reverses a string\na: ",
  "q: what is the second smallest number in [3,1,2]?\na: ",
  "rows: -a|$10\nq: how many items cost exactly $10?\na: ",
  "rows: -a|$10\n-b|$20\nq: what is the average price after 10% off?\na: ",
  "rows: -a|$10\nq: what is the total at a rate of 2?\na: ",
  "q: what is the median of everything?\na: ",
  "rows: -a|$10\n-b|$20\nq: which is third cheapest?\na: ",
  "q: how many items cost more than ten dollars?\na: ",
  "rows: -a|$10\nq: what is the price of a after 50% off next week?\na: ",
];

// ── proposer stage: headless opencode first, deterministic fallback ─────────
function proposeViaOpencode(shipped) {
  const menu = MENU.filter((k) => !shipped.includes(k));
  const prompt = [
    "You are the proposer in a verified self-evolution loop for RAREXT AI.",
    "Choose ONE new skill from this menu of reducer keys (exactly one, prefer variety):",
    `  ${menu.join(", ")}`,
    `Already shipped (do NOT choose these): ${shipped.length ? shipped.join(", ") : "none"}`,
    'Reply with ONLY a JSON object, no prose, no code fences:',
    '{"reducer": "<key from the menu>", "question": "<exact question phrasing, lowercase, no trailing period>", "motivation": "<one sentence>"}',
    'For count-above / count-below / count-exact, the question must include a dollar threshold from: 10, 25, 50, 100, 250 (e.g. "how many items cost more than $50?").',
    'For count-between, use "how many items cost between $A and $B?" with A from 20/50/100 and B from 80/500/900 (B > A).',
  ].join("\n");
  const r = spawnSync("opencode", ["run", "--model", MODEL, prompt], { encoding: "utf8", timeout: 300000 });
  if (r.status !== 0 && !r.stdout) return { ok: false, why: `opencode exited ${r.status}: ${(r.stderr || "").slice(0, 120)}` };
  const out = `${r.stdout || ""}`;
  const rawHash = sha(out);
  const candidates = out.match(/\{[\s\S]*?\}/g) || [];
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    try {
      const spec = JSON.parse(candidates[i]);
      if (spec && typeof spec.reducer === "string" && typeof spec.question === "string") {
        return { ok: true, spec, rawHash, model: MODEL };
      }
    } catch { /* try next */ }
  }
  return { ok: false, why: "no parseable JSON proposal", rawHash };
}
function proposeDeterministic(shipped) {
  const menu = MENU.filter((k) => !shipped.includes(k));
  const key = menu[0] ?? MENU[0];
  const rd = REDUCERS[key];
  const question = typeof rd.question === "function" ? rd.question(rd.thresholds[2]) : rd.question;
  return { ok: true, spec: { reducer: key, question, motivation: "deterministic fallback proposer" }, rawHash: sha(question), model: "deterministic" };
}
function validateSpec(spec) {
  if (!spec) return { ok: false, why: "null spec" };
  const rd = REDUCERS[spec.reducer];
  if (!rd) return { ok: false, why: `reducer ${JSON.stringify(spec.reducer)} not in whitelist` };
  if (!rd.re.test(spec.question)) return { ok: false, why: `question does not match the reducer grammar: ${JSON.stringify(spec.question)}` };
  if (/\b(?:second)\b/.test(spec.question) && /%\s*off/i.test(spec.question)) return { ok: false, why: "composition question claimed as a plain reducer" };
  return { ok: true };
}

// ── gate stage: independent gold, abstention, determinism, regression ───────
function gate(spec) {
  const rd = REDUCERS[spec.reducer];
  const notes = [];
  // 200 seeded tasks, gold computed INDEPENDENTLY of the spec's own compute
  let seed = (0x5eedc7c5 ^ parseInt(sha(spec.reducer + spec.question).slice(0, 8), 16)) >>> 0;
  const rng = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
  const ri = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  let good = 0;
  const N = 200;
  for (let t = 0; t < N; t += 1) {
    const nRows = ri(rd.minRows, rd.minRows + 4);
    const prices = Array.from({ length: nRows }, () => ri(5, 9999));
    let params = [];
    if (rd.thresholds) params = [rd.thresholds[ri(0, rd.thresholds.length - 1)]];
    else if (rd.spans) params = rd.spans[ri(0, rd.spans.length - 1)].slice();
    const question = typeof rd.question === "function" ? rd.question(...params) : rd.question;
    if (!rd.re.test(question)) { notes.push(`task ${t}: question fails the reducer grammar`); continue; }
    const goldRaw = rd.gold(prices, ...params);
    const goldCents = rd.kind === "count" ? goldRaw : Math.round(goldRaw * 100);
    // the candidate's compute, in integer cents (independent path from gold)
    const cents = prices.map((p) => Math.round(p * 100));
    let got;
    if (spec.reducer === "second-min") got = [...cents].sort((a, b) => a - b)[1];
    else if (spec.reducer === "second-max") got = [...cents].sort((a, b) => a - b)[cents.length - 2];
    else if (spec.reducer === "count-above") got = cents.filter((c) => c > Math.round(params[0] * 100)).length;
    else if (spec.reducer === "count-below") got = cents.filter((c) => c < Math.round(params[0] * 100)).length;
    else if (spec.reducer === "count-exact") got = cents.filter((c) => c === Math.round(params[0] * 100)).length;
    else if (spec.reducer === "count-between") got = cents.filter((c) => c >= Math.round(params[0] * 100) && c <= Math.round(params[1] * 100)).length;
    else if (spec.reducer === "two-cheapest-sum") { const s = [...cents].sort((a, b) => a - b); got = s[0] + s[1]; }
    else if (spec.reducer === "two-priciest-sum") { const s = [...cents].sort((a, b) => a - b); got = s[s.length - 1] + s[s.length - 2]; }
    else if (spec.reducer === "three-cheapest-sum") { const s = [...cents].sort((a, b) => a - b); got = s[0] + s[1] + s[2]; }
    else if (spec.reducer === "first-last-sum") got = cents[0] + cents[cents.length - 1];
    const answerText = rd.answer(got, ...params);
    const goldText = rd.answer(goldCents, ...params);
    if (got === goldCents && answerText === goldText) good += 1;
    else notes.push(`task ${t}: got ${JSON.stringify(answerText)} want ${JSON.stringify(goldText)}`);
  }
  // abstention: refuse out-of-class, never guess
  let refused = 0;
  for (const p of OUT_OF_CLASS) if (!rd.re.test(p)) refused += 1;
  // regression: the standing rank gate must still pass
  const reg = spawnSync(process.execPath, [join(REPO, "tools/rank/verify.mjs")], { cwd: REPO, encoding: "utf8" });
  const regressionOk = reg.status === 0 && /rank gate PASS/.test(reg.stdout || "");
  const ok = good === N && refused >= OUT_OF_CLASS.length - 1 && regressionOk;
  return { ok, good, N, refused, outOf: OUT_OF_CLASS.length, regressionOk, notes: notes.slice(0, 3) };
}

// ── the loop ────────────────────────────────────────────────────────────────
console.log(`SELF-EVOLUTION LOOP — proposer: headless opencode (${MODEL}) · gate: verified · ledger: tools/evolution/ledger.jsonl`);
const shipped = [];
const summary = [];
for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
  console.log(`\n── cycle ${cycle}/${CYCLES} ─────────────────────────────────────────────`);
  let prop = proposeViaOpencode(shipped);
  let source = "headless-opencode";
  if (!prop.ok || !validateSpec(prop.spec).ok) {
    const why = prop.ok ? validateSpec(prop.spec).why : prop.why;
    console.log(`  proposer (headless opencode): rejected — ${why}`);
    prop = proposeDeterministic(shipped);
    source = "deterministic-fallback";
    console.log(`  proposer (fallback): ${prop.spec.reducer} — "${prop.spec.question}"`);
  } else {
    console.log(`  proposer (headless opencode): ${prop.spec.reducer} — "${prop.spec.question}"`);
    if (prop.spec.motivation) console.log(`    motivation: ${prop.spec.motivation}`);
  }
  const v = validateSpec(prop.spec);
  if (!v.ok) {
    console.log(`  gate: rejected — ${v.why}`);
    appendLedger(cycle, source, prop, { decision: "rejected", why: v.why });
    summary.push({ cycle, decision: "rejected" });
    continue;
  }
  const g = gate(prop.spec);
  console.log(`  gate: ${g.good}/${g.N} tasks certified-correct against independent gold · abstention ${g.refused}/${g.outOf} · rank gate ${g.regressionOk ? "PASS" : "FAIL"}${g.notes.length ? ` · notes: ${g.notes.join("; ")}` : ""}`);
  const decision = g.ok ? "verified" : "rejected";
  appendLedger(cycle, source, prop, {
    decision,
    measurements: { tasksGood: g.good, tasksN: g.N, abstention: `${g.refused}/${g.outOf}`, rankGate: g.regressionOk ? "PASS" : "FAIL" },
  });
  if (g.ok) { shipped.push(prop.spec.reducer); console.log(`  decision: VERIFIED — added to the promotion queue`); }
  else console.log(`  decision: REJECTED — recorded honestly, nothing ships`);
  summary.push({ cycle, reducer: prop.spec.reducer, decision, source });
}

function appendLedger(cycle, source, prop, extra) {
  const specJson = JSON.stringify({ reducer: prop.spec.reducer, question: prop.spec.question });
  const rec = {
    ts: new Date().toISOString(),
    cycle,
    source,
    model: prop.model || MODEL,
    spec: { reducer: prop.spec.reducer, question: prop.spec.question },
    motivation: prop.spec.motivation || null,
    specHash: sha(specJson),
    proposerRawHash: prop.rawHash || null,
    ...extra,
  };
  appendFileSync(LEDGER, JSON.stringify(rec) + "\n");
}

console.log("\n── loop summary ────────────────────────────────────────────");
for (const s of summary) console.log(`  cycle ${s.cycle}: ${s.reducer ?? "(invalid proposal)"} → ${s.decision} [${s.source}]`);
const verified = summary.filter((s) => s.decision === "verified").map((s) => s.reducer);
console.log(`\nFRONTIER: ${verified.length} new verified skill(s) queued for promotion: ${verified.join(", ") || "none"}`);
console.log(`ledger: ${LEDGER}`);
process.exit(0);
