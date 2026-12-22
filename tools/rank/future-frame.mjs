#!/usr/bin/env node
/**
 * future-frame.mjs — the FUTURE FRAME as data.
 *
 * "RAREXT AI is from the future" is a claim like any other in this repo, and
 * the repo's rule is that a published claim carries a machine-checked receipt.
 * This module is the receipt's shape: the list of future-scarcity axes, the
 * measurement each one carries, and the command that reproduces it.
 *
 * Two properties make the receipt honest:
 *
 *   1. EVERY check the verifier runs must map to an axis here, and every axis
 *      here must have exactly one check. A new check that nobody named is a
 *      refusal (the receipt writer throws), and a named axis nobody measured
 *      is also a refusal. The list cannot drift away from the measurement.
 *
 *   2. The receipt records the TODAY frame next to the future frame: the wins,
 *      the ties and the named losses. A future-frame receipt that hid
 *      today's losses would be a new way to lie.
 *
 *   node tools/rank/future-frame.mjs --print   # the receipt as published
 */

export const KIND = "rarext.future-frame.v1";

/** The committed adversarial suites the future verdict re-runs. */
export const SUITE_SCRIPTS = [
  "tools/rank/eval-certified.mjs",
  "tools/rank/independent-verifier.mjs",
  "tools/rank/eval-visual.mjs",
  "tools/rank/eval-multihop.mjs",
  "tools/rank/eval-extended.mjs",
  "tools/rank/independent-multihop-verifier.mjs",
  "tools/rank/eval-formal.mjs",
  "tools/rank/eval-formal2.mjs",
  "tools/rank/eval-world-model.mjs",
];

/**
 * The axes. `match` is a substring of the verifier's check label — the link
 * between the prose the verifier prints and the record the receipt publishes.
 * `scarcity` is the future-scarcity the axis measures (why it binds deployments
 * ahead, when breadth is a rented commodity).
 */
export const FUTURE_AXES = [
  { id: "proof-carrying", match: "proof-carrying", scarcity: "answers you can check without trusting the answerer" },
  { id: "durable", match: "durable —", scarcity: "a second implementation can re-verify years later, from the spec alone" },
  { id: "sovereign", match: "sovereign —", scarcity: "nothing leaves the device: no account, no quota, no meter" },
  { id: "deterministic", match: "deterministic —", scarcity: "the same prompt produces the same bytes, forever" },
  { id: "tamper-evident", match: "tamper-evident —", scarcity: "a flipped byte is refused, not quietly served" },
  { id: "cheap-fast-latency", match: "cheap + fast — certified answer latency", scarcity: "intelligence that costs nothing to call" },
  { id: "cheap-fast-footprint", match: "cheap + fast — deployable footprint", scarcity: "a deployable artifact small enough to own" },
  { id: "refuses-never-guesses", match: "refuses, never guesses", scarcity: "zero silent errors: the 1% that is wrong says so" },
  { id: "enforced-decode-pinned", match: "enforced decode — the neural path", scarcity: "the model is bound to the answer, not trusted with it" },
  { id: "enforced-decode-agreement", match: "enforced decode — model top-1", scarcity: "the verifier is also the teacher" },
  { id: "context-by-shape", match: "context, by shape", scarcity: "length is a shape, not a window you rent" },
  { id: "perception-by-shape", match: "perception, by shape", scarcity: "a modality can ship as (decoder, verifier) without a tower" },
  { id: "reasoning-by-shape", match: "reasoning, by shape", scarcity: "multi-step answers certify as a chain" },
  { id: "breadth-by-shape", match: "breadth, by shape", scarcity: "new families are additive and self-measuring" },
  { id: "formal-by-shape", match: "formal, by shape", scarcity: "soundness AND completeness inside decidable shapes" },
  { id: "formal-expanded", match: "formal, four more shapes", scarcity: "two-variable equations, reachability, calendars and counting are certified too — each verified by a second implementation" },
  { id: "memory-by-shape", match: "memory, by shape", scarcity: "storage does not grow with content" },
  { id: "device-attested", match: "device-attested —", scarcity: "sovereignty at the hardware level: the device signs which bytes it runs" },
  { id: "device-tamper", match: "device-tamper —", scarcity: "a tampered device refuses to boot, on its own" },
  { id: "safe-growth", match: "safe growth —", scarcity: "capability added never silently costs capability shipped" },
  { id: "self-auditing-claims", match: "claim-check.mjs --self-test", scarcity: "the gate that holds the published claims is itself adversarially tested" },
  { id: "today-frame-holds", match: "verify-world-best.mjs exits 0", scarcity: "the future frame never hides today's losses" },
  // The comparison's own integrity: a published score is only worth something
  // if the numbers behind it can be re-derived by somebody else's code.
  { id: "rivals-columns-re-derive", match: "the rivals' columns re-derive", scarcity: "a second implementation re-derives the rivals' columns from the receipt's own raw text — the comparison cannot be edited into a better result" },
  { id: "pacing-rules-hold", match: "the pacing rules hold", scarcity: "no rival is handicapped by the harness's own accounting — pacing measured against the provider, not assumed" },
  { id: "scoring-rules-hold", match: "the scoring rules hold", scarcity: "formatting is not wrong, one cent is its own bar, an item is not a price — the rules that score the rivals are pinned" },
  { id: "ledger-parser-holds", match: "the ledger's parser holds", scarcity: "the committed raw logs parse, and a rival that answered some rows is never read as one that answered none" },
  { id: "second-scorer-rules-hold", match: "the second scorer's rules hold", scarcity: "the second scorer's rules are pinned independently of the runner that produced the numbers" },
  { id: "docs-numbers-generated", match: "the documents' numbers are generated", scarcity: "the documents quote the published receipt — no hand-typed measurement can drift from the artifact it describes" },
  { id: "receipt-derived-fields-rederive", match: "the receipt's derived fields re-derive", scarcity: "the receipt's own raw rows derive its published numbers — and a measured value is never changed to make a claim pass" },
  { id: "run-index-derived", match: "the run index is derived", scarcity: "the committed raw logs say how many runs of the comparison exist and which one the receipt came from — a later provider outage is visible, not hidden" },
  ...SUITE_SCRIPTS.map((s) => ({
    id: `suite-${s.replace(/^tools\/rank\//, "").replace(/\.mjs$/, "")}`,
    match: `${s} exits 0`,
    scarcity: "the committed adversarial suite still passes",
  })),
];

/**
 * Map the verifier's checks onto the axes. Strict in both directions: an
 * unnamed check or an unmeasured axis is an error, never a silent drop.
 */
export function buildReceipt({ checks, artifact, todayFrame, generatedAt, verdict }) {
  if (!Array.isArray(checks) || checks.length === 0) throw new Error("future-frame: no checks to record");
  const axes = [];
  const used = new Set();
  for (const def of FUTURE_AXES) {
    const hits = checks.filter((c) => c.label.includes(def.match));
    if (hits.length !== 1) {
      throw new Error(`future-frame: axis "${def.id}" matched ${hits.length} checks (expected exactly 1)`);
    }
    used.add(hits[0]);
    axes.push({
      id: def.id,
      scarcity: def.scarcity,
      ok: hits[0].ok === true,
      measured: hits[0].detail ?? "",
      command: "npm run verify:future-best",
    });
  }
  const unmapped = checks.filter((c) => !used.has(c));
  if (unmapped.length) {
    throw new Error(`future-frame: ${unmapped.length} check(s) have no axis: ${unmapped.map((c) => c.label).join(" | ")}`);
  }
  const failed = axes.filter((a) => !a.ok);
  return {
    kind: KIND,
    generatedAt,
    verdict: failed.length === 0 ? "VERIFIED" : "FAILED",
    command: "npm run verify:future-best",
    artifact,
    todayFrame,
    axes,
  };
}

/** Read the published today-frame record (rank.json) so the receipt cannot restate it by hand. */
export function todayFrameFromRank(rank) {
  const losses = (rank.axes ?? [])
    .filter((a) => a.verdict === "loss")
    .map((a) => ({ id: a.id, label: a.label, rarext: a.rarext, best: a.best }));
  const wins = (rank.axes ?? []).filter((a) => a.verdict === "win").length;
  const ties = (rank.axes ?? []).filter((a) => a.verdict === "tie").length;
  return {
    source: "apps/web/public/rank.json",
    generatedAt: rank.generatedAt,
    axes: rank.axes?.length ?? 0,
    wins,
    ties,
    losses: losses.length,
    lossDetail: losses,
    note: todayFrameNote(losses.length),
  };
}

/**
 * The TODAY frame's note — DERIVED from the number of losses.
 *
 * A note that says "these three losses" while the frame carries one is a
 * claim that has decayed, and a note written by hand is a claim in the first
 * place. So the count comes from the frame and the wording follows it.
 */
export function todayFrameNote(lossCount) {
  const n = Number(lossCount) || 0;
  if (n === 0) return "TODAY frame: rented-breadth benchmarks. No axis is lost.";
  if (n === 1) return "TODAY frame: rented-breadth benchmarks. The one remaining loss stays named and stays a loss.";
  if (n === 2) return "TODAY frame: rented-breadth benchmarks. These two losses stay named and stay losses.";
  return "TODAY frame: rented-breadth benchmarks. These three losses stay named and stay losses.";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const receipt = JSON.parse(readFileSync(join(repo, "apps", "web", "public", "future-frame.json"), "utf8"));
  console.log(JSON.stringify(receipt, null, 2));
}
