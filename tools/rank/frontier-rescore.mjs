#!/usr/bin/env node
/**
 * frontier-rescore.mjs — re-derive a receipt's columns from its OWN raw rows.
 *
 * WHY
 *
 * A receipt holds a measurement (the rivals' raw answers) and a set of
 * numbers derived from it (the scores, the denominator, the status). The
 * numbers are what the page publishes, so they have to be re-derivable from
 * the raw text — otherwise a receipt could claim a rival answered 30/40 when
 * its own rows support 34/40.
 *
 * This exists because a receipt produced by an OLDER version of the runner
 * may be missing a DERIVED field (the denominator, the status) while holding
 * every measured value intact. Re-running the comparison is not always
 * possible — the provider may have run out of budget — and erasing the
 * measurement because a field is missing would be the opposite of honest. So
 * the fields are re-derived, here, by the runner's own rules.
 *
 * WHAT IT MAY DO
 *
 *   - ADD or CORRECT a DERIVED field: `scored`, `coverage`, `status`.
 *
 * WHAT IT MAY NOT DO
 *
 *   - CHANGE a MEASURED value: `exact`, `semantic`, `within1c`, `itemNamed`,
 *     `itemScored`, `certified`, `answered`, `errors`, `truncated`. If the
 *     re-derivation disagrees with what the receipt says, the receipt is
 *     INCONSISTENT and this module refuses. That is the point: it can never
 *     make a claim stronger or weaker than the measurement supports.
 *
 *   - INVENT a measurement. It reads the rows; it never calls a provider.
 *
 * It is a separate file so it can be TESTED without executing a live
 * forty-task comparison, and so the runner and the re-scoring cannot drift
 * into two measuring sticks: both import `frontier-rules.mjs`.
 */
import { semanticOk, within1Cent, namesItem } from "./frontier-rules.mjs";
import { independentVerifyMultiHop } from "./independent-multihop-verifier.mjs";
import { readRunLogs } from "./frontier-run-log.mjs";

/**
 * Index the committed raw run logs, so the receipt can say what each run
 * contributed.
 *
 * WHY
 *
 * A reader looking at the page sees the date of the published comparison and
 * may assume it is the latest. It is not always — a provider can run out of
 * budget the next day. The honest thing is to say so, with the evidence: how
 * many committed runs there are, how many reached a rival, and — for a run
 * that reached none — that the provider's own words are in its log.
 *
 * This is DERIVED from the committed logs. It is not a claim anyone typed.
 *
 * @param {string} runsDir  the directory of committed raw run logs
 * @param {object|null} current  the run happening now, whose log is not
 *   committed yet — included so the receipt names the run it came from
 * @returns {object[]} one entry per committed run, then the current run
 */
export function mergeRunIndex(runsDir, current = null) {
  const entries = readRunLogs(runsDir).map((run) => {
    const rivals = Object.values(run.rivals ?? {});
    const reached = rivals.filter((v) => v.scored > 0).length;
    // the run's own rivals' scores, as a signature. A reader — or the page —
    // can then tell WHICH committed run the published receipt came from,
    // instead of taking the receipt's date on trust.
    const scores = {};
    for (const [id, v] of Object.entries(run.rivals ?? {})) {
      if (!(v.semanticScored > 0)) continue;
      scores[id] = `${v.semantic}/${v.semanticScored}`;
    }
    return {
      source: run.source,
      at: run.at,
      rarext: run.rarext ? `${run.rarext.semantic}/${run.rarext.n}` : null,
      rivalsReached: reached,
      rivalsNamed: rivals.length,
      scores,
      // a run that reached no rival carries NO measurement — and the reason
      // is in the log, in the provider's own words
      providerRefusals: run.providerRefusals ?? 0,
    };
  });
  if (current) entries.push({ ...current, providerRefusals: current.providerRefusals ?? 0 });
  return entries;
}

/**
 * Rebuild the loss-probe ledger from the committed raw run logs.
 *
 * A measurement is never erased by a later provider outage — the outage is
 * recorded as its own dated entry. And the ledger is not merely kept inside
 * the receipt: it is RE-DERIVED from the committed raw run logs, which are
 * the durable evidence. So the receipt can be regenerated from scratch and
 * still carries the measurements taken while a provider was reachable —
 * including the ones that are not repeatable today because the account ran
 * out of credit.
 *
 * @param {object} previous  the receipt being superseded (may be null)
 * @param {object} now       this run's own probes: {openEnded, context, multimodal}
 * @param {string} runsDir   the directory of committed raw run logs
 * @returns {object} the merged ledger, one array per probe
 */
export function mergeLossLedger(previous, now, runsDir) {
  const history = {};
  const dayOf = (value) => String(value ?? "").slice(0, 10);
  for (const probe of ["openEnded", "context", "multimodal"]) {
    // what the committed logs say
    const fromLogs = readRunLogs(runsDir)
      .flatMap((run) => {
        const rows = probe === "openEnded" ? run.openEnded : probe === "context" ? run.context : run.multimodal;
        return rows.map((row) => ({ ...row, at: run.at, source: run.source, from: "run-log" }));
      });
    // what earlier receipts recorded — kept only when no committed log already
    // says the same thing, so a run that left no log still counts and a run
    // that did is not counted twice.
    const logged = new Set(fromLogs.map((e) => `${e.id}|${dayOf(e.at)}`));
    const before = Array.isArray(previous?.losses?.history?.[probe])
      ? previous.losses.history[probe].filter((e) => e?.from !== "run-log" && !logged.has(`${e.id}|${dayOf(e.at)}`))
      : [];
    // this run
    const live = (now?.[probe] ?? []).map((row) => ({ ...row, source: "this run", from: "live" }));
    history[probe] = [...fromLogs, ...before, ...live].slice(-120);
  }
  return history;
}

/**
 * Re-derive a receipt's columns from its own raw rows.
 *
 * @param {object} receipt  the receipt to re-derive
 * @returns {{receipt:object, changes:string[], refusals:string[]}}
 */
export function rescoreReceipt(receipt) {
  const changes = [];
  const refusals = [];
  const rivals = (receipt.rivals ?? []).map((rival) => {
    const rows = (receipt.rows ?? [])
      .map((row) => ({ row, cell: row.rivals?.[rival.id] }))
      .filter((x) => x.cell);
    const answeredRows = rows.filter((x) => x.cell.answered && !x.cell.error && !x.cell.truncated);
    const truncated = rows.filter((x) => x.cell.truncated && !x.cell.error).length;
    const errors = rows.filter((x) => x.cell.error).length;
    const exact = answeredRows.filter((x) => x.cell.text === x.row.gold).length;
    const semantic = answeredRows.filter((x) => semanticOk(x.cell.text, x.row.gold)).length;
    const within = answeredRows.filter((x) => within1Cent(x.cell.text, x.row.gold)).length;
    const itemRows = answeredRows.filter((x) => x.row.itemPhrase);
    const itemNamed = itemRows.filter((x) => namesItem(x.cell.text, x.row.itemPhrase)).length;
    // the certified bar is re-derived by the SAME independent verifier that
    // accepts RAREXT's certificates: a rival's prose answer carries no proof
    const certified = answeredRows.filter((x) => independentVerifyMultiHop(x.row.prompt, x.cell.text)).length;
    const answered = answeredRows.length;

    // MEASURED values: the receipt must already agree, or the receipt is
    // inconsistent and nothing is written.
    const measured = {
      answered, exact, semantic, within1c: within,
      itemNamed, itemScored: itemRows.length, certified, errors, truncated,
    };
    for (const [key, mine] of Object.entries(measured)) {
      const theirs = rival[key];
      if (theirs !== undefined && theirs !== mine) {
        refusals.push(`${rival.id}.${key}: receipt says ${theirs}, re-derivation says ${mine}`);
      }
    }
    // DERIVED values: these may be filled in, and every change is printed.
    // The STATUS is derived, never trusted: a rival that answered some rows
    // was REACHABLE, so it is `partial`, never `blocked`. Publishing it as
    // blocked would hide the answers it actually gave — and a receipt that
    // claims `blocked` for a rival whose own rows show answers is a receipt
    // that disagrees with its own measurement, which is refused outright.
    const derived = {
      scored: answered,
      coverage: `${answered}/${rival.n}`,
      status: rival.blocked && answered === 0 ? `blocked: ${rival.blocked.reason}` : (errors > 0 ? "partial" : "ok"),
    };
    if (rival.blocked && answered > 0) {
      refusals.push(`${rival.id}.status: receipt says "${rival.status}" but the rival answered ${answered} row(s) — a rival that answered is partial, not blocked`);
    }
    if (rival.blocked && !(typeof rival.blocked.evidence === "string" && rival.blocked.evidence.trim().length > 0)) {
      refusals.push(`${rival.id}.blocked.evidence: a block with no provider message is an assertion, not a measurement`);
    }
    for (const [key, mine] of Object.entries(derived)) {
      if (rival[key] !== mine) {
        changes.push(`${rival.id}.${key}: ${rival[key] ?? "(absent)"} → ${mine}`);
        rival[key] = mine;
      }
    }
    // and the measured fields, if they were ABSENT, are filled from the
    // re-derivation (an absent field is not a disagreement)
    for (const [key, mine] of Object.entries(measured)) {
      if (rival[key] === undefined) {
        changes.push(`${rival.id}.${key}: (absent) → ${mine}`);
        rival[key] = mine;
      }
    }
    return rival;
  });
  return { receipt: { ...receipt, rivals }, changes, refusals };
}
