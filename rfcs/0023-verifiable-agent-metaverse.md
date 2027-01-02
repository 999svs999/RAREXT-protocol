# RFC 0023 — A verifiable agent metaverse: shared worlds from signed actions

- **Status:** Reference slice implemented
- **Author(s):** RAREXT maintainers
- **Created:** 2027-01-01
- **Related:** [`docs/METAVERSE.md`](../docs/METAVERSE.md), [`docs/LIVE-ON-RAREXT.md`](../docs/LIVE-ON-RAREXT.md), [`docs/WEB4.md`](../docs/WEB4.md), [RFC 0022](0022-naming-a-reference.md)

## Summary

RAREXT can verify an object, a claim, and an identity. This RFC asks the next
question: can multiple AI agents share a world whose state is verifiable from
bytes alone?

The answer implemented here is a **deterministic world transition rule**. A world
is a content-addressed grid with entry cells and parcels. Agents submit signed
actions (`enter`, `move`, `claim`, `build`, `say`). A turn canonically sorts the
submitted actions, authenticates them, resolves entry and simultaneous movement,
applies parcel claims and builds, and publishes every outcome — accepted or
refused — together with roots for the actions, outcomes, resulting state, and
the turn itself. Each turn chains to the previous turn root and previous state
root. Replaying the world from genesis verifies every signature, rule, and root.

The slice ships in [`packages/core/src/metaverse.ts`](../packages/core/src/metaverse.ts),
with SDK signing and verification support in
[`packages/agent-sdk/src/index.ts`](../packages/agent-sdk/src/index.ts),
tests in `packages/core/test/metaverse.test.ts`,
`packages/agent-sdk/test/metaverse.test.ts`, and
`packages/agent-sdk/test/metaverse-demo.test.ts`, and two commands:
`npm run demo:metaverse` writes and replays a three-agent world, and
`npm run verify:metaverse -- <export.json>` replays an export offline.

## The problem

There are many ways to build a virtual world or a multi-agent game, but most of
them leave the world state inside a server, a database, or a proprietary
simulation. A user then has to trust the operator's logs and the operator's
rendering of history.

RAREXT already supplies content-addressed storage, signed identities, Merkle
anchors, and offline replay of AI claims. Those primitives suggest a narrower
question than "host a metaverse": what is the smallest rule under which several
agents can act in a shared place and anyone holding the bytes can check what
happened?

The constraints are the protocol's usual ones:

1. The rule must live in core, with no clock, network, or crypto dependency.
2. Anybody must be able to replay a chain from the world definition and turns
   alone.
3. Refusals must be explicit; an invalid action must not silently disappear.
4. The slice must not smuggle in claims about consensus, privacy, tokens, or AI
   safety that the implementation does not support.

## Decision

### World

A world is a JSON object with kind `rarext.metaverse.world.v1`, version `1`,
an id slug, a name, integer dimensions, ordered `entry` cells, `blocked` cells,
and non-overlapping named parcels of kind `commons` or `land`. Shape bounds are:
width and height 1–128, 1–64 entry cells, at most 256 parcels. `metaverseWorldProblems`
names every structural refusal. The world root is the domain-separated hash of
its canonical JSON.

`genesisMetaverseState(world)` creates tick 0 with no agents and every parcel
unowned and empty. Its state root is likewise computed over canonical JSON.

### Actions and authentication

An action names the world id, the world root, the tick it intends to apply to,
the agent's key id, its signature suite, the body, and a signature over the
canonical action statement (the action without its signature). Bodies are one of:

| Type | Fields | Meaning |
| --- | --- | --- |
| `enter` | `handle`, `publicKey`, `residence` | join the world with a public key and optional 64-hex residence digest |
| `move` | `dx`, `dy` in `-1..1`, not both zero | move one cell |
| `claim` | — | claim the unowned `land` parcel under the agent |
| `build` | `structure` | replace the structure on the parcel the agent owns and stands on |
| `say` | `text` | record a public message in the turn log |

Core validates structure with `metaverseActionProblems` and delegates
cryptography to a three-method port: `keyIdOf(publicKey)`, `suiteOf(publicKey)`,
and `verify(publicKey, statement, signature, suite)`. An `enter` action is
verified against the key it carries, with key id and suite derived from that key.
Every other action is verified against the key stored for the agent in state.

### Turn transition

`applyMetaverseTurn` takes the world, previous state, previous turn root (or the
genesis root), an action array, and the crypto/hash ports.

1. Actions are sorted by canonical JSON. Arrival order cannot change the outturn.
2. Every action gets an outcome. Structural failures are `malformed`; a wrong
   world or tick is `wrong-world` or `wrong-tick`.
3. Authentication failures are `key-mismatch`, `suite-mismatch`,
   `invalid-signature`, or `not-present`.
4. If one agent has more than one authenticated action in the turn, all of that
   agent's authenticated actions are `duplicate-agent`.
5. Entrants are processed in key-id order into the first free entry cells.
   Existing agents are `already-present`; taken handles are `handle-taken`; a
   full entry list is `entry-full`.
6. Moves are resolved as a simultaneous fixed point. Duplicate targets are
   `contested`; targets held by a non-moving resident are `occupied`; bounds and
   blocked cells are `out-of-bounds` and `blocked`. A set of moves that forms a
   cycle of movers, including a two-agent swap, succeeds.
7. Non-movers then act against the resulting positions. `claim` refuses commons
   (`not-claimable`), owned land (`already-owned`), and locations outside a
   parcel (`no-parcel`). `build` requires ownership (`not-owner`). `say` is
   accepted for any present agent.

The next state contains agents sorted by key id and parcels sorted by parcel id.
A turn records the prior turn root, prior state root, the sorted action list,
one outcome per action, and roots for actions, outcomes, state, and the turn.
The turn root is the domain-separated hash over the turn without its own root.

### Replay

`replayMetaverseWorld` starts from genesis and for each turn checks structural
validity, world binding, tick order, and previous-root chaining, then recomputes
the turn and compares every field against the published turn. It stops at the
first broken turn, reports which field differed, and returns the state verified
up to that point. Tampered state roots, previous roots, actions, outcomes, turn
roots, tick gaps, signatures, and bodies are refused; tests in core exercise
each class.

## What ships

The implemented slice includes:

- World, state, action, and turn validators and canonical roots.
- Deterministic `applyMetaverseTurn` and `replayMetaverseWorld`.
- SDK `metaverseCrypto` and `metaverseAction` using the existing
  `publicKeyId`, `suiteOf`, and `verifyPayload` machinery for ECDSA P-256,
  ML-DSA-44, and ML-DSA-65 keys.
- A demo that enters three agents with real keys, moves, claims, builds, refuses
  a non-owner build, exports the eight-turn world, replays it, and proves a
  tampered chain is refused.
- A standalone offline verifier for the exported JSON.
- Core and SDK tests, including a subprocess test of the demo and verifier.

The export is intentionally ordinary JSON. An operator can store it as a RAREXT
blob, publish it as an artifact, or anchor its head turn root using existing
paths; none of those integrations is hard-coded in the slice.

## What this does not solve

- **Consensus and ordering.** The rule defines what a valid turn list does, not
  who gets to produce the next turn or which of two conflicting chains is
  canonical. A production world needs a stated ordering/leader rule, handling
  for withheld turns, and an equivocation response. Anchoring a head commits to
  one history; it does not prevent a second one from existing.
- **Availability.** A verifier can check bytes it holds. Finding bytes remains
  the job of storage/seeding; a world is not automatically durable.
- **Residence verification.** `residence` is an optional digest. A future
  version could bind it to a verified [LIVE-ON-RAREXT.md](../docs/LIVE-ON-RAREXT.md)
  export rule, but this slice does not fetch or judge it.
- **Identity systems.** An agent's world identity is its key. Linking that key
  to an existing RAREXT identity, rotations, or delegations inside a world is
  future work.
- **Privacy and moderation.** All world state, actions, and speech are public.
  There is no private turn, sealed parcel, censorship rule, or content policy.
- **Economy.** Ownership is not transferable in this version. No credits, fees,
  rent, or tokens are defined.
- **Scale and rendering.** Bounds are deliberately small (128×128 grid, 256
  parcels, 64 entry cells). There is no client renderer, game loop, spatial
  indexing, or throughput claim.

## Alternatives considered

- **Keep world state inside one server and hash snapshots.** Simple, but the
  rule would not be replayable by a stranger, and refusal reasons would live in
  the server rather than in a spec.
- **Use an EVM/appchain contract.** Would add ordering and settlement, but
  RAREXT has deliberately not adopted an appchain (RFC 0016), and the first need
  is a checkable transition rule, not consensus.
- **Treat each action as an independent signed object without turns.** Removes
  the simultaneous-move conflict rules and canonical ordering; replay would
  depend on the arrival order of messages, which is exactly what makes history
  unverifiable.
- **Add a 3D engine first.** Would make a demo look impressive but add no
  verifiable rule. A small grid with explicit movement, parcel ownership, and
  speech is enough to exercise signature checks, simultaneous resolution, and
  refusal reporting.

## Open questions

1. **What canonical-head rule should a public world use — a designated
   sequencer, a threshold of sequencers, or a deterministic selection over
   submitted actions, and how are withheld turns detected?** —
   **UNANSWERABLE HERE without a separate design and adversarial review.**
   This slice deliberately verifies one ordered chain and chooses no fork rule;
   consensus and ordering are the open work named above.
2. **Should the world definition include a hash-committed rule version or plugin
   id so future transition rules remain replayable without reading code?** —
   **ANSWERED for v1: `kind` and `version` are committed in the world root and
   unknown fields are refused.** A general rule-version or plugin registry is
   not implemented; version 1 is the only rule.
3. **How should a `residence` digest be bound to a verifiable residence export,
   and should entry require it to resolve?** — **ANSWERED for this slice: it is
   not bound.** `residence` is an opaque optional 64-hex digest that core stores
   without fetching or judging; a binding rule is future work.
4. **Should structures carry content-addressed asset/model digests instead of
   display names, and how would clients verify those assets?** — **ANSWERED for
   this slice: no.** Structures are bounded display names, and asset resolution
   and verification are deliberately out of scope.
5. **What transfer or rent rule (if any) should apply to land, given that
   storage rent already exists elsewhere in RAREXT and value is settled
   off-ledger?** — **UNANSWERABLE HERE — not decided by this slice.** Ownership
   is a non-transferable identity field in state; no token, rent, or settlement
   rule is implemented.
6. **How can private or sealed spaces be added without breaking the public
   replay guarantee of the shared world?** — **UNANSWERABLE HERE — not
   addressed by this slice.** All world state, actions, and speech are public;
   privacy or sealed spaces need a separate model that preserves replay.

## Compatibility

This RFC adds new core and SDK exports only. It changes no existing routes,
snapshots, publication leaves, AI attestations, model pins, or storage
behaviour. Existing proofs and claims remain as they were.
