/**
 * Agent voting — the piece that lets an AI AGENT (not just a human with a test
 * harness) take part in a RAREXT decision end to end: read the pinned proposal,
 * decide, sign the ballot with the agent key it already holds, and hand the
 * node a vote any stranger can verify.
 *
 * The vote IS the protocol's `rarext.governance-vote.v1` — no agent-specific
 * shape, no side channel. The signature covers exactly the five statement
 * fields core defines (`voteStatement`), so an agent ballot is checked by the
 * same verifier, counted by the same deterministic tally, and refused by the
 * same named refusals as a human's. Identity is the KEY, never the label: an
 * agent and a human are indistinguishable to the tally, which is the point.
 */
import { createHash } from "node:crypto";

import {
  GOVERNANCE_VOTE_KIND,
  proposalRoot,
  voteProblems,
  voteStatement,
} from "../../core/src/index.ts";
import type { GovernanceProposal, GovernanceVote, VoteStatement } from "../../core/src/index.ts";
import { verifyPayload } from "./index.ts";
import type { AgentSigner } from "./index.ts";

/** The exact hash the node uses for proposal roots: plain SHA-256 hex. */
export function voteSha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** The root a vote must name — computed, so an agent never trusts a root it was told. */
export function agentProposalRoot(proposal: GovernanceProposal): string {
  return proposalRoot(proposal, voteSha256);
}

export interface AgentVoteOptions {
  /** The voter label. Optional and cosmetic: identity is the signing key. */
  voter?: string;
  /** ISO instant the ballot is issued; defaults to now. */
  issuedAt?: string;
}

/**
 * A protocol-valid ballot signed by the agent's own key. The choice must be
 * one the proposal offers — the tally refuses anything else by name, and a
 * client that pre-refuses is a convenience, not the boundary.
 */
export function castAgentVote(
  signer: AgentSigner,
  proposal: GovernanceProposal,
  choice: string,
  options: AgentVoteOptions = {},
): GovernanceVote {
  const base = {
    kind: GOVERNANCE_VOTE_KIND,
    proposalRoot: agentProposalRoot(proposal),
    choice,
    voter: options.voter ?? `agent-${signer.keyId.slice(0, 24)}`,
    issuedAt: options.issuedAt ?? new Date().toISOString(),
    suite: signer.suite,
    publicKey: signer.publicKey,
  } as unknown as GovernanceVote;
  const statement: VoteStatement = voteStatement(base);
  return { ...base, signature: signer.sign(statement) };
}

/**
 * Verify a ballot the way the node does — against the key the vote itself
 * carries — plus the shape check core owns. True only for a ballot whose
 * signed fields are exactly the ones carried.
 */
export function verifyAgentVote(vote: GovernanceVote): boolean {
  if (voteProblems(vote).length > 0) return false;
  return verifyPayload(
    vote.publicKey as Parameters<typeof verifyPayload>[0],
    voteStatement(vote) as unknown as Record<string, unknown>,
    vote.signature,
  );
}
