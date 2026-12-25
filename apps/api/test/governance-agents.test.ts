import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  GOVERNANCE_PROPOSAL_KIND,
  proposalRoot,
  sha256Hex,
  tallyRoot,
  tallyVotes,
  voteStatement,
} from "../../../packages/core/src/index.ts";
import type { GovernanceProposal, GovernanceVote, TallyResult } from "../../../packages/core/src/index.ts";
import {
  AgentSigner,
  castAgentVote,
  generateAgentKeypair,
  verifyAgentVote,
} from "../../../packages/agent-sdk/src/index.ts";
import { nodeSha256 } from "../src/digest.ts";
import { post, start, stop } from "./helpers.ts";

const sha256 = (value: string) => sha256Hex(nodeSha256, value);

const clubPoll: GovernanceProposal = {
  kind: GOVERNANCE_PROPOSAL_KIND,
  id: "bapeclub-favorite-2026w52",
  title: "BAPECLUB favorite of the week",
  question: "Which piece is the CLUB's favorite this week?",
  choices: ["big-tee-black", "red-hat", "chain-silver"],
  closesAt: "2026-12-29T00:00:00.000Z",
  quorum: { kind: "keys", value: 2 },
  policy: { kind: "key" },
};

test("agents vote on a live node over HTTP, the node's tally is a recomputation, and a forged agent ballot is refused", async () => {
  const { server, base, store } = await start();
  try {
    const created = await post(base, "/v1/governance/proposals", clubPoll);
    const createdBody = (await created.json()) as { root: string; error?: string };
    assert.equal(created.status, 201, createdBody.error ?? "proposal rejected");
    const { root } = createdBody;
    assert.equal(root, proposalRoot(clubPoll, sha256));

    // Three agents — separate keys, separate labels, one decided outcome.
    const agents = [
      new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey),
      new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey),
      new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey),
    ];
    const votes = [
      castAgentVote(agents[0], clubPoll, "big-tee-black", {
        voter: "agent:club-recommender", issuedAt: "2026-12-23T00:00:00.000Z",
      }),
      castAgentVote(agents[1], clubPoll, "big-tee-black", {
        voter: "agent:style-critic", issuedAt: "2026-12-23T01:00:00.000Z",
      }),
      castAgentVote(agents[2], clubPoll, "red-hat", {
        voter: "agent:inventory-bot", issuedAt: "2026-12-23T02:00:00.000Z",
      }),
    ];
    for (const vote of votes) {
      const accepted = await post(base, `/v1/governance/proposals/${root}/votes`, vote);
      assert.equal(accepted.status, 201, await accepted.text());
    }

    // The node's tally, recomputed — and the same ballots tallied again by a
    // stranger with the SDK's own verifier: ONE root.
    const response = await fetch(`${base}/v1/governance/proposals/${root}`);
    const body = (await response.json()) as { tally: TallyResult };
    assert.ok(!("error" in body.tally));
    assert.deepEqual(body.tally.outcome, { kind: "decided", choice: "big-tee-black" });

    const outsider = tallyVotes({
      proposal: clubPoll,
      votes: store.governanceVotesFor(root),
      sha256,
      verify: verifyAgentVote,
    }) as TallyResult;
    assert.equal(
      tallyRoot(body.tally, sha256),
      tallyRoot(outsider, sha256),
      "one set of published ballots recomputes to one root — agent ballots included",
    );

    // A forged agent ballot — signature replaced — never reaches the store.
    const forged = JSON.parse(JSON.stringify(votes[0])) as GovernanceVote;
    forged.signature = Buffer.from("forged-by-an-impostor-agent").toString("base64");
    const rejected = await post(base, `/v1/governance/proposals/${root}/votes`, forged);
    assert.equal(rejected.status, 401);
    assert.match(((await rejected.json()) as { error: string }).error, /invalid vote signature/);

    // And an edited SIGNED FIELD is a different ballot: the verifier refuses.
    const edited = castAgentVote(agents[0], clubPoll, "red-hat", { issuedAt: "2026-12-23T03:00:00.000Z" });
    const tampered = { ...edited, choice: "chain-silver" };
    assert.equal(verifyAgentVote(tampered), false);
  } finally {
    await stop(server);
  }
});
