// RAREXT entangled AI — the model runs IN THIS PAGE, on no server and no
// third-party API. The weights are the entanglement-spectrum rebuild
// (bond dimension χ=48, 4,673,760 bytes) and the engine is RAREXT's own GGUF
// engine reading its MPO-factored tensors — the same artifact pair a web4
// provider fetches and verifies, now loaded by the browser instead.
//
// Nothing here evaluates an untrusted string: the engine ships VERBATIM as a
// same-origin script (its own tail registers `globalThis.RAREXT_GGUF`), and
// this page verifies BOTH artifacts' sha256 with crypto.subtle before a single
// weight is read. If a byte differs from the digest pinned below, the page
// refuses to run the model.

"use strict";

// The digests the page will serve. Pinned, not discovered: a changed artifact
// is a refusal, not a surprise.
const ENTANGLED_DIGESTS = {
  weights: "6867538db452539ecefa8a14d8da651b18ed8f61099b91cb6db0831d719964b6",
  engine: "83b666cfe3cf72f32d753c030f258eead72f139a87609b07b6708f4d07933b15",
};

// The engine file is RAREXT's engine VERBATIM: its own tail registers the api
// as `globalThis.RAREXT_GGUF` (and window.RAREXT_GGUF in a browser), so no
// wrapper and no eval are needed — the script tag runs it, and this page only
// has to verify that what was served is byte-for-byte the pinned engine.

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Synchronous SHA-256 for certificates. crypto.subtle is async, but a
// certificate must be issued and checked inside the same synchronous call:
// the page's ask() is sync and a proof is only meaningful if the commitment
// is computed from exactly the bytes being certified. This implementation is
// verified against crypto.subtle in tools/rank/eval-certified.mjs.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

// Hex output table: identical bytes to toString(16).padStart(8, "0"), without
// re-formatting every word on every digest.
const SHA256_HEX = (() => {
  const table = new Array(256);
  for (let i = 0; i < 256; i += 1) table[i] = i.toString(16).padStart(2, "0");
  return table;
})();
const sha256Text = new TextEncoder();
// The padded message buffer is reused across calls: this function is
// synchronous and non-reentrant, and every byte it reads is written first
// (zero fill, input, 0x80 marker, length). No output byte changes.
let sha256Scratch = null;
let sha256ScratchView = null;

function sha256HexSync(input) {
  const bytes = typeof input === "string" ? sha256Text.encode(input) : input;
  const len = bytes.length;
  // Arithmetic, not bitwise shifts: a 2 GiB input must not wrap the padded
  // length into a signed 32-bit value before allocation.
  const padded = Math.ceil((len + 9) / 64) * 64;
  if (!sha256Scratch || sha256Scratch.length < padded) {
    sha256Scratch = new Uint8Array(padded);
    sha256ScratchView = new DataView(sha256Scratch.buffer);
  }
  const buf = sha256Scratch;
  const dv = sha256ScratchView;
  buf.fill(0, 0, padded);
  buf.set(bytes);
  buf[len] = 0x80;
  dv.setUint32(padded - 8, Math.floor(len / 0x20000000));
  dv.setUint32(padded - 4, (len << 3) >>> 0);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let off = 0; off < padded; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const x = w[i - 15], y = w[i - 2];
      const s0 = (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
      const s1 = (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  const words = [h0, h1, h2, h3, h4, h5, h6, h7];
  let hex = "";
  for (let i = 0; i < 8; i += 1) {
    const x = words[i];
    hex += SHA256_HEX[(x >>> 24) & 0xff] + SHA256_HEX[(x >>> 16) & 0xff]
      + SHA256_HEX[(x >>> 8) & 0xff] + SHA256_HEX[x & 0xff];
  }
  return hex;
}

/** Load and verify both artifacts, then parse the model. Throws on any digest
 * mismatch — the caller shows the refusal. Works in the browser and, with the
 * bytes handed in directly, under Node for the page's functional test. */
async function loadEntangledModel({ engineSource, weightsBytes }) {
  const engineBytes = new TextEncoder().encode(engineSource);
  const engineDigest = await sha256Hex(engineBytes);
  if (engineDigest !== ENTANGLED_DIGESTS.engine) {
    throw new Error(`engine digest mismatch: got ${engineDigest.slice(0, 16)}…, pinned ${ENTANGLED_DIGESTS.engine.slice(0, 16)}…`);
  }
  const weightsDigest = await sha256Hex(weightsBytes);
  if (weightsDigest !== ENTANGLED_DIGESTS.weights) {
    throw new Error(`weights digest mismatch: got ${weightsDigest.slice(0, 16)}…, pinned ${ENTANGLED_DIGESTS.weights.slice(0, 16)}…`);
  }

  // The engine script registered itself on globalThis when it ran (the page
  // loads it via a script tag before this file). Under the page's Node test
  // there is no script tag: evaluate the EXACT same source, which sets
  // globalThis.RAREXT_GGUF the same way.
  let engine = globalThis.RAREXT_GGUF ?? null;
  if (!engine) {
    new Function(engineSource)();
    engine = globalThis.RAREXT_GGUF ?? null;
  }
  if (!engine || typeof engine.parseGguf !== "function") {
    throw new Error("the verified engine did not register itself (RAREXT_GGUF)");
  }

  const model = { kind: "gguf", bytes: weightsBytes };
  const parsed = engine.parseGguf(model.bytes);
  const factors = Object.keys(parsed.factors ?? {}).length;
  if (factors === 0) {
    throw new Error("the verified weights carry no MPO factor pairs — this page serves the factored rebuild");
  }
  return { engine, model, parsed, factors, digests: { engine: engineDigest, weights: weightsDigest } };
}

function answerWith(engine, model, prompt, steps) {
  const t0 = performance.now();
  const run = engine.run(model, { prompt, steps, temperature: 0 });
  const ms = performance.now() - t0;
  return { text: run.text, tokens: run.tokens.length, ms, finishReason: run.finishReason, cached: run.cachedPromptTokens ?? 0 };
}

// The deployed skills, with COMPUTED gold answers — generated by the task's
// own generators (seeds 20261122 and 777), the same distribution and the same
// exact-match check the evolution gate uses, now running in the page. Beyond
// price lookup (S0) this exercises the comparison reasoning the model was
// evolved to learn: 2-row and 3-row min/max over mixed digit lengths.
const SKILL_PROMPTS = [
  { skill: "S0 price lookup", prompt: "rows: -red shorts college|$692\nq: how much is the red shorts college?\na: ", want: "The price is $692 delivered." },
  { skill: "S0 price lookup", prompt: "rows: -high navy|$419\nq: what is the price of the high navy?\na: ", want: "The price is $419 delivered." },
  { skill: "S1 cheapest of 2", prompt: "rows: -classic college camo|$7039\n-shark|$951\nq: which is cheapest?\na: ", want: "The price is $951 delivered." },
  { skill: "S2 priciest of 2", prompt: "rows: -HEAD #2 CAMO JACKET|$956\n-baby city cap|$758\nq: which is most expensive?\na: ", want: "The price is $956 delivered." },
  { skill: "S1m cheapest, mixed digits", prompt: "rows: -WHITE|$989\n-TEE COLLEGE GIFT|$661\nq: which is cheapest?\na: ", want: "The price is $661 delivered." },
  { skill: "S2m priciest, mixed digits", prompt: "rows: -crew classic|$7449\n-pants jacket bape|$413\nq: which is most expensive?\na: ", want: "The price is $7449 delivered." },
  { skill: "S1t cheapest of 3, mixed", prompt: "rows: -classic city mini|$92\n-TIGER|$778\n-HIGH CAP CAMO|$508\nq: which is cheapest?\na: ", want: "The price is $92 delivered." },
  { skill: "S2t priciest of 3, mixed", prompt: "rows: -BIG HIGH|$113\n-box tee black|$55\n-COLLEGE|$432\nq: which is most expensive?\na: ", want: "The price is $432 delivered." },
  { skill: "S0 price lookup", prompt: "rows: -mega grey|$936\nq: what is the price of the mega grey?\na: ", want: "The price is $936 delivered." },
  { skill: "S0 price lookup", prompt: "rows: -HIGH DOWN|$645\nq: price?\na: ", want: "The price is $645 delivered." },
  { skill: "S0 price lookup", prompt: "rows: -store pants|$823\nq: what does the store pants cost?\na: ", want: "The price is $823 delivered." },
  { skill: "S0 price lookup", prompt: "rows: -CLASSIC BIG|$320\nq: how much?\na: ", want: "The price is $320 delivered." },
  { skill: "S0 price lookup", prompt: "rows: -high vest white tee|$465\nq: price?\na: ", want: "The price is $465 delivered." },
  { skill: "S0 price lookup", prompt: "rows: -tiger tiger low|$493\nq: what does the tiger tiger low cost?\na: ", want: "The price is $493 delivered." },
];

function skillSelfTest(engine, model) {
  return SKILL_PROMPTS.map(({ skill, prompt, want }) => {
    const got = answerWith(engine, model, prompt, 32).text;
    return { skill, prompt, want, got, ok: got === want };
  });
}

// ---------------------------------------------------------------------------
// CERTIFIED ANSWERS — the future-facing layer.
//
// Today's models ship a generator and hope. RAREXT ships a (generator,
// verifier) pair: an answer is released only with a certificate that an
// independent code path recomputes from the operands. Two implementations must
// agree — the tool's answer and the certificate's recomputation — or the
// system refuses. The certificate is bound to the weights and engine digests,
// so it cannot be transplanted onto another model.
//
// This is the architectural break: capability is a skill WITH a verifier,
// never a generator alone. A skill that cannot be verified is not a skill the
// system may ship, however impressive its samples look.
// ---------------------------------------------------------------------------

/** Resolve a row name EXACTLY (case-folded, with a leading article ignored),
 *  and refuse ambiguity: a certificate must name exactly one operand or it is
 *  not a certificate.
 *
 *  There is NO substring fallback here. Measured (tools/rank/capability-gap-
 *  probe.mjs): a fuzzy match let "the price of alpha tee after 10% off with
 *  8% tax" resolve to "alpha tee", so the flat layer answered $120 — the bare
 *  price, ignoring both hops — with a certificate. The same resolver fed the
 *  composition layer's diff families, so "how much more is alpha te than beta
 *  cap after 10% off" answered about "alpha tee" when the question named a row
 *  that does not exist. A name that is only a substring of a row is not a name.
 *
 *  Measured over the published 40 plans and the 9 extension plans: every
 *  certificate's row name appears VERBATIM in its question, so exact
 *  resolution costs no published capability. */
function resolveRow(rows, name) {
  const raw = String(name).trim().toLowerCase().replace(/[?.!]+$/, "");
  const stripped = raw.replace(/^(the|a|an)\s+/, "");
  const hits = rows.filter((r) => {
    const n = r.name.toLowerCase();
    return n === raw || n === stripped;
  });
  return hits.length === 1 ? hits[0] : null;
}

// ---------------------------------------------------------------------------
// SHAPE GUARDS — a layer must refuse a question shape it does not own.
//
// Measured by tools/rank/capability-gap-probe.mjs against the DEPLOYED route.
// Before these guards the flat layer answered a RANKED-SUBSET question with
// the bare extreme ("the total of the two cheapest" → $18, the cheapest
// price), the breadth layer answered a weighted question with the plain mean,
// and the breadth layer answered a COMPOUND tax with its first hop. Every one
// of those produced a certificate — verifiable, and FALSE. A false
// certificate is worse than a gap, because it says "you do not need to trust
// me". So a layer that does not own the shape refuses it, and the refusal
// shows up as a named gap instead of a wrong answer.
//
// These guards only ever turn an answer into a refusal. They never relax a
// check and never manufacture a capability.
// ---------------------------------------------------------------------------

/** The "cheap end" rank words. */
const CHEAPEST_WORD = /\b(?:cheapest|lowest|least\s+expensive)\b/i;
/** The "expensive end" rank words. */
const PRICIEST_WORD = /\b(?:most\s+expensive|priciest|highest)\b/i;
/** An ordinal before a rank word: "the two cheapest", "the third cheapest". */
const ORDINAL_RANK = /\b(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|two|three|four|five|six|seven|eight|nine|ten|\d+(?:st|nd|rd|th)?)\s+(?:cheapest|lowest|least\s+expensive|most\s+expensive|priciest|highest)\b/i;
/** A RATIO question — no family answers one, so it must be refused. */
const RATIO_QUESTION = /\bhow\s+many\s+times\b|\btimes\s+(?:more|as\s+much)\b|\bratio\b/i;
/** A COMPARISON question ("how much more is X than Y"). The flat layer owns
 * one comparison family; the breadth layer owns none. */
const COMPARISON_QUESTION = /\bhow\s+much\s+(?:more|less|cheaper|more\s+expensive)\b|\bhow\s+many\s+times\b|\btimes\s+(?:more|as\s+much)\b|\bdifference\s+between\b/i;
/** A tax clause — a tail the flat and breadth layers mostly do not own. */
const TAX_CLAUSE = /\d+(?:\.\d+)?\s*%\s*tax\b/i;
/** A rate clause — a tail the breadth layer owns only on the total. */
const RATE_CLAUSE = /\brate(?:\s+of)?\s+\d+(?:\.\d+)?/i;
/** A percent INCREASE — a different operation from a discount. */
const INCREASE_CLAUSE = /\b\d+(?:\.\d+)?\s*%\s*increase\b|\b(?:increased|increasing)\b|\bprice\s+increase\b/i;
/** A question that asks WHICH item, not WHAT price. "which is the cheapest
 *  item" asks for a name too, so the guard reads the whole question, not just
 *  its first two words. */
const ASKS_FOR_NAME = /\b(?:which|what)\s+(?:item|items|product|products|one|ones)\b|\bname\s+of\s+the\b|\bwhich\b[^\n]*\b(?:item|items|product|products)\b/i;

/** True when the question names BOTH ends of the ranking — a combination the
 * flat layer has no family for ("the cheapest and the most expensive"). */
function namesBothExtremes(q) {
  return CHEAPEST_WORD.test(q) && PRICIEST_WORD.test(q);
}

/** Resolve a row name EXACTLY (case-folded, with a leading article ignored).
 *  A name that is only a SUBSTRING of a row is not resolved here: a
 *  certificate must name exactly one operand, and "the red" is not a name. */
function resolveExact(rows, name) {
  const raw = String(name).trim().toLowerCase().replace(/[?.!]+$/, "");
  const stripped = raw.replace(/^(the|a|an)\s+/, "");
  const hits = rows.filter((r) => {
    const n = r.name.toLowerCase();
    return n === raw || n === stripped;
  });
  return hits.length === 1 ? hits[0] : null;
}

/** The operands a certificate must carry, derived from the prompt alone.
 *
 *  The flat layer's grammar is ANCHORED: a shape may claim a question only
 *  when the question IS that shape. Measured before the anchoring (tools/rank/
 *  capability-gap-probe.mjs): "what is the average price of the cheapest
 *  item?" was answered with the bare cheapest price ($18), and "what is the
 *  total of all items and the tax?" was answered with the untaxed total —
 *  both certified, both false. A keyword match on a longer question is a
 *  shadow, and a shadow is a false certificate. */
function proofParams(prompt) {
  const rows = parseLedger(prompt);
  if (!rows.length) return null;
  const q = String(prompt).split(/\nq:\s*/i).pop()?.split(/\na:/i)[0]?.trim() ?? "";
  // The question without its trailing punctuation — every anchored pattern
  // below is written against this form.
  const qq = q.replace(/[?!.]+\s*$/, "").trim();

  // SHAPE GUARDS — see the block above. Each refuses a shape this layer does
  // not own, so the question can be answered by the layer that does (or
  // refused, which is a named gap rather than a false certificate).
  if (ORDINAL_RANK.test(q)) return null;                 // "the two cheapest"
  if (namesBothExtremes(q)) return null;                 // "cheapest and priciest"
  if (/\bexcept\b/i.test(q)) return null;                // "all items except …"
  if (RATIO_QUESTION.test(q)) return null;               // "how many times more"
  if (INCREASE_CLAUSE.test(q)) return null;              // "after a 10% increase"
  if (ASKS_FOR_NAME.test(q)) return null;                // "which ITEM is cheapest"

  // The flat layer has NO tax family at all: a tax clause is a composition.
  // Measured before this guard (tools/rank/capability-gap-probe.mjs):
  // "the price of alpha tee after 10% off with 8% tax" was answered by the
  // FLAT lookup with $120 — the bare price, ignoring BOTH hops — because the
  // flat lookup's name match was a substring match. A flat shape must name
  // exactly one operand (resolveExact) and must not claim a tax.
  if (/\d+(?:\.\d+)?\s*%\s*tax\b/i.test(q)) return null;
  // A discount clause that is not the flat single-item shape is a
  // composition. The flat pct shape is "… after N% off" and nothing after it.
  if (/\d+(?:\.\d+)?\s*%\s*off\b/i.test(qq) && !/after\s+\d+(?:\.\d+)?\s*%\s*off$/i.test(qq)) return null;
  // A compound tail ("... then 10% off") is a multi-hop plan. Measured before
  // this guard: "price of alpha after 20% off then an extra 10% off" answered
  // $80 (the first discount) instead of $72 — a silent sub-part answer.
  if (/\bthen\b[^\n]*?\d+(?:\.\d+)?\s*%/i.test(q)) return null;

  // ── the flat layer's six shapes, ANCHORED ────────────────────────────────
  let m = /^how much more is (?:the )?(.+?) than (?:the )?(.+?)$/i.exec(qq);
  if (m) {
    const a = resolveExact(rows, m[1]);
    const b = resolveExact(rows, m[2]);
    if (!a || !b || a === b) return null;
    return { op: "diff", rows, a: a.name, b: b.name };
  }
  if (/^(?:what(?: is|'s) the |)?(?:total|sum)(?: of all(?: the)?(?: items?)?| for all)?$/i.test(qq)) {
    return { op: "total", rows };
  }
  // A single item's discounted price: the NAMED form ("the price of the red
  // shorts college after 10% off") and the single-row form ("the price after
  // 10% off", unambiguous only when the ledger holds exactly one row).
  m = /^(?:what(?: is|'s) the price of|what does|how much is) (.+?) after (\d+(?:\.\d+)?)% off$/i.exec(qq);
  if (m) {
    const target = resolveExact(rows, m[1]) ?? (rows.length === 1 ? rows[0] : null);
    if (!target) return null;
    return { op: "pct", rows, target: target.name, percent: Number(m[2]) };
  }
  m = /^(?:what(?: is|'s) the price) after (\d+(?:\.\d+)?)% off$/i.exec(qq);
  if (m) {
    if (rows.length !== 1) return null;
    return { op: "pct", rows, target: rows[0].name, percent: Number(m[1]) };
  }
  // "second cheapest" / "second most expensive" belong to the extended layer
  // (promoted by the self-evolution loop) — the ORDINAL_RANK guard above
  // already refuses those shapes, so the flat layer cannot claim them.
  if (/^(?:which is|what(?: is|'s) the) (?:the )?(?:cheapest|lowest|least expensive)(?: item)?(?: price)?$/i.test(qq)) {
    return { op: "cheapest", rows };
  }
  if (/^(?:which is|what(?: is|'s) the) (?:the )?(?:most expensive|priciest|highest)(?: item)?(?: price)?$/i.test(qq)) {
    return { op: "priciest", rows };
  }
  m = /^(?:how much is|what(?: is|'s) the price of|what does)\s+(?:the\s+)?(.+?)(?:\s+cost)?$/i.exec(qq);
  if (m) {
    const row = resolveExact(rows, m[1]);
    if (!row) return null;
    return { op: "lookup", rows, target: row.name };
  }
  if (/^price$/i.test(qq) && rows.length === 1) {
    return { op: "lookup", rows, target: rows[0].name };
  }
  return null;
}

/** Recompute the answer from the certificate's operands. This function never
 * reads the prompt and never calls answerExact — that is what makes it a
 * check rather than a repetition. */
function recomputeProof(p) {
  const rows = p.rows;
  const prices = rows.map((r) => r.price);
  const one = (name) => {
    const hits = rows.filter((r) => r.name === name);
    return hits.length === 1 ? hits[0] : null;
  };
  switch (p.op) {
    case "lookup": {
      const r = one(p.target);
      return r ? `The price is ${money(r.price)} delivered.` : null;
    }
    case "cheapest":
      return `The price is ${money(Math.min(...prices))} delivered.`;
    case "priciest":
      return `The price is ${money(Math.max(...prices))} delivered.`;
    case "diff": {
      const a = one(p.a);
      const b = one(p.b);
      if (!a || !b) return null;
      return `${money(Math.abs(a.price - b.price))} more`;
    }
    case "total":
      return `The total is ${money(prices.reduce((s, x) => s + x, 0))} delivered.`;
    case "pct": {
      const r = one(p.target);
      if (!r || !Number.isFinite(p.percent)) return null;
      return `The price is ${money(Math.round(r.price * (100 - p.percent)) / 100)} delivered.`;
    }
    default:
      return null;
  }
}

/** Canonical bytes a certificate commits to. The input root covers EVERY row,
 * not just the rows an operation reads: a certificate that silently changes an
 * unused operand is still a different certificate, and verifyProof can reject
 * it without the prompt. */
function canonicalRows(rows) {
  return JSON.stringify(rows.map((r) => [r.name, r.price]));
}
function canonicalPrompt(prompt) {
  return String(prompt);
}

/** Verify a certificate on its own terms (arithmetic + commitment + digest
 * binding). This function never needs the prompt, so a certificate can be
 * checked by a third party that holds only the certificate. */
function verifyProof(proof) {
  if (!proof || proof.v !== 1) return false;
  if (!Array.isArray(proof.rows) || proof.rows.length === 0) return false;
  if (!proof.rows.every((r) => typeof r?.name === "string" && Number.isFinite(r?.price))) return false;
  if (typeof proof.inputRoot !== "string" || !/^[0-9a-f]{64}$/.test(proof.inputRoot)) return false;
  if (typeof proof.promptRoot !== "string" || !/^[0-9a-f]{64}$/.test(proof.promptRoot)) return false;
  if (proof.inputRoot !== sha256HexSync(canonicalRows(proof.rows))) return false;
  if (proof.weights !== ENTANGLED_DIGESTS.weights) return false;
  if (proof.engine !== ENTANGLED_DIGESTS.engine) return false;
  const want = recomputeProof(proof);
  return want !== null && want === proof.answer;
}

/** Verify a certificate AGAINST the prompt it claims to answer: the operands
 * must be the ones the prompt yields, the prompt bytes must match the
 * certificate's commitment, and the arithmetic must recompute. */
function verifyCertificate(prompt, cert) {
  if (!verifyProof(cert)) return false;
  if (cert.promptRoot !== sha256HexSync(canonicalPrompt(prompt))) return false;
  const params = proofParams(prompt);
  if (!params) return false;
  const sameRows = canonicalRows(params.rows) === canonicalRows(cert.rows);
  return sameRows
    && params.op === cert.op
    && (params.target ?? null) === (cert.target ?? null)
    && (params.a ?? null) === (cert.a ?? null)
    && (params.b ?? null) === (cert.b ?? null)
    && (params.percent ?? null) === (cert.percent ?? null);
}

/** A certified answer, or null when the system cannot prove one. Null is the
 * named refusal: the caller must not substitute an unverified guess. */
function certifiedAnswer(prompt) {
  const params = proofParams(prompt);
  if (!params) return null;
  const tool = answerExact(prompt);
  if (!tool) return null;
  const rows = params.rows.map((r) => ({ name: r.name, price: r.price }));
  const proof = {
    v: 1,
    op: params.op,
    rows,
    target: params.target,
    a: params.a,
    b: params.b,
    percent: params.percent,
    answer: tool.text,
    inputRoot: sha256HexSync(canonicalRows(rows)),
    promptRoot: sha256HexSync(canonicalPrompt(prompt)),
    weights: ENTANGLED_DIGESTS.weights,
    engine: ENTANGLED_DIGESTS.engine,
  };
  // Two independent paths must agree, or nothing is certified.
  if (recomputeProof(proof) !== tool.text) return null;
  if (!verifyCertificate(prompt, proof)) return null;
  return { text: tool.text, kind: tool.kind, method: "exact", verified: true, proof };
}

// ---------------------------------------------------------------------------
// VERIFIED COMPOSITION — reasoning as a chain of certified primitives.
//
// Today's answer to multi-step questions is sampled chain-of-thought: each
// hop is a guess, and errors compound silently. The future shape is the same
// rule as every other skill — a (generator, verifier) pair — applied to the
// CHAIN: each hop recomputes from operands, the composition is deterministic,
// and the certificate carries the whole plan. The model is never asked to
// reason; it is asked to propose, and the chain verifies.
// ---------------------------------------------------------------------------

/** The operands a composition certificate must carry. Plans: a base family
 * (cheapest | priciest | total | diff | second-min | second-max) followed by a
 * pct step. The second-* bases are self-evolution compositions: a promoted
 * primitive composed with the pct step. */
function proofParamsMultiHop(prompt) {
  const rows = parseLedger(prompt);
  if (!rows.length) return null;
  const q = String(prompt).split(/\nq:\s*/i).pop()?.split(/\na:/i)[0]?.trim() ?? "";

  // THREE-HOP PLANS: a base family, then a discount, then a tax. Two
  // independent rounding rules applied in sequence, so the certificate must
  // carry both, and a proof that drops either hop is a different (rejected)
  // proof. This is composition DEPTH, not another flat family.
  const pctOk = (n) => Number.isFinite(n) && n >= 0 && n <= 100;
  const taxOk = (n) => Number.isFinite(n) && n >= 0;
  const rateOk = (n) => Number.isFinite(n) && n > 0;
  // A named base resolves EXACTLY (case-insensitive, no fuzzy substring): an
  // ambiguous or missing name refuses rather than guesses. The flat layer's
  // fuzzy resolver once read the word "total" as a row named "a"; this path
  // never repeats that.
  const matchName = (phrase) => {
    const want = String(phrase).trim().replace(/^the\s+/i, "");
    if (!want) return null;
    const hits = rows.filter((r) => r.name.toLowerCase() === want.toLowerCase());
    return hits.length === 1 ? hits[0] : null;
  };

  let m3 = /^(?:what is|what's) the (cheapest|priciest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    const percent = Number(m3[2]);
    const tax = Number(m3[3]);
    if (!pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: [m3[1].toLowerCase(), "pct", "tax"], rows, percent, tax };
  }
  m3 = /^(?:what is|what's) the second (?:cheapest|lowest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    if (rows.length < 2) return null;
    const percent = Number(m3[1]);
    const tax = Number(m3[2]);
    if (!pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["second-min", "pct", "tax"], rows, percent, tax };
  }
  m3 = /^(?:what is|what's) the second (?:most expensive|priciest|highest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    if (rows.length < 2) return null;
    const percent = Number(m3[1]);
    const tax = Number(m3[2]);
    if (!pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["second-max", "pct", "tax"], rows, percent, tax };
  }
  m3 = /^what is the total after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    const percent = Number(m3[1]);
    const tax = Number(m3[2]);
    if (!pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["total", "pct", "tax"], rows, percent, tax };
  }
  m3 = /^how much more is (?:the )?(.+?) than (?:the )?(.+?) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    const a = resolveRow(rows, m3[1]);
    const b = resolveRow(rows, m3[2]);
    const percent = Number(m3[3]);
    const tax = Number(m3[4]);
    if (!a || !b || a === b || !pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["diff", "pct", "tax"], rows, a: a.name, b: b.name, percent, tax };
  }

  // TAX-FIRST PLANS: base → tax → pct. Order matters, not just the hop set:
  // tax-then-discount can differ from discount-then-tax by a cent (e.g. $0.83
  // at 5% tax then 10% off is $0.78, the reverse is $0.79), so the plan binds
  // the order and the certificate carries both operands.
  m3 = /^what is the (total|cheapest) with\s+(\d+(?:\.\d+)?)\s*%\s*tax\s+then\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const tax = Number(m3[2]);
    const percent = Number(m3[3]);
    if (!pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: [m3[1].toLowerCase(), "tax", "pct"], rows, percent, tax };
  }
  m3 = /^how much more is (?:the )?(.+?) than (?:the )?(.+?) with\s+(\d+(?:\.\d+)?)\s*%\s*tax\s+then\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const a = resolveRow(rows, m3[1]);
    const b = resolveRow(rows, m3[2]);
    const tax = Number(m3[3]);
    const percent = Number(m3[4]);
    if (!a || !b || a === b || !pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["diff", "tax", "pct"], rows, a: a.name, b: b.name, percent, tax };
  }

  // NAMED-ITEM PLANS: the base is a single row resolved exactly, then the
  // ordered tail applies. This closes the same silent-error shape at the base
  // hop: measured before this, "price of alpha after 20% off then an extra 10%
  // off" answered $80 (the first discount) instead of $72.
  m3 = /^what is the price of (?:the )?(.+?) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    const target = matchName(m3[1]);
    const percent = Number(m3[2]);
    const tax = Number(m3[3]);
    if (!target || !pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["name", "pct", "tax"], rows, a: target.name, percent, tax };
  }
  m3 = /^what is the price of (?:the )?(.+?) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const target = matchName(m3[1]);
    const percent = Number(m3[2]);
    const extra = Number(m3[3]);
    if (!target || !pctOk(percent) || !pctOk(extra)) return null;
    return { op: "hop", plan: ["name", "pct", "pct"], rows, a: target.name, percent, extra };
  }
  m3 = /^what is the price of (?:the )?(.+?) with\s+(\d+(?:\.\d+)?)\s*%\s*tax\s+then\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const target = matchName(m3[1]);
    const tax = Number(m3[2]);
    const percent = Number(m3[3]);
    if (!target || !pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["name", "tax", "pct"], rows, a: target.name, percent, tax };
  }

  // NAMED-ITEM PLANS, ONE HOP DEEPER: name → pct → pct → tax. Measured by the
  // gap map (tools/rank/capability-gap-probe.mjs): this shape was refused,
  // while its two-hop and three-hop siblings were answered.
  m3 = /^what is the price of (?:the )?(.+?) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    const target = matchName(m3[1]);
    const percent = Number(m3[2]);
    const extra = Number(m3[3]);
    const tax = Number(m3[4]);
    if (!target || !pctOk(percent) || !pctOk(extra) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["name", "pct", "pct", "tax"], rows, a: target.name, percent, extra, tax };
  }

  // FIVE-HOP PLAN: total → pct → tax → pct → rate. Four tail hops and three
  // roundings. Measured by the gap map: this shape was refused while its
  // four-hop siblings were answered. The plan — not the fields — decides the
  // order, so the certificate cannot drop or reorder a hop.
  m3 = /^what is the total after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\s+at a rate of\s+(\d+(?:\.\d+)?)\?*$/i.exec(q);
  if (m3) {
    const percent = Number(m3[1]);
    const tax = Number(m3[2]);
    const extra = Number(m3[3]);
    const rate = Number(m3[4]);
    if (!pctOk(percent) || !taxOk(tax) || !pctOk(extra) || !rateOk(rate)) return null;
    return { op: "hop", plan: ["total", "pct", "tax", "pct", "rate"], rows, percent, extra, tax, rate };
  }

  // RATE TAILS: the convert operator joins composition. The rate hop
  // multiplies the running value in integer cents — the same single rounding
  // as the extended convert family — and the order-reversed plan is distinct:
  // at $0.01, 30% off then ×1.5 is $0.02 while ×1.5 then 30% off is $0.01.
  m3 = /^what is the (total|cheapest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+at a rate of\s+(\d+(?:\.\d+)?)\?*$/i.exec(q);
  if (m3) {
    const percent = Number(m3[2]);
    const rate = Number(m3[3]);
    if (!pctOk(percent) || !rateOk(rate)) return null;
    return { op: "hop", plan: [m3[1].toLowerCase(), "pct", "rate"], rows, percent, rate };
  }
  m3 = /^how much more is (?:the )?(.+?) than (?:the )?(.+?) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+at a rate of\s+(\d+(?:\.\d+)?)\?*$/i.exec(q);
  if (m3) {
    const a = resolveRow(rows, m3[1]);
    const b = resolveRow(rows, m3[2]);
    const percent = Number(m3[3]);
    const rate = Number(m3[4]);
    if (!a || !b || a === b || !pctOk(percent) || !rateOk(rate)) return null;
    return { op: "hop", plan: ["diff", "pct", "rate"], rows, a: a.name, b: b.name, percent, rate };
  }
  m3 = /^what is the (total|cheapest) at a rate of\s+(\d+(?:\.\d+)?)\s+then\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const rate = Number(m3[2]);
    const percent = Number(m3[3]);
    if (!pctOk(percent) || !rateOk(rate)) return null;
    return { op: "hop", plan: [m3[1].toLowerCase(), "rate", "pct"], rows, percent, rate };
  }
  m3 = /^how much more is (?:the )?(.+?) than (?:the )?(.+?) at a rate of\s+(\d+(?:\.\d+)?)\s+then\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const a = resolveRow(rows, m3[1]);
    const b = resolveRow(rows, m3[2]);
    const rate = Number(m3[3]);
    const percent = Number(m3[4]);
    if (!a || !b || a === b || !pctOk(percent) || !rateOk(rate)) return null;
    return { op: "hop", plan: ["diff", "rate", "pct"], rows, a: a.name, b: b.name, percent, rate };
  }

  // FOUR-HOP PLANS: three tail hops with two discount nodes and one tax node,
  // in both orders. The verifier grammar already admits depth 4; these prompts
  // make it reachable and measured, with a rounding rule at each hop.
  m3 = /^what is the (total|cheapest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const percent = Number(m3[2]);
    const tax = Number(m3[3]);
    const extra = Number(m3[4]);
    if (!pctOk(percent) || !taxOk(tax) || !pctOk(extra)) return null;
    return { op: "hop", plan: [m3[1].toLowerCase(), "pct", "tax", "pct"], rows, percent, tax, extra };
  }
  m3 = /^how much more is (?:the )?(.+?) than (?:the )?(.+?) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const a = resolveRow(rows, m3[1]);
    const b = resolveRow(rows, m3[2]);
    const percent = Number(m3[3]);
    const tax = Number(m3[4]);
    const extra = Number(m3[5]);
    if (!a || !b || a === b || !pctOk(percent) || !taxOk(tax) || !pctOk(extra)) return null;
    return { op: "hop", plan: ["diff", "pct", "tax", "pct"], rows, a: a.name, b: b.name, percent, tax, extra };
  }
  m3 = /^what is the (total|cheapest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    const percent = Number(m3[2]);
    const extra = Number(m3[3]);
    const tax = Number(m3[4]);
    if (!pctOk(percent) || !pctOk(extra) || !taxOk(tax)) return null;
    return { op: "hop", plan: [m3[1].toLowerCase(), "pct", "pct", "tax"], rows, percent, extra, tax };
  }
  m3 = /^how much more is (?:the )?(.+?) than (?:the )?(.+?) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    const a = resolveRow(rows, m3[1]);
    const b = resolveRow(rows, m3[2]);
    const percent = Number(m3[3]);
    const extra = Number(m3[4]);
    const tax = Number(m3[5]);
    if (!a || !b || a === b || !pctOk(percent) || !pctOk(extra) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["diff", "pct", "pct", "tax"], rows, a: a.name, b: b.name, percent, extra, tax };
  }

  // BREADTH BASES: composition over the verified breadth primitives, not only
  // min/max/sum/diff. The base hop recomputes the median/average/top-k in
  // integer cents (the same formula as the extended layer), then the existing
  // discount/tax hops apply. A wrong base or a tampered k cannot certify.
  m3 = /^(?:what is|what's) the median after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    const percent = Number(m3[1]);
    const tax = Number(m3[2]);
    if (!pctOk(percent) || !taxOk(tax)) return null;
    return { op: "hop", plan: ["median", "pct", "tax"], rows, percent, tax };
  }

  // STACKED DISCOUNTS: base → pct → pct. A second discount is a distinct plan
  // from discount→tax even though both are three hops: the certificate must
  // carry `extra` (not `tax`), and the verifier rejects a proof that swaps or
  // drops a hop. Two roundings in sequence, so order and operands are bound.
  m3 = /^(?:what is|what's) the (cheapest|priciest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const percent = Number(m3[2]);
    const extra = Number(m3[3]);
    if (!pctOk(percent) || !pctOk(extra)) return null;
    return { op: "hop", plan: [m3[1].toLowerCase(), "pct", "pct"], rows, percent, extra };
  }
  m3 = /^what is the total after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const percent = Number(m3[1]);
    const extra = Number(m3[2]);
    if (!pctOk(percent) || !pctOk(extra)) return null;
    return { op: "hop", plan: ["total", "pct", "pct"], rows, percent, extra };
  }
  m3 = /^how much more is (?:the )?(.+?) than (?:the )?(.+?) after\s+(\d+(?:\.\d+)?)\s*%\s*off\s+then\s+(?:an\s+)?extra\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m3) {
    const a = resolveRow(rows, m3[1]);
    const b = resolveRow(rows, m3[2]);
    const percent = Number(m3[3]);
    const extra = Number(m3[4]);
    if (!a || !b || a === b || !pctOk(percent) || !pctOk(extra)) return null;
    return { op: "hop", plan: ["diff", "pct", "pct"], rows, a: a.name, b: b.name, percent, extra };
  }

  // Two-hop breadth composition: base (mean|median|top-k) → pct.
  let m = /^(?:what is|what's) the (?:average|mean) of the two cheapest after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) {
    if (rows.length < 2) return null;
    return { op: "hop", plan: ["two-cheapest-mean", "pct"], rows, percent: Number(m[1]) };
  }
  m = /^(?:what is|what's) the (?:average|mean) after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) return { op: "hop", plan: ["mean", "pct"], rows, percent: Number(m[1]) };
  m = /^(?:what is|what's) the median after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) return { op: "hop", plan: ["median", "pct"], rows, percent: Number(m[1]) };
  m = /^(?:what is|what's) the top\s+(\d+)\s+total after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) {
    const k = Number(m[1]);
    if (!Number.isInteger(k) || k < 1 || k > rows.length) return null;
    return { op: "hop", plan: ["topk", "pct"], rows, k, percent: Number(m[2]) };
  }

  // A BREADTH BASE with a single tax or rate tail: "the average with 8% tax",
  // "the median at a rate of 1.25". The breadth layer owns the base but has
  // no tail for it; the composition layer owns the tail. Measured by the gap
  // map: both shapes were answered by the breadth layer with the UNTAILED
  // base ($108 for the mean, $97.50 for the median) — certified, and wrong.
  m3 = /^what is the (average|mean|median) with\s+(\d+(?:\.\d+)?)\s*%\s*tax\?*$/i.exec(q);
  if (m3) {
    const tax = Number(m3[2]);
    if (!taxOk(tax)) return null;
    return { op: "hop", plan: [m3[1].toLowerCase() === "median" ? "median" : "mean", "tax"], rows, tax };
  }
  m3 = /^what is the (average|mean|median) at a rate of\s+(\d+(?:\.\d+)?)\?*$/i.exec(q);
  if (m3) {
    const rate = Number(m3[2]);
    if (!rateOk(rate)) return null;
    return { op: "hop", plan: [m3[1].toLowerCase() === "median" ? "median" : "mean", "rate"], rows, rate };
  }

  // RANKED-SUBSET AND RANGE BASES: the remaining verified breadth primitives as
  // the first hop, then pct — two/three cheapest, two priciest, first+last,
  // and range. Each base recomputes in integer cents; a short ledger refuses.
  m = /^(?:what is|what's) the total of the (two cheapest|two most expensive|three cheapest|four cheapest|three most expensive|first and last|cheapest and the most expensive) after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) {
    const family = {
      "two cheapest": "two-cheapest",
      "two most expensive": "two-priciest",
      "three cheapest": "three-cheapest",
      "four cheapest": "four-cheapest",
      "three most expensive": "three-priciest",
      "first and last": "first-last",
      "cheapest and the most expensive": "min-max",
    }[m[1].toLowerCase()];
    const need = { "three-cheapest": 3, "four-cheapest": 4, "three-priciest": 3 }[family] ?? 2;
    if (rows.length < need) return null;
    return { op: "hop", plan: [family, "pct"], rows, percent: Number(m[2]) };
  }
  m = /^(?:what is|what's) the third cheapest after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) {
    if (rows.length < 3) return null;
    return { op: "hop", plan: ["third-min", "pct"], rows, percent: Number(m[1]) };
  }
  m = /^(?:what is|what's) the range after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) return { op: "hop", plan: ["range", "pct"], rows, percent: Number(m[1]) };

  m = /^(?:what is|what's) the (cheapest|priciest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) return { op: "hop", plan: [m[1].toLowerCase(), "pct"], rows, percent: Number(m[2]) };

  m = /^(?:what is|what's) the second (?:cheapest|lowest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) {
    if (rows.length < 2) return null;
    return { op: "hop", plan: ["second-min", "pct"], rows, percent: Number(m[1]) };
  }
  m = /^(?:what is|what's) the second (?:most expensive|priciest|highest) after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) {
    if (rows.length < 2) return null;
    return { op: "hop", plan: ["second-max", "pct"], rows, percent: Number(m[1]) };
  }

  m = /^what is the total after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) return { op: "hop", plan: ["total", "pct"], rows, percent: Number(m[1]) };

  m = /^how much more is (?:the )?(.+?) than (?:the )?(.+?) after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
  if (m) {
    const a = resolveRow(rows, m[1]);
    const b = resolveRow(rows, m[2]);
    if (!a || !b || a === b) return null;
    return { op: "hop", plan: ["diff", "pct"], rows, a: a.name, b: b.name, percent: Number(m[3]) };
  }
  return null;
}

/** Recompute a composition from its plan — never reads the prompt, never
 * calls answerExact. base → pct, with the same cents formula as the flat
 * pct family so every hop uses one rounding rule. */
function recomputeMultiHop(p) {
  const prices = p.rows.map((r) => r.price);
  let base;
  switch (p.plan[0]) {
    case "cheapest": base = Math.min(...prices); break;
    case "priciest": base = Math.max(...prices); break;
    case "total": base = prices.reduce((s, x) => s + x, 0); break;
    case "mean": {
      // Same rounding as the extended layer: the average is computed in
      // integer cents, rounded to the cent, then expressed in dollars.
      const cents = prices.map((x) => Math.round(x * 100));
      base = Math.round(cents.reduce((s, x) => s + x, 0) / cents.length) / 100;
      break;
    }
    case "median": {
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      const n = cents.length;
      const mid = n % 2 ? cents[(n - 1) / 2] : (cents[n / 2 - 1] + cents[n / 2]) / 2;
      base = Math.round(mid) / 100;
      break;
    }
    case "topk": {
      if (!Number.isInteger(p.k) || p.k < 1 || p.k > prices.length) return null;
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      base = cents.slice(prices.length - p.k).reduce((s, x) => s + x, 0) / 100;
      break;
    }
    case "two-cheapest": {
      if (prices.length < 2) return null;
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      base = (cents[0] + cents[1]) / 100;
      break;
    }
    case "two-cheapest-mean": {
      if (prices.length < 2) return null;
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      base = (cents[0] + cents[1]) / 2 / 100;
      break;
    }
    case "two-priciest": {
      if (prices.length < 2) return null;
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      base = (cents[cents.length - 1] + cents[cents.length - 2]) / 100;
      break;
    }
    case "three-cheapest": {
      if (prices.length < 3) return null;
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      base = (cents[0] + cents[1] + cents[2]) / 100;
      break;
    }
    case "first-last": {
      if (prices.length < 2) return null;
      const cents = prices.map((x) => Math.round(x * 100));
      base = (cents[0] + cents[cents.length - 1]) / 100;
      break;
    }
    case "third-min": {
      if (prices.length < 3) return null;
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      base = cents[2] / 100;
      break;
    }
    case "four-cheapest": {
      if (prices.length < 4) return null;
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      base = cents.slice(0, 4).reduce((s, x) => s + x, 0) / 100;
      break;
    }
    case "three-priciest": {
      if (prices.length < 3) return null;
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      base = cents.slice(cents.length - 3).reduce((s, x) => s + x, 0) / 100;
      break;
    }
    case "min-max": {
      if (prices.length < 2) return null;
      const cents = prices.map((x) => Math.round(x * 100)).sort((a, b) => a - b);
      base = (cents[0] + cents[cents.length - 1]) / 100;
      break;
    }
    case "range": {
      const cents = prices.map((x) => Math.round(x * 100));
      base = (Math.max(...cents) - Math.min(...cents)) / 100;
      break;
    }
    case "second-min": {
      if (prices.length < 2) return null;
      base = [...prices].sort((a, b) => a - b)[1];
      break;
    }
    case "second-max": {
      if (prices.length < 2) return null;
      base = [...prices].sort((a, b) => b - a)[1];
      break;
    }
    case "diff": {
      const a = p.rows.find((r) => r.name === p.a);
      const b = p.rows.find((r) => r.name === p.b);
      if (!a || !b) return null;
      base = Math.abs(a.price - b.price);
      break;
    }
    case "name": {
      // Exactly one row must carry this exact name; ambiguity refuses.
      const hits = p.rows.filter((r) => r.name === p.a);
      if (hits.length !== 1) return null;
      base = hits[0].price;
      break;
    }
    default: return null;
  }
  // Walk the plan in order, in INTEGER CENTS end to end: each hop applies its
  // own round-half-up-to-the-cent rule to the running cent count. Working in
  // cents between hops (not float dollars) matters — a two-step float chain
  // can land an ulp below .5 and round the wrong way; measured at a 0.31%
  // drift rate over the eval's operand ranges before this was fixed. The
  // plan, not the fields, decides the order, so base→pct→tax and base→tax→pct
  // are different (and can differ by a cent). The first `pct` hop consumes
  // `percent`, the second consumes `extra`.
  let value = Math.round(base * 100);
  let pctSeen = 0;
  let hops = 0;
  for (let i = 1; i < p.plan.length; i += 1) {
    const hop = p.plan[i];
    if (hop === "pct") {
      const rate = pctSeen === 0 ? p.percent : (pctSeen === 1 ? p.extra : null);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) return null;
      value = Math.round((value * (100 - rate)) / 100);
      pctSeen += 1;
    } else if (hop === "tax") {
      if (!Number.isFinite(p.tax) || p.tax < 0) return null;
      value = Math.round((value * (100 + p.tax)) / 100);
    } else if (hop === "rate") {
      if (!Number.isFinite(p.rate) || p.rate <= 0) return null;
      value = Math.round(value * p.rate);
    } else {
      return null;
    }
    hops += 1;
  }
  // A composition is a base plus at least ONE tail hop. (The earlier rule
  // demanded a discount, which made a tax-only or rate-only tail impossible;
  // the new breadth-base tails — "the average with 8% tax" — need one.)
  if (hops < 1) return null;
  return `The price is ${money(value / 100)} delivered.`;
}

/** A certified multi-step answer, or null. The certificate carries the plan so
 * an independent verifier can walk it hop by hop. */
function certifiedMultiHop(prompt) {
  const params = proofParamsMultiHop(prompt);
  if (!params) return null;
  const rows = params.rows.map((r) => ({ name: r.name, price: r.price }));
  const answer = recomputeMultiHop({ ...params, rows });
  if (answer === null) return null;
  const proof = {
    v: 1,
    op: params.op,
    plan: params.plan,
    rows,
    target: null,
    a: params.a ?? null,
    b: params.b ?? null,
    k: params.k ?? null,
    percent: params.percent ?? null,
    tax: params.tax ?? null,
    extra: params.extra ?? null,
    rate: params.rate ?? null,
    answer,
    inputRoot: sha256HexSync(canonicalRows(rows)),
    promptRoot: sha256HexSync(canonicalPrompt(prompt)),
    weights: ENTANGLED_DIGESTS.weights,
    engine: ENTANGLED_DIGESTS.engine,
  };
  if (recomputeMultiHop(proof) !== answer) return null;
  const params2 = proofParamsMultiHop(prompt);
  const bound = params2
    && canonicalRows(params2.rows) === canonicalRows(proof.rows)
    && JSON.stringify(params2.plan) === JSON.stringify(proof.plan)
    && (params2.percent ?? null) === proof.percent
    && (params2.tax ?? null) === (proof.tax ?? null)
    && (params2.extra ?? null) === (proof.extra ?? null)
    && (params2.rate ?? null) === (proof.rate ?? null)
    && (params2.k ?? null) === (proof.k ?? null)
    && (params2.a ?? null) === proof.a
    && (params2.b ?? null) === proof.b;
  if (!bound) return null;
  return { text: answer, kind: "hop", method: "composition", verified: true, proof };
}

/** Verify a composition certificate: arithmetic recomputes, commitments hold,
 * and the plan re-derives from the prompt. */
function verifyMultiHopCertificate(prompt, proof) {
  if (!proof || proof.v !== 1 || proof.op !== "hop" || !Array.isArray(proof.plan)) return false;
  // A plan is a chain of hops that ends in the price. The base is plan[0];
  // the tail is 1–3 hops drawn from {pct, tax, rate}, with 1–2 discounts, at
  // most one tax, and at most one exchange-rate hop, so discount→tax,
  // tax→discount, discount→rate, rate→discount, and depth-4 mixes are all
  // shippable. What must hold is that the certificate carries exactly the
  // operands the plan names — `percent` always, `extra` iff two discount hops,
  // `tax` iff one tax hop, `rate` iff one rate hop.
  const hops = proof.plan.length;
  if (hops < 2 || hops > 5) return false;
  const tail = proof.plan.slice(1);
  const pctHops = tail.filter((h) => h === "pct").length;
  const taxHops = tail.filter((h) => h === "tax").length;
  const rateHops = tail.filter((h) => h === "rate").length;
  if (pctHops > 2) return false;
  if (taxHops > 1) return false;
  if (rateHops > 1) return false;
  if (pctHops + taxHops + rateHops !== tail.length) return false;
  if (pctHops + taxHops + rateHops < 1) return false;
  const hasTax = (proof.tax ?? null) !== null;
  const hasExtra = (proof.extra ?? null) !== null;
  const hasRate = (proof.rate ?? null) !== null;
  if (hasTax !== (taxHops === 1)) return false;
  if (hasExtra !== (pctHops === 2)) return false;
  if (hasRate !== (rateHops === 1)) return false;
  // The operands the plan names, and only those: a discount carries a
  // percent, a second discount carries the extra, and a plan with NO discount
  // carries no percent at all.
  if (pctHops >= 1 ? !Number.isFinite(proof.percent) : (proof.percent ?? null) !== null) return false;
  if (!Array.isArray(proof.rows) || proof.rows.length === 0) return false;
  if (!proof.rows.every((r) => typeof r?.name === "string" && Number.isFinite(r?.price))) return false;
  if (typeof proof.inputRoot !== "string" || proof.inputRoot !== sha256HexSync(canonicalRows(proof.rows))) return false;
  if (typeof proof.promptRoot !== "string" || proof.promptRoot !== sha256HexSync(canonicalPrompt(prompt))) return false;
  if (proof.weights !== ENTANGLED_DIGESTS.weights || proof.engine !== ENTANGLED_DIGESTS.engine) return false;
  if (recomputeMultiHop(proof) !== proof.answer) return false;
  const params = proofParamsMultiHop(prompt);
  return !!params
    && canonicalRows(params.rows) === canonicalRows(proof.rows)
    && JSON.stringify(params.plan) === JSON.stringify(proof.plan)
    && (params.percent ?? null) === proof.percent
    && (params.tax ?? null) === (proof.tax ?? null)
    && (params.extra ?? null) === (proof.extra ?? null)
    && (params.rate ?? null) === (proof.rate ?? null)
    && (params.k ?? null) === (proof.k ?? null)
    && (params.a ?? null) === proof.a
    && (params.b ?? null) === proof.b;
}

// ---------------------------------------------------------------------------
// VERIFIED PERCEPTION — a modality ships as (decoder, verifier), not a tower.
//
// Today's answer to "can it see?" is a vision tower trained on Petabytes.
// The future shape is the same rule again: perception is a stream of CLAIMS
// about the input, and the claims ship with a proof that they come from
// THOSE bytes. A bounded visual format (the same idea as a QR code: visual,
// machine-readable, byte-exact) carries the ledger; the decoder reads it;
// the verifier re-encodes and byte-compares; the certificate binds the
// image digest. Unbounded photographs stay a named refusal — a skill that
// cannot be verified is not a skill the system may ship.
// ---------------------------------------------------------------------------

const LEDGER_CODE_MAGIC = [0x52, 0x4c, 0x45, 0x44, 0x56, 0x31]; // "RLEDV1"
const LEDGER_CODE_WIDTH = 32;

/** FNV-1a over the payload. Multiplication by an odd prime is a bijection
 * mod 2^32, so any single-byte change is guaranteed to change the digest —
 * tampering with even one pixel is detectable, not reinterpretable. */
function fnv1a32(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    h = (h ^ bytes[i]) >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Encode ledger rows into the bounded visual format: grayscale modules,
 * 1 byte = 1 pixel. Header band (magic + duplicated 16-bit row count), then
 * per row a length byte, the name bytes, and a 16-bit big-endian price, then
 * a 32-bit FNV-1a integrity band over everything before it. */
function encodeLedgerCode(rows) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 0xffff) return null;
  const body = [];
  for (const r of rows) {
    if (typeof r?.name !== "string" || !Number.isFinite(r?.price)) return null;
    const nameBytes = new TextEncoder().encode(r.name);
    if (nameBytes.length === 0 || nameBytes.length > 255) return null;
    if (r.price < 0 || r.price > 0xffff || Math.floor(r.price) !== r.price) return null;
    body.push(nameBytes.length, ...nameBytes, (r.price >> 8) & 0xff, r.price & 0xff);
  }
  const bytes = new Uint8Array(10 + body.length + 4);
  bytes.set(LEDGER_CODE_MAGIC, 0);
  bytes[6] = (rows.length >> 8) & 0xff;
  bytes[7] = rows.length & 0xff;
  bytes[8] = (rows.length >> 8) & 0xff;
  bytes[9] = rows.length & 0xff;
  bytes.set(body, 10);
  const sum = fnv1a32(bytes.subarray(0, 10 + body.length));
  bytes[10 + body.length] = (sum >>> 24) & 0xff;
  bytes[10 + body.length + 1] = (sum >>> 16) & 0xff;
  bytes[10 + body.length + 2] = (sum >>> 8) & 0xff;
  bytes[10 + body.length + 3] = sum & 0xff;
  const height = Math.ceil(bytes.length / LEDGER_CODE_WIDTH);
  const modules = new Uint8Array(height * LEDGER_CODE_WIDTH);
  modules.set(bytes);
  return { width: LEDGER_CODE_WIDTH, height, bytes: modules };
}

/** Decode the bounded visual format. Refuses anything it cannot parse or
 * whose integrity band does not match — a decoder that guesses or silently
 * reinterprets a tampered image is exactly the failure mode this layer
 * exists to stop. */
function decodeLedgerCode(image) {
  const bytes = image instanceof Uint8Array ? image : null;
  if (!bytes || bytes.length < 14 || bytes.length % LEDGER_CODE_WIDTH !== 0) return null;
  for (let i = 0; i < LEDGER_CODE_MAGIC.length; i += 1) {
    if (bytes[i] !== LEDGER_CODE_MAGIC[i]) return null;
  }
  const count = (bytes[6] << 8) | bytes[7];
  if (count !== ((bytes[8] << 8) | bytes[9]) || count === 0) return null;
  const rows = [];
  let at = 10;
  for (let i = 0; i < count; i += 1) {
    if (at >= bytes.length) return null;
    const nameLen = bytes[at];
    at += 1;
    if (nameLen === 0 || at + nameLen + 2 > bytes.length) return null;
    const name = new TextDecoder().decode(bytes.subarray(at, at + nameLen));
    at += nameLen;
    const price = (bytes[at] << 8) | bytes[at + 1];
    at += 2;
    if (!name || !Number.isFinite(price)) return null;
    rows.push({ name, price });
  }
  const payloadEnd = at;
  const sum = fnv1a32(bytes.subarray(0, payloadEnd));
  const want = ((bytes[payloadEnd] << 24) | (bytes[payloadEnd + 1] << 16) | (bytes[payloadEnd + 2] << 8) | bytes[payloadEnd + 3]) >>> 0;
  if (sum !== want) return null;
  // every module after the integrity band must be padding: a modified pixel
  // is either a refused code or the same code, never a silent third option
  for (let i = payloadEnd + 4; i < bytes.length; i += 1) {
    if (bytes[i] !== 0) return null;
  }
  return rows;
}

/** Byte-exact round trip: the proof that these claims come from THOSE pixels. */
function verifyLedgerCode(image, rows) {
  const decoded = decodeLedgerCode(image);
  if (!decoded || canonicalRows(decoded) !== canonicalRows(rows)) return false;
  const reencoded = encodeLedgerCode(decoded);
  if (!reencoded || reencoded.bytes.length !== image.length) return false;
  for (let i = 0; i < image.length; i += 1) {
    if (reencoded.bytes[i] !== image[i]) return false;
  }
  return true;
}

/** A certified answer ABOUT AN IMAGE: decode the bounded visual format, then
 * certify over the decoded rows with the image digest bound into the proof. */
function certifiedImageAnswer(image, question) {
  const rows = decodeLedgerCode(image);
  if (!rows) return null;
  const prompt = `rows: ${rows.map((r) => `-${r.name}|$${r.price}`).join("\n")}\nq: ${question}\na: `;
  const cert = certifiedAnswer(prompt);
  if (!cert) return null;
  const proof = { ...cert.proof, image: sha256HexSync(image) };
  return { ...cert, image: proof.image, prompt, proof };
}

/** Verify an image certificate: the image digest matches, the decoded rows
 * re-encode byte-exactly, and the underlying certificate verifies. */
function verifyImageCertificate(image, question, cert) {
  if (!cert?.proof || typeof cert.proof.image !== "string") return false;
  if (cert.proof.image !== sha256HexSync(image)) return false;
  const rows = decodeLedgerCode(image);
  if (!rows || !verifyLedgerCode(image, rows)) return false;
  const prompt = `rows: ${rows.map((r) => `-${r.name}|$${r.price}`).join("\n")}\nq: ${question}\na: `;
  return cert.prompt === prompt && verifyCertificate(prompt, cert.proof);
}

// ---------------------------------------------------------------------------
// STANDARD PNG PERCEPTION — reading images any viewer can read.
//
// The bounded visual format above (RLEDV1) is RAREXT's OWN code: only this
// module can decode it. That is a good property for a tamper-evident format,
// and a DISQUALIFYING one for a fair comparison against a rival's vision
// tower — a rival handed an RLEDV1 code sees nothing, so any claim that
// RAREXT "sees better" would be the harness handing one side a private key.
//
// So this layer reads STANDARD PNG: the same bytes a browser, a phone or a
// hosted vision model reads. The decoder below is a complete PNG reader —
// zlib inflate, all five row filters, colour types 0/2/3/4/6 — in plain
// JavaScript, so it runs in this page with no server and no library.
//
// It answers questions whose answer is a FUNCTION OF THE PIXELS, so anyone
// (or anything) that can read a PNG can re-derive the answer from the same
// bytes. The certificate binds the image's sha256, so "the answer came from
// THESE pixels" is checkable rather than asserted.
//
// It is NOT a tower: it does not name objects, read text, or caption. It
// measures pixels. Everything it cannot decide, it refuses.
// ---------------------------------------------------------------------------

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// A malformed IHDR must not turn a tiny IDAT into an unbounded allocation.
// Sixteen million pixels allow a 4096×4096 image, with 64 MiB of RGBA output.
const PNG_MAX_PIXELS = 16777216;

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (PNG specification), over a chunk's type AND data. */
function pngCrc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = PNG_CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Adler-32 (RFC 1950) — the zlib stream's checksum. */
function adler32(bytes) {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** The DEFLATE length/distance tables (RFC 1951). */
const DEFLATE_LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
const DEFLATE_LEN_EXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
const DEFLATE_DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
const DEFLATE_DIST_EXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
const DEFLATE_CLC_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

/** A canonical Huffman table, in the layout that decodes one bit at a time. */
function buildHuffman(lengths) {
  const count = new Int32Array(16);
  for (const l of lengths) count[l] += 1;
  count[0] = 0;
  const offsets = new Int32Array(16);
  for (let i = 1; i < 16; i += 1) offsets[i] = offsets[i - 1] + count[i - 1];
  const symbols = new Int32Array(lengths.length);
  for (let sym = 0; sym < lengths.length; sym += 1) {
    if (lengths[sym]) {
      symbols[offsets[lengths[sym]]] = sym;
      offsets[lengths[sym]] += 1;
    }
  }
  return { count, symbols };
}

/** Inflate a raw DEFLATE stream (RFC 1951) into bytes. */
function inflateRaw(src, maxOutput) {
  let pos = 0;
  let bitBuf = 0;
  let bitCnt = 0;
  let out = new Uint8Array(Math.min(4096, Math.max(1, maxOutput)));
  let outLen = 0;

  const grow = (n) => {
    if (outLen + n > maxOutput) throw new Error("deflate: more output than the PNG declares");
    if (outLen + n <= out.length) return;
    let cap = out.length || Math.min(4096, maxOutput);
    while (cap < outLen + n) cap = Math.min(maxOutput, cap * 2);
    const next = new Uint8Array(cap);
    next.set(out.subarray(0, outLen));
    out = next;
  };
  const bits = (n) => {
    if (n === 0) return 0;
    while (bitCnt < n) {
      if (pos >= src.length) throw new Error("deflate: input ended");
      bitBuf = (bitBuf | (src[pos] << bitCnt)) >>> 0;
      pos += 1;
      bitCnt += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf = bitBuf >>> n;
    bitCnt -= n;
    return v;
  };
  const decode = (huff) => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len <= 15; len += 1) {
      code |= bits(1);
      const count = huff.count[len];
      if (code - first < count) return huff.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error("deflate: invalid huffman code");
  };

  const FIXED_LIT = (() => {
    const l = new Uint8Array(288);
    for (let i = 0; i < 144; i += 1) l[i] = 8;
    for (let i = 144; i < 256; i += 1) l[i] = 9;
    for (let i = 256; i < 280; i += 1) l[i] = 7;
    for (let i = 280; i < 288; i += 1) l[i] = 8;
    return buildHuffman(l);
  })();
  const FIXED_DIST = buildHuffman(new Uint8Array(30).fill(5));

  let final = 0;
  do {
    final = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0; bitCnt = 0;
      if (pos + 4 > src.length) throw new Error("deflate: truncated stored block");
      const len = src[pos] | (src[pos + 1] << 8);
      const nlen = src[pos + 2] | (src[pos + 3] << 8);
      pos += 4;
      if ((len ^ 0xffff) !== nlen) throw new Error("deflate: stored block length mismatch");
      if (pos + len > src.length) throw new Error("deflate: truncated stored data");
      grow(len);
      out.set(src.subarray(pos, pos + len), outLen);
      outLen += len;
      pos += len;
    } else if (type === 1 || type === 2) {
      let lit, dist;
      if (type === 1) {
        lit = FIXED_LIT; dist = FIXED_DIST;
      } else {
        const hlit = bits(5) + 257;
        const hdist = bits(5) + 1;
        const hclen = bits(4) + 4;
        const clc = new Uint8Array(19);
        for (let i = 0; i < hclen; i += 1) clc[DEFLATE_CLC_ORDER[i]] = bits(3);
        const clHuff = buildHuffman(clc);
        const lengths = new Uint8Array(hlit + hdist);
        let i = 0;
        while (i < lengths.length) {
          const sym = decode(clHuff);
          if (sym < 16) { lengths[i] = sym; i += 1; continue; }
          if (sym === 16) {
            if (i === 0) throw new Error("deflate: repeat with no previous length");
            const prev = lengths[i - 1];
            const repeat = 3 + bits(2);
            if (repeat > lengths.length - i) throw new Error("deflate: code-length repeat overruns the table");
            for (let k = 0; k < repeat; k += 1) { lengths[i] = prev; i += 1; }
          } else if (sym === 17) {
            const repeat = 3 + bits(3);
            if (repeat > lengths.length - i) throw new Error("deflate: zero repeat overruns the table");
            for (let k = 0; k < repeat; k += 1) { lengths[i] = 0; i += 1; }
          } else {
            const repeat = 11 + bits(7);
            if (repeat > lengths.length - i) throw new Error("deflate: long zero repeat overruns the table");
            for (let k = 0; k < repeat; k += 1) { lengths[i] = 0; i += 1; }
          }
        }
        lit = buildHuffman(lengths.subarray(0, hlit));
        dist = buildHuffman(lengths.subarray(hlit));
      }
      for (;;) {
        const sym = decode(lit);
        if (sym === 256) break;
        if (sym < 256) {
          grow(1);
          out[outLen] = sym; outLen += 1;
          continue;
        }
        const li = sym - 257;
        if (li >= DEFLATE_LEN_BASE.length) throw new Error("deflate: invalid length symbol");
        const length = DEFLATE_LEN_BASE[li] + bits(DEFLATE_LEN_EXTRA[li]);
        const dsym = decode(dist);
        if (dsym >= DEFLATE_DIST_BASE.length) throw new Error("deflate: invalid distance symbol");
        const distance = DEFLATE_DIST_BASE[dsym] + bits(DEFLATE_DIST_EXTRA[dsym]);
        if (distance > outLen) throw new Error("deflate: distance before start");
        grow(length);
        let from = outLen - distance;
        for (let k = 0; k < length; k += 1) { out[outLen] = out[from]; outLen += 1; from += 1; }
      }
    } else {
      throw new Error("deflate: reserved block type");
    }
  } while (!final);

  // Fewer than eight padding bits may remain. Any whole byte after the final
  // block is trailing data, not part of this DEFLATE stream.
  if (pos !== src.length) throw new Error("deflate: trailing compressed bytes");
  return out.subarray(0, outLen);
}

/** Inflate a zlib stream (RFC 1950), checking its Adler-32. */
function inflateZlib(src, maxOutput) {
  if (!src || src.length < 6) return null;
  const cmf = src[0], flg = src[1];
  if ((cmf & 0x0f) !== 8 || (cmf >>> 4) > 7) return null;
  if (((cmf << 8) | flg) % 31 !== 0) return null;
  if (flg & 0x20) return null; // a preset dictionary: refused, not guessed
  let raw;
  try { raw = inflateRaw(src.subarray(2, src.length - 4), maxOutput); } catch { return null; }
  const want = ((src[src.length - 4] << 24) | (src[src.length - 3] << 16) | (src[src.length - 2] << 8) | src[src.length - 1]) >>> 0;
  if (adler32(raw) !== want) return null;
  return raw;
}

const pngPaeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
};

/**
 * Decode a STANDARD PNG into RGBA pixels.
 *
 * @returns {{width:number,height:number,pixels:Uint8Array}|null}
 *   null when the bytes are not a PNG this reader covers. It REFUSES rather
 *   than guesses: an interlaced, 16-bit or corrupt PNG returns null, never a
 *   reinterpretation.
 */
function decodePng(bytes) {
  if (!bytes || bytes.length < 8) return null;
  for (let i = 0; i < 8; i += 1) if (bytes[i] !== PNG_SIGNATURE[i]) return null;

  let width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  let sawIhdr = false, sawIend = false, idatEnded = false;
  const idat = [];
  let idatBytes = 0;
  let palette = null;
  let trns = null;

  let at = 8;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) return null; // length, type, data and CRC
    const len = (bytes[at] << 24 | bytes[at + 1] << 16 | bytes[at + 2] << 8 | bytes[at + 3]) >>> 0;
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    const dataAt = at + 8;
    const crcAt = dataAt + len;
    if (crcAt + 4 > bytes.length) return null;
    const data = bytes.subarray(dataAt, crcAt);
    const wantedCrc = (bytes[crcAt] << 24 | bytes[crcAt + 1] << 16 | bytes[crcAt + 2] << 8 | bytes[crcAt + 3]) >>> 0;
    if (pngCrc32(bytes.subarray(at + 4, crcAt)) !== wantedCrc) return null;

    if (!sawIhdr && type !== "IHDR") return null;
    if (type === "IHDR") {
      if (sawIhdr || at !== 8 || len !== 13) return null;
      width = (data[0] << 24 | data[1] << 16 | data[2] << 8 | data[3]) >>> 0;
      height = (data[4] << 24 | data[5] << 16 | data[6] << 8 | data[7]) >>> 0;
      depth = data[8]; colorType = data[9];
      if (data[10] !== 0 || data[11] !== 0) return null;
      interlace = data[12];
      sawIhdr = true;
    } else if (type === "PLTE") {
      if (palette || idatBytes || len === 0 || len % 3 !== 0 || len > 768) return null;
      palette = data.slice();
      idatEnded = idatBytes > 0;
    } else if (type === "tRNS") {
      if (trns || idatBytes) return null;
      trns = data.slice();
      idatEnded = idatBytes > 0;
    } else if (type === "IDAT") {
      if (idatEnded) return null; // IDAT chunks are consecutive in a PNG
      idat.push(data);
      idatBytes += len;
      if (!Number.isSafeInteger(idatBytes)) return null;
    } else if (type === "IEND") {
      if (len !== 0 || !idatBytes) return null;
      sawIend = true;
      at = crcAt + 4;
      break;
    } else {
      // Unknown CRITICAL chunks cannot be ignored safely. Ancillary chunks can.
      if ((type.charCodeAt(0) & 0x20) === 0) return null;
      idatEnded = idatBytes > 0;
    }
    at = crcAt + 4;
  }
  if (!sawIhdr || !sawIend || at !== bytes.length || !width || !height) return null;
  if (interlace !== 0 || depth !== 8) return null;

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) return null;
  const pixelCount = width * height;
  if (!Number.isSafeInteger(pixelCount) || pixelCount > PNG_MAX_PIXELS) return null;
  if (colorType === 3 && !palette) return null;
  if (colorType !== 3 && trns && ((colorType === 0 && trns.length !== 2)
    || (colorType === 2 && trns.length !== 6) || colorType === 4 || colorType === 6)) return null;
  if (colorType === 3 && trns && palette && trns.length > palette.length / 3) return null;

  const stride = width * channels;
  const expected = height * (stride + 1);
  if (!Number.isSafeInteger(expected) || expected <= 0) return null;
  const compressed = new Uint8Array(idatBytes);
  let offset = 0;
  for (const chunk of idat) { compressed.set(chunk, offset); offset += chunk.length; }
  const raw = inflateZlib(compressed, expected);
  if (!raw || raw.length !== expected) return null;

  // Undo the per-row filters.
  const lines = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    const prev = dst - stride;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? lines[dst + x - channels] : 0;
      const b = y > 0 ? lines[prev + x] : 0;
      const c = (x >= channels && y > 0) ? lines[prev + x - channels] : 0;
      const v = raw[src + x];
      switch (filter) {
        case 0: lines[dst + x] = v; break;
        case 1: lines[dst + x] = (v + a) & 0xff; break;
        case 2: lines[dst + x] = (v + b) & 0xff; break;
        case 3: lines[dst + x] = (v + ((a + b) >> 1)) & 0xff; break;
        case 4: lines[dst + x] = (v + pngPaeth(a, b, c)) & 0xff; break;
        default: return null; // an unknown filter: refused
      }
    }
  }

  // Expand to RGBA.
  const pixels = new Uint8Array(pixelCount * 4);
  for (let i = 0, p = 0; i < pixelCount; i += 1, p += 4) {
    const o = i * channels;
    let r = 0, g = 0, b = 0, a = 255;
    if (colorType === 0) {
      r = g = b = lines[o];
      if (trns && lines[o] === (trns[0] << 8 | trns[1])) a = 0;
    } else if (colorType === 2) {
      r = lines[o]; g = lines[o + 1]; b = lines[o + 2];
      if (trns) {
        const kr = trns[0] << 8 | trns[1], kg = trns[2] << 8 | trns[3], kb = trns[4] << 8 | trns[5];
        if (r === kr && g === kg && b === kb) a = 0;
      }
    } else if (colorType === 3) {
      const idx = lines[o];
      if (idx * 3 + 2 >= palette.length) return null;
      r = palette[idx * 3]; g = palette[idx * 3 + 1]; b = palette[idx * 3 + 2];
      if (trns && idx < trns.length) a = trns[idx];
    } else if (colorType === 4) {
      r = g = b = lines[o]; a = lines[o + 1];
    } else {
      r = lines[o]; g = lines[o + 1]; b = lines[o + 2]; a = lines[o + 3];
    }
    pixels[p] = r; pixels[p + 1] = g; pixels[p + 2] = b; pixels[p + 3] = a;
  }
  return { width, height, pixels };
}

/** The named colors this layer measures. Their names are never a substring of
 *  one another, so "is it red" is never confused with "is it reddish". */
const PIXEL_COLORS = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 255, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  cyan: [0, 255, 255],
  magenta: [255, 0, 255],
};
const PIXEL_COLOR_NAMES = Object.keys(PIXEL_COLORS);

/** A color's RGB → its name, or null when it is not one of the named colors. */
function pixelColorName(r, g, b) {
  for (const name of PIXEL_COLOR_NAMES) {
    const c = PIXEL_COLORS[name];
    if (c[0] === r && c[1] === g && c[2] === b) return name;
  }
  return null;
}

/** The visible-pixel census of an image: counts per named color, plus the
 *  number of distinct visible colors. */
function pixelCensus(img) {
  const counts = new Map();
  let visible = 0;
  for (let i = 0; i < img.pixels.length; i += 4) {
    if (img.pixels[i + 3] < 128) continue; // transparent: not a visible pixel
    visible += 1;
    const key = `${img.pixels[i]},${img.pixels[i + 1]},${img.pixels[i + 2]}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let distinct = 0;
  let dominant = null;
  let dominantCount = 0;
  let tie = false;
  for (const [key, n] of counts) {
    distinct += 1;
    if (n > dominantCount) { dominant = key; dominantCount = n; tie = false; }
    else if (n === dominantCount) tie = true;
  }
  const named = new Map();
  for (const name of PIXEL_COLOR_NAMES) {
    const c = PIXEL_COLORS[name];
    named.set(name, counts.get(`${c[0]},${c[1]},${c[2]}`) ?? 0);
  }
  return { counts, visible, distinct, dominant, dominantCount, tie, named };
}

/** The answer contract for a pixel question is the BARE VALUE — "400", "red",
 *  "yes" — because that is the contract a free-text rival is scored on too.
 *  A descriptive sentence would be friendlier for a human and worse for a
 *  comparison: the same question has to be asked, and scored, identically. */
const PIXEL_INSTRUCTIONS = [
  "answer with only the number.",
  "answer with only the color name.",
  "answer with only yes or no.",
];

/**
 * Parse a pixel question into its family and parameters.
 *
 * The grammar is ANCHORED at both ends, for the same reason the ledger
 * grammars are: a shape may claim a question only when the question IS that
 * shape. A question with a trailing clause is a DIFFERENT question, and this
 * layer refuses it rather than answering the part it recognises.
 *
 * The ONE thing that may trail the question is an enumerated instruction
 * ("answer with only the number.") — the short-answer contract the same
 * question is put under when it is asked of a rival. It is a fixed list, not
 * a free-form clause, so the anchor still holds.
 */
function pixelQuestionParams(question) {
  let q = String(question ?? "").trim().toLowerCase();
  for (const ins of PIXEL_INSTRUCTIONS) {
    if (q.endsWith(` ${ins}`)) { q = q.slice(0, -(ins.length + 1)).trim(); break; }
  }
  q = q.replace(/[?!.]+\s*$/, "").trim();
  const colors = PIXEL_COLOR_NAMES.join("|");
  let m = /^how many pixels wide is the image$/.exec(q);
  if (m) return { kind: "png-width" };
  m = /^how many pixels tall is the image$/.exec(q);
  if (m) return { kind: "png-height" };
  m = /^how many pixels are there in total$/.exec(q);
  if (m) return { kind: "png-total" };
  m = new RegExp(`^how many distinct colors are in the image$`).exec(q);
  if (m) return { kind: "png-distinct" };
  m = new RegExp(`^how many (${colors}) pixels are in the image$`).exec(q);
  if (m) return { kind: "png-count-color", color: m[1] };
  m = new RegExp(`^what is the most common color in the image$`).exec(q);
  if (m) return { kind: "png-dominant" };
  m = new RegExp(`^does the image contain any (${colors}) pixels$`).exec(q);
  if (m) return { kind: "png-contains", color: m[1] };
  m = new RegExp(`^are there more (${colors}) pixels than (${colors}) pixels$`).exec(q);
  if (m) return { kind: "png-more", a: m[1], b: m[2] };
  return null;
}

/** Compute the answer to a pixel question from the image, or null when the
 *  question has no single decidable answer (a tie for the dominant color). */
function computePixelAnswer(img, params) {
  if (!img || !params) return null;
  const census = pixelCensus(img);
  switch (params.kind) {
    case "png-width": return String(img.width);
    case "png-height": return String(img.height);
    case "png-total": return String(img.width * img.height);
    case "png-distinct": return String(census.distinct);
    case "png-count-color": return String(census.named.get(params.color));
    case "png-dominant": {
      if (!census.dominant || census.tie) return null; // a tie has no single answer
      const name = pixelColorName(...census.dominant.split(",").map(Number));
      if (!name) return null; // the dominant color is not a named color
      return name;
    }
    case "png-contains": return census.named.get(params.color) > 0 ? "yes" : "no";
    case "png-more": return census.named.get(params.a) > census.named.get(params.b) ? "yes" : "no";
    default: return null;
  }
}

/**
 * A CERTIFIED ANSWER ABOUT A STANDARD PNG.
 *
 * The answer is a function of the pixels, the certificate binds the image's
 * sha256 AND the decoded raster's sha256, and the question's family and
 * parameters are carried in the proof — so a verifier re-decodes the bytes,
 * re-derives the answer, and checks that it is the SAME answer for the SAME
 * image. A tampered image, a tampered answer or a tampered parameter is
 * refused.
 */
function issuePixelCertificate(pngBytes, question) {
  const bytes = pngBytes instanceof Uint8Array ? pngBytes : null;
  if (!bytes) return null;
  const params = pixelQuestionParams(question);
  if (!params) return null;
  const img = decodePng(bytes);
  if (!img) return null;
  const text = computePixelAnswer(img, params);
  if (!text) return null;
  const proof = {
    image: sha256HexSync(bytes),
    raster: sha256HexSync(img.pixels),
    kind: params.kind,
    params: { ...params },
    answer: text,
  };
  return { text, proof };
}

/** Refuse an invalid or resource-exceeding image; never throw into the page. */
function certifiedPixelAnswer(pngBytes, question) {
  try { return issuePixelCertificate(pngBytes, question); } catch { return null; }
}

/** Verify a pixel certificate against the image bytes it claims to answer. */
function checkPixelCertificate(pngBytes, question, cert) {
  const bytes = pngBytes instanceof Uint8Array ? pngBytes : null;
  if (!bytes || !cert || !cert.proof || typeof cert.proof.image !== "string") return false;
  if (cert.proof.image !== sha256HexSync(bytes)) return false;
  const img = decodePng(bytes);
  if (!img) return false;
  if (cert.proof.raster !== sha256HexSync(img.pixels)) return false;
  const params = pixelQuestionParams(question);
  if (!params) return false;
  if (cert.proof.kind !== params.kind) return false;
  // The proof's parameters must be EXACTLY the question's parameters — the
  // same keys, the same values. A proof that carries an extra parameter is
  // refused, not tolerated: a certificate that says more than the question
  // asked is a certificate about a different question.
  const carried = cert.proof.params ?? {};
  const carriedKeys = Object.keys(carried).sort();
  const wantedKeys = Object.keys(params).sort();
  if (carriedKeys.length !== wantedKeys.length) return false;
  if (carriedKeys.some((k, i) => k !== wantedKeys[i])) return false;
  if (wantedKeys.some((k) => carried[k] !== params[k])) return false;
  const text = computePixelAnswer(img, params);
  if (!text) return false;
  return text === cert.text && text === cert.proof.answer;
}

function verifyPixelCertificate(pngBytes, question, cert) {
  try { return checkPixelCertificate(pngBytes, question, cert); } catch { return false; }
}

// ---------------------------------------------------------------------------
// VERIFIED BREADTH — new question families, each shipped with its verifier.
//
// The 200-task benchmark is frozen: adding families there would move a
// published number. New capability is additive and self-measuring instead.
// Every family below is a (generator, verifier) pair over integer cents, so a
// wrong answer cannot be certified and an ambiguous prompt cannot be guessed.
// ---------------------------------------------------------------------------

const EXT_FAMILIES = ["mean", "median", "range", "topk", "tax", "convert", "second-min", "second-max", "count-above", "count-below", "count-exact", "three-cheapest-sum", "two-cheapest-sum", "two-priciest-sum", "count-between", "first-last-sum",
  // Families added by the gap-map campaign (tools/rank/capability-gap-probe.mjs):
  // every one of them answers a shape the probe measured as a silent WRONG
  // answer or a named GAP. They are ADDITIVE — the sixteen promoted families
  // keep their exact questions, answers and certificates.
  "rank-min", "rank-max", "subset-sum-min", "subset-sum-max", "min-max-sum",
  "two-cheapest-mean", "all-but-priciest", "rank-diff-min", "rank-diff-max",
  "three-cheapest-mean", "three-cheapest-median", "two-cheapest-range",
  "count-items", "count-distinct", "name-of-min", "name-of-max"];
const toCents = (x) => Math.round(x * 100);

/** Ordinal POSITION words: index 0 = "first". An ordinal names a place in the
 * ranking ("the third cheapest" — one item, at rank 3). */
const ORDINAL_WORDS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
/** Cardinal COUNT words: index 0 = "zero". A cardinal names a number of items
 * ("the three cheapest" — the sum of the first three). The two never collide:
 * "third" and "three" are different words for different questions. */
const CARDINAL_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** Operands for the extended families, derived from the prompt alone.
 *
 *  The breadth layer's grammar is ANCHORED at both ends: a family may claim a
 *  question only when the question IS that family's shape. Measured before the
 *  anchoring (tools/rank/capability-gap-probe.mjs), every one of these was a
 *  certified answer to a DIFFERENT question:
 *
 *    "how many items cost more than $100 and less than $200?" → 3 items
 *    "what is the average price including tax?"              → $108
 *    "what is the top 2 total including tax?"                → $390
 *    "what is the total with 8% tax and discount?"            → $699.84
 *    "which item is the second cheapest?"                    → a PRICE
 *    "how many items are cheaper than the second cheapest?"  → a PRICE
 *
 *  A keyword match on a longer question is a shadow, and a shadow is a false
 *  certificate — worse than a gap, because it says "you need not trust me".
 */
function proofParamsExtended(prompt) {
  const rows = parseLedger(prompt);
  if (!rows.length) return null;
  const q = String(prompt).split(/\nq:\s*/i).pop()?.split(/\na:/i)[0]?.trim() ?? "";
  // The question without its trailing punctuation — every anchored pattern
  // below is written against this form.
  const qq = q.replace(/[?!.]+\s*$/, "").trim();

  // Any discount clause is a composition, owned by the composition layer.
  // Claiming it as a plain aggregation would be a wrong-family answer; a
  // compound tail ("... then 10% off") must refuse, not answer the sub-part.
  if (/\d+(?:\.\d+)?\s*%\s*off\b/i.test(qq)) return null;

  // ── the gap-map families ────────────────────────────────────────────────
  // Each of these answers a shape the gap map measured as a silent WRONG
  // answer or a named GAP. They are checked BEFORE the promoted families
  // below, because a family that fires first would answer a shape this layer
  // owns differently.

  // A RANKED DIFFERENCE comes FIRST: its question names a rank ("the third
  // cheapest"), and the rank family below would otherwise answer the PRICE
  // instead of the difference.
  let rk = /^how much more is the (second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) (?:cheapest|lowest) than the (?:cheapest|lowest)$/i.exec(qq);
  if (rk) {
    const k = ORDINAL_WORDS.indexOf(rk[1].toLowerCase()) + 1;
    if (!k || rows.length < k) return null;
    return { op: "ext", family: "rank-diff-min", rows, k };
  }
  rk = /^how much more is the (?:most expensive|priciest) than the (second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) (?:most expensive|priciest)$/i.exec(qq);
  if (rk) {
    const k = ORDINAL_WORDS.indexOf(rk[1].toLowerCase()) + 1;
    if (!k || rows.length < k) return null;
    return { op: "ext", family: "rank-diff-max", rows, k };
  }

  // A RANK POSITION — "the third cheapest price", "the third most expensive".
  rk = /^what(?: is|'s) the (third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) (?:cheapest|lowest) price$/i.exec(qq);
  if (rk) {
    const k = ORDINAL_WORDS.indexOf(rk[1].toLowerCase()) + 1;
    if (!k || rows.length < k) return null;
    return { op: "ext", family: "rank-min", rows, k };
  }
  rk = /^what(?: is|'s) the (third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) (?:most expensive|priciest|highest) price$/i.exec(qq);
  if (rk) {
    const k = ORDINAL_WORDS.indexOf(rk[1].toLowerCase()) + 1;
    if (!k || rows.length < k) return null;
    return { op: "ext", family: "rank-max", rows, k };
  }

  // A RANKED SUBSET SUM — "the total of the four cheapest prices". The
  // two/three-cheapest sums are owned by the promoted families further down;
  // this family starts at four cheapest and at three most expensive, so no
  // promoted family's question changes meaning.
  rk = /^what(?: is|'s) the total of the (four|five|six|seven|eight|nine|ten) cheapest prices$/i.exec(qq);
  if (rk) {
    const k = CARDINAL_WORDS.indexOf(rk[1].toLowerCase());
    if (!k || rows.length < k) return null;
    return { op: "ext", family: "subset-sum-min", rows, k };
  }
  rk = /^what(?: is|'s) the total of the (three|four|five|six|seven|eight|nine|ten) (?:most expensive|priciest) prices$/i.exec(qq);
  if (rk) {
    const k = CARDINAL_WORDS.indexOf(rk[1].toLowerCase());
    if (!k || rows.length < k) return null;
    return { op: "ext", family: "subset-sum-max", rows, k };
  }

  // BOTH ENDS AT ONCE — "the total of the cheapest and the most expensive".
  if (/^what(?: is|'s) the total of the cheapest and the (?:most expensive|priciest) prices$/i.test(qq)) {
    if (rows.length < 2) return null;
    return { op: "ext", family: "min-max-sum", rows };
  }

  // THE AVERAGE OF A SUBSET — "the average of the two cheapest prices".
  if (/^what(?: is|'s) the (?:average|mean) of the two cheapest prices$/i.test(qq)) {
    if (rows.length < 2) return null;
    return { op: "ext", family: "two-cheapest-mean", rows };
  }

  // MEAN / MEDIAN / RANGE OVER A RANKED SUBSET — the remaining three shapes the
  // gap map named. Each names its own subset; neither the plain mean/median/range
  // nor a subset SUM may answer for it.
  if (/^what(?: is|'s) the (?:average|mean) of the three cheapest prices$/i.test(qq)) {
    if (rows.length < 3) return null;
    return { op: "ext", family: "three-cheapest-mean", rows };
  }
  if (/^what(?: is|'s) the median of the three cheapest prices$/i.test(qq)) {
    if (rows.length < 3) return null;
    return { op: "ext", family: "three-cheapest-median", rows };
  }
  if (/^what(?: is|'s) the range of the two cheapest prices$/i.test(qq)) {
    if (rows.length < 2) return null;
    return { op: "ext", family: "two-cheapest-range", rows };
  }

  // EVERYTHING BUT ONE — "the total of all items except the most expensive".
  if (/^what(?: is|'s) the total of all items except the (?:most expensive|priciest)$/i.test(qq)) {
    if (rows.length < 2) return null;
    return { op: "ext", family: "all-but-priciest", rows };
  }

  // HOW MANY — the plain row count and the number of distinct prices.
  if (/^how many items are there$/i.test(qq)) {
    return { op: "ext", family: "count-items", rows };
  }
  if (/^how many distinct prices are there$/i.test(qq)) {
    return { op: "ext", family: "count-distinct", rows };
  }

  // WHICH ITEM — the NAME of the row at a rank: "which item is the cheapest?",
  // "which item is the second cheapest?", "what is the name of the cheapest
  // item?". A tie has no single answer, so the recompute refuses it (see
  // recomputeExtended). This family comes BEFORE the price families below,
  // because a price family would answer a name question with a price.
  let nm = /^(?:which (?:item|items|product|products) is the|what(?: is|'s) the name of the) (?:(second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) )?(?:cheapest|lowest)(?: item| items)?$/i.exec(qq);
  if (nm) {
    const k = nm[1] ? ORDINAL_WORDS.indexOf(nm[1].toLowerCase()) + 1 : 1;
    if (!k || rows.length < k) return null;
    return { op: "ext", family: "name-of-min", rows, k };
  }
  nm = /^(?:which (?:item|items|product|products) is the|what(?: is|'s) the name of the) (?:(second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) )?(?:most expensive|priciest|highest)(?: item| items)?$/i.exec(qq);
  if (nm) {
    const k = nm[1] ? ORDINAL_WORDS.indexOf(nm[1].toLowerCase()) + 1 : 1;
    if (!k || rows.length < k) return null;
    return { op: "ext", family: "name-of-max", rows, k };
  }

  // ── the promoted breadth families ───────────────────────────────────────
  // VERIFIED-BREADTH FAMILIES PROMOTED BY THE SELF-EVOLUTION LOOP
  // (scripts/self-evolve.mjs → headless opencode proposer → verified gate)
  if (/^what(?: is|'s) the second cheapest price$/i.test(qq)) {
    if (rows.length < 2) return null;
    return { op: "ext", family: "second-min", rows };
  }
  if (/^what(?: is|'s) the second most expensive price$/i.test(qq)) {
    if (rows.length < 2) return null;
    return { op: "ext", family: "second-max", rows };
  }
  let mth = /^how many items cost more than \$(\d+(?:\.\d+)?)$/i.exec(qq);
  if (mth) {
    const threshold = Number(mth[1]);
    if (!Number.isFinite(threshold) || threshold < 0) return null;
    return { op: "ext", family: "count-above", rows, threshold };
  }
  mth = /^how many items cost less than \$(\d+(?:\.\d+)?)$/i.exec(qq);
  if (mth) {
    const threshold = Number(mth[1]);
    if (!Number.isFinite(threshold) || threshold < 0) return null;
    return { op: "ext", family: "count-below", rows, threshold };
  }
  mth = /^how many items cost exactly \$(\d+(?:\.\d+)?)$/i.exec(qq);
  if (mth) {
    const threshold = Number(mth[1]);
    if (!Number.isFinite(threshold) || threshold < 0) return null;
    return { op: "ext", family: "count-exact", rows, threshold };
  }
  mth = /^how many items cost between \$(\d+(?:\.\d+)?) and \$(\d+(?:\.\d+)?)$/i.exec(qq);
  if (mth) {
    const lo = Number(mth[1]);
    const hi = Number(mth[2]);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi < 0) return null;
    return { op: "ext", family: "count-between", rows, lo, hi };
  }
  if (/^what(?: is|'s) the total of the two cheapest prices$/i.test(qq)) {
    if (rows.length < 2) return null;
    return { op: "ext", family: "two-cheapest-sum", rows };
  }
  if (/^what(?: is|'s) the total of the two (?:most expensive|priciest) prices$/i.test(qq)) {
    if (rows.length < 2) return null;
    return { op: "ext", family: "two-priciest-sum", rows };
  }
  if (/^what(?: is|'s) the total of the three cheapest prices$/i.test(qq)) {
    if (rows.length < 3) return null;
    return { op: "ext", family: "three-cheapest-sum", rows };
  }
  if (/^what(?: is|'s) the total of the first and last items$/i.test(qq)) {
    if (rows.length < 2) return null;
    return { op: "ext", family: "first-last-sum", rows };
  }

  // The plain aggregates. A weighted, geometric or harmonic mean is a
  // DIFFERENT operation over different operands — measured before the
  // anchoring, "the geometric mean of the prices" answered the plain
  // arithmetic mean ($108).
  if (/^what(?: is|'s) the (?:average|mean) price$/i.test(qq)) {
    return { op: "ext", family: "mean", rows };
  }
  if (/^what(?: is|'s) the median price$/i.test(qq)) {
    return { op: "ext", family: "median", rows };
  }
  if (/^what(?: is|'s) the (?:range|spread) of prices$/i.test(qq)) {
    return { op: "ext", family: "range", rows };
  }

  let m = /^what(?: is|'s) the top (\d+) total$/i.exec(qq);
  if (m) {
    const k = Number(m[1]);
    if (!Number.isInteger(k) || k < 1 || k > rows.length) return null;
    return { op: "ext", family: "topk", rows, k };
  }
  // The tax family answers "the total with N% tax" — the anchored form. A
  // COMPOUND tax is a composition: "the total with 8% tax then another 8%
  // tax" answered the FIRST hop ($699.84), a certified answer to a different
  // question.
  m = /^what(?: is|'s) the total with (\d+(?:\.\d+)?)% tax$/i.exec(qq);
  if (m) {
    const percent = Number(m[1]);
    if (!Number.isFinite(percent) || percent < 0) return null;
    return { op: "ext", family: "tax", rows, percent };
  }
  // The convert family converts the TOTAL: "the median at a rate of 1.25"
  // answered the converted total ($810) before the anchoring.
  m = /^what(?: is|'s) the total at a rate of (\d+(?:\.\d+)?)$/i.exec(qq);
  if (m) {
    const rate = Number(m[1]);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    return { op: "ext", family: "convert", rows, rate };
  }
  return null;
}

/** Recompute an extended answer from its operands, in integer cents. Never
 * reads the prompt and never calls answerExact. */
function recomputeExtended(p) {
  const list = p.rows.map((r) => toCents(r.price));
  if (!list.length || list.some((c) => !Number.isFinite(c))) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const n = list.length;
  switch (p.family) {
    case "mean": {
      const sum = list.reduce((s, x) => s + x, 0);
      return `The average is ${money(sum / n / 100)} delivered.`;
    }
    case "median": {
      const mid = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
      return `The median is ${money(mid / 100)} delivered.`;
    }
    case "range":
      return `The range is ${money((sorted[n - 1] - sorted[0]) / 100)} delivered.`;
    case "topk": {
      if (!Number.isInteger(p.k) || p.k < 1 || p.k > n) return null;
      const sum = sorted.slice(n - p.k).reduce((s, x) => s + x, 0);
      return `The top ${p.k} total is ${money(sum / 100)} delivered.`;
    }
    case "tax": {
      if (!Number.isFinite(p.percent) || p.percent < 0) return null;
      const total = list.reduce((s, x) => s + x, 0);
      const withTax = Math.round((total * (100 + p.percent)) / 100);
      return `The total with ${p.percent}% tax is ${money(withTax / 100)} delivered.`;
    }
    case "convert": {
      if (!Number.isFinite(p.rate) || p.rate <= 0) return null;
      const total = list.reduce((s, x) => s + x, 0);
      return `The converted total is ${money(Math.round(total * p.rate) / 100)} delivered.`;
    }
    case "second-min":
      if (n < 2) return null;
      return `The second cheapest is ${money(sorted[1] / 100)} delivered.`;
    case "second-max":
      if (n < 2) return null;
      return `The second most expensive is ${money(sorted[n - 2] / 100)} delivered.`;
    case "count-above": {
      if (!Number.isFinite(p.threshold) || p.threshold < 0) return null;
      const c = list.filter((x) => x > toCents(p.threshold)).length;
      return `${c} items cost more than ${money(p.threshold)}.`;
    }
    case "count-below": {
      if (!Number.isFinite(p.threshold) || p.threshold < 0) return null;
      const c = list.filter((x) => x < toCents(p.threshold)).length;
      return `${c} items cost less than ${money(p.threshold)}.`;
    }
    case "count-exact": {
      if (!Number.isFinite(p.threshold) || p.threshold < 0) return null;
      const c = list.filter((x) => x === toCents(p.threshold)).length;
      return `${c} items cost exactly ${money(p.threshold)}.`;
    }
    case "count-between": {
      if (!Number.isFinite(p.lo) || !Number.isFinite(p.hi) || p.lo < 0 || p.hi < 0) return null;
      const c = list.filter((x) => x >= toCents(p.lo) && x <= toCents(p.hi)).length;
      return `${c} items cost between ${money(p.lo)} and ${money(p.hi)}.`;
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
      return `The total of the first and last is ${money((list[0] + list[n - 1]) / 100)} delivered.`;
    // ── the gap-map families ───────────────────────────────────────────────
    case "rank-min": {
      if (!Number.isInteger(p.k) || p.k < 1 || p.k > n) return null;
      return `The ${ORDINAL_WORDS[p.k - 1]} cheapest is ${money(sorted[p.k - 1] / 100)} delivered.`;
    }
    case "rank-max": {
      if (!Number.isInteger(p.k) || p.k < 1 || p.k > n) return null;
      return `The ${ORDINAL_WORDS[p.k - 1]} most expensive is ${money(sorted[n - p.k] / 100)} delivered.`;
    }
    case "subset-sum-min": {
      if (!Number.isInteger(p.k) || p.k < 1 || p.k > n) return null;
      return `The total of the ${CARDINAL_WORDS[p.k]} cheapest is ${money(sorted.slice(0, p.k).reduce((s, x) => s + x, 0) / 100)} delivered.`;
    }
    case "subset-sum-max": {
      if (!Number.isInteger(p.k) || p.k < 1 || p.k > n) return null;
      return `The total of the ${CARDINAL_WORDS[p.k]} most expensive is ${money(sorted.slice(n - p.k).reduce((s, x) => s + x, 0) / 100)} delivered.`;
    }
    case "min-max-sum": {
      if (n < 2) return null;
      return `The total of the cheapest and the most expensive is ${money((sorted[0] + sorted[n - 1]) / 100)} delivered.`;
    }
    case "two-cheapest-mean": {
      if (n < 2) return null;
      return `The average of the two cheapest is ${money((sorted[0] + sorted[1]) / 2 / 100)} delivered.`;
    }
    case "three-cheapest-mean": {
      if (n < 3) return null;
      return `The average of the three cheapest is ${money((sorted[0] + sorted[1] + sorted[2]) / 3 / 100)} delivered.`;
    }
    case "three-cheapest-median": {
      if (n < 3) return null;
      return `The median of the three cheapest is ${money(sorted[1] / 100)} delivered.`;
    }
    case "two-cheapest-range": {
      if (n < 2) return null;
      return `The range of the two cheapest is ${money((sorted[1] - sorted[0]) / 100)} delivered.`;
    }
    case "all-but-priciest": {
      if (n < 2) return null;
      return `The total except the most expensive is ${money(sorted.slice(0, n - 1).reduce((s, x) => s + x, 0) / 100)} delivered.`;
    }
    case "rank-diff-min": {
      if (!Number.isInteger(p.k) || p.k < 2 || p.k > n) return null;
      return `${money((sorted[p.k - 1] - sorted[0]) / 100)} more`;
    }
    case "rank-diff-max": {
      if (!Number.isInteger(p.k) || p.k < 2 || p.k > n) return null;
      return `${money((sorted[n - 1] - sorted[n - p.k]) / 100)} more`;
    }
    case "count-items":
      return `There are ${n} items.`;
    case "count-distinct":
      return `There are ${new Set(list).size} distinct prices.`;
    case "name-of-min": {
      // A TIE has no single answer: the question "which item is cheapest" has
      // two right answers when two rows share the lowest price, so the family
      // refuses rather than picking one. The same holds at every rank — the
      // k-th cheapest price must be held by exactly ONE row, otherwise the
      // question names two rows and has no single answer.
      if (!Number.isInteger(p.k) || p.k < 1 || p.k > n) return null;
      const price = sorted[p.k - 1];
      if (list.filter((x) => x === price).length !== 1) return null;
      const row = p.rows.find((r) => toCents(r.price) === price);
      if (!row) return null;
      const label = p.k === 1 ? "cheapest" : `${ORDINAL_WORDS[p.k - 1]} cheapest`;
      return `The ${label} item is ${row.name}.`;
    }
    case "name-of-max": {
      if (!Number.isInteger(p.k) || p.k < 1 || p.k > n) return null;
      const price = sorted[n - p.k];
      if (list.filter((x) => x === price).length !== 1) return null;
      const row = p.rows.find((r) => toCents(r.price) === price);
      if (!row) return null;
      const label = p.k === 1 ? "most expensive" : `${ORDINAL_WORDS[p.k - 1]} most expensive`;
      return `The ${label} item is ${row.name}.`;
    }
    default:
      return null;
  }
}

/** A certified extended answer, or null. */
function certifiedExtended(prompt) {
  const params = proofParamsExtended(prompt);
  if (!params) return null;
  const rows = params.rows.map((r) => ({ name: r.name, price: r.price }));
  const answer = recomputeExtended({ ...params, rows });
  if (answer === null) return null;
  const proof = {
    v: 1,
    op: "ext",
    family: params.family,
    rows,
    k: params.k ?? null,
    percent: params.percent ?? null,
    rate: params.rate ?? null,
    threshold: params.threshold ?? null,
    lo: params.lo ?? null,
    hi: params.hi ?? null,
    answer,
    inputRoot: sha256HexSync(canonicalRows(rows)),
    promptRoot: sha256HexSync(canonicalPrompt(prompt)),
    weights: ENTANGLED_DIGESTS.weights,
    engine: ENTANGLED_DIGESTS.engine,
  };
  if (recomputeExtended(proof) !== answer) return null;
  if (!verifyExtendedCertificate(prompt, proof)) return null;
  return { text: answer, kind: "ext", method: "exact", verified: true, proof };
}

/** Verify an extended certificate: arithmetic, commitments, digest binding,
 * and the family/operands re-derived from the prompt. */
function verifyExtendedCertificate(prompt, proof) {
  if (!proof || proof.v !== 1 || proof.op !== "ext") return false;
  if (!EXT_FAMILIES.includes(proof.family)) return false;
  if (!Array.isArray(proof.rows) || proof.rows.length === 0) return false;
  if (!proof.rows.every((r) => typeof r?.name === "string" && Number.isFinite(r?.price))) return false;
  if (typeof proof.inputRoot !== "string" || proof.inputRoot !== sha256HexSync(canonicalRows(proof.rows))) return false;
  if (typeof proof.promptRoot !== "string" || proof.promptRoot !== sha256HexSync(canonicalPrompt(prompt))) return false;
  if (proof.weights !== ENTANGLED_DIGESTS.weights || proof.engine !== ENTANGLED_DIGESTS.engine) return false;
  if (recomputeExtended(proof) !== proof.answer) return false;
  const params = proofParamsExtended(prompt);
  return !!params
    && params.family === proof.family
    && canonicalRows(params.rows) === canonicalRows(proof.rows)
    && (params.k ?? null) === proof.k
    && (params.percent ?? null) === proof.percent
    && (params.rate ?? null) === proof.rate
    && (params.threshold ?? null) === (proof.threshold ?? null)
    && (params.lo ?? null) === (proof.lo ?? null)
    && (params.hi ?? null) === (proof.hi ?? null);
}

// ---------------------------------------------------------------------------
// VERIFIED FORMAL REASONING — soundness is only available on formal fragments.
//
// The research finding (docs/RESEARCH-VERIFIERS.md) is that natural-language
// verifiers — reward models, LLM judges, self-consistency — are heuristics with
// measured false-accept rates, while formal checkers are sound but only over a
// formal language. This layer is the constructive half of that finding: two
// fragments with decidable, exhaustive certificates.
//
//   1. Propositional logic (≤ 8 variables): a truth-table certificate. The
//      verifier re-enumerates all 2^n assignments and checks every row, so the
//      answer is sound AND complete for the fragment.
//   2. Linear integer equations over a declared finite interval: an
//      enumeration certificate. The verifier re-enumerates the interval, so
//      the solution set is exact within the bound.
//
// Neither claims general reasoning. Both make the boundary measurable: inside
// the fragment, 0 false accepts; outside it, refusal.
// ---------------------------------------------------------------------------

const LOGIC_MAX_VARS = 8;

function tokenizeLogic(src) {
  const tokens = [];
  const s = String(src);
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i += 1; continue; }
    if (s.startsWith("<->", i)) { tokens.push({ t: "iff" }); i += 3; continue; }
    if (s.startsWith("->", i)) { tokens.push({ t: "imp" }); i += 2; continue; }
    if (c === "&") { tokens.push({ t: "and" }); i += 1; continue; }
    if (c === "|") { tokens.push({ t: "or" }); i += 1; continue; }
    if (c === "!") { tokens.push({ t: "not" }); i += 1; continue; }
    if (c === "(") { tokens.push({ t: "lp" }); i += 1; continue; }
    if (c === ")") { tokens.push({ t: "rp" }); i += 1; continue; }
    const m = /^[a-z][a-z0-9]*/i.exec(s.slice(i));
    if (m) { tokens.push({ t: "var", name: m[0].toLowerCase() }); i += m[0].length; continue; }
    return null;
  }
  return tokens.length ? tokens : null;
}

function parseLogic(src) {
  const tokens = tokenizeLogic(src);
  if (!tokens) return null;
  let at = 0;
  const peek = () => tokens[at];
  const eat = (t) => (tokens[at]?.t === t ? (at += 1, true) : false);

  function iff() {
    let left = imp();
    if (!left) return null;
    while (peek()?.t === "iff") { at += 1; const right = imp(); if (!right) return null; left = { k: "iff", a: left, b: right }; }
    return left;
  }
  function imp() {
    const left = or();
    if (!left) return null;
    if (peek()?.t === "imp") { at += 1; const right = imp(); if (!right) return null; return { k: "imp", a: left, b: right }; }
    return left;
  }
  function or() {
    let left = and();
    if (!left) return null;
    while (peek()?.t === "or") { at += 1; const right = and(); if (!right) return null; left = { k: "or", a: left, b: right }; }
    return left;
  }
  function and() {
    let left = unary();
    if (!left) return null;
    while (peek()?.t === "and") { at += 1; const right = unary(); if (!right) return null; left = { k: "and", a: left, b: right }; }
    return left;
  }
  function unary() {
    if (eat("not")) { const inner = unary(); return inner ? { k: "not", a: inner } : null; }
    if (eat("lp")) { const inner = iff(); if (!inner || !eat("rp")) return null; return inner; }
    const tok = peek();
    if (tok?.t === "var") { at += 1; return { k: "var", name: tok.name }; }
    return null;
  }

  const ast = iff();
  return ast && at === tokens.length ? ast : null;
}

function evalLogic(ast, env) {
  switch (ast.k) {
    case "var": return env[ast.name];
    case "not": return !evalLogic(ast.a, env);
    case "and": return evalLogic(ast.a, env) && evalLogic(ast.b, env);
    case "or": return evalLogic(ast.a, env) || evalLogic(ast.b, env);
    case "imp": return !evalLogic(ast.a, env) || evalLogic(ast.b, env);
    case "iff": return evalLogic(ast.a, env) === evalLogic(ast.b, env);
    default: return false;
  }
}

function logicVars(ast, set = new Set()) {
  if (ast.k === "var") set.add(ast.name);
  else if (ast.k === "not") logicVars(ast.a, set);
  else { logicVars(ast.a, set); logicVars(ast.b, set); }
  return set;
}

/** Every assignment, in lexicographic order (first variable most significant). */
function logicTable(ast, vars) {
  const rows = [];
  const n = vars.length;
  for (let mask = 0; mask < (1 << n); mask += 1) {
    const env = {};
    const values = [];
    for (let i = 0; i < n; i += 1) {
      const v = !!((mask >> (n - 1 - i)) & 1);
      env[vars[i]] = v;
      values.push(v);
    }
    rows.push({ values, result: evalLogic(ast, env) });
  }
  return rows;
}

const LOGIC_ANSWER = {
  tautology: "The formula is a tautology.",
  contradiction: "The formula is a contradiction.",
  satisfiable: "The formula is satisfiable.",
};

function proofParamsLogic(prompt) {
  const m = /^\s*formula:\s*(.+)$/im.exec(String(prompt));
  if (!m) return null;
  const formula = m[1].trim();
  const ast = parseLogic(formula);
  if (!ast) return null;
  const vars = [...logicVars(ast)].sort();
  if (!vars.length || vars.length > LOGIC_MAX_VARS) return null;
  const q = String(prompt).split(/\nq:\s*/i).pop()?.split(/\na:/i)[0]?.trim() ?? "";
  const lower = q.toLowerCase();
  let claim = null;
  if (/tautolog/i.test(lower)) claim = "tautology";
  else if (/contradiction|unsatisfiable/i.test(lower)) claim = "contradiction";
  else if (/satisfiable|consistent/i.test(lower)) claim = "satisfiable";
  if (!claim) return null;
  return { op: "logic", claim, formula, vars, ast };
}

function logicClaimHolds(claim, rows) {
  if (claim === "tautology") return rows.every((r) => r.result);
  if (claim === "contradiction") return rows.every((r) => !r.result);
  if (claim === "satisfiable") return rows.some((r) => r.result);
  return false;
}

function recomputeLogic(p) {
  if (!LOGIC_ANSWER[p.claim]) return null;
  const ast = parseLogic(p.formula);
  if (!ast) return null;
  const vars = [...logicVars(ast)].sort();
  if (!vars.length || vars.length > LOGIC_MAX_VARS) return null;
  if (JSON.stringify(vars) !== JSON.stringify(p.vars)) return null;
  const table = logicTable(ast, vars);
  if (JSON.stringify(table) !== JSON.stringify(p.table)) return null;
  if (!logicClaimHolds(p.claim, table)) return null;
  return LOGIC_ANSWER[p.claim];
}

function certifiedLogic(prompt) {
  const params = proofParamsLogic(prompt);
  if (!params) return null;
  const table = logicTable(params.ast, params.vars);
  if (!logicClaimHolds(params.claim, table)) return null;
  const proof = {
    v: 1,
    op: "logic",
    claim: params.claim,
    formula: params.formula,
    vars: params.vars,
    table,
    answer: LOGIC_ANSWER[params.claim],
    inputRoot: sha256HexSync(String(params.formula)),
    promptRoot: sha256HexSync(canonicalPrompt(prompt)),
    weights: ENTANGLED_DIGESTS.weights,
    engine: ENTANGLED_DIGESTS.engine,
  };
  if (recomputeLogic(proof) !== proof.answer) return null;
  if (!verifyLogicCertificate(prompt, proof)) return null;
  return { text: proof.answer, kind: "logic", method: "exact", verified: true, proof };
}

function verifyLogicCertificate(prompt, proof) {
  if (!proof || proof.v !== 1 || proof.op !== "logic") return false;
  if (!LOGIC_ANSWER[proof.claim]) return false;
  if (typeof proof.formula !== "string" || !proof.formula.trim()) return false;
  if (!Array.isArray(proof.vars) || proof.vars.length === 0 || proof.vars.length > LOGIC_MAX_VARS) return false;
  if (!proof.vars.every((v) => typeof v === "string" && /^[a-z][a-z0-9]*$/.test(v))) return false;
  if (new Set(proof.vars).size !== proof.vars.length) return false;
  if (!Array.isArray(proof.table) || proof.table.length !== 1 << proof.vars.length) return false;
  if (!proof.table.every((r) => Array.isArray(r?.values) && r.values.length === proof.vars.length
    && r.values.every((v) => typeof v === "boolean") && typeof r.result === "boolean")) return false;
  if (typeof proof.inputRoot !== "string" || proof.inputRoot !== sha256HexSync(String(proof.formula))) return false;
  if (typeof proof.promptRoot !== "string" || proof.promptRoot !== sha256HexSync(canonicalPrompt(prompt))) return false;
  if (proof.weights !== ENTANGLED_DIGESTS.weights || proof.engine !== ENTANGLED_DIGESTS.engine) return false;
  if (recomputeLogic(proof) !== proof.answer) return false;
  const params = proofParamsLogic(prompt);
  return !!params
    && params.formula === proof.formula
    && params.claim === proof.claim
    && JSON.stringify(params.vars) === JSON.stringify(proof.vars);
}

// --- integer equations over a declared finite interval -----------------------
//
// One enumeration certificate covers THREE equation shapes. Each shape has its
// own parse, its own operands, and its own grammar in the proof, and the
// certificate NAMES the shape ("kind"), so a verifier cannot read a
// quadratic's coefficients as a linear equation's.
//
//   linear     a*x + b = c
//   quadratic  a*x^2 + b*x + c = 0
//   modular    x mod m = r
//   cubic      a*x^3 + b*x^2 + c*x + d = 0
//   exponential base^x = r, with an integer base > 1
//
// Soundness AND completeness are both decidable here: the solution set is a
// finite set over a declared interval, and the verifier RE-ENUMERATES (or, for
// a positive base, factors the RHS by repeated division) rather than trusting
// the certificate.

const LINEAR_MAX_SPAN = 20000;
const QUAD_MAX_COEF = 1000;
const QUAD_MAX_CONST = 1000000;
const MOD_MAX = 1000000;
const CUBIC_MAX_COEF = 1000;
const CUBIC_MAX_QUAD = 10000;
const CUBIC_MAX_LINEAR = 1000000;
const CUBIC_MAX_CONST = 1000000000000;
const EXP_MAX_BASE = 99;
const EXP_MAX_LOG = 1000;

/** A coefficient token: "" or "+" means +1, "-" means -1, "3" means 3. */
function signedCoeff(tok) {
  if (tok === undefined || tok === null) return null;
  let t = String(tok);
  if (t.endsWith("x")) t = t.slice(0, -1);
  if (t === "" || t === "+") return 1;
  if (t === "-") return -1;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
}

function parseLinear(src) {
  const s = String(src).replace(/\s+/g, "");

  // MODULAR — x mod m = r. The remainder is the mathematical one (always in
  // [0, m)), so the negative interval needs no special case.
  let m = /^xmod(\d+)=([+-]?\d+)$/.exec(s);
  if (m) {
    const mod = Number(m[1]);
    const rem = Number(m[2]);
    if (!Number.isSafeInteger(mod) || mod < 1 || mod > MOD_MAX) return null;
    if (!Number.isSafeInteger(rem)) return null;
    return { kind: "modular", mod, rem };
  }

  // QUADRATIC — a?x^2 (+ b?x)? (+ c)? = d, normalised to a*x^2 + b*x + c = 0.
  m = /^([+-]?\d*)x\^2((?:[+-](?:\d+)?)x)?((?:[+-]\d+))?=([+-]?\d+)$/.exec(s);
  if (m) {
    const qa = signedCoeff(m[1]);
    const qb = m[2] === undefined ? 0 : signedCoeff(m[2]);
    const qc = m[3] === undefined ? 0 : signedCoeff(m[3]);
    const d = Number(m[4]);
    if (qa === null || qb === null || qc === null || !Number.isSafeInteger(d)) return null;
    if (qa === 0 || Math.abs(qa) > QUAD_MAX_COEF) return null;
    if (Math.abs(qb) > QUAD_MAX_COEF * 100 || Math.abs(qc - d) > QUAD_MAX_CONST) return null;
    return { kind: "quadratic", qa, qb, qc: qc - d };
  }

  // CUBIC — a?x^3 (b?x^2)? (c?x)? (d?) = r, normalised to ... = 0.
  m = /^([+-]?\d*)x\^3((?:[+-]\d*)x\^2)?((?:[+-]\d*)x)?((?:[+-]\d+))?=([+-]?\d+)$/.exec(s);
  if (m) {
    const cubicCoeff = (tok, suffix) => {
      if (tok === undefined) return 0;
      let t = String(tok).slice(0, -suffix.length);
      if (t === "" || t === "+") return 1;
      if (t === "-") return -1;
      const n = Number(t);
      return Number.isSafeInteger(n) ? n : null;
    };
    const ca = signedCoeff(m[1]);
    const cb = cubicCoeff(m[2], "x^2");
    const cc = cubicCoeff(m[3], "x");
    const cd = m[4] === undefined ? 0 : signedCoeff(m[4]);
    const rhs = Number(m[5]);
    if (!Number.isSafeInteger(ca) || !Number.isSafeInteger(cb) || !Number.isSafeInteger(cc)
      || !Number.isSafeInteger(cd) || !Number.isSafeInteger(rhs)) return null;
    if (ca === 0 || Math.abs(ca) > CUBIC_MAX_COEF || Math.abs(cb) > CUBIC_MAX_QUAD
      || Math.abs(cc) > CUBIC_MAX_LINEAR || Math.abs(cd - rhs) > CUBIC_MAX_CONST) return null;
    return { kind: "cubic", ca, cb, cc, cd: cd - rhs };
  }

  // EXPONENTIAL — an integer base > 1 raised to x. A factor certificate is
  // exact: the only integer solutions are exponents in the factor chain.
  m = /^(\d+)\^x=([+-]?\d+)$/.exec(s);
  if (m) {
    const base = Number(m[1]);
    const rhs = Number(m[2]);
    if (!Number.isSafeInteger(base) || base <= 1 || base > EXP_MAX_BASE) return null;
    if (!Number.isSafeInteger(rhs)) return null;
    return { kind: "exponential", base, rhs };
  }

  // LINEAR — a?x (+ b)? = c.
  m = /^([+-]?\d*)x(?:([+-]\d+))?=([+-]?\d+)$/.exec(s);
  if (!m) return null;
  const a = signedCoeff(m[1]);
  const b = m[2] ? Number(m[2]) : 0;
  const c = Number(m[3]);
  if (a === null || !Number.isFinite(b) || !Number.isFinite(c)) return null;
  return { kind: "linear", a, b, c };
}

function linearSolutions(p) {
  const out = [];
  if (p.kind === "modular") {
    for (let x = p.lo; x <= p.hi; x += 1) {
      if (((x % p.mod) + p.mod) % p.mod === p.rem) out.push(x);
    }
    return out;
  }
  if (p.kind === "quadratic") {
    for (let x = p.lo; x <= p.hi; x += 1) {
      const v = p.qa * x * x + p.qb * x + p.qc;
      if (Number.isSafeInteger(v) && v === 0) out.push(x);
    }
    return out;
  }
  if (p.kind === "cubic") {
    for (let x = p.lo; x <= p.hi; x += 1) {
      const v = p.ca * x ** 3 + p.cb * x ** 2 + p.cc * x + p.cd;
      if (Number.isSafeInteger(v) && v === 0) out.push(x);
    }
    return out;
  }
  if (p.kind === "exponential") {
    // A positive integer base has no integer negative exponents, and an
    // integer RHS is a power only when repeated division ends at 1.
    if (p.rhs <= 0) return [];
    let value = p.rhs;
    let exponent = 0;
    while (value % p.base === 0) {
      value = Math.floor(value / p.base);
      exponent += 1;
      if (!Number.isSafeInteger(value) || exponent > EXP_MAX_LOG) return [];
    }
    return value === 1 && exponent >= p.lo && exponent <= p.hi ? [exponent] : [];
  }
  for (let x = p.lo; x <= p.hi; x += 1) if (p.a * x + p.b === p.c) out.push(x);
  return out;
}

const linearAnswer = (solutions, lo, hi) => (
  solutions.length === 0
    ? `No integer solutions in [${lo}, ${hi}].`
    : solutions.length === hi - lo + 1
      ? `Every integer in [${lo}, ${hi}] is a solution.`
      : `x in {${solutions.join(", ")}}`
);

/** The operands are valid for the shape the proof names, and the interval is
 *  finite and bounded — the enumeration must terminate. */
function linearOperandsValid(p) {
  if (!Number.isInteger(p.lo) || !Number.isInteger(p.hi) || p.hi < p.lo || p.hi - p.lo > LINEAR_MAX_SPAN) return false;
  if (p.kind === "modular") {
    return Number.isSafeInteger(p.mod) && p.mod >= 1 && p.mod <= MOD_MAX && Number.isSafeInteger(p.rem);
  }
  if (p.kind === "quadratic") {
    return Number.isSafeInteger(p.qa) && p.qa !== 0 && Math.abs(p.qa) <= QUAD_MAX_COEF
      && Number.isSafeInteger(p.qb) && Math.abs(p.qb) <= QUAD_MAX_COEF * 100
      && Number.isSafeInteger(p.qc) && Math.abs(p.qc) <= QUAD_MAX_CONST;
  }
  if (p.kind === "linear") {
    return Number.isFinite(p.a) && Number.isFinite(p.b) && Number.isFinite(p.c);
  }
  if (p.kind === "cubic") {
    return Number.isSafeInteger(p.ca) && p.ca !== 0 && Math.abs(p.ca) <= CUBIC_MAX_COEF
      && Number.isSafeInteger(p.cb) && Math.abs(p.cb) <= CUBIC_MAX_QUAD
      && Number.isSafeInteger(p.cc) && Math.abs(p.cc) <= CUBIC_MAX_LINEAR
      && Number.isSafeInteger(p.cd) && Math.abs(p.cd) <= CUBIC_MAX_CONST;
  }
  if (p.kind === "exponential") {
    return Number.isSafeInteger(p.base) && p.base > 1 && p.base <= EXP_MAX_BASE
      && Number.isSafeInteger(p.rhs);
  }
  return false;
}

function proofParamsLinear(prompt) {
  const m = /^\s*eq:\s*(.+)$/im.exec(String(prompt));
  if (!m) return null;
  const eq = m[1].trim();
  const parsed = parseLinear(eq);
  if (!parsed) return null;
  const q = String(prompt).split(/\nq:\s*/i).pop()?.split(/\na:/i)[0]?.trim() ?? "";
  const r = /\[(-?\d+)\s*,\s*(-?\d+)\]/.exec(q);
  if (!r) return null;
  const lo = Number(r[1]);
  const hi = Number(r[2]);
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi < lo || hi - lo > LINEAR_MAX_SPAN) return null;
  return { op: "linear", kind: parsed.kind, eq, ...parsed, lo, hi };
}

function recomputeLinear(p) {
  if (!linearOperandsValid(p)) return null;
  const solutions = linearSolutions(p);
  if (JSON.stringify(solutions) !== JSON.stringify(p.solutions)) return null;
  return linearAnswer(solutions, p.lo, p.hi);
}

function certifiedLinear(prompt) {
  const params = proofParamsLinear(prompt);
  if (!params) return null;
  const solutions = linearSolutions(params);
  const proof = {
    v: 1,
    op: "linear",
    kind: params.kind,
    eq: params.eq,
    lo: params.lo,
    hi: params.hi,
    solutions,
    answer: linearAnswer(solutions, params.lo, params.hi),
    inputRoot: sha256HexSync(String(params.eq)),
    promptRoot: sha256HexSync(canonicalPrompt(prompt)),
    weights: ENTANGLED_DIGESTS.weights,
    engine: ENTANGLED_DIGESTS.engine,
  };
  // The operands are named by the shape, and only those: a linear proof
  // carries a/b/c, a quadratic proof qa/qb/qc, a modular proof mod/rem. The
  // shape is in the certificate, so a verifier cannot read one shape's
  // operands as another's.
  if (params.kind === "linear") {
    proof.a = params.a; proof.b = params.b; proof.c = params.c;
  } else if (params.kind === "quadratic") {
    proof.qa = params.qa; proof.qb = params.qb; proof.qc = params.qc;
  } else if (params.kind === "cubic") {
    proof.ca = params.ca; proof.cb = params.cb; proof.cc = params.cc; proof.cd = params.cd;
  } else if (params.kind === "exponential") {
    proof.base = params.base; proof.rhs = params.rhs;
  } else {
    proof.mod = params.mod; proof.rem = params.rem;
  }
  if (recomputeLinear(proof) !== proof.answer) return null;
  if (!verifyLinearCertificate(prompt, proof)) return null;
  return { text: proof.answer, kind: "linear", method: "exact", verified: true, proof };
}

function verifyLinearCertificate(prompt, proof) {
  if (!proof || proof.v !== 1 || proof.op !== "linear") return false;
  if (typeof proof.eq !== "string") return false;
  if (!["linear", "quadratic", "modular", "cubic", "exponential"].includes(proof.kind)) return false;
  if (!Array.isArray(proof.solutions) || !proof.solutions.every(Number.isInteger)) return false;
  if (JSON.stringify([...proof.solutions].sort((x, y) => x - y)) !== JSON.stringify(proof.solutions)) return false;
  // The operands the shape names, and only those: a quadratic's coefficients
  // inside a linear proof (or the other way round) are a REFUSAL, not a
  // re-read under another shape.
  const all = ["a", "b", "c", "qa", "qb", "qc", "mod", "rem", "ca", "cb", "cc", "cd", "base", "rhs"];
  const wanted = proof.kind === "linear" ? ["a", "b", "c"]
    : proof.kind === "quadratic" ? ["qa", "qb", "qc"]
      : proof.kind === "cubic" ? ["ca", "cb", "cc", "cd"]
        : proof.kind === "exponential" ? ["base", "rhs"]
          : ["mod", "rem"];
  for (const k of all) {
    const present = proof[k] !== undefined && proof[k] !== null;
    if (wanted.includes(k) ? !present : present) return false;
  }
  if (!linearOperandsValid(proof)) return false;
  if (typeof proof.inputRoot !== "string" || proof.inputRoot !== sha256HexSync(String(proof.eq))) return false;
  if (typeof proof.promptRoot !== "string" || proof.promptRoot !== sha256HexSync(canonicalPrompt(prompt))) return false;
  if (proof.weights !== ENTANGLED_DIGESTS.weights || proof.engine !== ENTANGLED_DIGESTS.engine) return false;
  if (recomputeLinear(proof) !== proof.answer) return false;
  const params = proofParamsLinear(prompt);
  if (!params || params.kind !== proof.kind || params.eq !== proof.eq) return false;
  if (params.lo !== proof.lo || params.hi !== proof.hi) return false;
  if (proof.kind === "linear") return params.a === proof.a && params.b === proof.b && params.c === proof.c;
  if (proof.kind === "quadratic") return params.qa === proof.qa && params.qb === proof.qb && params.qc === proof.qc;
  if (proof.kind === "cubic") return params.ca === proof.ca && params.cb === proof.cb
    && params.cc === proof.cc && params.cd === proof.cd;
  if (proof.kind === "exponential") return params.base === proof.base && params.rhs === proof.rhs;
  return params.mod === proof.mod && params.rem === proof.rem;
}

// --- two-variable equations, graphs, calendars, counting ---------------------
//
// Four more decidable fragments. Each has its own grammar, its own operands,
// and its own certificate shape; the shape is NAMED in the certificate, so a
// graph's edges cannot be read as a date's days. Inside a fragment the answer
// is sound AND complete (the verifier re-derives it); outside, the layer
// returns null and the question is refused.
//
//   linear2        a*x + b*y = c over a declared integer box — every pair in
//                  the box is enumerated.
//   graph          reachability in a small directed graph — the certificate
//                  carries a WITNESS PATH, the verifier checks every edge and
//                  re-derives the distances.
//   dates          the number of days between two ISO-8601 dates — the
//                  verifier recomputes with a different calendar algorithm.
//   combinatorics  the number of k-element subsets of a finite set — the
//                  verifier recomputes with Pascal's recurrence.

const LINEAR2_MAX_SPAN = 500;
const LINEAR2_MAX_COEF = 1000;
const LINEAR2_MAX_CONST = 1000000000;
const LINEAR2_MAX_BOUND = 1000000;
const GRAPH_MAX_NODES = 64;
const GRAPH_MAX_EDGES = 256;
const DATE_MIN_YEAR = 1;
const DATE_MAX_YEAR = 9999;
const COMB_MAX_ELEMENTS = 50;

const FORMAL2_COMMON = ["v", "op", "kind", "answer", "inputRoot", "promptRoot", "weights", "engine"];
const FORMAL2_OPERANDS = {
  linear2: ["eq", "a", "b", "c", "lo", "hi", "solutions"],
  graph: ["graph", "nodes", "edges", "from", "to", "reachable", "path"],
  dates: ["from", "to", "days"],
  combinatorics: ["elements", "k", "count"],
};

function formal2Question(prompt) {
  return String(prompt).split(/\nq:\s*/i).pop()?.split(/\na:/i)[0]?.trim() ?? "";
}

/** The block that follows a header line, up to the `q:` line. */
function formal2Block(prompt, header) {
  const lines = String(prompt).split("\n");
  const re = new RegExp(`^\\s*${header}:\\s*(.*)$`, "i");
  let start = -1;
  let first = "";
  for (let i = 0; i < lines.length; i += 1) {
    const m = re.exec(lines[i]);
    if (m) { start = i; first = m[1]; break; }
  }
  if (start === -1) return null;
  const body = [];
  if (first.trim()) body.push(first.trim());
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(q|a):/i.test(line)) break;
    if (line.trim()) body.push(line.trim());
  }
  return body.length ? body.join("\n") : null;
}

// ── linear2 ──────────────────────────────────────────────────────────────────

function linear2BoxValid(lo, hi) {
  return Number.isInteger(lo) && Number.isInteger(hi) && hi >= lo
    && hi - lo <= LINEAR2_MAX_SPAN
    && Math.abs(lo) <= LINEAR2_MAX_BOUND && Math.abs(hi) <= LINEAR2_MAX_BOUND;
}

function proofParamsLinear2(prompt) {
  const m = /^\s*eq:\s*(.+)$/im.exec(String(prompt));
  if (!m) return null;
  const eq = m[1].trim();
  const s = eq.replace(/\s+/g, "");
  const mm = /^([+-]?\d*)x([+-]\d*)y=([+-]?\d+)$/.exec(s);
  if (!mm) return null;
  const a = signedCoeff(mm[1]);
  const b = signedCoeff(mm[2]);
  const c = Number(mm[3]);
  if (a === null || b === null || !Number.isSafeInteger(c)) return null;
  if (Math.abs(a) > LINEAR2_MAX_COEF || Math.abs(b) > LINEAR2_MAX_COEF) return null;
  if (Math.abs(c) > LINEAR2_MAX_CONST) return null;
  const q = formal2Question(prompt);
  if (!/\bx\b[^a-z]*\band\b[^a-z]*\by\b/i.test(q)) return null;
  const r = /\[(-?\d+)\s*,\s*(-?\d+)\]/.exec(q);
  if (!r) return null;
  const lo = Number(r[1]);
  const hi = Number(r[2]);
  if (!linear2BoxValid(lo, hi)) return null;
  return { op: "linear2", eq, a, b, c, lo, hi };
}

function linear2Solutions(p) {
  const out = [];
  for (let x = p.lo; x <= p.hi; x += 1) {
    for (let y = p.lo; y <= p.hi; y += 1) {
      if (p.a * x + p.b * y === p.c) out.push([x, y]);
    }
  }
  return out;
}

const linear2Answer = (solutions, lo, hi) => {
  const box = `[${lo}, ${hi}] x [${lo}, ${hi}]`;
  if (solutions.length === 0) return `No integer pair in ${box} is a solution.`;
  if (solutions.length === (hi - lo + 1) ** 2) return `Every integer pair in ${box} is a solution.`;
  return `(x, y) in {${solutions.map(([x, y]) => `(${x}, ${y})`).join(", ")}}`;
};

function linear2OperandsValid(p) {
  return linear2BoxValid(p.lo, p.hi)
    && Number.isSafeInteger(p.a) && Math.abs(p.a) <= LINEAR2_MAX_COEF
    && Number.isSafeInteger(p.b) && Math.abs(p.b) <= LINEAR2_MAX_COEF
    && Number.isSafeInteger(p.c) && Math.abs(p.c) <= LINEAR2_MAX_CONST
    && Array.isArray(p.solutions)
    && p.solutions.every((pair) => Array.isArray(pair) && pair.length === 2
      && Number.isInteger(pair[0]) && Number.isInteger(pair[1]));
}

// ── graph ────────────────────────────────────────────────────────────────────

const GRAPH_NODE = /^[A-Za-z][A-Za-z0-9_]{0,15}$/;

function parseGraphBlock(block) {
  const nodes = new Set();
  const edges = new Set();
  const lines = String(block).split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > GRAPH_MAX_EDGES) return null;
  for (const line of lines) {
    let m = /^([A-Za-z][A-Za-z0-9_]{0,15})-([A-Za-z][A-Za-z0-9_]{0,15})$/.exec(line);
    if (m) {
      const a = m[1];
      const b = m[2];
      nodes.add(a); nodes.add(b);
      edges.add(`${a}\u0000${b}`);
      edges.add(`${b}\u0000${a}`);
      continue;
    }
    m = /^([A-Za-z][A-Za-z0-9_]{0,15})->([A-Za-z][A-Za-z0-9_]{0,15})$/.exec(line);
    if (m) {
      nodes.add(m[1]); nodes.add(m[2]);
      edges.add(`${m[1]}\u0000${m[2]}`);
      continue;
    }
    return null;
  }
  if (nodes.size > GRAPH_MAX_NODES) return null;
  const edgeList = [...edges].map((e) => e.split("\u0000")).sort((p, q) => (
    p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] < q[1] ? -1 : p[1] > q[1] ? 1 : 0
  ));
  if (edgeList.length > GRAPH_MAX_EDGES * 2) return null;
  return { nodes: [...nodes].sort(), edges: edgeList };
}

function graphAdjacency(graph) {
  const adj = new Map(graph.nodes.map((n) => [n, []]));
  for (const [a, b] of graph.edges) {
    const list = adj.get(a);
    if (list) list.push(b);
  }
  for (const list of adj.values()) list.sort();
  return adj;
}

function graphDistances(graph) {
  const adj = graphAdjacency(graph);
  const out = new Map();
  for (const start of graph.nodes) {
    const dist = new Map([[start, 0]]);
    const queue = [start];
    for (let head = 0; head < queue.length; head += 1) {
      const cur = queue[head];
      for (const next of adj.get(cur)) {
        if (!dist.has(next)) { dist.set(next, dist.get(cur) + 1); queue.push(next); }
      }
    }
    out.set(start, dist);
  }
  return out;
}

/** Shortest path (deterministic BFS over sorted neighbours), [] if unreachable. */
function graphShortestPath(graph, from, to) {
  if (!graph.nodes.includes(from) || !graph.nodes.includes(to)) return null;
  const adj = graphAdjacency(graph);
  const prev = new Map([[from, null]]);
  const queue = [from];
  for (let head = 0; head < queue.length && !prev.has(to); head += 1) {
    const cur = queue[head];
    for (const next of adj.get(cur)) {
      if (!prev.has(next)) { prev.set(next, cur); queue.push(next); }
    }
  }
  if (!prev.has(to)) return [];
  const path = [];
  for (let cur = to; cur !== null; cur = prev.get(cur)) path.push(cur);
  return path.reverse();
}

const graphAnswer = (from, to, reachable) => (
  reachable ? `Yes, a path from ${from} to ${to} exists.` : `No path from ${from} to ${to} exists.`
);

function proofParamsGraph(prompt) {
  const block = formal2Block(prompt, "graph");
  if (!block) return null;
  const graph = parseGraphBlock(block);
  if (!graph) return null;
  const m = /is there a path from\s+(\S+)\s+to\s+(\S+?)\s*\?/i.exec(formal2Question(prompt));
  if (!m) return null;
  const from = m[1].replace(/[.?!]+$/, "");
  const to = m[2].replace(/[.?!]+$/, "");
  if (!GRAPH_NODE.test(from) || !GRAPH_NODE.test(to)) return null;
  if (!graph.nodes.includes(from) || !graph.nodes.includes(to)) return null;
  return { op: "graph", graph: block, ...graph, from, to };
}

/** Re-derive reachability and validate the witness from the certificate's own
 *  operands. Any valid shortest witness is accepted; a claim of "no path" must
 *  agree with the full distance closure. */
function graphRecompute(proof) {
  if (!Array.isArray(proof.nodes) || proof.nodes.length < 1 || proof.nodes.length > GRAPH_MAX_NODES) return null;
  if (!proof.nodes.every((n) => typeof n === "string" && GRAPH_NODE.test(n))) return null;
  if (new Set(proof.nodes).size !== proof.nodes.length) return null;
  if (JSON.stringify([...proof.nodes].sort()) !== JSON.stringify(proof.nodes)) return null;
  if (!Array.isArray(proof.edges) || proof.edges.length === 0 || proof.edges.length > GRAPH_MAX_EDGES * 2) return null;
  const nodeSet = new Set(proof.nodes);
  const covered = new Set();
  const seen = new Set();
  const edges = [];
  for (const e of proof.edges) {
    if (!Array.isArray(e) || e.length !== 2) return null;
    const [a, b] = e;
    if (!nodeSet.has(a) || !nodeSet.has(b)) return null;
    const key = `${a}\u0000${b}`;
    if (seen.has(key)) return null;
    seen.add(key);
    covered.add(a); covered.add(b);
    edges.push(e);
  }
  if (covered.size !== nodeSet.size) return null;
  const sortedEdges = [...edges].sort((p, q) => (
    p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] < q[1] ? -1 : p[1] > q[1] ? 1 : 0
  ));
  if (JSON.stringify(sortedEdges) !== JSON.stringify(edges)) return null;
  if (typeof proof.from !== "string" || typeof proof.to !== "string") return null;
  if (!nodeSet.has(proof.from) || !nodeSet.has(proof.to)) return null;
  if (typeof proof.reachable !== "boolean") return null;
  const graph = { nodes: proof.nodes, edges };
  const dist = graphDistances(graph);
  const d = dist.get(proof.from).get(proof.to);
  const reachable = d !== undefined;
  if (reachable !== proof.reachable) return null;
  if (!reachable) {
    if (!Array.isArray(proof.path) || proof.path.length !== 0) return null;
    return graphAnswer(proof.from, proof.to, false);
  }
  if (!Array.isArray(proof.path) || proof.path.length !== d + 1) return null;
  if (proof.path[0] !== proof.from || proof.path[proof.path.length - 1] !== proof.to) return null;
  if (new Set(proof.path).size !== proof.path.length) return null;
  for (let i = 0; i + 1 < proof.path.length; i += 1) {
    if (!seen.has(`${proof.path[i]}\u0000${proof.path[i + 1]}`)) return null;
  }
  return graphAnswer(proof.from, proof.to, true);
}

// ── dates ────────────────────────────────────────────────────────────────────

function parseIsoDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < DATE_MIN_YEAR || y > DATE_MAX_YEAR || mo < 1 || mo > 12 || d < 1) return null;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (d > dim) return null;
  return { y, m: mo, d };
}

/** Days since 1970-01-01 (Howard Hinnant's civil-days algorithm). */
function daysFromCivil(y, m, d) {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function dateDaysBetween(from, to) {
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  if (!a || !b) return null;
  return Math.abs(daysFromCivil(a.y, a.m, a.d) - daysFromCivil(b.y, b.m, b.d));
}

const datesAnswer = (days) => `The two dates are ${days} day${days === 1 ? "" : "s"} apart.`;

function proofParamsDates(prompt) {
  const block = formal2Block(prompt, "dates");
  if (!block) return null;
  const m = /^(\d{4}-\d{2}-\d{2})\s*(?:\.\.|\bto\b)\s*(\d{4}-\d{2}-\d{2})$/.exec(block.trim());
  if (!m) return null;
  const from = m[1];
  const to = m[2];
  if (!parseIsoDate(from) || !parseIsoDate(to)) return null;
  const q = formal2Question(prompt).toLowerCase();
  if (!/(how many days (?:are|is) between|how many days separate|days apart)/.test(q)) return null;
  return { op: "dates", from, to };
}

// ── combinatorics ────────────────────────────────────────────────────────────

function binomialCount(n, k) {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0 || k > n) return 0;
  if (n > COMB_MAX_ELEMENTS) return null;
  const kk = Math.min(k, n - k);
  let out = 1;
  for (let i = 0; i < kk; i += 1) {
    const num = out * (n - i);
    if (!Number.isSafeInteger(num)) return null;
    out = num / (i + 1);
    if (!Number.isSafeInteger(out)) return null;
  }
  return out;
}

const combAnswer = (count, k) => (
  `There ${count === 1 ? "is" : "are"} ${count} subset${count === 1 ? "" : "s"} of size ${k}.`
);

function proofParamsCombinatorics(prompt) {
  const block = formal2Block(prompt, "set");
  if (!block) return null;
  const raw = block.split(",").map((t) => t.trim());
  if (!raw.length || raw.length > COMB_MAX_ELEMENTS) return null;
  if (raw.some((t) => !/^[A-Za-z0-9_]{1,32}$/.test(t))) return null;
  if (new Set(raw).size !== raw.length) return null;
  const m = /how many subsets of size\s+(\d+)(?![\d.])/i.exec(formal2Question(prompt));
  if (!m) return null;
  const k = Number(m[1]);
  if (!Number.isSafeInteger(k) || k < 0) return null;
  return { op: "combinatorics", elements: [...raw].sort(), k };
}

// ── certificate ──────────────────────────────────────────────────────────────

function proofParamsFormal2(prompt) {
  return proofParamsLinear2(prompt)
    ?? proofParamsGraph(prompt)
    ?? proofParamsDates(prompt)
    ?? proofParamsCombinatorics(prompt);
}

/** The answer recomputed from the certificate's own operands — never from the
 *  stored answer, never from the stored `solutions`/`path`/`count` without
 *  checking them. Returns the recomputed answer text, or null on any defect. */
function recomputeFormal2(proof) {
  if (proof.op === "linear2") {
    if (!linear2OperandsValid(proof)) return null;
    const solutions = linear2Solutions(proof);
    if (JSON.stringify(solutions) !== JSON.stringify(proof.solutions)) return null;
    return linear2Answer(solutions, proof.lo, proof.hi);
  }
  if (proof.op === "graph") return graphRecompute(proof);
  if (proof.op === "dates") {
    if (typeof proof.from !== "string" || typeof proof.to !== "string") return null;
    const days = dateDaysBetween(proof.from, proof.to);
    if (days === null || days !== proof.days) return null;
    return datesAnswer(days);
  }
  if (proof.op === "combinatorics") {
    if (!Array.isArray(proof.elements) || proof.elements.length === 0 || proof.elements.length > COMB_MAX_ELEMENTS) return null;
    if (!proof.elements.every((t) => typeof t === "string" && /^[A-Za-z0-9_]{1,32}$/.test(t))) return null;
    if (new Set(proof.elements).size !== proof.elements.length) return null;
    if (JSON.stringify([...proof.elements].sort()) !== JSON.stringify(proof.elements)) return null;
    if (!Number.isSafeInteger(proof.k) || proof.k < 0) return null;
    const count = binomialCount(proof.elements.length, proof.k);
    if (count === null || count !== proof.count) return null;
    return combAnswer(count, proof.k);
  }
  return null;
}

function certifiedFormal2(prompt) {
  const params = proofParamsFormal2(prompt);
  if (!params) return null;
  let operands;
  let answer;
  let inputRoot;
  if (params.op === "linear2") {
    const solutions = linear2Solutions(params);
    operands = { eq: params.eq, a: params.a, b: params.b, c: params.c, lo: params.lo, hi: params.hi, solutions };
    answer = linear2Answer(solutions, params.lo, params.hi);
    inputRoot = sha256HexSync(params.eq);
  } else if (params.op === "graph") {
    const path = graphShortestPath(params, params.from, params.to);
    if (path === null) return null;
    operands = {
      graph: params.graph, nodes: params.nodes, edges: params.edges,
      from: params.from, to: params.to, reachable: path.length > 0, path,
    };
    answer = graphAnswer(params.from, params.to, path.length > 0);
    inputRoot = sha256HexSync(params.graph);
  } else if (params.op === "dates") {
    const days = dateDaysBetween(params.from, params.to);
    if (days === null) return null;
    operands = { from: params.from, to: params.to, days };
    answer = datesAnswer(days);
    inputRoot = sha256HexSync(`${params.from}..${params.to}`);
  } else {
    const count = binomialCount(params.elements.length, params.k);
    if (count === null) return null;
    operands = { elements: params.elements, k: params.k, count };
    answer = combAnswer(count, params.k);
    inputRoot = sha256HexSync(`${params.elements.join(",")}|${params.k}`);
  }
  const proof = {
    v: 1,
    op: params.op,
    kind: params.op,
    ...operands,
    answer,
    inputRoot,
    promptRoot: sha256HexSync(canonicalPrompt(prompt)),
    weights: ENTANGLED_DIGESTS.weights,
    engine: ENTANGLED_DIGESTS.engine,
  };
  if (recomputeFormal2(proof) !== proof.answer) return null;
  if (!verifyFormal2Certificate(prompt, proof)) return null;
  return { text: answer, kind: params.op, method: "exact", verified: true, proof };
}

function verifyFormal2Certificate(prompt, proof) {
  if (!proof || proof.v !== 1 || typeof proof.op !== "string") return false;
  const allowed = FORMAL2_OPERANDS[proof.op];
  if (!allowed) return false;
  // The operands the shape names, and only those: cross-shape leakage is a
  // REFUSAL, not a re-read under another shape.
  for (const k of Object.keys(proof)) {
    if (!FORMAL2_COMMON.includes(k) && !allowed.includes(k)) return false;
  }
  for (const k of allowed) if (proof[k] === undefined) return false;
  if (proof.kind !== proof.op) return false;
  if (typeof proof.answer !== "string" || !proof.answer) return false;
  if (typeof proof.inputRoot !== "string" || typeof proof.promptRoot !== "string") return false;
  if (proof.promptRoot !== sha256HexSync(canonicalPrompt(prompt))) return false;
  if (proof.weights !== ENTANGLED_DIGESTS.weights || proof.engine !== ENTANGLED_DIGESTS.engine) return false;
  const params = proofParamsFormal2(prompt);
  if (!params || params.op !== proof.op) return false;
  if (proof.op === "linear2") {
    if (params.eq !== proof.eq || params.a !== proof.a || params.b !== proof.b || params.c !== proof.c) return false;
    if (params.lo !== proof.lo || params.hi !== proof.hi) return false;
    if (proof.inputRoot !== sha256HexSync(proof.eq)) return false;
  } else if (proof.op === "graph") {
    if (params.graph !== proof.graph || params.from !== proof.from || params.to !== proof.to) return false;
    if (JSON.stringify(params.nodes) !== JSON.stringify(proof.nodes)) return false;
    if (JSON.stringify(params.edges) !== JSON.stringify(proof.edges)) return false;
    if (proof.inputRoot !== sha256HexSync(proof.graph)) return false;
  } else if (proof.op === "dates") {
    if (params.from !== proof.from || params.to !== proof.to) return false;
    if (proof.inputRoot !== sha256HexSync(`${proof.from}..${proof.to}`)) return false;
  } else {
    if (JSON.stringify(params.elements) !== JSON.stringify(proof.elements) || params.k !== proof.k) return false;
    if (proof.inputRoot !== sha256HexSync(`${proof.elements.join(",")}|${proof.k}`)) return false;
  }
  if (recomputeFormal2(proof) !== proof.answer) return false;
  return true;
}

// ---------------------------------------------------------------------------
// The exact numeric tool — deterministic, provable, and the reason the hybrid
// system is exact where the neural model alone is not.
//
// A language model is a next-token predictor; arithmetic over a ledger is not a
// language task, and measuring the χ=48 model alone on held-out numeric prompts
// gives 48% (tools/rank/neural-heldout.json). Frontier systems close that gap
// by calling a calculator. RAREXT does the same, except the tool ships in the
// same 4.6 MB page: parse the ledger, compute with exact integers, format the
// answer. It returns null for anything it does not recognise, and the neural
// model answers those — so the hybrid is never worse, only more exact.
// ---------------------------------------------------------------------------
function parseLedger(prompt) {
  const rows = [];
  const body = String(prompt).replace(/^\s*rows:\s*/i, "");
  for (const line of body.split("\n")) {
    const m = /^\s*-\s*(.+?)\s*\|\s*\$(\d+(?:\.\d+)?)\s*$/.exec(line);
    if (m) rows.push({ name: m[1].trim(), price: Number(m[2]) });
  }
  return rows;
}

/** Resolve a row name EXACTLY (case-folded, with a leading article ignored),
 *  and refuse ambiguity.
 *
 *  There is NO substring fallback. A name that is only a substring of a row
 *  is not a name, and a certificate that binds one is answering a question
 *  about a row the question did not name. See resolveRow() for the measurement
 *  that closed the fuzzy path. */
function findRow(rows, name) {
  const raw = String(name).trim().toLowerCase().replace(/[?.!]+$/, "");
  const stripped = raw.replace(/^(the|a|an)\s+/, "");
  const hits = rows.filter((r) => {
    const n = r.name.toLowerCase();
    return n === raw || n === stripped;
  });
  return hits.length === 1 ? hits[0] : null;
}

const money = (n) => {
  const rounded = Math.round(n * 100) / 100;
  return `$${rounded}`;
};

/** Exact answer for a ledger question, or null when the question is not one of
 * the deterministic families. Pure function: same prompt → same answer, always.
 *
 *  The grammar here is the SAME anchored grammar as proofParams — see the
 *  comment there. answerExact is the page's own fallback path
 *  (apps/web/public/entangled.html), so it must refuse exactly what the
 *  certificate path refuses: a guard that lives in only one of the two would
 *  let the unguarded path answer a shape the guarded path calls a gap. */
function answerExact(prompt) {
  const rows = parseLedger(prompt);
  if (!rows.length) return null;
  const q = String(prompt).split(/\nq:\s*/i).pop()?.split(/\na:/i)[0]?.trim() ?? "";
  const qq = q.replace(/[?!.]+\s*$/, "").trim();

  // The same SHAPE GUARDS as proofParams — see the block above.
  if (ORDINAL_RANK.test(q)) return null;
  if (namesBothExtremes(q)) return null;
  if (/\bexcept\b/i.test(q)) return null;
  if (RATIO_QUESTION.test(q)) return null;
  if (INCREASE_CLAUSE.test(q)) return null;
  if (ASKS_FOR_NAME.test(q)) return null;
  if (/\d+(?:\.\d+)?\s*%\s*tax\b/i.test(q)) return null;
  if (/\d+(?:\.\d+)?\s*%\s*off\b/i.test(qq) && !/after\s+\d+(?:\.\d+)?\s*%\s*off$/i.test(qq)) return null;
  if (/\bthen\b[^\n]*?\d+(?:\.\d+)?\s*%/i.test(q)) return null;

  // how much more is A than B?
  let m = /^how much more is (?:the )?(.+?) than (?:the )?(.+?)$/i.exec(qq);
  if (m) {
    const a = resolveExact(rows, m[1]);
    const b = resolveExact(rows, m[2]);
    if (a && b) return { text: `${money(Math.abs(a.price - b.price))} more`, kind: "diff" };
    return null;
  }

  // total of all items
  if (/^(?:what(?: is|'s) the |)?(?:total|sum)(?: of all(?: the)?(?: items?)?| for all)?$/i.test(qq)) {
    const sum = rows.reduce((s, r) => s + r.price, 0);
    return { text: `The total is ${money(sum)} delivered.`, kind: "total" };
  }

  // price after N% off — the named form and the single-row form
  m = /^(?:what(?: is|'s) the price of|what does|how much is) (.+?) after (\d+(?:\.\d+)?)% off$/i.exec(qq);
  if (m) {
    const pct = Number(m[2]);
    const target = resolveExact(rows, m[1]) ?? (rows.length === 1 ? rows[0] : null);
    if (target) {
      const after = Math.round(target.price * (100 - pct)) / 100;
      return { text: `The price is ${money(after)} delivered.`, kind: "pct" };
    }
    return null;
  }
  m = /^(?:what(?: is|'s) the price) after (\d+(?:\.\d+)?)% off$/i.exec(qq);
  if (m) {
    if (rows.length !== 1) return null;
    const pct = Number(m[1]);
    const after = Math.round(rows[0].price * (100 - pct)) / 100;
    return { text: `The price is ${money(after)} delivered.`, kind: "pct" };
  }

  // cheapest / most expensive — "second …" belongs to the extended layer
  if (/^(?:which is|what(?: is|'s) the) (?:the )?(?:cheapest|lowest|least expensive)(?: item)?(?: price)?$/i.test(qq)) {
    const min = rows.reduce((a, b) => (b.price < a.price ? b : a));
    return { text: `The price is ${money(min.price)} delivered.`, kind: "cheapest" };
  }
  if (/^(?:which is|what(?: is|'s) the) (?:the )?(?:most expensive|priciest|highest)(?: item)?(?: price)?$/i.test(qq)) {
    const max = rows.reduce((a, b) => (b.price > a.price ? b : a));
    return { text: `The price is ${money(max.price)} delivered.`, kind: "priciest" };
  }

  // price of a named item — several phrasings
  m = /^(?:how much is|what(?: is|'s) the price of|what does)\s+(?:the\s+)?(.+?)(?:\s+cost)?$/i.exec(qq);
  if (m) {
    const row = resolveExact(rows, m[1]);
    if (row) return { text: `The price is ${money(row.price)} delivered.`, kind: "lookup" };
    return null;
  }
  if (/^price$/i.test(qq) && rows.length === 1) {
    return { text: `The price is ${money(rows[0].price)} delivered.`, kind: "lookup" };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Holographic memory (FHRR) — the memory axis, in the same tab.
// A phasor vector is a Float32Array of 2D floats: interleaved (re, im) per
// dimension. Binding = complex multiplication (= angle addition); a table is
// the COMPLEX SUM of its bindings (that is the superposition — summing angles
// is the bug that breaks the algebra); recall multiplies by the conjugate cue
// and cleans up by real-dot similarity. Measured properties
// (tools/holographic/hrr.py): capacity scales ~linearly with D, 50% cue
// corruption survives, storage is fixed-size regardless of pair count.
// ---------------------------------------------------------------------------
const HRR_DIM = 4096;

function hrrRandom(d, rng) {
  const v = new Float32Array(2 * d);
  for (let i = 0; i < d; i += 1) {
    const angle = (typeof rng === "function" ? rng() : Math.random()) * 2 * Math.PI;
    v[2 * i] = Math.cos(angle);
    v[2 * i + 1] = Math.sin(angle);
  }
  return v;
}

function hrrBind(a, b) {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i += 2) {
    out[i] = a[i] * b[i] - a[i + 1] * b[i + 1];
    out[i + 1] = a[i] * b[i + 1] + a[i + 1] * b[i];
  }
  return out;
}

function hrrUnbind(superposition, cue) {
  // multiplication by the conjugate of the cue
  const out = new Float32Array(superposition.length);
  for (let i = 0; i < superposition.length; i += 2) {
    out[i] = superposition[i] * cue[i] + superposition[i + 1] * cue[i + 1];
    out[i + 1] = superposition[i + 1] * cue[i] - superposition[i] * cue[i + 1];
  }
  return out;
}

function hrrSim(z, v) {
  // real part of the complex dot product; unit-norm vectors → cosine
  let sum = 0;
  for (let i = 0; i < z.length; i += 2) sum += z[i] * v[i] + z[i + 1] * v[i + 1];
  return sum / (z.length / 2);
}

function hrrCleanup(z, vocabulary) {
  let bestName = null;
  let bestSim = -2;
  for (const [name, vec] of vocabulary) {
    const sim = hrrSim(z, vec);
    if (sim > bestSim) { bestSim = sim; bestName = name; }
  }
  return { name: bestName, sim: bestSim };
}

/** Confident cleanup: null when the best projection is below minSim. A memory
 * that refuses below threshold is a memory that does not guess — unlearned
 * pairs and corrupted cues become refusals, never shipped answers. */
function hrrCleanupConfident(z, vocabulary, minSim) {
  const { name, sim } = hrrCleanup(z, vocabulary);
  return sim >= minSim ? { name, sim } : null;
}

/** Encode (item, price) pairs holographically; return a queryable memory.
 * The memory is ONE Float32Array of 2D floats — its byte size does not grow
 * with the number of pairs. Items are names (hashed to a phasor); prices are
 * random phasors cleaned up against the price vocabulary. */
function hrrEncodeTable(pairs, d = HRR_DIM, rng = Math.random) {
  const memory = new Float32Array(2 * d);
  const itemVectors = new Map();
  const priceVectors = new Map();
  for (const [item, price] of pairs) {
    if (!itemVectors.has(item)) itemVectors.set(item, hrrRandom(d, rng));
    if (!priceVectors.has(price)) priceVectors.set(price, hrrRandom(d, rng));
    const binding = hrrBind(itemVectors.get(item), priceVectors.get(price));
    for (let i = 0; i < memory.length; i += 1) memory[i] += binding[i];
  }
  return {
    memory,
    itemVectors,
    priceVectors,
    query(item) {
      const cue = itemVectors.get(item);
      if (cue === undefined) return { price: null, sim: 0 };
      const recovered = hrrUnbind(memory, cue);
      const { name, sim } = hrrCleanup(recovered, priceVectors);
      return { price: name, sim };
    },
    bytes: 2 * d * 4,
  };
}

function hrrSelfTest(pairs, d = HRR_DIM) {
  const memory = hrrEncodeTable(pairs, d);
  let ok = 0;
  const rows = [];
  for (const [item, price] of pairs) {
    const { price: got } = memory.query(item);
    rows.push({ item, want: price, got, ok: got === price });
    ok += got === price;
  }
  return { rows, passed: ok, total: pairs.length, bytes: memory.bytes };
}

// ---------------------------------------------------------------------------
// Holographic DIFFERENCE memory — the arithmetic axis as exact lookup, so the
// combined system (trained model = language + comparison; holographic memory =
// exact numbers) answers questions the trained model alone failed its gate on.
// The cue for an ORDERED pair is the binding of the two item vectors; the
// value is the difference. New pairs are learned by one binding — no gradient
// step, no retraining — which is the holographic answer to skill acquisition.
// ---------------------------------------------------------------------------
function hrrHashVector(name, d) {
  // deterministic phasor from a name: hash bytes → phases, stable per name
  let h1 = 0x9e3779b9, h2 = 0x85ebca6b;
  for (let i = 0; i < name.length; i += 1) {
    h1 = (h1 ^ name.charCodeAt(i)) * 0x85ebca6b; h1 >>>= 0;
    h2 = (h2 ^ name.charCodeAt(name.length - 1 - i)) * 0xc2b2ae35; h2 >>>= 0;
  }
  const v = new Float32Array(2 * d);
  let a = h1 >>> 0, b = h2 >>> 0;
  for (let i = 0; i < d; i += 1) {
    // xorshift-ish mixing so consecutive dimensions decorrelate
    a ^= a << 13; a >>>= 0; a ^= a >> 17; a ^= a << 5; a >>>= 0;
    b ^= b << 7; b >>>= 0; b ^= b >> 9; b ^= b << 3; b >>>= 0;
    const angle = ((a ^ (b * 2654435769)) >>> 0) / 4294967296 * 2 * Math.PI;
    v[2 * i] = Math.cos(angle);
    v[2 * i + 1] = Math.sin(angle);
  }
  return v;
}

/** Encode ordered (a, b) → difference associations. `learn(a, b, diff)` adds
 * one pair with a single binding — instant acquisition, no training. */
function hrrEncodeDifferences(d, valueVocabulary) {
  const memory = new Float32Array(2 * d);
  const itemVectors = new Map();
  const valueVectors = new Map();
  const vecFor = (name) => {
    if (!itemVectors.has(name)) itemVectors.set(name, hrrHashVector(name, d));
    return itemVectors.get(name);
  };
  const valueVec = (value) => {
    if (!valueVectors.has(value)) valueVectors.set(value, hrrRandom(d));
    return valueVectors.get(value);
  };
  for (const v of valueVocabulary) valueVec(v);
  const learned = [];
  const addToMemory = (binding) => {
    for (let i = 0; i < memory.length; i += 1) memory[i] += binding[i];
  };
  return {
    d,
    learned,
    learn(a, b, diff) {
      const cue = hrrBind(vecFor(a), vecFor(b));
      addToMemory(hrrBind(cue, valueVec(diff)));
      learned.push({ a, b, diff });
      return this;
    },
    query(a, b) {
      const va = itemVectors.get(a);
      const vb = itemVectors.get(b);
      if (va === undefined || vb === undefined) return { diff: null, sim: 0 };
      const cue = hrrBind(va, vb);
      const recovered = hrrUnbind(memory, cue);
      const { name, sim } = hrrCleanup(recovered, valueVectors);
      return { diff: name, sim };
    },
    bytes: 2 * d * 4,
  };
}

function hrrDifferenceSelfTest(d = HRR_DIM) {
  // 40 pairs with computed differences, encoded, then every pair queried —
  // plus one brand-new pair learned AFTER encoding (instant acquisition).
  // The RNG is xorshift32: an LCG of the form (s*a+c) mod 2^31 loses exact
  // integer precision once s*a passes 2^53, and correlated phases measurably
  // collapse superposition memories (tools/rank/eval-world-model.mjs).
  const rows = [];
  const rng = (() => {
    let s = 987654321 >>> 0;
    return () => {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  })();
  const diffValues = Array.from({ length: 200 }, (_, i) => `$${10 + i * 5} more`);
  const mem = hrrEncodeDifferences(d, diffValues);
  const encodePairs = [];
  for (let i = 0; i < 40; i += 1) {
    const a = `ITEM-${100 + i}`;
    const b = `ITEM-${200 + i}`;
    const diff = `$${10 + ((i * 13) % 190)} more`;
    mem.learn(a, b, diff);
    encodePairs.push({ a, b, diff });
  }
  for (const { a, b, diff } of encodePairs) {
    const { diff: got } = mem.query(a, b);
    rows.push({ a, b, want: diff, got, ok: got === diff });
  }
  const passed = rows.filter((r) => r.ok).length;
  // instant acquisition: a pair the memory never saw, learned now, then asked
  mem.learn("NOVA TEE", "OLD CAP", "$123 more");
  const fresh = mem.query("NOVA TEE", "OLD CAP");
  return {
    rows, passed, total: rows.length, bytes: mem.bytes,
    fresh: { want: "$123 more", got: fresh.diff, ok: fresh.diff === "$123 more" },
  };
}

// ---------------------------------------------------------------------------
// OPEN-ENDED REASONING — the decidable NL→formal fragment
// ---------------------------------------------------------------------------

/**
 * THE DECIDABLE OPEN-ENDED FRAGMENT.
 *
 * "What is the capital of France?" has no decidable verifier, so no system can
 * prove its answer and no comparison can be settled. That is the honest
 * boundary of this layer: it OWNS the questions whose answer is a function of
 * the question text alone, and it REFUSES every other one. A refusal is a
 * correct answer here — a certified-but-false answer would be worse.
 *
 * A question in the fragment is a sentence. The layer TRANSLATES it into a
 * formal arithmetic expression, EVALUATES that expression with exact integer
 * arithmetic, and answers with the value. The translation rides in the
 * certificate, so a third party can read the formal form off the proof and
 * check the arithmetic without trusting this module.
 *
 * The grammar is ANCHORED at both ends, for the same reason the ledger
 * grammars are: a shape may claim a question only when the question IS that
 * shape. Every family below states its own sentence shapes, and a question
 * that does not match one of them exactly is refused — not guessed at.
 *
 * Each family declares how many reasoning STEPS it takes, and those counts are
 * published with the measurement: six one-step families, five two-step
 * families and one three-step family. The mix is deliberate — a suite of only
 * the hard families would be a suite rigged to beat a rival, and one of only
 * the easy families would be a brochure.
 */
/** The short-answer contract each family is asked under. */
const OPEN_ENDED_CONTRACT_TEXT = {
  number: "answer with only the number.",
};
const OPEN_ENDED_INSTRUCTIONS = Object.values(OPEN_ENDED_CONTRACT_TEXT);

const OPEN_ENDED_FAMILIES = [
  {
    kind: "rate-time-distance",
    contract: "number",
    steps: 1,
    variants: [
      { text: "A {vehicle} travels at {v} miles per hour for {t} hours. How many miles does it travel?", slots: { vehicle: "word", v: "int", t: "int" } },
      { text: "A {vehicle} drives at {v} miles per hour for {t} hours. How far does it go?", slots: { vehicle: "word", v: "int", t: "int" } },
    ],
  },
  {
    kind: "unit-cost-total",
    contract: "number",
    steps: 1,
    variants: [
      { text: "A {item} costs ${p}. How much do {n} {items} cost?", slots: { item: "word", items: "word", p: "int", n: "int" } },
      { text: "One {item} costs ${p}. What is the total cost of {n} {items}?", slots: { item: "word", items: "word", p: "int", n: "int" } },
    ],
  },
  {
    kind: "take-away",
    contract: "number",
    steps: 1,
    variants: [
      { text: "There are {n} {objects}. {k} of them are taken away. How many {objects} are left?", slots: { n: "int", objects: "word", k: "int" } },
      { text: "{name} has {n} {objects}. {name} loses {k} of them. How many {objects} are left?", slots: { name: "name", n: "int", objects: "word", k: "int" } },
    ],
  },
  {
    kind: "percent-of",
    contract: "number",
    steps: 1,
    variants: [
      { text: "What is {p} percent of {n}?", slots: { p: "int", n: "int" } },
      { text: "Find {p} percent of {n}.", slots: { p: "int", n: "int" } },
    ],
  },
  {
    kind: "average-of-three",
    contract: "number",
    steps: 1,
    variants: [
      { text: "What is the average of {a}, {b} and {c}?", slots: { a: "int", b: "int", c: "int" } },
      { text: "Find the mean of {a}, {b} and {c}.", slots: { a: "int", b: "int", c: "int" } },
    ],
  },
  {
    kind: "difference-of-possessions",
    contract: "number",
    steps: 1,
    variants: [
      { text: "{name} has {n} {objects}. {name2} has {m} {objects}. How many more {objects} does {name} have than {name2}?", slots: { name: "name", name2: "name", n: "int", objects: "word", m: "int" } },
      { text: "{name} has {n} {objects} and {name2} has {m} {objects}. How many more {objects} does {name} have?", slots: { name: "name", name2: "name", n: "int", objects: "word", m: "int" } },
    ],
  },
  {
    kind: "discount-price",
    contract: "number",
    steps: 2,
    variants: [
      { text: "A {item} costs ${p}. The price is reduced by {d} percent. What is the new price?", slots: { item: "word", p: "int", d: "int" } },
      { text: "A {item} costs ${p}. It is discounted by {d} percent. What does it cost now?", slots: { item: "word", p: "int", d: "int" } },
    ],
  },
  {
    kind: "two-step-boxes",
    contract: "number",
    steps: 2,
    variants: [
      { text: "{name} has {b} boxes with {c} {items} in each box. {name} gives away {g} {items}. How many {items} are left?", slots: { name: "name", b: "int", c: "int", items: "word", g: "int" } },
      { text: "{name} fills {b} boxes with {c} {items} in each one. {name} then gives away {g} {items}. How many {items} remain?", slots: { name: "name", b: "int", c: "int", items: "word", g: "int" } },
    ],
  },
  {
    kind: "arithmetic-sequence",
    contract: "number",
    steps: 2,
    variants: [
      { text: "What is the {k}th number in the sequence {a}, {b}, {c} and {e} and so on?", slots: { k: "int", a: "int", b: "int", c: "int", e: "int" } },
      { text: "Find the {k}th term of the sequence {a}, {b}, {c} and {e}.", slots: { k: "int", a: "int", b: "int", c: "int", e: "int" } },
    ],
  },
  {
    kind: "equal-share-remainder",
    contract: "number",
    steps: 2,
    variants: [
      { text: "{n} {objects} are shared equally among {m} people. How many {objects} are left over?", slots: { n: "int", objects: "word", m: "int" } },
      { text: "When {n} {objects} are shared equally among {m} people, how many {objects} are left over?", slots: { n: "int", objects: "word", m: "int" } },
    ],
  },
  {
    kind: "unit-rate",
    contract: "number",
    steps: 2,
    variants: [
      { text: "{n} {items} cost ${p} in total. What do {k} {items} cost?", slots: { n: "int", items: "word", p: "int", k: "int" } },
      { text: "{n} {items} cost ${p} altogether. How much do {k} {items} cost?", slots: { n: "int", items: "word", p: "int", k: "int" } },
    ],
  },
  {
    kind: "change-from-cash",
    contract: "number",
    steps: 3,
    variants: [
      { text: "A {item} costs ${p} and a {item2} costs ${q}. {name} buys {n} {items} and {m} {items2} and pays with ${cash}. How much change is left?", slots: { item: "word", items: "word", item2: "word", items2: "word", name: "name", p: "int", q: "int", n: "int", m: "int", cash: "int" } },
      { text: "A {item} costs ${p} and a {item2} costs ${q}. {name} buys {n} {items} and {m} {items2}, and pays with ${cash}. How much change does {name} get?", slots: { item: "word", items: "word", item2: "word", items2: "word", name: "name", p: "int", q: "int", n: "int", m: "int", cash: "int" } },
    ],
  },
];

/** Escape a literal so it can sit inside a regular expression. */
function escapeOpenEndedLiteral(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Build one anchored pattern per published sentence shape.
 *
 * The pattern is anchored at BOTH ends (`^…$`), so a question with a trailing
 * clause is a DIFFERENT question and is refused rather than answered in part.
 * The match is case-insensitive; a proper name is still required to be
 * capitalized in the ORIGINAL text, which is checked after the match.
 */
const OPEN_ENDED_PATTERNS = OPEN_ENDED_FAMILIES.flatMap((family) =>
  family.variants.map((variant) => {
    const names = [];
    const parts = [];
    const slots = /\{(\w+)\}/g;
    let last = 0;
    let hit;
    while ((hit = slots.exec(variant.text)) !== null) {
      parts.push(escapeOpenEndedLiteral(variant.text.slice(last, hit.index)));
      const type = variant.slots[hit[1]];
      parts.push(type === "int" ? "(\\d+)" : type === "name" ? "([A-Z][a-z]+)" : "([a-z]+)");
      names.push(hit[1]);
      last = hit.index + hit[0].length;
    }
    parts.push(escapeOpenEndedLiteral(variant.text.slice(last)));
    return { family, variant, names, regex: new RegExp(`^${parts.join("")}$`, "i") };
  })
);

/**
 * Parse an open-ended question into its family and parameters.
 *
 * @returns {{kind:string, contract:string, steps:number, params:object}|null}
 */
function openEndedQuestionParams(question) {
  const raw = String(question ?? "").trim();
  if (!raw) return null;
  // The short-answer contract is part of the question, so it is stripped before
  // the shape is matched — and it must agree with the family's own contract.
  let text = raw;
  let instruction = null;
  for (const ins of OPEN_ENDED_INSTRUCTIONS) {
    if (text.toLowerCase().endsWith(` ${ins}`)) {
      instruction = ins;
      text = text.slice(0, -(ins.length + 1)).trim();
      break;
    }
  }
  for (const pattern of OPEN_ENDED_PATTERNS) {
    const match = pattern.regex.exec(text);
    if (!match) continue;
    const params = {};
    let coherent = true;
    pattern.names.forEach((name, i) => {
      const raw2 = match[i + 1];
      const type = pattern.variant.slots[name];
      const value = type === "int" ? Number(raw2) : type === "name" ? raw2 : raw2.toLowerCase();
      // The fragment uses exact SAFE integers. A longer decimal is not rounded
      // into a certificate: it is outside the fragment and is refused.
      if (type === "int" && !Number.isSafeInteger(value)) coherent = false;
      // a proper name must be capitalized in the ORIGINAL text
      if (type === "name" && !/^[A-Z]/.test(raw2)) coherent = false;
      // a slot that appears twice must carry the SAME value both times —
      // "there are 47 apples … how many oranges are left?" is not this shape
      if (Object.prototype.hasOwnProperty.call(params, name) && params[name] !== value) coherent = false;
      params[name] = value;
    });
    if (!coherent) continue;
    if (!openEndedQuestionWellPosed(pattern.family.kind, params)) continue;
    // the question's own contract must agree with the family's contract
    if (instruction && instruction !== OPEN_ENDED_CONTRACT_TEXT[pattern.family.contract]) continue;
    return {
      kind: pattern.family.kind,
      contract: pattern.family.contract,
      steps: pattern.family.steps,
      params,
    };
  }
  return null;
}

/** An exact integer the IEEE-754 representation can carry without rounding. */
function openEndedSafeInteger(value) {
  return Number.isSafeInteger(value) ? value : null;
}

function openEndedAdd(a, b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return null;
  return openEndedSafeInteger(a + b);
}
function openEndedSubtract(a, b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return null;
  return openEndedSafeInteger(a - b);
}
function openEndedMultiply(a, b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return null;
  return openEndedSafeInteger(a * b);
}

/** The regular singular/plural pairs this published grammar actually owns. */
function openEndedPluralMatches(singular, plural) {
  return typeof singular === "string" && typeof plural === "string" && `${singular}s` === plural;
}

/**
 * Semantic coherence is part of the fragment, not a generator convention.
 *
 * A notebook's price says nothing about the price of apples; seven objects
 * cannot be taken from five; a discount above 100% has no non-negative price;
 * and a purchase cannot cost more than the cash paid when change is asked.
 * The generator already avoided these cases. The public parser now refuses
 * them too, instead of certifying arithmetic for a different question.
 */
function openEndedQuestionWellPosed(kind, p) {
  if (!p) return false;
  switch (kind) {
    case "unit-cost-total": return openEndedPluralMatches(p.item, p.items);
    case "take-away": return p.k <= p.n;
    case "difference-of-possessions": return p.name !== p.name2 && p.m <= p.n;
    case "discount-price": return p.d >= 0 && p.d <= 100;
    case "two-step-boxes": {
      const total = openEndedMultiply(p.b, p.c);
      return total !== null && p.g <= total;
    }
    case "arithmetic-sequence": return p.k >= 1;
    case "equal-share-remainder": return p.m > 0;
    case "unit-rate": return p.n > 0;
    case "change-from-cash": {
      if (!openEndedPluralMatches(p.item, p.items) || !openEndedPluralMatches(p.item2, p.items2)) return false;
      if (p.item === p.item2) return false;
      const left = openEndedMultiply(p.n, p.p);
      const right = openEndedMultiply(p.m, p.q);
      const spent = left === null || right === null ? null : openEndedAdd(left, right);
      return spent !== null && p.cash >= spent;
    }
    default: return true;
  }
}

/** Exact integer division — a non-exact or unsafe quotient has no answer. */
function openEndedExactDivide(numerator, denominator) {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator === 0) return null;
  if (numerator % denominator !== 0) return null;
  return openEndedSafeInteger(numerator / denominator);
}

/**
 * The answer, computed from the parameters with exact integer arithmetic.
 *
 * @returns {string|null} the bare value, or null when the question has no
 *   single exact answer inside this fragment
 */
function computeOpenEndedAnswer(kind, params) {
  if (!openEndedQuestionWellPosed(kind, params)) return null;
  switch (kind) {
    case "rate-time-distance": {
      const value = openEndedMultiply(params.v, params.t);
      return value === null ? null : String(value);
    }
    case "unit-cost-total": {
      const value = openEndedMultiply(params.p, params.n);
      return value === null ? null : String(value);
    }
    case "take-away": {
      const value = openEndedSubtract(params.n, params.k);
      return value === null ? null : String(value);
    }
    case "percent-of": {
      const product = openEndedMultiply(params.p, params.n);
      const value = product === null ? null : openEndedExactDivide(product, 100);
      return value === null ? null : String(value);
    }
    case "average-of-three": {
      const sum = openEndedAdd(openEndedAdd(params.a, params.b), params.c);
      const value = sum === null ? null : openEndedExactDivide(sum, 3);
      return value === null ? null : String(value);
    }
    case "difference-of-possessions": {
      const value = openEndedSubtract(params.n, params.m);
      return value === null ? null : String(value);
    }
    case "discount-price": {
      const remaining = openEndedSubtract(100, params.d);
      const product = remaining === null ? null : openEndedMultiply(params.p, remaining);
      const value = product === null ? null : openEndedExactDivide(product, 100);
      return value === null ? null : String(value);
    }
    case "two-step-boxes": {
      const total = openEndedMultiply(params.b, params.c);
      const value = total === null ? null : openEndedSubtract(total, params.g);
      return value === null ? null : String(value);
    }
    case "arithmetic-sequence": {
      const diff = openEndedSubtract(params.b, params.a);
      const second = openEndedSubtract(params.c, params.b);
      const third = openEndedSubtract(params.e, params.c);
      if (diff === null || second !== diff || third !== diff) return null;
      const offset = openEndedMultiply(openEndedSubtract(params.k, 1), diff);
      const value = offset === null ? null : openEndedAdd(params.a, offset);
      return value === null ? null : String(value);
    }
    case "equal-share-remainder": {
      if (!Number.isSafeInteger(params.n) || !Number.isSafeInteger(params.m) || params.m <= 0) return null;
      const each = openEndedSafeInteger(Math.floor(params.n / params.m));
      const shared = each === null ? null : openEndedMultiply(params.m, each);
      const value = shared === null ? null : openEndedSubtract(params.n, shared);
      return value === null || value < 0 ? null : String(value);
    }
    case "unit-rate": {
      const product = openEndedMultiply(params.p, params.k);
      const value = product === null ? null : openEndedExactDivide(product, params.n);
      return value === null ? null : String(value);
    }
    case "change-from-cash": {
      const left = openEndedMultiply(params.n, params.p);
      const right = openEndedMultiply(params.m, params.q);
      const spent = left === null || right === null ? null : openEndedAdd(left, right);
      const value = spent === null ? null : openEndedSubtract(params.cash, spent);
      return value === null || value < 0 ? null : String(value);
    }
    default: return null;
  }
}

/**
 * The FORMAL TRANSLATION — the arithmetic the sentence became.
 *
 * It is carried in the certificate so a third party can check the arithmetic
 * without re-implementing the parser: the form is a small expression over
 * integers, and evaluating it must give the answer.
 */
function openEndedForm(kind, params) {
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
 * A tiny exact-integer expression evaluator for the formal forms.
 *
 * Integers only: `+ - * /` and parentheses, with `*` and `/` binding tighter
 * than `+` and `-`. A division that is not exact is REFUSED — a form that
 * needs a fraction has no exact integer answer, and rounding it here would
 * make the proof disagree with the question.
 *
 * @returns {number|null}
 */
function evaluateOpenEndedForm(form) {
  const text = String(form ?? "");
  let at = 0;
  const skip = () => { while (at < text.length && /\s/.test(text[at])) at += 1; };
  const peek = () => { skip(); return text[at] ?? ""; };
  const eat = (ch) => { skip(); if (text[at] !== ch) return false; at += 1; return true; };
  const number = () => {
    skip();
    const start = at;
    while (at < text.length && /[0-9]/.test(text[at])) at += 1;
    if (at === start) return null;
    return openEndedSafeInteger(Number(text.slice(start, at)));
  };
  const expression = () => {
    let left = term();
    if (left === null) return null;
    for (;;) {
      const op = peek();
      if (op !== "+" && op !== "-") return left;
      at += 1;
      const right = term();
      if (right === null) return null;
      left = op === "+" ? openEndedAdd(left, right) : openEndedSubtract(left, right);
      if (left === null) return null;
    }
  };
  const term = () => {
    let left = factor();
    if (left === null) return null;
    for (;;) {
      const op = peek();
      if (op !== "*" && op !== "/") return left;
      at += 1;
      const right = factor();
      if (right === null) return null;
      if (op === "*") left = openEndedMultiply(left, right);
      else {
        if (right === 0) return null;
        if (left % right !== 0) return null; // an inexact division has no exact answer
        left = openEndedExactDivide(left, right);
      }
      if (left === null) return null;
    }
  };
  const factor = () => {
    skip();
    if (eat("(")) {
      const inner = expression();
      if (inner === null) return null;
      if (!eat(")")) return null;
      return inner;
    }
    if (eat("-")) {
      const inner = factor();
      return inner === null ? null : openEndedSafeInteger(-inner);
    }
    return number();
  };
  const value = expression();
  if (value === null) return null;
  skip();
  return at === text.length ? value : null;
}

/**
 * A CERTIFIED ANSWER TO AN OPEN-ENDED QUESTION.
 *
 * The certificate binds the question's sha256, the family, the parameters, the
 * formal translation and the answer. A verifier re-parses the question,
 * re-derives the form, evaluates it with exact integer arithmetic, and checks
 * that the answer is the same — for the same question, from the proof alone.
 */
function certifiedOpenEnded(question) {
  const text = String(question ?? "");
  const parsed = openEndedQuestionParams(text);
  if (!parsed) return null;
  const answer = computeOpenEndedAnswer(parsed.kind, parsed.params);
  if (answer === null) return null;
  const form = openEndedForm(parsed.kind, parsed.params);
  if (form === null) return null;
  if (evaluateOpenEndedForm(form) !== Number(answer)) return null;
  const proof = {
    question: sha256HexSync(text),
    kind: parsed.kind,
    contract: parsed.contract,
    steps: parsed.steps,
    params: { ...parsed.params },
    form,
    answer,
  };
  return { text: answer, proof };
}

/** Verify an open-ended certificate against the question it claims to answer. */
function verifyOpenEndedCertificate(question, cert) {
  const text = String(question ?? "");
  if (!cert || !cert.proof || typeof cert.proof.question !== "string") return false;
  if (cert.proof.question !== sha256HexSync(text)) return false;
  const parsed = openEndedQuestionParams(text);
  if (!parsed) return false;
  if (cert.proof.kind !== parsed.kind) return false;
  if (cert.proof.contract !== parsed.contract) return false;
  if (cert.proof.steps !== parsed.steps) return false;
  // the proof's parameters must be EXACTLY the question's parameters — the
  // same keys, the same values. A proof that carries an extra parameter is a
  // certificate about a different question.
  const carried = cert.proof.params ?? {};
  const carriedKeys = Object.keys(carried).sort();
  const wantedKeys = Object.keys(parsed.params).sort();
  if (carriedKeys.length !== wantedKeys.length) return false;
  if (carriedKeys.some((k, i) => k !== wantedKeys[i])) return false;
  if (wantedKeys.some((k) => carried[k] !== parsed.params[k])) return false;
  const form = openEndedForm(parsed.kind, parsed.params);
  if (!form || form !== cert.proof.form) return false;
  const answer = computeOpenEndedAnswer(parsed.kind, parsed.params);
  if (answer === null) return false;
  if (evaluateOpenEndedForm(form) !== Number(answer)) return false;
  return answer === cert.text && answer === cert.proof.answer;
}

// ---------------------------------------------------------------------------
// CERTIFIED LONG CONTEXT — exact questions over a document larger than the
// model's 512-token window.
//
// The model alone truncates. The deterministic path does not: it commits to
// every byte of the document, parses every sentence, and answers only when the
// answer is a function of those bytes. It is deliberately a CONTROLLED natural
// language, not free-form prose: a shape it does not own is REFUSED. A certificate
// about prose it misread would be worse than no certificate.
// ---------------------------------------------------------------------------

const LONG_CONTEXT_HEADER = "document:\n";
const LONG_CONTEXT_FOOTER = "\na: ";
const LONG_CONTEXT_MARKER = "\nq: ";
const LONG_CONTEXT_MAX_CHARS = 8 * 1024 * 1024;
const LONG_CONTEXT_MAX_LINES = 100000;
const LONG_CONTEXT_INSTRUCTIONS = {
  number: "answer with only the number.",
  name: "answer with only the name.",
};

const LONG_CONTEXT_FAMILIES = [
  {
    kind: "fact-lookup", contract: "number", steps: 1,
    variants: ["How many {object} does {name} have?"],
  },
  {
    kind: "fact-max-name", contract: "name", steps: 2,
    variants: ["Who has the most {object}?"],
  },
  {
    kind: "fact-min-name", contract: "name", steps: 2,
    variants: ["Who has the fewest {object}?"],
  },
  {
    kind: "fact-total", contract: "number", steps: 2,
    variants: ["How many {object} are there in total?"],
  },
  {
    kind: "fact-rank-name", contract: "name", steps: 3,
    variants: ["Who has the {ordinal} most {object}?"],
  },
  {
    kind: "fact-count-above", contract: "number", steps: 2,
    variants: ["How many people have more than {threshold} {object}?"],
  },
  {
    kind: "fact-difference", contract: "number", steps: 2,
    variants: ["How many more {object} does {name1} have than {name2}?"],
  },
];

const LONG_CONTEXT_ORDINALS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};

/** Escape a literal used inside a generated question pattern. */
function escapeLongLiteral(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One anchored pattern per published sentence shape. */
const LONG_CONTEXT_PATTERNS = LONG_CONTEXT_FAMILIES.flatMap((family) =>
  family.variants.map((variant) => {
    const names = [];
    const parts = [];
    let last = 0;
    let hit;
    const slots = /\{(\w+)\}/g;
    while ((hit = slots.exec(variant)) !== null) {
      parts.push(escapeLongLiteral(variant.slice(last, hit.index)));
      const slot = hit[1];
      parts.push(slot === "name" || slot === "name1" || slot === "name2"
        ? "([A-Z][a-z]+(?:[A-Z][a-z]+)*)"
        : slot === "threshold" ? "(\\d+)" : "([a-z]+)");
      names.push(slot);
      last = hit.index + hit[0].length;
    }
    parts.push(escapeLongLiteral(variant.slice(last)));
    return { family, names, regex: new RegExp(`^${parts.join("")}$`, "i") };
  })
);

/**
 * Parse every sentence of a long document. A line the shape does not own is
 * refused: a reader that silently skipped prose could certify an answer to a
 * document it never understood.
 */
function parseLongContextDocument(text) {
  const raw = String(text ?? "");
  if (!raw || raw.length > LONG_CONTEXT_MAX_CHARS) return null;
  const lines = raw.split("\n");
  if (!lines.length || lines.length > LONG_CONTEXT_MAX_LINES) return null;
  const facts = [];
  const seen = new Set();
  const pattern = /^([A-Z][a-z]+(?:[A-Z][a-z]+)*) has (\d+) ([a-z]+)\.$/;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].endsWith("\r") ? lines[i].slice(0, -1) : lines[i];
    const match = pattern.exec(line);
    if (!match) return null;
    const count = Number(match[2]);
    if (!Number.isSafeInteger(count)) return null;
    const key = `${match[1]}\u0000${match[3]}`;
    if (seen.has(key)) return null; // two conflicting facts have no single answer
    seen.add(key);
    facts.push({ name: match[1], count, object: match[3], line: i });
  }
  return { text: raw, lines: lines.length, chars: raw.length, facts };
}

/** Parse the prompt into its document, question, family and parameters. */
function longContextQuestionParams(prompt) {
  const text = String(prompt ?? "");
  const at = text.lastIndexOf(LONG_CONTEXT_MARKER);
  if (at < 0 || !text.startsWith(LONG_CONTEXT_HEADER) || !text.endsWith(LONG_CONTEXT_FOOTER)) return null;
  const documentText = text.slice(LONG_CONTEXT_HEADER.length, at);
  let question = text.slice(at + LONG_CONTEXT_MARKER.length, text.length - LONG_CONTEXT_FOOTER.length);
  if (!question || question.includes("\n")) return null;

  let instruction = null;
  for (const [contract, text2] of Object.entries(LONG_CONTEXT_INSTRUCTIONS)) {
    if (question.toLowerCase().endsWith(` ${text2}`)) {
      instruction = contract;
      question = question.slice(0, -(text2.length + 1)).trim();
      break;
    }
  }
  const parsedDocument = parseLongContextDocument(documentText);
  if (!parsedDocument) return null;

  for (const pattern of LONG_CONTEXT_PATTERNS) {
    const match = pattern.regex.exec(question);
    if (!match) continue;
    const params = {};
    let coherent = true;
    pattern.names.forEach((slot, i) => {
      const captured = match[i + 1];
      let value = captured;
      if (slot === "threshold") {
        value = Number(captured);
        if (!Number.isSafeInteger(value)) coherent = false;
      } else if (slot === "name" || slot === "name1" || slot === "name2") {
        if (!/^[A-Z][a-z]+(?:[A-Z][a-z]+)*$/.test(captured)) coherent = false;
      } else {
        value = captured.toLowerCase();
      }
      if (Object.prototype.hasOwnProperty.call(params, slot) && params[slot] !== value) coherent = false;
      params[slot] = value;
    });
    if (!coherent) continue;
    if (instruction && instruction !== pattern.family.contract) continue;
    if (pattern.family.kind === "fact-rank-name" && !LONG_CONTEXT_ORDINALS[params.ordinal]) continue;
    return {
      prompt: text,
      document: parsedDocument,
      question,
      kind: pattern.family.kind,
      contract: pattern.family.contract,
      steps: pattern.family.steps,
      params,
    };
  }
  return null;
}

/** The exact-integer answer and the lines that prove it, or null to refuse. */
function computeLongContextAnswer(parsed) {
  if (!parsed) return null;
  const facts = parsed.document.facts;
  const relevant = facts.filter((f) => f.object === parsed.params.object);
  const indices = relevant.map((f) => f.line);
  let text = null;
  switch (parsed.kind) {
    case "fact-lookup": {
      const found = relevant.find((f) => f.name === parsed.params.name);
      if (!found) return null;
      text = String(found.count);
      return { text, selection: [found.line] };
    }
    case "fact-max-name":
    case "fact-min-name": {
      if (!relevant.length) return null;
      const counts = relevant.map((f) => f.count);
      if (new Set(counts).size !== counts.length) return null; // a tie is not an answer
      const chosen = relevant.reduce((best, f) => parsed.kind === "fact-max-name"
        ? (f.count > best.count ? f : best)
        : (f.count < best.count ? f : best));
      return { text: chosen.name, selection: [...indices] };
    }
    case "fact-total": {
      if (!relevant.length) return null;
      const total = relevant.reduce((sum, f) => sum + f.count, 0);
      if (!Number.isSafeInteger(total)) return null;
      return { text: String(total), selection: [...indices] };
    }
    case "fact-rank-name": {
      if (!relevant.length) return null;
      const counts = relevant.map((f) => f.count);
      if (new Set(counts).size !== counts.length) return null;
      const ranked = [...relevant].sort((a, b) => b.count - a.count);
      const wanted = LONG_CONTEXT_ORDINALS[parsed.params.ordinal];
      if (!wanted || wanted > ranked.length) return null;
      return { text: ranked[wanted - 1].name, selection: [...indices] };
    }
    case "fact-count-above": {
      const count = relevant.filter((f) => f.count > parsed.params.threshold).length;
      return { text: String(count), selection: [...indices] };
    }
    case "fact-difference": {
      const first = relevant.find((f) => f.name === parsed.params.name1);
      const second = relevant.find((f) => f.name === parsed.params.name2);
      if (!first || !second || first.count < second.count) return null;
      const difference = first.count - second.count;
      if (!Number.isSafeInteger(difference)) return null;
      return {
        text: String(difference),
        selection: [first.line, second.line].sort((a, b) => a - b),
      };
    }
    default: return null;
  }
}

function longContextEqualParams(a, b) {
  const left = Object.keys(a ?? {}).sort();
  const right = Object.keys(b ?? {}).sort();
  if (left.length !== right.length) return false;
  if (left.some((key, i) => key !== right[i])) return false;
  return left.every((key) => a[key] === b[key]);
}


/** A certified answer about a document larger than the model's window. */
function certifiedLongContext(prompt) {
  try {
    const parsed = longContextQuestionParams(prompt);
    if (!parsed) return null;
    const result = computeLongContextAnswer(parsed);
    if (!result) return null;
    const proof = {
      prompt: sha256HexSync(parsed.prompt),
      document: sha256HexSync(parsed.document.text),
      lines: parsed.document.lines,
      chars: parsed.document.chars,
      kind: parsed.kind,
      contract: parsed.contract,
      steps: parsed.steps,
      params: { ...parsed.params },
      selection: result.selection,
      answer: result.text,
    };
    return { text: result.text, proof };
  } catch { return null; }
}

/** Verify a long-context certificate against the exact bytes it claims. */
function verifyLongContextCertificate(prompt, cert) {
  try {
    const parsed = longContextQuestionParams(prompt);
    if (!parsed || !cert || !cert.proof) return false;
    if (cert.proof.prompt !== sha256HexSync(parsed.prompt)) return false;
    if (cert.proof.document !== sha256HexSync(parsed.document.text)) return false;
    if (cert.proof.lines !== parsed.document.lines || cert.proof.chars !== parsed.document.chars) return false;
    if (cert.proof.kind !== parsed.kind || cert.proof.contract !== parsed.contract) return false;
    if (cert.proof.steps !== parsed.steps) return false;
    if (!longContextEqualParams(cert.proof.params, parsed.params)) return false;
    const result = computeLongContextAnswer(parsed);
    if (!result) return false;
    if (JSON.stringify(cert.proof.selection) !== JSON.stringify(result.selection)) return false;
    return result.text === cert.text && result.text === cert.proof.answer;
  } catch { return false; }
}


// ---------------------------------------------------------------------------
// CERTIFIED PROSE CONTEXT — long documents containing narrative prose with
// intentional distractor sentences around the factual sentences.
//
// The long-context layer accepts a pure fact list. Real prose mixes the facts
// with sentences that carry no answerable data. This layer recognises every
// sentence by shape — a fact sentence (`The <Name> stall has <N> <object> for
// sale.`) or one of five named distractor shapes — and refuses any line outside
// that grammar. The proof records how many sentences of each distractor shape
// were parsed, so an ignored line could never hide inside the document digest.
// ---------------------------------------------------------------------------

const PROSE_CONTEXT_HEADER = "report:\n";
const PROSE_CONTEXT_MAX_CHARS = 8 * 1024 * 1024;
const PROSE_CONTEXT_MAX_LINES = 100000;
const PROSE_CONTEXT_DISTRACTOR_SHAPES = ["band", "close", "lanterns", "open", "weather"];

const PROSE_CONTEXT_FAMILIES = [
  {
    kind: "prose-fact-lookup", contract: "number", steps: 1,
    variants: ["How many {object} does {name} have?"],
  },
  {
    kind: "prose-fact-max-name", contract: "name", steps: 2,
    variants: ["Who has the most {object}?"],
  },
  {
    kind: "prose-fact-min-name", contract: "name", steps: 2,
    variants: ["Who has the fewest {object}?"],
  },
  {
    kind: "prose-fact-total", contract: "number", steps: 2,
    variants: ["How many {object} are there in total?"],
  },
  {
    kind: "prose-fact-rank-name", contract: "name", steps: 3,
    variants: ["Who has the {ordinal} most {object}?"],
  },
  {
    kind: "prose-fact-count-above", contract: "number", steps: 2,
    variants: ["How many people have more than {threshold} {object}?"],
  },
  {
    kind: "prose-fact-difference", contract: "number", steps: 2,
    variants: ["How many more {object} does {name1} have than {name2}?"],
  },
];

const PROSE_CONTEXT_PATTERNS = PROSE_CONTEXT_FAMILIES.flatMap((family) =>
  family.variants.map((variant) => {
    const names = [];
    const parts = [];
    let last = 0;
    let hit;
    const slots = /\{(\w+)\}/g;
    while ((hit = slots.exec(variant)) !== null) {
      parts.push(escapeLongLiteral(variant.slice(last, hit.index)));
      const slot = hit[1];
      parts.push(slot === "name" || slot === "name1" || slot === "name2"
        ? "([A-Z][a-z]+(?:[A-Z][a-z]+)*)"
        : slot === "threshold" ? "(\\d+)" : "([a-z]+)");
      names.push(slot);
      last = hit.index + hit[0].length;
    }
    parts.push(escapeLongLiteral(variant.slice(last)));
    return { family, names, regex: new RegExp(`^${parts.join("")}$`, "i") };
  })
);

const PROSE_CONTEXT_FACT_LINE = /^The ([A-Z][a-z]+(?:[A-Z][a-z]+)*) stall has (\d+) ([a-z]+) for sale\.$/;
const PROSE_CONTEXT_DISTRACTOR_PATTERNS = [
  { shape: "open", regex: /^The market opens at ((?:1[0-2])|[1-9]) in the morning\.$/ },
  { shape: "close", regex: /^The market closes at ((?:1[0-2])|[1-9]) in the evening\.$/ },
  { shape: "weather", regex: /^The weather is ([a-z]+) today\.$/ },
  { shape: "band", regex: /^A band plays ([a-z]+) near the gate\.$/ },
  { shape: "lanterns", regex: /^The lanterns are ([a-z]+) this week\.$/ },
];

/**
 * Parse every line of a prose report. A line that is neither a fact sentence
 * nor one of the five named distractor shapes refuses the whole document: a
 * reader that skipped prose it did not understand could certify nonsense.
 */
function parseProseContextDocument(text) {
  const raw = String(text ?? "");
  if (!raw || raw.length > PROSE_CONTEXT_MAX_CHARS) return null;
  const lines = raw.split("\n");
  if (!lines.length || lines.length > PROSE_CONTEXT_MAX_LINES) return null;
  const facts = [];
  const seen = new Set();
  const distractors = { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 };
  let distractorLines = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].endsWith("\r") ? lines[i].slice(0, -1) : lines[i];
    const fact = PROSE_CONTEXT_FACT_LINE.exec(line);
    if (fact) {
      const count = Number(fact[2]);
      if (!Number.isSafeInteger(count)) return null;
      const key = `${fact[1]}\u0000${fact[3]}`;
      if (seen.has(key)) return null; // two conflicting facts have no single answer
      seen.add(key);
      facts.push({ name: fact[1], count, object: fact[3], line: i });
      continue;
    }
    let matched = false;
    for (const shape of PROSE_CONTEXT_DISTRACTOR_PATTERNS) {
      if (!shape.regex.test(line)) continue;
      distractors[shape.shape] += 1;
      distractorLines += 1;
      matched = true;
      break;
    }
    if (!matched) return null;
  }
  return {
    text: raw, lines: lines.length, chars: raw.length, facts,
    distractors, distractorLines,
  };
}

/** Parse a prose-context prompt into document, question, family and params. */
function proseContextQuestionParams(prompt) {
  const text = String(prompt ?? "");
  const at = text.lastIndexOf(LONG_CONTEXT_MARKER);
  if (at < 0 || !text.startsWith(PROSE_CONTEXT_HEADER) || !text.endsWith(LONG_CONTEXT_FOOTER)) return null;
  const documentText = text.slice(PROSE_CONTEXT_HEADER.length, at);
  let question = text.slice(at + LONG_CONTEXT_MARKER.length, text.length - LONG_CONTEXT_FOOTER.length);
  if (!question || question.includes("\n")) return null;

  let instruction = null;
  for (const [contract, wording] of Object.entries(LONG_CONTEXT_INSTRUCTIONS)) {
    if (question.toLowerCase().endsWith(` ${wording}`)) {
      instruction = contract;
      question = question.slice(0, -(wording.length + 1)).trim();
      break;
    }
  }
  const parsedDocument = parseProseContextDocument(documentText);
  if (!parsedDocument) return null;

  for (const pattern of PROSE_CONTEXT_PATTERNS) {
    const match = pattern.regex.exec(question);
    if (!match) continue;
    const params = {};
    let coherent = true;
    pattern.names.forEach((slot, i) => {
      const captured = match[i + 1];
      let value = captured;
      if (slot === "threshold") {
        value = Number(captured);
        if (!Number.isSafeInteger(value)) coherent = false;
      } else if (slot === "name" || slot === "name1" || slot === "name2") {
        if (!/^[A-Z][a-z]+(?:[A-Z][a-z]+)*$/.test(captured)) coherent = false;
      } else {
        value = captured.toLowerCase();
      }
      if (Object.prototype.hasOwnProperty.call(params, slot) && params[slot] !== value) coherent = false;
      params[slot] = value;
    });
    if (!coherent) continue;
    if (instruction && instruction !== pattern.family.contract) continue;
    if (pattern.family.kind === "prose-fact-rank-name" && !LONG_CONTEXT_ORDINALS[params.ordinal]) continue;
    return {
      prompt: text,
      document: parsedDocument,
      question,
      kind: pattern.family.kind,
      contract: pattern.family.contract,
      steps: pattern.family.steps,
      params,
    };
  }
  return null;
}

/** The exact-integer answer and the lines that prove it, or null to refuse. */
function computeProseContextAnswer(parsed) {
  if (!parsed) return null;
  const facts = parsed.document.facts;
  const relevant = facts.filter((f) => f.object === parsed.params.object);
  const indices = relevant.map((f) => f.line);
  let text = null;
  switch (parsed.kind) {
    case "prose-fact-lookup": {
      const found = relevant.find((f) => f.name === parsed.params.name);
      if (!found) return null;
      text = String(found.count);
      return { text, selection: [found.line] };
    }
    case "prose-fact-max-name":
    case "prose-fact-min-name": {
      if (!relevant.length) return null;
      const counts = relevant.map((f) => f.count);
      if (new Set(counts).size !== counts.length) return null; // a tie is not an answer
      const chosen = relevant.reduce((best, f) => parsed.kind === "prose-fact-max-name"
        ? (f.count > best.count ? f : best)
        : (f.count < best.count ? f : best));
      return { text: chosen.name, selection: [...indices] };
    }
    case "prose-fact-total": {
      if (!relevant.length) return null;
      const total = relevant.reduce((sum, f) => sum + f.count, 0);
      if (!Number.isSafeInteger(total)) return null;
      return { text: String(total), selection: [...indices] };
    }
    case "prose-fact-rank-name": {
      if (!relevant.length) return null;
      const counts = relevant.map((f) => f.count);
      if (new Set(counts).size !== counts.length) return null;
      const ranked = [...relevant].sort((a, b) => b.count - a.count);
      const wanted = LONG_CONTEXT_ORDINALS[parsed.params.ordinal];
      if (!wanted || wanted > ranked.length) return null;
      return { text: ranked[wanted - 1].name, selection: [...indices] };
    }
    case "prose-fact-count-above": {
      const count = relevant.filter((f) => f.count > parsed.params.threshold).length;
      return { text: String(count), selection: [...indices] };
    }
    case "prose-fact-difference": {
      const first = relevant.find((f) => f.name === parsed.params.name1);
      const second = relevant.find((f) => f.name === parsed.params.name2);
      if (!first || !second || first.count < second.count) return null;
      const difference = first.count - second.count;
      if (!Number.isSafeInteger(difference)) return null;
      return {
        text: String(difference),
        selection: [first.line, second.line].sort((a, b) => a - b),
      };
    }
    default: return null;
  }
}

function proseContextDistractorsEqual(a, b) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return false;
  const left = Object.keys(a).sort();
  if (left.length !== PROSE_CONTEXT_DISTRACTOR_SHAPES.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== PROSE_CONTEXT_DISTRACTOR_SHAPES[i]) return false;
    if (a[left[i]] !== b[left[i]]) return false;
  }
  return true;
}

/** A certified answer about a prose report larger than the model's window. */
function certifiedProseContext(prompt) {
  try {
    const parsed = proseContextQuestionParams(prompt);
    if (!parsed) return null;
    const result = computeProseContextAnswer(parsed);
    if (!result) return null;
    const proof = {
      shape: "prose-context",
      prompt: sha256HexSync(parsed.prompt),
      document: sha256HexSync(parsed.document.text),
      lines: parsed.document.lines,
      chars: parsed.document.chars,
      kind: parsed.kind,
      contract: parsed.contract,
      steps: parsed.steps,
      params: { ...parsed.params },
      distractors: { ...parsed.document.distractors },
      selection: result.selection,
      answer: result.text,
    };
    return { text: result.text, proof };
  } catch { return null; }
}

/** Verify a prose-context certificate against the exact bytes it claims. */
function verifyProseContextCertificate(prompt, cert) {
  try {
    const parsed = proseContextQuestionParams(prompt);
    if (!parsed || !cert || !cert.proof) return false;
    if (cert.proof.shape !== "prose-context") return false;
    if (cert.proof.prompt !== sha256HexSync(parsed.prompt)) return false;
    if (cert.proof.document !== sha256HexSync(parsed.document.text)) return false;
    if (cert.proof.lines !== parsed.document.lines || cert.proof.chars !== parsed.document.chars) return false;
    if (cert.proof.kind !== parsed.kind || cert.proof.contract !== parsed.contract) return false;
    if (cert.proof.steps !== parsed.steps) return false;
    if (!longContextEqualParams(cert.proof.params, parsed.params)) return false;
    if (!proseContextDistractorsEqual(cert.proof.distractors, parsed.document.distractors)) return false;
    const result = computeProseContextAnswer(parsed);
    if (!result) return false;
    if (JSON.stringify(cert.proof.selection) !== JSON.stringify(result.selection)) return false;
    return result.text === cert.text && result.text === cert.proof.answer;
  } catch { return false; }
}

// ---------------------------------------------------------------------------
// CERTIFIED MULTI-REPORT JOINS
//
// One prose report is a single document. Real questions join facts about the
// same entity across several independent reports — "How many apples does
// Alice have in total across all reports?" — and a reader that only looked at
// one report would be confidently wrong. This layer accepts `reports:` with a
// `---` line between reports (at least two), parses EACH report with the same
// prose grammar (facts + the five named distractor shapes), then joins by
// entity across report identity. Aggregated totals that tie refuse; a missing
// entity refuses; a line outside the grammar refuses the whole prompt.
//
// Its certificate is a distinct shape (`shape: "multi-report"`): it carries
// per-report digests/shape/distractor censuses, the aggregate census, and a
// selection of `[reportIndex, line]` pairs. It never carries the single-report
// `document` operand, and cross-shape input is refused by every layer.
// ---------------------------------------------------------------------------

const MULTI_REPORT_HEADER = "reports:\n";
const MULTI_REPORT_SEPARATOR = "---";
const MULTI_REPORT_MAX_CHARS = 8 * 1024 * 1024;
const MULTI_REPORT_MAX_REPORTS = 256;

const MULTI_REPORT_FAMILIES = [
  {
    kind: "multi-fact-lookup", contract: "number", steps: 2,
    variants: ["How many {object} does {name} have in total across all reports?"],
  },
  {
    kind: "multi-fact-count-reports", contract: "number", steps: 2,
    variants: ["In how many reports does {name} have {object}?"],
  },
  {
    kind: "multi-fact-max-name", contract: "name", steps: 3,
    variants: ["Who has the most {object} in total across all reports?"],
  },
  {
    kind: "multi-fact-min-name", contract: "name", steps: 3,
    variants: ["Who has the fewest {object} in total across all reports?"],
  },
  {
    kind: "multi-fact-total", contract: "number", steps: 2,
    variants: ["How many {object} are there in total across all reports?"],
  },
  {
    kind: "multi-fact-rank-name", contract: "name", steps: 4,
    variants: ["Who has the {ordinal} most {object} in total across all reports?"],
  },
  {
    kind: "multi-fact-count-above", contract: "number", steps: 3,
    variants: ["How many people have more than {threshold} {object} in total across all reports?"],
  },
  {
    kind: "multi-fact-difference", contract: "number", steps: 3,
    variants: ["How many more {object} does {name1} have than {name2} in total across all reports?"],
  },
];

const MULTI_REPORT_PATTERNS = MULTI_REPORT_FAMILIES.flatMap((family) =>
  family.variants.map((variant) => {
    const names = [];
    const parts = [];
    let last = 0;
    let hit;
    const slots = /\{(\w+)\}/g;
    while ((hit = slots.exec(variant)) !== null) {
      parts.push(escapeLongLiteral(variant.slice(last, hit.index)));
      const slot = hit[1];
      parts.push(slot === "name" || slot === "name1" || slot === "name2"
        ? "([A-Z][a-z]+(?:[A-Z][a-z]+)*)"
        : slot === "threshold" ? "(\\d+)" : "([a-z]+)");
      names.push(slot);
      last = hit.index + hit[0].length;
    }
    parts.push(escapeLongLiteral(variant.slice(last)));
    return { family, names, regex: new RegExp(`^${parts.join("")}$`, "i") };
  })
);

const MULTI_REPORT_PROOF_KEYS = [
  "answer", "contract", "distractors", "kind", "params",
  "prompt", "reports", "selection", "shape", "steps",
];
const MULTI_REPORT_REPORT_KEYS = ["chars", "distractors", "document", "lines"];

function exactObjectKeys(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const got = Object.keys(value).sort();
  if (got.length !== keys.length) return false;
  for (let i = 0; i < got.length; i += 1) {
    if (got[i] !== keys[i]) return false;
  }
  return true;
}

/**
 * Split the bytes between `reports:` and the question into at least two report
 * texts. A `---` line is a separator, never part of a report. Empty reports
 * are rejected by the prose parser, so leading/trailing/doubled separators
 * all refuse rather than inventing an empty document.
 */
function splitMultiReportDocuments(text) {
  const raw = String(text ?? "");
  if (!raw || raw.length > MULTI_REPORT_MAX_CHARS) return null;
  const lines = raw.split("\n");
  const chunks = [];
  let start = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].endsWith("\r") ? lines[i].slice(0, -1) : lines[i];
    if (line === MULTI_REPORT_SEPARATOR) {
      chunks.push(lines.slice(start, i).join("\n"));
      start = i + 1;
    }
  }
  chunks.push(lines.slice(start).join("\n"));
  if (chunks.length < 2 || chunks.length > MULTI_REPORT_MAX_REPORTS) return null;
  return chunks;
}

/** Parse a multi-report prompt into parsed reports, question, family, params. */
function parseMultiReportPrompt(prompt) {
  const text = String(prompt ?? "");
  const at = text.lastIndexOf(LONG_CONTEXT_MARKER);
  if (at < MULTI_REPORT_HEADER.length
    || !text.startsWith(MULTI_REPORT_HEADER)
    || !text.endsWith(LONG_CONTEXT_FOOTER)) return null;
  const documentText = text.slice(MULTI_REPORT_HEADER.length, at);
  const chunks = splitMultiReportDocuments(documentText);
  if (!chunks) return null;

  const reports = [];
  const distractors = { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 };
  for (const chunk of chunks) {
    const parsed = parseProseContextDocument(chunk);
    if (!parsed) return null;
    reports.push(parsed);
    for (const shape of PROSE_CONTEXT_DISTRACTOR_SHAPES) {
      distractors[shape] += parsed.distractors[shape];
    }
  }

  let question = text.slice(at + LONG_CONTEXT_MARKER.length, text.length - LONG_CONTEXT_FOOTER.length);
  if (!question || question.includes("\n")) return null;
  let instruction = null;
  for (const [contract, wording] of Object.entries(LONG_CONTEXT_INSTRUCTIONS)) {
    if (question.toLowerCase().endsWith(` ${wording}`)) {
      instruction = contract;
      question = question.slice(0, -(wording.length + 1)).trim();
      break;
    }
  }

  for (const pattern of MULTI_REPORT_PATTERNS) {
    const match = pattern.regex.exec(question);
    if (!match) continue;
    const params = {};
    let coherent = true;
    pattern.names.forEach((slot, i) => {
      const captured = match[i + 1];
      let value = captured;
      if (slot === "threshold") {
        value = Number(captured);
        if (!Number.isSafeInteger(value)) coherent = false;
      } else if (slot === "name" || slot === "name1" || slot === "name2") {
        if (!/^[A-Z][a-z]+(?:[A-Z][a-z]+)*$/.test(captured)) coherent = false;
      } else {
        value = captured.toLowerCase();
      }
      if (Object.prototype.hasOwnProperty.call(params, slot) && params[slot] !== value) coherent = false;
      params[slot] = value;
    });
    if (!coherent) continue;
    if (instruction && instruction !== pattern.family.contract) continue;
    if (pattern.family.kind === "multi-fact-rank-name"
      && !LONG_CONTEXT_ORDINALS[params.ordinal]) continue;
    return {
      prompt: text,
      reports,
      distractors,
      question,
      kind: pattern.family.kind,
      contract: pattern.family.contract,
      steps: pattern.family.steps,
      params,
    };
  }
  return null;
}

/** Aggregate facts by entity across report boundaries and prove the answer. */
function computeMultiReportAnswer(parsed) {
  if (!parsed) return null;
  const object = parsed.params.object;
  const relevant = [];
  for (let report = 0; report < parsed.reports.length; report += 1) {
    for (const fact of parsed.reports[report].facts) {
      if (fact.object === object) relevant.push({ report, ...fact });
    }
  }
  const pairsOf = (list) => list
    .map((fact) => [fact.report, fact.line])
    .sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  const allPairs = pairsOf(relevant);
  const byName = new Map();
  for (const fact of relevant) {
    if (!byName.has(fact.name)) byName.set(fact.name, { total: 0, facts: [], reports: new Set() });
    const entry = byName.get(fact.name);
    const next = entry.total + fact.count;
    if (!Number.isSafeInteger(next)) return null;
    entry.total = next;
    entry.facts.push(fact);
    entry.reports.add(fact.report);
  }
  const totals = [...byName.values()].map((entry) => entry.total);
  const totalsAreUnique = new Set(totals).size === totals.length;
  const p = parsed.params;

  switch (parsed.kind) {
    case "multi-fact-lookup": {
      const entry = byName.get(p.name);
      if (!entry) return null;
      return {
        text: String(entry.total),
        selection: pairsOf(entry.facts),
      };
    }
    case "multi-fact-count-reports": {
      const entry = byName.get(p.name);
      if (!entry || entry.reports.size === 0) return null;
      return {
        text: String(entry.reports.size),
        selection: pairsOf(entry.facts),
      };
    }
    case "multi-fact-max-name":
    case "multi-fact-min-name": {
      if (!relevant.length || !totalsAreUnique) return null;
      let chosenName = null;
      let chosenTotal = null;
      for (const [name, entry] of byName) {
        if (chosenTotal === null
          || (parsed.kind === "multi-fact-max-name" ? entry.total > chosenTotal : entry.total < chosenTotal)) {
          chosenName = name;
          chosenTotal = entry.total;
        }
      }
      return { text: chosenName, selection: allPairs };
    }
    case "multi-fact-total": {
      if (!relevant.length) return null;
      let total = 0;
      for (const fact of relevant) {
        total += fact.count;
        if (!Number.isSafeInteger(total)) return null;
      }
      return { text: String(total), selection: allPairs };
    }
    case "multi-fact-rank-name": {
      if (!relevant.length || !totalsAreUnique) return null;
      const wanted = LONG_CONTEXT_ORDINALS[p.ordinal];
      if (!wanted || wanted > byName.size) return null;
      const ranked = [...byName.entries()].sort((a, b) => b[1].total - a[1].total);
      return { text: ranked[wanted - 1][0], selection: allPairs };
    }
    case "multi-fact-count-above": {
      // A misspelt object must refuse, not certify "zero".
      if (!relevant.length) return null;
      let count = 0;
      for (const entry of byName.values()) {
        if (entry.total > p.threshold) count += 1;
      }
      return { text: String(count), selection: allPairs };
    }
    case "multi-fact-difference": {
      const first = byName.get(p.name1);
      const second = byName.get(p.name2);
      if (!first || !second || first.total < second.total) return null;
      const difference = first.total - second.total;
      if (!Number.isSafeInteger(difference)) return null;
      const selected = relevant.filter((fact) => fact.name === p.name1 || fact.name === p.name2);
      return { text: String(difference), selection: pairsOf(selected) };
    }
    default: return null;
  }
}

/** A certified answer that joins one entity across independent reports. */
function certifiedMultiReport(prompt) {
  try {
    const parsed = parseMultiReportPrompt(prompt);
    if (!parsed) return null;
    const result = computeMultiReportAnswer(parsed);
    if (!result) return null;
    const proof = {
      shape: "multi-report",
      prompt: sha256HexSync(parsed.prompt),
      reports: parsed.reports.map((report) => ({
        document: sha256HexSync(report.text),
        lines: report.lines,
        chars: report.chars,
        distractors: { ...report.distractors },
      })),
      kind: parsed.kind,
      contract: parsed.contract,
      steps: parsed.steps,
      params: { ...parsed.params },
      distractors: { ...parsed.distractors },
      selection: result.selection.map((pair) => [...pair]),
      answer: result.text,
    };
    return { text: result.text, proof };
  } catch { return null; }
}

/** Verify a multi-report certificate against the exact bytes it claims. */
function verifyMultiReportCertificate(prompt, cert) {
  try {
    const parsed = parseMultiReportPrompt(prompt);
    if (!parsed) return false;
    if (!exactObjectKeys(cert, ["proof", "text"])) return false;
    const proof = cert.proof;
    if (!exactObjectKeys(proof, MULTI_REPORT_PROOF_KEYS)) return false;
    if (proof.shape !== "multi-report") return false;
    if (proof.prompt !== sha256HexSync(parsed.prompt)) return false;
    if (!Array.isArray(proof.reports) || proof.reports.length !== parsed.reports.length) return false;
    for (let i = 0; i < parsed.reports.length; i += 1) {
      const entry = proof.reports[i];
      const report = parsed.reports[i];
      if (!exactObjectKeys(entry, MULTI_REPORT_REPORT_KEYS)) return false;
      if (entry.document !== sha256HexSync(report.text)) return false;
      if (entry.lines !== report.lines || entry.chars !== report.chars) return false;
      if (!proseContextDistractorsEqual(entry.distractors, report.distractors)) return false;
    }
    if (proof.kind !== parsed.kind || proof.contract !== parsed.contract) return false;
    if (proof.steps !== parsed.steps) return false;
    if (!longContextEqualParams(proof.params, parsed.params)) return false;
    if (!proseContextDistractorsEqual(proof.distractors, parsed.distractors)) return false;
    const result = computeMultiReportAnswer(parsed);
    if (!result) return false;
    if (JSON.stringify(proof.selection) !== JSON.stringify(result.selection)) return false;
    return result.text === cert.text && result.text === proof.answer;
  } catch { return false; }
}

// ---------------------------------------------------------------------------
// CERTIFIED LATENT-STEP MACHINE — StepJEPA's step-level unit, made checkable
//
// StepJEPA (arXiv:2611.40377) makes ONE LOGICAL REASONING STEP the unit of
// latent-state prediction: it predicts step-to-step transitions in
// representation space, halts adaptively, and can execute coherent chains
// longer than it was trained on. This layer is the verifier-backed
// counterpart. A prompt declares a three-register machine (initial latent
// state plus a program of straight-line operations around at most one
// `repeat N` block); a question asks about a state the prompt does not
// contain. The certificate carries the program operands and the latent
// trajectory: the prefix states, the loop's preperiod/cycle boundaries, and
// the suffix states. A verifier re-simulates every transition and re-derives
// the answer; anything outside the grammar is refused.
//
// The depth capability is the point: `repeat` counts reach 10^12, so the
// answer depends on more steps than the model's 512-token window (or a
// lifetime of token-level decoding) can hold. The proof commits to the cycle
// witness, not to every step. Adaptive halting is the `latent-first-hit`
// family: it answers with the first step at which a register reaches a
// target, or refuses when it never does.
// ---------------------------------------------------------------------------

const LATENT_STEP_HEADER = "machine:\n";
const LATENT_STEP_FOOTER = "\na: ";
const LATENT_STEP_MARKER = "\nq: ";
const LATENT_STEP_MAX_CHARS = 2 * 1024 * 1024;
const LATENT_STEP_MAX_PROGRAM = 20000;
const LATENT_STEP_MAX_BODY = 16;
const LATENT_STEP_MAX_REPEAT = 1000000000000;
const LATENT_STEP_MAX_CYCLE_SCAN = 20000;
const LATENT_STEP_VALUE_LIMIT = 1000000;
const LATENT_STEP_INSTRUCTION = "answer with only the number.";
const LATENT_STEP_REGISTERS = ["x", "y", "z"];

const LATENT_STEP_FAMILIES = [
  {
    kind: "latent-final", contract: "number", steps: 2,
    variants: ["What is {register} after all steps?"],
  },
  {
    kind: "latent-step", contract: "number", steps: 2,
    variants: ["What is {register} after step {step}?"],
  },
  {
    kind: "latent-first-hit", contract: "number", steps: 3,
    variants: ["At which step does {register} first equal {target}?"],
  },
  {
    kind: "latent-sum", contract: "number", steps: 3,
    variants: ["What is the sum of {register} after each step?"],
  },
  {
    kind: "latent-distinct", contract: "number", steps: 3,
    variants: ["How many distinct states are visited after each step?"],
  },
  {
    kind: "latent-max", contract: "number", steps: 2,
    variants: ["What is the largest value {register} reaches after any step?"],
  },
  {
    kind: "latent-min", contract: "number", steps: 2,
    variants: ["What is the smallest value {register} reaches after any step?"],
  },
  {
    kind: "latent-changes", contract: "number", steps: 3,
    variants: ["How many steps change {register}?"],
  },
];

const LATENT_STEP_PATTERNS = LATENT_STEP_FAMILIES.flatMap((family) =>
  family.variants.map((variant) => {
    const names = [];
    const parts = [];
    let last = 0;
    let hit;
    const slots = /\{(\w+)\}/g;
    while ((hit = slots.exec(variant)) !== null) {
      parts.push(escapeLongLiteral(variant.slice(last, hit.index)));
      const slot = hit[1];
      parts.push(slot === "register" ? "([xyz])" : slot === "step" ? "(\\d+)" : "(-?\\d+)");
      names.push(slot);
      last = hit.index + hit[0].length;
    }
    parts.push(escapeLongLiteral(variant.slice(last)));
    return { family, names, regex: new RegExp(`^${parts.join("")}$`, "i") };
  })
);

const LATENT_STEP_PROOF_KEYS = [
  "answer", "contract", "initial", "kind", "loop", "params",
  "prefix", "prompt", "repeat", "shape", "steps", "suffix", "trace",
];
const LATENT_STEP_LOOP_KEYS = ["boundaries", "final", "lambda", "mu"];
const LATENT_STEP_REPEAT_KEYS = ["body", "count"];
const LATENT_STEP_TRACE_KEYS = ["final", "prefix", "suffix"];
const LATENT_STEP_STATE_KEYS = ["x", "y", "z"];

function latentStepCloneState(state) {
  return { x: state.x, y: state.y, z: state.z };
}

function latentStepKey(state) {
  return `${state.x},${state.y},${state.z}`;
}

function latentStepValidState(state) {
  return exactObjectKeys(state, LATENT_STEP_STATE_KEYS)
    && Number.isSafeInteger(state.x) && Math.abs(state.x) <= LATENT_STEP_VALUE_LIMIT
    && Number.isSafeInteger(state.y) && Math.abs(state.y) <= LATENT_STEP_VALUE_LIMIT
    && Number.isSafeInteger(state.z) && Math.abs(state.z) <= LATENT_STEP_VALUE_LIMIT;
}

function latentStepParseOp(line) {
  let m = /^(inc|dec|double|negate) ([xyz])$/.exec(line);
  if (m) return { op: m[1], a: m[2] };
  m = /^(add|sub|swap|copy) ([xyz]) ([xyz])$/.exec(line);
  if (m) return { op: m[1], a: m[2], b: m[3] };
  m = /^set ([xyz]) (-?\d+)$/.exec(line);
  if (m) {
    const value = Number(m[2]);
    if (!Number.isSafeInteger(value) || Math.abs(value) > LATENT_STEP_VALUE_LIMIT) return null;
    return { op: "set", a: m[1], value };
  }
  return null;
}

function latentStepOpText(op) {
  if (op.op === "set") return `set ${op.a} ${op.value}`;
  if (op.b) return `${op.op} ${op.a} ${op.b}`;
  return `${op.op} ${op.a}`;
}

function latentStepApplyOp(state, op) {
  const next = latentStepCloneState(state);
  switch (op.op) {
    case "inc": next[op.a] = state[op.a] + 1; break;
    case "dec": next[op.a] = state[op.a] - 1; break;
    case "double": next[op.a] = state[op.a] * 2; break;
    case "negate": next[op.a] = -state[op.a]; break;
    case "add": next[op.a] = state[op.a] + state[op.b]; break;
    case "sub": next[op.a] = state[op.a] - state[op.b]; break;
    case "swap":
      next[op.a] = state[op.b];
      next[op.b] = state[op.a];
      break;
    case "copy": next[op.b] = state[op.a]; break;
    case "set": next[op.a] = op.value; break;
    default: return null;
  }
  return latentStepValidState(next) ? next : null;
}

function latentStepRunOps(state, ops) {
  const states = [];
  let current = state;
  for (const op of ops) {
    const next = latentStepApplyOp(current, op);
    if (!next) return null;
    states.push(next);
    current = next;
  }
  return states;
}

/** Parse the machine lines. Every line is owned by the grammar or the whole
 *  prompt refuses: register lines, `program:`, operations, and at most one
 *  `repeat N:` block whose body is indented by exactly two spaces. */
function latentStepParseProgram(lines) {
  let programAt = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i] === "program:") { programAt = i; break; }
  }
  if (programAt < 1) return null;
  const initial = {};
  for (let i = 0; i < programAt; i += 1) {
    const m = /^([xyz]) = (-?\d+)$/.exec(lines[i]);
    if (!m) return null;
    if (Object.prototype.hasOwnProperty.call(initial, m[1])) return null;
    const value = Number(m[2]);
    if (!Number.isSafeInteger(value) || Math.abs(value) > LATENT_STEP_VALUE_LIMIT) return null;
    initial[m[1]] = value;
  }
  if (Object.keys(initial).length !== 3) return null;

  const prefix = [];
  const suffix = [];
  let repeat = null;
  let body = null;
  for (let i = programAt + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) return null;
    if (line.startsWith("  ")) {
      if (!body) return null;
      const op = latentStepParseOp(line.slice(2));
      if (!op) return null;
      body.push(op);
      if (body.length > LATENT_STEP_MAX_BODY) return null;
      continue;
    }
    if (line.startsWith(" ") || line.startsWith("\t")) return null;
    const rep = /^repeat (\d+):$/.exec(line);
    if (rep) {
      if (repeat || body) return null;
      const count = Number(rep[1]);
      if (!Number.isSafeInteger(count) || count < 1 || count > LATENT_STEP_MAX_REPEAT) return null;
      body = [];
      repeat = { count, body };
      continue;
    }
    const op = latentStepParseOp(line);
    if (!op) return null;
    if (body) {
      if (body.length === 0) return null;
      body = null;
    }
    if (repeat) suffix.push(op);
    else prefix.push(op);
    if ((repeat ? suffix.length : prefix.length) > LATENT_STEP_MAX_PROGRAM) return null;
  }
  if (body && body.length === 0) return null;
  if (!prefix.length && !(repeat && repeat.body.length) && !suffix.length) return null;
  const bodyLength = repeat ? repeat.body.length : 0;
  const totalSteps = prefix.length + (repeat ? repeat.count * bodyLength : 0) + suffix.length;
  if (!Number.isSafeInteger(totalSteps) || totalSteps < 1) return null;
  return { initial, prefix, repeat, suffix, totalSteps };
}

/** Parse a latent-step prompt into machine, question, family and parameters. */
function parseLatentStepPrompt(prompt) {
  const text = String(prompt ?? "");
  if (text.length > LATENT_STEP_MAX_CHARS) return null;
  if (!text.startsWith(LATENT_STEP_HEADER) || !text.endsWith(LATENT_STEP_FOOTER)) return null;
  const at = text.lastIndexOf(LATENT_STEP_MARKER);
  if (at < LATENT_STEP_HEADER.length) return null;
  const machineText = text.slice(LATENT_STEP_HEADER.length, at);
  if (!machineText || machineText.includes("\n\n")) return null;
  let question = text.slice(at + LATENT_STEP_MARKER.length, text.length - LATENT_STEP_FOOTER.length);
  if (!question || question.includes("\n")) return null;
  if (!question.toLowerCase().endsWith(` ${LATENT_STEP_INSTRUCTION}`)) return null;
  question = question.slice(0, -(LATENT_STEP_INSTRUCTION.length + 1)).trim();
  if (!question) return null;

  const program = latentStepParseProgram(machineText.split("\n"));
  if (!program) return null;

  for (const pattern of LATENT_STEP_PATTERNS) {
    const match = pattern.regex.exec(question);
    if (!match) continue;
    const params = {};
    let coherent = true;
    pattern.names.forEach((slot, i) => {
      const captured = match[i + 1];
      let value = captured;
      if (slot === "register") {
        value = captured.toLowerCase();
        if (!LATENT_STEP_REGISTERS.includes(value)) coherent = false;
      } else {
        value = Number(captured);
        if (!Number.isSafeInteger(value)) coherent = false;
        if (slot === "step" && (value < 1 || value > program.totalSteps)) coherent = false;
      }
      if (Object.prototype.hasOwnProperty.call(params, slot) && params[slot] !== value) coherent = false;
      params[slot] = value;
    });
    if (!coherent) continue;
    return {
      prompt: text,
      ...program,
      question,
      kind: pattern.family.kind,
      contract: pattern.family.contract,
      steps: pattern.family.steps,
      params,
    };
  }
  return null;
}

/**
 * Find the loop's preperiod and cycle by recording every iteration-boundary
 * state. `boundaries[i]` is the state after i body iterations; when the state
 * repeats, `boundaries[mu + lambda] === boundaries[mu]`. A loop that neither
 * ends within `count` iterations nor closes a cycle inside the scan budget is
 * refused rather than guessed.
 */
function latentStepCycle(entry, body, count) {
  const seen = new Map();
  const boundaries = [];
  let current = entry;
  let i = 0;
  let mu = null;
  let lambda = null;
  while (true) {
    const key = latentStepKey(current);
    if (seen.has(key)) {
      mu = seen.get(key);
      lambda = i - mu;
      boundaries.push(latentStepCloneState(current));
      break;
    }
    seen.set(key, i);
    boundaries.push(latentStepCloneState(current));
    if (i === count) break;
    const states = latentStepRunOps(current, body);
    if (!states || states.length !== body.length) return null;
    current = states[states.length - 1];
    i += 1;
    if (i > LATENT_STEP_MAX_CYCLE_SCAN) return null;
  }
  let final;
  if (mu === null) {
    final = boundaries[count];
  } else if (count < boundaries.length) {
    final = boundaries[count];
  } else {
    final = boundaries[mu + ((count - mu) % lambda)];
  }
  if (!final) return null;
  return { mu, lambda, boundaries, final };
}

/** The iteration-boundary state at index i, using the cycle when i is large. */
function latentStepBoundaryAt(loop, i) {
  if (!loop || !Number.isSafeInteger(i) || i < 0) return null;
  if (i < loop.boundaries.length) return loop.boundaries[i];
  if (loop.lambda === null) return null;
  return loop.boundaries[loop.mu + ((i - loop.mu) % loop.lambda)];
}

/** Re-simulate the whole machine, committing every latent step. */
function latentStepTrajectory(parsed) {
  const prefixStates = latentStepRunOps(parsed.initial, parsed.prefix);
  if (!prefixStates) return null;
  const loopEntry = prefixStates.length ? prefixStates[prefixStates.length - 1] : parsed.initial;
  let loop = null;
  let loopFinal = loopEntry;
  if (parsed.repeat) {
    loop = latentStepCycle(loopEntry, parsed.repeat.body, parsed.repeat.count);
    if (!loop) return null;
    loopFinal = loop.final;
  }
  const suffixStates = latentStepRunOps(loopFinal, parsed.suffix);
  if (!suffixStates) return null;
  const finalState = suffixStates.length ? suffixStates[suffixStates.length - 1] : loopFinal;
  return { prefixStates, loopEntry, loop, loopFinal, suffixStates, finalState };
}

/** One body iteration: the states after each op, their register sum, and how
 *  many adjacent values changed (the first comparison is against the entry). */
function latentStepIterationStats(start, body, register) {
  const states = [];
  let current = start;
  let sum = 0;
  let changes = 0;
  let previous = start[register];
  for (const op of body) {
    const next = latentStepApplyOp(current, op);
    if (!next) return null;
    states.push(next);
    if (next[register] !== previous) changes += 1;
    previous = next[register];
    sum += next[register];
    if (!Number.isSafeInteger(sum)) return null;
    current = next;
  }
  return { states, sum, changes };
}

/** The exact answer, recomputed from the parsed machine. */
function computeLatentStepAnswer(parsed) {
  if (!parsed) return null;
  const trajectory = latentStepTrajectory(parsed);
  if (!trajectory) return null;
  const { prefixStates, loop, loopFinal, suffixStates, finalState } = trajectory;
  const register = parsed.params.register ?? "x";
  const repeat = parsed.repeat;
  const count = repeat ? repeat.count : 0;
  const body = repeat ? repeat.body : [];
  const bodyLength = repeat ? repeat.body.length : 0;
  const mu = loop ? loop.mu : 0;
  const lambda = loop ? loop.lambda : null;
  const fullCycle = lambda !== null && count > mu + lambda;
  const scanIterations = repeat ? (fullCycle ? mu + lambda : count) : 0;
  const statsAt = (i) => latentStepIterationStats(latentStepBoundaryAt(loop, i), body, register);

  switch (parsed.kind) {
    case "latent-final": {
      return { text: String(finalState[register]) };
    }
    case "latent-step": {
      const step = parsed.params.step;
      if (!Number.isSafeInteger(step) || step < 1 || step > parsed.totalSteps) return null;
      if (step <= parsed.prefix.length) {
        return { text: String(prefixStates[step - 1][register]) };
      }
      if (repeat) {
        const within = step - parsed.prefix.length;
        if (within <= count * bodyLength) {
          const iteration = Math.floor((within - 1) / bodyLength);
          const opIndex = (within - 1) % bodyLength;
          const start = latentStepBoundaryAt(loop, iteration);
          if (!start) return null;
          const states = latentStepRunOps(start, body.slice(0, opIndex + 1));
          if (!states || states.length !== opIndex + 1) return null;
          return { text: String(states[opIndex][register]) };
        }
      }
      const suffixIndex = step - parsed.prefix.length - count * bodyLength;
      if (suffixIndex < 1 || suffixIndex > suffixStates.length) return null;
      return { text: String(suffixStates[suffixIndex - 1][register]) };
    }
    case "latent-first-hit": {
      const target = parsed.params.target;
      for (let i = 0; i < prefixStates.length; i += 1) {
        if (prefixStates[i][register] === target) return { text: String(i + 1) };
      }
      if (repeat) {
        for (let i = 0; i < scanIterations; i += 1) {
          const stats = statsAt(i);
          if (!stats) return null;
          for (let j = 0; j < stats.states.length; j += 1) {
            if (stats.states[j][register] === target) {
              return { text: String(parsed.prefix.length + i * bodyLength + j + 1) };
            }
          }
        }
      }
      for (let i = 0; i < suffixStates.length; i += 1) {
        if (suffixStates[i][register] === target) {
          return { text: String(parsed.prefix.length + count * bodyLength + i + 1) };
        }
      }
      return null;
    }
    case "latent-sum": {
      let total = 0;
      for (const state of prefixStates) {
        total += state[register];
        if (!Number.isSafeInteger(total)) return null;
      }
      if (repeat) {
        if (!fullCycle) {
          for (let i = 0; i < count; i += 1) {
            const stats = statsAt(i);
            if (!stats) return null;
            total += stats.sum;
            if (!Number.isSafeInteger(total)) return null;
          }
        } else {
          for (let i = 0; i < mu; i += 1) {
            const stats = statsAt(i);
            if (!stats) return null;
            total += stats.sum;
            if (!Number.isSafeInteger(total)) return null;
          }
          let cycleSum = 0;
          for (let i = mu; i < mu + lambda; i += 1) {
            const stats = statsAt(i);
            if (!stats) return null;
            cycleSum += stats.sum;
            if (!Number.isSafeInteger(cycleSum)) return null;
          }
          const cycles = Math.floor((count - mu) / lambda);
          const remainder = (count - mu) % lambda;
          const repeated = cycles * cycleSum;
          if (!Number.isSafeInteger(repeated)) return null;
          total += repeated;
          if (!Number.isSafeInteger(total)) return null;
          for (let i = mu; i < mu + remainder; i += 1) {
            const stats = statsAt(i);
            if (!stats) return null;
            total += stats.sum;
            if (!Number.isSafeInteger(total)) return null;
          }
        }
      }
      for (const state of suffixStates) {
        total += state[register];
        if (!Number.isSafeInteger(total)) return null;
      }
      return { text: String(total) };
    }
    case "latent-distinct": {
      const seen = new Set();
      for (const state of prefixStates) seen.add(latentStepKey(state));
      if (repeat) {
        for (let i = 0; i < scanIterations; i += 1) {
          const stats = statsAt(i);
          if (!stats) return null;
          for (const state of stats.states) seen.add(latentStepKey(state));
        }
      }
      for (const state of suffixStates) seen.add(latentStepKey(state));
      return { text: String(seen.size) };
    }
    case "latent-max":
    case "latent-min": {
      let best = null;
      const consider = (value) => {
        if (best === null) best = value;
        else if (parsed.kind === "latent-max" ? value > best : value < best) best = value;
      };
      for (const state of prefixStates) consider(state[register]);
      if (repeat) {
        for (let i = 0; i < scanIterations; i += 1) {
          const stats = statsAt(i);
          if (!stats) return null;
          for (const state of stats.states) consider(state[register]);
        }
      }
      for (const state of suffixStates) consider(state[register]);
      if (best === null) return null;
      return { text: String(best) };
    }
    case "latent-changes": {
      let changes = 0;
      let previous = parsed.initial[register];
      for (const state of prefixStates) {
        if (state[register] !== previous) changes += 1;
        previous = state[register];
      }
      if (repeat) {
        if (!fullCycle) {
          for (let i = 0; i < count; i += 1) {
            const stats = statsAt(i);
            if (!stats) return null;
            changes += stats.changes;
            if (!Number.isSafeInteger(changes)) return null;
          }
        } else {
          for (let i = 0; i < mu; i += 1) {
            const stats = statsAt(i);
            if (!stats) return null;
            changes += stats.changes;
            if (!Number.isSafeInteger(changes)) return null;
          }
          let cycleChanges = 0;
          for (let i = mu; i < mu + lambda; i += 1) {
            const stats = statsAt(i);
            if (!stats) return null;
            cycleChanges += stats.changes;
            if (!Number.isSafeInteger(cycleChanges)) return null;
          }
          const cycles = Math.floor((count - mu) / lambda);
          const remainder = (count - mu) % lambda;
          const repeated = cycles * cycleChanges;
          if (!Number.isSafeInteger(repeated)) return null;
          changes += repeated;
          if (!Number.isSafeInteger(changes)) return null;
          for (let i = mu; i < mu + remainder; i += 1) {
            const stats = statsAt(i);
            if (!stats) return null;
            changes += stats.changes;
            if (!Number.isSafeInteger(changes)) return null;
          }
        }
      }
      previous = loopFinal[register];
      for (const state of suffixStates) {
        if (state[register] !== previous) changes += 1;
        previous = state[register];
      }
      return { text: String(changes) };
    }
    default: return null;
  }
}

/** A certified answer about a latent state the prompt does not contain. */
function certifiedLatentStep(prompt) {
  try {
    const parsed = parseLatentStepPrompt(prompt);
    if (!parsed) return null;
    const result = computeLatentStepAnswer(parsed);
    if (!result) return null;
    const trajectory = latentStepTrajectory(parsed);
    if (!trajectory) return null;
    const proof = {
      shape: "latent-step",
      prompt: sha256HexSync(parsed.prompt),
      kind: parsed.kind,
      contract: parsed.contract,
      steps: parsed.steps,
      params: { ...parsed.params },
      initial: latentStepCloneState(parsed.initial),
      prefix: parsed.prefix.map(latentStepOpText),
      repeat: parsed.repeat
        ? { count: parsed.repeat.count, body: parsed.repeat.body.map(latentStepOpText) }
        : null,
      suffix: parsed.suffix.map(latentStepOpText),
      loop: trajectory.loop
        ? {
          mu: trajectory.loop.mu,
          lambda: trajectory.loop.lambda,
          boundaries: trajectory.loop.boundaries.map(latentStepCloneState),
          final: latentStepCloneState(trajectory.loop.final),
        }
        : null,
      trace: {
        prefix: trajectory.prefixStates.map(latentStepCloneState),
        suffix: trajectory.suffixStates.map(latentStepCloneState),
        final: latentStepCloneState(trajectory.finalState),
      },
      answer: result.text,
    };
    return { text: result.text, proof };
  } catch { return null; }
}

function latentStepSameState(a, b) {
  if (!exactObjectKeys(a, LATENT_STEP_STATE_KEYS)) return false;
  if (!exactObjectKeys(b, LATENT_STEP_STATE_KEYS)) return false;
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function latentStepSameStates(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!latentStepSameState(a[i], b[i])) return false;
  }
  return true;
}

function latentStepSameOps(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (typeof a[i] !== "string" || a[i] !== latentStepOpText(b[i])) return false;
  }
  return true;
}

function latentStepSameRepeat(a, b) {
  if (a === null || b === null) return a === null && b === null;
  if (!exactObjectKeys(a, LATENT_STEP_REPEAT_KEYS)) return false;
  if (a.count !== b.count) return false;
  return latentStepSameOps(a.body, b.body);
}

function latentStepSameLoop(a, b) {
  if (a === null || b === null) return a === null && b === null;
  if (!exactObjectKeys(a, LATENT_STEP_LOOP_KEYS)) return false;
  if (a.mu !== b.mu || a.lambda !== b.lambda) return false;
  if (!latentStepSameStates(a.boundaries, b.boundaries)) return false;
  return latentStepSameState(a.final, b.final);
}

/** Verify a latent-step certificate against the exact bytes it claims. */
function verifyLatentStepCertificate(prompt, cert) {
  try {
    const parsed = parseLatentStepPrompt(prompt);
    if (!parsed) return false;
    if (!exactObjectKeys(cert, ["proof", "text"])) return false;
    const proof = cert.proof;
    if (!exactObjectKeys(proof, LATENT_STEP_PROOF_KEYS)) return false;
    if (proof.shape !== "latent-step") return false;
    if (proof.prompt !== sha256HexSync(parsed.prompt)) return false;
    if (proof.kind !== parsed.kind || proof.contract !== parsed.contract) return false;
    if (proof.steps !== parsed.steps) return false;
    if (!exactObjectKeys(proof.params, Object.keys(parsed.params))) return false;
    if (!longContextEqualParams(proof.params, parsed.params)) return false;
    if (!latentStepSameState(proof.initial, parsed.initial)) return false;
    if (!latentStepSameOps(proof.prefix, parsed.prefix)) return false;
    if (!latentStepSameRepeat(proof.repeat, parsed.repeat)) return false;
    if (!latentStepSameOps(proof.suffix, parsed.suffix)) return false;
    const trajectory = latentStepTrajectory(parsed);
    if (!trajectory) return false;
    if (!latentStepSameLoop(proof.loop, trajectory.loop)) return false;
    if (!exactObjectKeys(proof.trace, LATENT_STEP_TRACE_KEYS)) return false;
    if (!latentStepSameStates(proof.trace.prefix, trajectory.prefixStates)) return false;
    if (!latentStepSameStates(proof.trace.suffix, trajectory.suffixStates)) return false;
    if (!latentStepSameState(proof.trace.final, trajectory.finalState)) return false;
    const result = computeLatentStepAnswer(parsed);
    if (!result) return false;
    return cert.text === result.text && proof.answer === result.text;
  } catch { return false; }
}


// ---------------------------------------------------------------------------
// GLASSBOX RUNS — the open-blackbox certificate layer.
//
// A weights digest proves which bytes were published; it does not open what
// the model did with them. A glassbox certificate commits, for one
// deterministic run of the pinned GGUF artifact, to:
//   - the container's metadata, tokenizer and tensor manifest digests;
//   - every evaluated position's input token, the digest of every layer's
//     attention distributions (all heads x keys), and the activation digest
//     after EVERY layer (positions x layers witnesses);
//   - every generated token's id, chosen log-probability, top-8 alternatives
//     and a digest of the full-vocabulary logit vector;
//   - exact multiply-accumulate accounting derived from the stored tensor
//     shapes (linear products + causal attention);
//   - a Merkle trace root over all of the above.
//
// `steps` has no arbitrary cap: it must lie in 1..context and the prompt plus
// steps - 1 must fit the context. Everything else refuses.
//
// The proof carries only this shape's operands (`shape: "glassbox-run"`).
// Verification RECOMPUTES the trace from the committed bytes with a canonical
// dense-double forward pass and compares every field. Floating-point proof
// arithmetic is fixed by one specification (ascending-index sums in binary64,
// qwen2 with F32 stored tensors and χ-factor pairs) so both implementations
// produce byte-identical traces in the same JavaScript runtime. The fragment
// is deliberately narrow: the published χ=48 artifact is accepted; other
// architectures, quantizations, extra tensors or non-finite states refuse.
// ---------------------------------------------------------------------------

const GLASSBOX_SHAPE = "glassbox-run";
const GLASSBOX_MAX_PROMPT_CHARS = 2 * 1024 * 1024;
const GLASSBOX_TOP = 8;
const GLASSBOX_LINEAR_NAMES = [
  "attn_q", "attn_k", "attn_v", "attn_output",
  "ffn_gate", "ffn_up", "ffn_down",
];
const GLASSBOX_PROOF_KEYS = [
  "compute", "model", "positions", "prompt", "shape", "steps", "tokens", "traceRoot",
];
const GLASSBOX_MODEL_KEYS = [
  "config", "context", "denseParameters", "embedding", "engine", "heads",
  "layers", "provenance", "storedWeights", "tensors", "tokenizer", "vocab", "weights",
];
const GLASSBOX_PROVENANCE_KEYS = ["license", "trainingData"];
const GLASSBOX_COMPUTE_KEYS = [
  "attentionMacs", "attentionWitnesses", "layers", "linearMacs",
  "linearMacsPerPosition", "positions", "totalMacs", "witnesses",
];
const GLASSBOX_POSITION_KEYS = ["attention", "layers", "token"];
const GLASSBOX_TOKEN_KEYS = ["id", "logitRoot", "logprob", "top"];
const GLASSBOX_TOP_KEYS = ["logprob", "token"];

let GLASSBOX_PREPARED = typeof WeakMap === "function" ? new WeakMap() : null;

function glassboxCanonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map(glassboxCanonicalJson).join(",") + "]";
  }
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) =>
    JSON.stringify(key) + ":" + glassboxCanonicalJson(value[key])).join(",") + "}";
}

function glassboxHex64(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function glassboxLeaf(tag, value) {
  return sha256HexSync(
    "rarext.glassbox.leaf.v1\n" + tag + "\n" + glassboxCanonicalJson(value),
  );
}

function glassboxMerkleRoot(leaves) {
  let level = leaves.slice();
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) {
        next.push(sha256HexSync(
          "rarext.glassbox.node.v1\n" + level[i] + "\n" + level[i + 1],
        ));
      } else {
        next.push(level[i]);
      }
    }
    level = next;
  }
  return level[0];
}

function glassboxTraceRoot(proof) {
  const leaves = [
    glassboxLeaf("model", proof.model),
    glassboxLeaf("compute", proof.compute),
  ];
  for (let i = 0; i < proof.positions.length; i += 1) {
    const entry = proof.positions[i];
    leaves.push(glassboxLeaf("position", {
      index: i,
      token: entry.token,
      attention: entry.attention,
      layers: entry.layers,
    }));
  }
  for (let j = 0; j < proof.tokens.length; j += 1) {
    const entry = proof.tokens[j];
    leaves.push(glassboxLeaf("token", {
      index: j,
      id: entry.id,
      logitRoot: entry.logitRoot,
      logprob: entry.logprob,
      top: entry.top,
    }));
  }
  return glassboxMerkleRoot(leaves);
}

function glassboxMatvec(w, rows, cols, x) {
  const y = new Float64Array(rows);
  for (let r = 0; r < rows; r += 1) {
    let s = 0;
    const off = r * cols;
    for (let i = 0; i < cols; i += 1) s += w[off + i] * x[i];
    y[r] = s;
  }
  return y;
}

function glassboxRope(vec, heads, headDim, nRot, position, base) {
  const half = nRot / 2;
  for (let h = 0; h < heads; h += 1) {
    const off = h * headDim;
    for (let i = 0; i < half; i += 1) {
      const theta = position * Math.pow(base, (-2 * i) / nRot);
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const a = off + i;
      const b = off + i + half;
      const x0 = vec[a];
      const x1 = vec[b];
      vec[a] = x0 * cos - x1 * sin;
      vec[b] = x0 * sin + x1 * cos;
    }
  }
}

function glassboxTokenEvidence(logits) {
  const n = logits.length;
  let max = -Infinity;
  for (let i = 0; i < n; i += 1) if (logits[i] > max) max = logits[i];
  if (!Number.isFinite(max)) return null;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += Math.exp(logits[i] - max);
  if (!(sum > 0) || !Number.isFinite(sum)) return null;
  const logSum = max + Math.log(sum);
  let id = 0;
  for (let i = 1; i < n; i += 1) if (logits[i] > logits[id]) id = i;
  const topCount = Math.min(GLASSBOX_TOP, n);
  const picked = [];
  const used = new Uint8Array(n);
  for (let k = 0; k < topCount; k += 1) {
    let best = -1;
    for (let i = 0; i < n; i += 1) {
      if (used[i]) continue;
      if (best < 0 || logits[i] > logits[best]
        || (logits[i] === logits[best] && i < best)) best = i;
    }
    if (best < 0) break;
    used[best] = 1;
    picked.push({ token: best, logprob: logits[best] - logSum });
  }
  const chosen = logits[id] - logSum;
  if (!Number.isFinite(chosen)) return null;
  for (const entry of picked) {
    if (!Number.isFinite(entry.logprob)) return null;
  }
  const logitRoot = sha256HexSync(
    "rarext.glassbox.logits.v1\n" + JSON.stringify(Array.from(logits)),
  );
  return { id, logprob: chosen, top: picked, logitRoot };
}

function glassboxBuildPrepared(engine, model, bytes) {
  const weightsDigest = sha256HexSync(bytes);
  if (weightsDigest !== ENTANGLED_DIGESTS.weights) return null;
  const parsed = engine.parseGguf(bytes);
  if (!parsed || !parsed.kv || !parsed.tensors || !parsed.factors) return null;
  const kv = parsed.kv;
  if (kv["general.architecture"] !== "qwen2") return null;

  const nEmbd = Number(kv["qwen2.embedding_length"]);
  const nHead = Number(kv["qwen2.attention.head_count"]);
  const nHeadKv = Number(kv["qwen2.attention.head_count_kv"]);
  const nFfn = Number(kv["qwen2.feed_forward_length"]);
  const nLayer = Number(kv["qwen2.block_count"]);
  const context = Number(kv["qwen2.context_length"]);
  const eps = Number(kv["qwen2.attention.layer_norm_rms_epsilon"] ?? 1e-6);
  const base = Number(kv["qwen2.rope.freq_base"] ?? 10000);
  const nRot = Number(kv["qwen2.rope.dimension_count"] ?? nEmbd / nHead);
  if (![nEmbd, nHead, nHeadKv, nFfn, nLayer, context, nRot].every(
    (value) => Number.isSafeInteger(value) && value > 0,
  )) return null;
  if (nHeadKv > nHead || nHead % nHeadKv !== 0) return null;
  const headDim = nEmbd / nHead;
  if (!Number.isSafeInteger(headDim) || headDim <= 0) return null;
  if (nRot > headDim || nRot % 2 !== 0) return null;
  if (!Number.isFinite(eps) || eps <= 0 || !Number.isFinite(base) || base <= 0) {
    return null;
  }
  if (kv["tokenizer.ggml.model"] !== "gpt2") return null;
  if (!Array.isArray(kv["tokenizer.ggml.tokens"])) return null;
  if (!Array.isArray(kv["tokenizer.ggml.merges"]) || kv["tokenizer.ggml.merges"].length !== 0) {
    return null;
  }
  const kvDim = nHeadKv * headDim;

  const expected = new Set(["token_embd.weight", "output_norm.weight"]);
  const factorNames = [];
  for (let l = 0; l < nLayer; l += 1) {
    const prefix = `blk.${l}.`;
    expected.add(prefix + "attn_norm.weight");
    expected.add(prefix + "ffn_norm.weight");
    for (const name of GLASSBOX_LINEAR_NAMES) {
      expected.add(prefix + name + ".a");
      expected.add(prefix + name + ".b");
      factorNames.push(prefix + name + ".weight");
    }
  }
  factorNames.sort();

  const storedNames = [];
  for (const name of Object.keys(parsed.tensors).sort()) {
    const tensor = parsed.tensors[name];
    if (tensor.factored === true) continue;
    if (!expected.has(name)) return null;
    if (tensor.type !== 0) return null;
    storedNames.push(name);
  }
  if (storedNames.length !== expected.size) return null;
  for (const name of expected) {
    if (!storedNames.includes(name)) return null;
  }
  const parsedFactorNames = Object.keys(parsed.factors).sort();
  if (parsedFactorNames.length !== factorNames.length) return null;
  for (let i = 0; i < factorNames.length; i += 1) {
    if (parsedFactorNames[i] !== factorNames[i]) return null;
    const factor = parsed.factors[parsedFactorNames[i]];
    if (!factor || !factor.a || !factor.b) return null;
    if (factor.a.name !== parsedFactorNames[i].slice(0, -7) + ".a") return null;
    if (factor.b.name !== parsedFactorNames[i].slice(0, -7) + ".b") return null;
    if (factor.a.rows !== factor.b.cols) return null;
  }

  const tensor = (name) => parsed.tensors[name];
  const embedT = tensor("token_embd.weight");
  const outputNormT = tensor("output_norm.weight");
  if (embedT.cols !== nEmbd || outputNormT.cols !== nEmbd || outputNormT.rows !== 1) {
    return null;
  }
  const vocab = embedT.rows;
  if (kv["tokenizer.ggml.tokens"].length !== vocab
    || kv["tokenizer.ggml.token_type"].length !== vocab) return null;

  const linearShapes = [
    ["attn_q", nEmbd, nEmbd],
    ["attn_k", kvDim, nEmbd],
    ["attn_v", kvDim, nEmbd],
    ["attn_output", nEmbd, nEmbd],
    ["ffn_gate", nFfn, nEmbd],
    ["ffn_up", nFfn, nEmbd],
    ["ffn_down", nEmbd, nFfn],
  ];
  for (let l = 0; l < nLayer; l += 1) {
    const prefix = `blk.${l}.`;
    const attnNormT = tensor(prefix + "attn_norm.weight");
    const ffnNormT = tensor(prefix + "ffn_norm.weight");
    if (attnNormT.cols !== nEmbd || attnNormT.rows !== 1
      || ffnNormT.cols !== nEmbd || ffnNormT.rows !== 1) return null;
    for (const [name, out, inn] of linearShapes) {
      const a = tensor(prefix + name + ".a");
      const b = tensor(prefix + name + ".b");
      if (a.cols !== inn || b.rows !== out || a.rows !== b.cols) return null;
    }
  }

  const kvConfig = {};
  const kvTokenizer = {};
  for (const key of Object.keys(kv).sort()) {
    if (key.startsWith("tokenizer.")) kvTokenizer[key] = kv[key];
    else kvConfig[key] = kv[key];
  }
  const tensorsDoc = {
    tensors: storedNames.map((name) => {
      const t = tensor(name);
      return {
        name,
        type: t.type,
        cols: t.cols,
        rows: t.rows,
        offset: t.offset,
        rowBytes: t.rowBytes,
      };
    }),
    factors: factorNames.map((name) => {
      const factor = parsed.factors[name];
      return { name, a: factor.a.name, b: factor.b.name };
    }),
  };
  const configDigest = sha256HexSync(
    "rarext.glassbox.config.v1\n" + glassboxCanonicalJson(kvConfig),
  );
  const tokenizerDigest = sha256HexSync(
    "rarext.glassbox.tokenizer.v1\n" + glassboxCanonicalJson(kvTokenizer),
  );
  const tensorsDigest = sha256HexSync(
    "rarext.glassbox.tensors.v1\n" + glassboxCanonicalJson(tensorsDoc),
  );

  let storedWeights = 0;
  let factorStored = 0;
  let denseWeights = 0;
  for (const name of storedNames) {
    const t = tensor(name);
    storedWeights += t.rows * t.cols;
  }
  for (const name of factorNames) {
    const factor = parsed.factors[name];
    factorStored += factor.a.rows * factor.a.cols + factor.b.rows * factor.b.cols;
    denseWeights += factor.b.rows * factor.a.cols;
  }
  const denseParameters = storedWeights - factorStored + denseWeights;
  if (!Number.isSafeInteger(storedWeights) || !Number.isSafeInteger(denseParameters)) {
    return null;
  }
  let linearMacsPerPosition = vocab * nEmbd;
  for (const name of factorNames) {
    const factor = parsed.factors[name];
    linearMacsPerPosition += factor.a.rows * factor.a.cols
      + factor.b.rows * factor.b.cols;
  }
  if (!Number.isSafeInteger(linearMacsPerPosition)) return null;

  const manifest = {
    weights: weightsDigest,
    engine: ENTANGLED_DIGESTS.engine,
    config: configDigest,
    tokenizer: tokenizerDigest,
    tensors: tensorsDigest,
    layers: nLayer,
    embedding: nEmbd,
    heads: nHead,
    vocab,
    context,
    storedWeights,
    denseParameters,
    provenance: {
      license: typeof kv["general.license"] === "string" ? kv["general.license"] : null,
      trainingData: null,
    },
  };

  const dequant = (name) => {
    const rows = engine.dequantRows(model, name);
    if (!rows || !rows.values || rows.values.length !== rows.rows * rows.cols) {
      throw new Error("glassbox dequant shape mismatch");
    }
    return Float64Array.from(rows.values);
  };
  const embed = dequant("token_embd.weight");
  const outputNorm = dequant("output_norm.weight");
  const denseLinear = (baseName, out, inn) => {
    const a = dequant(baseName + ".a");
    const b = dequant(baseName + ".b");
    const aT = tensor(baseName + ".a");
    const chi = aT.rows;
    const w = new Float64Array(out * inn);
    for (let o = 0; o < out; o += 1) {
      const ob = o * chi;
      for (let i = 0; i < inn; i += 1) {
        let s = 0;
        for (let k = 0; k < chi; k += 1) s += b[ob + k] * a[k * inn + i];
        w[o * inn + i] = s;
      }
    }
    return w;
  };
  const layers = [];
  for (let l = 0; l < nLayer; l += 1) {
    const prefix = `blk.${l}.`;
    layers.push({
      attnNorm: dequant(prefix + "attn_norm.weight"),
      ffnNorm: dequant(prefix + "ffn_norm.weight"),
      q: denseLinear(prefix + "attn_q", nEmbd, nEmbd),
      k: denseLinear(prefix + "attn_k", kvDim, nEmbd),
      v: denseLinear(prefix + "attn_v", kvDim, nEmbd),
      o: denseLinear(prefix + "attn_output", nEmbd, nEmbd),
      gate: denseLinear(prefix + "ffn_gate", nFfn, nEmbd),
      up: denseLinear(prefix + "ffn_up", nFfn, nEmbd),
      down: denseLinear(prefix + "ffn_down", nEmbd, nFfn),
    });
  }

  return {
    engine,
    model,
    dims: {
      nLayer, nEmbd, nHead, nHeadKv, headDim, kvDim, nFfn, nRot,
      base, eps, vocab, context,
    },
    eos: Number(kv["tokenizer.ggml.eos_token_id"] ?? -1),
    manifest,
    embed,
    outputNorm,
    layers,
    linearMacsPerPosition,
  };
}

function glassboxPrepare(engine, model) {
  try {
    if (!engine || typeof engine.parseGguf !== "function"
      || typeof engine.dequantRows !== "function"
      || typeof engine.encode !== "function"
      || typeof engine.decode !== "function") return null;
    if (!model || model.kind !== "gguf" || !(model.bytes instanceof Uint8Array)) {
      return null;
    }
    const bytes = model.bytes;
    if (GLASSBOX_PREPARED !== null) {
      const cached = GLASSBOX_PREPARED.get(bytes);
      if (cached !== undefined) return cached;
    }
    const prepared = glassboxBuildPrepared(engine, model, bytes);
    if (GLASSBOX_PREPARED !== null) GLASSBOX_PREPARED.set(bytes, prepared);
    return prepared;
  } catch {
    return null;
  }
}

function glassboxModelManifest(engine, model) {
  const prepared = glassboxPrepare(engine, model);
  if (!prepared) return null;
  const m = prepared.manifest;
  return {
    ...m,
    provenance: { ...m.provenance },
  };
}

function glassboxComputeProof(prepared, prompt, steps) {
  try {
    if (!prepared) return null;
    if (typeof prompt !== "string" || prompt.length === 0
      || prompt.length > GLASSBOX_MAX_PROMPT_CHARS) return null;
    if (!Number.isSafeInteger(steps) || steps < 1) return null;
    const {
      engine, model, dims, manifest, embed, outputNorm, layers,
    } = prepared;
    const {
      nLayer, nEmbd, nHead, nHeadKv, headDim, kvDim, nFfn, nRot,
      base, eps, vocab, context,
    } = dims;
    const ids = engine.encode(model, prompt);
    if (!Array.isArray(ids) || ids.length === 0) return null;
    for (const id of ids) {
      if (!Number.isSafeInteger(id) || id < 0 || id >= vocab) return null;
    }
    if (steps > context) return null;
    if (ids.length + steps - 1 > context) return null;

    const cacheK = layers.map(() => []);
    const cacheV = layers.map(() => []);
    const scale = 1 / Math.sqrt(headDim);
    const group = nHead / nHeadKv;

    const step = (tokenId, position) => {
      const x = new Float64Array(nEmbd);
      const embOff = tokenId * nEmbd;
      for (let i = 0; i < nEmbd; i += 1) x[i] = embed[embOff + i];
      const witnessLayers = [];
      const attentionWitnesses = [];
      for (let l = 0; l < nLayer; l += 1) {
        const layer = layers[l];
        const norm = new Float64Array(nEmbd);
        let sum = 0;
        for (let i = 0; i < nEmbd; i += 1) sum += x[i] * x[i];
        const normScale = 1 / Math.sqrt(sum / nEmbd + eps);
        for (let i = 0; i < nEmbd; i += 1) {
          norm[i] = x[i] * normScale * layer.attnNorm[i];
        }
        const q = glassboxMatvec(layer.q, nEmbd, nEmbd, norm);
        const k = glassboxMatvec(layer.k, kvDim, nEmbd, norm);
        const v = glassboxMatvec(layer.v, kvDim, nEmbd, norm);
        glassboxRope(q, nHead, headDim, nRot, position, base);
        glassboxRope(k, nHeadKv, headDim, nRot, position, base);
        cacheK[l].push(k);
        cacheV[l].push(v);
        const attn = new Float64Array(nEmbd);
        const count = cacheK[l].length;
        const attentionRows = [];
        for (let h = 0; h < nHead; h += 1) {
          const kvh = Math.floor(h / group);
          const qb = h * headDim;
          const kb = kvh * headDim;
          let maxScore = -Infinity;
          const scores = new Float64Array(count);
          for (let p = 0; p < count; p += 1) {
            const kp = cacheK[l][p];
            let score = 0;
            for (let d = 0; d < headDim; d += 1) score += q[qb + d] * kp[kb + d];
            score *= scale;
            scores[p] = score;
            if (score > maxScore) maxScore = score;
          }
          let denom = 0;
          for (let p = 0; p < count; p += 1) {
            const e = Math.exp(scores[p] - maxScore);
            scores[p] = e;
            denom += e;
          }
          const probs = new Float64Array(count);
          for (let p = 0; p < count; p += 1) probs[p] = scores[p] / denom;
          attentionRows.push(Array.from(probs));
          for (let d = 0; d < headDim; d += 1) {
            let weighted = 0;
            for (let p = 0; p < count; p += 1) {
              weighted += probs[p] * cacheV[l][p][kb + d];
            }
            attn[qb + d] = weighted;
          }
        }
        attentionWitnesses.push(sha256HexSync(
          "rarext.glassbox.attention.v1\n" + JSON.stringify(attentionRows),
        ));
        const hidden = glassboxMatvec(layer.o, nEmbd, nEmbd, attn);
        for (let i = 0; i < nEmbd; i += 1) x[i] += hidden[i];

        const norm2 = new Float64Array(nEmbd);
        sum = 0;
        for (let i = 0; i < nEmbd; i += 1) sum += x[i] * x[i];
        const normScale2 = 1 / Math.sqrt(sum / nEmbd + eps);
        for (let i = 0; i < nEmbd; i += 1) {
          norm2[i] = x[i] * normScale2 * layer.ffnNorm[i];
        }
        const gate = glassboxMatvec(layer.gate, nFfn, nEmbd, norm2);
        const up = glassboxMatvec(layer.up, nFfn, nEmbd, norm2);
        for (let i = 0; i < nFfn; i += 1) {
          gate[i] = (gate[i] / (1 + Math.exp(-gate[i]))) * up[i];
        }
        const down = glassboxMatvec(layer.down, nEmbd, nFfn, gate);
        for (let i = 0; i < nEmbd; i += 1) x[i] += down[i];

        for (let i = 0; i < nEmbd; i += 1) {
          if (!Number.isFinite(x[i])) throw new Error("non-finite activation");
        }
        witnessLayers.push(sha256HexSync(
          "rarext.glassbox.layer.v1\n" + JSON.stringify(Array.from(x)),
        ));
      }
      const outNorm = new Float64Array(nEmbd);
      let sum = 0;
      for (let i = 0; i < nEmbd; i += 1) sum += x[i] * x[i];
      const outScale = 1 / Math.sqrt(sum / nEmbd + eps);
      for (let i = 0; i < nEmbd; i += 1) {
        outNorm[i] = x[i] * outScale * outputNorm[i];
      }
      const logits = glassboxMatvec(embed, vocab, nEmbd, outNorm);
      return { layers: witnessLayers, attention: attentionWitnesses, logits };
    };

    const positions = [];
    const tokens = [];
    const generated = [];
    let logits = null;
    for (let i = 0; i < ids.length; i += 1) {
      const result = step(ids[i], i);
      positions.push({
        token: ids[i], layers: result.layers, attention: result.attention,
      });
      logits = result.logits;
    }
    while (generated.length < steps) {
      const evidence = glassboxTokenEvidence(logits);
      if (!evidence) return null;
      if (evidence.id === prepared.eos) break;
      generated.push(evidence.id);
      tokens.push(evidence);
      if (generated.length >= steps) break;
      const position = ids.length + generated.length - 1;
      if (position >= context) return null;
      const result = step(evidence.id, position);
      positions.push({
        token: evidence.id, layers: result.layers, attention: result.attention,
      });
      logits = result.logits;
    }
    if (generated.length === 0) return null;
    const text = engine.decode(model, generated);
    if (typeof text !== "string") return null;

    const N = positions.length;
    const linearMacs = N * prepared.linearMacsPerPosition;
    const attentionMacs = ((N * (N + 1)) / 2) * nLayer * nHead * 2 * headDim;
    const totalMacs = linearMacs + attentionMacs;
    const witnesses = N * nLayer;
    const attentionWitnessCount = N * nLayer;
    if (![linearMacs, attentionMacs, totalMacs, witnesses, attentionWitnessCount]
      .every(Number.isSafeInteger)) {
      return null;
    }
    const compute = {
      positions: N,
      layers: nLayer,
      witnesses,
      attentionWitnesses: attentionWitnessCount,
      linearMacsPerPosition: prepared.linearMacsPerPosition,
      linearMacs,
      attentionMacs,
      totalMacs,
    };
    const proof = {
      shape: GLASSBOX_SHAPE,
      prompt: sha256HexSync(prompt),
      // `steps` is the committed generation cap the run was executed under.
      // A greedy run can stop earlier on EOS, so tokens.length <= steps.
      steps,
      model: {
        ...manifest,
        provenance: { ...manifest.provenance },
      },
      compute,
      positions: positions.map((entry) => ({
        token: entry.token,
        attention: entry.attention.slice(),
        layers: entry.layers.slice(),
      })),
      tokens: tokens.map((entry) => ({
        id: entry.id,
        logitRoot: entry.logitRoot,
        logprob: entry.logprob,
        top: entry.top.map((alt) => ({ token: alt.token, logprob: alt.logprob })),
      })),
      traceRoot: "",
    };
    proof.traceRoot = glassboxTraceRoot(proof);
    return { text, proof };
  } catch {
    return null;
  }
}

/** Issue an open-blackbox certificate for one deterministic run of the pinned
 *  GGUF artifact. Returns null outside the glassbox fragment. */
function certifiedGlassboxRun(engine, model, prompt, steps = 12) {
  const prepared = glassboxPrepare(engine, model);
  if (!prepared) return null;
  return glassboxComputeProof(prepared, prompt, steps);
}

/** Verify a glassbox certificate against the prompt and the committed model
 *  bytes by recomputing the full trace. */
function verifyGlassboxCertificate(engine, model, prompt, cert) {
  try {
    if (!exactObjectKeys(cert, ["proof", "text"])) return false;
    if (typeof cert.text !== "string") return false;
    const proof = cert.proof;
    if (!exactObjectKeys(proof, GLASSBOX_PROOF_KEYS)) return false;
    if (proof.shape !== GLASSBOX_SHAPE) return false;
    if (typeof prompt !== "string" || prompt.length === 0) return false;
    if (proof.prompt !== sha256HexSync(prompt)) return false;
    if (!Number.isSafeInteger(proof.steps) || proof.steps < 1) return false;
    if (!glassboxHex64(proof.traceRoot)) return false;
    if (!exactObjectKeys(proof.model, GLASSBOX_MODEL_KEYS)) return false;
    if (!exactObjectKeys(proof.model.provenance, GLASSBOX_PROVENANCE_KEYS)) return false;
    if (proof.model.weights !== ENTANGLED_DIGESTS.weights
      || proof.model.engine !== ENTANGLED_DIGESTS.engine) return false;
    if (!Number.isSafeInteger(proof.model.layers) || proof.model.layers < 1
      || !Number.isSafeInteger(proof.model.vocab) || proof.model.vocab < 1) return false;
    if (!Number.isSafeInteger(proof.model.context) || proof.model.context < 1
      || proof.steps > proof.model.context) return false;
    if (!exactObjectKeys(proof.compute, GLASSBOX_COMPUTE_KEYS)) return false;
    if (typeof proof.compute.positions !== "number"
      || !Number.isSafeInteger(proof.compute.positions) || proof.compute.positions < 1) {
      return false;
    }
    if (!Array.isArray(proof.positions)
      || proof.positions.length !== proof.compute.positions) return false;
    for (const entry of proof.positions) {
      if (!exactObjectKeys(entry, GLASSBOX_POSITION_KEYS)) return false;
      if (!Number.isSafeInteger(entry.token) || entry.token < 0
        || entry.token >= proof.model.vocab) return false;
      if (!Array.isArray(entry.layers)
        || entry.layers.length !== proof.model.layers) return false;
      for (const digest of entry.layers) {
        if (!glassboxHex64(digest)) return false;
      }
      if (!Array.isArray(entry.attention)
        || entry.attention.length !== proof.model.layers) return false;
      for (const digest of entry.attention) {
        if (!glassboxHex64(digest)) return false;
      }
    }
    if (!Array.isArray(proof.tokens) || proof.tokens.length < 1
      || proof.tokens.length > proof.steps) return false;
    const topCount = Math.min(GLASSBOX_TOP, proof.model.vocab);
    for (const entry of proof.tokens) {
      if (!exactObjectKeys(entry, GLASSBOX_TOKEN_KEYS)) return false;
      if (!Number.isSafeInteger(entry.id) || entry.id < 0
        || entry.id >= proof.model.vocab) return false;
      if (!glassboxHex64(entry.logitRoot)) return false;
      if (typeof entry.logprob !== "number" || !Number.isFinite(entry.logprob)) return false;
      if (!Array.isArray(entry.top) || entry.top.length !== topCount) return false;
      for (const alt of entry.top) {
        if (!exactObjectKeys(alt, GLASSBOX_TOP_KEYS)) return false;
        if (!Number.isSafeInteger(alt.token) || alt.token < 0
          || alt.token >= proof.model.vocab) return false;
        if (typeof alt.logprob !== "number" || !Number.isFinite(alt.logprob)) return false;
      }
    }
    const prepared = glassboxPrepare(engine, model);
    if (!prepared) return false;
    if (glassboxCanonicalJson(proof.model) !== glassboxCanonicalJson(prepared.manifest)) {
      return false;
    }
    const recomputed = glassboxComputeProof(prepared, prompt, proof.steps);
    if (!recomputed) return false;
    return recomputed.text === cert.text
      && glassboxCanonicalJson(recomputed.proof) === glassboxCanonicalJson(proof);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// TRAINING RUNS — the verifier-backed training certificate layer.
//
// A training certificate commits to a complete deterministic training run of
// a tiny MLP language model: the pre-committed spec (architecture, seed,
// optimizer, batch size, steps), the dataset (every example + Merkle root),
// the seeded initial parameters, every step's batch indices, per-example
// forward witnesses, loss, gradient norm, gradient/update/optimizer/parameter
// roots, the final parameters and exact MAC accounting. Verification
// RECOMPUTES every step from the committed spec and dataset and rejects any
// disagreement. The fragment is narrow and named (`shape: "training-run"`):
// a tanh MLP over a token window, softmax cross-entropy, AdamW, cyclic batch
// order, CPU binary64 arithmetic in ascending-index canonical order. Anything
// outside the named bounds, extra keys, non-finite values or cross-shape
// inputs refuse, never guess.
// ---------------------------------------------------------------------------

const TRAINING_SHAPE = "training-run";
const TRAINING_TENSOR_ORDER = ["E", "W1", "b1", "W2", "b2"];
const TRAINING_PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const TRAINING_SPEC_KEYS = [
  "activation", "batchSize", "dim", "hidden", "optimizer", "seed", "steps", "vocab", "window",
];
const TRAINING_OPTIMIZER_KEYS = [
  "beta1", "beta2", "clipNorm", "eps", "lr", "name", "weightDecay",
];
const TRAINING_DATASET_KEYS = ["examples", "root"];
const TRAINING_EXAMPLE_KEYS = ["input", "target"];
const TRAINING_STATE_KEYS = ["parameters", "paramRoot"];
const TRAINING_PARAM_KEYS = ["E", "W1", "W2", "b1", "b2"];
const TRAINING_COMPUTE_KEYS = [
  "backwardMacs", "examplesProcessed", "forwardMacs",
  "optimizerUpdates", "parameters", "steps", "totalMacs",
];
const TRAINING_STEP_KEYS = [
  "batch", "forward", "forwardRoot", "gradNorm", "gradRoot",
  "index", "loss", "optimizerRoot", "paramRoot", "updateRoot",
];
const TRAINING_FORWARD_KEYS = ["example", "hidden", "logits", "loss", "probs"];
const TRAINING_BOUNDS = {
  vocabMin: 2, vocabMax: 16,
  windowMin: 1, windowMax: 8,
  dimMin: 1, dimMax: 8,
  hiddenMin: 1, hiddenMax: 32,
  batchMin: 1, batchMax: 32,
  stepsMin: 1, stepsMax: 256,
  examplesMin: 1, examplesMax: 512,
};

function trainingCanonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map(trainingCanonicalJson).join(",") + "]";
  }
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) =>
    JSON.stringify(key) + ":" + trainingCanonicalJson(value[key])).join(",") + "}";
}

function trainingHex64(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function trainingTensorDigest(name, array) {
  return sha256HexSync(
    "rarext.train.tensor.v1\n" + name + "\n" + JSON.stringify(Array.from(array)),
  );
}

function trainingVectorDigest(label, array) {
  return sha256HexSync(
    "rarext.train.vector.v1\n" + label + "\n" + JSON.stringify(Array.from(array)),
  );
}

function trainingLeaf(tag, value) {
  return sha256HexSync(
    "rarext.train.leaf.v1\n" + tag + "\n" + trainingCanonicalJson(value),
  );
}

function trainingMerkleRoot(leaves) {
  let level = leaves.slice();
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) {
        next.push(sha256HexSync(
          "rarext.train.node.v1\n" + level[i] + "\n" + level[i + 1],
        ));
      } else {
        next.push(level[i]);
      }
    }
    level = next;
  }
  return level[0];
}

function trainingTensorsRoot(tag, tensors) {
  const leaves = [];
  for (const name of TRAINING_TENSOR_ORDER) {
    leaves.push(trainingLeaf(tag, {
      name,
      digest: trainingTensorDigest(name, tensors[name]),
    }));
  }
  return trainingMerkleRoot(leaves);
}

function trainingOptimizerRoot(m, v) {
  const leaves = [];
  for (const name of TRAINING_TENSOR_ORDER) {
    leaves.push(trainingLeaf("m", { name, digest: trainingTensorDigest("m." + name, m[name]) }));
  }
  for (const name of TRAINING_TENSOR_ORDER) {
    leaves.push(trainingLeaf("v", { name, digest: trainingTensorDigest("v." + name, v[name]) }));
  }
  return trainingMerkleRoot(leaves);
}

function trainingShapes(spec) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  return {
    E: V * D,
    W1: K * D * H,
    b1: H,
    W2: H * V,
    b2: V,
  };
}

function trainingParamCount(spec) {
  const shapes = trainingShapes(spec);
  let count = 0;
  for (const name of TRAINING_TENSOR_ORDER) count += shapes[name];
  return count;
}

function trainingRng(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

function trainingSpecValid(spec) {
  try {
    if (!exactObjectKeys(spec, TRAINING_SPEC_KEYS)) return false;
    if (spec.activation !== "tanh") return false;
    const intIn = (value, lo, hi) =>
      Number.isSafeInteger(value) && value >= lo && value <= hi;
    if (!intIn(spec.vocab, TRAINING_BOUNDS.vocabMin, TRAINING_BOUNDS.vocabMax)) return false;
    if (!intIn(spec.window, TRAINING_BOUNDS.windowMin, TRAINING_BOUNDS.windowMax)) return false;
    if (!intIn(spec.dim, TRAINING_BOUNDS.dimMin, TRAINING_BOUNDS.dimMax)) return false;
    if (!intIn(spec.hidden, TRAINING_BOUNDS.hiddenMin, TRAINING_BOUNDS.hiddenMax)) return false;
    if (!intIn(spec.batchSize, TRAINING_BOUNDS.batchMin, TRAINING_BOUNDS.batchMax)) return false;
    if (!intIn(spec.steps, TRAINING_BOUNDS.stepsMin, TRAINING_BOUNDS.stepsMax)) return false;
    if (!Number.isSafeInteger(spec.seed) || spec.seed < 1 || spec.seed > 0xffffffff) return false;
    const opt = spec.optimizer;
    if (!exactObjectKeys(opt, TRAINING_OPTIMIZER_KEYS)) return false;
    if (opt.name !== "adamw") return false;
    const finite = (value) => typeof value === "number" && Number.isFinite(value);
    if (!finite(opt.lr) || opt.lr <= 0 || opt.lr > 1) return false;
    if (!finite(opt.beta1) || opt.beta1 < 0 || opt.beta1 >= 1) return false;
    if (!finite(opt.beta2) || opt.beta2 < 0 || opt.beta2 >= 1) return false;
    if (!finite(opt.eps) || opt.eps <= 0) return false;
    if (!finite(opt.weightDecay) || opt.weightDecay < 0 || opt.weightDecay > 1) return false;
    if (!finite(opt.clipNorm) || opt.clipNorm <= 0 || opt.clipNorm > 1e6) return false;
    return true;
  } catch {
    return false;
  }
}

function trainingExamplesValid(examples, spec) {
  try {
    if (!Array.isArray(examples)) return false;
    if (examples.length < TRAINING_BOUNDS.examplesMin
      || examples.length > TRAINING_BOUNDS.examplesMax) return false;
    if (spec.batchSize > examples.length) return false;
    for (const example of examples) {
      if (!exactObjectKeys(example, TRAINING_EXAMPLE_KEYS)) return false;
      if (!Array.isArray(example.input) || example.input.length !== spec.window) return false;
      for (const token of example.input) {
        if (!Number.isSafeInteger(token) || token < 0 || token >= spec.vocab) return false;
      }
      if (!Number.isSafeInteger(example.target)
        || example.target < 0 || example.target >= spec.vocab) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function trainingCopySpec(spec) {
  return {
    activation: spec.activation,
    batchSize: spec.batchSize,
    dim: spec.dim,
    hidden: spec.hidden,
    optimizer: {
      beta1: spec.optimizer.beta1,
      beta2: spec.optimizer.beta2,
      clipNorm: spec.optimizer.clipNorm,
      eps: spec.optimizer.eps,
      lr: spec.optimizer.lr,
      name: spec.optimizer.name,
      weightDecay: spec.optimizer.weightDecay,
    },
    seed: spec.seed,
    steps: spec.steps,
    vocab: spec.vocab,
    window: spec.window,
  };
}

function trainingCopyExamples(examples) {
  return examples.map((example) => ({
    input: Array.from(example.input),
    target: example.target,
  }));
}

function trainingBatchAt(stepIndex, batchSize, exampleCount) {
  const batch = [];
  for (let j = 0; j < batchSize; j += 1) {
    batch.push((stepIndex * batchSize + j) % exampleCount);
  }
  return batch;
}

function trainingInitParameters(spec) {
  const shapes = trainingShapes(spec);
  const rng = trainingRng(spec.seed);
  const uniform = (scale) => (rng() * 2 - 1) * scale;
  const E = new Float64Array(shapes.E);
  const W1 = new Float64Array(shapes.W1);
  const b1 = new Float64Array(shapes.b1);
  const W2 = new Float64Array(shapes.W2);
  const b2 = new Float64Array(shapes.b2);
  const scaleE = 0.1;
  const scaleW1 = Math.sqrt(6 / (spec.window * spec.dim));
  const scaleW2 = Math.sqrt(6 / spec.hidden);
  for (let i = 0; i < E.length; i += 1) E[i] = uniform(scaleE);
  for (let i = 0; i < W1.length; i += 1) W1[i] = uniform(scaleW1);
  for (let i = 0; i < W2.length; i += 1) W2[i] = uniform(scaleW2);
  return { E, W1, b1, W2, b2 };
}

function trainingParamsToPlain(params) {
  return {
    E: Array.from(params.E),
    W1: Array.from(params.W1),
    b1: Array.from(params.b1),
    W2: Array.from(params.W2),
    b2: Array.from(params.b2),
  };
}

function trainingValuesFinite(array) {
  for (let i = 0; i < array.length; i += 1) {
    if (!Number.isFinite(array[i])) return false;
  }
  return true;
}

function trainingForward(spec, params, input) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const xcat = new Float64Array(K * D);
  for (let k = 0; k < K; k += 1) {
    const token = input[k];
    for (let d = 0; d < D; d += 1) {
      xcat[k * D + d] = params.E[token * D + d];
    }
  }
  const hidden = new Float64Array(H);
  for (let h = 0; h < H; h += 1) {
    let acc = params.b1[h];
    for (let i = 0; i < K * D; i += 1) acc += xcat[i] * params.W1[i * H + h];
    hidden[h] = Math.tanh(acc);
  }
  const logits = new Float64Array(V);
  let maxLogit = -Infinity;
  for (let v = 0; v < V; v += 1) {
    let acc = params.b2[v];
    for (let h = 0; h < H; h += 1) acc += hidden[h] * params.W2[h * V + v];
    logits[v] = acc;
    if (acc > maxLogit) maxLogit = acc;
  }
  const probs = new Float64Array(V);
  let denom = 0;
  for (let v = 0; v < V; v += 1) {
    const e = Math.exp(logits[v] - maxLogit);
    probs[v] = e;
    denom += e;
  }
  for (let v = 0; v < V; v += 1) probs[v] /= denom;
  if (!trainingValuesFinite(hidden) || !trainingValuesFinite(logits)
    || !trainingValuesFinite(probs) || !Number.isFinite(denom) || denom <= 0) {
    return null;
  }
  return { xcat, hidden, logits, probs };
}

function trainingDatasetRoot(examples) {
  const leaves = [];
  for (let i = 0; i < examples.length; i += 1) {
    leaves.push(trainingLeaf("example", {
      index: i,
      input: examples[i].input,
      target: examples[i].target,
    }));
  }
  return trainingMerkleRoot(leaves);
}

function trainingPlanRootFor(spec, examples, initParamRoot) {
  return sha256HexSync(
    "rarext.train.plan.v1\n" + trainingCanonicalJson({
      spec,
      datasetRoot: trainingDatasetRoot(examples),
      initParamRoot,
    }),
  );
}

function trainingTraceRoot(proof) {
  const leaves = [
    trainingLeaf("plan", { planRoot: proof.planRoot }),
    trainingLeaf("spec", proof.spec),
    trainingLeaf("dataset", {
      root: proof.dataset.root,
      count: proof.dataset.examples.length,
    }),
    trainingLeaf("init", { paramRoot: proof.init.paramRoot }),
    trainingLeaf("compute", proof.compute),
  ];
  for (const step of proof.steps) {
    leaves.push(trainingLeaf("step", {
      index: step.index,
      batch: step.batch,
      loss: step.loss,
      gradNorm: step.gradNorm,
      forwardRoot: step.forwardRoot,
      gradRoot: step.gradRoot,
      updateRoot: step.updateRoot,
      optimizerRoot: step.optimizerRoot,
      paramRoot: step.paramRoot,
    }));
  }
  leaves.push(trainingLeaf("final", { paramRoot: proof.final.paramRoot }));
  return trainingMerkleRoot(leaves);
}

function trainingComputeProof(specInput, examplesInput) {
  try {
    if (!trainingSpecValid(specInput)) return null;
    if (!trainingExamplesValid(examplesInput, specInput)) return null;
    const spec = trainingCopySpec(specInput);
    const examples = trainingCopyExamples(examplesInput);
    const shapes = trainingShapes(spec);
    const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
    const opt = spec.optimizer;
    const paramCount = trainingParamCount(spec);
    const datasetRoot = trainingDatasetRoot(examples);
    const params = trainingInitParameters(spec);
    const initPlain = trainingParamsToPlain(params);
    const initParamRoot = trainingTensorsRoot("param", params);
    const planRoot = trainingPlanRootFor(spec, examples, initParamRoot);
    const m = {};
    const v = {};
    for (const name of TRAINING_TENSOR_ORDER) {
      m[name] = new Float64Array(shapes[name]);
      v[name] = new Float64Array(shapes[name]);
    }
    const steps = [];
    let examplesProcessed = 0;
    for (let t = 0; t < spec.steps; t += 1) {
      const batch = trainingBatchAt(t, spec.batchSize, examples.length);
      const forward = [];
      const forwardRows = [];
      let lossSum = 0;
      for (let j = 0; j < batch.length; j += 1) {
        const exampleIndex = batch[j];
        const example = examples[exampleIndex];
        const row = trainingForward(spec, params, example.input);
        if (!row) return null;
        const targetProb = row.probs[example.target];
        if (!(targetProb > 0)) return null;
        const loss = -Math.log(targetProb);
        if (!Number.isFinite(loss)) return null;
        lossSum += loss;
        forwardRows.push(row);
        forward.push({
          example: exampleIndex,
          hidden: trainingVectorDigest("hidden", row.hidden),
          logits: trainingVectorDigest("logits", row.logits),
          loss,
          probs: trainingVectorDigest("probs", row.probs),
        });
      }
      const loss = lossSum / batch.length;
      if (!Number.isFinite(loss)) return null;

      const grads = {};
      const updates = {};
      for (const name of TRAINING_TENSOR_ORDER) {
        grads[name] = new Float64Array(shapes[name]);
        updates[name] = new Float64Array(shapes[name]);
      }
      for (let j = 0; j < batch.length; j += 1) {
        const example = examples[batch[j]];
        const row = forwardRows[j];
        const dlogits = new Float64Array(V);
        for (let vIndex = 0; vIndex < V; vIndex += 1) {
          dlogits[vIndex] =
            (row.probs[vIndex] - (vIndex === example.target ? 1 : 0)) / batch.length;
        }
        const dz = new Float64Array(H);
        for (let h = 0; h < H; h += 1) {
          let sum = 0;
          for (let vIndex = 0; vIndex < V; vIndex += 1) {
            const dv = dlogits[vIndex];
            grads.W2[h * V + vIndex] += row.hidden[h] * dv;
            sum += params.W2[h * V + vIndex] * dv;
          }
          dz[h] = sum * (1 - row.hidden[h] * row.hidden[h]);
        }
        for (let vIndex = 0; vIndex < V; vIndex += 1) {
          grads.b2[vIndex] += dlogits[vIndex];
        }
        for (let i = 0; i < K * D; i += 1) {
          const xi = row.xcat[i];
          for (let h = 0; h < H; h += 1) {
            grads.W1[i * H + h] += xi * dz[h];
          }
        }
        for (let h = 0; h < H; h += 1) grads.b1[h] += dz[h];
        const dxcat = new Float64Array(K * D);
        for (let i = 0; i < K * D; i += 1) {
          let sum = 0;
          const rowOffset = i * H;
          for (let h = 0; h < H; h += 1) sum += params.W1[rowOffset + h] * dz[h];
          dxcat[i] = sum;
        }
        for (let k = 0; k < K; k += 1) {
          for (let d = 0; d < D; d += 1) {
            grads.E[example.input[k] * D + d] += dxcat[k * D + d];
          }
        }
      }
      let gradSq = 0;
      for (const name of TRAINING_TENSOR_ORDER) {
        const g = grads[name];
        for (let i = 0; i < g.length; i += 1) gradSq += g[i] * g[i];
      }
      const gradNorm = Math.sqrt(gradSq);
      if (!Number.isFinite(gradNorm)) return null;
      const clipScale = gradNorm > opt.clipNorm ? opt.clipNorm / gradNorm : 1;
      const b1Pow = Math.pow(opt.beta1, t + 1);
      const b2Pow = Math.pow(opt.beta2, t + 1);
      for (const name of TRAINING_TENSOR_ORDER) {
        const g = grads[name];
        const mm = m[name];
        const vv = v[name];
        const p = params[name];
        const u = updates[name];
        for (let i = 0; i < p.length; i += 1) {
          const gi = g[i] * clipScale;
          mm[i] = opt.beta1 * mm[i] + (1 - opt.beta1) * gi;
          vv[i] = opt.beta2 * vv[i] + (1 - opt.beta2) * gi * gi;
          const mhat = mm[i] / (1 - b1Pow);
          const vhat = vv[i] / (1 - b2Pow);
          const old = p[i];
          const next = old - opt.lr * (mhat / (Math.sqrt(vhat) + opt.eps))
            - opt.lr * opt.weightDecay * old;
          if (!Number.isFinite(next)) return null;
          p[i] = next;
          u[i] = next - old;
        }
      }
      const gradRoot = trainingTensorsRoot("grad", grads);
      const updateRoot = trainingTensorsRoot("update", updates);
      const paramRoot = trainingTensorsRoot("param", params);
      const optimizerRoot = trainingOptimizerRoot(m, v);
      const forwardRoot = trainingMerkleRoot(forward.map((entry, j) =>
        trainingLeaf("forward", {
          position: j,
          example: entry.example,
          hidden: entry.hidden,
          logits: entry.logits,
          loss: entry.loss,
          probs: entry.probs,
        })));
      steps.push({
        batch,
        forward,
        forwardRoot,
        gradNorm,
        gradRoot,
        index: t,
        loss,
        optimizerRoot,
        paramRoot,
        updateRoot,
      });
      examplesProcessed += batch.length;
    }
    const finalPlain = trainingParamsToPlain(params);
    const finalParamRoot = trainingTensorsRoot("param", params);
    const forwardMacsPerExample = K * D * H + H * V;
    const forwardMacs = examplesProcessed * forwardMacsPerExample;
    const backwardMacs = examplesProcessed * 2 * forwardMacsPerExample;
    const compute = {
      backwardMacs,
      examplesProcessed,
      forwardMacs,
      optimizerUpdates: spec.steps * paramCount,
      parameters: paramCount,
      steps: spec.steps,
      totalMacs: forwardMacs + backwardMacs,
    };
    const proof = {
      compute,
      dataset: { examples, root: datasetRoot },
      final: { parameters: finalPlain, paramRoot: finalParamRoot },
      init: { parameters: initPlain, paramRoot: initParamRoot },
      planRoot,
      shape: TRAINING_SHAPE,
      spec,
      steps,
      traceRoot: "",
    };
    proof.traceRoot = trainingTraceRoot(proof);
    return { proof };
  } catch {
    return null;
  }
}

/** Pre-commitment root for a training plan: spec, dataset and seeded init. */
function trainingPlanRoot(specInput, examplesInput) {
  try {
    if (!trainingSpecValid(specInput)) return null;
    if (!trainingExamplesValid(examplesInput, specInput)) return null;
    const spec = trainingCopySpec(specInput);
    const examples = trainingCopyExamples(examplesInput);
    const params = trainingInitParameters(spec);
    return trainingPlanRootFor(spec, examples, trainingTensorsRoot("param", params));
  } catch {
    return null;
  }
}

/** Issue a verifier-backed certificate for one deterministic training run. */
function certifiedTrainingRun(specInput, examplesInput) {
  const result = trainingComputeProof(specInput, examplesInput);
  if (!result) return null;
  return { proof: result.proof };
}

/** Verify a training certificate by recomputing every step from its own
 *  committed spec and dataset and comparing the whole proof byte-for-byte. */
function verifyTrainingCertificate(cert) {
  try {
    if (!exactObjectKeys(cert, ["proof"])) return false;
    const proof = cert.proof;
    if (!proof || typeof proof !== "object" || Array.isArray(proof)) return false;
    if (proof.shape !== TRAINING_SHAPE) return false;
    if (!proof.dataset || typeof proof.dataset !== "object") return false;
    const recomputed = trainingComputeProof(proof.spec, proof.dataset.examples);
    if (!recomputed) return false;
    return trainingCanonicalJson(recomputed.proof) === trainingCanonicalJson(proof);
  } catch {
    return false;
  }
}

/** Predict the next token with a trained parameter set inside the fragment. */
function trainingModelPredict(spec, parameters, input) {
  try {
    if (!trainingSpecValid(spec)) return null;
    if (!Array.isArray(input) || input.length !== spec.window) return null;
    for (const token of input) {
      if (!Number.isSafeInteger(token) || token < 0 || token >= spec.vocab) return null;
    }
    if (!exactObjectKeys(parameters, TRAINING_PARAM_KEYS)) return null;
    const shapes = trainingShapes(spec);
    const params = {};
    for (const name of TRAINING_TENSOR_ORDER) {
      const values = parameters[name];
      if (!Array.isArray(values) || values.length !== shapes[name]) return null;
      for (const value of values) {
        if (typeof value !== "number" || !Number.isFinite(value)) return null;
      }
      params[name] = Float64Array.from(values);
    }
    const row = trainingForward(spec, params, input);
    if (!row) return null;
    let best = 0;
    for (let v = 1; v < spec.vocab; v += 1) {
      if (row.logits[v] > row.logits[best]) best = v;
    }
    return best;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// TRANSFORMER TRAINING RUNS — the verifier-backed attention training layer.
//
// A `transformer-training-run` certificate commits to one complete
// deterministic training run of a tiny single-head causal Transformer block:
// token + positional embeddings, one causal self-attention head (Q/K/V/O),
// residual connection, tanh feed-forward layer and softmax next-token logits,
// trained with AdamW (global L2 gradient-norm clipping and decoupled weight
// decay) and a cyclic batch schedule. Verification RECOMPUTES the full
// forward/backward/AdamW trajectory from the committed spec and dataset and
// requires byte-identical canonical JSON. Anything outside the named bounds,
// other activations or attentions, extra keys, non-finite values or
// cross-shape inputs refuses, never guesses.
// ---------------------------------------------------------------------------

const TRANSFORMER_TRAINING_SHAPE = "transformer-training-run";
const TRANSFORMER_TENSOR_ORDER = [
  "E", "P", "Wq", "Wk", "Wv", "Wo", "W1", "b1", "W2", "b2",
];
const TRANSFORMER_PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const TRANSFORMER_SPEC_KEYS = [
  "activation", "attention", "batchSize", "dim", "hidden", "optimizer", "seed", "steps", "vocab", "window",
];
const TRANSFORMER_OPTIMIZER_KEYS = [
  "beta1", "beta2", "clipNorm", "eps", "lr", "name", "weightDecay",
];
const TRANSFORMER_DATASET_KEYS = ["examples", "root"];
const TRANSFORMER_EXAMPLE_KEYS = ["input", "target"];
const TRANSFORMER_STATE_KEYS = ["parameters", "paramRoot"];
const TRANSFORMER_PARAM_KEYS = [
  "E", "P", "W1", "W2", "Wk", "Wo", "Wq", "Wv", "b1", "b2",
];
const TRANSFORMER_COMPUTE_KEYS = [
  "backwardMacs", "examplesProcessed", "forwardMacs",
  "optimizerUpdates", "parameters", "steps", "totalMacs",
];
const TRANSFORMER_STEP_KEYS = [
  "batch", "forward", "forwardRoot", "gradNorm", "gradRoot",
  "index", "loss", "optimizerRoot", "paramRoot", "updateRoot",
];
const TRANSFORMER_FORWARD_KEYS = ["attn", "context", "example", "hidden", "logits", "loss", "probs"];
const TRANSFORMER_BOUNDS = {
  vocabMin: 2, vocabMax: 16,
  windowMin: 1, windowMax: 8,
  dimMin: 1, dimMax: 8,
  hiddenMin: 1, hiddenMax: 32,
  batchMin: 1, batchMax: 32,
  stepsMin: 1, stepsMax: 256,
  examplesMin: 1, examplesMax: 512,
};

function transformerCanonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map(transformerCanonicalJson).join(",") + "]";
  }
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) =>
    JSON.stringify(key) + ":" + transformerCanonicalJson(value[key])).join(",") + "}";
}

function transformerTensorDigest(name, array) {
  return sha256HexSync(
    "rarext.transformer.train.tensor.v1\n" + name + "\n" + JSON.stringify(Array.from(array)),
  );
}

function transformerVectorDigest(label, array) {
  return sha256HexSync(
    "rarext.transformer.train.vector.v1\n" + label + "\n" + JSON.stringify(Array.from(array)),
  );
}

function transformerLeaf(tag, value) {
  return sha256HexSync(
    "rarext.transformer.train.leaf.v1\n" + tag + "\n" + transformerCanonicalJson(value),
  );
}

function transformerMerkleRoot(leaves) {
  let level = leaves.slice();
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) {
        next.push(sha256HexSync(
          "rarext.transformer.train.node.v1\n" + level[i] + "\n" + level[i + 1],
        ));
      } else {
        next.push(level[i]);
      }
    }
    level = next;
  }
  return level[0];
}

function transformerTensorsRoot(tag, tensors) {
  const leaves = [];
  for (const name of TRANSFORMER_TENSOR_ORDER) {
    leaves.push(transformerLeaf(tag, {
      name,
      digest: transformerTensorDigest(name, tensors[name]),
    }));
  }
  return transformerMerkleRoot(leaves);
}

function transformerOptimizerRoot(m, v) {
  const leaves = [];
  for (const name of TRANSFORMER_TENSOR_ORDER) {
    leaves.push(transformerLeaf("m", { name, digest: transformerTensorDigest("m." + name, m[name]) }));
  }
  for (const name of TRANSFORMER_TENSOR_ORDER) {
    leaves.push(transformerLeaf("v", { name, digest: transformerTensorDigest("v." + name, v[name]) }));
  }
  return transformerMerkleRoot(leaves);
}

function transformerShapes(spec) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  return {
    E: V * D,
    P: K * D,
    Wq: D * D,
    Wk: D * D,
    Wv: D * D,
    Wo: D * D,
    W1: D * H,
    b1: H,
    W2: H * V,
    b2: V,
  };
}

function transformerParamCount(spec) {
  const shapes = transformerShapes(spec);
  let count = 0;
  for (const name of TRANSFORMER_TENSOR_ORDER) count += shapes[name];
  return count;
}

function transformerRng(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

function transformerSpecValid(spec) {
  try {
    if (!exactObjectKeys(spec, TRANSFORMER_SPEC_KEYS)) return false;
    if (spec.activation !== "tanh") return false;
    if (spec.attention !== "causal-single-head") return false;
    const intIn = (value, lo, hi) =>
      Number.isSafeInteger(value) && value >= lo && value <= hi;
    if (!intIn(spec.vocab, TRANSFORMER_BOUNDS.vocabMin, TRANSFORMER_BOUNDS.vocabMax)) return false;
    if (!intIn(spec.window, TRANSFORMER_BOUNDS.windowMin, TRANSFORMER_BOUNDS.windowMax)) return false;
    if (!intIn(spec.dim, TRANSFORMER_BOUNDS.dimMin, TRANSFORMER_BOUNDS.dimMax)) return false;
    if (!intIn(spec.hidden, TRANSFORMER_BOUNDS.hiddenMin, TRANSFORMER_BOUNDS.hiddenMax)) return false;
    if (!intIn(spec.batchSize, TRANSFORMER_BOUNDS.batchMin, TRANSFORMER_BOUNDS.batchMax)) return false;
    if (!intIn(spec.steps, TRANSFORMER_BOUNDS.stepsMin, TRANSFORMER_BOUNDS.stepsMax)) return false;
    if (!Number.isSafeInteger(spec.seed) || spec.seed < 1 || spec.seed > 0xffffffff) return false;
    const opt = spec.optimizer;
    if (!exactObjectKeys(opt, TRANSFORMER_OPTIMIZER_KEYS)) return false;
    if (opt.name !== "adamw") return false;
    const finite = (value) => typeof value === "number" && Number.isFinite(value);
    if (!finite(opt.lr) || opt.lr <= 0 || opt.lr > 1) return false;
    if (!finite(opt.beta1) || opt.beta1 < 0 || opt.beta1 >= 1) return false;
    if (!finite(opt.beta2) || opt.beta2 < 0 || opt.beta2 >= 1) return false;
    if (!finite(opt.eps) || opt.eps <= 0) return false;
    if (!finite(opt.weightDecay) || opt.weightDecay < 0 || opt.weightDecay > 1) return false;
    if (!finite(opt.clipNorm) || opt.clipNorm <= 0 || opt.clipNorm > 1e6) return false;
    return true;
  } catch {
    return false;
  }
}

function transformerExamplesValid(examples, spec) {
  try {
    if (!Array.isArray(examples)) return false;
    if (examples.length < TRANSFORMER_BOUNDS.examplesMin
      || examples.length > TRANSFORMER_BOUNDS.examplesMax) return false;
    if (spec.batchSize > examples.length) return false;
    for (const example of examples) {
      if (!exactObjectKeys(example, TRANSFORMER_EXAMPLE_KEYS)) return false;
      if (!Array.isArray(example.input) || example.input.length !== spec.window) return false;
      for (const token of example.input) {
        if (!Number.isSafeInteger(token) || token < 0 || token >= spec.vocab) return false;
      }
      if (!Number.isSafeInteger(example.target)
        || example.target < 0 || example.target >= spec.vocab) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function transformerCopySpec(spec) {
  return {
    activation: spec.activation,
    attention: spec.attention,
    batchSize: spec.batchSize,
    dim: spec.dim,
    hidden: spec.hidden,
    optimizer: {
      beta1: spec.optimizer.beta1,
      beta2: spec.optimizer.beta2,
      clipNorm: spec.optimizer.clipNorm,
      eps: spec.optimizer.eps,
      lr: spec.optimizer.lr,
      name: spec.optimizer.name,
      weightDecay: spec.optimizer.weightDecay,
    },
    seed: spec.seed,
    steps: spec.steps,
    vocab: spec.vocab,
    window: spec.window,
  };
}

function transformerCopyExamples(examples) {
  return examples.map((example) => ({
    input: Array.from(example.input),
    target: example.target,
  }));
}

function transformerBatchAt(stepIndex, batchSize, exampleCount) {
  const batch = [];
  for (let j = 0; j < batchSize; j += 1) {
    batch.push((stepIndex * batchSize + j) % exampleCount);
  }
  return batch;
}

function transformerInitParameters(spec) {
  const shapes = transformerShapes(spec);
  const rng = transformerRng(spec.seed);
  const uniform = (scale) => (rng() * 2 - 1) * scale;
  const params = {};
  for (const name of TRANSFORMER_TENSOR_ORDER) {
    params[name] = new Float64Array(shapes[name]);
  }
  const drawInto = (name, scale) => {
    const array = params[name];
    for (let i = 0; i < array.length; i += 1) array[i] = uniform(scale);
  };
  const scaleAttention = Math.sqrt(6 / (spec.dim + spec.dim));
  const scaleW1 = Math.sqrt(6 / (spec.dim + spec.hidden));
  const scaleW2 = Math.sqrt(6 / spec.hidden);
  drawInto("E", 0.1);
  drawInto("P", 0.1);
  drawInto("Wq", scaleAttention);
  drawInto("Wk", scaleAttention);
  drawInto("Wv", scaleAttention);
  drawInto("Wo", scaleAttention);
  drawInto("W1", scaleW1);
  drawInto("W2", scaleW2);
  return params;
}

function transformerParamsToPlain(params) {
  const plain = {};
  for (const name of TRANSFORMER_TENSOR_ORDER) {
    plain[name] = Array.from(params[name]);
  }
  return plain;
}

function transformerValuesFinite(array) {
  for (let i = 0; i < array.length; i += 1) {
    if (!Number.isFinite(array[i])) return false;
  }
  return true;
}

function transformerForward(spec, params, input) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const h = new Float64Array(K * D);
  for (let i = 0; i < K; i += 1) {
    const token = input[i];
    for (let d = 0; d < D; d += 1) {
      h[i * D + d] = params.E[token * D + d] + params.P[i * D + d];
    }
  }
  const q = new Float64Array(K * D);
  const k = new Float64Array(K * D);
  const v = new Float64Array(K * D);
  for (let i = 0; i < K; i += 1) {
    for (let d = 0; d < D; d += 1) {
      let aq = 0, ak = 0, av = 0;
      for (let e = 0; e < D; e += 1) {
        const he = h[i * D + e];
        aq += he * params.Wq[e * D + d];
        ak += he * params.Wk[e * D + d];
        av += he * params.Wv[e * D + d];
      }
      q[i * D + d] = aq;
      k[i * D + d] = ak;
      v[i * D + d] = av;
    }
  }
  const attn = new Float64Array(K * K);
  const attnScale = 1 / Math.sqrt(D);
  for (let i = 0; i < K; i += 1) {
    const row = new Float64Array(i + 1);
    let maxScore = -Infinity;
    for (let j = 0; j <= i; j += 1) {
      let acc = 0;
      for (let d = 0; d < D; d += 1) acc += q[i * D + d] * k[j * D + d];
      const score = acc * attnScale;
      row[j] = score;
      if (score > maxScore) maxScore = score;
    }
    let denom = 0;
    for (let j = 0; j <= i; j += 1) {
      const e = Math.exp(row[j] - maxScore);
      row[j] = e;
      denom += e;
    }
    for (let j = 0; j <= i; j += 1) attn[i * K + j] = row[j] / denom;
  }
  const context = new Float64Array(K * D);
  for (let i = 0; i < K; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      const a = attn[i * K + j];
      for (let d = 0; d < D; d += 1) {
        context[i * D + d] += a * v[j * D + d];
      }
    }
  }
  const last = K - 1;
  const output = new Float64Array(D);
  for (let d = 0; d < D; d += 1) {
    let acc = 0;
    for (let e = 0; e < D; e += 1) acc += context[last * D + e] * params.Wo[e * D + d];
    output[d] = acc;
  }
  const residual = new Float64Array(D);
  for (let d = 0; d < D; d += 1) residual[d] = h[last * D + d] + output[d];
  const hidden = new Float64Array(H);
  for (let hh = 0; hh < H; hh += 1) {
    let acc = params.b1[hh];
    for (let d = 0; d < D; d += 1) acc += residual[d] * params.W1[d * H + hh];
    hidden[hh] = Math.tanh(acc);
  }
  const logits = new Float64Array(V);
  let maxLogit = -Infinity;
  for (let vv = 0; vv < V; vv += 1) {
    let acc = params.b2[vv];
    for (let hh = 0; hh < H; hh += 1) acc += hidden[hh] * params.W2[hh * V + vv];
    logits[vv] = acc;
    if (acc > maxLogit) maxLogit = acc;
  }
  const probs = new Float64Array(V);
  let denom = 0;
  for (let vv = 0; vv < V; vv += 1) {
    const e = Math.exp(logits[vv] - maxLogit);
    probs[vv] = e;
    denom += e;
  }
  for (let vv = 0; vv < V; vv += 1) probs[vv] /= denom;
  if (!transformerValuesFinite(h) || !transformerValuesFinite(q)
    || !transformerValuesFinite(k) || !transformerValuesFinite(v)
    || !transformerValuesFinite(attn) || !transformerValuesFinite(context)
    || !transformerValuesFinite(residual) || !transformerValuesFinite(hidden)
    || !transformerValuesFinite(logits) || !transformerValuesFinite(probs)
    || !Number.isFinite(denom) || denom <= 0) {
    return null;
  }
  return { h, q, k, v, attn, context, residual, hidden, logits, probs };
}

function transformerDatasetRoot(examples) {
  const leaves = [];
  for (let i = 0; i < examples.length; i += 1) {
    leaves.push(transformerLeaf("example", {
      index: i,
      input: examples[i].input,
      target: examples[i].target,
    }));
  }
  return transformerMerkleRoot(leaves);
}

function transformerPlanRootFor(spec, examples, initParamRoot) {
  return sha256HexSync(
    "rarext.transformer.train.plan.v1\n" + transformerCanonicalJson({
      spec,
      datasetRoot: transformerDatasetRoot(examples),
      initParamRoot,
    }),
  );
}

function transformerTrainingTraceRoot(proof) {
  const leaves = [
    transformerLeaf("plan", { planRoot: proof.planRoot }),
    transformerLeaf("spec", proof.spec),
    transformerLeaf("dataset", {
      root: proof.dataset.root,
      count: proof.dataset.examples.length,
    }),
    transformerLeaf("init", { paramRoot: proof.init.paramRoot }),
    transformerLeaf("compute", proof.compute),
  ];
  for (const step of proof.steps) {
    leaves.push(transformerLeaf("step", {
      index: step.index,
      batch: step.batch,
      loss: step.loss,
      gradNorm: step.gradNorm,
      forwardRoot: step.forwardRoot,
      gradRoot: step.gradRoot,
      updateRoot: step.updateRoot,
      optimizerRoot: step.optimizerRoot,
      paramRoot: step.paramRoot,
    }));
  }
  leaves.push(transformerLeaf("final", { paramRoot: proof.final.paramRoot }));
  return transformerMerkleRoot(leaves);
}

function transformerTrainingComputeProof(specInput, examplesInput) {
  try {
    if (!transformerSpecValid(specInput)) return null;
    if (!transformerExamplesValid(examplesInput, specInput)) return null;
    const spec = transformerCopySpec(specInput);
    const examples = transformerCopyExamples(examplesInput);
    const shapes = transformerShapes(spec);
    const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
    const opt = spec.optimizer;
    const paramCount = transformerParamCount(spec);
    const datasetRoot = transformerDatasetRoot(examples);
    const params = transformerInitParameters(spec);
    const initPlain = transformerParamsToPlain(params);
    const initParamRoot = transformerTensorsRoot("param", params);
    const planRoot = transformerPlanRootFor(spec, examples, initParamRoot);
    const m = {};
    const v = {};
    for (const name of TRANSFORMER_TENSOR_ORDER) {
      m[name] = new Float64Array(shapes[name]);
      v[name] = new Float64Array(shapes[name]);
    }
    const steps = [];
    let examplesProcessed = 0;
    const attnScale = 1 / Math.sqrt(D);
    for (let t = 0; t < spec.steps; t += 1) {
      const batch = transformerBatchAt(t, spec.batchSize, examples.length);
      const forward = [];
      const rows = [];
      let lossSum = 0;
      for (let j = 0; j < batch.length; j += 1) {
        const exampleIndex = batch[j];
        const example = examples[exampleIndex];
        const row = transformerForward(spec, params, example.input);
        if (!row) return null;
        const targetProb = row.probs[example.target];
        if (!(targetProb > 0)) return null;
        const loss = -Math.log(targetProb);
        if (!Number.isFinite(loss)) return null;
        lossSum += loss;
        rows.push(row);
        forward.push({
          attn: transformerVectorDigest("attn", row.attn),
          context: transformerVectorDigest("context", row.context),
          example: exampleIndex,
          hidden: transformerVectorDigest("hidden", row.hidden),
          logits: transformerVectorDigest("logits", row.logits),
          loss,
          probs: transformerVectorDigest("probs", row.probs),
        });
      }
      const loss = lossSum / batch.length;
      if (!Number.isFinite(loss)) return null;

      const grads = {};
      const updates = {};
      for (const name of TRANSFORMER_TENSOR_ORDER) {
        grads[name] = new Float64Array(shapes[name]);
        updates[name] = new Float64Array(shapes[name]);
      }
      for (let j = 0; j < batch.length; j += 1) {
        const example = examples[batch[j]];
        const row = rows[j];
        const dlogits = new Float64Array(V);
        for (let vi = 0; vi < V; vi += 1) {
          dlogits[vi] = (row.probs[vi] - (vi === example.target ? 1 : 0)) / batch.length;
        }
        const dz1 = new Float64Array(H);
        for (let hh = 0; hh < H; hh += 1) {
          let acc = 0;
          for (let vi = 0; vi < V; vi += 1) {
            const dv = dlogits[vi];
            grads.W2[hh * V + vi] += row.hidden[hh] * dv;
            acc += params.W2[hh * V + vi] * dv;
          }
          dz1[hh] = acc * (1 - row.hidden[hh] * row.hidden[hh]);
        }
        for (let vi = 0; vi < V; vi += 1) grads.b2[vi] += dlogits[vi];
        const dr = new Float64Array(D);
        for (let d = 0; d < D; d += 1) {
          let acc = 0;
          for (let hh = 0; hh < H; hh += 1) {
            const dz = dz1[hh];
            grads.W1[d * H + hh] += row.residual[d] * dz;
            acc += params.W1[d * H + hh] * dz;
          }
          dr[d] = acc;
        }
        for (let hh = 0; hh < H; hh += 1) grads.b1[hh] += dz1[hh];

        const last = K - 1;
        for (let e = 0; e < D; e += 1) {
          for (let d = 0; d < D; d += 1) {
            grads.Wo[e * D + d] += row.context[last * D + e] * dr[d];
          }
        }
        const dContext = new Float64Array(K * D);
        for (let e = 0; e < D; e += 1) {
          let acc = 0;
          for (let d = 0; d < D; d += 1) acc += params.Wo[e * D + d] * dr[d];
          dContext[last * D + e] = acc;
        }
        const dh = new Float64Array(K * D);
        for (let d = 0; d < D; d += 1) dh[last * D + d] = dr[d];

        const da = new Float64Array(K);
        for (let jj = 0; jj <= last; jj += 1) {
          let acc = 0;
          for (let d = 0; d < D; d += 1) acc += dContext[last * D + d] * row.v[jj * D + d];
          da[jj] = acc;
        }
        let softmaxDot = 0;
        for (let jj = 0; jj <= last; jj += 1) {
          softmaxDot += row.attn[last * K + jj] * da[jj];
        }
        const dq = new Float64Array(K * D);
        const dk = new Float64Array(K * D);
        const dvAttn = new Float64Array(K * D);
        for (let jj = 0; jj <= last; jj += 1) {
          const a = row.attn[last * K + jj];
          const ds = a * (da[jj] - softmaxDot) * attnScale;
          for (let d = 0; d < D; d += 1) {
            dq[last * D + d] += ds * row.k[jj * D + d];
            dk[jj * D + d] += ds * row.q[last * D + d];
            dvAttn[jj * D + d] += a * dContext[last * D + d];
          }
        }
        for (let i = 0; i < K; i += 1) {
          for (let e = 0; e < D; e += 1) {
            const he = row.h[i * D + e];
            for (let d = 0; d < D; d += 1) grads.Wq[e * D + d] += he * dq[i * D + d];
          }
          for (let e = 0; e < D; e += 1) {
            let acc = 0;
            for (let d = 0; d < D; d += 1) acc += params.Wq[e * D + d] * dq[i * D + d];
            dh[i * D + e] += acc;
          }
          for (let e = 0; e < D; e += 1) {
            const he = row.h[i * D + e];
            for (let d = 0; d < D; d += 1) grads.Wk[e * D + d] += he * dk[i * D + d];
          }
          for (let e = 0; e < D; e += 1) {
            let acc = 0;
            for (let d = 0; d < D; d += 1) acc += params.Wk[e * D + d] * dk[i * D + d];
            dh[i * D + e] += acc;
          }
          for (let e = 0; e < D; e += 1) {
            const he = row.h[i * D + e];
            for (let d = 0; d < D; d += 1) grads.Wv[e * D + d] += he * dvAttn[i * D + d];
          }
          for (let e = 0; e < D; e += 1) {
            let acc = 0;
            for (let d = 0; d < D; d += 1) acc += params.Wv[e * D + d] * dvAttn[i * D + d];
            dh[i * D + e] += acc;
          }
        }
        for (let i = 0; i < K; i += 1) {
          const token = example.input[i];
          for (let d = 0; d < D; d += 1) {
            const g = dh[i * D + d];
            grads.E[token * D + d] += g;
            grads.P[i * D + d] += g;
          }
        }
      }

      let gradSq = 0;
      for (const name of TRANSFORMER_TENSOR_ORDER) {
        const g = grads[name];
        for (let i = 0; i < g.length; i += 1) gradSq += g[i] * g[i];
      }
      const gradNorm = Math.sqrt(gradSq);
      if (!Number.isFinite(gradNorm)) return null;
      const clipScale = gradNorm > opt.clipNorm ? opt.clipNorm / gradNorm : 1;
      const b1Pow = Math.pow(opt.beta1, t + 1);
      const b2Pow = Math.pow(opt.beta2, t + 1);
      for (const name of TRANSFORMER_TENSOR_ORDER) {
        const g = grads[name];
        const mm = m[name];
        const vv = v[name];
        const p = params[name];
        const u = updates[name];
        for (let i = 0; i < p.length; i += 1) {
          const gi = g[i] * clipScale;
          mm[i] = opt.beta1 * mm[i] + (1 - opt.beta1) * gi;
          vv[i] = opt.beta2 * vv[i] + (1 - opt.beta2) * gi * gi;
          const mhat = mm[i] / (1 - b1Pow);
          const vhat = vv[i] / (1 - b2Pow);
          const old = p[i];
          const next = old - opt.lr * (mhat / (Math.sqrt(vhat) + opt.eps))
            - opt.lr * opt.weightDecay * old;
          if (!Number.isFinite(next)) return null;
          p[i] = next;
          u[i] = next - old;
        }
      }
      const gradRoot = transformerTensorsRoot("grad", grads);
      const updateRoot = transformerTensorsRoot("update", updates);
      const paramRoot = transformerTensorsRoot("param", params);
      const optimizerRoot = transformerOptimizerRoot(m, v);
      const forwardRoot = transformerMerkleRoot(forward.map((entry, j) =>
        transformerLeaf("forward", {
          position: j,
          example: entry.example,
          attn: entry.attn,
          context: entry.context,
          hidden: entry.hidden,
          logits: entry.logits,
          loss: entry.loss,
          probs: entry.probs,
        })));
      steps.push({
        batch,
        forward,
        forwardRoot,
        gradNorm,
        gradRoot,
        index: t,
        loss,
        optimizerRoot,
        paramRoot,
        updateRoot,
      });
      examplesProcessed += batch.length;
    }
    const finalPlain = transformerParamsToPlain(params);
    const finalParamRoot = transformerTensorsRoot("param", params);
    const forwardMacsPerExample = 3 * K * D * D + K * (K + 1) * D + D * D + D * H + H * V;
    const forwardMacs = examplesProcessed * forwardMacsPerExample;
    const backwardMacs = examplesProcessed * 2 * forwardMacsPerExample;
    const compute = {
      backwardMacs,
      examplesProcessed,
      forwardMacs,
      optimizerUpdates: spec.steps * paramCount,
      parameters: paramCount,
      steps: spec.steps,
      totalMacs: forwardMacs + backwardMacs,
    };
    const proof = {
      compute,
      dataset: { examples, root: datasetRoot },
      final: { parameters: finalPlain, paramRoot: finalParamRoot },
      init: { parameters: initPlain, paramRoot: initParamRoot },
      planRoot,
      shape: TRANSFORMER_TRAINING_SHAPE,
      spec,
      steps,
      traceRoot: "",
    };
    proof.traceRoot = transformerTrainingTraceRoot(proof);
    return { proof };
  } catch {
    return null;
  }
}

/** Pre-commitment root for a transformer training plan: spec, dataset and seeded init. */
function transformerTrainingPlanRoot(specInput, examplesInput) {
  try {
    if (!transformerSpecValid(specInput)) return null;
    if (!transformerExamplesValid(examplesInput, specInput)) return null;
    const spec = transformerCopySpec(specInput);
    const examples = transformerCopyExamples(examplesInput);
    const params = transformerInitParameters(spec);
    return transformerPlanRootFor(spec, examples, transformerTensorsRoot("param", params));
  } catch {
    return null;
  }
}

/** Issue a verifier-backed certificate for one deterministic transformer training run. */
function certifiedTransformerTrainingRun(specInput, examplesInput) {
  const result = transformerTrainingComputeProof(specInput, examplesInput);
  if (!result) return null;
  return { proof: result.proof };
}

/** Verify a transformer training certificate by recomputing every step from
 *  its own committed spec and dataset and comparing the proof byte-for-byte. */
function verifyTransformerTrainingCertificate(cert) {
  try {
    if (!exactObjectKeys(cert, ["proof"])) return false;
    const proof = cert.proof;
    if (!proof || typeof proof !== "object" || Array.isArray(proof)) return false;
    if (proof.shape !== TRANSFORMER_TRAINING_SHAPE) return false;
    if (!proof.dataset || typeof proof.dataset !== "object") return false;
    const recomputed = transformerTrainingComputeProof(proof.spec, proof.dataset.examples);
    if (!recomputed) return false;
    return transformerCanonicalJson(recomputed.proof) === transformerCanonicalJson(proof);
  } catch {
    return false;
  }
}

/** Predict the next token with a trained transformer parameter set inside the fragment. */
function transformerTrainingModelPredict(spec, parameters, input) {
  try {
    if (!transformerSpecValid(spec)) return null;
    if (!Array.isArray(input) || input.length !== spec.window) return null;
    for (const token of input) {
      if (!Number.isSafeInteger(token) || token < 0 || token >= spec.vocab) return null;
    }
    if (!exactObjectKeys(parameters, TRANSFORMER_PARAM_KEYS)) return null;
    const shapes = transformerShapes(spec);
    const params = {};
    for (const name of TRANSFORMER_TENSOR_ORDER) {
      const values = parameters[name];
      if (!Array.isArray(values) || values.length !== shapes[name]) return null;
      for (const value of values) {
        if (typeof value !== "number" || !Number.isFinite(value)) return null;
      }
      params[name] = Float64Array.from(values);
    }
    const row = transformerForward(spec, params, input);
    if (!row) return null;
    let best = 0;
    for (let vv = 1; vv < spec.vocab; vv += 1) {
      if (row.logits[vv] > row.logits[best]) best = vv;
    }
    return best;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// STACKED TRANSFORMER TRAINING RUNS — multi-head, multi-layer attention with
// layer normalization, under the same verifier-backed training certificate
// model. A `stacked-transformer-training-run` proof commits to a complete
// deterministic AdamW trajectory of a stacked causal multi-head Transformer:
// token + absolute positional embeddings, L layers each with multi-head causal
// self-attention (Q/K/V/O per layer, head-wise scaled dot products, causal
// mask, stable softmax, context), a residual + LayerNorm, a tanh feed-forward
// block with a second residual + LayerNorm, and a final position projection to
// vocab logits. Verification recomputes the full forward/backward/AdamW
// trajectory and requires byte-identical canonical JSON. Anything outside the
// named bounds, other activations/attentions/optimizers, extra keys, non-finite
// values or cross-shape inputs refuses, never guesses.
// ---------------------------------------------------------------------------

const STACKED_SHAPE = "stacked-transformer-training-run";
const STACKED_PROOF_KEYS = [
  "compute", "dataset", "final", "init", "planRoot", "shape", "spec", "steps", "traceRoot",
];
const STACKED_SPEC_KEYS = [
  "activation", "attention", "batchSize", "dim", "heads", "hidden", "layers", "normEps",
  "optimizer", "seed", "steps", "vocab", "window",
];
const STACKED_OPTIMIZER_KEYS = [
  "beta1", "beta2", "clipNorm", "eps", "lr", "name", "weightDecay",
];
const STACKED_DATASET_KEYS = ["examples", "root"];
const STACKED_EXAMPLE_KEYS = ["input", "target"];
const STACKED_STATE_KEYS = ["parameters", "paramRoot"];
const STACKED_COMPUTE_KEYS = [
  "backwardMacs", "examplesProcessed", "forwardMacs",
  "optimizerUpdates", "parameters", "steps", "totalMacs",
];
const STACKED_STEP_KEYS = [
  "batch", "forward", "forwardRoot", "gradNorm", "gradRoot",
  "index", "loss", "optimizerRoot", "paramRoot", "updateRoot",
];
const STACKED_FORWARD_KEYS = ["example", "layers", "logits", "loss", "probs"];
const STACKED_LAYER_WITNESS_KEYS = ["attn", "context", "hidden", "out"];
const STACKED_BOUNDS = {
  vocabMin: 2, vocabMax: 16,
  windowMin: 1, windowMax: 8,
  dimMin: 1, dimMax: 8,
  headsMin: 1, headsMax: 4,
  hiddenMin: 1, hiddenMax: 32,
  layersMin: 1, layersMax: 3,
  batchMin: 1, batchMax: 32,
  stepsMin: 1, stepsMax: 512,
  examplesMin: 1, examplesMax: 512,
};

function stackedCanonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stackedCanonicalJson).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) =>
    JSON.stringify(key) + ":" + stackedCanonicalJson(value[key])).join(",") + "}";
}

function stackedTensorDigest(name, array) {
  return sha256HexSync(
    "rarext.stacked.train.tensor.v1\n" + name + "\n" + JSON.stringify(Array.from(array)),
  );
}

function stackedVectorDigest(label, array) {
  return sha256HexSync(
    "rarext.stacked.train.vector.v1\n" + label + "\n" + JSON.stringify(Array.from(array)),
  );
}

function stackedLeaf(tag, value) {
  return sha256HexSync(
    "rarext.stacked.train.leaf.v1\n" + tag + "\n" + stackedCanonicalJson(value),
  );
}

function stackedMerkleRoot(leaves) {
  let level = leaves.slice();
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 < level.length) {
        next.push(sha256HexSync(
          "rarext.stacked.train.node.v1\n" + level[i] + "\n" + level[i + 1],
        ));
      } else {
        next.push(level[i]);
      }
    }
    level = next;
  }
  return level[0];
}

function stackedTensorOrder(spec) {
  const order = ["E", "P"];
  for (let l = 0; l < spec.layers; l += 1) {
    order.push(
      `L${l}.Wq`, `L${l}.Wk`, `L${l}.Wv`, `L${l}.Wo`,
      `L${l}.W1`, `L${l}.b1`, `L${l}.W2`, `L${l}.b2`,
    );
  }
  order.push("Wout", "bout");
  return order;
}

function stackedParamKeys(spec) {
  const keys = stackedTensorOrder(spec).slice();
  for (let l = 0; l < spec.layers; l += 1) {
    keys.push(`L${l}.ln1g`, `L${l}.ln1b`, `L${l}.ln2g`, `L${l}.ln2b`);
  }
  return keys.sort();
}

function stackedShapes(spec) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const shapes = { E: V * D, P: K * D, Wout: D * V, bout: V };
  for (let l = 0; l < spec.layers; l += 1) {
    shapes[`L${l}.Wq`] = D * D;
    shapes[`L${l}.Wk`] = D * D;
    shapes[`L${l}.Wv`] = D * D;
    shapes[`L${l}.Wo`] = D * D;
    shapes[`L${l}.W1`] = D * H;
    shapes[`L${l}.b1`] = H;
    shapes[`L${l}.W2`] = H * D;
    shapes[`L${l}.b2`] = D;
    shapes[`L${l}.ln1g`] = D;
    shapes[`L${l}.ln1b`] = D;
    shapes[`L${l}.ln2g`] = D;
    shapes[`L${l}.ln2b`] = D;
  }
  return shapes;
}

function stackedParamCount(spec) {
  const shapes = stackedShapes(spec);
  let count = 0;
  for (const name of stackedParamKeys(spec)) count += shapes[name];
  return count;
}

function stackedForwardMacsPerExample(spec) {
  const K = spec.window, D = spec.dim, H = spec.hidden, L = spec.layers, V = spec.vocab;
  const perLayer = 4 * K * D * D + K * (K + 1) * D + 2 * K * D * H + 6 * K * D;
  return L * perLayer + D * V;
}

// Root/tensor helpers take the spec so the ordered tensor names match the shape.
function stackedTensorsRootFor(spec, tag, tensors) {
  const leaves = [];
  for (const name of stackedTensorOrder(spec)) {
    leaves.push(stackedLeaf(tag, {
      name,
      digest: stackedTensorDigest(name, tensors[name]),
    }));
  }
  return stackedMerkleRoot(leaves);
}

function stackedOptimizerRootFor(spec, m, v) {
  const leaves = [];
  for (const name of stackedTensorOrder(spec)) {
    leaves.push(stackedLeaf("m", { name, digest: stackedTensorDigest("m." + name, m[name]) }));
  }
  for (const name of stackedTensorOrder(spec)) {
    leaves.push(stackedLeaf("v", { name, digest: stackedTensorDigest("v." + name, v[name]) }));
  }
  return stackedMerkleRoot(leaves);
}

function stackedRng(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x100000000;
  };
}

function stackedSpecValid(spec) {
  try {
    if (!exactObjectKeys(spec, STACKED_SPEC_KEYS)) return false;
    if (spec.activation !== "tanh") return false;
    if (spec.attention !== "causal-multi-head") return false;
    const intIn = (value, lo, hi) => Number.isSafeInteger(value) && value >= lo && value <= hi;
    if (!intIn(spec.vocab, STACKED_BOUNDS.vocabMin, STACKED_BOUNDS.vocabMax)) return false;
    if (!intIn(spec.window, STACKED_BOUNDS.windowMin, STACKED_BOUNDS.windowMax)) return false;
    if (!intIn(spec.dim, STACKED_BOUNDS.dimMin, STACKED_BOUNDS.dimMax)) return false;
    if (!intIn(spec.heads, STACKED_BOUNDS.headsMin, STACKED_BOUNDS.headsMax)) return false;
    if (spec.dim % spec.heads !== 0) return false;
    if (!intIn(spec.hidden, STACKED_BOUNDS.hiddenMin, STACKED_BOUNDS.hiddenMax)) return false;
    if (!intIn(spec.layers, STACKED_BOUNDS.layersMin, STACKED_BOUNDS.layersMax)) return false;
    if (!intIn(spec.batchSize, STACKED_BOUNDS.batchMin, STACKED_BOUNDS.batchMax)) return false;
    if (!intIn(spec.steps, STACKED_BOUNDS.stepsMin, STACKED_BOUNDS.stepsMax)) return false;
    if (!Number.isSafeInteger(spec.seed) || spec.seed < 1 || spec.seed > 0xffffffff) return false;
    const finite = (value) => typeof value === "number" && Number.isFinite(value);
    if (!finite(spec.normEps) || spec.normEps <= 0 || spec.normEps > 1e-2) return false;
    const opt = spec.optimizer;
    if (!exactObjectKeys(opt, STACKED_OPTIMIZER_KEYS)) return false;
    if (opt.name !== "adamw") return false;
    if (!finite(opt.lr) || opt.lr <= 0 || opt.lr > 1) return false;
    if (!finite(opt.beta1) || opt.beta1 < 0 || opt.beta1 >= 1) return false;
    if (!finite(opt.beta2) || opt.beta2 < 0 || opt.beta2 >= 1) return false;
    if (!finite(opt.eps) || opt.eps <= 0) return false;
    if (!finite(opt.weightDecay) || opt.weightDecay < 0 || opt.weightDecay > 1) return false;
    if (!finite(opt.clipNorm) || opt.clipNorm <= 0 || opt.clipNorm > 1e6) return false;
    return true;
  } catch {
    return false;
  }
}

function stackedExamplesValid(examples, spec) {
  try {
    if (!Array.isArray(examples)) return false;
    if (examples.length < STACKED_BOUNDS.examplesMin
      || examples.length > STACKED_BOUNDS.examplesMax) return false;
    if (spec.batchSize > examples.length) return false;
    for (const example of examples) {
      if (!exactObjectKeys(example, STACKED_EXAMPLE_KEYS)) return false;
      if (!Array.isArray(example.input) || example.input.length !== spec.window) return false;
      for (const token of example.input) {
        if (!Number.isSafeInteger(token) || token < 0 || token >= spec.vocab) return false;
      }
      if (!Number.isSafeInteger(example.target)
        || example.target < 0 || example.target >= spec.vocab) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function stackedCopySpec(spec) {
  return {
    activation: spec.activation,
    attention: spec.attention,
    batchSize: spec.batchSize,
    dim: spec.dim,
    heads: spec.heads,
    hidden: spec.hidden,
    layers: spec.layers,
    normEps: spec.normEps,
    optimizer: {
      beta1: spec.optimizer.beta1,
      beta2: spec.optimizer.beta2,
      clipNorm: spec.optimizer.clipNorm,
      eps: spec.optimizer.eps,
      lr: spec.optimizer.lr,
      name: spec.optimizer.name,
      weightDecay: spec.optimizer.weightDecay,
    },
    seed: spec.seed,
    steps: spec.steps,
    vocab: spec.vocab,
    window: spec.window,
  };
}

function stackedCopyExamples(examples) {
  return examples.map((example) => ({
    input: Array.from(example.input),
    target: example.target,
  }));
}

function stackedBatchAt(stepIndex, batchSize, exampleCount) {
  const batch = [];
  for (let j = 0; j < batchSize; j += 1) batch.push((stepIndex * batchSize + j) % exampleCount);
  return batch;
}

function stackedInitParameters(spec) {
  const shapes = stackedShapes(spec);
  const rng = stackedRng(spec.seed);
  const uniform = (scale) => (rng() * 2 - 1) * scale;
  const params = {};
  for (const name of stackedParamKeys(spec)) params[name] = new Float64Array(shapes[name]);
  for (const name of stackedParamKeys(spec)) {
    if (name.endsWith(".ln1g") || name.endsWith(".ln2g")) params[name].fill(1);
  }
  const drawInto = (name, scale) => {
    const array = params[name];
    for (let i = 0; i < array.length; i += 1) array[i] = uniform(scale);
  };
  const D = spec.dim, H = spec.hidden, V = spec.vocab;
  drawInto("E", 0.1);
  drawInto("P", 0.1);
  const scaleAttention = Math.sqrt(6 / (D + D));
  for (let l = 0; l < spec.layers; l += 1) {
    drawInto(`L${l}.Wq`, scaleAttention);
    drawInto(`L${l}.Wk`, scaleAttention);
    drawInto(`L${l}.Wv`, scaleAttention);
    drawInto(`L${l}.Wo`, scaleAttention);
    drawInto(`L${l}.W1`, Math.sqrt(6 / (D + H)));
    drawInto(`L${l}.W2`, Math.sqrt(6 / (H + D)));
  }
  drawInto("Wout", Math.sqrt(6 / (D + V)));
  return params;
}

function stackedParamsToPlain(spec, params) {
  const plain = {};
  for (const name of stackedParamKeys(spec)) plain[name] = Array.from(params[name]);
  return plain;
}

function stackedValuesFinite(array) {
  for (let i = 0; i < array.length; i += 1) if (!Number.isFinite(array[i])) return false;
  return true;
}

function stackedLayerNormForward(x, gamma, beta, K, D, eps) {
  const out = new Float64Array(K * D);
  const mean = new Float64Array(K);
  const inv = new Float64Array(K);
  for (let i = 0; i < K; i += 1) {
    let m = 0;
    for (let d = 0; d < D; d += 1) m += x[i * D + d];
    m /= D;
    let variance = 0;
    for (let d = 0; d < D; d += 1) {
      const c = x[i * D + d] - m;
      variance += c * c;
    }
    variance /= D;
    const iv = 1 / Math.sqrt(variance + eps);
    mean[i] = m;
    inv[i] = iv;
    for (let d = 0; d < D; d += 1) {
      out[i * D + d] = (x[i * D + d] - m) * iv * gamma[d] + beta[d];
    }
  }
  return { out, mean, inv };
}

function stackedLayerNormBackward(x, mean, inv, gamma, dy, dgamma, dbeta, K, D) {
  const dx = new Float64Array(K * D);
  const dxhat = new Float64Array(D);
  for (let i = 0; i < K; i += 1) {
    const base = i * D;
    let sumDxhat = 0;
    let sumCentered = 0;
    for (let d = 0; d < D; d += 1) {
      const c = x[base + d] - mean[i];
      const n = c * inv[i];
      dgamma[d] += dy[base + d] * n;
      dbeta[d] += dy[base + d];
      const dxh = dy[base + d] * gamma[d];
      dxhat[d] = dxh;
      sumDxhat += dxh;
      sumCentered += dxh * c;
    }
    const invStd = inv[i];
    const invStd3 = invStd * invStd * invStd;
    const dvar = -0.5 * sumCentered * invStd3;
    const varScale = 2 * dvar / D;
    const meanTerm = -invStd * sumDxhat / D;
    for (let d = 0; d < D; d += 1) {
      dx[base + d] = dxhat[d] * invStd + varScale * (x[base + d] - mean[i]) + meanTerm;
    }
  }
  return dx;
}

function stackedForward(spec, params, input) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const L = spec.layers, M = spec.heads, Hd = D / M;
  const eps = spec.normEps;
  let h = new Float64Array(K * D);
  for (let i = 0; i < K; i += 1) {
    const token = input[i];
    for (let d = 0; d < D; d += 1) {
      h[i * D + d] = params.E[token * D + d] + params.P[i * D + d];
    }
  }
  const scale = 1 / Math.sqrt(Hd);
  const layers = [];
  for (let l = 0; l < L; l += 1) {
    const Wq = params[`L${l}.Wq`], Wk = params[`L${l}.Wk`];
    const Wv = params[`L${l}.Wv`], Wo = params[`L${l}.Wo`];
    const ln1g = params[`L${l}.ln1g`], ln1b = params[`L${l}.ln1b`];
    const ln2g = params[`L${l}.ln2g`], ln2b = params[`L${l}.ln2b`];
    const W1 = params[`L${l}.W1`], b1 = params[`L${l}.b1`];
    const W2 = params[`L${l}.W2`], b2 = params[`L${l}.b2`];
    const q = new Float64Array(K * D);
    const k = new Float64Array(K * D);
    const v = new Float64Array(K * D);
    for (let i = 0; i < K; i += 1) {
      for (let d = 0; d < D; d += 1) {
        let aq = 0, ak = 0, av = 0;
        for (let e = 0; e < D; e += 1) {
          const he = h[i * D + e];
          aq += he * Wq[e * D + d];
          ak += he * Wk[e * D + d];
          av += he * Wv[e * D + d];
        }
        q[i * D + d] = aq;
        k[i * D + d] = ak;
        v[i * D + d] = av;
      }
    }
    const attn = new Float64Array(M * K * K);
    for (let hd = 0; hd < M; hd += 1) {
      const off = hd * Hd;
      for (let i = 0; i < K; i += 1) {
        const row = new Float64Array(i + 1);
        let high = -Infinity;
        for (let j = 0; j <= i; j += 1) {
          let acc = 0;
          for (let dd = 0; dd < Hd; dd += 1) {
            acc += q[i * D + off + dd] * k[j * D + off + dd];
          }
          const s = acc * scale;
          row[j] = s;
          if (s > high) high = s;
        }
        let total = 0;
        for (let j = 0; j <= i; j += 1) {
          const e = Math.exp(row[j] - high);
          row[j] = e;
          total += e;
        }
        for (let j = 0; j <= i; j += 1) attn[(hd * K + i) * K + j] = row[j] / total;
      }
    }
    const context = new Float64Array(K * D);
    for (let hd = 0; hd < M; hd += 1) {
      const off = hd * Hd;
      for (let i = 0; i < K; i += 1) {
        for (let j = 0; j <= i; j += 1) {
          const a = attn[(hd * K + i) * K + j];
          for (let dd = 0; dd < Hd; dd += 1) {
            context[i * D + off + dd] += a * v[j * D + off + dd];
          }
        }
      }
    }
    const o = new Float64Array(K * D);
    for (let i = 0; i < K; i += 1) {
      for (let d = 0; d < D; d += 1) {
        let acc = 0;
        for (let e = 0; e < D; e += 1) acc += context[i * D + e] * Wo[e * D + d];
        o[i * D + d] = acc;
      }
    }
    const residual1 = new Float64Array(K * D);
    for (let i = 0; i < K * D; i += 1) residual1[i] = h[i] + o[i];
    const ln1 = stackedLayerNormForward(residual1, ln1g, ln1b, K, D, eps);
    const hidden = new Float64Array(K * H);
    for (let i = 0; i < K; i += 1) {
      for (let hh = 0; hh < H; hh += 1) {
        let acc = b1[hh];
        for (let d = 0; d < D; d += 1) acc += ln1.out[i * D + d] * W1[d * H + hh];
        hidden[i * H + hh] = Math.tanh(acc);
      }
    }
    const ffn = new Float64Array(K * D);
    for (let i = 0; i < K; i += 1) {
      for (let d = 0; d < D; d += 1) {
        let acc = b2[d];
        for (let hh = 0; hh < H; hh += 1) acc += hidden[i * H + hh] * W2[hh * D + d];
        ffn[i * D + d] = acc;
      }
    }
    const residual2 = new Float64Array(K * D);
    for (let i = 0; i < K * D; i += 1) residual2[i] = ln1.out[i] + ffn[i];
    const ln2 = stackedLayerNormForward(residual2, ln2g, ln2b, K, D, eps);
    layers.push({ h, q, k, v, attn, context, hidden, residual1, ln1, residual2, ln2 });
    h = ln2.out;
  }
  const last = K - 1;
  const logits = new Float64Array(V);
  let maxLogit = -Infinity;
  for (let vv = 0; vv < V; vv += 1) {
    let acc = params.bout[vv];
    for (let d = 0; d < D; d += 1) acc += h[last * D + d] * params.Wout[d * V + vv];
    logits[vv] = acc;
    if (acc > maxLogit) maxLogit = acc;
  }
  const probs = new Float64Array(V);
  let denom = 0;
  for (let vv = 0; vv < V; vv += 1) {
    const e = Math.exp(logits[vv] - maxLogit);
    probs[vv] = e;
    denom += e;
  }
  for (let vv = 0; vv < V; vv += 1) probs[vv] /= denom;
  let finite = Number.isFinite(denom) && denom > 0 && stackedValuesFinite(h)
    && stackedValuesFinite(logits) && stackedValuesFinite(probs);
  if (finite) {
    for (const layer of layers) {
      if (!stackedValuesFinite(layer.q) || !stackedValuesFinite(layer.k)
        || !stackedValuesFinite(layer.v) || !stackedValuesFinite(layer.attn)
        || !stackedValuesFinite(layer.context) || !stackedValuesFinite(layer.ln1.out)
        || !stackedValuesFinite(layer.hidden) || !stackedValuesFinite(layer.ln2.out)) {
        finite = false;
        break;
      }
    }
  }
  if (!finite) return null;
  return { input, layers, finalHidden: h, logits, probs };
}

function stackedBackwardExample(spec, params, cache, example, grads, batchLen) {
  const V = spec.vocab, K = spec.window, D = spec.dim, H = spec.hidden;
  const L = spec.layers, M = spec.heads, Hd = D / M;
  const dlogits = new Float64Array(V);
  for (let vv = 0; vv < V; vv += 1) {
    dlogits[vv] = (cache.probs[vv] - (vv === example.target ? 1 : 0)) / batchLen;
  }
  const last = K - 1;
  let dhNext = new Float64Array(K * D);
  for (let d = 0; d < D; d += 1) {
    let acc = 0;
    for (let vv = 0; vv < V; vv += 1) acc += params.Wout[d * V + vv] * dlogits[vv];
    dhNext[last * D + d] = acc;
  }
  for (let vv = 0; vv < V; vv += 1) {
    grads.bout[vv] += dlogits[vv];
    for (let d = 0; d < D; d += 1) {
      grads.Wout[d * V + vv] += cache.finalHidden[last * D + d] * dlogits[vv];
    }
  }
  const scale = 1 / Math.sqrt(Hd);
  for (let l = L - 1; l >= 0; l -= 1) {
    const lay = cache.layers[l];
    const Wq = params[`L${l}.Wq`], Wk = params[`L${l}.Wk`];
    const Wv = params[`L${l}.Wv`], Wo = params[`L${l}.Wo`];
    const W1 = params[`L${l}.W1`], W2 = params[`L${l}.W2`];
    const ln1g = params[`L${l}.ln1g`], ln2g = params[`L${l}.ln2g`];
    const dres2 = stackedLayerNormBackward(
      lay.residual2, lay.ln2.mean, lay.ln2.inv, ln2g, dhNext,
      grads[`L${l}.ln2g`], grads[`L${l}.ln2b`], K, D,
    );
    const dln1 = new Float64Array(K * D);
    const dhidden = new Float64Array(H);
    for (let i = 0; i < K; i += 1) {
      const base = i * D, baseH = i * H;
      for (let d = 0; d < D; d += 1) grads[`L${l}.b2`][d] += dres2[base + d];
      for (let hh = 0; hh < H; hh += 1) {
        let acc = 0;
        for (let d = 0; d < D; d += 1) {
          const g = dres2[base + d];
          grads[`L${l}.W2`][hh * D + d] += lay.hidden[baseH + hh] * g;
          acc += W2[hh * D + d] * g;
        }
        const hval = lay.hidden[baseH + hh];
        const dz = acc * (1 - hval * hval);
        dhidden[hh] = dz;
        grads[`L${l}.b1`][hh] += dz;
      }
      for (let d = 0; d < D; d += 1) {
        let acc = 0;
        for (let hh = 0; hh < H; hh += 1) {
          const dz = dhidden[hh];
          acc += W1[d * H + hh] * dz;
          grads[`L${l}.W1`][d * H + hh] += lay.ln1.out[base + d] * dz;
        }
        dln1[base + d] = dres2[base + d] + acc;
      }
    }
    const dres1 = stackedLayerNormBackward(
      lay.residual1, lay.ln1.mean, lay.ln1.inv, ln1g, dln1,
      grads[`L${l}.ln1g`], grads[`L${l}.ln1b`], K, D,
    );
    const dcontext = new Float64Array(K * D);
    for (let i = 0; i < K; i += 1) {
      const base = i * D;
      for (let e = 0; e < D; e += 1) {
        let acc = 0;
        for (let d = 0; d < D; d += 1) {
          const g = dres1[base + d];
          grads[`L${l}.Wo`][e * D + d] += lay.context[base + e] * g;
          acc += Wo[e * D + d] * g;
        }
        dcontext[base + e] = acc;
      }
    }
    const da = new Float64Array(M * K * K);
    const dv = new Float64Array(K * D);
    for (let hd = 0; hd < M; hd += 1) {
      const off = hd * Hd;
      for (let i = 0; i < K; i += 1) {
        for (let j = 0; j <= i; j += 1) {
          let acc = 0;
          for (let dd = 0; dd < Hd; dd += 1) {
            acc += dcontext[i * D + off + dd] * lay.v[j * D + off + dd];
          }
          da[(hd * K + i) * K + j] = acc;
        }
      }
      for (let i = 0; i < K; i += 1) {
        for (let j = 0; j <= i; j += 1) {
          const a = lay.attn[(hd * K + i) * K + j];
          for (let dd = 0; dd < Hd; dd += 1) {
            dv[j * D + off + dd] += a * dcontext[i * D + off + dd];
          }
        }
      }
    }
    const dq = new Float64Array(K * D);
    const dk = new Float64Array(K * D);
    for (let hd = 0; hd < M; hd += 1) {
      const off = hd * Hd;
      for (let i = 0; i < K; i += 1) {
        let dot = 0;
        for (let j = 0; j <= i; j += 1) {
          dot += lay.attn[(hd * K + i) * K + j] * da[(hd * K + i) * K + j];
        }
        for (let j = 0; j <= i; j += 1) {
          const a = lay.attn[(hd * K + i) * K + j];
          const ds = a * (da[(hd * K + i) * K + j] - dot) * scale;
          for (let dd = 0; dd < Hd; dd += 1) {
            dq[i * D + off + dd] += ds * lay.k[j * D + off + dd];
            dk[j * D + off + dd] += ds * lay.q[i * D + off + dd];
          }
        }
      }
    }
    const dhIn = new Float64Array(dres1);
    for (let i = 0; i < K; i += 1) {
      const base = i * D;
      for (let e = 0; e < D; e += 1) {
        const he = lay.h[base + e];
        let aq = 0, ak = 0, av = 0;
        for (let d = 0; d < D; d += 1) {
          const gq = dq[base + d], gk = dk[base + d], gv = dv[base + d];
          grads[`L${l}.Wq`][e * D + d] += he * gq;
          aq += Wq[e * D + d] * gq;
          grads[`L${l}.Wk`][e * D + d] += he * gk;
          ak += Wk[e * D + d] * gk;
          grads[`L${l}.Wv`][e * D + d] += he * gv;
          av += Wv[e * D + d] * gv;
        }
        let acc = dhIn[base + e];
        acc += aq;
        acc += ak;
        acc += av;
        dhIn[base + e] = acc;
      }
    }
    dhNext = dhIn;
  }
  for (let i = 0; i < K; i += 1) {
    const token = example.input[i];
    for (let d = 0; d < D; d += 1) {
      const g = dhNext[i * D + d];
      grads.E[token * D + d] += g;
      grads.P[i * D + d] += g;
    }
  }
}

function stackedDatasetRoot(examples) {
  const leaves = [];
  for (let i = 0; i < examples.length; i += 1) {
    leaves.push(stackedLeaf("example", {
      index: i,
      input: examples[i].input,
      target: examples[i].target,
    }));
  }
  return stackedMerkleRoot(leaves);
}

function stackedPlanRootFor(spec, examples, initParamRoot) {
  return sha256HexSync(
    "rarext.stacked.train.plan.v1\n" + stackedCanonicalJson({
      spec,
      datasetRoot: stackedDatasetRoot(examples),
      initParamRoot,
    }),
  );
}

function stackedTraceRoot(proof) {
  const leaves = [
    stackedLeaf("plan", { planRoot: proof.planRoot }),
    stackedLeaf("spec", proof.spec),
    stackedLeaf("dataset", {
      root: proof.dataset.root,
      count: proof.dataset.examples.length,
    }),
    stackedLeaf("init", { paramRoot: proof.init.paramRoot }),
    stackedLeaf("compute", proof.compute),
  ];
  for (const step of proof.steps) {
    leaves.push(stackedLeaf("step", {
      index: step.index,
      batch: step.batch,
      loss: step.loss,
      gradNorm: step.gradNorm,
      forwardRoot: step.forwardRoot,
      gradRoot: step.gradRoot,
      updateRoot: step.updateRoot,
      optimizerRoot: step.optimizerRoot,
      paramRoot: step.paramRoot,
    }));
  }
  leaves.push(stackedLeaf("final", { paramRoot: proof.final.paramRoot }));
  return stackedMerkleRoot(leaves);
}

function stackedTrainingComputeProof(specInput, examplesInput) {
  try {
    if (!stackedSpecValid(specInput)) return null;
    if (!stackedExamplesValid(examplesInput, specInput)) return null;
    const spec = stackedCopySpec(specInput);
    const examples = stackedCopyExamples(examplesInput);
    const shapes = stackedShapes(spec);
    const opt = spec.optimizer;
    const paramCount = stackedParamCount(spec);
    const keys = stackedParamKeys(spec);
    const datasetRoot = stackedDatasetRoot(examples);
    const params = stackedInitParameters(spec);
    const initPlain = stackedParamsToPlain(spec, params);
    const initParamRoot = stackedTensorsRootFor(spec, "param", params);
    const planRoot = stackedPlanRootFor(spec, examples, initParamRoot);
    const m = {};
    const v = {};
    for (const name of keys) {
      m[name] = new Float64Array(shapes[name]);
      v[name] = new Float64Array(shapes[name]);
    }
    const steps = [];
    let examplesProcessed = 0;
    for (let t = 0; t < spec.steps; t += 1) {
      const batch = stackedBatchAt(t, spec.batchSize, examples.length);
      const forward = [];
      const rows = [];
      let lossSum = 0;
      for (let j = 0; j < batch.length; j += 1) {
        const exampleIndex = batch[j];
        const example = examples[exampleIndex];
        const row = stackedForward(spec, params, example.input);
        if (!row) return null;
        const targetProb = row.probs[example.target];
        if (!(targetProb > 0)) return null;
        const loss = -Math.log(targetProb);
        if (!Number.isFinite(loss)) return null;
        lossSum += loss;
        rows.push(row);
        forward.push({
          example: exampleIndex,
          layers: row.layers.map((layer) => ({
            attn: stackedVectorDigest("attn", layer.attn),
            context: stackedVectorDigest("context", layer.context),
            hidden: stackedVectorDigest("hidden", layer.hidden),
            out: stackedVectorDigest("out", layer.ln2.out),
          })),
          logits: stackedVectorDigest("logits", row.logits),
          loss,
          probs: stackedVectorDigest("probs", row.probs),
        });
      }
      const loss = lossSum / batch.length;
      if (!Number.isFinite(loss)) return null;
      const grads = {};
      const updates = {};
      for (const name of keys) {
        grads[name] = new Float64Array(shapes[name]);
        updates[name] = new Float64Array(shapes[name]);
      }
      for (let j = 0; j < batch.length; j += 1) {
        stackedBackwardExample(spec, params, rows[j], examples[batch[j]], grads, batch.length);
      }
      let gradSq = 0;
      for (const name of keys) {
        const g = grads[name];
        for (let i = 0; i < g.length; i += 1) gradSq += g[i] * g[i];
      }
      const gradNorm = Math.sqrt(gradSq);
      if (!Number.isFinite(gradNorm)) return null;
      const clipScale = gradNorm > opt.clipNorm ? opt.clipNorm / gradNorm : 1;
      const b1Pow = Math.pow(opt.beta1, t + 1);
      const b2Pow = Math.pow(opt.beta2, t + 1);
      for (const name of keys) {
        const g = grads[name];
        const mm = m[name];
        const vv = v[name];
        const p = params[name];
        const u = updates[name];
        for (let i = 0; i < p.length; i += 1) {
          const gi = g[i] * clipScale;
          mm[i] = opt.beta1 * mm[i] + (1 - opt.beta1) * gi;
          vv[i] = opt.beta2 * vv[i] + (1 - opt.beta2) * gi * gi;
          const mhat = mm[i] / (1 - b1Pow);
          const vhat = vv[i] / (1 - b2Pow);
          const old = p[i];
          const next = old - opt.lr * (mhat / (Math.sqrt(vhat) + opt.eps))
            - opt.lr * opt.weightDecay * old;
          if (!Number.isFinite(next)) return null;
          p[i] = next;
          u[i] = next - old;
        }
      }
      const gradRoot = stackedTensorsRootFor(spec, "grad", grads);
      const updateRoot = stackedTensorsRootFor(spec, "update", updates);
      const paramRoot = stackedTensorsRootFor(spec, "param", params);
      const optimizerRoot = stackedOptimizerRootFor(spec, m, v);
      const forwardRoot = stackedMerkleRoot(forward.map((entry, j) => {
        const layerLeaves = entry.layers.map((layer, li) => stackedLeaf("layer", {
          layer: li,
          attn: layer.attn,
          context: layer.context,
          hidden: layer.hidden,
          out: layer.out,
        }));
        return stackedLeaf("forward", {
          position: j,
          example: entry.example,
          layers: layerLeaves,
          logits: entry.logits,
          loss: entry.loss,
          probs: entry.probs,
        });
      }));
      steps.push({
        batch,
        forward,
        forwardRoot,
        gradNorm,
        gradRoot,
        index: t,
        loss,
        optimizerRoot,
        paramRoot,
        updateRoot,
      });
      examplesProcessed += batch.length;
    }
    const finalPlain = stackedParamsToPlain(spec, params);
    const finalParamRoot = stackedTensorsRootFor(spec, "param", params);
    const forwardMacsPerExample = stackedForwardMacsPerExample(spec);
    const forwardMacs = examplesProcessed * forwardMacsPerExample;
    const backwardMacs = examplesProcessed * 2 * forwardMacsPerExample;
    const compute = {
      backwardMacs,
      examplesProcessed,
      forwardMacs,
      optimizerUpdates: spec.steps * paramCount,
      parameters: paramCount,
      steps: spec.steps,
      totalMacs: forwardMacs + backwardMacs,
    };
    const proof = {
      compute,
      dataset: { examples, root: datasetRoot },
      final: { parameters: finalPlain, paramRoot: finalParamRoot },
      init: { parameters: initPlain, paramRoot: initParamRoot },
      planRoot,
      shape: STACKED_SHAPE,
      spec,
      steps,
      traceRoot: "",
    };
    proof.traceRoot = stackedTraceRoot(proof);
    return { proof };
  } catch {
    return null;
  }
}

/** Pre-commitment root for a stacked transformer training plan: spec, dataset and seeded init. */
function stackedTransformerTrainingPlanRoot(specInput, examplesInput) {
  try {
    if (!stackedSpecValid(specInput)) return null;
    if (!stackedExamplesValid(examplesInput, specInput)) return null;
    const spec = stackedCopySpec(specInput);
    const examples = stackedCopyExamples(examplesInput);
    const params = stackedInitParameters(spec);
    return stackedPlanRootFor(spec, examples, stackedTensorsRootFor(spec, "param", params));
  } catch {
    return null;
  }
}

/** Issue a verifier-backed certificate for one deterministic stacked transformer training run. */
function certifiedStackedTransformerTrainingRun(specInput, examplesInput) {
  const result = stackedTrainingComputeProof(specInput, examplesInput);
  if (!result) return null;
  return { proof: result.proof };
}

/** Verify a stacked transformer certificate by recomputing every step and
 *  requiring byte-identical canonical JSON. */
function verifyStackedTransformerTrainingCertificate(cert) {
  try {
    if (!exactObjectKeys(cert, ["proof"])) return false;
    const proof = cert.proof;
    if (!proof || typeof proof !== "object" || Array.isArray(proof)) return false;
    if (proof.shape !== STACKED_SHAPE) return false;
    if (!proof.dataset || typeof proof.dataset !== "object") return false;
    const recomputed = stackedTrainingComputeProof(proof.spec, proof.dataset.examples);
    if (!recomputed) return false;
    return stackedCanonicalJson(recomputed.proof) === stackedCanonicalJson(proof);
  } catch {
    return false;
  }
}

/** Predict the next token with a trained stacked transformer parameter set. */
function stackedTransformerTrainingModelPredict(spec, parameters, input) {
  try {
    if (!stackedSpecValid(spec)) return null;
    if (!Array.isArray(input) || input.length !== spec.window) return null;
    for (const token of input) {
      if (!Number.isSafeInteger(token) || token < 0 || token >= spec.vocab) return null;
    }
    if (!exactObjectKeys(parameters, stackedParamKeys(spec))) return null;
    const shapes = stackedShapes(spec);
    const params = {};
    for (const name of stackedParamKeys(spec)) {
      const values = parameters[name];
      if (!Array.isArray(values) || values.length !== shapes[name]) return null;
      for (const value of values) {
        if (typeof value !== "number" || !Number.isFinite(value)) return null;
      }
      params[name] = Float64Array.from(values);
    }
    const row = stackedForward(spec, params, input);
    if (!row) return null;
    let best = 0;
    for (let vv = 1; vv < spec.vocab; vv += 1) {
      if (row.logits[vv] > row.logits[best]) best = vv;
    }
    return best;
  } catch {
    return null;
  }
}

export {
  ENTANGLED_DIGESTS,
  loadEntangledModel,
  answerWith,
  answerExact,
  certifiedAnswer,
  certifiedMultiHop,
  certifiedExtended,
  certifiedLogic,
  certifiedLinear,
  certifiedFormal2,
  certifiedOpenEnded,
  certifiedLongContext,
  certifiedProseContext,
  certifiedMultiReport,
  certifiedLatentStep,
  certifiedGlassboxRun,
  glassboxModelManifest,
  verifyGlassboxCertificate,
  certifiedTrainingRun,
  trainingPlanRoot,
  verifyTrainingCertificate,
  trainingModelPredict,
  certifiedTransformerTrainingRun,
  transformerTrainingPlanRoot,
  verifyTransformerTrainingCertificate,
  transformerTrainingModelPredict,
  certifiedStackedTransformerTrainingRun,
  stackedTransformerTrainingPlanRoot,
  verifyStackedTransformerTrainingCertificate,
  stackedTransformerTrainingModelPredict,
  certifiedImageAnswer,
  verifyProof,
  verifyCertificate,
  verifyMultiHopCertificate,
  verifyExtendedCertificate,
  verifyLogicCertificate,
  verifyLinearCertificate,
  verifyFormal2Certificate,
  recomputeFormal2,
  verifyOpenEndedCertificate,
  verifyLongContextCertificate,
  verifyProseContextCertificate,
  verifyMultiReportCertificate,
  verifyLatentStepCertificate,
  verifyImageCertificate,
  certifiedPixelAnswer,
  verifyPixelCertificate,
  decodePng,
  pixelCensus,
  pixelQuestionParams,
  computePixelAnswer,
  PIXEL_COLORS,
  OPEN_ENDED_FAMILIES,
  openEndedQuestionParams,
  computeOpenEndedAnswer,
  openEndedForm,
  evaluateOpenEndedForm,
  parseLinear,
  LONG_CONTEXT_FAMILIES,
  longContextQuestionParams,
  parseLongContextDocument,
  computeLongContextAnswer,
  PROSE_CONTEXT_FAMILIES,
  proseContextQuestionParams,
  parseProseContextDocument,
  computeProseContextAnswer,
  MULTI_REPORT_FAMILIES,
  parseMultiReportPrompt,
  computeMultiReportAnswer,
  LATENT_STEP_FAMILIES,
  parseLatentStepPrompt,
  computeLatentStepAnswer,
  encodeLedgerCode,
  decodeLedgerCode,
  verifyLedgerCode,
  proofParams,
  parseLedger,
  skillSelfTest,
  SKILL_PROMPTS,
  sha256Hex,
  sha256HexSync,
  canonicalRows,
  HRR_DIM,
  hrrRandom,
  hrrBind,
  hrrUnbind,
  hrrSim,
  hrrCleanup,
  hrrCleanupConfident,
  hrrEncodeTable,
  hrrSelfTest,
  hrrHashVector,
  hrrEncodeDifferences,
  hrrDifferenceSelfTest,
};
