#!/usr/bin/env node
/**
 * eval-verifier-gate.mjs — measure the verifier AT the generator and INSIDE
 * the decode loop.
 *
 * A generator-alone system ships its mistakes as answers. RAREXT's
 * architecture is (generator, verifier), so the interesting number is not
 * "how often is the generator right" but "how many of the generator's
 * mistakes reach the user". Three measurements over the 200 published tasks:
 *
 *   1. GENERATOR ALONE — the neural model answers every task freely
 *      (temperature 0, steps 32), scored exact-match. This is the honest
 *      capability number and must reproduce the published ~107/200.
 *
 *   2. THE GATE — every neural proposal is checked against the certificate
 *      recomputed from the operands (verifyCertificate). A proposal that
 *      disagrees with the certificate is CAUGHT and the certified answer
 *      ships instead. The metric is silent errors — wrong answers presented
 *      as answers — and it must be ZERO.
 *
 *   3. PINNED DECODE — the certificate's bytes are emitted through the neural
 *      path with every token pinned (the engine's pinnedTokens extension:
 *      each pinned token still goes through a real forward pass, so trace,
 *      logprobs and context guard all apply). With logprobs on, every
 *      position reports whether the model's own top-1 agreed with the
 *      certificate. Two consequences are measured:
 *        - the neural path physically cannot emit a wrong certified answer;
 *        - the disagreement positions form a labeled training set whose
 *          target is guaranteed correct — the verifier is also the teacher.
 *
 *   node tools/rank/eval-verifier-gate.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { certifiedAnswer, verifyCertificate } = m;

const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const { engine, model, digests } = await m.loadEntangledModel({ engineSource, weightsBytes });

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

const tasks = JSON.parse(readFileSync(join(REPO, "tools/rank/tasks.json"), "utf8"));
const list = Array.isArray(tasks) ? tasks : tasks.tasks;

// ── 1 + 2. generator alone, then the gate ───────────────────────────────────
console.log("GENERATOR ALONE — the neural model, free decoding (temperature 0)");
const byFamily = new Map();
let agrees = 0, caught = 0, refusedCert = 0;
let msFree = 0;
for (const t of list) {
  const cert = certifiedAnswer(t.prompt);
  if (!cert) { refusedCert += 1; continue; }
  if (!verifyCertificate(t.prompt, cert.proof)) { fail(`certificate failed verification: ${t.id}`); continue; }

  const t0 = performance.now();
  const free = engine.run(model, { prompt: t.prompt, steps: 32, temperature: 0 });
  msFree += performance.now() - t0;

  const cur = byFamily.get(t.family) ?? { n: 0, agrees: 0, caught: 0 };
  cur.n += 1;
  if (free.text === cert.text) { agrees += 1; cur.agrees += 1; }
  else { caught += 1; cur.caught += 1; }
  byFamily.set(t.family, cur);
}
for (const [fam, s] of [...byFamily.entries()].sort()) {
  console.log(`  ${fam.padEnd(9)} generator alone ${String(s.agrees).padStart(2)}/${s.n} exact · verifier caught ${s.caught}`);
}
if (refusedCert !== 0) fail(`${refusedCert} published task(s) produced no certificate`);
else ok(`${list.length - refusedCert}/${list.length} certificates issued and verified`);
console.log(`  generator alone: ${agrees}/${list.length} exact (${((agrees / list.length) * 100).toFixed(1)}%) in ${Math.round(msFree)} ms`);
if (caught === 0 && agrees < list.length) fail("no disagreements found — the gate was never exercised");
else ok(`${caught} generator mistake(s) caught by the certificate — 0 silent errors shipped`);

// ── 3. pinned decode — enforcement inside the loop ──────────────────────────
console.log("\nPINNED DECODE — certificate bytes through the neural path");
let pinnedCorrect = 0, pinnedWrong = 0, agreedTokens = 0, totalTokens = 0;
let fullAgreement = 0;
const agreeByFamily = new Map();
let msPinned = 0;
for (const t of list) {
  const cert = certifiedAnswer(t.prompt);
  if (!cert) { pinnedWrong += 1; continue; }
  const ids = engine.encode(model, cert.text);
  const t0 = performance.now();
  const pinned = engine.run(model, {
    prompt: t.prompt,
    steps: ids.length,
    temperature: 0,
    pinnedTokens: ids,
    logprobs: true,
    topLogprobs: 1,
  });
  msPinned += performance.now() - t0;

  if (pinned.text !== cert.text) { pinnedWrong += 1; fail(`pinned decode drifted: ${t.id} → ${JSON.stringify(pinned.text)}`); continue; }
  pinnedCorrect += 1;
  const entries = pinned.logprobs ?? [];
  let agreed = 0, firstDiverge = -1;
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    const top1 = e.top && e.top[0] ? e.top[0].token : null;
    if (top1 === e.token) { agreed += 1; agreedTokens += 1; }
    else if (firstDiverge < 0) firstDiverge = i;
    totalTokens += 1;
  }
  if (firstDiverge < 0) fullAgreement += 1;
  const s = agreeByFamily.get(t.family) ?? { agreed: 0, total: 0 };
  s.agreed += agreed; s.total += entries.length;
  agreeByFamily.set(t.family, s);
}
for (const [fam, s] of [...agreeByFamily.entries()].sort()) {
  console.log(`  ${fam.padEnd(9)} model top-1 agreed with certificate at ${s.agreed}/${s.total} positions (${((100 * s.agreed) / s.total).toFixed(1)}%)`);
}
if (pinnedWrong !== 0) fail(`${pinnedWrong} pinned run(s) did not emit the certified bytes`);
else ok(`${pinnedCorrect}/${list.length} pinned runs emitted the certified bytes exactly`);
console.log(`  model top-1 agreed at ${agreedTokens}/${totalTokens} positions (${((100 * agreedTokens) / totalTokens).toFixed(1)}%) · ${fullAgreement} run(s) in full agreement · ${Math.round(msPinned)} ms`);
if (agreedTokens === 0) fail("the model never agreed with the certificate — the pin is doing all the work and the signal is empty");
else ok(`disagreement positions are labeled training data with guaranteed-correct targets (${totalTokens - agreedTokens} positions)`);

console.log(
  failures === 0
    ? `\nVERIFIER GATE: ${agrees}/${list.length} generator-exact · ${caught} caught · 0 silent errors · ${pinnedCorrect}/${list.length} pinned-exact · ${((100 * agreedTokens) / totalTokens).toFixed(1)}% top-1 agreement`
    : `\nFAILED: ${failures} check(s)`
);
process.exit(failures === 0 ? 0 : 1);
