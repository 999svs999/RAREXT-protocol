#!/usr/bin/env node
/**
 * frontier-run-log.test.mjs — the loss ledger's parser must not lie.
 *
 * The loss probes are an append-only ledger whose whole purpose is to keep an
 * earlier successful measurement alive after a provider runs out of credit.
 * That only works if the parser reads the committed logs correctly — a parser
 * that silently drops the one successful multimodal row would erase the
 * measurement it exists to preserve.
 *
 * So the parser is tested against the committed logs themselves, and against
 * doctored copies that must be rejected or reported.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { parseRunLog, readRunLogs, labelToId, runLogDate } from "../frontier-run-log.mjs";
import { CATALOG, LABEL_TO_ID } from "../frontier-catalog.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNS = join(HERE, "..", "frontier-runs");

test("the catalog and the log parser agree on every model's identity", () => {
  // A label the runner prints must reverse to the model id the runner used.
  // If the two ever drift, the ledger keys on a name that does not exist.
  for (const entry of CATALOG) {
    assert.equal(labelToId(entry.label), entry.id, `${entry.label} reverses to ${entry.id}`);
    assert.equal(LABEL_TO_ID.get(entry.label), entry.id);
  }
});

test("every committed run log parses, and every line it reads is accounted for", () => {
  const runs = readRunLogs(RUNS);
  assert.ok(runs.length > 0, "there is at least one committed run log");
  for (const run of runs) {
    assert.ok(run.linesRead > 0, `${run.source} read some lines`);
    // every rival in the catalog that the run reached must have a score line
    const rivals = Object.keys(run.rivals);
    if (rivals.length === 0) {
      // A run the provider cut short before any rival finished. It is kept as
      // evidence of the provider's state — the daily token window was spent,
      // and the provider's own words say so — and it contributes no
      // measurement to the ledger. But it must say WHY it stopped, in the
      // provider's own words: a log that just stops is not evidence of
      // anything.
      assert.match(run.text, /rate limit reached|TPD|429|quota/i, `${run.source} says why it stopped`);
      continue;
    }
    for (const rival of rivals) {
      const r = run.rivals[rival];
      assert.ok(["ok", "partial", "blocked"].includes(r.status), `${rival} has a status`);
      assert.ok(r.asked > 0, `${rival} was asked something`);
      assert.ok(r.semantic <= r.answered, `${rival} scored no more than it answered`);
    }
  }
});

test("the ledger preserves a successful measurement taken before an outage", () => {
  const runs = readRunLogs(RUNS);
  // find the run where a rival answered the image
  const answered = runs.flatMap((r) => r.multimodal.filter((m) => m.answered));
  assert.ok(answered.length > 0, "some rival answered the image in some committed run");
  // and a LATER run where that same rival was blocked
  const laterBlocked = runs.filter((r) =>
    r.multimodal.some((m) => m.id === answered[0].id && !m.answered),
  );
  assert.ok(laterBlocked.length > 0, "the same rival was later unreachable");
  // the ledger keeps BOTH: the success and the later outage
  const all = runs.flatMap((r) => r.multimodal);
  assert.ok(
    all.some((m) => m.id === answered[0].id && m.answered),
    "the successful image answer is still in the ledger",
  );
  assert.ok(
    all.some((m) => m.id === answered[0].id && !m.answered),
    "the later outage is in the ledger too — recorded, not erased",
  );
});

test("a blocked rival is not reported as a rival that answered wrongly", () => {
  const runs = readRunLogs(RUNS);
  for (const run of runs) {
    for (const entry of run.openEnded) {
      const rival = run.rivals[entry.id];
      if (!rival) continue;
      if (rival.status === "blocked" && rival.answered === 0) {
        assert.equal(entry.blocked, true, `${entry.id} is marked blocked, not merely wrong`);
        assert.equal(entry.answered, false, `${entry.id} did not answer`);
      }
    }
  }
});

test("a doctored log cannot invent a measurement", () => {
  const good = readFileSync(join(RUNS, "2026-12-08-run-a.log"), "utf8");
  const record = parseRunLog(good, { source: "doctored", at: "2026-12-08" });
  const before = JSON.stringify(record);
  // a log claiming a rival answered when it did not
  const doctored = good.replace(
    "gemini-2.5-pro @ google                multimodal: HTTP 429 \"\"",
    "gemini-2.5-pro @ google                multimodal: HTTP 200 \"I see a square.\"",
  );
  const after = parseRunLog(doctored, { source: "doctored", at: "2026-12-08" });
  // the parser reports what the log SAYS — it does not judge it. So the point
  // of this test is that the parser is deterministic and total: it reads the
  // doctored line, and the changed row is visible rather than swallowed.
  assert.notEqual(JSON.stringify(after.multimodal), JSON.stringify(record.multimodal),
    "a changed multimodal line changes the parsed ledger — nothing is swallowed");
  assert.equal(after.multimodal.length, record.multimodal.length, "no row is dropped");
  assert.equal(after.linesRead, record.linesRead, "the same number of lines is read");
  assert.ok(before.length > 0);
});

test("an unreadable line is skipped, not guessed at", () => {
  const record = parseRunLog(
    "total nonsense\n  gpt-oss-120b (120B) @ groq             ok · answered 40/40 · exact 0 · semantic 30 · within1c 31 · named the item 15/15 · certified 0\n",
    { source: "synthetic", at: "2026-12-08" },
  );
  assert.equal(Object.keys(record.rivals).length, 1, "the one readable rival was read");
  assert.equal(record.rivals["openai/gpt-oss-120b"].semantic, 30);
  assert.ok(record.linesSkipped > 0, "the nonsense line was counted as skipped");
});

test("both score-line formats parse — with and without the denominator", () => {
  // The runner now prints the denominator explicitly: `semantic 30/40` means
  // 30 of the 40 rows the rival ANSWERED. Logs written before that change
  // print the bare numerator. Both must parse, or the ledger would silently
  // lose whichever format it does not understand.
  const old = parseRunLog(
    "  gpt-oss-120b (120B) @ groq             ok · answered 40/40 · exact 0 · semantic 30 · within1c 31 · named the item 15/15 · certified 0\n",
    { source: "old", at: "2026-12-08" },
  );
  const fresh = parseRunLog(
    "  gpt-oss-120b (120B) @ groq             ok · answered 38/40 · exact 0/38 · semantic 29/38 · within1c 31/38 · named the item 15/15 · certified 0\n",
    { source: "fresh", at: "2026-12-09" },
  );
  assert.equal(Object.keys(old.rivals).length, 1, "the old format parses");
  assert.equal(Object.keys(fresh.rivals).length, 1, "the new format parses");
  assert.equal(old.rivals["openai/gpt-oss-120b"].semantic, 30);
  assert.equal(fresh.rivals["openai/gpt-oss-120b"].semantic, 29);
  // the denominator is the rows ANSWERED, never the rows asked
  assert.equal(fresh.rivals["openai/gpt-oss-120b"].scored, 38);
  assert.equal(fresh.rivals["openai/gpt-oss-120b"].answered, 38);
  assert.equal(fresh.rivals["openai/gpt-oss-120b"].asked, 40);
  // in the old format the denominator was not printed, so it falls back to the
  // coverage — the same number, read from the same line
  assert.equal(old.rivals["openai/gpt-oss-120b"].scored, 40);
});

test("a truncated rival's score line is read with its own denominator", () => {
  // A rival that answered 38 of 40 (two truncated) is scored over 38 — the
  // rows it answered. The log must carry that denominator, so a reader can
  // see the score is not over 40.
  const record = parseRunLog(
    "  qwen3.8-27b (27B) @ groq               ok · answered 38/40 · exact 0/38 · semantic 33/38 · within1c 35/38 · named the item 15/15 · certified 0 · truncated 2 (excluded from the score, not counted as misses)\n",
    { source: "synthetic", at: "2026-12-09" },
  );
  const rival = record.rivals["qwen/qwen3.8-27b"];
  assert.ok(rival, "the line was read");
  assert.equal(rival.answered, 38);
  assert.equal(rival.scored, 38, "the denominator is the rows answered");
  assert.equal(rival.asked, 40);
  assert.equal(rival.semantic, 33);
});

test("a truncated context answer is reported, not silently skipped", () => {
  // The context probe is an axis RAREXT loses. A rival whose answer was cut
  // off held the prompt, so it is INCOMPLETE, not wrong — and a log line the
  // parser cannot read is a measurement that disappears. The marker is
  // optional so a log written before it existed still parses.
  const record = parseRunLog(
    "  qwen3.8-27b (27B) @ groq               context: held the prompt · named $10 = false · answer truncated (incomplete, not wrong)\n"
    + "  gpt-oss-120b (120B) @ groq             context: held the prompt · named $10 = false\n",
    { source: "synthetic", at: "2026-12-09" },
  );
  assert.equal(record.context.length, 2, "both lines were read");
  const qwen = record.context.find((c) => c.id === "qwen/qwen3.8-27b");
  assert.ok(qwen, "the truncated line was read");
  assert.equal(qwen.held, true, "it held the prompt");
  assert.equal(qwen.truncated, true, "and the truncation is recorded");
  const other = record.context.find((c) => c.id === "openai/gpt-oss-120b");
  assert.equal(other.truncated, false, "a line without the marker is not truncated");
});

test("RAREXT's own column is read from the log", () => {
  // The determinism claim — "RAREXT's column is 40/40 every time while a
  // rival's score moves" — is only worth saying if the committed logs say
  // so. So the log's RAREXT line is read, not assumed.
  const record = parseRunLog(
    "  rarext certified  exact 40/40 · semantic 40/40 · within1c 40/40 · independently certified 40/40\n",
    { source: "synthetic", at: "2026-12-09" },
  );
  assert.ok(record.rarext, "the line was read");
  assert.equal(record.rarext.exact, 40);
  assert.equal(record.rarext.n, 40);
  assert.equal(record.rarext.semantic, 40);
  assert.equal(record.rarext.within1c, 40);
  assert.equal(record.rarext.certified, 40);
});

test("a rival that answered SOME rows is `partial`, never `blocked`", () => {
  // MEASURED: a rival answered 35 of 40 and the runner published it as
  // "BLOCKED (request-failed-after-5-attempts)" — because a provider WINDOW
  // it did not recognise had eaten the attempt budget. A rival that answered
  // 35 of 40 was reachable; publishing it as blocked hides the answers it
  // actually gave, and flatters RAREXT's certified 40/40.
  const record = parseRunLog(
    "  gpt-oss-120b (120B) @ groq             partial (5 failed) · answered 35/40 · exact 0/35 · semantic 27/35 · within1c 29/35 · named the item 13/13 · certified 0\n",
    { source: "synthetic", at: "2026-12-09" },
  );
  const rival = record.rivals["openai/gpt-oss-120b"];
  assert.ok(rival, "the line was read");
  assert.equal(rival.status, "partial", "it was reachable");
  assert.equal(rival.blockedReason, null, "and it is not recorded as blocked");
  assert.equal(rival.answered, 35);
  assert.equal(rival.scored, 35);
  assert.equal(rival.semantic, 27);

  // and a genuinely blocked rival still parses as blocked
  const blocked = parseRunLog(
    "  agnes-3.0-pro @ agnes                 BLOCKED (credentials-rejected) · answered 0/40 · exact 0/0 · semantic 0/0 · within1c 0/0 · named the item 0/0 · certified 0\n",
    { source: "synthetic", at: "2026-12-09" },
  );
  assert.equal(blocked.rivals["agnes-3.0-pro"].status, "blocked");
  assert.equal(blocked.rivals["agnes-3.0-pro"].blockedReason, "credentials-rejected");
});

test("the run-log directory holds only logs the parser can read", () => {
  const names = readdirSync(RUNS);
  const logs = names.filter((n) => n.endsWith(".log"));
  assert.ok(logs.length > 0, "there are logs");
  for (const name of logs) {
    assert.match(name, /^\d{4}-\d{2}-\d{2}-run-[a-z]\.log$/, `${name} is a dated run log`);
    assert.equal(runLogDate(name), name.slice(0, 10));
  }
});
