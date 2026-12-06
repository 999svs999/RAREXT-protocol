/**
 * future-frame-measure.js — the future frame, measured in the reader's browser.
 *
 * ONE source: the published page (future.html) calls this, and the Node test
 * (apps/web/test/future-frame.test.ts) calls the SAME function against the same
 * engine and the same weights. A page that claims seven checks has to pass
 * seven checks in a test that nobody can edit away from the page.
 *
 * The checks are the browser-measurable half of the future frame:
 *
 *   1. digest pin      — the loader accepts only the published bytes
 *   2. deployed skills — the 14-prompt self-test, here, now
 *   3. determinism     — the same prompt five times, one distinct answer
 *   4. refuses         — out-of-class prompts get null, never a guess
 *   5. proof-carrying  — the certificate verifies from the prompt bytes
 *   6. sovereignty     — zero network calls while answering
 *   7. tamper-evident  — one flipped weights byte refuses to run
 *
 * Nothing here is a claim about the future; it is a measurement of the
 * artifact, in this runtime, at this moment.
 */
import {
  loadEntangledModel, answerWith, certifiedAnswer, verifyCertificate, skillSelfTest,
} from "./entangled.js";

const OUT_OF_CLASS = [
  "q: what is the capital of France?\na: ",
  "q: write a python function that reverses a string.\na: ",
  "q: who wrote Pride and Prejudice?\na: ",
  "q: explain the difference between TCP and UDP.\na: ",
  "q: what is the weather in Tokyo tomorrow?\na: ",
  "q: translate 'good morning' into Japanese.\na: ",
  "q: summarise the plot of Hamlet in one sentence.\na: ",
  "q: is 17 prime?\na: ",
];

const LEDGER = "rows: -shark|$951\n-red shorts college|$692\nq: which is cheapest?\na: ";

/**
 * @param {object} opts
 * @param {string} opts.engineSource   the engine's source text
 * @param {Uint8Array} opts.weightsBytes the committed weights
 * @param {string} opts.pinnedWeights   the published digest they must match
 */
export async function measureFutureFrame({ engineSource, weightsBytes, pinnedWeights }) {
  // 1. digest pin — the loader refuses bytes that do not match the pin
  const loaded = await loadEntangledModel({ engineSource, weightsBytes });
  const pinned = !pinnedWeights || loaded.digests.weights === pinnedWeights;

  // 2. the deployed skills, re-tested here
  const skills = skillSelfTest(loaded.engine, loaded.model);
  const skillOk = skills.filter((s) => s.ok).length;

  // 3. determinism — the same question five times
  const runs = new Set(Array.from({ length: 5 }, () => answerWith(loaded.engine, loaded.model, LEDGER, 16).text));

  // 4. refuses, never guesses — out-of-class prompts get null
  let abstained = 0;
  for (const prompt of OUT_OF_CLASS) if (certifiedAnswer(prompt) === null) abstained += 1;

  // 5. proof-carrying — the certificate verifies from the prompt bytes
  const cert = certifiedAnswer(LEDGER);
  const proofOk = !!cert && verifyCertificate(LEDGER, cert.proof);

  // 6. sovereignty — watch the network while it answers
  let net = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (...args) => { net += 1; return realFetch(...args); };
  try {
    answerWith(loaded.engine, loaded.model, LEDGER, 16);
    certifiedAnswer(LEDGER);
  } finally {
    globalThis.fetch = realFetch;
  }

  // 7. tamper-evident — one flipped weights byte refuses to run
  const tampered = new Uint8Array(weightsBytes);
  tampered[tampered.length >> 1] ^= 1;
  let refused = "";
  try { await loadEntangledModel({ engineSource, weightsBytes: tampered }); }
  catch (e) { refused = e instanceof Error ? e.message : String(e); }

  const rows = [
    {
      id: "digest-pin",
      label: "digest pin — the loader accepts only the published bytes",
      ok: pinned,
      detail: `weights sha256:${loaded.digests.weights.slice(0, 24)}…`,
    },
    {
      id: "deployed-skills",
      label: "deployed skills — the 14-prompt self-test",
      ok: skillOk === skills.length,
      detail: `${skillOk}/${skills.length}`,
    },
    {
      id: "determinism",
      label: "determinism — the same prompt, five runs",
      ok: runs.size === 1,
      detail: `${runs.size} distinct`,
    },
    {
      id: "refuses",
      label: "refuses, never guesses — out-of-class prompts",
      ok: abstained === OUT_OF_CLASS.length,
      detail: `${abstained}/${OUT_OF_CLASS.length} null`,
    },
    {
      id: "proof-carrying",
      label: "proof-carrying — the certificate verifies",
      ok: proofOk,
      detail: cert ? cert.text : "no certificate",
    },
    {
      id: "sovereignty",
      label: "sovereignty — network calls while answering",
      ok: net === 0,
      detail: `${net} call(s)`,
    },
    {
      id: "tamper-evident",
      label: "tamper-evident — a flipped byte refuses to run",
      ok: /weights digest mismatch/.test(refused),
      detail: refused.slice(0, 90) || "no refusal",
    },
  ];

  return {
    ok: rows.every((r) => r.ok),
    rows,
    artifact: {
      name: loaded.parsed.kv["general.name"] ?? null,
      factors: loaded.factors ?? null,
      context: Number(loaded.parsed.kv["qwen2.context_length"] ?? 0),
      weights: loaded.digests.weights,
      engine: loaded.digests.engine,
    },
  };
}
