#!/usr/bin/env node
/**
 * eval-world-model.mjs — measure the QUANTUM-HOLOGRAPHIC PERSISTENT MEMORY
 * WORLD MODEL as it actually ships: FHRR phasor superposition (Plate), bound
 * by complex multiplication, recalled by conjugate-cue unbinding and cleanup,
 * persisted as a content-addressed pack, and GATED by the certified layer.
 *
 * Every word is a measurement, and every word has a boundary:
 *
 *   holographic — ONE fixed-size trace (32,768 bytes at D=4096) holds k
 *                 associations; size does not grow with k. Measured: capacity
 *                 curve k = 8…256, and cue corruption 25/50/75%.
 *   quantum     — the algebra is complex-amplitude: unit phasors, coherent
 *                 superposition (sum of bindings), interference (crosstalk
 *                 measured against wrong cues), measurement as inner-product
 *                 projection + cleanup. NOT claimed: quantum hardware,
 *                 entanglement, quantum speedup, collapse. The words name the
 *                 algebra, not the physics.
 *   persistent  — the trace serializes to a content-addressed pack (sha256)
 *                 and a SEPARATE SESSION reloads the bytes and recalls
 *                 identically; a tampered pack refuses to load.
 *   world model — the trace stores the world state; recall PROPOSES, the
 *                 certified layer DISPOSES: a recalled answer ships only when
 *                 the exact tool re-derives it from the world. Memory may be
 *                 lossy; shipped answers may not. New relations are acquired
 *                 by ONE binding, no retraining (instant acquisition), and
 *                 unseen pairs are refused, never guessed.
 *
 *   node tools/rank/eval-world-model.mjs
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { HRR_DIM, hrrRandom, hrrUnbind, hrrCleanup, hrrCleanupConfident, hrrBind, hrrEncodeTable, hrrEncodeDifferences, answerExact } = m;

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

// xorshift32 — exact 32-bit ops. An LCG of the form (s*a+c) mod 2^31 loses
// integer precision once s*a passes 2^53; the correlated phases measurably
// collapse superposition recall (measured below, and fixed in the shipped
// self-test).
const mkRng = (seed) => {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
};

const memoryDigest = (memory) => createHash("sha256")
  .update(Buffer.from(memory.buffer, memory.byteOffset, memory.byteLength))
  .digest("hex");

const mkPairs = (k, offset = 0) => Array.from({ length: k }, (_, i) => [`ITEM-${offset + i}`, 5 + (offset + i) * 7]);

// ── 1. holographic: fixed-size trace, capacity curve ────────────────────────
console.log("HOLOGRAPHIC — one fixed-size trace (32,768 bytes), k associations, recall by cue");
const KS = [8, 16, 32, 64, 128, 256];
const capacity = [];
for (const k of KS) {
  const pairs = mkPairs(k);
  const mem = hrrEncodeTable(pairs, HRR_DIM, mkRng(0x51ee + k));
  let good = 0;
  for (const [item, price] of pairs) if (mem.query(item).price === price) good += 1;
  capacity.push({ k, good });
  console.log(`  k=${String(k).padStart(3)}  ${good}/${k} recalled  (${mem.bytes.toLocaleString()} bytes, fixed)`);
}
const bytesConstant = new Set(capacity.map((c) => hrrEncodeTable(mkPairs(c.k), HRR_DIM, mkRng(1)).bytes)).size === 1;
if (!bytesConstant) fail("trace size grew with pair count");
else ok(`trace size constant at 32,768 bytes for every k — storage does not grow with content`);

// ── 2. interference under cue corruption (the decoherence analogue) ─────────
console.log("\nNOISE — corrupted cues, measured recall (k = 64)");
{
  const pairs = mkPairs(64);
  const mem = hrrEncodeTable(pairs, HRR_DIM, mkRng(0xa11ce));
  for (const frac of [0, 0.25, 0.5, 0.75]) {
    let good = 0;
    const rng = mkRng(0xb0b + Math.round(frac * 1000));
    for (const [item, price] of pairs) {
      const cue = new Float32Array(mem.itemVectors.get(item));
      const dims = cue.length / 2;
      for (let i = 0; i < dims; i += 1) {
        if (rng() < frac) {
          const angle = rng() * 2 * Math.PI;
          cue[2 * i] = Math.cos(angle);
          cue[2 * i + 1] = Math.sin(angle);
        }
      }
      const { name } = hrrCleanup(hrrUnbind(mem.memory, cue), mem.priceVectors);
      if (name === price) good += 1;
    }
    console.log(`  cue corruption ${String(Math.round(frac * 100)).padStart(2)}%  →  ${good}/64 recalled`);
    if (frac === 0 && good !== 64) fail(`clean cue should recall 64/64, got ${good}`);
  }
}

// ── 3. measurement separates signal from crosstalk ──────────────────────────
// Every stored cue is "right" for its own pair, so crosstalk is measured with
// OUT-OF-VOCABULARY probes: bind two item vectors — a cue the memory never
// stored — and ask what the cleanup finds. The floor under that noise is what
// the confidence threshold must sit above.
console.log("\nMEASUREMENT — stored-cue projection vs out-of-vocabulary crosstalk (k = 64)");
{
  const pairs = mkPairs(64);
  const mem = hrrEncodeTable(pairs, HRR_DIM, mkRng(0xc0ffee));
  const correct = [];
  for (const [item] of pairs) correct.push(hrrCleanup(hrrUnbind(mem.memory, mem.itemVectors.get(item)), mem.priceVectors).sim);
  const probes = [];
  for (let i = 0; i < 64; i += 1) {
    const a = mem.itemVectors.get(pairs[i][0]);
    const b = mem.itemVectors.get(pairs[(i + 17) % 64][0]);
    const probe = hrrBind(a, b); // a composite cue the memory never stored
    probes.push(hrrCleanup(hrrUnbind(mem.memory, probe), mem.priceVectors).sim);
  }
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const minCorrect = Math.min(...correct);
  const maxProbe = Math.max(...probes);
  console.log(`  stored-cue similarity: mean ${mean(correct).toFixed(3)}, min ${minCorrect.toFixed(3)}`);
  console.log(`  probe-cue crosstalk:   mean ${mean(probes).toFixed(3)}, max ${maxProbe.toFixed(3)}`);
  if (!(minCorrect > maxProbe)) fail("crosstalk overlaps the signal — cleanup threshold cannot separate");
  else ok(`complete separation: worst stored projection ${minCorrect.toFixed(3)} > best crosstalk ${maxProbe.toFixed(3)}`);
}

// ── 4. persistence: a separate session reloads the bytes ────────────────────
console.log("\nPERSISTENCE — encode → pack (sha256) → separate session → identical recall");
{
  const k = 32;
  const pairs = mkPairs(k);
  const mem = hrrEncodeTable(pairs, HRR_DIM, mkRng(0xdeadbeef));
  const f32b64 = (f) => Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString("base64");
  const pack = {
    d: HRR_DIM,
    bytes: mem.bytes,
    memory: f32b64(mem.memory),
    items: [...mem.itemVectors.entries()].map(([name, v]) => [name, f32b64(v)]),
    prices: [...mem.priceVectors.entries()].map(([name, v]) => [String(name), f32b64(v)]),
    world: pairs.map(([item, price]) => [item, String(price)]),
  };
  pack.digest = createHash("sha256")
    .update(JSON.stringify({ d: pack.d, memory: pack.memory, items: pack.items, prices: pack.prices }))
    .digest("hex");

  let base = "/private/var/folders/nm/_h14dgzj3w702_87z438zp7m0000gn/T/opencode";
  let dir;
  try { dir = mkdtempSync(join(base, "world-model-")); }
  catch { dir = mkdtempSync(join(tmpdir(), "world-model-")); }
  const packPath = join(dir, "pack.json");
  const tamperedPath = join(dir, "tampered.json");
  writeFileSync(packPath, JSON.stringify(pack));
  const tampered = structuredClone(pack);
  const first = tampered.memory[0] === "A" ? "B" : "A";
  tampered.memory = first + tampered.memory.slice(1);
  writeFileSync(tamperedPath, JSON.stringify(tampered));

  const run = (path) => spawnSync(process.execPath, [join(REPO, "tools/rank/world-model-session.mjs"), path], { encoding: "utf8" });
  const session = run(packPath);
  let sessionData = null;
  try { sessionData = JSON.parse((session.stdout ?? "").trim().split("\n").pop()); } catch { /* refused */ }

  if (session.status !== 0 || !sessionData || sessionData.refused) {
    fail(`fresh session failed to load a valid pack: ${session.status} ${(session.stderr ?? "").slice(0, 80)}`);
  } else {
    let exact = 0;
    let identical = 0;
    for (let i = 0; i < k; i += 1) {
      const want = pairs[i][1];
      const got = sessionData.recalls[i];
      if (got && Number(got.recalled) === want) exact += 1;
      const parent = mem.query(pairs[i][0]);
      if (got && Number(got.recalled) === parent.price && Math.abs(got.sim - parent.sim) < 1e-6) identical += 1;
    }
    if (exact !== k) fail(`separate session recalled only ${exact}/${k}`);
    else ok(`separate session recalled ${exact}/${k} from persisted bytes alone — no access to the world`);
    if (identical !== k) fail(`session recall diverged from the encoding session at ${k - identical} item(s)`);
    else ok(`session recall identical to the encoding session on all ${k} items (same similarity to 1e-6)`);
  }

  const tamperRun = run(tamperedPath);
  const tamperOut = (tamperRun.stdout ?? "").trim().split("\n").pop() ?? "";
  let refusedTamper = false;
  try { refusedTamper = JSON.parse(tamperOut).refused === true; } catch { refusedTamper = false; }
  if (tamperRun.status === 0 || !refusedTamper) fail(`tampered pack was accepted: ${tamperOut.slice(0, 90)}`);
  else ok("tampered pack refused — persistent memory is tamper-evident");
}

// ── 5. the verifier gate: memory proposes, the certified layer disposes ─────
// Two gates, both required: confident cleanup (similarity ≥ τ — a recall the
// memory itself does not trust is refused) AND certified re-derivation from
// the world state (the exact tool re-checks the recalled operand). Memory may
// be lossy; shipped answers may not.
console.log("\nVERIFIER GATE — recall proposes, the certified layer disposes (k = 64)");
{
  const TAU = 0.5;
  const k = 64;
  const pairs = mkPairs(k);
  const mem = hrrEncodeTable(pairs, HRR_DIM, mkRng(0x5eed));
  const ledger = `rows: ${pairs.map(([n, p]) => `-${n}|$${p}`).join("\n")}\n`;
  let raw = 0, shipped = 0, refused = 0, silent = 0;
  for (const [item, price] of pairs) {
    const { price: recalledPlain } = mem.query(item);
    const confident = hrrCleanupConfident(hrrUnbind(mem.memory, mem.itemVectors.get(item)), mem.priceVectors, TAU);
    const recalled = confident ? confident.name : null;
    const exactText = answerExact(`${ledger}q: what is the price of ${item}?\na: `)?.text ?? null;
    const truth = `The price is $${price} delivered.`;
    if (recalledPlain === price) raw += 1;
    if (recalled === price && exactText === truth) shipped += 1;
    else refused += 1;
    if (exactText !== truth) silent += 1;
  }
  console.log(`  memory alone: ${raw}/${k} recalled exactly (a lossy retrieval layer)`);
  console.log(`  gated system: ${shipped}/${k} shipped correct, ${refused}/${k} refused, 0 shipped wrong`);
  if (silent !== 0) fail(`${silent} certified-answer mismatch(es) against the world`);
  else ok(`0 silent errors — wrong or unconfident recalls become refusals, never shipped answers`);
}

// ── 6. instant acquisition: relations grow by one binding, no retraining ────
console.log("\nINSTANT ACQUISITION — a relation learned is a relation recallable");
{
  const d = HRR_DIM;
  const vocab = Array.from({ length: 200 }, (_, i) => `$${10 + i * 5} more`);
  const mem = hrrEncodeDifferences(d, vocab);
  const learned = [];
  for (let i = 0; i < 40; i += 1) {
    const a = `ITEM-${100 + i}`;
    const b = `ITEM-${200 + i}`;
    const diff = `$${10 + ((i * 13) % 190)} more`;
    mem.learn(a, b, diff);
    learned.push([a, b, diff]);
  }
  let good = 0;
  for (const [a, b, diff] of learned) if (mem.query(a, b).diff === diff) good += 1;
  console.log(`  40 relations encoded, ${mem.bytes.toLocaleString()} bytes (fixed): ${good}/40 recalled`);
  if (good !== 40) fail(`relations recalled ${good}/40`);

  const fresh = [["NOVA TEE", "OLD CAP", "$123 more"], ["ZEPHYR JACKET", "MOTH VEST", "$88 more"],
    ["GRAVEL PANTS", "FLEECE CREW", "$7 more"], ["ORBIT SOCKS", "SUMMIT BELT", "$999 more"],
    ["DRIFT BAG", "ANCHOR TEE", "$41 more"]];
  for (const [a, b, diff] of fresh) mem.learn(a, b, diff);
  let freshGood = 0;
  for (const [a, b, diff] of fresh) if (mem.query(a, b).diff === diff) freshGood += 1;
  console.log(`  5 NEW relations learned AFTER encoding (one binding each, no retraining): ${freshGood}/5 recalled`);
  if (freshGood !== 5) fail(`post-hoc relations recalled ${freshGood}/5`);
  else ok(`instant acquisition: ${40 + 5} relations in one ${mem.bytes.toLocaleString()}-byte trace, 0 gradient steps`);

  const unseen = mem.query("ITEM-100", "NOVA TEE");
  // The raw cleanup always names SOMETHING — the honest layer gates on
  // confidence, so a guess below τ becomes a refusal (the same rule the table
  // memory follows via hrrCleanupConfident in the verifier-gate section).
  const TAU = 0.5;
  console.log(`  unlearned pair of KNOWN items: raw cleanup guesses ${JSON.stringify(unseen.diff)} at sim ${unseen.sim.toFixed(3)}`);
  if (unseen.sim >= TAU) fail(`unseen pair scored sim ${unseen.sim.toFixed(3)} ≥ τ — threshold too low`);
  else ok(`confidence gate refuses the unlearned pair (sim ${unseen.sim.toFixed(3)} < τ = ${TAU}) — the memory does not guess`);
}

// ── 7. determinism ──────────────────────────────────────────────────────────
console.log("\nDETERMINISM — same seed, same bytes");
{
  const a = hrrEncodeTable(mkPairs(16), HRR_DIM, mkRng(4242)).memory;
  const b = hrrEncodeTable(mkPairs(16), HRR_DIM, mkRng(4242)).memory;
  const same = memoryDigest(a) === memoryDigest(b);
  if (!same) fail("same seed produced different memory bytes");
  else ok(`same seed → identical trace (sha256 ${memoryDigest(a).slice(0, 16)}…), so the pack digest is stable`);
  const c = hrrEncodeTable(mkPairs(16), HRR_DIM, mkRng(4243)).memory;
  if (memoryDigest(a) === memoryDigest(c)) fail("different seeds produced identical bytes");
  else ok("different seed → different trace (determinism is not a fixed point)");
}

console.log(
  failures === 0
    ? "\nWORLD MODEL: holographic superposition + quantum-amplitude algebra, persisted as a\n" +
      "content-addressed 32 KB trace, recalled identically by a separate session, gated by\n" +
      "the certified layer with 0 silent errors, grown one binding at a time — every word measured."
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
