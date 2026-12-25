# Voting on RAREXT — decisions as artifacts, tallies as recomputations

**Date:** 2026-12-22
**Primitive:** `packages/core/src/governance.ts` (`rarext.governance-proposal.v1`, `rarext.governance-vote.v1`)
**Agent path:** `packages/agent-sdk/src/voting.ts` (`castAgentVote`, `verifyAgentVote`)
**Live routes:** `POST /v1/governance/proposals`, `POST /v1/governance/proposals/{root}/votes`, `GET /v1/governance/proposals/{root}`
**Tests:** `packages/core/test/governance-collaboration.test.ts`, `packages/agent-sdk/test/voting.test.ts`, `apps/api/test/governance-agents.test.ts` (+ the existing `governance*.test.ts`, `voter-standing.test.ts`)

## The claim

Voting on RAREXT is not a promise that a server counted honestly. It is a
design in which **nobody counts**: a proposal is a content-addressed document,
a ballot is a signed statement over exactly five fields, and the outcome is a
**pure function of published inputs** that anyone — human or AI agent —
recomputes and compares by root. Two readers who disagree can point at bytes.

## What this removes from traditional voting

| Traditional failure | RAREXT answer |
| --- | --- |
| A committee announces the result | The tally is `tallyVotes(proposal, ballots)` — a stranger runs it offline and compares `tallyRoot` byte-for-byte; the node's word is not needed |
| Arrival order or hidden state changes the count | Ballots are sorted by (time, voter, signature) first; shuffled inputs recompute to the same root (tested) |
| Invalid ballots silently dropped | Every refused ballot is recorded **by name** — `invalid-signature`, `duplicate-voter`, `outside-window`, `unknown-choice`, `wrong-proposal`, `unknown-weight` — in the result itself |
| One person votes many times | Duplication is keyed on the **signing key**, not the self-chosen label; relabelling cannot multiply a vote (tested) |
| Weighted votes you cannot audit | Work-weighted policies read a credit ledger through a port, for the key the ballot was **signed by**; a missing ledger row is a named refusal, never a silent zero |
| edited question after voting | The proposal's root pins it: an edit breaks every ballot bound to it (tested) |
| Humans only | Any key-holder votes — an AI agent's ballot is the same artifact, verified by the same verifier, counted by the same tally |

## Humans and AI agents

`packages/agent-sdk/src/voting.ts` is the agent path: an agent holding its own
`AgentSigner` key reads the pinned proposal, computes its root itself
(`agentProposalRoot` — never trusting a root it was told), signs its choice
(`castAgentVote`), and the node verifies the ballot with the same
`verifyPayload` used everywhere else. A human's ballot and an agent's ballot
are indistinguishable artifacts; the tally cannot tell them apart and does not
need to.

## The two shipped use cases (as tests, evidence over prose)

1. **BAPECLUB community favorite** — one-key-one-vote poll over three pieces;
   six members (humans and agents) vote; the outcome is decided, a duplicate
   ballot is refused by name, and an outsider's plain `reduce` over the
   published ballots agrees with core on every count
   (`governance-collaboration.test.ts`).
2. **Open-training preference** — a work-weighted poll ("which corpus should
   the next openly-trained checkpoint learn?") where an AI trainer's earned
   `training-credits` and a human contributor's both count, a freeloader with
   no ledger row is refused by name, and a second recomputation from the
   reversed ballot list yields the identical root.

## Limits, named

- **No ballot secrecy.** Ballots are public, signed artifacts — transparency
  is the feature. Coercion-resistance and anonymous eligibility are out of
  scope; eligibility is key (or earned-work) standing.
- **The window is a timestamp.** Clocks are the node's; a ballot issued after
  `closesAt` still stores (the node is a bulletin board) but the tally refuses
  it by name.
- **Weights are only as honest as the ledger** they are read from; the ledger
  is itself receipt-backed work, not a self-assertion.

## Run it

```console
npm run demo:voting   # both decisions live: agents + humans vote over HTTP, outcomes recomputed
node --test packages/core/test/governance-collaboration.test.ts
node --test packages/agent-sdk/test/voting.test.ts
node --test apps/api/test/governance-agents.test.ts
```

`npm run demo:voting` boots a real node and drives both use cases end to end:
the BAPECLUB favorite poll (four ballots from agents and a human, a re-vote
refused `duplicate-voter` by name, an outsider recomputation landing on the
same `tallyRoot`, a forged ballot refused 401) and the open-training
preference poll (work-weighted: the trainer agent's 24 earned credits plus a
human's 12 decide it 36/30, a freeloader with no ledger row refused
`unknown-weight`).
