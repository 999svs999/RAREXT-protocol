/**
 * frontier-run-index-view.js — how many runs of the comparison exist, and
 * which one the published receipt came from.
 *
 * WHY A SEPARATE FILE
 *
 * The page prints a date. A reader is entitled to ask "is that the latest
 * run?" — and the honest answer is sometimes NO: a provider can run out of
 * budget the next day. The receipt answers that question with a **run
 * index**, derived from the committed raw run logs by
 * `tools/rank/frontier-rescore.mjs`:
 *
 *   - how many runs of the identical prompts exist,
 *   - how many of them reached a rival and produced a measurement,
 *   - that a run which reached NONE carries the provider's own words, and
 *   - which run the published receipt came from — identified by WHAT IT
 *     MEASURED, not by its date, because four of the five committed runs
 *     share the same day.
 *
 * The sentence is rendered HERE, in plain text, so it can be asserted on by
 * a command (`tools/rank/test/frontier-run-index.test.mjs`) rather than
 * being a sentence somebody wrote in an HTML template. The page escapes the
 * result before it goes into the DOM.
 *
 * It is a pure function of the receipt: no network, no clock, no hidden
 * state.
 */

/** Escape-free: the caller decides how the text enters the DOM. */
const plain = (value) => String(value ?? "");

/**
 * The signature of a run: the rivals' semantic scores and the denominators
 * they were taken over. Two runs with the same signature produced the same
 * measurement.
 *
 * @param {object} scores  {rivalId: "semantic/scored"}
 * @returns {string} a stable, order-independent signature
 */
export function scoreSignature(scores) {
  return JSON.stringify(
    Object.keys(scores ?? {})
      .sort()
      .map((id) => [id, plain(scores[id])]),
  );
}

/**
 * The published receipt's own signature: the rivals that ANSWERED, with
 * their semantic scores over the rows they actually answered.
 *
 * @param {object} receipt  the published receipt
 * @returns {object} {rivalId: "semantic/scored"}
 */
export function receiptSignature(receipt) {
  const out = {};
  for (const rival of receipt?.rivals ?? []) {
    if (!(Number(rival.scored) > 0)) continue;
    out[rival.id] = `${rival.semantic}/${rival.scored}`;
  }
  return out;
}

/**
 * The sentence the page prints about the runs.
 *
 * @param {object} receipt  the published receipt
 * @returns {string} plain text, or "" when the receipt carries no index
 */
export function frontierRunIndexSentence(receipt) {
  const index = receipt?.runIndex ?? [];
  if (!index.length) return "";
  const mine = receiptSignature(receipt);
  const here = index.find((entry) => scoreSignature(entry.scores ?? {}) === scoreSignature(mine)) ?? null;
  const withMeasurement = index.filter((entry) => Number(entry.rivalsReached) > 0);
  const without = index.filter((entry) => Number(entry.rivalsReached) === 0);

  const bits = [];
  bits.push(
    `${index.length} committed run${index.length === 1 ? "" : "s"} of these exact prompts exist, ` +
    `${withMeasurement.length} of which reached a rival and produced a measurement.`,
  );
  bits.push(
    here
      ? `The comparison above is ${plain(here.source)} — identified by its rivals' scores, not by its date.`
      : "The comparison above is a run whose log is not committed yet.",
  );
  if (without.length) {
    bits.push(
      `The other ${without.length} (${without.map((e) => plain(e.at)).join(", ")}) reached no rival at all: ` +
      `the provider's own words are in ${without.map((e) => plain(e.source)).join(", ")} ` +
      `(${without.map((e) => `${e.providerRefusals} recorded refusals`).join(", ")}), so those runs contribute no measurement.`,
    );
    bits.push(
      "A provider running out of budget later does not erase the measurement it gave while it was reachable.",
    );
  }
  return bits.join(" ");
}
