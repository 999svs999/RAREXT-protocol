#!/usr/bin/env node
/**
 * refresh-frontier-rarext.mjs — re-measure RAREXT's side of the published
 * frontier comparison against the CURRENT shipped artifact.
 *
 * WHY
 *
 * The frontier head-to-head receipt (`frontier-head-to-head.json`) holds two
 * kinds of measurement:
 *
 *   - the rivals' raw answers, taken live on 2026-12-08 and frozen in the
 *     receipt (their scores re-derive from that raw text);
 *   - RAREXT's side, which names the artifact digest, carries independently
 *     verifiable certificates, and records the model-alone (χ=48) answers.
 *
 * When a new model is promoted, the rivals' measurement must not be erased or
 * re-run — but RAREXT's side must be re-measured on the promoted bytes. The
 * independent verifier checks every certificate against the published pins,
 * so leaving the old proof weights in place makes the published receipt a
 * dead witness (0/40 verify). This script refreshes ONLY RAREXT's side:
 *
 *   - top-level `weights` (path, bytes, digest of the current artifact);
 *   - every row's `rarext` (text, exact, semantic, within1c, certified,
 *     proof) and `rarextNeural` (model-alone free decoding, 32 steps, temp 0);
 *   - top-level `rarext.certified` and `rarext.neural` counts;
 *   - the RAREXT values in the three named-loss probes (`openEnded`,
 *     `context`, `multimodal`).
 *
 * It NEVER touches rivals, rival rows, the loss-probe rival columns, the
 * append-only loss history, or `runIndex`. It is a re-measurement, not a
 * re-score: run `eval-frontier-head-to-head.mjs --rescore` for derived fields.
 *
 *   node tools/rank/refresh-frontier-rarext.mjs           # refresh both copies
 *   node tools/rank/refresh-frontier-rarext.mjs --check   # report staleness, exit 1
 *
 * Writes both `tools/rank/frontier-head-to-head.json` (working twin) and
 * `apps/web/public/frontier-head-to-head.json` (published copy). The mirror
 * copy is synced by the ship pipeline.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { independentVerifyMultiHop } from "./independent-multihop-verifier.mjs";
import { semanticOk, within1Cent } from "./frontier-rules.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");
const TOOLS_RECEIPT = join(REPO, "tools", "rank", "frontier-head-to-head.json");
const WEB_RECEIPT = join(WEB, "frontier-head-to-head.json");
const CHECK_ONLY = process.argv.includes("--check");

const readReceipt = (file) => JSON.parse(readFileSync(file, "utf8"));
const currentTools = existsSync(TOOLS_RECEIPT) ? readReceipt(TOOLS_RECEIPT) : null;
const receipt = currentTools ?? (existsSync(WEB_RECEIPT) ? readReceipt(WEB_RECEIPT) : null);
if (!receipt) {
  console.error("no frontier-head-to-head.json receipt found — nothing to refresh");
  process.exit(1);
}
if (receipt.kind !== "rarext.frontier-head-to-head.v2") {
  console.error(`unexpected receipt kind: ${receipt.kind}`);
  process.exit(1);
}

// ── load the shipped artifact exactly the way the page does ────────────────
const m = await import(pathToFileURL(join(WEB, "entangled.js")).href);
const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const loaded = await m.loadEntangledModel({ engineSource, weightsBytes });
const route = (prompt) => m.certifiedAnswer(prompt) ?? m.certifiedMultiHop(prompt) ?? m.certifiedExtended(prompt);
const neuralRun = (prompt, steps) => loaded.engine.run(loaded.model, { prompt, steps, temperature: 0 });

// ── re-measure RAREXT's forty rows, preserving every rival field ──────────
const rows = receipt.rows.map((row) => {
  const cert = route(row.prompt);
  const neural = neuralRun(row.prompt, 32).text;
  // A certificate is only claimed if an INDEPENDENT verifier accepts it
  // (the same rule the live runner applies).
  let certified = false;
  if (cert) {
    const proof = cert.proof;
    if (proof?.plan && proof.plan.length >= 2) certified = independentVerifyMultiHop(row.prompt, proof);
    else if (proof && m.verifyCertificate(row.prompt, proof)) certified = true;
    else if (proof && m.verifyExtendedCertificate(row.prompt, proof)) certified = true;
  }
  return {
    ...row,
    rarext: {
      text: cert ? cert.text : null,
      exact: !!cert && cert.text === row.gold,
      semantic: !!cert && semanticOk(cert.text, row.gold),
      within1c: !!cert && within1Cent(cert.text, row.gold),
      certified,
      proof: cert ? cert.proof ?? null : null,
    },
    rarextNeural: {
      text: neural,
      exact: neural === row.gold,
      semantic: semanticOk(neural, row.gold),
      within1c: within1Cent(neural, row.gold),
    },
  };
});
const countRow = (pick) => rows.filter(pick).length;
const rExact = countRow((r) => r.rarext.exact);
const rSemantic = countRow((r) => r.rarext.semantic);
const rWithin = countRow((r) => r.rarext.within1c);
const rCertified = countRow((r) => r.rarext.certified);
const rNeural = countRow((r) => r.rarextNeural.exact);
const rNeuralSemantic = countRow((r) => r.rarextNeural.semantic);
const rNeuralWithin = countRow((r) => r.rarextNeural.within1c);

// ── re-measure RAREXT's side of the three named-loss probes ────────────────
const openDetail = receipt.losses?.openEnded?.rivals
  ?.find((v) => Array.isArray(v.detail) && v.detail.length)?.detail ?? [];
const openQueries = openDetail.map((d) => [d.prompt, d.want]);
if (!openQueries.length) {
  console.error("the receipt holds no open-ended loss probe prompts — refusing to invent them");
  process.exit(1);
}
let rarextOpenCorrect = 0;
for (const [prompt, want] of openQueries) {
  const r = route(prompt);
  const rarextText = r ? r.text : null;
  const neural = neuralRun(prompt, 32).text;
  // Match the full expected answer (case-insensitive), not just its first
  // token: a lone digit "5" would otherwise match a price answer like
  // "$050 more" and falsely credit the model on a free-form loss probe.
  const answer = String(rarextText ?? neural);
  const escaped = want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(escaped, "i").test(answer)) rarextOpenCorrect += 1;
}

// A 700+-token prompt: the model truncates at 512, the deployed grammar path
// is unbounded. Same construction as the live runner.
const longRows = Array.from({ length: 400 }, (_, i) => `-item ${i} label|$${10 + ((i * 977) % 9000)}`);
const longPrompt = `rows: ${longRows.join("\n")}\nq: which is cheapest?\na: `;
const longRun = neuralRun(longPrompt, 8);
const rarextLong = {
  modelTokens: longRun.promptTokens,
  modelContext: longRun.contextLength,
  modelTruncated: longRun.promptTruncated,
  deployedExact: route(longPrompt)?.text ?? null,
};

const rarextImage = route("q: what is in this image?\na: ");

// ── assemble the refreshed receipt: RAREXT's side only ─────────────────────
const refreshed = {
  ...receipt,
  weights: {
    path: "apps/web/public/rarext-entangled-chi48.gguf",
    bytes: weightsBytes.length,
    digest: loaded.digests.weights,
  },
  rarext: {
    certified: { exact: rExact, semantic: rSemantic, within1c: rWithin, certified: rCertified },
    neural: { exact: rNeural, semantic: rNeuralSemantic, within1c: rNeuralWithin, n: rows.length },
  },
  losses: {
    ...receipt.losses,
    openEnded: {
      ...receipt.losses.openEnded,
      rarextCorrect: rarextOpenCorrect,
      n: openQueries.length,
    },
    context: {
      ...receipt.losses.context,
      rarext: rarextLong,
    },
    multimodal: {
      ...receipt.losses.multimodal,
      rarext: rarextImage?.text ?? null,
    },
  },
  rows,
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const toolsSame = currentTools ? same(refreshed, currentTools) : false;
const webReceipt = existsSync(WEB_RECEIPT) ? readReceipt(WEB_RECEIPT) : null;
const webSame = webReceipt ? same(refreshed, webReceipt) : false;

console.log("FRONTIER RECEIPT — RAREXT side refreshed against the shipped artifact");
console.log(`  artifact    ${receipt.weights?.digest?.slice(0, 16)}… → ${refreshed.weights.digest.slice(0, 16)}… (${weightsBytes.length} bytes)`);
console.log(`  certified   exact ${refreshed.rarext.certified.exact}/${rows.length} · semantic ${refreshed.rarext.certified.semantic}/${rows.length} · within1c ${refreshed.rarext.certified.within1c}/${rows.length} · independently certified ${refreshed.rarext.certified.certified}/${rows.length}`);
console.log(`  neural      exact ${refreshed.rarext.neural.exact}/${rows.length} · semantic ${refreshed.rarext.neural.semantic}/${rows.length} · within1c ${refreshed.rarext.neural.within1c}/${rows.length}`);
console.log(`  losses      open-ended ${refreshed.losses.openEnded.rarextCorrect}/${refreshed.losses.openEnded.n} · context truncated=${refreshed.losses.context.rarext.modelTruncated} at ${refreshed.losses.context.rarext.modelContext} · multimodal ${JSON.stringify(refreshed.losses.multimodal.rarext)}`);

if (toolsSame && webSame) {
  console.log("  [ok] both receipt copies already match the shipped artifact — nothing to write");
  process.exit(0);
}

if (CHECK_ONLY) {
  if (!toolsSame) console.log("  [stale] tools/rank/frontier-head-to-head.json");
  if (!webSame) console.log(`  [stale] apps/web/public/frontier-head-to-head.json${webReceipt ? "" : " (missing)"}`);
  console.error("  REFUSED: the published frontier receipt's RAREXT side does not match the shipped artifact — run node tools/rank/refresh-frontier-rarext.mjs");
  process.exit(1);
}

if (!toolsSame) refreshed.rarextRefreshedAt = new Date().toISOString();
const text = `${JSON.stringify(refreshed, null, 2)}\n`;
writeFileSync(TOOLS_RECEIPT, text);
writeFileSync(WEB_RECEIPT, text);
console.log("  written     tools/rank/frontier-head-to-head.json");
console.log("  written     apps/web/public/frontier-head-to-head.json");
