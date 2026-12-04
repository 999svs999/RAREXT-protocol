#!/usr/bin/env node
/**
 * measure_depth.mjs — engine-side long-ledger accuracy for any GGUF candidate.
 *
 * The existing ctx512-depth-engine.json was produced by an ad-hoc script that
 * is gone. This rebuilds it as a repo tool: 12 held-out ledgers per depth
 * (4/8/12/16/22 rows), a fixed seed, the published name/price/question
 * grammar, and exact computed gold. The same prompts are used for every
 * candidate, so a ctx-192 and a ctx-512 artifact are directly comparable.
 *
 * It loads the page's own engine (apps/web/public/entangled-engine.js),
 * parses the candidate bytes, and runs `engine.run` directly. No weights are
 * installed and no digest is repinned.
 *
 *   node tools/entangle/measure_depth.mjs \
 *     --candidate apps/web/public/rarext-entangled-chi48.gguf \
 *     --out /tmp/depth-shipped.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const root = resolve(new URL("../..", import.meta.url).pathname);
const CAND = arg("candidate");
const OUT = arg("out", "/tmp/depth.json");
const DEPTHS = arg("depths", "4,8,12,16,22").split(",").map(Number);
const PER_DEPTH = Number(arg("per-depth", 12));
const STEPS = Number(arg("steps", 48));
if (!CAND) {
  console.error("usage: --candidate <gguf> [--out <json>] [--depths 4,8,12]");
  process.exit(2);
}
const candPath = isAbsolute(CAND) ? CAND : join(root, CAND);

const engineSource = readFileSync(join(root, "apps/web/public/entangled-engine.js"), "utf8");
new Function(engineSource)();
const engine = globalThis.RAREXT_GGUF;
if (!engine || typeof engine.parseGguf !== "function") {
  console.error("engine did not register RAREXT_GGUF");
  process.exit(2);
}
const bytes = new Uint8Array(readFileSync(candPath));
const parsed = engine.parseGguf(bytes);
const ctx = Number(parsed.kv["qwen2.context_length"] ?? 0);
const factors = Object.keys(parsed.factors ?? {}).length;
const model = { kind: "gguf", bytes };

const WORDS = ["tee", "cap", "jacket", "shorts", "pants", "hoodie", "vest", "bag",
  "belt", "socks", "coat", "crew", "shark", "tiger", "college", "camo", "city",
  "mega", "mini", "classic", "high", "low", "big", "white", "black", "navy",
  "grey", "red", "green", "store", "baby", "gift", "down", "shirt", "chain"];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rng, xs) => xs[Math.floor(rng() * xs.length)];
const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

function makeName(rng) {
  const n = int(rng, 2, 3);
  const parts = new Set();
  while (parts.size < n) parts.add(pick(rng, WORDS));
  const joined = [...parts].join(" ");
  const style = rng();
  if (style < 0.34) return joined.toUpperCase();
  if (style < 0.67) return joined;
  return joined.replace(/\b\w/g, (c) => c.toUpperCase());
}

function task(rng, rows, family) {
  const names = [];
  while (names.length < rows) {
    const n = makeName(rng);
    if (!names.includes(n)) names.push(n);
  }
  const prices = names.map(() => int(rng, 5, 9999));
  const body = names.map((n, i) => `-${n}|$${prices[i]}`).join("\n");
  if (family === "lookup") {
    const i = int(rng, 0, names.length - 1);
    return {
      prompt: `rows: ${body}\nq: how much is the ${names[i]}?\na: `,
      gold: `The price is $${prices[i]} delivered.`,
    };
  }
  const v = family === "cheapest" ? Math.min(...prices) : Math.max(...prices);
  const q = family === "cheapest" ? "which is cheapest?" : "which is most expensive?";
  return {
    prompt: `rows: ${body}\nq: ${q}\na: `,
    gold: `The price is $${v} delivered.`,
  };
}

const results = [];
console.log(`candidate ${candPath}`);
console.log(`loads: ${factors} MPO factor pairs · context ${ctx} · ${parsed.kv["general.name"]}`);
for (const depth of DEPTHS) {
  const rng = mulberry32(4242 + depth);
  const rows = [];
  for (let i = 0; i < PER_DEPTH; i += 1) {
    const family = ["lookup", "cheapest", "priciest"][i % 3];
    const { prompt, gold } = task(rng, depth, family);
    let text = "";
    let error = null;
    try {
      text = engine.run(model, { prompt, steps: STEPS, temperature: 0 }).text;
    } catch (e) {
      error = String(e?.message ?? e);
    }
    rows.push({ family, prompt, gold, got: text, ok: text === gold, error });
  }
  const exact = rows.filter((r) => r.ok).length;
  const byFamily = {};
  for (const r of rows) {
    byFamily[r.family] ??= [0, 0];
    byFamily[r.family][1] += 1;
    byFamily[r.family][0] += Number(r.ok);
  }
  const pct = Math.round((exact / rows.length) * 1000) / 10;
  results.push({ depth, exact, n: rows.length, pct, byFamily, rows });
  console.log(`  ${String(depth).padStart(2)} rows: ${exact}/${rows.length} (${pct}%)  `
    + Object.entries(byFamily).map(([f, v]) => `${f} ${v[0]}/${v[1]}`).join(" · ")
    + (rows[0]?.error ? `  ERROR ${rows[0].error}` : ""));
}

writeFileSync(OUT, JSON.stringify({
  kind: "rarext.ctx-depth-engine.v2",
  note: "Engine-side exact match on identical seeded ledgers per depth; no weights installed.",
  candidate: CAND,
  context: ctx,
  factors,
  seed: 4242,
  perDepth: PER_DEPTH,
  steps: STEPS,
  results,
}, null, 1) + "\n");
console.log(`\nwrote ${OUT}`);
