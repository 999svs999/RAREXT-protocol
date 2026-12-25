import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  GOVERNANCE_PROPOSAL_KIND,
  proposalRoot,
  sha256Hex,
  tallyVotes,
} from "../../core/src/index.ts";
import type { GovernanceProposal, GovernanceVote, TallyResult } from "../../core/src/index.ts";
import {
  AgentSigner,
  agentProposalRoot,
  castAgentVote,
  generateAgentKeypair,
  verifyAgentVote,
} from "../src/index.ts";

const nodeSha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest();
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

test("an agent reads a pinned poll, signs its ballot with its own key, and a stranger verifies it", () => {
  const signer = new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey);
  const root = agentProposalRoot(clubPoll);
  assert.equal(root, proposalRoot(clubPoll, sha256), "the agent computes the root it votes on, not one it was told");

  const vote = castAgentVote(signer, clubPoll, "big-tee-black", {
    voter: "agent:club-recommender",
    issuedAt: "2026-12-23T00:00:00.000Z",
  });
  assert.equal(vote.proposalRoot, root);
  assert.equal(vote.suite, signer.suite);
  assert.equal(verifyAgentVote(vote), true, "the ballot verifies against the key it carries");

  // Any edited signed field breaks it: the ballot is a signed statement, not a form.
  for (const edit of [
    (v: GovernanceVote) => { v.choice = "red-hat"; },
    (v: GovernanceVote) => { v.issuedAt = "2026-12-24T00:00:00.000Z"; },
    (v: GovernanceVote) => { v.voter = "someone-else"; },
  ]) {
    const tampered = JSON.parse(JSON.stringify(vote)) as GovernanceVote;
    edit(tampered);
    assert.equal(verifyAgentVote(tampered), false, "an edited ballot does not verify");
  }
});

test("agent and human ballots tally together, one key one vote, with the refusals named", () => {
  const agent = new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey);
  const agent2 = new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey);
  const votes = [
    castAgentVote(agent, clubPoll, "big-tee-black", { issuedAt: "2026-12-23T00:00:00.000Z" }),
    castAgentVote(agent2, clubPoll, "red-hat", { issuedAt: "2026-12-23T01:00:00.000Z" }),
    // The same agent tries again under a different label: the KEY is the
    // identity, so the second ballot is refused by name.
    castAgentVote(agent, clubPoll, "chain-silver", {
      voter: "agent:relabeled",
      issuedAt: "2026-12-23T02:00:00.000Z",
    }),
  ];
  const tally = tallyVotes({
    proposal: clubPoll, votes, sha256, verify: verifyAgentVote,
  }) as TallyResult;
  assert.ok(!("error" in tally));
  assert.equal(tally.accepted, 2, "one key is one vote, even for agents");
  assert.equal(tally.refused.filter((r) => r.reason === "duplicate-voter").length, 1);
  assert.deepEqual(tally.outcome, { kind: "tie", choices: ["big-tee-black", "red-hat"] });
});

test("an agent votes inside the window and the tally refuses a ballot issued after it", () => {
  const agent = new AgentSigner(generateAgentKeypair("ecdsa-p256").privateKey);
  const votes = [castAgentVote(agent, clubPoll, "red-hat", { issuedAt: "2027-01-05T00:00:00.000Z" })];
  const tally = tallyVotes({
    proposal: clubPoll, votes, sha256, verify: verifyAgentVote,
  }) as TallyResult;
  assert.ok(!("error" in tally));
  assert.equal(tally.accepted, 0);
  assert.equal(tally.refused[0]?.reason, "outside-window");
});
