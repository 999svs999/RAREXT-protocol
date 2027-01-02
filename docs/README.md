# Documentation

The README says what the project is. This page says which document answers your
question, and in what order to read them.

The open questions are not hidden in a roadmap footnote: they live in the storage
frontier, linked once below. Read that before treating any storage claim here as
settled.

## Suggested reading order

**App developer** — build against the registry without adopting the whole protocol:
APP-PROTOCOL → ARCHITECTURE → SEMANTICS → PRIVACY → STORAGE-ECONOMY → OPERATIONS →
GLOSSARY.

**Verifier operator** — run a node, a holder, or an independent verifier:
ARCHITECTURE → CRYPTO → SEMANTICS → CHAINS → STORAGE-ECONOMY → STORAGE-SECURITY →
OPERATIONS → MIRRORS → GLOSSARY.

**Researcher or skeptic** — test the claims rather than the pitch:
LITEPAPER → WEB4 → PRIOR-ART → STORAGE-FRONTIER → STORAGE-ECONOMY → STORAGE-SECURITY →
CRYPTO → WORK → MARKET.

Those are names, not links, so every document is linked once in the reference below.

## Reference

| Document | The question it answers |
| --- | --- |
| [APP-PROTOCOL.md](APP-PROTOCOL.md) | How does an app publish an artifact, get it verified, and read it back over HTTP? |
| [AI-VERIFICATION.md](AI-VERIFICATION.md) | How does RAREXT verify AI artifacts — exact, generative, and bounded claims — and how do I check one myself? Training is covered too: three certified optimizer-trajectory shapes (MLP, attention, stacked), each re-verified in the browser's certified-training panel. |
| [MODEL-RUNTIME.md](MODEL-RUNTIME.md) | How do I deploy a large model (local engine, remote provider, or RAREXT network) and publish every inference as an exact, replayable RAREXT transcript? |
| [WEB4-MODEL.md](WEB4-MODEL.md) | How do the weights and the engine themselves live on RAREXT — model bundles, sharded blobs, portable engine runtimes, a provider node that fetches and verifies both, and a run a stranger can replay? |
| [AI-CAPABILITY-AUDIT.md](AI-CAPABILITY-AUDIT.md) | Can RAREXT AI do everything other AI can do, and do it better — measured live against a real 0.5B container, with the gaps and the two defects the audit found and fixed? |
| [SOTA-COMPARISON.md](SOTA-COMPARISON.md) | Is RAREXT better than the state of the art — measured against llama.cpp on the same weights, on the axes it can win (receipts, determinism) and the ones it loses (throughput 20x), with the engine independently verified against a third implementation in `tools/oracle/`? |
| [SOTA-2026.md](SOTA-2026.md) | What did the December 2026 frontier (FlashProve provable inference, Agent-as-a-Verifier, "You don't need long context") establish, and which of it can RAREXT verify today vs. which of its own losses stay named? |
| [RESEARCH-TRAINING.md](RESEARCH-TRAINING.md) | What does the latest verifiable-training research (ZK proofs of training, data provenance, verifiable-reward RL) establish, and what do RAREXT's shipped `training-run` (tanh MLP), `transformer-training-run` (causal attention) and `stacked-transformer-training-run` (multi-head, multi-layer attention + LayerNorm) layers actually check — with their named limits? |
| [MODEL-DISTRIBUTION.md](MODEL-DISTRIBUTION.md) | How does RAREXT's own `rarext-native-3` model reach GitHub, the website, Hugging Face, Kaggle and the RAREXT network — what is staged locally, how digests are verified, and which publication steps stay operator-gated? |
| [VOTING.md](VOTING.md) | How voting works on RAREXT: proposals as content-addressed documents, signed ballots from humans and AI agents, tallies as pure recomputations with refusals named — with the BAPECLUB-favorite and open-training-preference flows as tests, and the limits (no ballot secrecy, key/work eligibility) named. |
| [UI-UX-BENCHMARK.md](UI-UX-BENCHMARK.md) | Is the front door actually good — ranked against the top 10 AI brands across 21 targets, on performance, accessibility, and UX, with the method, the scores, the ties, the gates, and the screenshots? |
| [CLOUD-RUNTIME.md](CLOUD-RUNTIME.md) | How do I run the model entirely in the cloud — remote endpoint, no local weights or inference, a public gateway, and the registry/mirror/anchor/discover path? |
| [ARCHITECTURE.md](ARCHITECTURE.md) | What are the components, what talks to what, and which parts are still target-state? |
| [AGENT-GUIDE.md](AGENT-GUIDE.md) | I am driving a coding agent here — what is the gate, the layout, and the rules it gets wrong? |
| [BRANDING.md](BRANDING.md) | Which brand is speaking, and what may each one claim? |
| [CHAINS.md](CHAINS.md) | How is an anchor written to a chain, and how is it read back independently? |
| [CLAIMS.md](CLAIMS.md) | Which published claims are mechanically checked against the code, and which documents are deliberately prose? |
| [CRYPTO.md](CRYPTO.md) | What does the protocol assume cryptographically, and what breaks under a quantum adversary? |
| [FAIR-LAUNCH.md](FAIR-LAUNCH.md) | How does a token launch become a checkable trajectory instead of a badge? |
| [GENERATIONS.md](GENERATIONS.md) | What are the network (5G→8G), model-size (6G→8G), web, and protocol generations, and how is the ladder a recomputable commitment? |
| [GLOSSARY.md](GLOSSARY.md) | What does this protocol mean by adapter, anchor, attestation, build, or holder? |
| [HARDENING.md](HARDENING.md) | What storage failures are tested, what is recovered, and what is still not handled? |
| [LITEPAPER.md](LITEPAPER.md) | What is the thesis, and what is explicitly not being sold? |
| [LIVE-ON-RAREXT.md](LIVE-ON-RAREXT.md) | Can an AI, and an agent, live on RAREXT — an existence of content-addressed bytes that survives the node that served it? |
| [MARKET.md](MARKET.md) | How can agents, robots, and people trade on the same terms without the protocol knowing what they are? |
| [METAVERSE.md](METAVERSE.md) | How do AI agents share a verifiable world of signed actions, deterministic turns, and replayable state — and what is explicitly not claimed? |
| [MIRRORS.md](MIRRORS.md) | Can the registry survive its operator, and what exactly does a mirror prove? |
| [OPERATIONS.md](OPERATIONS.md) | What must an operator back up, restore, migrate, and monitor? |
| [OPERATOR.md](OPERATOR.md) | How do I run holders, the API, pinning, and GC, and what is still missing? |
| [PRIOR-ART.md](PRIOR-ART.md) | What already exists, what does it not do, and what narrow composition is actually new? |
| [PRIVACY.md](PRIVACY.md) | How do unlisted and sealed artifacts stay out of the feed while remaining addressable? |
| [RESOLVE-JSON.md](RESOLVE-JSON.md) | How does a machine consume a RAREXT resolution verdict — the invocation, the outcome schema, and the exit codes — without reading the resolver's source? |
| [SEMANTICS.md](SEMANTICS.md) | What does a passing verifier result mean, who owns that meaning, and how is drift detected? |
| [STORAGE.md](STORAGE.md) | What storage runs today, what was measured, and what the measurements do not prove? |
| [STORAGE-ECONOMY.md](STORAGE-ECONOMY.md) | How do erasure coding, placement, retention proofs, repair, and metering fit together? |
| [STORAGE-FRONTIER.md](STORAGE-FRONTIER.md) | Which compression and representation questions are open, and what would count as an honest answer? |
| [STORAGE-SECURITY.md](STORAGE-SECURITY.md) | What storage attacks are handled, what do tokens mean, and which security findings are still open? |
| [TRANSITION.md](TRANSITION.md) | How does a site that already answers on a DNS name publish a RAREXT statement, with no migration, new server, or install? |
| [WEB4.md](WEB4.md) | What is web4 here, and which primitive is still missing? |
| [WORK.md](WORK.md) | What work can a person or agent do, how is it checked, and what does it pay? |

## Stale or draft material

- **ARCHITECTURE.md** opens with “v0 scaffold” and describes the target architecture;
  parts of it lag the code. Treat the wire protocol and tests as current.
- **LITEPAPER.md** is version 0.1, a draft for public comment, not a feature list.
- **PRIOR-ART.md** is a snapshot of what was checked when it was written. Re-check a
  competitor before quoting the comparison.
- **STORAGE-FRONTIER.md** is a research agenda. The measured failures are in
  [`bench/storage/NEGATIVE-RESULTS.md`](../bench/storage/NEGATIVE-RESULTS.md), and a
  result that is not in the benchmark has no storage claim.

Where the open questions live: the storage frontier, in the reference above.
