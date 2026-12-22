#!/usr/bin/env node
/**
 * multi-report.test.mjs — certified joins across independent prose reports.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const page = await import(pathToFileURL(join(REPO, "apps/web/public/entangled.js")).href);
const generator = await import(pathToFileURL(join(REPO, "tools/rank/multi-report-tasks.mjs")).href);
const independent = await import(pathToFileURL(join(REPO, "tools/rank/independent-multi-report-verifier.mjs")).href);

const CONTRACT_TEXT = {
  number: "answer with only the number.",
  name: "answer with only the name.",
};
const multiPrompt = (documents, question, contract = "number") =>
  `reports:\n${documents.join("\n---\n")}\nq: ${question} ${CONTRACT_TEXT[contract]}\na: `;

function chunksOf(prompt) {
  const at = prompt.indexOf("reports:\n") + "reports:\n".length;
  const document = prompt.slice(at, prompt.lastIndexOf("\nq: "));
  return document.split("\n---\n");
}

test("every multi-report family certifies and independently re-verifies", () => {
  const tasks = generator.multiReportTasks(3);
  assert.equal(tasks.length, generator.FAMILIES.length * 3);
  for (const task of tasks) {
    const cert = page.certifiedMultiReport(task.prompt);
    assert.ok(cert, `refused its own reports: ${task.id}`);
    assert.equal(cert.text, task.gold, `wrong answer: ${task.id}`);
    assert.equal(cert.proof.shape, "multi-report");
    assert.equal(cert.proof.kind, task.family);
    assert.equal(page.verifyMultiReportCertificate(task.prompt, cert), true);
    assert.equal(independent.independentVerifyMultiReport(task.prompt, cert), null,
      `independent verifier refused: ${task.id}`);
    assert.equal(generator.multiReportAnswerOk(cert.text, task.gold, task.contract), true);

    const chunks = chunksOf(task.prompt);
    assert.equal(chunks.length, task.reportCount);
    assert.ok(chunks.length >= 2, "a multi-report prompt needs at least two reports");
    assert.equal(cert.proof.reports.length, task.reportCount);
    const reportLines = chunks.map((chunk) => chunk.split("\n"));
    for (let i = 0; i < chunks.length; i += 1) {
      const entry = cert.proof.reports[i];
      assert.equal(entry.document, page.sha256HexSync(chunks[i]), `report digest: ${task.id}`);
      assert.equal(entry.lines, reportLines[i].length, `report lines: ${task.id}`);
      assert.equal(entry.chars, chunks[i].length, `report chars: ${task.id}`);
      assert.deepEqual(entry.distractors, task.reports[i].distractors, `report distractors: ${task.id}`);
    }
    assert.deepEqual(cert.proof.distractors, task.distractors, `aggregate distractors: ${task.id}`);
    const aggregate = Object.values(cert.proof.distractors).reduce((a, b) => a + b, 0);
    assert.equal(aggregate, task.distractorCount, `distractor census total: ${task.id}`);
    assert.equal(cert.proof.prompt, page.sha256HexSync(task.prompt));

    const parsed = page.parseMultiReportPrompt(task.prompt);
    assert.ok(parsed);
    assert.equal(parsed.reports.length, task.reportCount);
    const computed = page.computeMultiReportAnswer(parsed);
    assert.equal(computed.text, task.gold);
    assert.deepEqual(computed.selection, cert.proof.selection);

    assert.ok(cert.proof.selection.length > 0);
    for (let i = 0; i < cert.proof.selection.length; i += 1) {
      const [report, line] = cert.proof.selection[i];
      assert.ok(Number.isInteger(report) && report >= 0 && report < chunks.length);
      assert.ok(Number.isInteger(line) && line >= 0 && line < reportLines[report].length);
      assert.match(reportLines[report][line], / stall has \d+ [a-z]+ for sale\.$/,
        `selection pointed at a non-fact line: ${task.id}`);
      if (i > 0) {
        const [prevReport, prevLine] = cert.proof.selection[i - 1];
        assert.ok(prevReport < report || (prevReport === report && prevLine < line),
          `selection must be sorted and unique: ${task.id}`);
      }
    }
  }
});

test("a question really joins facts across reports (lookup, reports, max/min/rank, total, count, difference)", () => {
  const report0 = [
    "The AliceAbleAlpha stall has 3 apples for sale.",
    "The weather is sunny today.",
    "The BobAbleAlpha stall has 4 apples for sale.",
  ].join("\n");
  const report1 = [
    "The AliceAbleAlpha stall has 4 apples for sale.",
    "The BobAbleAlpha stall has 5 apples for sale.",
    "A band plays jazz near the gate.",
  ].join("\n");
  const allPairs = [[0, 0], [0, 2], [1, 0], [1, 1]];
  const cases = [
    ["How many apples does AliceAbleAlpha have in total across all reports?", "number", "7", [[0, 0], [1, 0]]],
    ["In how many reports does AliceAbleAlpha have apples?", "number", "2", [[0, 0], [1, 0]]],
    ["Who has the most apples in total across all reports?", "name", "BobAbleAlpha", allPairs],
    ["Who has the fewest apples in total across all reports?", "name", "AliceAbleAlpha", allPairs],
    ["How many apples are there in total across all reports?", "number", "16", allPairs],
    ["Who has the second most apples in total across all reports?", "name", "AliceAbleAlpha", allPairs],
    ["How many people have more than 7 apples in total across all reports?", "number", "1", allPairs],
    ["How many more apples does BobAbleAlpha have than AliceAbleAlpha in total across all reports?", "number", "2", allPairs],
  ];
  for (const [question, contract, gold, selection] of cases) {
    const prompt = multiPrompt([report0, report1], question, contract);
    const cert = page.certifiedMultiReport(prompt);
    assert.ok(cert, `refused: ${question}`);
    assert.equal(cert.text, gold, question);
    assert.deepEqual(cert.proof.selection, selection, question);
    assert.equal(page.verifyMultiReportCertificate(prompt, cert), true);
    assert.equal(independent.independentVerifyMultiReport(prompt, cert), null, question);
    assert.equal(independent.independentMultiReportAnswer(prompt), gold, question);
    // The per-report partial answers are different from the joined answer,
    // so a reader that only saw one report cannot certify the result.
    assert.equal(page.certifiedProseContext(`report:\n${report0}\nq: How many apples does AliceAbleAlpha have? answer with only the number.\na: `).text, "3");
    assert.equal(page.certifiedProseContext(`report:\n${report1}\nq: How many apples does AliceAbleAlpha have? answer with only the number.\na: `).text, "4");
  }
  // name1 below name2 refuses instead of reporting a negative difference.
  const negative = multiPrompt([report0, report1],
    "How many more apples does AliceAbleAlpha have than BobAbleAlpha in total across all reports?");
  assert.equal(page.certifiedMultiReport(negative), null);
  assert.equal(independent.independentMultiReportAnswer(negative), null);
});

test("a 10,000-sentence / 5-report prompt commits to every report and re-verifies", () => {
  const tasks = generator.multiReportScaleTasks();
  assert.equal(tasks.length, 8);
  assert.equal(tasks[0].reportCount, 5);
  assert.equal(tasks[0].documentLines, 10000);
  assert.equal(tasks[0].factsCount, 6000);
  assert.equal(tasks[0].distractorCount, 4000);
  assert.equal(tasks[0].factsCount + tasks[0].distractorCount, tasks[0].documentLines);
  assert.ok(tasks[0].documentChars > 400000);
  for (const task of tasks) {
    const cert = page.certifiedMultiReport(task.prompt);
    assert.ok(cert, `refused the scale prompt: ${task.id}`);
    assert.equal(cert.text, task.gold);
    assert.equal(cert.proof.reports.length, 5);
    const chunks = chunksOf(task.prompt);
    assert.equal(chunks.length, 5);
    let lines = 0;
    let chars = 0;
    for (let i = 0; i < 5; i += 1) {
      const entry = cert.proof.reports[i];
      assert.equal(entry.document, page.sha256HexSync(chunks[i]));
      assert.equal(entry.lines, chunks[i].split("\n").length);
      assert.equal(entry.chars, chunks[i].length);
      assert.deepEqual(entry.distractors, task.reports[i].distractors);
      lines += entry.lines;
      chars += entry.chars;
    }
    assert.equal(lines, 10000);
    assert.equal(chars, task.reportChars);
    assert.equal(Object.values(cert.proof.distractors).reduce((a, b) => a + b, 0), 4000);
    assert.deepEqual(cert.proof.distractors, task.distractors);
    assert.equal(page.verifyMultiReportCertificate(task.prompt, cert), true);
    assert.equal(independent.independentVerifyMultiReport(task.prompt, cert), null);
    assert.equal(independent.independentMultiReportAnswer(task.prompt), task.gold);
  }
  const lookup = tasks.find((task) => task.family === "multi-fact-lookup");
  const lookupCert = page.certifiedMultiReport(lookup.prompt);
  const touched = new Set(lookupCert.proof.selection.map(([report]) => report));
  assert.ok(touched.size >= 2, "the lookup must draw evidence from multiple reports");
  assert.ok(lookupCert.proof.selection.length >= 2);
  const total = tasks.find((task) => task.family === "multi-fact-total");
  const totalCert = page.certifiedMultiReport(total.prompt);
  assert.equal(totalCert.proof.selection.length, 6000);
  for (const family of ["multi-fact-max-name", "multi-fact-min-name", "multi-fact-rank-name", "multi-fact-count-above"]) {
    const task = tasks.find((entry) => entry.family === family);
    const cert = page.certifiedMultiReport(task.prompt);
    assert.equal(cert.proof.selection.length, 6000, `${family} selection must cover all object facts`);
  }
});

test("a mutated certificate or a mutated report is refused by both verifiers", () => {
  const task = generator.multiReportTasks(1).find((entry) => entry.family === "multi-fact-lookup");
  const cert = page.certifiedMultiReport(task.prompt);
  assert.ok(cert);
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
    (c) => { c.proof.params.object = "oranges"; },
    (c) => { c.proof.kind = c.proof.kind.replace(/^multi-/, ""); },
    (c) => { c.proof.shape = "prose-context"; },
    (c) => { c.proof.document = "0".repeat(64); },
    (c) => { c.proof.distractors.weather += 1; },
    (c) => { delete c.proof.distractors.band; },
    (c) => { delete c.proof.contract; },
    (c) => { c.extra = true; },
  ];
  for (const mutate of mutations) {
    const changed = JSON.parse(JSON.stringify(cert));
    mutate(changed);
    assert.equal(page.verifyMultiReportCertificate(task.prompt, changed), false);
    assert.notEqual(independent.independentVerifyMultiReport(task.prompt, changed), null);
  }

  // Moving a distractor line across the separator keeps the answer but changes
  // the report bytes the proof binds, so the old certificate no longer fits.
  const report0 = [
    "The AliceAbleAlpha stall has 3 apples for sale.",
    "The BobAbleAlpha stall has 4 apples for sale.",
  ].join("\n");
  const report1 = [
    "The AliceAbleAlpha stall has 4 apples for sale.",
    "The BobAbleAlpha stall has 5 apples for sale.",
    "The weather is sunny today.",
  ].join("\n");
  const question = "How many apples are there in total across all reports?";
  const oldPrompt = multiPrompt([report0, report1], question);
  const oldCert = page.certifiedMultiReport(oldPrompt);
  const moved0 = `${report0}\nThe weather is sunny today.`;
  const moved1 = report1.split("\n").filter((line) => !line.startsWith("The weather")).join("\n");
  const newPrompt = multiPrompt([moved0, moved1], question);
  const newCert = page.certifiedMultiReport(newPrompt);
  assert.ok(oldCert && newCert);
  assert.equal(newCert.text, oldCert.text);
  assert.notEqual(newCert.proof.reports[0].document, oldCert.proof.reports[0].document);
  assert.equal(page.verifyMultiReportCertificate(oldPrompt, oldCert), true);
  assert.equal(page.verifyMultiReportCertificate(newPrompt, oldCert), false);
  assert.notEqual(independent.independentVerifyMultiReport(newPrompt, oldCert), null);
  assert.equal(page.verifyMultiReportCertificate(newPrompt, newCert), true);
  assert.equal(independent.independentVerifyMultiReport(newPrompt, newCert), null);

  // Changing a fact inside one report is a new valid prompt with a new answer,
  // and both verifiers reject the old certificate against it.
  const changedPrompt = oldPrompt.replace(
    "The AliceAbleAlpha stall has 3 apples for sale.",
    "The AliceAbleAlpha stall has 8 apples for sale.",
  );
  assert.equal(page.verifyMultiReportCertificate(changedPrompt, oldCert), false);
  assert.notEqual(independent.independentVerifyMultiReport(changedPrompt, oldCert), null);
  const changedCert = page.certifiedMultiReport(changedPrompt);
  assert.equal(changedCert.text, String(Number(oldCert.text) + 5));
  assert.equal(page.verifyMultiReportCertificate(changedPrompt, changedCert), true);
  assert.equal(independent.independentVerifyMultiReport(changedPrompt, changedCert), null);
});

test("ambiguous, malformed, out-of-fragment and cross-shape inputs are refused", () => {
  const alice = "The AliceAbleAlpha stall has 4 apples for sale.";
  const bob = "The BobAbleAlpha stall has 9 apples for sale.";
  const tie = [
    "The AliceAbleAlpha stall has 3 apples for sale.\nThe BobAbleAlpha stall has 5 apples for sale.",
    "The AliceAbleAlpha stall has 2 apples for sale.",
  ];
  const number = CONTRACT_TEXT.number;
  const name = CONTRACT_TEXT.name;
  const refused = [
    `reports:\n${alice}\nq: How many apples does AliceAbleAlpha have in total across all reports? ${number}\na: `,
    multiPrompt(["", alice, bob], "How many apples are there in total across all reports?"),
    multiPrompt([alice, bob, ""], "How many apples are there in total across all reports?"),
    multiPrompt([alice, "", bob], "How many apples are there in total across all reports?"),
    multiPrompt(["AliceAbleAlpha sells 4 apples for sale.", bob], "How many apples are there in total across all reports?"),
    multiPrompt([`${alice}\nThe AliceAbleAlpha stall has 6 apples for sale.`, bob],
      "How many apples does AliceAbleAlpha have in total across all reports?"),
    multiPrompt([`${alice}\nThe AliceAbleAlpha stall has 4 apples for sale.`, bob],
      "How many apples does AliceAbleAlpha have in total across all reports?"),
    multiPrompt([`${alice}\nThe weather is sunny and warm today.`, bob],
      "How many apples does AliceAbleAlpha have in total across all reports?"),
    multiPrompt([`${alice}\nThe market opens at 13 in the morning.`, bob],
      "How many apples does AliceAbleAlpha have in total across all reports?"),
    multiPrompt([`${alice}\nThe market opens at 0 in the morning.`, bob],
      "How many apples does AliceAbleAlpha have in total across all reports?"),
    multiPrompt(tie, "Who has the most apples in total across all reports?", "name"),
    multiPrompt(tie, "Who has the fewest apples in total across all reports?", "name"),
    multiPrompt(tie, "Who has the second most apples in total across all reports?", "name"),
    multiPrompt([alice, bob], "How many apples does ZedAbleAlpha have in total across all reports?"),
    multiPrompt([
      "The AliceAbleAlpha stall has 2 apples for sale.",
      "The BobAbleAlpha stall has 6 apples for sale.",
    ], "How many more apples does AliceAbleAlpha have than BobAbleAlpha in total across all reports?"),
    multiPrompt([alice, bob], "Who has the eleventy most apples in total across all reports?", "name"),
    multiPrompt([alice, bob], "How many apples does AliceAbleAlpha have in total across all reports?", "name"),
    multiPrompt([alice, bob], "Who has the most apples in total across all reports?", "number"),
    multiPrompt([alice, bob], "What is the capital of France?"),
    multiPrompt([alice, bob], "How many people have more than 2 oranges in total across all reports?"),
    multiPrompt([alice, bob], "How many people have more than 999999999999999999999999999 apples in total across all reports?"),
    `report:\n${alice}\nq: How many apples does AliceAbleAlpha have? ${number}\na: `,
    `document:\nAliceAbleAlpha has 4 apples.\nq: How many apples does AliceAbleAlpha have? ${number}\na: `,
    `reports:\n${alice}\n---\n${bob}\nq: How many apples are there in total across all reports? ${number}`,
  ];
  for (const prompt of refused) {
    assert.equal(page.certifiedMultiReport(prompt), null, `page accepted: ${prompt.slice(0, 110)}`);
    assert.equal(independent.independentMultiReportAnswer(prompt), null, `independent accepted: ${prompt.slice(0, 110)}`);
  }

  // Cross-shape prompts and certificates are refused in both directions.
  const prosePrompt = `report:\n${alice}\nq: How many apples does AliceAbleAlpha have? ${number}\na: `;
  const longPrompt = `document:\nAliceAbleAlpha has 4 apples.\nq: How many apples does AliceAbleAlpha have? ${number}\na: `;
  const multi = generator.multiReportTasks(1)[0].prompt;
  const proseCert = page.certifiedProseContext(prosePrompt);
  const longCert = page.certifiedLongContext(longPrompt);
  const multiCert = page.certifiedMultiReport(multi);
  assert.ok(proseCert && longCert && multiCert);
  assert.equal(page.certifiedMultiReport(prosePrompt), null);
  assert.equal(page.certifiedMultiReport(longPrompt), null);
  assert.equal(page.certifiedProseContext(multi), null);
  assert.equal(page.certifiedLongContext(multi), null);
  assert.equal(page.verifyMultiReportCertificate(multi, proseCert), false);
  assert.equal(page.verifyProseContextCertificate(prosePrompt, multiCert), false);
  assert.equal(page.verifyMultiReportCertificate(multi, longCert), false);
  assert.equal(page.verifyLongContextCertificate(longPrompt, multiCert), false);
  assert.notEqual(independent.independentVerifyMultiReport(multi, proseCert), null);
  assert.notEqual(independent.independentVerifyMultiReport(multi, longCert), null);
  assert.notEqual(independent.independentVerifyMultiReport(prosePrompt, proseCert), null);
  assert.equal(independent.independentMultiReportAnswer(prosePrompt), null);
  assert.equal(independent.independentMultiReportAnswer(longPrompt), null);
});

test("distractors in every report are parsed, not ignored: removing them changes the proof", () => {
  const task = generator.multiReportTasks(1).find((entry) => entry.family === "multi-fact-total");
  const cert = page.certifiedMultiReport(task.prompt);
  assert.ok(cert);
  assert.ok(task.distractorCount > 0);
  const chunks = chunksOf(task.prompt);
  const cleanChunks = chunks.map((chunk) => chunk.split("\n")
    .filter((line) => / stall has \d+ [a-z]+ for sale\.$/.test(line))
    .join("\n"));
  const question = task.prompt.slice(task.prompt.lastIndexOf("\nq: "));
  const cleanPrompt = `reports:\n${cleanChunks.join("\n---\n")}${question}`;
  const cleanCert = page.certifiedMultiReport(cleanPrompt);
  assert.ok(cleanCert);
  assert.equal(cleanCert.text, cert.text, "distractors must not change the answer");
  assert.deepEqual(cleanCert.proof.distractors, { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 });
  for (const entry of cleanCert.proof.reports) {
    assert.deepEqual(entry.distractors, { band: 0, close: 0, lanterns: 0, open: 0, weather: 0 });
  }
  for (let i = 0; i < chunks.length; i += 1) {
    assert.notEqual(cleanCert.proof.reports[i].document, cert.proof.reports[i].document);
    assert.ok(cleanCert.proof.reports[i].lines < cert.proof.reports[i].lines);
  }
  assert.equal(page.verifyMultiReportCertificate(cleanPrompt, cert), false);
  assert.notEqual(independent.independentVerifyMultiReport(cleanPrompt, cert), null);
  assert.equal(page.verifyMultiReportCertificate(cleanPrompt, cleanCert), true);
  assert.equal(independent.independentVerifyMultiReport(cleanPrompt, cleanCert), null);
  assert.equal(independent.independentMultiReportAnswer(cleanPrompt), cert.text);
  assert.equal(independent.independentVerifyMultiReport(task.prompt, cert), null);
});

test("the generator's fact table has unique global totals and no duplicate per-report cell", () => {
  for (const [seed, factCount, reportCount] of [[111, 18, 3], [222, 25, 4], [333, 14, 2]]) {
    const document = generator.makeMultiReportDocument(factCount, reportCount, seed, "apples", 7);
    assert.equal(document.facts.length, factCount);
    assert.equal(document.reports.length, reportCount);
    assert.equal(document.reportCount, reportCount);
    assert.equal(document.distractorCount, 7);
    assert.equal(document.lineCount, document.reports.reduce((sum, report) => sum + report.lineCount, 0));
    const cells = new Set();
    const totals = new Map();
    for (const fact of document.facts) {
      const cell = `${fact.report}|${fact.name}|${fact.object}`;
      assert.ok(!cells.has(cell), `duplicate (name, object) in one report: ${cell}`);
      cells.add(cell);
      assert.equal(document.reports[fact.report].lines[fact.line],
        `The ${fact.name} stall has ${fact.count} ${fact.object} for sale.`);
      assert.ok(Number.isInteger(fact.count) && fact.count > 0);
      totals.set(fact.name, (totals.get(fact.name) ?? 0) + fact.count);
    }
    assert.equal(totals.size, Math.max(reportCount, Math.ceil(factCount / 2)));
    const values = [...totals.values()];
    assert.equal(new Set(values).size, values.length, "global totals must be unique");
    for (const report of document.reports) {
      assert.ok(report.facts.length >= 1, "every report must carry at least one fact");
      const distractors = Object.values(report.distractors).reduce((a, b) => a + b, 0);
      assert.equal(report.lineCount, report.facts.length + distractors);
    }
    assert.equal(Object.values(document.distractors).reduce((a, b) => a + b, 0), 7);
  }
});
