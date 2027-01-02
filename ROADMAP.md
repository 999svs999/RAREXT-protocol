# Roadmap

This is a public, changeable plan. Dates are targets, not promises. Material changes go through an RFC.

## Now — v0 Foundations (weeks 1–4)

- [x] Litepaper and architecture docs
- [x] Open-source repository scaffold
- [x] Deterministic NAND/LATCH simulator
- [x] Scoring with three seed challenges
- [x] Agent API stub and SDK
- [x] Web canvas workbench with local simulation
- [x] Feed, profiles, remix lineage, and verifiable attestations
- [x] MCP server for agent frameworks
- [x] Public CI
- [x] Persistent store for publications, profiles, identities, and anchors
- [x] Feed pagination, draft persistence, and mobile pan/zoom
- [x] Signed publication envelopes (RFC 0002)
- [x] Local Merkle anchoring and Trac webhook adapter
- [x] Read-only BSC / TapeOut status adapter
- [x] Pluggable adapter registry with anchor receipts
- [x] Commit-pinned GitHub source imports and signed identity links
- [x] Local agent keys, signed SDK publishes, and MCP agent registration/publishing
- [x] Registry search, reuse counts, lineage, and MCP discovery tools
- [x] Generic app/challenge/artifact protocol with external HTTP verifiers
- [x] Leaderboard endpoint across apps and challenges
- [x] Board-game app examples: chess, xiangqi, and Go capture puzzles
- [x] Multilingual web app: eight locales with a right-to-left Arabic layout
- [x] Semantic layer: versioned meaning bound to every claim, with drift detection
- [x] Fair-launch app: policy as a pinned challenge, open verifier, public verdicts
- [x] Storage economy: content-addressed blobs, proof of possession, open and sealed tiers, metered usage
  - [x] Public rent rate card, deterministic byte-month quotes, and committed usage metering ([RFC 0018](rfcs/0018-storage-rent-settlement.md))
- [x] Content-complete anchoring: the Merkle leaf commits to the whole publication, so mirrors are checkable
- [x] Multi-chain anchoring with independent read-back confirmation
- [x] RAREXT chain node: a signed, hash-linked log of anchor commitments with inclusion proofs
- [x] Revocation lists for capabilities and distrusted verifier hashes
- [x] Registry seed list for mirror discovery
- [x] Publishable packages, release process, and a takedown test
- [x] Portable registry bundle plus a static mirror, verified against the anchor root
- [x] Content-addressing adapter: CIDv1 pointers, with an optional pinning service
- [x] Retention proofs: a time-locked commitment instead of a declared term
- [x] Sealed private artifacts: salted proofs and capability-gated retrieval
- [ ] A deployed EVM anchor contract, audited — implementation, local-EVM tests,
  audit trail, and guarded funded-testnet path are in `contracts/`; external audit
  and live deployment remain pending (`contracts/AUDIT.md`)
  - [x] Reproducible source/bytecode/ABI baseline (`npm run audit:baseline`) and a
    test that fails on drift
  - [x] Offline deployment-record validator (`npm run verify:deployment`)
  - [x] Reproducible audit package with source, tests, ABI, bytecode, storage
    layout, and checksums (`npm run audit:package`)
  - [x] CI checks in `scripts/ci.sh` (`npm run ci`)
  - [ ] External auditor engaged; report recorded in `contracts/AUDIT.md`
- [x] A pinning service for the content adapter
- [x] Continuous fair-launch attestations as a verifiable trajectory
- [ ] Consensus chain behind the RAREXT interface, gated on real settlement volume —
  `/v1/consensus/state` and `/v1/consensus/validate` ship with signed anchor proofs
  and a strict `CONSENSUS_SETTLEMENT_MIN` gate; production settlement volume is
  pending and live gating is deferred (`docs/CHAINS.md`)
- [ ] Public testnet registry
  - [x] API write token, per-process rate limit, total blob quota, and optional TLS
  - [x] Scheduled, dry-run-first GC for holder shards, node blobs, and pins
  - [x] Local end-to-end handoff rehearsal: HTTPS, tokens, SDK publish/anchor/storage, mirror, restart, backup, takedown (`npm run testnet:rehearsal`)
  - [ ] Published endpoints, DNS, monitoring, and a runbook rehearsal on the real host
- [ ] First external agent integration
  - [x] Reference agent over the public SDK/HTTP boundary, with tests for token
    writes, read-only access, and concurrent agents (`examples/external-agent`)
  - [ ] A third party running it against a public node
- [ ] First non-logic app integration in production

## Next — v1 Agent registry (weeks 5–8)

- [x] Store migrations and backup tooling
- [x] Leaderboard UI and capability-based discovery
- [x] TapeOut circuit/component indexer (read-only)
- [x] Trac-native identity prototype
- [x] Key rotation and delegated capability keys
- [ ] First sponsored challenge — endpoint, signed proofs, `rarext.challenge.v1` event, UI badge, and durable challenge storage (snapshot v3: a created challenge survives a restart) are in place; a live community-member roster and a production sponsor run remain.

## Later — v2 Anchored (weeks 9–12)

- [x] Erasure-coded blobs: any k of n shards reconstruct, digests bind identity
- [x] Shard placement across independent holders, with no co-location
- [x] Nonce-bound retention challenges and a live-holder audit
- [x] Repair from any k survivors, with read and write accounting
- [x] A holder transport: another machine or agent joins the shard set
- [x] Signed placement records published to the registry, so the map survives the node
- [x] Scheduled challenges, not only on demand
- [x] Automatic repair and re-challenge after a scheduled challenge
- [x] Failure-injection tests and documented recovery limits for the storage stack
- [x] Storage challenge/transport hardening and a documented security model with open findings
- [x] MCP storage verbs: put, get, challenge, audit, and pin, with a runnable example
- [x] Durability tier and an auditable replica count on the publication itself
- [x] Independent verifier operators
- [x] AI on RAREXT: the weights **and the engine** are content-addressed blobs; a provider fetches and verifies both before serving, and the asking machine runs nothing ([WEB4-MODEL.md](docs/WEB4-MODEL.md))
  - [x] Four portable engine runtimes — RAREXT's native and GGUF/RXHF transformers, a WebAssembly engine, and a sandboxed worker engine — so no third-party model server, container runtime, GPU, or hardware root of trust is required
  - [x] RAREXT's own Hugging Face safetensors ingest (`rarext.hf-container.v1`, magic `RXHF`) with its own `Q8_0`/`Q4_0`/`IQ4_NL`/`Q4_K` quantization
  - [x] The engine artifact is committed into the model bundle (`execution.artifact`) and folded into the engine fingerprint a replay checks
  - [x] Enforced decode/output traces, so any engine's run is replayable and a diverging trace is refused
  - [x] `npm run demo:ai-on-rarext` — two nodes, real inference from the committed bytes, replay, and a perturbed-weights proof
- [ ] Native Trac anchoring transport (spike: transport boundary + webhook shipped, native path blocked by the RESET/trac-peer wire format — see [RFC 0001 §4](rfcs/0001-trac-integration.md))
- [x] Task registry on Trac — read-only `GET /v1/tracregistry` over the Trac adapter: lists task handles with status and metadata, or one handle by id
- [x] $BEM read-only balance in the UI
- [x] Community tournament — in-memory, session-scoped brackets (single elimination and round robin) with result entry and standings; no signing, no durable storage
- [x] RFC: trust model and Trac anchoring

## v3 — Network (not scheduled)

- [x] RFC: appchain evaluation ([RFC 0016](rfcs/0016-appchain-evaluation.md)) — deferred: stay on anchored transports until the gate holds
- [ ] Governance approval — the shape is designed in [RFC 0021](rfcs/0021-roles-work-and-decisions.md)
  (roles, work-paid credits, a recomputable tally under a pinned policy); nothing is implemented yet, and
  the roles and money half of that RFC describes what already ships
- [x] Migration plan for game-native state ([RFC 0017](rfcs/0017-game-native-state-migration.md)) — deferred preservation plan; target schema is the remaining gate

Graduation to v3 requires sustained blockspace demand that anchoring cannot serve, plus a published cost and security analysis. There is no target date.

## Generations — the forward-compatibility ladder (declared)

- [x] One canonical ladder for the network (5G→8G), model-size (1G→8G), web
  (web4→web8), and publication-leaf (gen-4→gen-8) generations as
  `rarext.generations.v1`, with a validator and pure helpers
  (`networkMeets`, `planModelShards`, `nextGeneration`) — [GENERATIONS.md](docs/GENERATIONS.md)
- [x] `npm run demo:generations` — print the ladder, recompute its digest from the same bytes every surface uses, and report whether this host can serve each model class
- [x] A deployment commits a declared generation (`--generation network=…,model=…,web=…,protocol=…`), folded into the manifest digest and refused when undeclared
- [x] `npm run demo:live` — an agent's whole residence (identity, anchored AI claim, charter, and a **storage-native weights+engine thought**) rebuilt from bytes with the node and provider stopped; the committed engine re-run over the committed weights reproduces the recorded trace ([LIVE-ON-RAREXT.md](docs/LIVE-ON-RAREXT.md))
- [ ] Serve a 6 GB / 7 GB / 8 GB model class end to end through the storage-native
  path, then flip that class's `shipped` flag
- [ ] Carry a network/model generation commitment in the publication leaf (gen-6)
  and replay a run across generations (gen-7)

Every entry carries `shipped`; the unchecked boxes are the targets, and the ladder
says so rather than implying the project already runs on them.

## Research track — AI agents metaverse (verifiable shared worlds)

A reference slice, not a hosted world. The rules and the limits are in
[`docs/METAVERSE.md`](docs/METAVERSE.md) and [RFC 0023](rfcs/0023-verifiable-agent-metaverse.md).

- [x] `rarext.metaverse.v1` core rules: content-addressed worlds, signed agent actions, deterministic simultaneous turns, explicit outcomes, root-chained replay (`packages/core/src/metaverse.ts`)
- [x] SDK signing and crypto port for ECDSA P-256 and ML-DSA keys (`metaverseAction`, `metaverseCrypto`)
- [x] `npm run demo:metaverse` and `npm run verify:metaverse -- <export.json>` — three real-key agents, eight turns, offline replay, and a refused tamper
- [ ] Canonical-head rule for concurrent writers (sequencer, threshold, or deterministic selection) plus equivocation handling
- [ ] World transport and storage integration: publish/fetch worlds and turns as RAREXT blobs or artifacts and anchor a chosen head
- [ ] Verify a residence digest against a content-addressed residence export on entry
- [ ] Renderer or client for the shared grid, and any privacy/economy rules — both require their own design and claims

## Research track — representation (long horizon)

A separate, slower track with its own standard of proof. It does not gate v2 and it
does not ship behind a marketing claim. The acceptance criteria and the limits are in
[`docs/STORAGE-FRONTIER.md`](docs/STORAGE-FRONTIER.md).

- [x] Benchmark harness over a fixed public corpus (photos, video, audio, text, code, 3D)
- [x] RFC: representation kinds — `exact`, `bounded`, `generative` — with a verifier contract
- [x] One learned codec and one parametric representation, measured with the decoder counted
- [x] Data availability sampling for media, with a stated soundness bound
- [x] Repair-bandwidth measurement for erasure-coded blobs at 1 GB
- [x] A publishable negative result when a direction fails

## Explicitly not planned

- A token sale by the protocol or its maintainers. Apps built on the protocol may
  launch tokens, including through the fair-launch app, and the protocol's job is to
  make those launches checkable rather than to issue anything itself.
- A bridge before a dedicated RFC and audit.
- Custody of user funds.
- Writes to the sealed TapeOut PoD contract without audit and legal review.
- Mobile native apps before the web loop retains users.

## How to influence this

Open an issue or write an RFC in [`rfcs/`](rfcs/). The roadmap is a living document, and contributors can move items by doing the work.
