#!/usr/bin/env node
/**
 * eval-openended.mjs — measure VERIFIED OPEN-ENDED REASONING.
 *
 * The open-ended axis was a loss because RAREXT's model cannot answer an
 * open question: "what is the capital of France?" has no decidable verifier,
 * so no answer to it can be proven and no comparison over it can be settled.
 * That is not a reason to stop — it is a reason to build the part that CAN be
 * settled and to name the part that cannot.
 *
 * So this suite measures the DECIDABLE NL→formal fragment: questions whose
 * answer is a function of the question text alone, answered by a translation
 * into formal arithmetic whose result is carried in a certificate.
 *
 *   1. THE SUITE — generated questions (tools/rank/openended-tasks.mjs, the
 *      SAME generator the live rival comparison uses), every published family
 *      covered, one- and two- and three-step questions mixed. The gold is
 *      computed by the generator with its own arithmetic.
 *   2. THE PAGE — the shipped module must certify every answer, and the
 *      certificate must verify.
 *   3. THE SECOND IMPLEMENTATION — the certificate must re-verify under a
 *      parser that shares no code with the page (longhand patterns, a
 *      shunting-yard evaluator).
 *   4. MUTATIONS — a changed answer, a changed question, a tampered operand,
 *      a tampered form, a tampered family, a tampered digest: all rejected.
 *   5. REFUSALS — questions outside the fragment, questions that are not
 *      well-posed, questions with a trailing clause, questions under the wrong
 *      contract.
 *   6. NEURAL-ALONE CONTROL — the neural model answers the same prompts.
 *
 *   node tools/rank/eval-openended.mjs
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const { openEndedTasks, FAMILIES, openEndedAnswerOk } = await import(pathToFileURL(join(HERE, "openended-tasks.mjs")).href);
const {
  independentVerifyOpenEnded,
  independentOpenEndedAnswerOf,
  independentEvaluateForm,
} = await import(pathToFileURL(join(HERE, "independent-openended-verifier.mjs")).href);

let failures = 0;
const fail = (msg) => { failures += 1; console.log(`  [FAIL] ${msg}`); };
const ok = (msg) => console.log(`  [ok] ${msg}`);

const PER_FAMILY = Number(process.env.OE_PER_FAMILY ?? 5);
const tasks = openEndedTasks(PER_FAMILY);

// ── 1. the suite ────────────────────────────────────────────────────────────
console.log(`\nOPEN-ENDED REASONING — ${tasks.length} questions over ${FAMILIES.length} published families`);
const byFamily = new Map();
let certified = 0, pageVerified = 0, independentVerified = 0, goldMatched = 0;
for (const t of tasks) {
  const slot = byFamily.get(t.family) ?? { n: 0, ok: 0, steps: t.steps };
  slot.n += 1;
  byFamily.set(t.family, slot);
  const cert = m.certifiedOpenEnded(t.question);
  if (!cert) { fail(`${t.id}: refused its own question`); continue; }
  if (cert.text === t.gold) goldMatched += 1;
  else {
    fail(`${t.id}: answered ${JSON.stringify(cert.text)}, gold ${JSON.stringify(t.gold)}`);
    continue; // a wrong answer is never counted as certified-correct
  }
  if (!openEndedAnswerOk(cert.text, t.gold)) fail(`${t.id}: its own answer does not pass its own scoring rule`);
  if (!m.verifyOpenEndedCertificate(t.question, cert)) { fail(`${t.id}: the page refuses its own certificate`); continue; }
  pageVerified += 1;
  certified += 1;
  slot.ok += 1;
  const why = independentVerifyOpenEnded(t.question, cert);
  if (why === null) independentVerified += 1;
  else fail(`${t.id}: the independent implementation refuses the certificate — ${why}`);
}
if (certified === tasks.length) ok(`${certified}/${tasks.length} certified-correct on the shipped page (the generator's third-party gold)`);
if (goldMatched === tasks.length) ok(`${goldMatched}/${tasks.length} answers equal the gold computed by the generator`);
if (pageVerified === tasks.length) ok(`${pageVerified}/${tasks.length} certificates verify on the page`);
if (independentVerified === tasks.length) ok(`${independentVerified}/${tasks.length} certificates re-verify under the second implementation`);
{
  const missing = FAMILIES.map((f) => f.kind).filter((k) => !byFamily.has(k));
  if (missing.length) fail(`families never exercised: ${missing.join(", ")}`);
  else ok(`every family is exercised: ${byFamily.size}/${FAMILIES.length}`);
  const per = [...byFamily.entries()].map(([k, v]) => `${k} ${v.ok}/${v.n}`).join(" · ");
  ok(`per family — ${per}`);
  const steps = {};
  for (const t of tasks) steps[t.steps] = (steps[t.steps] ?? 0) + 1;
  const mix = Object.entries(steps).sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([s, n]) => `${n} questions at ${s} step${s === "1" ? "" : "s"}`).join(", ");
  ok(`the published mix — ${mix}`);
}

// ── 2. the second implementation derives the same answers ───────────────────
{
  let same = 0;
  for (const t of tasks) {
    const mine = independentOpenEndedAnswerOf(t.question);
    if (mine === t.gold) same += 1;
    else fail(`${t.id}: the independent implementation derives ${JSON.stringify(mine)}, gold ${JSON.stringify(t.gold)}`);
  }
  if (same === tasks.length) ok(`the independent implementation derives the same answer on ${same}/${tasks.length} questions`);
}

// ── 3. mutations ────────────────────────────────────────────────────────────
console.log("\nMUTATIONS — every change must be refused");
{
  let rejected = 0, total = 0;
  for (const t of tasks) {
    const cert = m.certifiedOpenEnded(t.question);
    if (!cert) continue;

    // (a) the answer changed
    total += 1;
    if (!m.verifyOpenEndedCertificate(t.question, { ...cert, text: `${cert.text}9` })) rejected += 1;
    else fail(`${t.id}: a changed answer was accepted`);

    // (b) the proof's answer changed
    total += 1;
    if (!m.verifyOpenEndedCertificate(t.question, { ...cert, proof: { ...cert.proof, answer: `${cert.text}9` } })) rejected += 1;
    else fail(`${t.id}: a changed proof answer was accepted`);

    // (c) the question changed — the certificate must not travel to another question
    total += 1;
    const other = tasks.find((x) => x.question !== t.question);
    if (other && !m.verifyOpenEndedCertificate(other.question, cert)) rejected += 1;
    else if (!other) fail(`${t.id}: no other question to swap in`);

    // (d) an operand changed in the proof
    total += 1;
    const key = Object.keys(cert.proof.params).find((k) => typeof cert.proof.params[k] === "number");
    const tampered = { ...cert, proof: { ...cert.proof, params: { ...cert.proof.params, [key]: cert.proof.params[key] + 1 } } };
    if (!m.verifyOpenEndedCertificate(t.question, tampered)) rejected += 1;
    else fail(`${t.id}: a tampered operand was accepted`);

    // (e) the formal form changed — the arithmetic must still give the answer
    total += 1;
    const refomed = { ...cert, proof: { ...cert.proof, form: `${cert.proof.form} + 1` } };
    if (!m.verifyOpenEndedCertificate(t.question, refomed)) rejected += 1;
    else fail(`${t.id}: a tampered formal form was accepted`);

    // (f) the family changed in the proof
    total += 1;
    const otherKind = FAMILIES.find((f) => f.kind !== cert.proof.kind)?.kind ?? "percent-of";
    const refamilied = { ...cert, proof: { ...cert.proof, kind: otherKind } };
    if (!m.verifyOpenEndedCertificate(t.question, refamilied)) rejected += 1;
    else fail(`${t.id}: a tampered family was accepted`);

    // (g) the question digest changed in the proof
    total += 1;
    const redigested = { ...cert, proof: { ...cert.proof, question: "0".repeat(64) } };
    if (!m.verifyOpenEndedCertificate(t.question, redigested)) rejected += 1;
    else fail(`${t.id}: a tampered question digest was accepted`);

    // (h) an EXTRA operand added to the proof — a certificate that says more
    //     than the question asked is a certificate about a different question
    total += 1;
    const extra = { ...cert, proof: { ...cert.proof, params: { ...cert.proof.params, extra: 1 } } };
    if (!m.verifyOpenEndedCertificate(t.question, extra)) rejected += 1;
    else fail(`${t.id}: an extra operand was accepted`);

    // (i) the declared reasoning depth changed
    total += 1;
    const restepped = { ...cert, proof: { ...cert.proof, steps: cert.proof.steps + 1 } };
    if (!m.verifyOpenEndedCertificate(t.question, restepped)) rejected += 1;
    else fail(`${t.id}: a tampered reasoning depth was accepted`);

    // (j) the answer contract changed
    total += 1;
    const recontracted = { ...cert, proof: { ...cert.proof, contract: "prose" } };
    if (!m.verifyOpenEndedCertificate(t.question, recontracted)) rejected += 1;
    else fail(`${t.id}: a tampered answer contract was accepted`);
  }
  if (rejected === total) ok(`${rejected}/${total} mutations rejected — 0 false accepts`);
}

// ── 4. refusals ─────────────────────────────────────────────────────────────
console.log("\nREFUSALS — what this layer does NOT own");
{
  const cases = [
    ["a world-knowledge question", "What is the capital of France?"],
    ["a literature question", "Who wrote Hamlet?"],
    ["a question with a trailing clause", "A car travels at 60 miles per hour for 3 hours. How many miles does it travel? and explain your answer"],
    ["a percent that does not divide evenly", "What is 33 percent of 250? answer with only the number."],
    ["a wrong contract for the family", "A car travels at 60 miles per hour for 3 hours. How many miles does it travel? answer with only the name."],
    ["a sentence that is not the published shape", "A car went 60 miles each hour for 3 hours. How many miles was that?"],
    ["a sequence whose terms are not arithmetic", "What is the 10th number in the sequence 2, 4, 9 and 15 and so on? answer with only the number."],
    ["an unrelated question", "What is 2 + 2?"],
    ["an empty prompt", ""],
    ["a price for one item applied to another", "A notebook costs $3. How much do 2 apples cost? answer with only the number."],
    ["more objects taken than were present", "There are 5 apples. 7 of them are taken away. How many apples are left? answer with only the number."],
    ["a discount above 100 percent", "A book costs $100. The price is reduced by 120 percent. What is the new price? answer with only the number."],
    ["division among zero people", "5 apples are shared equally among 0 people. How many apples are left over? answer with only the number."],
    ["an unsafe integer product", "A car travels at 999999999 miles per hour for 999999999 hours. How many miles does it travel? answer with only the number."],
    ["a different noun in the answer clause", "There are 5 apples. 2 of them are taken away. How many oranges are left? answer with only the number."],
  ];
  let refused = 0;
  for (const [name, question] of cases) {
    if (m.certifiedOpenEnded(question) === null) refused += 1;
    else fail(`${name}: answered instead of refusing`);
  }
  if (refused === cases.length) ok(`${refused}/${cases.length} out-of-fragment questions refused`);
}

// ── 5. the formal form is checkable on its own ──────────────────────────────
{
  let checked = 0;
  for (const t of tasks) {
    const cert = m.certifiedOpenEnded(t.question);
    if (!cert) continue;
    const value = independentEvaluateForm(cert.proof.form);
    if (value !== Number(cert.text)) fail(`${t.id}: the form evaluates to ${value}, the answer is ${cert.text}`);
    else checked += 1;
  }
  ok(`${checked}/${tasks.length} formal forms evaluate to the answer under the second algorithm`);
  const decreasing = m.certifiedOpenEnded("What is the 5th number in the sequence 20, 18, 16 and 14 and so on? answer with only the number.");
  if (decreasing?.text === "12" && independentEvaluateForm(decreasing.proof.form) === 12
    && independentVerifyOpenEnded("What is the 5th number in the sequence 20, 18, 16 and 14 and so on? answer with only the number.", decreasing) === null) {
    ok("a decreasing sequence's unary minus verifies under both evaluators");
  } else fail("a decreasing arithmetic sequence was not independently verifiable");
}

// ── 6. the neural model alone ───────────────────────────────────────────────
console.log("\nNEURAL-ALONE CONTROL — the neural model, free decoding, the same prompts");
{
  const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
  const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
  const loaded = await m.loadEntangledModel({ engineSource, weightsBytes });
  let exact = 0;
  const samples = [];
  const sample = tasks.slice(0, 8);
  for (const t of sample) {
    const out = loaded.engine.run(loaded.model, { prompt: t.question, steps: 24, temperature: 0 }).text;
    if (String(out).trim() === t.gold) exact += 1;
    else if (samples.length < 3) samples.push(String(out).replace(/\s+/g, " ").slice(0, 60));
  }
  if (exact === 0) ok(`neural alone: 0/${sample.length} exact — the certified path is doing the work`);
  else fail(`neural alone scored ${exact}/${sample.length} — the control is not a control`);
  for (const s of samples) console.log(`    e.g. ${JSON.stringify(s)}`);
}

console.log(`\nOPEN-ENDED REASONING: ${certified}/${tasks.length} certified-correct · ${pageVerified}/${tasks.length} verified on the page · ${independentVerified}/${tasks.length} independently re-verified · ${failures === 0 ? "0 false accepts" : `${failures} FAILURES`}`);
process.exit(failures === 0 ? 0 : 1);
