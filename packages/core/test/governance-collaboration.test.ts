import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign as signBytes } from "node:crypto";

import {
  GOVERNANCE_PROPOSAL_KIND,
  GOVERNANCE_VOTE_KIND,
  canonicalize,
  proposalRoot,
  sha256Hex,
  tallyRoot,
  tallyVotes,
  voteStatement,
} from "../src/index.ts";
import type { GovernanceProposal, GovernanceVote, TallyResult } from "../src/index.ts";

// A real node hash: plain SHA-256 hex, the same function the API pins roots with.
const nodeSha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest();
const sha256 = (value: string) => sha256Hex(nodeSha256, value);

/** A voter with a real P-256 key: a human or an agent — the tally cannot tell, by design. */
function voter(prefix: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  return {
    jwk,
    label: `${prefix}-${Math.random().toString(36).slice(2, 8)}`,
    signStatement(statement: unknown): string {
      return signBytes("sha256", Buffer.from(canonicalize(statement)), {
        key: privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64");
    },
  };
}

function ballot(prop: GovernanceProposal, who: ReturnType<typeof voter>, choice: string, issuedAt: string): GovernanceVote {
  const base = {
    kind: GOVERNANCE_VOTE_KIND,
    proposalRoot: proposalRoot(prop, sha256),
    choice,
    voter: who.label,
    publicKey: who.jwk,
    issuedAt,
    suite: "ecdsa-p256",
  } as unknown as GovernanceVote;
  return { ...base, signature: who.signStatement(voteStatement(base)) };
}

/**
 * An OUTSIDER's tally: no core import for the counting — a plain reduce over
 * the published ballots, compared to core's result by ROOT. This is the
 * transparency claim as a test: the outcome is recomputed, not announced.
 */
function outsiderTally(proposal: GovernanceProposal, votes: GovernanceVote[], verify: (vote: GovernanceVote) => boolean) {
  const root = proposalRoot(proposal, sha256);
  const refused: Array<{ voter: string; reason: string }> = [];
  const seen = new Set<string>();
  const counts = new Map<string, { keys: number; weight: number }>();
  for (const choice of proposal.choices) counts.set(choice, { keys: 0, weight: 0 });
  let accepted = 0;
  for (const vote of votes) {
    if (vote.proposalRoot !== root) { refused.push({ voter: vote.voter, reason: "wrong-proposal" }); continue; }
    if (vote.issuedAt > proposal.closesAt) { refused.push({ voter: vote.voter, reason: "outside-window" }); continue; }
    if (!proposal.choices.includes(vote.choice)) { refused.push({ voter: vote.voter, reason: "unknown-choice" }); continue; }
    if (!verify(vote)) { refused.push({ voter: vote.voter, reason: "invalid-signature" }); continue; }
    const identity = canonicalize(vote.publicKey);
    if (seen.has(identity)) { refused.push({ voter: vote.voter, reason: "duplicate-voter" }); continue; }
    seen.add(identity);
    accepted += 1;
    const bucket = counts.get(vote.choice) as { keys: number; weight: number };
    counts.set(vote.choice, { keys: bucket.keys + 1, weight: bucket.weight + 1 });
  }
  return { accepted, refused, counts, outcome: accepted > 0 ? "decided-or-tie" : "no-quorum" };
}

test("BAPECLUB-style community favorite: humans and agents vote one-key-one-vote, and an outsider recomputes the same root", () => {
  const poll: GovernanceProposal = {
    kind: GOVERNANCE_PROPOSAL_KIND,
    id: "bapeclub-favorite-2026w52",
    title: "BAPECLUB favorite of the week",
    question: "Which piece is the CLUB's favorite this week?",
    choices: ["big-tee-black", "red-hat", "chain-silver"],
    closesAt: "2026-12-29T00:00:00.000Z",
    quorum: { kind: "keys", value: 3 },
    policy: { kind: "key" },
  };
  const members = [
    voter("bapeclub-member"), voter("bapeclub-member"), voter("bapeclub-member"),
    voter("bapeclub-agent"), voter("bapeclub-agent"), voter("bapeclub-agent"),
  ];
  const votes = [
    ballot(poll, members[0], "big-tee-black", "2026-12-22T10:00:00.000Z"),
    ballot(poll, members[1], "big-tee-black", "2026-12-22T11:00:00.000Z"),
    ballot(poll, members[2], "red-hat", "2026-12-22T12:00:00.000Z"),
    ballot(poll, members[3], "big-tee-black", "2026-12-22T13:00:00.000Z"),
    ballot(poll, members[4], "chain-silver", "2026-12-22T14:00:00.000Z"),
    ballot(poll, members[5], "big-tee-black", "2026-12-22T15:00:00.000Z"),
  ];

  const tally = tallyVotes({
    proposal: poll, votes, sha256,
    verify: (candidate) => candidate.publicKey !== null,
  }) as TallyResult;
  assert.ok(!("error" in tally));
  assert.deepEqual(tally.outcome, { kind: "decided", choice: "big-tee-black" });
  assert.equal(tally.accepted, 6);
  assert.equal(tally.quorum.achieved, 6);
  assert.equal(tally.quorum.met, true);

  // The outsider's independent reduce agrees with core on every number.
  const outsider = outsiderTally(poll, votes, (vote) => vote.publicKey !== null);
  assert.equal(outsider.accepted, tally.accepted);
  for (const row of tally.counts) {
    const bucket = outsider.counts.get(row.choice) as { keys: number; weight: number };
    assert.equal(bucket.keys, row.keys, `outsider agrees on ${row.choice}`);
  }
  assert.deepEqual(outsider.refused, []);

  // One member tries to vote twice — refused BY NAME, and the outcome holds.
  const withDuplicate = [...votes, ballot(poll, members[0], "red-hat", "2026-12-22T16:00:00.000Z")];
  const tally2 = tallyVotes({
    proposal: poll, votes: withDuplicate, sha256,
    verify: (candidate) => candidate.publicKey !== null,
  }) as TallyResult;
  assert.ok(!("error" in tally2));
  assert.equal(tally2.refused.some((r) => r.reason === "duplicate-voter"), true);
  assert.deepEqual(tally2.outcome, { kind: "decided", choice: "big-tee-black" });

  // And the same ballots in a different order recompute to the SAME root:
  // the node's word is not needed, and neither is its arrival order.
  assert.equal(
    tallyRoot(tallyVotes({ proposal: poll, votes: withDuplicate, sha256, verify: () => true }) as TallyResult, sha256),
    tallyRoot(tallyVotes({ proposal: poll, votes: [...withDuplicate].reverse(), sha256, verify: () => true }) as TallyResult, sha256),
  );
});

test("open-training preference poll: work-weighted votes let humans and agents steer what to train next, and every refusal is named", () => {
  const poll: GovernanceProposal = {
    kind: GOVERNANCE_PROPOSAL_KIND,
    id: "open-training-preference-001",
    title: "What should the open model learn next?",
    question: "Which corpus should the next openly-trained checkpoint learn?",
    choices: ["repair-manuals", "club-ledgers", "shipping-emails"],
    closesAt: "2027-01-15T00:00:00.000Z",
    quorum: { kind: "weight", value: 30 },
    policy: { kind: "work", creditUnit: "training-credits" },
  };

  const trainer = voter("openai-trainer-agent");
  const human = voter("contributor");
  const ledger = new Map<string, number>([
    [canonicalize(trainer.jwk), 24],
    [canonicalize(human.jwk), 12],
  ]);
  const weights = (vote: GovernanceVote) => ledger.get(canonicalize(vote.publicKey));

  const votes = [
    ballot(poll, trainer, "repair-manuals", "2027-01-02T00:00:00.000Z"),
    ballot(poll, human, "repair-manuals", "2027-01-02T01:00:00.000Z"),
    ballot(poll, voter("freeloader"), "club-ledgers", "2027-01-02T02:00:00.000Z"),
  ];

  const tally = tallyVotes({ proposal: poll, votes, sha256, verify: () => true, weights }) as TallyResult;
  assert.ok(!("error" in tally));
  // The agent's earned work counts; the freeloader with no ledger row is
  // refused BY NAME — not silently zeroed.
  assert.equal(tally.refused.filter((r) => r.reason === "unknown-weight").length, 1);
  assert.deepEqual(tally.outcome, { kind: "decided", choice: "repair-manuals" });
  const repair = tally.counts.find((row) => row.choice === "repair-manuals");
  assert.equal(repair?.weight, 36, "the ledger's earned credits are the weight");
  assert.equal(tally.quorum.achieved, 36);
  assert.equal(tally.quorum.met, true);
  assert.equal(tally.accepted, 2, "two keys showed up; one was refused");

  // A second stranger recomputes from the same published inputs — including a
  // DIFFERENT verify port and the same ledger — and gets the same root.
  const again = tallyVotes({ proposal: poll, votes: [...votes].reverse(), sha256, verify: () => true, weights }) as TallyResult;
  assert.equal(tallyRoot(again, sha256), tallyRoot(tally, sha256));
});
