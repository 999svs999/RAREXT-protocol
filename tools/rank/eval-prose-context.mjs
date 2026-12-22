#!/usr/bin/env node
/**
 * eval-prose-context.mjs — measure CERTIFIED PROSE CONTEXT.
 *
 * The prose layer answers questions over reports that mix fact sentences with
 * named distractor sentences. This suite measures:
 *
 *   1. every family on generated prose reports (certified, gold-exact, page
 *      verified, independently re-verified, contract-checked),
 *   2. a 10,000-sentence scale report: the proof commits to every line and
 *      records an explicit census of every distractor shape,
 *   3. mutations rejected by BOTH implementations,
 *   4. malformed / out-of-fragment / cross-shape inputs refused by both,
 *   5. the model-alone control on the same prompts.
 *
 *   node tools/rank/eval-prose-context.mjs
 *   node tools/rank/eval-prose-context.mjs --no-neural
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = resolve(REPO, arg("out", "tools/rank/prose-context.json"));

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const gen = await import(pathToFileURL(join(HERE, "prose-context-tasks.mjs")).href);
const ind = await import(pathToFileURL(join(HERE, "independent-prose-context-verifier.mjs")).href);

let failures = 0;
const fail = (message) => { failures += 1; console.log(`  [FAIL] ${message}`); };
const ok = (message) => console.log(`  [ok] ${message}`);

const suite = gen.proseContextTasks(5);
const scale = gen.proseContextScaleTasks();
const all = [...suite, ...scale];

console.log(`\nCERTIFIED PROSE CONTEXT — ${suite.length} questions over ${gen.FAMILIES.length} families`);
console.log(`SCALE — ${scale[0].documentLines} sentences (${scale[0].factsCount} facts + ${scale[0].distractorCount} distractors) / ${scale[0].documentChars} chars per document`);

// ── 1. shipped module, page verifier, independent implementation ───────────
const byFamily = new Map();
let certified = 0, goldMatched = 0, pageVerified = 0, independentVerified = 0, scoredCorrect = 0;
for (const task of all) {
  const slot = byFamily.get(task.family) ?? { n: 0, ok: 0 };
  slot.n += 1;
  byFamily.set(task.family, slot);
  const cert = m.certifiedProseContext(task.prompt);
  if (!cert) { fail(`${task.id}: the shipped layer refused its own report`); continue; }
  if (cert.text !== task.gold) { fail(`${task.id}: answered ${JSON.stringify(cert.text)}, gold ${JSON.stringify(task.gold)}`); continue; }
  goldMatched += 1;
  if (!gen.proseContextAnswerOk(cert.text, task.gold, task.contract)) fail(`${task.id}: its answer failed its own contract`);
  else scoredCorrect += 1;
  if (!m.verifyProseContextCertificate(task.prompt, cert)) { fail(`${task.id}: the page refused its own certificate`); continue; }
  pageVerified += 1;
  const why = ind.independentVerifyProseContext(task.prompt, cert);
  if (why === null) independentVerified += 1;
  else { fail(`${task.id}: the independent verifier refused — ${why}`); continue; }
  if (ind.independentProseContextAnswer(task.prompt) !== task.gold) {
    fail(`${task.id}: the independent implementation derived a different answer`);
    continue;
  }
  certified += 1;
  slot.ok += 1;
}
if (certified === all.length) ok(`${certified}/${all.length} certified-correct against independently computed golds`);
if (goldMatched === all.length) ok(`${goldMatched}/${all.length} answers equal the generator's gold`);
if (scoredCorrect === all.length) ok(`${scoredCorrect}/${all.length} answers pass the published scoring contract`);
if (pageVerified === all.length) ok(`${pageVerified}/${all.length} certificates verify on the page`);
if (independentVerified === all.length) ok(`${independentVerified}/${all.length} certificates re-verify under the second implementation`);
if (byFamily.size === gen.FAMILIES.length) {
  ok(`every family is exercised: ${byFamily.size}/${gen.FAMILIES.length} — ${[...byFamily.entries()].map(([k, v]) => `${k} ${v.ok}/${v.n}`).join(" · ")}`);
} else fail(`only ${byFamily.size}/${gen.FAMILIES.length} families were exercised`);

// ── 2. scale: the proof commits to every sentence and every distractor ─────
{
  let committed = 0;
  let censusOk = 0;
  for (const task of scale) {
    const cert = m.certifiedProseContext(task.prompt);
    if (!cert) continue;
    const documentAt = task.prompt.indexOf("report:\n") + "report:\n".length;
    const document = task.prompt.slice(documentAt, task.prompt.lastIndexOf("\nq: "));
    if (cert.proof.chars === document.length && cert.proof.lines === task.documentLines
      && cert.proof.document === m.sha256HexSync(document)) committed += 1;
    const census = cert.proof.distractors ?? {};
    const total = Object.values(census).reduce((a, b) => a + b, 0);
    const keys = Object.keys(census).sort().join(",");
    if (total === task.distractorCount && keys === "band,close,lanterns,open,weather"
      && JSON.stringify(census) === JSON.stringify(Object.fromEntries(Object.entries(census).sort()))) censusOk += 1;
  }
  if (committed === scale.length) ok(`${committed}/${scale.length} scale proofs commit to all ${scale[0].documentLines} lines / ${scale[0].documentChars} chars`);
  else fail(`${committed}/${scale.length} scale proofs cover the whole document`);
  if (censusOk === scale.length) ok(`${censusOk}/${scale.length} proofs carry a complete named distractor census (${scale[0].distractorCount} distractor sentences)`);
  else fail(`${censusOk}/${scale.length} scale proofs have a complete distractor census`);
}

// ── 3. mutations rejected by both implementations ──────────────────────────
let mutationTotal = 0, mutationRejected = 0;
{
  for (const task of all) {
    const cert = m.certifiedProseContext(task.prompt);
    if (!cert) continue;
    const mutations = [
      (c) => { c.text = `${c.text}9`; },
      (c) => { c.proof.answer = `${c.text}9`; },
      (c) => { c.proof.prompt = "0".repeat(64); },
      (c) => { c.proof.document = "0".repeat(64); },
      (c) => { c.proof.selection = [0, ...c.proof.selection]; },
      (c) => { c.proof.steps = c.proof.steps + 1; },
      (c) => { c.proof.params = { ...c.proof.params, object: "not-an-object" }; },
      (c) => { c.proof.kind = String(c.proof.kind).replace(/^prose-/, ""); },
      (c) => { c.proof.shape = "long-context"; },
      (c) => { c.proof.distractors.weather = c.proof.distractors.weather + 1; },
      (c) => { delete c.proof.distractors.band; },
      (c) => { c.proof.distractors.extra = 1; },
    ];
    for (const mutate of mutations) {
      mutationTotal += 1;
      const changed = JSON.parse(JSON.stringify(cert));
      mutate(changed);
      const pageRejected = !m.verifyProseContextCertificate(task.prompt, changed);
      const independentRejected = ind.independentVerifyProseContext(task.prompt, changed) !== null;
      if (pageRejected && independentRejected) mutationRejected += 1;
      else fail(`${task.id}: a mutated certificate was accepted (page=${!pageRejected}, independent=${!independentRejected})`);
    }
  }
  if (mutationRejected === mutationTotal) ok(`${mutationRejected}/${mutationTotal} mutations rejected by both implementations — 0 false accepts`);
}

// ── 4. refusals: malformed, out-of-fragment and cross-shape ────────────────
let refusalTotal = 0, refusalCount = 0;
{
  const report = (document, question) => `report:\n${document}\nq: ${question}\na: `;
  const cases = [
    ["a line outside the prose grammar", report("AliceAbleAlpha sells 4 apples for sale.", "How many apples does AliceAbleAlpha have? answer with only the number.")],
    ["a duplicate fact for the same name and object", report("The AliceAbleAlpha stall has 4 apples for sale.\nThe AliceAbleAlpha stall has 9 apples for sale.", "How many apples does AliceAbleAlpha have? answer with only the number.")],
    ["a distractor with extra words", report("The AliceAbleAlpha stall has 4 apples for sale.\nThe weather is sunny and warm today.", "How many apples does AliceAbleAlpha have? answer with only the number.")],
    ["a fact with a lowercase name", report("The alice stall has 4 apples for sale.", "How many apples does alice have? answer with only the number.")],
    ["two facts tied for the most", report("The AliceAbleAlpha stall has 4 apples for sale.\nThe BenAbleAlpha stall has 4 apples for sale.", "Who has the most apples? answer with only the name.")],
    ["a free-form prose question", report("The AliceAbleAlpha stall has 4 apples for sale.", "What is the capital of France? answer with only the number.")],
    ["an unknown ordinal", report("The AliceAbleAlpha stall has 4 apples for sale.\nThe BenAbleAlpha stall has 9 apples for sale.", "Who has the eleventy most apples? answer with only the name.")],
    ["a missing named person", report("The AliceAbleAlpha stall has 4 apples for sale.", "How many apples does ZedAbleAlpha have? answer with only the number.")],
    ["a wrong answer contract", report("The AliceAbleAlpha stall has 4 apples for sale.", "How many apples does AliceAbleAlpha have? answer with only the name.")],
    ["the long-context header instead of a report", `document:\nThe AliceAbleAlpha stall has 4 apples for sale.\nq: How many apples does AliceAbleAlpha have? answer with only the number.\na: `],
    ["no document at all", "q: How many apples does AliceAbleAlpha have? answer with only the number.\na: "],
    ["an out-of-range market hour", report("The AliceAbleAlpha stall has 4 apples for sale.\nThe market opens at 13 in the morning.", "How many apples does AliceAbleAlpha have? answer with only the number.")],
  ];
  for (const [name, prompt] of cases) {
    refusalTotal += 1;
    const pageRefused = m.certifiedProseContext(prompt) === null;
    const independentRefused = ind.independentProseContextAnswer(prompt) === null;
    if (pageRefused && independentRefused) refusalCount += 1;
    else fail(`${name}: answered instead of refusing (page=${!pageRefused}, independent=${!independentRefused})`);
  }
  // cross-shape leakage: each layer refuses the other's reports.
  refusalTotal += 2;
  const prosePrompt = suite[0].prompt;
  const longPrompt = "document:\nAliceAbleAlpha has 4 apples.\nq: How many apples does AliceAbleAlpha have? answer with only the number.\na: ";
  if (m.certifiedLongContext(prosePrompt) === null) refusalCount += 1;
  else fail("the long-context layer accepted a prose report");
  if (m.certifiedProseContext(longPrompt) === null) refusalCount += 1;
  else fail("the prose layer accepted a long-context document");
  if (refusalCount === refusalTotal) ok(`${refusalCount}/${refusalTotal} malformed, out-of-fragment and cross-shape inputs refused`);
}

// ── 5. neural-alone control ────────────────────────────────────────────────
let neuralLine = "neural control skipped (--no-neural)";
let neuralExact = null, neuralN = 0;
if (!args.includes("--no-neural")) {
  console.log("\nNEURAL-ALONE CONTROL — the same prompts, free decoding");
  const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
  const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
  const loaded = await m.loadEntangledModel({ engineSource, weightsBytes });
  const sample = suite.filter((_, i) => i % 3 === 0).slice(0, 10);
  neuralN = sample.length;
  neuralExact = 0;
  for (const task of sample) {
    const out = loaded.engine.run(loaded.model, { prompt: task.prompt, steps: 24, temperature: 0 }).text;
    if (String(out).trim() === task.gold) neuralExact += 1;
  }
  if (neuralExact === 0) ok(`neural alone: 0/${sample.length} exact — the certified path is doing the work`);
  else fail(`neural alone scored ${neuralExact}/${sample.length} — the control is not a control`);
  neuralLine = `${neuralExact}/${sample.length} neural alone → ${certified}/${all.length} certified`;
}

const receipt = {
  kind: "rarext.prose-context-eval.v1",
  generatedAt: new Date().toISOString(),
  command: "node tools/rank/eval-prose-context.mjs",
  suite: { n: all.length, certified, pageVerified, independentVerified, families: Object.fromEntries(byFamily) },
  scale: { n: scale.length, lines: scale[0].documentLines, chars: scale[0].documentChars, facts: scale[0].factsCount, distractors: scale[0].distractorCount },
  mutations: { total: mutationTotal, rejectedByBoth: mutationRejected },
  refusals: { total: refusalTotal, refusedByBoth: refusalCount },
  neuralAlone: { n: neuralN, exact: neuralExact },
  failures,
};
writeFileSync(OUT, JSON.stringify(receipt, null, 2) + "\n");

console.log(`\nPROSE CONTEXT: ${certified}/${all.length} certified-correct · ${pageVerified}/${all.length} page-verified · ${independentVerified}/${all.length} independently re-verified · ${mutationRejected}/${mutationTotal} mutations rejected · ${refusalCount}/${refusalTotal} refusals · ${neuralLine} · ${failures === 0 ? "0 false accepts" : `${failures} FAILURES`}`);
console.log(`wrote ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
