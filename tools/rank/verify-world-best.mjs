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
import { spawnSync } from "node:child_process";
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

const { loadEntangledModel, answerWith, answerExact, certifiedAnswer, verifyProof, verifyCertificate, certifiedMultiHop } = await import(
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

// ── the published live frontier comparison ───────────────────────────────────
// The comparison against live models is a PUBLISHED receipt, so it is checked
// here the way every other published number is: re-derived on this machine,
// with the second implementation, from the receipt's own prompts. A doctored
// receipt — a wrong RAREXT column, a swapped loss, a rival with no endpoint —
// fails this gate.
console.log("\nPUBLISHED FRONTIER COMPARISON — the live receipt must re-derive here");
{
  const { compositionTasks } = await import(pathToFileURL(join(REPO, "tools/rank/composition-tasks.mjs")).href);
  const { independentVerifyMultiHop } = await import(pathToFileURL(join(REPO, "tools/rank/independent-multihop-verifier.mjs")).href);
  const receipt = JSON.parse(readFileSync(join(REPO, "apps/web/public/frontier-head-to-head.json"), "utf8"));
  check(receipt.kind === "rarext.frontier-head-to-head.v2", "the published receipt is the current kind", String(receipt.kind));
  check(
    receipt.plans === 40 && Array.isArray(receipt.rows) && receipt.rows.length === receipt.n,
    "the comparison covers the forty composition plans",
    `${receipt.n} tasks · ${receipt.plans} plans · ${receipt.rows.length} rows`
  );
  // the tasks must be the certified ones: re-derived from the shared generator
  const tasks = compositionTasks(receipt.n);
  const samePrompts = tasks.length === receipt.rows.length
    && tasks.every((task, i) => task.prompt === receipt.rows[i].prompt && task.gold === receipt.rows[i].gold);
  check(samePrompts, "the receipt's prompts are the certified tasks, byte-for-byte",
    `${tasks.length} prompts re-derived from tools/rank/composition-tasks.mjs`);
  // and every certificate in the receipt must verify with the SECOND implementation
  let proofs = 0;
  let proofBad = 0;
  for (const row of receipt.rows) {
    const proof = row.rarext?.proof;
    if (!proof) { proofBad += 1; continue; }
    if (independentVerifyMultiHop(row.prompt, proof)) proofs += 1;
    else proofBad += 1;
  }
  check(proofBad === 0 && proofs === receipt.n,
    "every published certificate re-verifies with the independent implementation",
    `${proofs}/${receipt.n} verified · ${proofBad} refused`);
  const exactHere = receipt.rows.filter((row) => {
    const c = certifiedMultiHop(row.prompt);
    return !!c && c.text === row.gold;
  }).length;
  check(
    exactHere === receipt.n && receipt.rarext.certified.exact === receipt.n && receipt.rarext.certified.certified === receipt.n,
    "RAREXT's published column reproduces here, exact and certified",
    `${exactHere}/${receipt.n} exact · published ${receipt.rarext.certified.exact}/${receipt.n} · certified ${receipt.rarext.certified.certified}/${receipt.n}`
  );
  // the three losses must still be losses in the published comparison
  const fl = receipt.losses;
  check(fl.openEnded.rarextCorrect === 0, "the open-ended loss is still a loss in the published comparison",
    `${fl.openEnded.rarextCorrect}/${fl.openEnded.n} for RAREXT`);
  check(fl.multimodal.rarext === null, "the multimodal loss is still a loss in the published comparison",
    `rarext=${JSON.stringify(fl.multimodal.rarext)}`);
  check(fl.context.rarext.modelTruncated === true && fl.context.rarext.modelContext === 512,
    "the context loss is still a loss in the published comparison",
    `${fl.context.rarext.modelTokens}/${fl.context.rarext.modelContext} truncated=${fl.context.rarext.modelTruncated}`);
  // and the comparison must be real: a live rival answered, and every rival names its endpoint
  const answered = receipt.rivals.filter((v) => v.answered > 0);
  check(answered.length > 0, "the comparison is live: at least one rival answered",
    `${answered.length} rival(s) answered · ${answered.map((v) => `${v.id} ${v.semantic}/${v.answered}`).join(", ")}`);
  check(
    receipt.rivals.every((v) => typeof v.id === "string" && v.id.length > 0 && typeof v.base === "string" && v.base.length > 0),
    "every rival names the endpoint it was actually reached at",
    receipt.rivals.map((v) => v.id).join(", ")
  );
  check(
    receipt.rivals.every((v) => v.certified === 0) && receipt.rarext.certified.certified === receipt.n,
    "the certified bar is RAREXT's alone — every rival answer was rejected by the independent verifier",
    `rivals ${receipt.rivals.map((v) => v.certified).join("/")} · rarext ${receipt.rarext.certified.certified}`
  );
  // The RIVALS' columns must re-derive too. The runner that produced them
  // asserted them; a doctored receipt could claim a rival answered 30/40 when
  // the raw text in the same file supports 34/40. A comparison that is honest
  // about RAREXT's wins has to be honest about the rivals' losses too — so a
  // SECOND implementation re-scores every rival from the receipt's own text.
  const { scoreRival } = await import(pathToFileURL(join(REPO, "tools/rank/independent-frontier-scorer.mjs")).href);
  const mismatched = [];
  for (const rival of receipt.rivals) {
    const mine = scoreRival(receipt, rival.id);
    for (const key of ["exact", "semantic", "within1c", "itemNamed", "itemScored", "answered", "scored", "truncated", "errors"]) {
      if (mine[key] !== rival[key]) mismatched.push(`${rival.id}.${key}: published ${rival[key]} vs re-scored ${mine[key]}`);
    }
  }
  check(mismatched.length === 0,
    "every published rival column re-derives from the receipt's own raw text (second implementation)",
    mismatched.length ? mismatched.slice(0, 4).join(" · ") : `${receipt.rivals.length} rivals re-scored, no mismatch`);
  // And the denominator must be the rows a rival ACTUALLY answered. If a
  // truncated row stayed in the denominator, a harness-caused cut-off would
  // be silently counted as a wrong answer — the one way this comparison could
  // flatter RAREXT without anybody noticing.
  const badDenominator = receipt.rivals.filter((v) => {
    const scored = v.scored ?? v.answered;
    return scored !== v.answered || scored + (v.truncated ?? 0) + (v.errors ?? 0) > v.n;
  });
  check(badDenominator.length === 0,
    "each rival's score is over the rows it answered — a truncated or unreachable row is not a miss",
    receipt.rivals.map((v) => `${v.id}: ${v.semantic ?? "?"}/${v.scored ?? v.answered} scored of ${v.n} asked (${v.truncated ?? 0} truncated, ${v.errors ?? 0} unreachable)`).join(" · "));
  // The documents that quote this comparison must quote the RECEIPT, not a
  // hand-typed copy of it. Three documents print the console block beside
  // their claim; if the receipt moved and the prose did not, the page would
  // be claiming a measurement it no longer holds. The block is rendered from
  // the receipt by `tools/rank/frontier-console-block.mjs`, and each
  // document is checked to contain it verbatim.
  {
    const { consoleBlock } = await import(pathToFileURL(join(REPO, "tools/rank/frontier-console-block.mjs")).href);
    const block = consoleBlock(receipt);
    const quoted = ["docs/VERIFIED-INTELLIGENCE.md", "docs/BEYOND-SOTA.md", "docs/SELF-EVOLUTION.md"];
    const drifted = quoted.filter((doc) => !readFileSync(join(REPO, doc), "utf8").includes(block));
    check(drifted.length === 0,
      "every document that quotes the comparison quotes the PUBLISHED receipt — no hand-typed numbers",
      drifted.length ? `drifted: ${drifted.join(", ")}` : `${quoted.length} document(s) quote the receipt's block verbatim`);
  }
  {
    // and the prose around it: the "the rivals are good" paragraph is
    // generated from the receipt too, so its numbers cannot drift either
    const r = spawnSync(process.execPath, [join(REPO, "tools/rank/sync-frontier-docs.mjs"), "--check"],
      { cwd: REPO, encoding: "utf8" });
    const tail = (r.stdout ?? "").trim().split("\n").filter(Boolean).pop() ?? "";
    check(r.status === 0, "the documents' derived numbers match the published receipt", tail.slice(0, 140));
  }
  {
    // The future frame's axis count is a published number, so it is generated
    // from the axis definitions rather than typed into the document.
    const { FUTURE_AXES } = await import(pathToFileURL(join(REPO, "tools/rank/future-frame.mjs")).href);
    const doc = readFileSync(join(REPO, "docs/FUTURE-VERDICT.md"), "utf8");
    const named = doc.includes(`The frame is **${FUTURE_AXES.length} axes**`);
    const listed = FUTURE_AXES.every((a) => doc.includes(`- \`${a.id}\` — ${a.scarcity}`));
    check(named && listed,
      "the future frame's axis list is generated from the axis definitions — it cannot drift",
      `${FUTURE_AXES.length} axes · ${named ? "count named" : "COUNT MISSING"} · ${listed ? "every axis listed" : "AXIS MISSING"}`);
  }
  // The loss ledger must be RE-DERIVABLE from the committed raw run logs. A
  // ledger that only lives inside the receipt can be rewritten with it; a
  // ledger re-derived from committed logs cannot silently lose an earlier
  // successful measurement when a provider later runs out of credit.
  const { readRunLogs } = await import(pathToFileURL(join(REPO, "tools/rank/frontier-run-log.mjs")).href);
  const runs = readRunLogs(join(REPO, "tools/rank/frontier-runs"));
  check(runs.length > 0, "the raw frontier run logs are committed — the loss ledger has durable evidence",
    `${runs.length} log(s): ${runs.map((r) => r.source).join(", ")}`);
  // every successful multimodal measurement in a committed log must survive in
  // the published ledger — this is the anti-erasure property, checked.
  const loggedImages = runs.flatMap((r) => r.multimodal.filter((m) => m.answered).map((m) => ({ ...m, at: r.at, source: r.source })));
  const ledgerImages = (receipt.losses?.history?.multimodal ?? []).filter((e) => e.answered === true);
  const missing = loggedImages.filter((m) => !ledgerImages.some((e) => e.id === m.id && String(e.text ?? "").trim() === String(m.text ?? "").trim()));
  check(loggedImages.length === 0 || missing.length === 0,
    "no successful multimodal measurement was erased by a later provider outage",
    `${loggedImages.length} successful in the logs · ${ledgerImages.length} in the ledger · ${missing.length} missing`);
  // and every open-ended win in a committed log must survive too
  const loggedOpen = runs.flatMap((r) => r.openEnded.filter((o) => !o.blocked && o.correct > 0).map((o) => ({ ...o, at: r.at })));
  const ledgerOpen = receipt.losses?.history?.openEnded ?? [];
  const missingOpen = loggedOpen.filter((o) => !ledgerOpen.some((e) => e.id === o.id && e.correct >= o.correct));
  check(loggedOpen.length === 0 || missingOpen.length === 0,
    "no open-ended win was erased by a later provider outage",
    `${loggedOpen.length} winning measurement(s) in the logs · ${missingOpen.length} missing from the ledger`);
}

console.log(
  failures === 0
    ? "\nVERDICT: unqualified claim \"best AI in the world\" = NOT VERIFIED (3 axes lost).\n" +
      "         axis-scoped claim = VERIFIED: best of 100 on 8 axes, tied on 1, loses 3."
    : `\nVERDICT: ${failures} check(s) FAILED — the published claim no longer matches the artifact.`
);
process.exit(failures === 0 ? 0 : 1);
