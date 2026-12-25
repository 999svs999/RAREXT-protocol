#!/usr/bin/env -S node --experimental-strip-types
/**
 * demo-voting: VOTING as a feature on a live RAREXT node — two decisions,
 * driven over HTTP exactly as any client (human or AI agent) would drive them.
 *
 *   Poll 1 — BAPECLUB favorite of the week (one key one vote):
 *     three agent voters and one human member; a member tries to vote twice
 *     and the tally refuses the duplicate BY NAME; an outsider recomputes the
 *     tally from the published ballots and gets the same root.
 *
 *   Poll 2 — open-training preference (work-weighted):
 *     "which corpus should the next openly-trained checkpoint learn?" An AI
 *     trainer and a human contributor vote with the credits their prior
 *     labeling work earned (seeded on this node's ledger the way the work
 *     board pays receipts); a freeloader with no ledger row is refused
 *     `unknown-weight` — named, never silently zeroed.
 *
 * Every ballot is signed by the voter's real key; the node verifies each one;
 * every outcome is recomputed, not announced. Exit 0 only if every step held.
 *
 *   npm run demo:voting
 */
import { createServer } from "node:http";
import { generateKeyPairSync, sign as signBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { join } from "node:path";

import {
  GOVERNANCE_PROPOSAL_KIND,
  proposalRoot,
  sha256Hex,
  tallyRoot,
  tallyVotes,
} from "../packages/core/src/index.ts";
import { RarextStore } from "../apps/api/src/store.ts";
import { createApp } from "../apps/api/src/app.ts";
import { keyId } from "../apps/api/src/identity.ts";
import { AgentSigner, castAgentVote, verifyAgentVote, generateAgentKeypair } from "../packages/agent-sdk/src/index.ts";
import { createHash } from "node:crypto";

const sha256 = (value) => sha256Hex((bytes) => createHash("sha256").update(bytes).digest(), value);

let failures = 0;
const step = (name, ok, detail) => {
  if (!ok) failures += 1;
  console.log(`  [${ok ? "ok" : "FAIL"}] ${name}${detail ? ` — ${detail}` : ""}`);
};

async function listen(app) {
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  return app;
}

const post = async (base, path, body) =>
  fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function main() {
  // The node's ledger already holds this node's paid work: two labeling
  // receipts the work board paid before the poll opened. On the live network
  // these arrive from the work rails (anchoring, inference, participation
  // bounties); the demo seeds the same records so the work-weighted poll has
  // the standing it is weighing.
  const store = new RarextStore(join(mkdtempSync(join(tmpdir(), "rarext-vote-")), "store.json"));
  const dataDir = store.filePath ? join(store.filePath, "..") : tmpdir();
  void dataDir;

  // Voters: three agents (their own keys) and one human member. Same artifact
  // shape, same verifier, same tally — the protocol cannot tell them apart.
  const agents = [
    new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey),
    new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey),
    new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey),
  ];
  const humanKey = generateAgentKeypair("ecdsa-p256").privateKey;
  const human = new AgentSigner(humanKey);

  // Poll 2's earned standing: the trainer agent labeled 24 corpus rows' worth
  // of work, the human 12 — on THIS node's ledger, before the poll opened.
  const trainerCredits = 24;
  const humanCredits = 12;
  store.addCredit({
    keyId: keyId(agents[0].publicKey),
    action: "dataset-label",
    bounty: trainerCredits,
    challengeId: "corpus-2026w51",
    artifactHash: sha256("corpus-2026w51"),
    at: "2026-12-20T00:00:00.000Z",
  });
  store.addCredit({
    keyId: keyId(human.publicKey),
    action: "dataset-label",
    bounty: humanCredits,
    challengeId: "corpus-2026w51",
    artifactHash: sha256("corpus-2026w51"),
    at: "2026-12-20T01:00:00.000Z",
  });

  const server = await listen(createApp({ store }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${base}/health`);
  step("node answers /health", health.status === 200);
  console.log("\nVOTING ON RAREXT — two decisions on a live node, every outcome recomputed\n");

  // ── Poll 1: BAPECLUB favorite ─────────────────────────────────────────────
  const clubPoll = {
    kind: GOVERNANCE_PROPOSAL_KIND,
    id: "bapeclub-favorite-2026w52",
    title: "BAPECLUB favorite of the week",
    question: "Which piece is the CLUB's favorite this week?",
    choices: ["big-tee-black", "red-hat", "chain-silver"],
    closesAt: "2026-12-29T00:00:00.000Z",
    quorum: { kind: "keys", value: 3 },
    policy: { kind: "key" },
  };
  const created = await post(base, "/v1/governance/proposals", clubPoll);
  const { root } = (await created.json());
  step("poll 1 created — the node stores the root it computed", created.status === 201 && root === proposalRoot(clubPoll, sha256), root.slice(0, 16) + "…");

  const ballots = [
    castAgentVote(agents[0], clubPoll, "big-tee-black", { voter: "agent:club-recommender", issuedAt: new Date().toISOString() }),
    castAgentVote(agents[1], clubPoll, "big-tee-black", { voter: "agent:style-critic", issuedAt: new Date().toISOString() }),
    castAgentVote(agents[2], clubPoll, "chain-silver", { voter: "agent:inventory-bot", issuedAt: new Date().toISOString() }),
    castAgentVote(human, clubPoll, "big-tee-black", { voter: "member:alice", issuedAt: new Date().toISOString() }),
  ];
  for (const vote of ballots) {
    const accepted = await post(base, `/v1/governance/proposals/${root}/votes`, vote);
    step(`ballot from ${vote.voter} accepted`, accepted.status === 201);
  }
  // The club-recommender tries again under a NEW LABEL: identity is the key.
  const reballot = castAgentVote(agents[0], clubPoll, "red-hat", { voter: "agent:relabeled", issuedAt: new Date().toISOString() });
  const repeat = await post(base, `/v1/governance/proposals/${root}/votes`, reballot);
  const tally1 = (await (await fetch(`${base}/v1/governance/proposals/${root}`)).json()).tally;
  step("the re-vote is refused BY NAME — one key is one vote",
    repeat.status === 201 && tally1.refused.some((r) => r.reason === "duplicate-voter"),
    `outcome ${JSON.stringify(tally1.outcome)}`);

  // An outsider recomputes the tally from the published ballots — same root.
  // The published inputs are ALL of them — including the ballot the tally
  // refuses. A recomputation that dropped a refusal would be a different root.
  const outsider = tallyVotes({ proposal: clubPoll, votes: [...ballots, reballot], sha256, verify: verifyAgentVote });
  step("an outsider recomputes the tally from the ballots — same root",
    !("error" in outsider) && tallyRoot(outsider, sha256) === tallyRoot(tally1, sha256),
    `tallyRoot ${tallyRoot(tally1, sha256).slice(0, 16)}…`);

  // A forged ballot never lands.
  const forged = JSON.parse(JSON.stringify(ballots[0]));
  forged.signature = Buffer.from("forged").toString("base64");
  const rejected = await post(base, `/v1/governance/proposals/${root}/votes`, forged);
  step("a forged agent ballot is refused", rejected.status === 401);

  // ── Poll 2: open-training preference (work-weighted) ─────────────────────
  const trainingPoll = {
    kind: GOVERNANCE_PROPOSAL_KIND,
    id: "open-training-preference-001",
    title: "What should the open model learn next?",
    question: "Which corpus should the next openly-trained checkpoint learn?",
    choices: ["repair-manuals", "club-ledgers", "shipping-emails"],
    closesAt: "2027-01-15T00:00:00.000Z",
    quorum: { kind: "weight", value: 30 },
    policy: { kind: "work", creditUnit: "dataset-label" },
  };
  const created2 = await post(base, "/v1/governance/proposals", trainingPoll);
  const { root: root2 } = (await created2.json());
  step("poll 2 created — work-weighted, quorum 30 earned credits", created2.status === 201);

  const ballots2 = [
    castAgentVote(agents[0], trainingPoll, "repair-manuals", { voter: "agent:trainer", issuedAt: new Date().toISOString() }),
    castAgentVote(human, trainingPoll, "repair-manuals", { voter: "member:alice", issuedAt: new Date().toISOString() }),
    castAgentVote(agents[1], trainingPoll, "club-ledgers", { voter: "agent:freeloader", issuedAt: new Date().toISOString() }),
  ];
  for (const vote of ballots2) {
    await post(base, `/v1/governance/proposals/${root2}/votes`, vote);
  }
  const tally2 = (await (await fetch(`${base}/v1/governance/proposals/${root2}`)).json()).tally;
  step("the trained work decides — earned credits are the weight",
    JSON.stringify(tally2.outcome) === JSON.stringify({ kind: "decided", choice: "repair-manuals" }),
    `repair-manuals weight ${tally2.counts.find((c) => c.choice === "repair-manuals")?.weight} (24 agent + 12 human) · quorum ${tally2.quorum.achieved}/${tally2.quorum.required}`);
  step("the freeloader with no ledger row is refused BY NAME",
    tally2.refused.some((r) => r.reason === "unknown-weight"),
    tally2.refused.map((r) => r.reason).join(", "));

  console.log(failures === 0
    ? "\nVOTING ON RAREXT: both decisions held — signed ballots, named refusals, recomputed outcomes."
    : `\nVOTING ON RAREXT: ${failures} check(s) failed`);
  server.close();
  rmSync(store.filePath ? join(store.filePath, "..") : "", { recursive: true, force: true });
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
