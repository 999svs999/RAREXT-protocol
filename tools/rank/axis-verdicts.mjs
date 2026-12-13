#!/usr/bin/env node
/**
 * axis-verdicts.mjs — the three capability axes, DERIVED from the receipts.
 *
 * WHY A SEPARATE FILE
 *
 * The context, multimodal and open-ended-reasoning rows of the 12-axis
 * scorecard are the three that used to be losses. A verdict that lives in a
 * source file is a claim; a verdict DERIVED from a published receipt is a
 * measurement. This module reads the receipts and computes the rows, so a
 * row can never say something its receipt does not support — and the page,
 * the scorecard generator and the gate all read the SAME derivation.
 *
 * THE DERIVATION ITSELF LIVES IN THE WEB TREE
 *
 * `apps/web/public/capability-axis-view.js` is the published module: the
 * rank page renders these rows in the browser, and this file imports it
 * rather than keeping a second copy. Two implementations of a verdict are
 * two measuring sticks; one implementation used by both is a measurement.
 *
 * THE RECEIPTS
 *
 *   apps/web/public/multimodal-head-to-head.json   the live pixel comparison
 *   apps/web/public/openended-head-to-head.json    the live decidable-fragment
 *                                                  comparison
 *
 * They are published next to the page that renders them, because the page
 * reads them at runtime and a reader must be able to fetch the same bytes.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");

const view = await import(pathToFileURL(join(REPO, "apps/web/public/capability-axis-view.js")).href);

export const {
  reachableRivals,
  bestRival,
  multimodalAxis,
  openEndedAxis,
  contextAxis,
  capabilityAxes,
  mergeAxes,
  totalsFor,
  verdictFor,
} = view;

/** Where the two published receipts live. */
export const RECEIPTS = {
  multimodal: "apps/web/public/multimodal-head-to-head.json",
  openEnded: "apps/web/public/openended-head-to-head.json",
};

/** Read a receipt if it is there. */
export function readReceipt(relative) {
  const path = join(REPO, relative);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** The two live capability receipts, as published. */
export function liveReceipts() {
  return {
    multimodal: readReceipt(RECEIPTS.multimodal),
    openEnded: readReceipt(RECEIPTS.openEnded),
  };
}

/**
 * The full twelve-axis table: the nine structural rows from the published
 * scorecard, with the three capability rows REPLACED by the derived ones.
 *
 * @param {object} baseAxes  the axes as they stand in the scorecard
 * @param {object} deployedContext  the measured deployed-path context record
 * @returns {{axes:object[], totals:object, verdict:string}}
 */
export function derivedAxisTable(baseAxes, deployedContext) {
  const { multimodal, openEnded } = liveReceipts();
  const capability = capabilityAxes({ multimodal, openEnded, deployedContext });
  const axes = mergeAxes(baseAxes, capability);
  const totals = totalsFor(axes);
  return { axes, totals, verdict: verdictFor(totals), capability };
}
