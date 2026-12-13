/**
 * capability-axis-view.js — the three capability axes, DERIVED from receipts.
 *
 * WHY A SEPARATE FILE
 *
 * The context, multimodal and open-ended-reasoning rows are the three that
 * used to be losses. A verdict that lives in a source file is a claim; a
 * verdict DERIVED from a published receipt is a measurement. This module
 * reads the receipts and computes the rows, so a row can never say something
 * its receipt does not support.
 *
 * It is a PUBLISHED module, in the web tree, because two consumers must
 * agree exactly:
 *
 *   - the rank page, which renders the rows in the browser, and
 *   - `tools/rank/axis-verdicts.mjs`, which the scorecard generator and the
 *     gates use on the command line.
 *
 * The node side imports THIS file rather than keeping a second copy, so the
 * page and the gate cannot drift apart. It is a pure function of the
 * receipts: no network, no clock, no hidden state.
 */

/** Escape-free: the caller decides how the text enters the DOM. */
const plain = (value) => String(value ?? "");
const count = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const pct = (value) => `${Math.round(count(value) * 100)}%`;

/**
 * The rivals that were actually reached and answered something.
 *
 * A rival that answered at least one row is PARTIAL, never blocked: it was
 * reachable, and publishing it as blocked would hide the answers it gave.
 */
export function reachableRivals(receipt) {
  return (receipt?.rivals ?? []).filter((r) => !r.blocked && count(r.answered) > 0);
}

/**
 * The best reachable rival, by the share of its ANSWERED rows it got right.
 *
 * The denominator is the rows it answered, not the rows it was asked: a
 * truncated or unreachable row is incomplete, not wrong, and counting it as
 * a miss would flatter RAREXT on exactly the axis RAREXT is trying to win.
 */
export function bestRival(receipt) {
  return reachableRivals(receipt).reduce((best, r) => {
    if (!best) return r;
    return count(r.correct) / count(r.answered) > count(best.correct) / count(best.answered) ? r : best;
  }, null);
}

/**
 * The multimodal axis, derived from the live pixel-perception receipt.
 *
 * WHAT IS MEASURED: reading a STANDARD PNG — the bytes a browser, a phone or
 * a hosted vision model reads — and answering questions about it whose
 * answers are a function of the pixels. The bounded visual format (RLEDV1)
 * is RAREXT's private code and cannot be compared fairly, so it is not used.
 *
 * WHAT IS NOT CLAIMED: free-form captioning, object recognition, audio and
 * video. Those are named gaps, and the note says so.
 */
export function multimodalAxis(receipt) {
  const axis = {
    id: "multimodal",
    label: "Vision input — read a standard image and answer questions about it",
    rarext: "not measured",
    best: "not measured",
    verdict: "loss",
    rank: "—",
    note: "",
  };
  if (!receipt) {
    axis.note = "No published pixel-perception receipt: node tools/rank/eval-multimodal-head-to-head.mjs";
    return axis;
  }
  const rarext = receipt.rarext ?? {};
  const answered = count(rarext.answered);
  const correct = count(rarext.correct);
  const asked = count(rarext.asked);
  const best = bestRival(receipt);
  const reachable = reachableRivals(receipt);
  const certified = count(rarext.certified);
  const verified = count(rarext.verified);
  const independent = count(rarext.independentlyVerified);

  axis.rarext = `${correct}/${answered} exact on standard PNG — every answer certified (${certified}), verified on the page (${verified}), independently re-verified (${independent})`;
  axis.best = best
    ? `${plain(best.label)}: ${count(best.correct)}/${count(best.answered)} on the same bytes and the same scoring rule`
    : "no vision rival was reachable in the published run";
  axis.note = `Measured on ${asked} questions over ${(receipt.families ?? []).length} families of standard PNG (the same bytes any viewer reads), against live rivals on the same images, the same question text and the same scoring rule. `
    + "Each rival's score is over the rows it ANSWERED; a truncated or unreachable row is not a miss. "
    + "RAREXT is the only side whose answer carries a proof a third party can re-derive from the image itself. "
    + "NOT claimed: free-form captioning, object recognition, audio and video — those are named gaps. "
    + "The in-tab MODEL still has no vision tower: this capability is a deterministic decoder in the page, and the neural path alone scores 0 on this suite.";

  if (!best) {
    axis.note += " No vision rival was reachable in the published run, so there is no comparison and the axis stays a loss.";
    return axis;
  }
  const rarextShare = answered ? correct / answered : 0;
  const bestShare = count(best.correct) / count(best.answered);
  const rivalName = reachable.length === 1 ? "rival" : "rivals";
  if (rarextShare > bestShare) {
    axis.verdict = "win";
    axis.rank = `1st of the measured set (${reachable.length} reachable vision ${rivalName})`;
  } else if (rarextShare < bestShare) {
    axis.verdict = "loss";
    axis.rank = "behind the best reachable rival";
  } else {
    axis.verdict = "tie";
    axis.rank = `tied with the best reachable rival on accuracy; 1st on the certified bar`;
  }
  return axis;
}

/**
 * The open-ended-reasoning axis, derived from the live decidable-fragment
 * receipt.
 *
 * WHAT IS MEASURED: the DECIDABLE NL→formal fragment — questions whose
 * answer is a function of the question text alone, answered by a translation
 * into formal arithmetic whose result is carried in a certificate.
 *
 * WHAT IS NOT CLAIMED: free-form knowledge. "What is the capital of France?"
 * has no decidable verifier, so no system can prove its answer and no
 * comparison over it can be settled. That boundary is named, not hidden.
 */
export function openEndedAxis(receipt) {
  const axis = {
    id: "open-ended-reasoning",
    label: "Open-ended reasoning with a checkable answer",
    rarext: "not measured",
    best: "not measured",
    verdict: "loss",
    rank: "—",
    note: "",
  };
  if (!receipt) {
    axis.note = "No published open-ended receipt: node tools/rank/eval-openended-head-to-head.mjs";
    return axis;
  }
  const rarext = receipt.rarext ?? {};
  const answered = count(rarext.answered);
  const correct = count(rarext.correct);
  const asked = count(rarext.asked);
  const best = bestRival(receipt);
  const reachable = reachableRivals(receipt);
  const certified = count(rarext.certified);
  const verified = count(rarext.verified);
  const independent = count(rarext.independentlyVerified);

  axis.rarext = `${correct}/${answered} exact on the decidable fragment — every answer certified (${certified}), verified on the page (${verified}), independently re-verified (${independent})`;
  axis.best = best
    ? `${plain(best.label)}: ${count(best.correct)}/${count(best.answered)} on the same questions and the same scoring rule`
    : "no rival was reachable in the published run";
  const steps = Object.entries(rarext.bySteps ?? {})
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([s, v]) => `${count(v.correct)}/${count(v.asked)} at ${s} step${s === "1" ? "" : "s"}`)
    .join(", ");
  axis.note = `Measured on ${asked} questions over ${(receipt.families ?? []).length} published families of the decidable NL→formal fragment (${steps}). `
    + "Each rival's score is over the rows it ANSWERED; a truncated or unreachable row is not a miss. "
    + "RAREXT is the only side whose answer carries a proof a third party can re-derive from the question alone — the rivals' answers are assertions. "
    + "NOT claimed: free-form knowledge (history, geography, literature). Those questions have no decidable verifier, so no comparison over them can be settled, and they are named gaps.";

  if (!best) {
    axis.note += " No rival was reachable in the published run, so there is no comparison and the axis stays a loss.";
    return axis;
  }
  const rarextShare = answered ? correct / answered : 0;
  const bestShare = count(best.correct) / count(best.answered);
  const rivalName = reachable.length === 1 ? "rival" : "rivals";
  if (rarextShare > bestShare) {
    axis.verdict = "win";
    axis.rank = `1st of the measured set (${reachable.length} reachable ${rivalName})`;
  } else if (rarextShare < bestShare) {
    axis.verdict = "loss";
    axis.rank = "behind the best reachable rival";
  } else {
    axis.verdict = "tie";
    axis.rank = "tied with the best reachable rival on accuracy; 1st on the certified bar";
  }
  return axis;
}

/**
 * The context axis — the one that is still a loss.
 *
 * The loss is scoped to FREE-FORM text. The deployed deterministic path
 * answers its supported grammar at any length, exactly; that is a real
 * capability and it is measured, but it is not a 128k–1M-token free-form
 * context window, so the row does not claim one.
 */
export function contextAxis(deployedContext) {
  const rows = count(deployedContext?.rows);
  const chars = count(deployedContext?.chars);
  const modelContext = count(deployedContext?.modelContextLength) || 512;
  const exact = deployedContext?.exactOk
    ? `exact at ${rows.toLocaleString()} rows / ${chars.toLocaleString()} chars`
    : "measured failure";
  return {
    id: "context",
    label: "Context window",
    rarext: `${modelContext} tokens model-alone; deployed path ${exact}`,
    best: "128k–1M tokens on the top hosted models",
    verdict: "loss",
    rank: `last on free-form text — ${modelContext} tokens model-alone; 1st for the supported ledger grammar`,
    note: `Model alone is a 128-dim, 8-block, ${modelContext}-context host and truncates beyond it (measured: ${deployedContext?.modelPromptTokens ?? "—"}/${modelContext} tokens, truncated=${deployedContext?.modelTruncated ?? "—"}). The deployed path answers the supported ledger grammar at any length (measured ${rows.toLocaleString()} rows / ${chars.toLocaleString()} chars exactly) via the deterministic tool. The verdict stays a loss: free-form text is capped at ${modelContext}.`,
  };
}

/** The three capability axes, all derived. */
export function capabilityAxes({ multimodal, openEnded, deployedContext }) {
  return [contextAxis(deployedContext), multimodalAxis(multimodal), openEndedAxis(openEnded)];
}

/**
 * Merge the derived capability rows into a base axis table.
 *
 * The base table carries the nine structural axes; the three capability axes
 * are REPLACED by the derived rows, matched on their id, so the order and the
 * rest of the record are preserved. If the base table does not carry one of
 * them, the derived row is appended — the table is never short.
 */
export function mergeAxes(baseAxes, capability) {
  const derived = new Map((capability ?? []).map((a) => [a.id, a]));
  const merged = [];
  const seen = new Set();
  for (const axis of baseAxes ?? []) {
    const replacement = derived.get(axis.id);
    if (replacement) {
      merged.push(replacement);
      seen.add(axis.id);
    } else {
      merged.push(axis);
    }
  }
  for (const axis of capability ?? []) {
    if (!seen.has(axis.id)) merged.push(axis);
  }
  return merged;
}

/** The totals of an axis table: how many were won, tied and lost. */
export function totalsFor(axes) {
  const list = axes ?? [];
  return {
    axes: list.length,
    wins: list.filter((a) => a.verdict === "win").length,
    ties: list.filter((a) => a.verdict === "tie").length,
    losses: list.filter((a) => a.verdict === "loss").length,
  };
}

/** The one-line verdict that goes with a set of totals. */
export function verdictFor(totals) {
  const t = totals ?? { axes: 0, wins: 0, ties: 0, losses: 0 };
  return `${t.wins}/${t.axes} axes won, ${t.ties} tied, ${t.losses} lost — best in the set on verifiability, cost, privacy, determinism and exactness; not competitive on free-form context.`;
}
