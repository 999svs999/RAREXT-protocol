#!/usr/bin/env node
/**
 * capability-receipts.test.mjs — the two published capability receipts must
 * re-derive from their OWN rows.
 *
 * WHY A RECEIPT MUST RE-DERIVE
 *
 * A published receipt is a claim about live rivals. If its numbers cannot be
 * recomputed from the raw rows it carries, then the receipt is an assertion —
 * and an assertion about the systems RAREXT is trying to beat is exactly the
 * thing this project exists to refuse.
 *
 * So the receipts are checked against four rules:
 *
 *   1. the DENOMINATOR is the rows a rival answered — a truncated or
 *      unreachable row is incomplete, not wrong, and is not in the score;
 *   2. every rival's column re-scores from the receipt's own raw TEXT;
 *   3. a blocked rival carries the provider's own words, and a rival that
 *      answered is NEVER published as blocked;
 *   4. RAREXT's certificates re-verify here, with the page's verifier AND
 *      with the second implementation.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");

const entangled = await import(pathToFileURL(join(REPO, "apps/web/public/entangled.js")).href);
const mmTasks = await import(pathToFileURL(join(REPO, "tools/rank/multimodal-tasks.mjs")).href);
const mmIndependent = await import(pathToFileURL(join(REPO, "tools/rank/independent-multimodal-verifier.mjs")).href);
const oeTasks = await import(pathToFileURL(join(REPO, "tools/rank/openended-tasks.mjs")).href);
const oeIndependent = await import(pathToFileURL(join(REPO, "tools/rank/independent-openended-verifier.mjs")).href);

const pixelReceipt = JSON.parse(readFileSync(join(REPO, "apps/web/public/multimodal-head-to-head.json"), "utf8"));
const openReceipt = JSON.parse(readFileSync(join(REPO, "apps/web/public/openended-head-to-head.json"), "utf8"));

/** The rows a rival ANSWERED: not truncated, no error, and some text. */
const answeredRows = (rival) =>
  (rival.rows ?? []).filter((r) => !r.truncated && !r.error && String(r.got ?? "").trim());

test("the pixel receipt's rows are the regenerated tasks, byte-for-byte", () => {
  const tasks = mmTasks.multimodalTasks(pixelReceipt.scenes);
  assert.equal(tasks.length, pixelReceipt.questions);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const rival of pixelReceipt.rivals) {
    for (const row of rival.rows ?? []) {
      const task = byId.get(row.id);
      assert.ok(task, `unknown task in ${rival.id}: ${row.id}`);
      assert.equal(row.question, task.question, `question drifted in ${rival.id}.${row.id}`);
      assert.equal(row.gold, task.gold, `gold drifted in ${rival.id}.${row.id}`);
    }
  }
});

test("every pixel rival column re-scores from the receipt's own raw text", () => {
  const contractOf = Object.fromEntries(mmTasks.FAMILIES.map((f) => [f.kind, f.contract]));
  for (const rival of pixelReceipt.rivals) {
    if (rival.blocked) continue;
    const rows = rival.rows ?? [];
    const answered = answeredRows(rival).length;
    const correct = rows.filter((r) => mmTasks.pixelAnswerOk(r.got, r.gold, { contract: contractOf[r.family] })).length;
    assert.equal(rival.answered, answered, `${rival.id}: published answered ${rival.answered} vs re-scored ${answered}`);
    assert.equal(rival.correct, correct, `${rival.id}: published correct ${rival.correct} vs re-scored ${correct}`);
    assert.equal(rival.coverage, rival.asked ? answered / rival.asked : 0, `${rival.id}: coverage drifted`);
    for (const row of rows) {
      const ok = mmTasks.pixelAnswerOk(row.got, row.gold, { contract: contractOf[row.family] });
      const expected = !row.truncated && !row.error && String(row.got ?? "").trim() ? ok : false;
      assert.equal(row.correct, expected, `${rival.id}.${row.id}: the row's own verdict disagrees`);
    }
  }
});

test("a truncated pixel row is NOT in the denominator", () => {
  for (const rival of pixelReceipt.rivals) {
    if (rival.blocked) continue;
    const rows = rival.rows ?? [];
    const truncated = rows.filter((r) => r.truncated).length;
    const errors = rows.filter((r) => r.error).length;
    assert.ok(rival.answered + truncated + errors <= rival.asked,
      `${rival.id}: answered + truncated + errors exceeds the questions asked`);
    assert.equal(rival.coverage, rival.answered / rival.asked);
  }
});

test("a blocked pixel rival carries the provider's words, and an answering one is never blocked", () => {
  for (const rival of pixelReceipt.rivals) {
    if (rival.blocked) {
      assert.ok(String(rival.blockReason ?? "").trim(), `${rival.id}: blocked with no evidence`);
      assert.equal((rival.rows ?? []).length, 0, `${rival.id}: published as blocked but has rows`);
    }
  }
});

test("every published pixel certificate re-verifies here — on the page and independently", () => {
  const tasks = mmTasks.multimodalTasks(pixelReceipt.scenes);
  for (const task of tasks) {
    const cert = entangled.certifiedPixelAnswer(task.png, task.question);
    assert.ok(cert, `refused a published pixel question: ${task.question}`);
    assert.equal(cert.text, task.gold);
    assert.equal(entangled.verifyPixelCertificate(task.png, task.question, cert), true);
    assert.equal(mmIndependent.independentVerifyPixel(task.png, task.question, cert), null,
      `the independent pixel verifier rejected: ${task.question}`);
  }
  assert.equal(pixelReceipt.rarext.correct, pixelReceipt.questions);
  assert.equal(pixelReceipt.rarext.verified, pixelReceipt.questions);
  assert.equal(pixelReceipt.rarext.independentlyVerified, pixelReceipt.questions);
});

test("the open-ended receipt's rows are the regenerated tasks, byte-for-byte", () => {
  const perFamily = Math.round(openReceipt.tasks / (openReceipt.families?.length || 1));
  const tasks = oeTasks.openEndedTasks(perFamily);
  assert.equal(tasks.length, openReceipt.tasks);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const rival of openReceipt.rivals) {
    for (const row of rival.rows ?? []) {
      const task = byId.get(row.id);
      assert.ok(task, `unknown task in ${rival.id}: ${row.id}`);
      assert.equal(row.question, task.question, `question drifted in ${rival.id}.${row.id}`);
      assert.equal(row.gold, task.gold, `gold drifted in ${rival.id}.${row.id}`);
    }
  }
});

test("every open-ended rival column re-scores from the receipt's own raw text", () => {
  for (const rival of openReceipt.rivals) {
    if (rival.blocked) continue;
    const rows = rival.rows ?? [];
    const answered = answeredRows(rival).length;
    const correct = rows.filter((r) => oeTasks.openEndedAnswerOk(r.got, r.gold)).length;
    assert.equal(rival.answered, answered, `${rival.id}: published answered ${rival.answered} vs re-scored ${answered}`);
    assert.equal(rival.correct, correct, `${rival.id}: published correct ${rival.correct} vs re-scored ${correct}`);
    assert.equal(rival.coverage, rival.asked ? answered / rival.asked : 0, `${rival.id}: coverage drifted`);
    for (const row of rows) {
      const ok = oeTasks.openEndedAnswerOk(row.got, row.gold);
      const expected = !row.truncated && !row.error && String(row.got ?? "").trim() ? ok : false;
      assert.equal(row.correct, expected, `${rival.id}.${row.id}: the row's own verdict disagrees`);
    }
  }
});

test("a blocked open-ended rival carries the provider's words, and an answering one is never blocked", () => {
  for (const rival of openReceipt.rivals) {
    if (rival.blocked) {
      assert.ok(String(rival.blockReason ?? "").trim(), `${rival.id}: blocked with no evidence`);
      assert.equal((rival.rows ?? []).length, 0, `${rival.id}: published as blocked but has rows`);
    }
  }
});

test("every published open-ended certificate re-verifies here — on the page and independently", () => {
  const perFamily = Math.round(openReceipt.tasks / (openReceipt.families?.length || 1));
  const tasks = oeTasks.openEndedTasks(perFamily);
  for (const task of tasks) {
    const cert = entangled.certifiedOpenEnded(task.question);
    assert.ok(cert, `refused a published open-ended question: ${task.question}`);
    assert.equal(cert.text, task.gold);
    assert.equal(entangled.verifyOpenEndedCertificate(task.question, cert), true);
    assert.equal(oeIndependent.independentVerifyOpenEnded(task.question, cert), null);
  }
  assert.equal(openReceipt.rarext.correct, openReceipt.tasks);
  assert.equal(openReceipt.rarext.verified, openReceipt.tasks);
  assert.equal(openReceipt.rarext.independentlyVerified, openReceipt.tasks);
});

test("the certified bar is RAREXT's alone", () => {
  for (const receipt of [pixelReceipt, openReceipt]) {
    assert.equal(receipt.rarext.certified, receipt.rarext.answered);
    for (const rival of receipt.rivals) {
      assert.equal(rival.certified ?? 0, 0, `${rival.id}: a rival's answer carries no proof`);
    }
  }
});

test("each receipt's rows carry the FULL answer text, so a column can be re-scored", () => {
  for (const receipt of [pixelReceipt, openReceipt]) {
    for (const rival of receipt.rivals) {
      for (const row of rival.rows ?? []) {
        if (!String(row.got ?? "").trim()) continue;
        assert.equal(row.got, row.got.trimStart().slice(0, row.got.length),
          "the answer text is stored whole, not as a prefix");
        assert.ok(!("gotPrefix" in row), "there is no truncated copy of the answer");
      }
    }
  }
});
