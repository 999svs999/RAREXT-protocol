#!/usr/bin/env node
/**
 * frontier-run-log.mjs — parse a raw frontier run log into a structured record.
 *
 * WHY THIS EXISTS
 *
 * The published receipt carries an append-only ledger of the three loss probes
 * (`losses.history`). A provider that runs out of credit must never erase the
 * measurement it gave while it was reachable — that is the whole point of
 * naming the losses honestly.
 *
 * A ledger inside the receipt is only as durable as the receipt. So the
 * receipts' ledger is RE-DERIVED from the committed raw run logs under
 * `tools/rank/frontier-runs/`, and this file is the parser that does it. The
 * logs are the evidence: every number here comes out of a line a reader can
 * open and read.
 *
 * The log format is the console output of
 * `tools/rank/eval-frontier-head-to-head.mjs`, for example:
 *
 *   agnes-3.0-pro @ agnes                  ok · answered 40/40 · exact 0 · semantic 31 · within1c 32 · named the item 11/15 · certified 0
 *   agnes-3.0-pro @ agnes                  open-ended: 4/4 correct (this is where the rival beats RAREXT)
 *   agnes-3.0-pro @ agnes                  context: held the prompt · named $10 = false
 *   agnes-3.0-pro @ agnes                  multimodal: HTTP 200 "\n\nA solid red square."
 *
 * The parser is deliberately dumb and total: a line it cannot understand is
 * skipped, never guessed at, and the returned record says which lines it read.
 *
 *   node tools/rank/frontier-run-log.mjs tools/rank/frontier-runs/2026-12-08-run-a.log
 */
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { LABEL_TO_ID } from "./frontier-catalog.mjs";

/**
 * The label the runner printed → the model id it stands for.
 *
 * The mapping comes from the ONE catalog (`frontier-catalog.mjs`), which the
 * runner also imports — so the two can never drift. A label that is not in the
 * catalog is returned unchanged and flagged: an unknown label is a fact the
 * ledger must not silently normalise.
 */
export const labelToId = (label) => {
  const trimmed = String(label).trim();
  const known = LABEL_TO_ID.get(trimmed);
  if (known) return known;
  // fall back to the part before the provider suffix, but mark it unknown
  const at = trimmed.lastIndexOf(" @ ");
  return at < 0 ? trimmed : trimmed.slice(0, at).trim();
};

/** true when the label was found in the catalog. */
export const isKnownLabel = (label) => LABEL_TO_ID.has(String(label).trim());

// RAREXT's own column, as printed once per run. It is read so the
// determinism claim can be derived from the committed logs.
const RAREXT_CERTIFIED_LINE = /^\s{2}rarext certified\s+exact (\d+)\/(\d+) · semantic (\d+)\/(\d+) · within1c (\d+)\/(\d+) · independently certified (\d+)/;

// The rival's own score line, as printed once per rival.
//
// The denominator is printed explicitly: `semantic 30/40` means 30 of the 40
// rows the rival ANSWERED. The older format printed the bare numerator
// (`semantic 30`), so both are accepted — a log from before the change still
// parses, and a log from after it parses too. A line that matches neither is
// skipped, never guessed at.
//
// The status word matters as much as the numbers:
//   ok       — every row answered
//   partial  — some rows answered, some failed (the rival WAS reachable)
//   BLOCKED  — the endpoint was gone; no row was answered
// A rival that answered 35 of 40 is `partial`, never `blocked`.
const RIVAL_LINE = /^\s{2}(.+?)\s+(ok|partial(?: \(\d+ failed\))?|BLOCKED \(([^)]+)\)) · answered (\d+)\/(\d+) · exact (\d+)(?:\/(\d+))? · semantic (\d+)(?:\/(\d+))? · within1c (\d+)(?:\/(\d+))? · named the item (\d+)\/(\d+) · certified (\d+)/;
// The loss probes.
// The loss probes.
//
// The open-ended line prints the score over the rows the rival ANSWERED
// (`4/4 correct`), so a truncated answer is excluded from the denominator
// rather than counted as a miss — the same rule the composition class uses.
// Older logs printed the bare numerator (`4/4` was always out of 4), so both
// are accepted.
const OPEN_ENDED_LINE = /^\s{2}(.+?)\s+open-ended: (\d+)\/(\d+) correct( · (\d+) truncated \(excluded, not counted as misses\))?/;
// The context probe. A rival that HELD the prompt is the measurement; a
// truncated answer is INCOMPLETE, so it carries a marker and is not counted
// as a wrong answer. The marker is optional, so a log written before it
// existed still parses.
const CONTEXT_HELD_LINE = /^\s{2}(.+?)\s+context: held the prompt · named \$10 = (true|false)( · answer truncated \(incomplete, not wrong\))?/;
const CONTEXT_ERROR_LINE = /^\s{2}(.+?)\s+context: ERROR (.*)$/;
const MULTIMODAL_LINE = /^\s{2}(.+?)\s+multimodal: HTTP (\d+) (.*)$/;

/**
 * Parse one raw run log.
 *
 * @param {string} text      the log's bytes
 * @param {object} [opts]
 * @param {string} [opts.source]  where the log came from (a path)
 * @param {string} [opts.at]      the date the run happened (from the file name)
 * @returns {{source:string, at:string, rarext:object|null, rivals:object, openEnded:object[], context:object[], multimodal:object[], linesRead:number, linesSkipped:number}}
 */
export function parseRunLog(text, { source = "run log", at = null } = {}) {
  const rivals = {};
  const openEnded = [];
  const context = [];
  const multimodal = [];
  let rarext = null;
  let linesRead = 0;
  let linesSkipped = 0;

  for (const line of text.split("\n")) {
    if (!line.trim()) continue;

    // RAREXT's own column, as printed once per run. It is read so the
    // determinism claim can be derived from the committed logs rather than
    // typed: "RAREXT's column is 40/40 every time" is only worth saying if
    // the logs say so.
    const self = RAREXT_CERTIFIED_LINE.exec(line);
    if (self) {
      const [, exact, n, semantic, within1c, certified] = self;
      rarext = {
        exact: Number(exact),
        n: Number(n),
        semantic: Number(semantic),
        within1c: Number(within1c),
        certified: Number(certified),
      };
      linesRead += 1;
      continue;
    }

    const rival = RIVAL_LINE.exec(line);
    if (rival) {
      const [, label, status, blockedReason, answered, asked,
        exact, exactOf, semantic, semanticOf, within1c, within1cOf,
        itemNamed, itemScored, certified] = rival;
      rivals[labelToId(label)] = {
        label: label.trim(),
        known: isKnownLabel(label),
        // `partial` means the rival WAS reachable and answered some rows.
        // It is NOT a block, and the ledger must not treat it as one.
        status: status === "ok" ? "ok" : status.startsWith("partial") ? "partial" : "blocked",
        blockedReason: blockedReason ?? null,
        answered: Number(answered),
        asked: Number(asked),
        exact: Number(exact),
        // the denominator the score was taken over: the rows the rival
        // ANSWERED. In the older format it was not printed, so it falls back
        // to the coverage — the same number, read from the same line.
        scored: Number(exactOf ?? answered),
        semantic: Number(semantic),
        semanticScored: Number(semanticOf ?? answered),
        within1c: Number(within1c),
        within1cScored: Number(within1cOf ?? answered),
        itemNamed: Number(itemNamed),
        itemScored: Number(itemScored),
        certified: Number(certified),
      };
      linesRead += 1;
      continue;
    }

    const open = OPEN_ENDED_LINE.exec(line);
    if (open) {
      const [, label, correct, n, , truncated] = open;
      // RAREXT's own line ("rarext open-ended: 0/4 correct") is not a rival's
      // measurement — it is the loss itself.
      if (label.trim() !== "rarext") {
        openEnded.push({
          id: labelToId(label),
          correct: Number(correct),
          n: Number(n),
          // the denominator the score was taken over: the rows the rival
          // answered. In the older format it was always 4, so it falls back
          // to the printed n.
          scored: Number(n),
          truncated: truncated !== undefined ? Number(truncated) : 0,
          // The log prints one number, so "answered wrongly" and "was blocked"
          // look the same here. The rival's own line in the same log says which
          // it was; `blocked` and `coverage` are filled in below.
          blocked: null,
          coverage: null,
        });
      }
      linesRead += 1;
      continue;
    }

    const held = CONTEXT_HELD_LINE.exec(line);
    if (held) {
      const [, label, correct, truncatedMarker] = held;
      context.push({
        id: labelToId(label),
        held: true,
        correct: correct === "true",
        // a truncated answer is INCOMPLETE, not wrong — it is reported, and it
        // is not counted as a wrong answer on this axis RAREXT loses
        truncated: Boolean(truncatedMarker),
        text: null,
        error: null,
      });
      linesRead += 1;
      continue;
    }

    const ctxErr = CONTEXT_ERROR_LINE.exec(line);
    if (ctxErr) {
      const [, label, error] = ctxErr;
      context.push({
        id: labelToId(label),
        held: false,
        correct: false,
        text: null,
        error: error.trim(),
      });
      linesRead += 1;
      continue;
    }

    const mm = MULTIMODAL_LINE.exec(line);
    if (mm) {
      const [, label, status, raw] = mm;
      let text = "";
      try {
        // the runner prints JSON.stringify(text)
        text = raw.trim() === "" ? "" : JSON.parse(raw.trim());
      } catch {
        text = raw.trim();
      }
      multimodal.push({
        id: labelToId(label),
        status: Number(status),
        answered: Number(status) === 200 && String(text).trim().length > 0,
        text: String(text),
      });
      linesRead += 1;
      continue;
    }

    linesSkipped += 1;
  }

  // Fill in what the open-ended line cannot say: a blocked rival did not
  // answer 0/4, it was not reachable. The coverage comes from the rival's own
  // line in the same log — so a rival that was blocked AFTER answering part of
  // the suite is not misreported as having answered nothing.
  for (const entry of openEnded) {
    const rival = rivals[entry.id];
    entry.blocked = rival ? rival.status === "blocked" : null;
    entry.coverage = rival ? `${rival.answered}/${rival.asked}` : null;
    entry.answered = rival
      ? rival.answered > 0
      : entry.correct > 0;
  }

  return {
    source,
    at: at ?? null,
    text,
    rarext,
    rivals,
    openEnded,
    context,
    multimodal,
    // how many times the provider refused a request in this run, and whether
    // it said why. A run that reached no rival is kept as evidence only if
    // the provider's own words are in it — and the runner prints those words
    // in two shapes: the raw provider message ("Rate limit reached …") and
    // the window it read out of that message ("TPD window 200000/200000
    // used"). Both are the provider's own accounting, so both count.
    providerRefusals: (text.match(/rate limit reached|tokens per day|TPD window|OTPM|TPM window/gi) ?? []).length,
    linesRead,
    linesSkipped,
  };
}

/** The date a run log records, from its file name: "2026-12-08-run-a.log" → "2026-12-08". */
export const runLogDate = (fileName) => {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(basename(fileName));
  return m ? m[1] : null;
};

/**
 * Read every committed raw run log in a directory and return their parsed
 * records, oldest file first.
 */
export function readRunLogs(dir) {
  let names = [];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".log")).sort();
  } catch {
    return [];
  }
  return names.map((name) => {
    const path = join(dir, name);
    return parseRunLog(readFileSync(path, "utf8"), {
      source: `tools/rank/frontier-runs/${name}`,
      at: runLogDate(name),
    });
  });
}

// ── run it as a script: show what one log says ──────────────────────────────
if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: node tools/rank/frontier-run-log.mjs <run log>");
    process.exit(2);
  }
  const record = parseRunLog(readFileSync(file, "utf8"), {
    source: file,
    at: runLogDate(file),
  });
  console.log(JSON.stringify(record, null, 2));
}
