#!/usr/bin/env node
/**
 * eval-longcontext.mjs — measure CERTIFIED LONG CONTEXT.
 *
 * The 2.1M-parameter model alone truncates at 512 tokens. This suite does not
 * pretend it has a 1M-token window. It measures what the shipped system can
 * actually prove: exact answers to questions over documents far larger than
 * the model's window, with the full document bytes committed in the proof and
 * every sentence re-parsed by a second implementation.
 *
 *   node tools/rank/eval-longcontext.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const {
  longContextTasks, longContextScaleTasks, longContextAnswerOk, FAMILIES,
} = await import(pathToFileURL(join(HERE, "longcontext-tasks.mjs")).href);
const {
  independentVerifyLongContext, independentLongContextAnswer,
} = await import(pathToFileURL(join(HERE, "independent-longcontext-verifier.mjs")).href);

let failures = 0;
const fail = (message) => { failures += 1; console.log(`  [FAIL] ${message}`); };
const ok = (message) => console.log(`  [ok] ${message}`);

const suite = longContextTasks(5);
const scale = longContextScaleTasks();
const all = [...suite, ...scale];

console.log(`\nCERTIFIED LONG CONTEXT — ${suite.length} questions over ${FAMILIES.length} families`);
console.log(`SCALE — ${scale[0].documentLines} sentences / ${scale[0].documentChars} chars per document`);

// ── 1. the shipped module, the page verifier and the second implementation ──
const byFamily = new Map();
let certified = 0, goldMatched = 0, pageVerified = 0, independentVerified = 0, scoredCorrect = 0;
for (const task of all) {
  const slot = byFamily.get(task.family) ?? { n: 0, ok: 0 };
  slot.n += 1;
  byFamily.set(task.family, slot);

  const cert = m.certifiedLongContext(task.prompt);
  if (!cert) { fail(`${task.id}: the shipped layer refused its own question`); continue; }
  if (cert.text === task.gold) goldMatched += 1;
  else { fail(`${task.id}: answered ${JSON.stringify(cert.text)}, gold ${JSON.stringify(task.gold)}`); continue; }
  if (!longContextAnswerOk(cert.text, task.gold, task.contract)) fail(`${task.id}: its answer failed its own contract`);
  else scoredCorrect += 1;
  if (!m.verifyLongContextCertificate(task.prompt, cert)) {
    fail(`${task.id}: the page refused its own certificate`);
    continue;
  }
  pageVerified += 1;
  const why = independentVerifyLongContext(task.prompt, cert);
  if (why === null) independentVerified += 1;
  else fail(`${task.id}: the independent verifier refused — ${why}`);
  if (independentLongContextAnswer(task.prompt) !== task.gold) {
    fail(`${task.id}: the independent implementation derived a different answer`);
  }
  certified += 1;
  slot.ok += 1;
}
if (certified === all.length) ok(`${certified}/${all.length} certified-correct against independently computed golds`);
if (goldMatched === all.length) ok(`${goldMatched}/${all.length} answers equal the generator's gold`);
if (scoredCorrect === all.length) ok(`${scoredCorrect}/${all.length} answers pass the published scoring contract`);
if (pageVerified === all.length) ok(`${pageVerified}/${all.length} certificates verify on the page`);
if (independentVerified === all.length) ok(`${independentVerified}/${all.length} certificates re-verify under the second implementation`);
ok(`every family is exercised: ${byFamily.size}/${FAMILIES.length} — ${[...byFamily.entries()].map(([k, v]) => `${k} ${v.ok}/${v.n}`).join(" · ")}`);

// ── 2. scale: the proof commits to every sentence, not a sampled prefix ────
{
  let committed = 0;
  for (const task of scale) {
    const cert = m.certifiedLongContext(task.prompt);
    if (!cert) continue;
    const documentAt = task.prompt.indexOf("document:\n") + "document:\n".length;
    const document = task.prompt.slice(documentAt, task.prompt.lastIndexOf("\nq: "));
    if (cert.proof.chars === document.length && cert.proof.lines === task.documentLines
      && cert.proof.document === m.sha256HexSync(document)) committed += 1;
  }
  if (committed === scale.length) {
    ok(`${committed}/${scale.length} scale proofs commit to all ${scale[0].documentLines} lines / ${scale[0].documentChars} chars`);
  } else fail(`${committed}/${scale.length} scale proofs cover the whole document`);
}

// ── 3. mutations ───────────────────────────────────────────────────────────
console.log("\nMUTATIONS — every change must be refused");
{
  let rejected = 0, total = 0;
  for (const task of all) {
    const cert = m.certifiedLongContext(task.prompt);
    if (!cert) continue;
    const mutations = [
      (c) => { c.text = `${c.text}9`; },
      (c) => { c.proof.answer = `${c.text}9`; },
      (c) => { c.proof.prompt = "0".repeat(64); },
      (c) => { c.proof.document = "0".repeat(64); },
      (c) => { c.proof.selection = [0, ...c.proof.selection]; },
      (c) => { c.proof.steps = c.proof.steps + 1; },
      (c) => { c.proof.params = { ...c.proof.params, object: "not-an-object" }; },
    ];
    for (const mutate of mutations) {
      total += 1;
      const changed = JSON.parse(JSON.stringify(cert));
      mutate(changed);
      if (!m.verifyLongContextCertificate(task.prompt, changed)) rejected += 1;
      else fail(`${task.id}: a mutated certificate was accepted`);
    }
  }
  if (rejected === total) ok(`${rejected}/${total} mutations rejected — 0 false accepts`);
}

// ── 4. refusals ────────────────────────────────────────────────────────────
console.log("\nREFUSALS — what this layer does NOT own");
{
  const base = longContextTasks(1)[0];
  const mutatePrompt = (document, question = "How many apples does AliceAbleAlpha have?") =>
    `document:\n${document}\nq: ${question} answer with only the number.\na: `;
  const cases = [
    ["a fact line the grammar does not own", mutatePrompt("AliceAbleAlpha owns 4 apples.")],
    ["a duplicate fact with no single answer", mutatePrompt("AliceAbleAlpha has 4 apples.\nAliceAbleAlpha has 9 apples.")],
    ["a tie for the most", mutatePrompt("AliceAbleAlpha has 4 apples.\nBenAbleAlpha has 4 apples.", "Who has the most apples? answer with only the name.")],
    ["a free-form prose question", mutatePrompt("AliceAbleAlpha has 4 apples.", "What is the capital of France?")],
    ["an unknown ordinal", mutatePrompt("AliceAbleAlpha has 4 apples.\nBenAbleAlpha has 9 apples.", "Who has the eleventy most apples? answer with only the name.")],
    ["a missing named person", mutatePrompt("AliceAbleAlpha has 4 apples.", "How many apples does ZedAbleAlpha have?")],
    ["a wrong answer contract", `document:\n${base.documentLines ? "AliceAbleAlpha has 4 apples." : ""}\nq: How many apples does AliceAbleAlpha have? answer with only the name.\na: `],
    ["no document at all", "q: How many apples does AliceAbleAlpha have? answer with only the number.\na: "],
  ];
  let refused = 0;
  for (const [name, prompt] of cases) {
    const cert = m.certifiedLongContext(prompt);
    if (cert === null) refused += 1;
    else fail(`${name}: answered instead of refusing (${JSON.stringify(cert.text)})`);
  }
  if (refused === cases.length) ok(`${refused}/${cases.length} out-of-fragment questions refused`);
}

// ── 5. neural-alone control ────────────────────────────────────────────────
console.log("\nNEURAL-ALONE CONTROL — the same prompts, free decoding");
{
  const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
  const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
  const loaded = await m.loadEntangledModel({ engineSource, weightsBytes });
  const sample = suite.slice(0, 8);
  let exact = 0;
  for (const task of sample) {
    const out = loaded.engine.run(loaded.model, { prompt: task.prompt, steps: 24, temperature: 0 }).text;
    if (String(out).trim() === task.gold) exact += 1;
  }
  if (exact === 0) ok(`neural alone: 0/${sample.length} exact — the certified path is doing the work`);
  else fail(`neural alone scored ${exact}/${sample.length} — the control is not a control`);
}

console.log(`\nLONG CONTEXT: ${certified}/${all.length} certified-correct · ${pageVerified}/${all.length} verified · ${independentVerified}/${all.length} independently re-verified · ${failures === 0 ? "0 false accepts" : `${failures} FAILURES`}`);
process.exit(failures === 0 ? 0 : 1);
