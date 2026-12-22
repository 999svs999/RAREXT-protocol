#!/usr/bin/env node
/**
 * eval-multi-report.mjs — measure CERTIFIED MULTI-REPORT JOINS.
 *
 * The multi-report layer answers questions that join one entity's facts across
 * several independent prose reports (`reports:` with `---` separators). This
 * suite measures:
 *
 *   1. every family on generated multi-report documents (certified, gold-exact,
 *      page verified, independently re-verified, contract-checked),
 *   2. a 10,000-sentence / 5-report scale prompt: the proof binds every report
 *      digest, shape and distractor census, and carries a complete aggregate
 *      census,
 *   3. mutations rejected by BOTH implementations,
 *   4. malformed / out-of-fragment / cross-shape inputs refused by both,
 *   5. the model-alone control on the same prompts.
 *
 *   node tools/rank/eval-multi-report.mjs
 *   node tools/rank/eval-multi-report.mjs --no-neural
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = resolve(REPO, arg("out", "tools/rank/multi-report.json"));

const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const gen = await import(pathToFileURL(join(HERE, "multi-report-tasks.mjs")).href);
const ind = await import(pathToFileURL(join(HERE, "independent-multi-report-verifier.mjs")).href);
const proseInd = await import(pathToFileURL(join(HERE, "independent-prose-context-verifier.mjs")).href);

let failures = 0;
const fail = (message) => { failures += 1; console.log(`  [FAIL] ${message}`); };
const ok = (message) => console.log(`  [ok] ${message}`);

const suite = gen.multiReportTasks(5);
const scale = gen.multiReportScaleTasks();
const all = [...suite, ...scale];

console.log(`\nCERTIFIED MULTI-REPORT JOINS — ${suite.length} questions over ${gen.FAMILIES.length} families`);
console.log(`SCALE — ${scale[0].documentLines} sentences across ${scale[0].reportCount} reports (${scale[0].factsCount} facts + ${scale[0].distractorCount} distractors) / ${scale[0].documentChars} chars per prompt`);

// ── 1. shipped module, page verifier, independent implementation ───────────
const byFamily = new Map();
let certified = 0, goldMatched = 0, pageVerified = 0, independentVerified = 0, scoredCorrect = 0;
for (const task of all) {
  const slot = byFamily.get(task.family) ?? { n: 0, ok: 0 };
  slot.n += 1;
  byFamily.set(task.family, slot);
  const cert = m.certifiedMultiReport(task.prompt);
  if (!cert) { fail(`${task.id}: the shipped layer refused its own reports`); continue; }
  if (cert.text !== task.gold) { fail(`${task.id}: answered ${JSON.stringify(cert.text)}, gold ${JSON.stringify(task.gold)}`); continue; }
  goldMatched += 1;
  if (!gen.multiReportAnswerOk(cert.text, task.gold, task.contract)) fail(`${task.id}: its answer failed its own contract`);
  else scoredCorrect += 1;
  if (!m.verifyMultiReportCertificate(task.prompt, cert)) { fail(`${task.id}: the page refused its own certificate`); continue; }
  pageVerified += 1;
  const why = ind.independentVerifyMultiReport(task.prompt, cert);
  if (why === null) independentVerified += 1;
  else { fail(`${task.id}: the independent verifier refused — ${why}`); continue; }
  if (ind.independentMultiReportAnswer(task.prompt) !== task.gold) {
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

// ── 2. scale: every report digest, shape, and distractor census is committed ─
{
  let committed = 0;
  let censusOk = 0;
  for (const task of scale) {
    const cert = m.certifiedMultiReport(task.prompt);
    if (!cert) continue;
    const documentAt = task.prompt.indexOf("reports:\n") + "reports:\n".length;
    const document = task.prompt.slice(documentAt, task.prompt.lastIndexOf("\nq: "));
    const chunks = document.split("\n---\n");
    const reportsOk = Array.isArray(cert.proof.reports)
      && cert.proof.reports.length === chunks.length
      && cert.proof.reports.every((entry, i) => entry.document === m.sha256HexSync(chunks[i])
        && entry.lines === chunks[i].split("\n").length
        && entry.chars === chunks[i].length);
    const totalLines = cert.proof.reports.reduce((sum, entry) => sum + entry.lines, 0);
    const totalChars = cert.proof.reports.reduce((sum, entry) => sum + entry.chars, 0);
    if (reportsOk && totalLines === task.documentLines && totalChars === task.reportChars) committed += 1;
    const aggregate = cert.proof.distractors ?? {};
    const aggregateTotal = Object.values(aggregate).reduce((a, b) => a + b, 0);
    const perReportTotal = cert.proof.reports.reduce(
      (sum, entry) => sum + Object.values(entry.distractors ?? {}).reduce((a, b) => a + b, 0), 0,
    );
    const shapesOk = ["band", "close", "lanterns", "open", "weather"]
      .every((shape) => aggregate[shape] === task.distractors[shape]);
    const reportsCensusOk = cert.proof.reports.every((entry, i) =>
      ["band", "close", "lanterns", "open", "weather"]
        .every((shape) => entry.distractors[shape] === task.reports[i].distractors[shape]));
    if (aggregateTotal === task.distractorCount && perReportTotal === task.distractorCount
      && shapesOk && reportsCensusOk) censusOk += 1;
  }
  if (committed === scale.length) {
    ok(`${committed}/${scale.length} scale proofs commit to all ${scale[0].reportCount} reports / ${scale[0].documentLines} sentences / ${scale[0].reportChars} report chars`);
  } else fail(`${committed}/${scale.length} scale proofs cover every report`);
  if (censusOk === scale.length) {
    ok(`${censusOk}/${scale.length} proofs carry a complete per-report and aggregate distractor census (${scale[0].distractorCount} distractor sentences)`);
  } else fail(`${censusOk}/${scale.length} scale proofs have a complete distractor census`);
}

// ── 3. mutations rejected by both implementations ──────────────────────────
let mutationTotal = 0, mutationRejected = 0;
{
  for (const task of all) {
    const cert = m.certifiedMultiReport(task.prompt);
    if (!cert) continue;
    const mutations = [
      (c) => { c.text = `${c.text}9`; },
      (c) => { c.proof.answer = `${c.proof.answer}9`; },
      (c) => { c.proof.prompt = "0".repeat(64); },
      (c) => { c.proof.reports[0].document = "0".repeat(64); },
      (c) => { c.proof.reports[0].lines += 1; },
      (c) => { c.proof.reports[0].chars += 1; },
      (c) => { c.proof.reports[0].distractors.weather += 1; },
      (c) => { delete c.proof.reports[0].distractors.band; },
      (c) => { c.proof.reports.push({ ...c.proof.reports[0] }); },
      (c) => { c.proof.reports.pop(); },
      (c) => { c.proof.reports[0].facts = []; },
      (c) => { c.proof.selection = [[0, 0], ...c.proof.selection]; },
      (c) => { c.proof.steps += 1; },
      (c) => { c.proof.params.object = "not-an-object"; },
      (c) => { c.proof.kind = String(c.proof.kind).replace(/^multi-/, ""); },
      (c) => { c.proof.shape = "prose-context"; },
      (c) => { c.proof.document = "0".repeat(64); },
      (c) => { c.proof.distractors.weather += 1; },
      (c) => { delete c.proof.distractors.band; },
      (c) => { delete c.proof.contract; },
      (c) => { c.extra = true; },
    ];
    for (const mutate of mutations) {
      mutationTotal += 1;
      const changed = JSON.parse(JSON.stringify(cert));
      mutate(changed);
      const pageRejected = !m.verifyMultiReportCertificate(task.prompt, changed);
      const independentRejected = ind.independentVerifyMultiReport(task.prompt, changed) !== null;
      if (pageRejected && independentRejected) mutationRejected += 1;
      else fail(`${task.id}: a mutated certificate was accepted (page=${!pageRejected}, independent=${!independentRejected})`);
    }
  }
  if (mutationRejected === mutationTotal) ok(`${mutationRejected}/${mutationTotal} mutations rejected by both implementations — 0 false accepts`);
}

// ── 4. refusals: malformed, out-of-fragment and cross-shape ────────────────
let refusalTotal = 0, refusalCount = 0;
{
  const number = "answer with only the number.";
  const name = "answer with only the name.";
  const multi = (documents, question) => `reports:\n${documents.join("\n---\n")}\nq: ${question} ${number}\na: `;
  const alice = "The AliceAbleAlpha stall has 4 apples for sale.";
  const alice2 = "The AliceAbleAlpha stall has 3 apples for sale.";
  const bob = "The BobAbleAlpha stall has 9 apples for sale.";
  const bob5 = "The BobAbleAlpha stall has 5 apples for sale.";
  const tieDoc = [
    "The AliceAbleAlpha stall has 3 apples for sale.\nThe BobAbleAlpha stall has 5 apples for sale.",
    "The AliceAbleAlpha stall has 2 apples for sale.",
  ];
  const cases = [
    ["only one report (no separator)", `reports:\n${alice}\nq: How many apples does AliceAbleAlpha have in total across all reports? ${number}\na: `],
    ["a leading separator with an empty first report", multi(["", alice, bob], "How many apples are there in total across all reports?")],
    ["a trailing separator with an empty last report", multi([alice, bob, ""], "How many apples are there in total across all reports?")],
    ["two separators in a row (empty middle report)", multi([alice, "", bob], "How many apples are there in total across all reports?")],
    ["a line outside the prose grammar", multi(["AliceAbleAlpha sells 4 apples for sale.", bob], "How many apples are there in total across all reports?")],
    ["a duplicate fact for the same name and object in one report", multi([`${alice}\nThe AliceAbleAlpha stall has 6 apples for sale.`, bob], "How many apples does AliceAbleAlpha have in total across all reports?")],
    ["a distractor with extra words", multi([`${alice}\nThe weather is sunny and warm today.`, bob], "How many apples does AliceAbleAlpha have in total across all reports?")],
    ["an out-of-range market hour", multi([`${alice}\nThe market opens at 13 in the morning.`, bob], "How many apples does AliceAbleAlpha have in total across all reports?")],
    ["a tie in aggregated totals for the most", multi(tieDoc, "Who has the most apples in total across all reports?").replace(` ${number}`, ` ${name}`)],
    ["a tie in aggregated totals for the fewest", multi(tieDoc, "Who has the fewest apples in total across all reports?").replace(` ${number}`, ` ${name}`)],
    ["a tie in aggregated totals for a rank", multi(tieDoc, "Who has the second most apples in total across all reports?").replace(` ${number}`, ` ${name}`)],
    ["a missing named person", multi([alice, bob], "How many apples does ZedAbleAlpha have in total across all reports?")],
    ["a negative difference (name1 below name2)", multi([alice2, bob], "How many more apples does AliceAbleAlpha have than BobAbleAlpha in total across all reports?")],
    ["an unknown ordinal", multi([alice, bob], "Who has the eleventy most apples in total across all reports?").replace(` ${number}`, ` ${name}`)],
    ["a wrong answer contract", multi([alice, bob], "How many apples does AliceAbleAlpha have in total across all reports?").replace(` ${number}`, ` ${name}`)],
    ["a free-form prose question", multi([alice, bob], "What is the capital of France?")],
    ["a missing object in count-above (must refuse, not answer zero)", multi([alice, bob], "How many people have more than 2 oranges in total across all reports?")],
    ["an unsafe threshold integer", multi([alice, bob], "How many people have more than 999999999999999999999999999 apples in total across all reports?")],
    ["the prose single-report header instead of reports", `report:\n${alice}\nq: How many apples does AliceAbleAlpha have? ${number}\na: `],
    ["the long-context header instead of reports", `document:\nAliceAbleAlpha has 4 apples.\nq: How many apples does AliceAbleAlpha have? ${number}\na: `],
  ];
  for (const [label, prompt] of cases) {
    refusalTotal += 1;
    const pageRefused = m.certifiedMultiReport(prompt) === null;
    const independentRefused = ind.independentMultiReportAnswer(prompt) === null;
    if (pageRefused && independentRefused) refusalCount += 1;
    else fail(`${label}: answered instead of refusing (page=${!pageRefused}, independent=${!independentRefused})`);
  }

  // Cross-shape leakage: each layer refuses the other's prompt and certificate.
  const prosePrompt = `report:\n${alice}\nq: How many apples does AliceAbleAlpha have? ${number}\na: `;
  const longPrompt = `document:\nAliceAbleAlpha has 4 apples.\nq: How many apples does AliceAbleAlpha have? ${number}\na: `;
  const multiPrompt = suite[0].prompt;
  const proseCert = m.certifiedProseContext(prosePrompt);
  const longCert = m.certifiedLongContext(longPrompt);
  const multiCert = m.certifiedMultiReport(multiPrompt);
  const crossChecks = [
    ["prose layer refuses multi report prompt", m.certifiedProseContext(multiPrompt) === null],
    ["long-context layer refuses multi report prompt", m.certifiedLongContext(multiPrompt) === null],
    ["multi layer refuses prose report prompt", m.certifiedMultiReport(prosePrompt) === null],
    ["multi layer refuses long-context prompt", m.certifiedMultiReport(longPrompt) === null],
    ["prose verifier refuses multi certificate", m.verifyProseContextCertificate(prosePrompt, multiCert) === false],
    ["multi verifier refuses prose certificate", m.verifyMultiReportCertificate(multiPrompt, proseCert) === false],
    ["multi verifier refuses long-context certificate", m.verifyMultiReportCertificate(multiPrompt, longCert) === false],
    ["independent prose verifier refuses multi prompt", proseInd.independentProseContextAnswer(multiPrompt) === null],
    ["independent multi verifier refuses prose prompt", ind.independentMultiReportAnswer(prosePrompt) === null],
    ["independent multi verifier refuses long-context prompt", ind.independentMultiReportAnswer(longPrompt) === null],
  ];
  for (const [label, refused] of crossChecks) {
    refusalTotal += 1;
    if (refused) refusalCount += 1;
    else fail(`${label}: accepted cross-shape input`);
  }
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
  kind: "rarext.multi-report-eval.v1",
  generatedAt: new Date().toISOString(),
  command: "node tools/rank/eval-multi-report.mjs",
  suite: { n: all.length, certified, pageVerified, independentVerified, families: Object.fromEntries(byFamily) },
  scale: {
    n: scale.length,
    reports: scale[0].reportCount,
    sentences: scale[0].documentLines,
    facts: scale[0].factsCount,
    distractors: scale[0].distractorCount,
    chars: scale[0].documentChars,
    reportChars: scale[0].reportChars,
  },
  mutations: { total: mutationTotal, rejectedByBoth: mutationRejected },
  refusals: { total: refusalTotal, refusedByBoth: refusalCount },
  neuralAlone: { n: neuralN, exact: neuralExact },
  failures,
};
writeFileSync(OUT, JSON.stringify(receipt, null, 2) + "\n");

console.log(`\nMULTI-REPORT JOINS: ${certified}/${all.length} certified-correct · ${pageVerified}/${all.length} page-verified · ${independentVerified}/${all.length} independently re-verified · ${mutationRejected}/${mutationTotal} mutations rejected · ${refusalCount}/${refusalTotal} refusals · ${neuralLine} · ${failures === 0 ? "0 false accepts" : `${failures} FAILURES`}`);
console.log(`wrote ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
