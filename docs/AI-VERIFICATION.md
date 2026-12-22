# AI verification on RAREXT

RAREXT verifies AI artifacts the same way it verifies everything else: by
recomputation, not by trust. What is new is *what* gets recomputed. Byte
equality — the right standard for a netlist or a shard — is the wrong standard
for a neural reconstruction regenerated on other hardware. The protocol
therefore gives every claim an explicit **representation kind**, and each kind
has its own definition of "correct".

This is the verification primitive of [web4](WEB4.md) applied to models: you do
not ask a platform whether an AI output is what its publisher says; you replay
or recompute it yourself, in a browser tab if that is all you have.

## The three representation kinds

| Kind | Question answered | How it is checked | Built-in verifier |
| --- | --- | --- | --- |
| `exact` | Are these the same bytes? | Hash equality against the committed digest. | every existing path (logic, storage) |
| `generative` | Does this output come from the committed model and seed? | Deterministic replay: regenerate from the digest-bound model + seed and compare. | `ai-generative` |
| `bounded` | Is this reconstruction within the promised distance of the reference? | Pure metric computation against the committed reference, checked against the committed bound. | `ai-bounded` |

The kind lives on the claim (`Claim.representation`), the attestation
(`Attestation.representation`), and the verification output. A claim without a
representation is an `exact` claim — nothing existing changes meaning.

## Generative: provenance by replay

An `ai.generative` artifact commits three things: a **model** (a deterministic
generator whose canonical-JSON hash is its identity — v1 ships the `xorshift32`
class with its shift params and output vocabulary), a **seed**, and the
**claimed output**. Verification ignores the claim and replays: the same model
digest and seed must regenerate exactly the claimed output. The attestation's
trace binds `modelDigest`, `seed`, `steps`, and the expected output, so the
evidence is recomputable by anyone, forever.

Changing any model parameter, any vocabulary entry, or the seed changes the
digest or the output and fails the replay. The attestation is about
*provenance* — that this output came from that model — not about the text
being good.

Replay is bounded before it materializes anything: a vocabulary token is at most
256 UTF-16 code units, a claimed output is at most 1 MiB, and the installed
model's longest token multiplied by the challenge's step count must also fit
within that output bound. A malformed or oversized body/spec is refused instead
of being replayed, so one request cannot turn a tiny model into an arbitrarily
large string.

### Media renditions

An `ai.generative` artifact may carry a picture beside its output. The picture
is not an uploaded file that the claim merely points at: it is a pure function
of the committed model, the seed, and a side length. The rule is
`xorshift32-image-v1` — step the same recurrence, emit the low byte per channel,
fill the raster row-major as R,G,B. The artifact records the digest of those
raw raster bytes, and the PNG is one faithful encoding of them.

Verification re-derives the raster from the commitment and compares digests.
The browser does this itself; when a mirror supplies the inline blob bytes, it
also hashes those bytes against the recorded blob digest. A substituted picture
or a hand-drawn replacement fails both checks, and neither check trusts the
mirror or the attestation. The raw-raster digest is the commitment, so the
result does not depend on which PNG encoder produced the file.

### What the serving side checks about a rendition

The rendition is part of the claim, so the verifier checks it — not only the
reader's browser. When an AI artifact carries a picture, the verifier re-derives
the raster from the commitment and compares it with the committed digest:

- a rendition whose **rule** this build does not implement is refused outright: a
  shape that cannot be checked must not be attested;
- a malformed rendition (a digest that is not a digest, a zero or fractional side
  length, a non-PNG media type, a zero byte count) is refused the same way;
- a rendition whose raster does not re-derive from the committed model and seed
  (or, for the bounded class, from the committed reference and the artifact's own
  reconstruction) makes the attestation **incorrect** with score 0 — the text
  output may still replay perfectly, and the claim is still false, because the
  claim covers the picture;
- declared geometry is checked by the same re-derivation: a plot labelled 7x3
  cannot carry the digest of a plot the committed measurement actually produces.

Measured before this check existed, all four attacks were attested `correct: true`
on the serving side: an unknown rule (`hand-drawn-v2`), a lying raster digest, a
lying bounded plot, and impossible geometry. After it, the first is refused and
the other three are attested `correct: false`, while an honest rendition still
attests `correct: true`. The check adds no field to the trace, so attestations
stored before it (including the published mirror's) still re-verify.

An `ai.bounded` artifact can carry a rendition too, and there the picture *is*
the measurement: rule `bounded-strip-v1` draws the committed reference in one
lane, the artifact's own reconstruction in a second, and the absolute error
amplified by a fixed gain in a third. A reconstruction inside a tight bound
shows an almost blank error lane; a violation glows. The input is the committed
reference plus the reconstruction the artifact already carries, so a reader
re-derives the plot from data the claim covers — the bound stops being a number
in a JSON field and becomes something checkable by eye and by digest.

## Bounded: lossy reconstructions with a promise

Real model classes — quantized weights, compressed embeddings, neural codec
outputs — cannot be hash-compared across hardware. The `ai.bounded` path
replaces equality with a **metric promise**: the challenge spec commits a
reference vector (bound by its specHash, exactly like a logic spec commits a
truth table), a metric (`maxAbsError` — L∞, or `meanAbsError` — L1), and a
**bound**. The artifact carries the reconstruction. Verification is a pure
metric computation checked against the bound; the attestation records the
achieved `metricValue`, and the score is graded (perfect reconstruction 100,
at-bound 1, over-bound 0).

A length mismatch is an error, never a silent pass. Nobody can inflate a
metric's meaning after the fact: the metric, the reference, and the bound are
all committed before the artifact is verified.

## Glassbox runs: opening a deterministic run

Open weights and hosted APIs do not by themselves show what a run did: which
weights and engine produced a token, what each layer computed, which
alternatives the decoder ranked, or how much arithmetic was spent. The shipped
`glassbox-run` certificate layer addresses that gap for one pinned GGUF
artifact — `apps/web/public/rarext-entangled-chi48.gguf`, 4,673,760 bytes,
weights digest `6867538…964b6`, engine digest `83b666c…33b15` — and refuses
everything outside its named fragment.

`certifiedGlassboxRun(engine, model, prompt, steps)` returns `{ text, proof }`
with the distinct shape `glassbox-run`. The proof commits only its own
operands: `compute`, `model`, `positions`, `prompt`, `shape`, `steps`, `tokens`
and `traceRoot`.

- `model` commits the container config, tokenizer and tensor manifest digests,
  dimensions (8 layers, embedding 128, 4 heads, vocabulary 257, context 512),
  weights/engine digests and provenance.
- `steps` has no arbitrary cap: it must lie in `1..context` and the prompt
  plus `steps − 1` must fit the 512-token context (`513` or any overflow is
  refused). `tokens.length <= steps`. `positions` covers the prompt plus every
  evaluated generated position: the last token is evaluated too when EOS stops
  the run early, but the final cap-hit token is not fed back.
- Every position carries its input token, an attention-distribution digest
  for every layer (all heads × keys) and a post-layer activation digest for
  every layer. Every generated token carries its id, chosen log-probability,
  top-8 alternatives and a SHA-256 digest of the full-vocabulary logit
  vector. `compute` carries exact linear and causal-attention MAC totals plus
  both witness counts. `traceRoot` is a Merkle root over those witnesses.

Verification does not trust the certificate: `verifyGlassboxCertificate`
recomputes the canonical trace from the committed artifact bytes (dense
binary64 reconstruction `W = B·A`, ascending-index sums, the fixed qwen2 F32
fragment) and compares the text and every field. Other architectures,
quantizations, extra tensors, non-finite states, prompts or steps outside the
context (`513` is refused), extra keys and cross-shape certificates are
refused. The independent implementation
(`tools/rank/independent-glassbox-verifier.mjs`) uses its own GGUF reader,
byte-level tokenizer, dense χ reconstruction and Merkle code; the generator
(`tools/rank/glassbox-tasks.mjs`) computes its own golds with its own ledger
parser and PRNG. Model accuracy is reported separately from trace
certification.

Measured by `npm run eval:glassbox`: 24/24 traces certified, page-verified and
independently re-verified; 57/57 mutations rejected by both implementations
and 47/47 malformed/out-of-fragment/cross-shape inputs refused; 2,540
positions, 20,320 activation witnesses, 20,320 attention witnesses, 695 token
entries, 695 full-vocabulary logit digests, 5,560 top-8 alternatives and
3,238,292,992 MACs. A 128-step run beyond the old 64-step cap certifies 128
tokens over 130 positions with 1,040 attention witnesses and is independently
re-verified; 513 steps is refused. Model answers equal the generator's golds
on 24/24, and the engine's own FP32 run matches all 695 greedy ids and all
5,560 top-8 ids within maximum log-probability drift `1.92e-6` and
alternative drift `1.06e-5`.

The limits are part of the claim, not a footnote: activation, attention and
full-vocabulary logit witnesses are digests, not raw tensors, matrices or
logit vectors a reader can inspect without recomputing; raw token evidence is
the top-8 alternatives, with the whole vocabulary bound by the per-token
`logitRoot` digest; the manifest reports `provenance.trainingData: null`
because full training-data provenance is not in the repository, and
`license` comes from the artifact or is null. This is one small CPU fragment
with public weights — not zero-knowledge, not a frontier-model claim, and not
a replacement for free-form context. The certificate is a protocol claim
shape that can travel with an artifact, while the public testnet anchor and
external contract audit remain operator-gated.
It is what “open the AI black box” means here: not uploading weights and
calling that open, but making a deterministic run's evidence recomputable and
independently checkable.

## Training runs: committing a deterministic optimizer trajectory

Opening one inference run does not show how the weights were produced. The
shipped training certificate layers address that gap for complete
deterministic training runs in named, narrow fragments, and refuse everything
outside them. They are the companion to `glassbox-run`: glassbox opens what a
pinned model did at inference; the training shapes open what a tiny model did
during training.

Three distinct shapes ship. `certifiedTrainingRun(spec, examples)` returns
`{ proof }` with the shape `training-run` (a tanh MLP),
`certifiedTransformerTrainingRun(spec, examples)` returns `{ proof }` with the
distinct shape `transformer-training-run` (a single-head causal attention
block), and `certifiedStackedTransformerTrainingRun(spec, examples)` returns
`{ proof }` with the distinct shape `stacked-transformer-training-run` (a
stacked multi-head causal attention stack with LayerNorm). Each
`*PlanRoot(spec, examples)` returns the pre-commitment root over the spec,
dataset and seeded initialization. A proof commits only its own operands:
`compute`, `dataset`, `final`, `init`, `planRoot`, `shape`, `spec`, `steps`
and `traceRoot`; the three shapes differ in name, parameter tensors and digest
domains, so no verifier accepts another shape's certificate.

- The MLP fragment: a tanh MLP language model over a token window (`vocab`
  2–16, `window` 1–8, `dim` 1–8, `hidden` 1–32), batch `1..32`, steps
  `1..256`, examples `1..512` (at least the batch size), seed `1..0xffffffff`;
  activation `"tanh"`; AdamW (`lr` in `(0,1]`, `beta1`/`beta2` in `[0,1)`,
  `eps > 0`, `weightDecay` in `[0,1]`, `clipNorm` in `(0,1e6]`); cyclic batch
  order `(t * batchSize + j) % examples.length`; binary64 canonical
  ascending-index arithmetic (embedding lookup, concatenated window, hidden
  pre-activation, tanh, logits, stable softmax, cross-entropy, batch-order
  backward accumulation, global L2 gradient-norm clip, decoupled weight decay,
  bias-corrected AdamW moments). Other shapes, activations, optimizers,
  extra keys or non-finite values are refused.
- The attention fragment: token embeddings plus learned absolute positional
  embeddings, one causal single-head self-attention head (`Q/K/V/O`, row-wise
  `q·k / sqrt(dim)`, causal mask `j <= i`, stable row softmax, `context = A V`),
  the final position's context through `Wo` plus a residual, a tanh
  feed-forward layer and softmax next-token logits, trained with the same
  AdamW bounds, cyclic batch order and binary64 canonical arithmetic. It
  declares `attention: "causal-single-head"` and refuses any other attention
  or activation, extra keys or out-of-bounds values.
- The stacked fragment: token embeddings plus learned absolute positional
  embeddings, `layers` (1–3) stacked blocks each with multi-head causal
  self-attention (`Q/K/V/O` per layer, per-head `q·k / sqrt(headDim)`, causal
  mask `j <= i`, stable softmax, `context = A V`), a residual + LayerNorm
  (`normEps` in `(0, 0.01]`), a tanh feed-forward layer with a second residual
  + LayerNorm, and a final-position projection to vocab logits, with `heads`
  1–4, `dim % heads === 0`, `layers` 1–3 and steps `1..512`. It declares
  `attention: "causal-multi-head"` and refuses any other attention or
  activation, extra keys or out-of-bounds values.
- `spec` is the plan; `dataset` carries every committed example and a Merkle
  root; `init` and `final` carry the seeded initial and final parameters with
  Merkle roots. `planRoot` pre-commits the spec, dataset root and init root.
- Every step commits its batch, per-example forward witnesses (`example`,
  `hidden`/`logits`/`probs` digests, `loss`), step `loss`, global `gradNorm`
  and Merkle roots for the forward witnesses, gradients, parameter updates,
  optimizer state and parameters. `compute` carries exact parameters, steps,
  examples processed, forward/backward/total MACs and optimizer parameter
  updates. `traceRoot` is a Merkle root over the plan, spec, dataset summary,
  init, compute, every step summary and the final state.

Verification does not trust the certificate: `verifyTrainingCertificate` and
`verifyTransformerTrainingCertificate` recompute every step from `proof.spec`
and `proof.dataset.examples` and require byte-identical canonical JSON; no
supplied digest, loss or root is accepted on faith. The independent
implementations (`tools/rank/independent-training-verifier.mjs` and
`tools/rank/independent-transformer-verifier.mjs`) use Node `crypto` SHA-256,
their own canonical serializers, Merkle pairing, xorshift32 initializers,
forward/backward/AdamW recomputation (including causal attention for the
second) and detailed structural validators that return a named reason. The
generators (`tools/rank/training-tasks.mjs`, `tools/rank/transformer-tasks.mjs`)
own their rule golds, PRNGs and per-`(a,b)` held-out distractor pairs. Model
accuracy is reported separately from trace certification.

Measured by `npm run eval:training`: 24/24 MLP runs certified across 3/3
families, 24/24 page-verified, 24/24 independently re-verified, 24/24
independent runs byte-identical, 24/24 repeated certifications byte-identical;
4,320 training steps, 3,072 dataset examples, 34,560 example passes, 34,560
per-example forward witnesses, 103,680 vector digests, 108,000 tensor digests,
39,813,120 MACs (13,271,040 forward + 26,542,080 backward) and 1,900,800
optimizer parameter updates. After training 384/384 held-out probes equal the
generator's own golds (44/384 before), with loss falling on 24/24 runs (mean
2.084 → 0.0051) and 384/384 page/independent prediction agreement. 54/54
mutations are rejected by both implementations (zero false accepts) and 53/53
malformed, out-of-fragment and cross-shape inputs are refused (38 producer
inputs, 15 certificate inputs).

Measured by `npm run eval:transformer`: 24/24 attention runs certified across
3/3 families (`copya`, `copyb`, `copyplus`), 24/24 page-verified, 24/24
independently re-verified, 24/24 independent runs byte-identical, 24/24
repeated certifications byte-identical; 5,280 training steps, 3,072 dataset
examples, 42,240 example passes and per-example forward witnesses (each with
an attention-matrix and context digest), 211,200 vector digests, 264,000
tensor digests, 60,825,600 MACs (20,275,200 forward + 40,550,400 backward) and
1,731,840 optimizer parameter updates. After training 384/384 held-out probes
equal the generator's own golds (54/384 before), loss fell on 24/24 runs (mean
2.0835 → 0.0007392), page/independent predictions agree on 384/384 probes,
59/59 mutations are rejected by both implementations and 55/55 malformed,
out-of-fragment and cross-shape inputs are refused (39 producer, 16
certificate), including certificates from the other training shape.

A third, distinct shape ships the stacked case:
`certifiedStackedTransformerTrainingRun(spec, examples)` returns `{ proof }`
with the shape `stacked-transformer-training-run`. Its fragment is token plus
learned absolute positional embeddings, `layers` (1–3) stacked blocks each with
**multi-head** causal self-attention (`Q/K/V/O` per layer, per-head
`q·k / sqrt(headDim)`, causal mask `j <= i`, stable softmax, `context = A V`),
a residual + **LayerNorm** (`normEps` in `(0, 0.01]`), a tanh feed-forward
layer with a second residual + LayerNorm, and a final-position projection to
vocab logits. It declares `attention: "causal-multi-head"`, keeps the same
AdamW bounds and binary64 canonical order, names its parameter tensors (`E, P`,
per layer `L{l}.Wq/Wk/Wv/Wo/W1/b1/W2/b2` plus `L{l}.ln1g/ln1b/ln2g/ln2b`, and
`Wout, bout`) and its `rarext.stacked.train.*` digest domains, and every
per-example forward witness carries, per layer, attention-matrix, context,
FFN-hidden and block-output digests. Measured by
`npm run eval:stacked-transformer`: 24/24 runs certified across 3/3 families,
24/24 page-verified, 24/24 independently re-verified (own crypto, Merkle,
PRNG, stacked multi-head attention + LayerNorm forward/backward/AdamW), 24/24
independent runs byte-identical, 24/24 repeated certifications
byte-identical; 9,216 training steps, 3,072 dataset examples, 73,728 example
passes and forward witnesses, 737,280 vector digests, 921,600 tensor digests,
311,427,072 MACs (103,809,024 forward + 207,618,048 backward) and 3,686,400
optimizer parameter updates. After training 384/384 held-out probes equal the
generator's own golds (36/384 before), loss fell on 24/24 runs (mean 2.3587 →
0.007776), page/independent predictions agree on 384/384 probes, 69/69
mutations are rejected by both implementations and 70/70 malformed,
out-of-fragment and cross-shape inputs are refused (50 producer, 19
certificate, 1 cross-shape pair).

The limits are part of the claim: the MLP fragment is 440 parameters per task
and 180 steps, the single-head attention fragment 328 parameters and 220
steps, the stacked fragment 400 parameters and 384 steps (2 layers, 2 heads,
`dim` 4); all are CPU binary64 arithmetic only, with no GPU, no BF16/FP32
kernels, no distributed training and no zero-knowledge proof. Even the stacked
fragment has no dropout, no KV cache, no learned relative positions
(RoPE/ALiBi), no mixed precision and no fused kernels. Each certifies its own
committed spec and embedded dataset — not the provenance of external corpora
or existing checkpoints, not the soundness of an RLVR reward, and not
frontier-scale training. A certified trace of a wrong probe answer would still
be certified; accuracy is a separate number.

## Running a model on RAREXT

Verification needs something to verify. [WEB4-MODEL.md](WEB4-MODEL.md) is the
storage-native path: the **weights and the engine** are content-addressed RAREXT
artifacts, a provider fetches and verifies both before serving, and the machine
asking the question runs no model and holds no weights. The engine may be RAREXT's
own transformer (native or GGUF/RXHF), a WebAssembly module, or a foreign engine
program on a sandboxed worker thread — none needs a third-party model server, a
container runtime, a GPU, or a hardware root of trust. The demos are
`npm run demo:web4-model` and `npm run demo:ai-on-rarext`.

[MODEL-RUNTIME.md](MODEL-RUNTIME.md) describes the deployment side for a machine
that already has an engine: probe a local engine (Ollama, Strata, FreeToken, or
any OpenAI-compatible server), commit the deployment manifest and weight digest
as a challenge, and put the attested gateway in front of it. Every completion
becomes an `ai.model-run` artifact whose request, response, text, and deployment
are committed by digest; the registry verifier recomputes them, and a holder of
the same weights can replay a deterministic run and compare the output byte for
byte. The demo is `npm run demo:model-runtime`.

## Where the evidence is committed

- **Claim / attestation** carry `representation`, and for bounded claims
  `metricName` and the achieved `metricValue`.
- **Publication leaf v4** embeds the representation and metric evidence in the
  Merkle leaf, so the anchor commits the AI claim itself: a mirror cannot strip
  a representation or inflate a metric without breaking the root. v2/v3 leaves
  keep their exact old shape, and old anchors verify at the leaf version their
  manifest records. The browser mirror only surfaces AI evidence when
  `manifest.leafVersion >= 4`; the same fields on a pre-v4 publication are
  outside the leaf and are ignored.
- **Semantics binding** still applies: the spec hash pins the challenge the
  meaning was written against, so the reference vector or replay target cannot
  change underneath a published claim.

## How to check a claim yourself

- **MCP:** `rarext_verify_ai` fetches the challenge from the registry and
  computes the verdict locally from the pure verifier math — the server's
  attestation is never trusted for the outcome. Returns the representation,
  the verdict, and the evidence (model digest, seed, steps; or metric name,
  value, and bound).
- **Browser mirror:** the mirror verifier reports per-publication AI evidence
  alongside the Merkle root check, and with a challenge index checks the bound
  itself. When an AI rendition is present it re-derives the raster and, for
  blobs embedded in the mirror, checks the blob digest too. Everything it shows
  is covered by the anchor.
- **Agent SDK, both directions:** a resident does not only check the world, it
  contributes to it — `selfPublish(signer, …)` runs the agent's OWN circuit,
  attests the run under the agent's own verifier name, signs the record with the
  agent's own key, and assembles the bundle; `npm run demo:self-publish` executes
  exactly that and exits non-zero if any step fails to hold (the signature is
  verified against the agent's own key, and the assembled bundle is re-verified
  after a byte round trip, as a stranger would). The same demo makes a
  GENERATION, not only a computation: `selfPublishGenerative(signer, …)` runs the
  committed model on the agent's own node, reproduces the published output, and
  the claim it signs then REPLAYS CORRECT from the bundle alone — the challenge
  and semantics travel with it, because a claim whose rule does not travel cannot
  be checked by anyone else. The demo also makes a LOSSY one, the representation
  real model classes take: `selfPublishBounded(signer, …)` measures the distance
  to the committed reference on the agent's own node, and the demo checks both
  directions — a reconstruction within its bound replays correct, and one pushed
  past the bound is refused, because a promise about a bound is worth nothing
  unless breaking it is caught. `buildBundle(publications, …)` BUILDS a bundle
  offline — an agent with no server assembles the leaves, the Merkle root and the
  manifest through core's own `assembleBundle`, the same function the registry's
  builder calls, so the artifact a resident makes is the artifact the registry
  would have made; and `replayBundleAi(bundle)` replays every AI claim a verified
  bundle carries from the bundle alone — no fetch, no server, no API. Generative
  claims replay through `verifyAiArtifact` with the model digest and core's
  regenerated output beside the claimed one as evidence; bounded claims
  re-derive the metric and compare it with the attested `metricValue`, so a
  mismatch is `correct: false` rather than a silent pass; a claim whose
  challenge the bundle does not carry is an error verdict naming it, and a
  bundle that claims nothing AI returns an empty list. The result carries the
  bundle's manifest root, so verdicts tie to the copy that produced them.
- **One command from the outside:** `npm run demo:resident` fetches the
  published seed (or a URL you pass), uses the SDK's `findVerifiedBundle` to
  reach a copy that rebuilds the pinned root and CID, and replays every AI claim
  with `replayBundleAi`; it prints each candidate's refusal, every verdict with
  its evidence, and the root they tie to. When the seed names announcement
  documents it folds them too, resolving the announcing keys from the documents
  the publisher serves (`identityFromPublishedDocuments`) and printing each
  record as accepted with its mirror or refused with its reason — so the resident
  believes an announcement only under a key it could actually check. A local tree
  may pin its port (`--local <dir> --port <n>`) because a signed record names
  absolute URLs and a signature over a rewritten URL is not a signature. It needs
  no keys, no server, and no
  write access, and `--local <dir>` runs the same flow against a local tree in
  CI.
- **Library:** `verifyGenerativeReplay` and `verifyBoundedReconstruction` are
  pure functions with no network dependency — independent tools can re-implement
  or re-run them.

## Live proof on the GitHub site

The anchored bundle deployed at <https://999svs999.github.io/RAREXT-protocol/mirror/verify.html>
carries two real AI publications — one generative, one bounded — and its
verification page recomputes the Merkle root and runs the local AI checks in
your browser: the generative output is replayed from the committed model and
seed, the bounded metric is recomputed from the raw reconstruction, and the
generative rendition is re-derived and digest-checked against the mirror's
inline blob. **You can also make one.** <https://999svs999.github.io/RAREXT-protocol/mirror/ai.html>
runs the committed model in your browser and assembles the evidence an attestation
would carry — the artifact body, the model digest, the trace hash built the way
`attestRun` builds it, and the artifact hash — and, for the lossy representation,
measures a pasted reconstruction against the committed reference it reads from the
bundle BESIDE the page, so the page cannot drift from the artifact it is measuring. It also DRAWS it: both
representations are painted from the raster the evidence commits to — the RGB bytes
themselves, never decoded from a file — so the picture a visitor sees in the browser
re-hashes to the digest in the published artifact. The bundle's two editions are read
as independent halves, because a page that reads one out of the other goes quiet
instead of wrong. The gallery goes
further on every rendition it shows: the digest it prints proves the bytes are the
bundle's, and the line beneath it re-derives the PICTURE from the artifact's own model
and seed and says whether it is the claim's — so a mirror that serves a doctored
rendition is caught in the visitor's browser, by recomputation, artifact by artifact. A resident ships the same
shape: the self-publish demo asks the SDK for a rendition, and the registry's OWN
check — not arithmetic written for the demo — decides whether the picture is the
artifact's, with the demo requiring its raster to equal the published one byte for
byte.
Nothing is fetched to run it, nothing is sent anywhere, and no key is involved: a
signature is an identity claim and a page has no identity, so the PROOF is what it
produces. Its hashes are held to node's in `apps/web/test/ai-proof.test.ts` — if
WebCrypto and node disagreed about the evidence, `npm run ci` would say so rather
than let a browser produce a different proof quietly.

The proof pipeline is committed and reproducible:

```
node scripts/publish-ai-proof.mjs
```

It boots the real API, registers an agent, publishes both artifacts through the
signed flow, confirms a tampered output is rejected, anchors, and builds the
mirror bundle. Deploy that bundle anywhere — the verification page needs no
server.

## Out of the box

A fresh node seeds two AI challenges alongside the logic tasks:

- `gen-starter` — replay the committed starter model for 32 steps.
- `bounded-starter` — reconstruct the committed reference within `maxAbsError` 4.

Both ship warm-up sample artifacts, and the generative sample's output is
computed by the same replay the verifier runs, so the seed cannot drift from
the model it demonstrates.

## Non-goals for v1

- No on-chain training, no gradient flow, no token streaming in the registry. RAREXT commits
  and verifies AI *artifacts and their provenance*; the registry does not execute models.
  The `training-run` layer above is an off-chain, CPU-only certificate shape for a named
  tiny training fragment — it is not on-chain training and does not execute gradients in
  the registry. A model runs on a network provider from committed RAREXT artifacts
  ([WEB4-MODEL.md](WEB4-MODEL.md)), or in a local engine behind
  [the model runtime](MODEL-RUNTIME.md) when the operator has one; either way the
  exact transcript is recorded and the registry verifies it. A gateway does stream; the
  registry does not.
- The `xorshift32` replay class is deliberately tiny. Larger model classes enter through
  `bounded` (metric-thresholded reconstructions) or the `exact` model-run transcript, with a
  local `replay` check when the engine is deterministic. A future generative class with more
  expensive replay is the next step — the representation kind is the contract, the verifier
  is swappable.
- A `generative` semantics record with `claimKind: "generative"` is the planned
  next step for meaning-level licensing of AI claims.
