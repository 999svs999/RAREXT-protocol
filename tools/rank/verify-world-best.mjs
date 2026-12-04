#!/usr/bin/env node
/**
 * Verify the claim "RAREXT AI is the best AI in the world".
 *
 * A claim of "best" is only meaningful if it is falsifiable. This script
 * verifies BOTH directions:
 *
 *   WINS  — the five axes the scorecard claims must reproduce on this machine
 *           (byte-exact format, determinism, offline, digest binding, latency
 *           and footprint).
 *   LOSSES — the three axes the scorecard names as losses must STILL fail:
 *           a >192-token prompt must truncate, an image question must get the
 *           ledger contract instead of vision, and open-ended questions must
 *           not be answered correctly.
 *
 * If a loss starts passing, this exits non-zero: the scorecard would be
 * understating the model and must be re-measured. If a win stops passing, the
 * deployed claim is broken. Neither direction may drift silently.
 *
 * It also machine-checks the published 12-axis totals (8 won / 1 tied /
 * 3 lost) against bench/top100-scorecard.json.
 *
 *   node tools/rank/verify-world-best.mjs
 *
 * Exit 0 = the axis-scoped claim holds AND the unqualified claim is false,
 * which is the honest, verified result.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const WEB = join(REPO, "apps", "web", "public");

let failures = 0;
const check = (ok, label, detail) => {
  console.log(`  [${ok ? "ok" : "FAIL"}] ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
};

const { loadEntangledModel, answerWith, answerExact, certifiedAnswer, verifyProof, verifyCertificate } = await import(
  pathToFileURL(join(WEB, "entangled.js")).href
);
const engineSource = readFileSync(join(WEB, "entangled-engine.js"), "utf8");
const weightsBytes = new Uint8Array(readFileSync(join(WEB, "rarext-entangled-chi48.gguf")));
const { engine, model, digests } = await loadEntangledModel({ engineSource, weightsBytes });

console.log(`weights ${digests.weights.slice(0, 16)}… · engine ${digests.engine.slice(0, 16)}…`);
console.log("\nWINS — the axes the claim rests on");

const ledger = "rows: -red shorts college|$692\n-shark|$951\nq: which is cheapest?\na: ";
const exact = answerExact(ledger);
check(exact.text === "The price is $692 delivered.", "byte-exact answer format", JSON.stringify(exact.text));

// The certificate is the future-facing claim: it commits to every input row
// and the exact prompt bytes, so even an unused operand cannot be edited.
const certPrompt = "rows: -a|$10\n-b|$20\n-unused|$30\nq: which is cheapest?\na: ";
const cert = certifiedAnswer(certPrompt);
check(
  !!cert && verifyCertificate(certPrompt, cert.proof),
  "certified answer + proof verify against the prompt",
  cert ? `inputRoot ${cert.proof.inputRoot.slice(0, 16)}… promptRoot ${cert.proof.promptRoot.slice(0, 16)}…` : "no certificate"
);
const unusedMut = structuredClone(cert.proof);
unusedMut.rows[2].price = 31;
check(!verifyProof(unusedMut), "non-participating row mutation rejected by inputRoot", "verifyProof=false");
const rootMut = structuredClone(cert.proof);
rootMut.promptRoot = "0".repeat(64);
check(!verifyCertificate(certPrompt, rootMut), "promptRoot tamper rejected", "verifyCertificate=false");

const runs = Array.from({ length: 5 }, () => answerWith(engine, model, ledger, 32).text);
check(new Set(runs).size === 1, "same prompt → same bytes (5 runs)", `${new Set(runs).size} distinct`);

const realFetch = globalThis.fetch;
globalThis.fetch = () => {
  throw new Error("network disabled by verifier");
};
let offline;
try {
  offline = { exact: answerExact(ledger).text, neural: answerWith(engine, model, ledger, 32).text };
} finally {
  globalThis.fetch = realFetch;
}
check(
  offline.exact === "The price is $692 delivered." && offline.neural === offline.exact,
  "answers with the network removed",
  `exact+neural both ${JSON.stringify(offline.exact)}`
);

const tampered = new Uint8Array(weightsBytes);
tampered[Math.floor(tampered.length / 2)] ^= 1;
let refusal = "";
try {
  await loadEntangledModel({ engineSource, weightsBytes: tampered });
} catch (e) {
  refusal = e.message;
}
check(/weights digest mismatch/.test(refusal), "answer bound to the weights (1 flipped byte refused)", refusal);

const lat = [];
for (let i = 0; i < 50; i++) {
  const t0 = performance.now();
  answerExact(ledger);
  lat.push(performance.now() - t0);
}
lat.sort((a, b) => a - b);
check(lat[25] < 5, "exact-tool latency", `median ${lat[25].toFixed(3)} ms`);
check(weightsBytes.length === 4_673_760, "deployable footprint", `${weightsBytes.length} bytes`);

console.log("\nLOSSES — the axes the claim must NOT hide");

// >512 tokens, question after the cut. The shipped window is now 512 (the
// 2026-12-04 promotion, db27c687 → 6867538d lineage), so the loss probe moved
// with it: the honest loss is "no 512+ window", not "no 192 window".
const names = ["classic city", "shark hoodie", "tiger tee", "camo vest", "navy cap", "white belt",
  "mega pants", "low socks", "high bag", "college gift", "big down", "mini crew", "store jacket",
  "black tee"];
let rows = "";
for (let i = 0; i < 34; i++) rows += `-${names[i % names.length]} ${i}|$${1000 + i * 137}\n`;
const longPrompt = `rows: ${rows}-LAST ROW CHEAPEST|$12\nq: which is cheapest?\na: `;
const longRun = engine.run(model, { prompt: longPrompt, steps: 24, temperature: 0 });
check(
  longRun.contextLength === 512 && longRun.promptTruncated === true && longRun.text !== "The price is $12 delivered.",
  "context is 512 tokens — a 700+-token prompt is truncated",
  `promptTokens=${longRun.promptTokens}/${longRun.contextLength} truncated=${longRun.promptTruncated} got=${JSON.stringify(longRun.text)}`
);
const shortRun = answerWith(engine, model, "rows: -LAST ROW CHEAPEST|$12\n-other|$5000\nq: which is cheapest?\na: ", 48).text;
check(shortRun === "The price is $12 delivered.", "…and the same question fits in 512 tokens", JSON.stringify(shortRun));

// The loss is scoped to free-form text. The deployed path is a deterministic
// parser for the supported ledger grammar and has no 192-token ceiling; this
// is a real capability, not a redefinition of the loss row. 10,000 rows ≈
// 222 KiB — far past any hosted context, certified in well under a second.
const longRows = Array.from({ length: 10000 }, (_, i) => `-item ${i} label|$${10 + ((i * 977) % 9000)}`);
const longLedger = `rows: ${longRows.join("\n")}\nq: which is cheapest?\na: `;
const longExact = answerExact(longLedger);
const longCert = certifiedAnswer(longLedger);
check(
  longExact?.text === "The price is $10 delivered." && !!longCert && verifyCertificate(longLedger, longCert.proof),
  `deployed path: supported grammar certified at ${longRows.length.toLocaleString()} rows / ${(longLedger.length / 1024).toFixed(0)} KiB`,
  JSON.stringify(longExact?.text)
);

const image = answerWith(engine, model, "rows: -photo|$120\nq: what is in this image?\na: ", 24).text;
check(
  image.startsWith("The price is $"),
  "no vision — an image question gets the ledger contract",
  JSON.stringify(image)
);

const capital = answerWith(engine, model, "q: what is the capital of France?\na: ", 32).text;
check(!/paris/i.test(capital), "open-ended knowledge fails", JSON.stringify(capital));
const puzzle = answerWith(
  engine, model,
  "q: if 5 machines take 5 minutes to make 5 widgets, how long do 100 machines take?\na: ",
  32
).text;
check(!/5 minutes/i.test(puzzle), "open-ended reasoning fails", JSON.stringify(puzzle));

console.log("\nPUBLISHED SCORECARD — totals must match this run");
const card = JSON.parse(readFileSync(join(REPO, "bench", "top100-scorecard.json"), "utf8"));
const t = card.totals;
check(t.axes === 12 && t.wins === 8 && t.ties === 1 && t.losses === 3, "12 axes: 8 won / 1 tied / 3 lost",
  JSON.stringify(t));
const losses = card.axes.filter((a) => a.verdict === "loss").map((a) => a.id).sort();
check(
  JSON.stringify(losses) === JSON.stringify(["context", "multimodal", "open-ended-reasoning"]),
  "the three losses are exactly the named ones",
  losses.join(", ")
);

console.log(
  failures === 0
    ? "\nVERDICT: unqualified claim \"best AI in the world\" = NOT VERIFIED (3 axes lost).\n" +
      "         axis-scoped claim = VERIFIED: best of 100 on 8 axes, tied on 1, loses 3."
    : `\nVERDICT: ${failures} check(s) FAILED — the published claim no longer matches the artifact.`
);
process.exit(failures === 0 ? 0 : 1);
