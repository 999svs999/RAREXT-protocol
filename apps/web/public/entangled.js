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

function sha256HexSync(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const len = bytes.length;
  const padded = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(padded);
  buf.set(bytes);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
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
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, "0")).join("");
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
  let m = /^(?:what is|what's) the (?:average|mean) after\s+(\d+(?:\.\d+)?)\s*%\s*off\?*$/i.exec(q);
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
function inflateRaw(src) {
  let pos = 0;
  let bitBuf = 0;
  let bitCnt = 0;
  let out = new Uint8Array(4096);
  let outLen = 0;

  const grow = (n) => {
    if (outLen + n <= out.length) return;
    let cap = out.length || 4096;
    while (cap < outLen + n) cap *= 2;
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
            let repeat = 3 + bits(2);
            while (repeat-- > 0 && i < lengths.length) { lengths[i] = prev; i += 1; }
          } else if (sym === 17) {
            let repeat = 3 + bits(3);
            while (repeat-- > 0 && i < lengths.length) { lengths[i] = 0; i += 1; }
          } else {
            let repeat = 11 + bits(7);
            while (repeat-- > 0 && i < lengths.length) { lengths[i] = 0; i += 1; }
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

  return out.subarray(0, outLen);
}

/** Inflate a zlib stream (RFC 1950), checking its Adler-32. */
function inflateZlib(src) {
  if (!src || src.length < 6) return null;
  const cmf = src[0], flg = src[1];
  if ((cmf & 0x0f) !== 8) return null;
  if (((cmf << 8) | flg) % 31 !== 0) return null;
  if (flg & 0x20) return null; // a preset dictionary: refused, not guessed
  let raw;
  try { raw = inflateRaw(src.subarray(2, src.length - 4)); } catch { return null; }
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
  let sawIhdr = false;
  const idat = [];
  let palette = null;
  let trns = null;

  let at = 8;
  while (at + 8 <= bytes.length) {
    const len = (bytes[at] << 24 | bytes[at + 1] << 16 | bytes[at + 2] << 8 | bytes[at + 3]) >>> 0;
    const type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    const dataAt = at + 8;
    if (dataAt + len > bytes.length) return null;
    const data = bytes.subarray(dataAt, dataAt + len);
    if (type === "IHDR") {
      if (len !== 13) return null;
      width = (data[0] << 24 | data[1] << 16 | data[2] << 8 | data[3]) >>> 0;
      height = (data[4] << 24 | data[5] << 16 | data[6] << 8 | data[7]) >>> 0;
      depth = data[8]; colorType = data[9];
      if (data[10] !== 0) return null; // compression method
      if (data[11] !== 0) return null; // filter method
      interlace = data[12];
      sawIhdr = true;
    } else if (type === "PLTE") {
      palette = data.slice();
    } else if (type === "tRNS") {
      trns = data.slice();
    } else if (type === "IDAT") {
      for (let i = 0; i < len; i += 1) idat.push(data[i]);
    } else if (type === "IEND") {
      break;
    }
    at = dataAt + len + 4; // the CRC follows the data
  }
  if (!sawIhdr || !width || !height) return null;
  if (interlace !== 0) return null;     // Adam7: refused, not guessed
  if (depth !== 8) return null;         // 8 bits per sample only
  if (!idat.length) return null;

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) return null;
  if (colorType === 3 && !palette) return null;

  const raw = inflateZlib(Uint8Array.from(idat));
  if (!raw) return null;

  const stride = width * channels;
  if (raw.length < height * (stride + 1)) return null;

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
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i += 1, p += 4) {
    const o = i * channels;
    let r = 0, g = 0, b = 0, a = 255;
    if (colorType === 0) {
      r = g = b = lines[o];
      if (trns && trns.length >= 2 && lines[o] === (trns[0] << 8 | trns[1])) a = 0;
    } else if (colorType === 2) {
      r = lines[o]; g = lines[o + 1]; b = lines[o + 2];
      if (trns && trns.length >= 6) {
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
function certifiedPixelAnswer(pngBytes, question) {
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

/** Verify a pixel certificate against the image bytes it claims to answer. */
function verifyPixelCertificate(pngBytes, question, cert) {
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
//
// Soundness AND completeness are both decidable here: the solution set is a
// finite set over a declared interval, and the verifier RE-ENUMERATES it from
// the operands rather than trusting the certificate.

const LINEAR_MAX_SPAN = 20000;
const QUAD_MAX_COEF = 1000;
const QUAD_MAX_CONST = 1000000;
const MOD_MAX = 1000000;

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
  if (!["linear", "quadratic", "modular"].includes(proof.kind)) return false;
  if (!Array.isArray(proof.solutions) || !proof.solutions.every(Number.isInteger)) return false;
  if (JSON.stringify([...proof.solutions].sort((x, y) => x - y)) !== JSON.stringify(proof.solutions)) return false;
  // The operands the shape names, and only those: a quadratic's coefficients
  // inside a linear proof (or the other way round) are a REFUSAL, not a
  // re-read under another shape.
  const all = ["a", "b", "c", "qa", "qb", "qc", "mod", "rem"];
  const wanted = proof.kind === "linear" ? ["a", "b", "c"]
    : proof.kind === "quadratic" ? ["qa", "qb", "qc"]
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
  return params.mod === proof.mod && params.rem === proof.rem;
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
      // a proper name must be capitalized in the ORIGINAL text
      if (type === "name" && !/^[A-Z]/.test(raw2)) coherent = false;
      // a slot that appears twice must carry the SAME value both times —
      // "there are 47 apples … how many oranges are left?" is not this shape
      if (Object.prototype.hasOwnProperty.call(params, name) && params[name] !== value) coherent = false;
      params[name] = value;
    });
    if (!coherent) continue;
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

/** Exact integer division — a non-exact quotient has no exact answer. */
function openEndedExactDivide(numerator, denominator) {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || denominator === 0) return null;
  if (numerator % denominator !== 0) return null;
  return numerator / denominator;
}

/**
 * The answer, computed from the parameters with exact integer arithmetic.
 *
 * @returns {string|null} the bare value, or null when the question has no
 *   single exact answer inside this fragment
 */
function computeOpenEndedAnswer(kind, params) {
  switch (kind) {
    case "rate-time-distance": return String(params.v * params.t);
    case "unit-cost-total": return String(params.p * params.n);
    case "take-away": return String(params.n - params.k);
    case "percent-of": {
      const value = openEndedExactDivide(params.p * params.n, 100);
      return value === null ? null : String(value);
    }
    case "average-of-three": {
      const value = openEndedExactDivide(params.a + params.b + params.c, 3);
      return value === null ? null : String(value);
    }
    case "difference-of-possessions": return String(params.n - params.m);
    case "discount-price": {
      const value = openEndedExactDivide(params.p * (100 - params.d), 100);
      return value === null ? null : String(value);
    }
    case "two-step-boxes": return String(params.b * params.c - params.g);
    case "arithmetic-sequence": {
      const diff = params.b - params.a;
      // the four terms must really be an arithmetic sequence
      if (params.c - params.b !== diff || params.e - params.c !== diff) return null;
      return String(params.a + (params.k - 1) * diff);
    }
    case "equal-share-remainder": {
      const each = Math.floor(params.n / params.m);
      return String(params.n - params.m * each);
    }
    case "unit-rate": {
      const value = openEndedExactDivide(params.p * params.k, params.n);
      return value === null ? null : String(value);
    }
    case "change-from-cash": return String(params.cash - (params.n * params.p + params.m * params.q));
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
    return Number(text.slice(start, at));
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
      left = op === "+" ? left + right : left - right;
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
      if (op === "*") left = left * right;
      else {
        if (right === 0) return null;
        if (left % right !== 0) return null; // an inexact division has no exact answer
        left = left / right;
      }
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
      return inner === null ? null : -inner;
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
  certifiedOpenEnded,
  certifiedImageAnswer,
  verifyProof,
  verifyCertificate,
  verifyMultiHopCertificate,
  verifyExtendedCertificate,
  verifyLogicCertificate,
  verifyLinearCertificate,
  verifyOpenEndedCertificate,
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
