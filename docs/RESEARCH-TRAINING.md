# Research: making the training process checkable, not just the weights

**Dated:** 2026-12-22. Sources below were fetched on 2026-12-22; quoted
numbers are the authors' own, not re-measured here. Where this document says
RAREXT measured something, the command and receipt are in the last section.

**Question.** A downloadable checkpoint opens the weights, not the process that
produced them. A model card states an architecture, a dataset, an optimizer
and a benchmark table; it does not let a third party check that the committed
data and spec actually produced the committed parameters. The current frontier
calls this the *training black box*. This note surveys what the latest
verifiable-training research establishes, and then reports the narrow,
verifier-backed training layer RAREXT ships today — with its limits named at
the same volume as its claims.

**Finding.** The research frontier has two honest camps, and neither has closed
the gap by itself:

1. **Proof-of-training at scale is improving fast but remains about a
   different statement.** Peigné, Nguyen and Wang propose a zero-knowledge
   verification architecture for frontier *dense pre-training*: a pre-committed
   specification, inter-node observations, live Merkle commitments to
   intermediate computation, a zkVM with native BF16/FP32 precompiles, genesis
   proofs for initialization, in-training step proofs for sampled steps, and
   ex-ante attestations as running invariants. At challenged positions the
   proof checks declared BF16/FP32 semantics bit-for-bit. They also name the
   caveat that no sampling scheme removes: **weight smuggling** could reuse or
   merge weights trained elsewhere without charging that work to the current
   run, which is why they argue global training budgets are more robust than
   per-run FLOP caps. zkLLMPoT takes the complementary, cheaper route:
   certifying auditor-defined properties of a committed *checkpoint* through
   forward evaluation rather than the optimization trajectory, with proving
   cost independent of the number of training iterations. Both are real
   progress; neither is a third party re-executing a full training run on a
   CPU and checking every committed intermediate.
2. **Post-training has moved toward verifiable rewards, and that has exposed a
   new grey area.** RLVR with automatic verifiers is now the dominant
   post-training paradigm, but Cui and Wang show reward hacking is decided by
   how often the verifier accepts a wrong answer relative to how often the
   policy solves the problem — the *verifier–truth gap* — and propose a static
   screen plus accept-weighted error (AWE) to detect it. Credit-Guided
   Scaffolding reports 15.37% on a strict-difficulty MATH subset versus 3.17%
   for outcome-only GRPO (+12.2 pp) by transiently exposing a stronger
   teacher's reasoning. Verifiable On-Policy Distillation propagates sparse
   verifier feedback into dense teacher supervision. InScribe reports a 9B
   student gaining 7.49 pp on Terminal-Bench 2.0 and 6.74 pp on SWE-bench
   Verified by internalizing scaffolds. VERST process-supervises logical
   reasoning with an SMT solver over a verifiable reasoning structure, and
   DocRLVR derives rewards from deterministic verifiers over unlabeled
   documents. The common thread: **verifiers are now part of the training
   objective, so the verifier's own scope and soundness are part of what the
   training claim means.** A curriculum cannot be called verified just because
   its reward was computed by a program.
3. **Data provenance is becoming record-level.** OriginBlame propagates author
   identity through data pipelines and resolves revocation requests into
   precise forget sets; on 219,555 Wikipedia pages it reports record-level
   provenance reducing dataset-level over-deletion from 101× to 1.3×, with
   1.3–4.0% (HuggingFace) and 2.1–19.0% (Datatrove) throughput overhead and
   better retention on a 1.7B model. Training-data provenance is a separate
   axis from run verification, and RAREXT does not claim it for existing
   weights.

RAREXT's contribution is deliberately smaller and checkable: **three shipped
certificate shapes that make a full optimizer trajectory re-computable and
independently verifiable** — `training-run` (tanh MLP),
`transformer-training-run` (single-head causal attention block) and
`stacked-transformer-training-run` (multi-head, multi-layer causal attention
with LayerNorm) — each against a named narrow fragment, each with a second
implementation that agrees byte-for-byte.

---

## 1. Sources (primary, fetched 2026-12-22)

| # | source | date | what it establishes |
| --- | --- | --- | --- |
| 1 | Peigné, Nguyen, Wang, *Proposals and challenges for zero-knowledge verification of frontier AI training* — [arXiv:2606.05433v3](https://arxiv.org/abs/2606.05433v3) | v1 3 Jun 2026; v2 22 Aug 2026; v3 21 Oct 2026 | Frontier dense pre-training ZK verification design: pre-committed specification, inter-node observations, live Merkle commitments to intermediate computation, zkVM with native BF16/FP32 precompiles; genesis proofs, in-training step proofs, ex-ante invariants; qualitative comparison of zkVMs, custom circuits and direct interactive audits by transferability/soundness/cost; detection-probability formulas for sampling; **weight-smuggling caveat**; argues global training budgets are more robust than per-run FLOP caps. 71 pages. |
| 2 | Liang, Guo, Wu, Shen, Zhang, Wu, Xue, Zhai, *zkLLMPoT: Efficient Zero Knowledge Proof of Training for Large Language Models* — [arXiv:2610.08258v2](https://arxiv.org/abs/2610.08258v2) | v1 6 Oct 2026; v2 11 Oct 2026 | Zero-knowledge framework certifying auditor-defined properties of a trained checkpoint through forward evaluation, not verification of the optimization trajectory; weights and training data private. Sumcheck- and lookup-based arguments for Transformer computations; supports next-token loss and task-specific objectives. Reported: 41–59 s proving for 1.1–1.5B models and 131 s at 13B for covered operators; verification under 0.5 s at sequence length 512; cost independent of training iterations. |
| 3 | Xue, *OriginBlame: Record- and Token-Level Data Provenance for AI Training Datasets* — [arXiv:2607.13037v2](https://arxiv.org/abs/2607.13037v2) | v1 19 May 2026; v2 22 Aug 2026 | Record- and token-level provenance propagated through data pipelines; revocation requests resolved to deterministic forget sets. On 219,555 Wikipedia pages: record-level provenance reduces dataset-level over-deletion from 101× to 1.3×; overhead 1.3–4.0% (HuggingFace) and 2.1–19.0% (Datatrove); on a 1.7B model, provenance-based forget sets reduce collateral damage to retain perplexity versus random baselines. |
| 4 | Melissaris, Polychroniadou, Takahashi, Weng, Xu, *ZKBoost: Zero-Knowledge Verifiable Training for XGBoost* — [arXiv:2602.04113v3](https://arxiv.org/abs/2602.04113v3) | v1 4 Feb 2026; v3 12 May 2026 | First zkPoT protocol for XGBoost: prove correct training on a committed dataset without revealing data or parameters; generic template instantiable with general-purpose ZKP backends; VOLE-based instantiation; fixed-point XGBoost matching standard accuracy within 1%. Names prior soundness gaps and tree-topology leakage. |
| 5 | Bontekoe, Bootsma, Dunning, Sijpesteijn, Attema, *Falafel: Modular Zero-Knowledge Proofs of Training in the Federated Setting* — [IACR ePrint 2026/1335](https://eprint.iacr.org/2026/1335) | 29–30 Jun 2026 | Modular zkPoT for federated deep networks with a central server: attestation for local training steps and the centralized weight update, trusted auditor for input authenticity; external verifier checks the whole process from dataset to final model. Reported for LeNet: 70 kB proof in ~150 s for a single training round, 10–15× smaller than prior work. |
| 6 | Lu, Han, Feng, Lu, Sun, *Credit-Guided Scaffolding for Reinforcement Learning of LLM Reasoning* — [arXiv:2612.30147](https://arxiv.org/abs/2612.30147) | 18 Dec 2026 | Transiently expose the student to a stronger teacher's correct reasoning and fade the scaffold so the final stage is plain RL under the verifiable reward. On a strict-difficulty MATH subset: 15.37% test-hard accuracy, +12.2 pp over outcome-only GRPO (3.17%) and +1.2 pp over SFT then GRPO (14.21%). |
| 7 | Cui, Wang, *Predicting and Detecting RLVR Reward Hacking from the Verifier-Truth Gap* — [arXiv:2612.20932](https://arxiv.org/abs/2612.20932) | 13 Dec 2026 | Hacking is decided not by the verifier alone but by how often it accepts a wrong answer relative to how often the policy solves the problem. Proposes a static pre-training screen and accept-weighted error (AWE), monitored with a probe trained once on sparse labels; AWE detects hacking where tested policy-side detectors stay weak, late or non-discriminative, and can fire before hacking reaches its midpoint on LLM judges. |
| 8 | Shi, Ermon, Leskovec, Xu, *Verifiable On-Policy Distillation* — [arXiv:2611.30325v2](https://arxiv.org/abs/2611.30325v2) | v1 23 Nov 2026; v2 30 Nov 2026 | Projects sparse verifier preference onto the teacher's implicit-reward direction and Rao–Blackwellizes it over the full vocabulary, transferring verifier-grounded supervision to actions never sampled; improves final performance and learning efficiency over OPD baselines across two teacher–student configurations and eight math benchmarks. |
| 9 | Sun, Zhang, Cao, Zeng, Li, *InScribe: Internalizing Scaffolds through Agentic Reinforcement Learning* — [arXiv:2612.30546](https://arxiv.org/abs/2612.30546) | 18 Dec 2026; accepted ICLR 2027 | Two-stage on-policy RL internalizing harness scaffolds and verifier-informed teacher diagnosis. A 9B student beats Stock RL by 7.49 pp on Terminal-Bench 2.0 and 6.74 pp on SWE-bench Verified; +10.1 and +11.0 pp over its base model. |
| 10 | Ruan, Yan, Zhang, Zhang, Liao, Liu, Chen, Bai, *DocRLVR: Self-Supervised Reinforcement Learning with Verifiable Rewards for Long Document Understanding* — [arXiv:2612.19987](https://arxiv.org/abs/2612.19987) | 12 Dec 2026 | Derives verifiable rewards from unlabeled document images using intrinsic document regularities and deterministic verifiers; improves five vision-language backbones on five multi-page document VQA benchmarks using 2k unlabeled training documents. |
| 11 | Li, Dang, Huang, *Interleaving and Process-Supervising Logical Reasoning with Verifiable Reasoning Structure* — [arXiv:2612.10679](https://arxiv.org/abs/2612.10679) | 7 Dec 2026 | VERST trains a verifiable reasoning structure (atomic facts + explicit inferences) translated to SMT-LIB and checked by a symbolic solver, used as a process reward. Reports Qwen3-4B-Instruct-2507 improving from 75.2% to 86.5% on five logical reasoning benchmarks. |
| 12 | Kimi Team, *Kimi K2: Open Agentic Intelligence* — [arXiv:2507.20534v2](https://arxiv.org/abs/2507.20534v2) | v1 28 Jul 2025; v2 3 Feb 2026 | 32B activated / 1T total MoE; MuonClip optimizer (Muon + QK-clip) to address training instability; pretrained on 15.5T tokens with **zero loss spike**; large-scale agentic data synthesis and joint RL post-training. |

### What the sources do and do not give a verifier

- **(1) and (2) verify a training claim, not a cheap re-execution.** (1) is a
  design proposal for zero-knowledge verification of frontier training with
  native BF16/FP32 semantics and sampling-based audit; its own analysis names
  weight smuggling as outside the proof and argues for global budgets. (2)
  certifies checkpoint properties by forward evaluation, which is efficient
  and iteration-independent but explicitly does not verify the optimization
  trajectory. Neither ships a CPU re-execution of an entire training run with
  all intermediate states committed.
- **(4) and (5) prove training for trees and federated networks.** They show
  zkPoT is practical for narrower model classes and federated topologies;
  they do not cover a language-model MLP/Transformer trajectory on this host.
- **(3) is provenance, not optimization.** Record-level provenance answers
  "which training record came from this author", not "which steps produced
  this parameter". RAREXT's training proof commits its own dataset root, but
  it does not provide provenance for existing model weights.
- **(6)–(11) make the verifier part of the training loop.** This is the
  grey area: a reward computed by a verifier is only as sound as the verifier's
  fragment. RAREXT's own answer to that rule is structural — certificates name
  their shape, carry only that shape's operands, and refuse anything outside
  the fragment — and the training layer applies the same rule to the
  trajectory itself.
- **(12) is a frontier training-stability result.** MuonClip and zero loss
  spikes are real, but a loss-spike-free run is not a verifiable run. RAREXT
  does not claim to train a trillion-parameter model; it implements AdamW with
  global gradient-norm clipping in the named fragment and certifies every
  step.

---

## 2. What RAREXT ships today: `training-run`

The new additive layer is `certifiedTrainingRun(spec, examples)` with its
verifier `verifyTrainingCertificate(cert)` and its plan commitment
`trainingPlanRoot(spec, examples)`. It is the verifier-backed counterpart to
the training black box: **not a proof that a frontier model was trained, but a
certificate that one committed training run executed exactly the arithmetic
its plan declared.**

### 2.1 The named fragment

A run is a tanh MLP language model over a fixed token window:

- vocabulary `V` in `2..16`, window `K` in `1..8`, embedding dim `D` in `1..8`,
  hidden width `H` in `1..32`;
- batch size in `1..32`, steps in `1..256`, examples in `1..512` (and at
  least the batch size); seed in `1..0xffffffff`;
- activation `"tanh"`; optimizer `"adamw"` with `lr` in `(0,1]`,
  `beta1`/`beta2` in `[0,1)`, `eps > 0`, `weightDecay` in `[0,1]`,
  `clipNorm` in `(0,1e6]`;
- CPU binary64 arithmetic in fixed ascending-index canonical order: embedding
  lookup, concatenated window, hidden pre-activation, tanh, logits, stable
  softmax, cross-entropy; batch-order backward accumulation; global L2 gradient
  norm clip; AdamW with bias-corrected moments and decoupled weight decay;
- cyclic batch schedule `(t * batchSize + j) % examples.length`.

Everything else is refused: other activations, optimizers, architectures,
shapes, bounds, non-finite values, extra keys or extra fields. The fragment
does not claim Transformer attention, BF16/FP32 kernels, mixed precision,
distributed training, ZeRO, FSDP, or any GPU execution.

### 2.2 The certificate (`shape: "training-run"`)

The certificate envelope is exactly `{ proof }`. The proof carries only its
own operands:

```
compute, dataset, final, init, planRoot, shape, spec, steps, traceRoot
```

- `spec`: the committed architecture/seed/optimizer plan.
- `dataset`: every committed example plus a Merkle root over examples.
- `init`: seeded initial parameters (xorshift32; Glorot-scaled W1/W2,
  zero biases, E scaled by 0.1) plus a Merkle parameter root.
- `planRoot`: a SHA-256 commitment over the canonical JSON of `spec`, the
  dataset root and the init parameter root. The plan is fixed before the run.
- `steps`: for every step, the cyclic batch indices, per-example forward
  witnesses (`example`, `hidden` digest, `logits` digest, `loss`, `probs`
  digest), step loss, global gradient norm, and Merkle roots for the
  forward witnesses, gradients, parameter updates, optimizer state and
  parameters.
- `final`: final parameters plus a Merkle parameter root.
- `compute`: exact totals — parameters, steps, examples processed, forward
  MACs, backward MACs, total MACs, optimizer parameter updates.
- `traceRoot`: a Merkle root over the plan, spec, dataset summary, init,
  compute, every step summary and the final state.

All commitments are domain-separated SHA-256 digests (`rarext.train.plan.v1`,
`.tensor.v1`, `.vector.v1`, `.leaf.v1`, `.node.v1`).

### 2.3 Verification and the independent implementation

The page's `verifyTrainingCertificate` recomputes the entire proof from
`proof.spec` and `proof.dataset.examples` and requires byte-identical
canonical JSON. It never trusts a supplied digest, loss, root or summary.

`tools/rank/independent-training-verifier.mjs` is a **second implementation**
with a different code path: Node `crypto` SHA-256, its own canonical
serializer, its own Merkle pairing, its own xorshift32 initializer, its own
forward/backward/AdamW recomputation from the canonical arithmetic
specification, and a detailed structural validator returning named reasons.
`independentTrainingRun` must produce a proof byte-identical to the page's,
and `independentVerifyTraining` must return `null` only when every step,
root, witness and parameter agrees.

`tools/rank/training-tasks.mjs` is the generator: own rule golds (`sum8`,
`copyb`, `diff8`), own PRNG, per-`(a,b)` held-out distractor pairs, shuffled
data. It never calls the page's training arithmetic.

### 2.4 Measured receipt (`npm run eval:training`, `tools/rank/training.json`)

24 held-out tasks across three families (8 each; 16 probes each; 180 steps,
batch 8, 128 examples, 440 parameters per task):

- **24/24** runs certified across **3/3** families; **24/24** verified on the
  page; **24/24** re-verified by the independent implementation; **24/24**
  independent runs byte-identical; **24/24** repeated certifications
  byte-identical;
- coverage: **4,320** training steps, **3,072** dataset examples, **34,560**
  example passes, **34,560** per-example forward witnesses, **103,680** vector
  digests, **108,000** tensor digests, **39,813,120** MACs
  (13,271,040 forward + 26,542,080 backward), **1,900,800** optimizer
  parameter updates;
- **answer accuracy, reported separately from trace certification:** after
  training **384/384** held-out probes equal the generator's own golds, versus
  **44/384** for the seeded initialization; by family `sum8` 128/128 (before
  15), `copyb` 128/128 (before 15), `diff8` 128/128 (before 14);
- model-prediction agreement between the page and independent
  implementations: **384/384** probes; loss fell on **24/24** runs (mean
  **2.084 → 0.0051**);
- **54/54** mutations of a valid certificate rejected by both implementations
  — zero false accepts;
- **53/53** malformed, out-of-fragment and cross-shape inputs refused by both
  (38 producer inputs, 15 certificate inputs).

Sample task `sum8-0`: plan root
`6a180f520a82621868b611628939ff7a2e309e746d4e89040b3251964cbfedea`, trace
root `fcee3b61f5d3c5bcb72999f2a2a4d4f313bebc6f7f4a4fe826f26d5e9bcc3ada`,
1,440 forward witnesses, 4,320 vector digests, 4,500 tensor digests,
1,658,880 MACs, 79,200 optimizer updates, loss 2.0515 → 0.0041.

The mutation suite covers: proof shape, plan/trace roots, every spec and
optimizer field, dataset roots/examples/extra keys, init and final parameter
values and roots, step index/batch/loss/gradNorm and every per-step root,
forward witness digests/index/loss, compute counts, truncated steps and extra
keys. Each mutation must be rejected by **both** implementations.

The refusal suite covers: null/malformed specs and datasets, missing and extra
keys, unsupported activation/optimizer, out-of-bounds vocab/window/dim/hidden/
batch/steps/seed, invalid optimizer coefficients, non-finite values, empty and
oversized datasets, batch larger than dataset, bad tokens/targets/input
lengths, invalid envelopes, wrong shapes, malformed digests and cross-shape
certificates from other layers.

### 2.5 Mapping: what each frontier item asks, and what RAREXT checks

| frontier claim | RAREXT today | named limit |
| --- | --- | --- |
| (1) pre-committed spec, Merkle commitments to intermediate computation, bit-for-bit declared semantics | `planRoot` pre-commits spec + dataset + seeded init; every step carries forward witnesses, gradient/update/optimizer/parameter roots; `traceRoot` binds the whole trace; the second implementation recomputes the declared binary64 semantics bit-for-bit and rejects any disagreement | no zkVM, no zero-knowledge, no inter-node network observations, no sampling/audit protocol, no BF16/FP32 precompiles, no global training budget; only a tiny CPU fragment |
| (1) weight smuggling | not addressed: the certificate proves what this committed plan and dataset did, not where every parameter byte came from | existing model weights have no provenance in this repository; weight smuggling remains open |
| (2) checkpoint properties via forward evaluation | the layer certifies the full optimization trajectory, not just a checkpoint property | no zk, no 1.1B–13B Transformer proving, no privacy; cost is CPU re-execution of a tiny fragment |
| (3) record/token provenance | `dataset` commits every example and its Merkle root inside the proof; changing one example changes the dataset root, `planRoot` and `traceRoot` | no author identity propagation, no revocation/forget sets, no provenance for external data or existing weights |
| (4)/(5) zkPoT for trees / federated networks | nothing for XGBoost or federated learning | fragment is a single-process dense tanh MLP with AdamW; no zero-knowledge, no federation, no trusted auditor |
| (6)–(11) verifiable-reward RL / process supervision | the certificate checks that every forward pass, loss, gradient and update in the declared run matches; model accuracy on held-out probes is measured separately against the generator's own golds | no RL loop, no teacher/student distillation, no judge, no agent scaffold; a certified run is not a claim that its reward is sound or its task is general |
| (12) large-scale optimizer stability (MuonClip) | AdamW with global L2 norm clipping and decoupled weight decay in the fragment | no Muon/MuonClip, no large-scale training, no GPU, no distributed run |

The honest sentence: **RAREXT does not eliminate the training black box for
frontier AI.** It removes one specific grey area at small scale — whether a
declared training plan, dataset and initial parameters actually produce the
committed trajectory and final parameters under fixed arithmetic — and makes
that answer independently re-runnable with zero false accepts in its measured
mutation suite.

### 2.6 Second fragment: `transformer-training-run` — attention, not only an MLP

The first fragment proved the machinery on an MLP. The second ships the
attention case that the December frontier actually uses. It is a new, distinct
shape rather than a widened old one, so every old operand set and every
cross-shape certificate is refused by name.

`certifiedTransformerTrainingRun(spec, examples)`,
`transformerTrainingPlanRoot(spec, examples)`,
`verifyTransformerTrainingCertificate(cert)` and
`transformerTrainingModelPredict(spec, parameters, input)` ship beside the MLP
layer. The fragment is:

- token embeddings `E` plus learned absolute positional embeddings `P`;
- one **causal single-head self-attention** head: `Q = hWq`, `K = hWk`,
  `V = hWv`, row-wise scaled dot products `q·k / sqrt(dim)`, causal mask
  `j <= i`, stable softmax per row, `context = A V`;
- the final position's attended context goes through `Wo`, a residual
  connection, a tanh feed-forward layer `W1/b1`, and softmax next-token logits
  `W2/b2`;
- bounds: `vocab` 2–16, `window` 1–8, `dim` 1–8, `hidden` 1–32, batch 1–32,
  steps 1–256, examples 1–512, seed 1–0xffffffff; AdamW with the same
  `lr`/`beta1`/`beta2`/`eps`/`weightDecay`/`clipNorm` bounds, cyclic batch
  order and binary64 canonical ascending-index arithmetic as the MLP fragment.

For the shipped task family (`vocab` 8, `window` 4, `dim` 4, `hidden` 16) the
block has **328 parameters**; every example's forward witness now carries an
**attention-matrix digest** and a **context digest** in addition to the hidden,
logits and probs digests and the loss. The proof keeps the same nine operands
(`compute`, `dataset`, `final`, `init`, `planRoot`, `shape`, `spec`, `steps`,
`traceRoot`) but the shape name is `transformer-training-run`, the parameter
tensor set is `E, P, Wq, Wk, Wv, Wo, W1, b1, W2, b2`, and the digest domains
are `rarext.transformer.train.*`, so material from one fragment cannot be
replayed as the other.

Measured by `npm run eval:transformer` (`tools/rank/transformer-training.json`),
over 24 held-out tasks in three families (`copya`, `copyb`, `copyplus`; eight
each; 16 probes each; 220 steps, batch 8, 128 examples):

- **24/24** runs certified across **3/3** families; **24/24** verified on the
  page; **24/24** re-verified by the independent implementation; **24/24**
  independent runs byte-identical; **24/24** repeated certifications
  byte-identical;
- coverage: **5,280** training steps, **3,072** dataset examples, **42,240**
  example passes, **42,240** per-example forward witnesses, **211,200** vector
  digests, **264,000** tensor digests, **60,825,600** MACs
  (20,275,200 forward + 40,550,400 backward) and **1,731,840** optimizer
  parameter updates;
- **answer accuracy, reported separately from trace certification:** after
  training **384/384** held-out probes equal the generator's own golds, versus
  **54/384** for the seeded initialization; loss fell on **24/24** runs (mean
  **2.0835 → 0.0007392**); page and independent predictions agree on
  **384/384** probes;
- **59/59** mutations of a valid certificate rejected by both implementations
  — zero false accepts;
- **55/55** malformed, out-of-fragment and cross-shape inputs refused by both
  (39 producer inputs, 16 certificate inputs), including old `training-run`
  certificates refused by the transformer verifier and transformer
  certificates refused by the MLP verifier.

Sample task `copya-0`: plan root
`67ea44e3fab5e86224a2935f92f8c9bcb8742500b45961665ffbfb9bbac502c4`, trace
root `f53889931089eb4a89ed3219f80330ae7bbc39294d7a6e28fdff807585934b3a`,
1,760 forward witnesses, 8,800 vector digests, 11,000 tensor digests, 844,800
forward MACs, 1,689,600 backward MACs, 2,534,400 total MACs, 72,160 optimizer
parameter updates, loss 2.2438 → 0.0007214.

The attention fragment is still deliberately tiny: **one** causal head, **one**
block, no layer norm, no dropout, no multi-head attention, no KV cache, no
stacked layers, no learned relative positions, no GPU, no BF16/FP32 kernels,
no distributed training and no zero-knowledge proof. It makes the attention
path checkable at 328 parameters; it does not make frontier Transformer
training checkable.

### 2.7 Third fragment: `stacked-transformer-training-run` — multi-head, multi-layer, LayerNorm

The third fragment adds the two mechanisms every modern Transformer stack
actually uses — **multi-head attention** and **depth with layer
normalization** — again as a new, distinct shape, never a widened old one.

`certifiedStackedTransformerTrainingRun(spec, examples)`,
`stackedTransformerTrainingPlanRoot(spec, examples)`,
`verifyStackedTransformerTrainingCertificate(cert)` and
`stackedTransformerTrainingModelPredict(spec, parameters, input)` ship beside
the MLP and single-head layers. The fragment is:

- token embeddings `E` plus learned absolute positional embeddings `P`;
- `layers` stacked blocks (1–3), each with **multi-head** causal
  self-attention: per-layer `Q/K/V/O` projections, per-head scaled dot
  products `q·k / sqrt(headDim)`, causal mask `j <= i`, stable softmax,
  `context = A V`, an output projection `Wo`, a residual connection and a
  **LayerNorm** (`ln1g/ln1b`, `normEps` in `(0, 0.01]`);
- a tanh feed-forward layer `W1/b1`, a second residual and a second
  **LayerNorm** (`ln2g/ln2b`);
- the final position's representation goes through `Wout/bout` into softmax
  next-token logits;
- bounds: `vocab` 2–16, `window` 1–8, `dim` 1–8 with `dim % heads === 0`,
  `heads` 1–4, `hidden` 1–32, `layers` 1–3, batch 1–32, steps 1–512, examples
  1–512, seed 1–0xffffffff; AdamW with the same
  `lr`/`beta1`/`beta2`/`eps`/`weightDecay`/`clipNorm` bounds, cyclic batch
  order and binary64 canonical ascending-index arithmetic as the other
  fragments.

For the shipped task family (`vocab` 8, `window` 4, `dim` 4, `heads` 2,
`hidden` 8, `layers` 2) the stack has **400 parameters**; every example's
forward witness carries, **per layer**, an attention-matrix digest, a context
digest, an FFN-hidden digest and a block-output digest, in addition to the
logits/probs digests and the loss. The proof keeps the same nine operands but
the shape name is `stacked-transformer-training-run`, the parameter tensors
are `E, P`, per layer `L{l}.Wq/Wk/Wv/Wo/W1/b1/W2/b2` plus
`L{l}.ln1g/ln1b/ln2g/ln2b`, and `Wout, bout`, and the digest domains are
`rarext.stacked.train.*`, so material from any other fragment cannot be
replayed as this one and vice versa.

Measured by `npm run eval:stacked-transformer`
(`tools/rank/stacked-transformer-training.json`), over 24 held-out tasks in
three families (`copya`, `copyb`, `copyplus`; eight each; 16 probes each; 384
steps, batch 8, 128 examples):

- **24/24** runs certified across **3/3** families; **24/24** verified on the
  page; **24/24** re-verified by the independent implementation (own crypto,
  Merkle pairing, PRNG, stacked multi-head attention + LayerNorm
  forward/backward and AdamW); **24/24** independent runs byte-identical;
  **24/24** repeated certifications byte-identical;
- coverage: **9,216** training steps, **3,072** dataset examples, **73,728**
  example passes, **73,728** per-example forward witnesses, **737,280** vector
  digests, **921,600** tensor digests, **311,427,072** MACs
  (103,809,024 forward + 207,618,048 backward) and **3,686,400** optimizer
  parameter updates;
- **answer accuracy, reported separately from trace certification:** after
  training **384/384** held-out probes equal the generator's own golds, versus
  **36/384** for the seeded initialization; loss fell on **24/24** runs (mean
  **2.3587 → 0.007776**); page and independent predictions agree on
  **384/384** probes;
- **69/69** mutations of a valid certificate rejected by both implementations
  — zero false accepts;
- **70/70** malformed, out-of-fragment and cross-shape inputs refused by both
  (50 producer inputs, 19 certificate inputs, 1 cross-shape pair), including
  MLP, single-head-transformer and glassbox certificates refused by the
  stacked verifier and stacked certificates refused by the other verifiers.

Sample task `copya-0`: plan root
`26dabbd6b59963e184db0aa539f4338af2e8e1eba594d5d3adfb2e4d563c5072`, trace
root `6789c30b418b99a745b359eae7e239a92b5bd16a77a41c2737484a01694323b5`,
3,072 forward witnesses, 30,720 vector digests, 38,400 tensor digests,
4,325,376 forward MACs, 8,650,752 backward MACs, 12,976,128 total MACs,
153,600 optimizer parameter updates, loss 2.3706 → 0.0157.

The stacked fragment is still deliberately tiny: **two** heads, **two**
layers, `dim` 4, no dropout, no KV cache, no learned relative positions, no
rotary/SOPE schemes, no mixed precision, no fused kernels, no GPU, no
distributed training and no zero-knowledge proof. It makes the multi-head,
multi-layer, LayerNorm path checkable at 400 parameters; it does not make
frontier Transformer training checkable.

---

## 3. Limits

- **Scale.** The MLP fragment is 440 parameters per task, 180 steps, batch 8,
  128 examples; the whole MLP suite is 39.8M MACs of forward+backward
  arithmetic on CPU. The single-head attention fragment is 328 parameters per
  task, 220 steps; its whole suite is 60.8M MACs. The stacked fragment is 400
  parameters per task, 384 steps, 2 layers, 2 heads; its whole suite is
  311.4M MACs. All are fragments, not frontier-scale training.
- **No GPU / no BF16 / no distributed training / no zero-knowledge.**
  Arithmetic is CPU binary64 in a fixed canonical order. Cross-hardware
  bit-identity is not claimed.
- **Attention is a tiny stack.** The single-head fragment is one causal head
  in one block. The stacked fragment is two heads over two layers at `dim` 4 —
  no dropout, no KV cache, no relative-position scheme (RoPE or ALiBi), no
  mixed precision and no fused kernels. The fragments demonstrate that the
  certificate machinery covers multi-head attention, depth and LayerNorm
  backward passes; they do not cover frontier Transformer training.
- **Trajectory vs. checkpoint property.** The certificate checks every step
  of the declared run, but only for the declared spec and dataset. It does not
  prove the dataset was collected honestly, that the task is useful, or that
  the model generalizes beyond the held-out probes.
- **Accuracy is separate.** 384/384 probes match the generator's own golds in
  each fragment, but trace certification and task accuracy are reported as two
  numbers; a certified run of a wrong model would still be certified.
- **Data provenance.** The proof commits its own embedded dataset. Provenance
  for existing checkpoints and for full training corpora remains absent
  (`provenance.trainingData: null` on the glassbox manifest).
- **Post-training.** No RLVR, no reward model, no teacher distillation, no
  process supervision; the verifier–truth gap identified in (7) is not
  addressed for external verifiers.
- **Operator gates unchanged.** Public testnet anchor, external contract
  audit, generator-model widening and physical ARM verification remain
  operator-gated. No commit is implied by a certificate.

---

## 4. Reproduce

In the browser, the entangled workbench (`apps/web/public/entangled.html`,
mirrored to the registry) carries the **certified-training panel**: one button
certifies all three shapes in-tab on a seeded demo dataset, verifies every
step, and refuses a tampered copy — the same exported functions the evals
exercise, reachable without a terminal. Beside it, the **glassbox panel**
certifies a run of the digest-verified model the page loaded (and refuses a
tampered `traceRoot`, printing the honest `trainingData: null` provenance), and
the **formal panel** certifies logic, linear, date and graph answers with
in-tab verification and tamper refusal. All three panels are regression-guarded
by `apps/web/test/certified-training-panel.test.ts` and
`apps/web/test/formal-panel.test.ts`, which also pin the page ↔ registry mirror
byte-identity.

The measurement suites run the same checks through a fixed worker pool
(`--sequential` forces one process): a single shared implementation per shape
feeds both paths, results are aggregated in input order, and the receipts are
byte-identical either way — `eval-training` 48 s → 22 s, `eval-transformer`
74 s → 34 s, `eval-stacked-transformer` 308 s → 119 s, `eval-glassbox`
130 s → 49 s on an 8-core host. The formal and latent-step suites stay
sequential by measurement: their certificates cost microseconds, so per-job
pool overhead exceeds the check cost, and their wall time is dominated either
by mutation volume (the security property) or, for `eval-formal`, by the
neural-control model runs the receipt deliberately measures.

```console
npm run eval:training              # MLP: 24/24 certified + independently verified, 384/384 held-out probes, 54/54 mutations, 53/53 refusals
npm run eval:transformer           # single-head attention: 24/24 certified + independently verified, 384/384 probes, 59/59 mutations, 55/55 refusals
npm run eval:stacked-transformer   # stacked multi-head + LayerNorm: 24/24 certified + independently verified, 384/384 probes, 69/69 mutations, 70/70 refusals
node --test tools/rank/test/training.test.mjs
node --test tools/rank/test/transformer.test.mjs
node --test tools/rank/test/stacked-transformer.test.mjs
node --test tools/rank/test/*.test.mjs
node tools/rank/independent-training-verifier.mjs       # import and call independentVerifyTraining(cert)
node tools/rank/independent-transformer-verifier.mjs    # import and call independentVerifyTransformerTraining(cert)
node tools/rank/independent-stacked-transformer-verifier.mjs  # import and call independentVerifyStackedTransformerTraining(cert)
npm run eval:glassbox        # the companion run-level layer for a pinned GGUF artifact
node tools/rank/verify-world-best.mjs
npm run claim:check
```

The generated receipts are `tools/rank/training.json`,
`tools/rank/transformer-training.json` and
`tools/rank/stacked-transformer-training.json` (not committed); the tests are
`tools/rank/test/training.test.mjs`,
`tools/rank/test/transformer.test.mjs` and
`tools/rank/test/stacked-transformer.test.mjs`.
