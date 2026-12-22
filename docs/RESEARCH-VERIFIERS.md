# Research: can open-ended reasoning be verified soundly?

**Question.** RAREXT's architecture rule says a capability may ship only with a
verifier. The frontier it cannot cross is open-ended reasoning: there is no
checker for "is this natural-language answer correct?". This report asks
whether that is a temporary engineering gap or a structural one, surveys the
evidence, and then tests the answer by building the only kind of verifier the
evidence supports.

**Finding.** Every natural-language verifier in the current literature is a
*heuristic* with a measured false-accept rate. Soundness appears only when the
claim is reduced to a **decidable formal fragment**. The bottleneck is
therefore not the checker — Lean's kernel is sound — but the **translation**
from natural language into the fragment, which is itself currently checked by
another heuristic. That translation layer is the real ASI gap.

**Constructive result.** Ten decidable shapes now ship with certificates and
are measured: 200/200 propositional formulas (truth table, ≤ 8 variables),
100/100 each of linear, quadratic, modular, cubic and exponential integer
equations over a declared finite interval — 5,200 mutations rejected, 0 false
accepts, while the neural generator alone scores 0/250 — plus four shapes with
their own certificates and a second independent verifier: two-variable integer
equations over a box, directed-graph reachability with a witness path, ISO date
intervals, and subset counting (400/400, 4,300 mutations rejected by both
verifiers, 0/100 neural alone). A separate glassbox-run layer opens one
pinned model's deterministic run — container/tokenizer/tensor manifest,
per-layer attention and activation digests, token and top-8 evidence,
full-vocabulary logit digests, MAC arithmetic and a Merkle trace root (24/24
certified, independently re-verified, 57/57 mutations and 47/47 refusals) —
without pretending that downloadable weights or an API already make the black
box open. A `training-run` layer commits a complete optimizer trajectory —
pre-committed plan root, every step's batch, forward witnesses and loss,
gradient/update/optimizer/parameter roots, final parameters and MAC
accounting (24/24 certified, independently re-verified, 384/384 held-out
probes equal to the generator's own golds, 54/54 mutations and 53/53
refusals, CPU binary64 only) — without pretending that a tiny fragment
verifies frontier training. These do not close the gap; they make its edge
exact.

---

## 1. The evidence against natural-language verifiers

A verifier is **sound** if it never accepts a wrong answer. The literature
measures the opposite direction as a false-positive rate (FPR): the share of
answers a verifier marks correct that are not.

| family | what it is | measured failure | source |
| --- | --- | --- | --- |
| Process reward models (PRMs) | a model scores each reasoning step | on PRMBench, 25 models show "significant weaknesses"; ReasonEval-7B is 95.5% accurate on positive steps but **21.2%** on negative steps; some score worse than random | [PRMBench](https://arxiv.org/abs/2501.03124) |
| PRMs, detection | step-error detection | all other open PRMs have detection accuracy **below 50%**; BoN scores inflate because correct-answer/wrong-process responses are tolerated | [Lessons of Developing PRMs](https://arxiv.org/abs/2501.07301) |
| Outcome/process scaling | more samples, better selection | false positives persist across models, datasets and decoding; sampling-based inference scaling **does not alleviate** them; pass@N is the most inflated metric | [False Positives under Inference Scaling](https://aclanthology.org/2025.emnlp-main.632.pdf) |
| Frontier models, false positives | correct final answer, unsound derivation | on a 32-question challenge set: **13.8%** GPT-5, **29.6%** Gemini-2.5-Pro, **42.3%** Claude-4-Sonnet, **48%** o4-mini | [Curing Miracle Steps](https://arxiv.org/html/2510.07774v2) |
| Self-consistency | majority vote over samples | agreement is not truth: **≥15%** of StrategyQA answers wrong at 90% self-agreement; proved that no procedure reading only the answer distribution can always separate a modal-correct from a modal-wrong question | [Agreement Is Not Truth](https://aclanthology.org/2026.emnlp-main.631/) |
| Self-consistency, scale | frontier consistency | Spearman ρ(agreement, correctness) only **0.20–0.59**; the most consistent frontier model is the worst-calibrated voter (77% of entries ≥ 0.8 agreement, 48% of those wrong) | [When LLMs Agree](https://arxiv.org/html/2607.08065) |
| Majority voting | small models, hard science | voting **lowers** per-problem accuracy on **56.6%** (Qwen2.5-7B) and **65.7%** (Llama-3-8B) of GPQA problems | [When Self-Consistency Backfires](https://arxiv.org/html/2608.11403v3) |
| LLM-as-a-judge | a model grades the answer | judges overrate their own outputs; exact-match agreement overstates ability by **33–41 pp** vs Cohen's κ; test–retest reliability > 0.95 coexists with position bias > 0.10 | [No Free Labels](https://arxiv.org/html/2503.05061v2), [Reliability without Validity](https://arxiv.org/html/2606.19544) |
| LLM judge, stability | repeated identical runs | pairwise preferences flip **13.6%** on average (max 56%); 11 repeated trials are needed to recover a 95%-stable verdict | [The Coin Flip Judge?](https://arxiv.org/abs/2606.13685) |
| LLM judge, adversarial | manipulated chain of thought | rewriting only the reasoning text inflates judge FPR by **up to 90%** while actions and observations stay fixed | [Gaming the Judge](https://arxiv.org/html/2601.14691) |
| Debate | two agents argue, a judge decides | soundness is proved under protocol/equilibrium or stability assumptions, and often only **in expectation**; a correct verdict does not uniquely determine the arguments, so transcripts carry undisclosed objectives | [Prover-Estimator Debate](https://arxiv.org/html/2506.13609), [When Honesty is Not Enough](https://arxiv.org/abs/2609.29189), [Sensitive Debate](https://arxiv.org/abs/2610.02557) |

The pattern is consistent: **agreement, confidence, reward and judgment are
correlated with correctness, never identical to it.** Every one of these
verifiers can accept a wrong answer, and the papers measure how often.

## 2. Why formal checking is different — and where it stops

A proof assistant such as Lean checks a proof against a statement with a small,
sound kernel; the CACM survey states plainly that formal systems "provide
computational models for manipulating formulas and deriving theorems based on
symbolic inference rules" and that this is what gives guarantees LLMs lack
([Formal Reasoning Meets LLMs](https://dl.acm.org/doi/10.1145/3750038)).

But the guarantee is conditional on the **statement being the right one**. The
autoformalization survey is explicit: type checking of Lean/Coq "does not mean
that it is completely correct, because the formalized results also need to be
semantically equivalent to the corresponding natural language version, so it is
equally important to evaluate the semantic equivalence"
([Autoformalization survey](https://arxiv.org/html/2505.23486v2)).

And that semantic-equivalence check is, in current systems, another LLM judge:

* ProofBridge verifies syntax with Lean and **semantics with an LLM-based
  equivalence judge**, inside a repair loop
  ([ProofBridge](https://arxiv.org/html/2510.15681)).
* Mechanical verification for autoformalization adds numerical and vacuity
  checks and reports the lowest accepted-error rate — but states that "no
  single check establishes faithfulness", treating verification as a stack with
  distinct failure models ([Beyond LLM Judge](https://arxiv.org/html/2610.20573v2)).

So the chain is: **sound kernel → formal statement → (heuristic) translation
from natural language**. The first link is sound, the last link is not, and the
last link is where the answer actually comes from. That is the ASI gap in one
sentence: *we can check proofs, but not that the proof is about the question.*

## 3. The constructive test: ship the fragments that are decidable

If the finding is right, then a system that restricts itself to decidable
fragments should achieve **zero false accepts** there, while refusing
everything outside. That is testable, and it is now shipped.

### 3.1 Propositional logic — truth-table certificate

```
formula: (p -> q) & p -> q
q: is it a tautology?
a:
```

The generator parses the formula, enumerates all 2ⁿ assignments, and emits the
full table plus the claim. The verifier re-parses the formula from the
certificate, re-enumerates every row, and checks that the claim holds. This is
sound and complete for the fragment: there is no room for a heuristic.

### 3.2 Integer equations over a declared interval — enumeration

```
eq: 3x - 4 = 8
q: solve for integer x in [-50, 50]
a:
```

The certificate carries the equation, the declared interval, and the exact
solution set. The verifier re-enumerates the interval and compares. Sound and
complete **within the declared bound**, which is part of the certificate — a
different bound is a different certificate.

The same certificate covers **five equation shapes**, and the certificate
**names its shape** (`kind`), so a verifier cannot read a quadratic's
coefficients as a linear equation's:

| shape | example | operands the certificate carries |
| --- | --- | --- |
| `linear` | `eq: 5x+3=13` | `a`, `b`, `c` |
| `quadratic` | `eq: x^2=16` | `qa`, `qb`, `qc` |
| `modular` | `eq: x mod 5 = 3` | `mod`, `rem` |
| `cubic` | `eq: x^3=8` | `ca`, `cb`, `cc`, `cd` |
| `exponential` | `eq: 2^x=8` | `base`, `rhs` |

Each shape carries **only** its own operands: a quadratic's coefficients
inside a linear proof are a **refusal**, not a re-read under another shape.
The suite's golds are computed by **different algorithms** from the page's
enumeration — the discriminant, the modular progression, known-root expansion,
and an exact logarithm — so an enumeration bug cannot agree with itself.

### 3.3 Measurement

```console
$ npm run eval:formal
PROPOSITIONAL LOGIC — 200 formulas, truth-table certificates, ≤ 8 variables
  [ok] 0 silent errors on 200 logic formulas
  [ok] 200/200 logic answers certified-correct (table matches the generating AST)

LINEAR INTEGER EQUATIONS — 100 equations over declared intervals
  [ok] 0 silent errors on 100 equations
  [ok] 100/100 linear answers certified-correct (interval re-enumerated)

QUADRATIC, MODULAR, CUBIC AND EXPONENTIAL EQUATIONS — 100 each, independent solvers
  [ok] 0 silent errors on 100 cubic equations
  [ok] 100/100 cubic answers certified-correct (roots from known-root expansion)
  [ok] 0 silent errors on 100 exponential equations
  [ok] 100/100 exponential answers certified-correct (the exact logarithm)
  [ok] 0 silent errors on 100 quadratic equations
  [ok] 100/100 quadratic answers certified-correct (roots from the discriminant)
  [ok] 0 silent errors on 100 modular equations
  [ok] 100/100 modular answers certified-correct (the arithmetic progression)

NEGATIVE CLAIMS — a property the formula does not have must be refused
  [ok] 5/5 false claims refused (soundness direction)
  [ok] 5/5 malformed or >8-variable formulas refused
  [ok] 21/21 false or malformed equations refused

MUTATIONS — table row, claim, formula, solutions, equation, roots, prompt byte
  [ok] 5200 mutations rejected — 0 false accepts

GENERATOR-ALONE CONTROL — the neural model, free decoding, 250 prompts
  neural alone: 0/250 exact
  [ok] formal layer lifts this class 0/250 → 700/700 with 0 silent errors
```

The negative-claim block is the part that matters most: asking a contingency
whether it is a tautology, or a tautology whether it is a contradiction, must
return **null**. A system that guessed would look more capable and be unsound.
It refuses.

### 3.4 The decidable NL→formal fragment — shipped, and measured against live rivals

M1 below said the controlled-language compiler was a *milestone*. It has since
been built and shipped, in the restricted form the milestone describes: a
**decidable** natural-language→formal mapping over twelve published families
(6 one-step, 5 two-step, 1 three-step), every answer numeric, every arithmetic
operation exact-integer, every division exact.

The grammar is anchored at **both ends** (whole-question patterns), proper
names must be capitalised, a slot that appears twice must carry the **same**
value, and the sequence family **refuses** four terms that are not an
arithmetic progression. Operands and intermediate results must be **safe
integers**: an overflowing product is refused, never rounded into a proof.
Semantic coherence is checked too — a notebook's price is not an apple's
price, seven objects cannot be taken from five, and change cannot be
negative. Anything outside the fragment is refused, not guessed.

The certificate carries the **formal arithmetic expression** itself, so a
third party re-checks the arithmetic without re-reading the English:

```
q: what is 12 plus 7, and then what is the result times 3?
a: 57
```

→ the proof carries `kind`, `contract`, `steps`, `params`, and `form`
(`(12 + 7) * 3`), and the answer is `57`.

Three separate copies of the semantics exist on purpose: the shipped module
builds its patterns from a template table, the shared generator computes its
golds with its own arithmetic, and the independent verifier writes
**literal longhand regexes** with back-references and evaluates the form with a
**shunting-yard** evaluator. A bug in one does not hide in the others.

```console
$ node tools/rank/eval-openended.mjs
OPEN-ENDED DECIDABLE FRAGMENT — 60 questions over 12 published families
  [ok] 60/60 certified-correct (the shipped module's own answer)
  [ok] 60/60 page-verified (the certificate re-verifies against the question)
  [ok] 60/60 independently re-verified (longhand regexes + shunting-yard)
  [ok] 600/600 mutations rejected — 0 false accepts
  [ok] 15/15 out-of-fragment questions refused
  [ok] neural alone: 0/8 (the weights do not carry the fragment)
```

And it has now met live frontier models on the same questions, under the same
scoring rule:

```console
$ node tools/rank/eval-openended-head-to-head.mjs --per-family 2
RAREXT   24/24 correct · every answer certified, verified and independently re-verified
BEST RIVAL gpt-oss-120b (120B) @ groq: 24/24 correct
```

**That is a tie, and the record says "tie".** On this fragment the rivals are
as accurate as RAREXT. What RAREXT adds is the **proof**: every answer carries
the formal expression that produced it, and a rival's answer is an assertion.
The axis row therefore reads **TIE**, not "win" — and the free-form remainder
("what is the capital of France?" — still refused, 0/4 against the rivals'
4/4) stays a named gap, printed beside it.

The live scorer reads the **final non-negated value**, not any convenient
number or colour earlier in the response. Reasoning such as `30 × 2 = 60` is
accepted; `60 is wrong; the answer is 61` and a final `60.60` are not the
answer `60`. When that rule tightened, the published receipts were re-derived
from their raw responses — no answer text, timestamp or provider refusal was
rewritten. The same command now refuses any scoring drift:

```console
$ node tools/rank/rescore-capability-receipts.mjs apps/web/public/openended-head-to-head.json --check
[ok] apps/web/public/openended-head-to-head.json re-derives under the current scoring rule
```

### 3.5 Four more decidable shapes, each with its own certificate — and a second implementation

The formal surface grew four shapes that had been measured as `want: null`
refusals in the gap map. Each has its own grammar, its own operands, and its
own verifier, and none can be re-read as another:

| shape | grammar | certificate operands | verifier re-derives |
| --- | --- | --- | --- |
| `linear2` | `eq: a x + b y = c` over `[lo, hi]²` | `a`, `b`, `c`, `lo`, `hi`, `solutions` | every pair in the box |
| `graph` | `graph: A-B` / `A->B`, `is there a path from A to D?` | `nodes`, `edges`, `from`, `to`, `reachable`, `path` | closure + shortest witness |
| `dates` | `dates: YYYY-MM-DD..YYYY-MM-DD` | `from`, `to`, `days` | calendar-day difference |
| `combinatorics` | `set: a,b,c`, `how many subsets of size k?` | `elements`, `k`, `count` | binomial count |

A certificate is REFUSED when it names another shape's operands (cross-shape
swap), when any operand or the witness path does not recompute, when a single
prompt byte differs, or when a root, count, day, pair or path changes. Outside
the grammar — a day that does not exist (`2026-02-30`), a node not in the
graph, duplicate set items, `size 2.5`, a box wider than 500, an equation asked
only for `x` — the layer returns `null`.

Two implementations verify every certificate: the page's verifier and
`tools/rank/independent-formal2-verifier.mjs` (different algorithms: solve for
the second variable by divisibility, Floyd–Warshall closure with Bellman–Ford
distances, Julian Day Numbers, Pascal's triangle). Every mutation is rejected
by **both**.

```console
$ node tools/rank/eval-formal2.mjs
  [ok] 100/100 two-variable answers certified-correct and independently verified (solved for y by divisibility)
  [ok] 100/100 reachability answers certified-correct, witnesses a real shortest path, independently verified (closure + Bellman–Ford)
  [ok] 100/100 date intervals certified-correct and independently verified (Julian Day Numbers)
  [ok] 100/100 counting answers certified-correct and independently verified (Pascal's triangle)
  [ok] 4300 mutations rejected by BOTH verifiers — 0 false accepts
  [ok] 24/24 malformed or out-of-fragment inputs refused
  neural alone: 0/100 exact
  [ok] formal2 layer lifts this class 0/100 → 400/400 with 0 silent errors
```

### 3.6 Certified prose context — distractors parsed, not skipped

The long-context layer owns pure fact lists. Real prose mixes facts with
sentences that carry no answerable data, so a parser that silently skipped lines
could certify a document it never read. `certifiedProseContext` owns a prose
report grammar (`report:` header) whose every line is either

- a fact sentence — `The <Name> stall has <N> <object> for sale.` — or
- one of five named distractor shapes: market opens/closes at hours 1–12,
  weather, a band, lanterns.

Any other line refuses the whole report. The certificate (`shape: "prose-context"`)
binds the document bytes and carries an explicit census of how many sentences of
each distractor shape were parsed, plus the fact-line evidence selection. A tie,
a duplicate fact for the same name and object, an unknown ordinal, a missing
named person, a wrong instruction contract or a question outside the seven
prose question families is refused. Cross-shape input is refused in both
directions: the long-context layer refuses `report:` documents, and the prose
layer refuses `document:` documents and old-style certificates.

The second implementation, `tools/rank/independent-prose-context-verifier.mjs`,
classifies lines and questions with a hand-written token scanner (no regular
expressions), stores facts in nested Maps, ranks by counting strictly-higher
facts instead of sorting, and re-hashes the document with Node crypto.

```console
$ npm run eval:prose
  [ok] 42/42 certified-correct against independently computed golds
  [ok] 42/42 answers equal the generator's gold
  [ok] 42/42 certificates re-verify under the second implementation
  [ok] 7/7 scale proofs commit to all 10000 lines / 450574 chars
  [ok] 7/7 proofs carry a complete named distractor census (3000 distractor sentences)
  [ok] 504/504 mutations rejected by both implementations — 0 false accepts
  [ok] 14/14 malformed, out-of-fragment and cross-shape inputs refused
  [ok] neural alone: 0/10 exact — the certified path is doing the work
  PROSE CONTEXT: 42/42 certified-correct · ... · 0 false accepts
```

This is still a controlled grammar, not free-form prose understanding, and it
does not change the free-form context loss row.

### 3.7 Certified multi-report joins — one entity across independent reports

A single prose report is one document. Some questions join the same entity
across several independent reports, and a reader that saw only one report would
be confidently wrong. `certifiedMultiReport` owns a `reports:` grammar: at
least two reports separated by a line `---`, each parsed by the same prose
grammar (fact sentences and the five named distractor shapes). Empty reports,
a doubled or leading/trailing separator, fewer than two reports, any unknown
line, or a duplicate fact for the same name and object inside one report refuse
the whole prompt.

The eight question families join across report identity: lookup total for one
name, how many reports mention a name, max/min/rank over aggregated totals,
overall total, count above an aggregated threshold, and difference between two
aggregated totals. Aggregated ties refuse max/min/rank; a missing named person
refuses; a difference where `name1` is below `name2` refuses; a count-above
question for an object absent from every report refuses rather than certifying
zero.

The certificate (`shape: "multi-report"`) carries only its own operands: the
prompt digest, an array of per-report `{document, lines, chars, distractors}`
entries, the kind/contract/steps/params, the aggregate distractor census, the
answer, and the evidence selection as sorted `[reportIndex, line]` pairs. It
never carries the single-report `document` operand; extra or cross-shape keys
are rejected. Cross-shape input is refused in both directions: the prose and
long-context layers refuse `reports:` prompts, the multi-report layer refuses
`report:` and `document:` prompts, and each verifier rejects another shape's
certificate.

The second implementation, `tools/rank/independent-multi-report-verifier.mjs`,
splits reports and parses questions with hand-written line/word scans (no
regular expressions), reuses the independent token scanner for each report,
aggregates in nested Maps/lists, finds ranks by counting strictly-higher
totals instead of sorting, detects ties pairwise instead of with a Set, and
re-hashes every report with Node crypto.

```console
$ npm run eval:multireport
  [ok] 48/48 certified-correct against independently computed golds
  [ok] 48/48 answers equal the generator's gold
  [ok] 48/48 certificates re-verify under the second implementation
  [ok] 8/8 scale proofs commit to all 5 reports / 10000 sentences / 438503 report chars
  [ok] 8/8 proofs carry a complete per-report and aggregate distractor census (4000 distractor sentences)
  [ok] 1008/1008 mutations rejected by both implementations — 0 false accepts
  [ok] 30/30 malformed, out-of-fragment and cross-shape inputs refused
  [ok] neural alone: 0/10 exact — the certified path is doing the work
  MULTI-REPORT JOINS: 48/48 certified-correct · ... · 0 false accepts
```

Like the prose and long-context layers, this is a controlled grammar with a
hard refusal boundary, not free-form multi-document understanding, and it does
not change the free-form context loss row.

### 3.8 Certified latent-step machines — step-level latent states beyond the window

StepJEPA (`arXiv:2611.40377`) makes one logical reasoning step the unit of
latent-state prediction: it predicts step-to-step transitions in
representation space, halts adaptively, and can execute coherent chains longer
than it was trained on. `certifiedLatentStep` ships the verifier-backed
counterpart on a controlled grammar — not a learned JEPA, and not a claim
about neural depth generalization.

The prompt is a `machine:` header with three integer registers (`x`, `y`, `z`,
initial `|v| <= 1,000,000`), a `program:` block of ops (`inc`, `dec`, `double`,
`negate`, `add`, `sub`, `swap`, `copy`, `set`), at most one `repeat N:` block
(`N <= 10^12`, body length `<= 16`, exactly two-space indented), and optional
prefix/suffix ops. Every line belongs to the grammar or the whole prompt
refuses: duplicate or missing registers, unknown ops, nested or second repeats,
empty bodies, zero/negative/oversized counts, runtime values outside the
limit, and any prose are refused.

Eight families ask about latent states the prompt does not contain:
`latent-final`, `latent-step`, `latent-first-hit`, `latent-sum`,
`latent-distinct`, `latent-max`, `latent-min`, and `latent-changes`. The
`latent-step` question must name a step in `1..totalSteps`; `latent-first-hit`
reports the first post-step state at which a register equals its target (or
refuses when the target is never hit); sums, distinct counts, extrema and
change counts are derived from the same step trajectory. A loop is certified
through a preperiod/cycle witness (`mu`, `lambda`, boundary states, final
state): huge loops are evaluated with cycle arithmetic, and a loop that neither
ends within `N` nor closes a cycle inside the 20,000-iteration scan budget is
refused rather than guessed.

The certificate (`shape: "latent-step"`) carries only its own operands:
prompt digest, kind/contract/steps/params, initial state, prefix ops,
`repeat {count, body}`, suffix ops, `loop {mu, lambda, boundaries, final}`,
`trace {prefix, suffix, final}`, and the answer. Exact-key checks run at every
level; the certificate never carries another shape's fields, and cross-shape
input is refused in both directions.

The second implementation,
`tools/rank/independent-latent-step-verifier.mjs`, deliberately uses different
algorithms: hand-written line/token parsing (no regular expressions), array
states, Floyd's tortoise-and-hare cycle finding instead of a Map of seen
states, BigInt accumulation for sums and change counts, and Node crypto hashes.

```console
$ npm run eval:latent
  [ok] 48/48 certified-correct against independently computed golds
  [ok] 48/48 answers equal the generator's gold
  [ok] 48/48 answers pass the published scoring contract
  [ok] 48/48 certificates verify on the page
  [ok] 48/48 certificates re-verify under the second implementation
  [ok] 8/8 scale proofs commit to machine operands and a 4-boundary loop witness (mu=2, lambda=1)
  [ok] depth compression: 3,000,000,000,002 total steps certified from at most 6 committed step boundaries (500,000,000,000× fewer committed steps)
  [ok] 1248/1248 mutations rejected by both implementations — 0 false accepts
  [ok] 44/44 malformed, out-of-fragment and cross-shape inputs refused
  [ok] neural alone: 0/10 exact — the certified path is doing the work
```

The scale machine repeats a 3-op body `1,000,000,000,000` times with a 1-op
prefix and suffix (3,000,000,000,002 total steps). All eight families are
certified there from a 4-boundary loop witness; `mu = 2`, `lambda = 1`, and the
answers include sum `7,999,999,999,998` and changes `1,999,999,999,998`. The
40 generated questions span small and huge loops across all eight families and
are checked against the generator's own array-state simulator and golds, never
the page's arithmetic.

This is still a controlled grammar with a hard refusal boundary, not free-form
reasoning or a trained JEPA, and it does not change the free-form context loss
row.

### 3.9 Certified glassbox runs — opening the black box of a deterministic run

The December 2026 frontier sweep in
[SOTA-2026.md](SOTA-2026.md) shows the gap plainly: new closed models and new
open-weight releases arrive almost weekly, but a downloadable checkpoint
opens only its weights. It does not show which engine produced a token, what
each layer computed, which alternatives the decoder rejected, or how much
arithmetic the run spent. `certifiedGlassboxRun` ships the verifier-backed
counterpart for the repository's pinned GGUF artifact: **not a claim that
weights are open, but a certificate that opens one deterministic run**.

The fragment is deliberately narrow. It accepts the pinned
`rarext-entangled-chi48.gguf` (4,673,760 bytes, weights digest
`6867538…964b6`) with its pinned engine (digest `83b666c…33b15`): qwen2-style
GGUF, F32 stored tensors, χ-factor pairs for the seven linear maps in each of
8 layers, embedding 128, 4 heads, vocabulary 257 and context 512. Stored
weights are 1,165,568; dense reconstruction is 2,132,224 parameters. Other
architectures, quantizations, extra tensors, non-finite states, and prompts
beyond the context are refused. `steps` has no arbitrary cap: it must lie in
`1..context` and the prompt plus `steps − 1` must fit the context; anything
over the context is refused.

The canonical arithmetic is fixed so two implementations can agree
byte-for-byte in the same JavaScript runtime: dense binary64 reconstruction
(`W = B·A`), ascending-index sums, greedy decoding, and exact accounting of
linear and causal-attention multiply-accumulates.

The certificate (`shape: "glassbox-run"`) carries only its own operands:
`compute`, `model`, `positions`, `prompt`, `shape`, `steps`, `tokens` and
`traceRoot`.

- `model` commits the container config, tokenizer and tensor manifest
  digests, dimensions, weights/engine digests and provenance.
- `steps` is the committed generation cap; `tokens.length <= steps`. When the
  cap stops the run, `positions` covers the prompt plus `steps − 1` generated
  positions; when EOS stops it early, it covers the prompt plus every
  generated token, because the final one was evaluated to discover EOS.
- Every evaluated position carries its input token, one attention-distribution
  digest per layer (all heads × keys) and one post-layer activation digest per
  layer. Every generated token carries its id, chosen log-probability, top-8
  alternatives and a digest of the full-vocabulary logit vector.
- `compute` carries linear MACs per position, total linear and
  causal-attention MACs, position/layer/activation-witness counts and the
  attention-witness count.
- `traceRoot` is a Merkle root over the manifest, compute, position and token
  witnesses.

Verification recomputes the trace from the committed model bytes and compares
the text and every proof field. Extra keys, wrong shapes, changed weight
bytes, malformed evidence, prompt-binding mismatches and cross-shape
certificates are refused rather than interpreted.

```console
$ npm run eval:glassbox
CERTIFIED GLASSBOX RUNS — 24 held-out ledger tasks over 3 families
MANIFEST — layers 8 · embedding 128 · heads 4 · vocab 257 · context 512 · stored weights 1,165,568 · dense parameters 2,132,224
  [ok] 24/24 traces certified across 3/3 families — lookup 8/8 · cheapest 8/8 · priciest 8/8
  [ok] 24/24 certificates verify on the page
  [ok] 24/24 certificates re-verify under the independent implementation (own GGUF reader, tokenizer, dense χ reconstruction, Merkle)
  [ok] 24/24 engine runs match the canonical trace: 695 greedy token ids, 5560 top-8 ids, max logprob diff 1.92e-6, max alternative diff 1.06e-5
  [ok] coverage: 2540 positions · 20320 post-layer activation witnesses (8 per position) · 20320 layer attention-distribution witnesses · 695 generated-token entries · 695 full-vocabulary logit digests · 5560 top-8 alternatives · 3,238,292,992 MACs accounted (2,955,015,680 linear + 283,277,312 attention)
  [ok] answer accuracy (separate from trace certification): 24/24 certified runs equal the generator's own golds — lookup 8/8 · cheapest 8/8 · priciest 8/8
  [ok] determinism: two independent certifications of the same prompt are byte-identical
  [ok] step cap removed: a 128-step run certifies (64 < 128 <= context) — 128 generated tokens, 130 positions, 1040 attention witnesses
  [ok] steps beyond the model context (513) are refused by both implementations
  [ok] 57/57 mutations rejected by both implementations — 0 false accepts
  [ok] 47/47 malformed, out-of-fragment and cross-shape cases refused by both implementations
```

The independent implementation,
`tools/rank/independent-glassbox-verifier.mjs`, uses its own GGUF reader,
byte-level tokenizer, dense χ reconstruction and Merkle code, and accepts both
Node `Buffer` and plain `Uint8Array` inputs. The generator
`tools/rank/glassbox-tasks.mjs` computes its own golds with its own ledger
parser, integer arithmetic and seeded PRNG over three families (lookup,
cheapest, priciest; eight tasks each). Model answer accuracy is reported
separately from trace certification: a certified trace of a wrong answer is
still certified and would not count as an exact match.

This is a real opening of the run, with named limits. Activation, attention
and full-vocabulary logit witnesses are SHA-256 digests, not raw activation
tensors, attention matrices or logit vectors that a reader can inspect
directly; raw token evidence carries the top-8 alternatives, while the whole
vocabulary is bound by the per-token `logitRoot` digest. The manifest reports
`provenance.trainingData: null` because full training-data provenance is not
in the repository, and takes `license` from the artifact or leaves it null.
The layer certifies one small pinned artifact on CPU; it is not a claim about
frontier-model weights, free-form open models, a GPU training run or a
zero-knowledge proof. Nor is it a live public-chain anchor: the certificate is
a claim shape that can travel with a publication, while the public testnet
anchor and external contract audit remain operator-gated.

### 3.10 Certified training runs — opening a deterministic optimizer trajectory

The training frontier in [RESEARCH-TRAINING.md](RESEARCH-TRAINING.md) makes
the gap concrete: frontier proof-of-training proposals (arXiv:2606.05433v3)
verify sampled steps or declared BF16/FP32 semantics in zero knowledge and
name weight smuggling as open; zkLLMPoT (arXiv:2610.08258v2) certifies
checkpoint properties through forward evaluation, not the optimization
trajectory; post-training now depends on automatic verifiers whose
verifier–truth gap is itself an attack surface (arXiv:2612.20932).
`certifiedTrainingRun` ships the small, cheap, complementary case: **a
complete training trajectory that a verifier can re-execute and a second
implementation can agree with byte-for-byte**.

The fragment is narrow and named: a tanh MLP language model over a fixed
token window (`vocab` 2–16, `window` 1–8, `dim` 1–8, `hidden` 1–32), batch
1–32, steps 1–256, examples 1–512, seed 1–0xffffffff; activation `"tanh"`;
AdamW with `lr` in `(0,1]`, `beta1`/`beta2` in `[0,1)`, `eps > 0`,
`weightDecay` in `[0,1]`, `clipNorm` in `(0,1e6]`; cyclic batch order
`(t * batchSize + j) % examples.length`; and binary64 canonical
ascending-index arithmetic (embedding lookup, concatenated window, hidden
pre-activation, tanh, logits, stable softmax, cross-entropy, batch-order
backward accumulation, global L2 gradient-norm clip, decoupled weight decay
and bias-corrected AdamW moments). Everything else is refused.

The certificate (`shape: "training-run"`) carries only its own operands:
`compute`, `dataset`, `final`, `init`, `planRoot`, `shape`, `spec`, `steps`
and `traceRoot`.

- `spec` is the committed plan; `dataset` carries every committed example and
  a Merkle root over examples; `init` carries the seeded initial parameters
  and their Merkle root.
- `planRoot` is a SHA-256 commitment over the canonical JSON of `spec`, the
  dataset root and the init parameter root — the plan is fixed before the
  run.
- Every step commits its cyclic batch indices, per-example forward witnesses
  (`example`, `hidden`/`logits`/`probs` digests, `loss`), step `loss`, global
  `gradNorm`, and Merkle roots for the forward witnesses, gradients, parameter
  updates, optimizer state (`m` and `v`) and parameters.
- `final` carries the final parameters and root; `compute` carries
  parameters, steps, examples processed, forward/backward/total MACs and
  optimizer parameter updates; `traceRoot` is a Merkle root over the plan,
  spec, dataset summary, init, compute, every step summary and the final
  state.

`verifyTrainingCertificate` recomputes the entire proof from `proof.spec` and
`proof.dataset.examples` and requires byte-identical canonical JSON; it
trusts no supplied digest, loss, root or summary. Any changed example,
witness, loss, gradient norm, root, parameter, count or trace root is
refused. The independent implementation,
`tools/rank/independent-training-verifier.mjs`, uses Node `crypto` SHA-256,
its own canonical serializer, its own Merkle pairing, its own xorshift32
initializer, its own forward/backward/AdamW recomputation and a structural
validator that returns a named reason rather than a boolean. The generator
`tools/rank/training-tasks.mjs` owns its rule golds (`sum8`, `copyb`,
`diff8`), its PRNG and its per-`(a,b)` held-out distractor pairs.

```console
$ npm run eval:training
CERTIFIED TRAINING RUNS — 24 held-out training tasks over 3 families
  [ok] 24/24 runs certified across 3/3 families
  [ok] 24/24 certificates verify on the page
  [ok] 24/24 certificates re-verify under the independent implementation (own crypto, Merkle, PRNG, forward/backward/AdamW)
  [ok] 24/24 independent runs are byte-identical to the certified proof
  [ok] 24/24 repeated certifications are byte-identical
  [ok] coverage: 4320 training steps · 3072 dataset examples · 34560 example passes · 34560 per-example forward witnesses · 103680 vector digests · 108000 tensor digests · 39,813,120 MACs (13,271,040 forward + 26,542,080 backward) · 1,900,800 optimizer parameter updates
  [ok] answer accuracy (separate from trace certification): 384/384 held-out probes equal the generator's own golds after training; 44/384 before training
  [ok] model-prediction agreement between page and independent implementation: 384/384 probes agree; loss fell on 24/24 runs (mean 2.084 → 0.0051)
  [ok] 54/54 mutations rejected by both implementations — 0 false accepts
  [ok] 53/53 malformed, out-of-fragment and cross-shape cases refused by both implementations (38 producer inputs, 15 certificate inputs)
```

A second, distinct shape ships the attention case rather than widening the MLP.
`certifiedTransformerTrainingRun` produces a `transformer-training-run` proof:
token embeddings plus learned absolute positional embeddings, one causal
single-head self-attention head (`Q/K/V/O`, row-wise `q·k / sqrt(dim)`, causal
mask `j <= i`, stable row softmax, `context = A V`), the final position's
context through `Wo` and a residual, a tanh feed-forward layer and softmax
next-token logits, trained with the same AdamW bounds, cyclic batch order and
binary64 canonical order. Its parameter tensors are `E, P, Wq, Wk, Wv, Wo, W1,
b1, W2, b2`, its digest domains are `rarext.transformer.train.*`, and each
per-example forward witness adds an attention-matrix digest and a context
digest; the shape name differs, so neither training verifier accepts the
other's certificate.

```console
$ npm run eval:transformer
CERTIFIED TRANSFORMER TRAINING RUNS — 24 held-out tasks over 3 families
  [ok] 24/24 runs certified across 3/3 families
  [ok] 24/24 certificates verify on the page
  [ok] 24/24 certificates re-verify under the independent implementation (own crypto, Merkle, PRNG, causal attention forward/backward/AdamW)
  [ok] 24/24 independent runs are byte-identical to the certified proof
  [ok] 24/24 repeated certifications are byte-identical
  [ok] coverage: 5280 training steps · 3072 dataset examples · 42240 example passes · 42240 per-example forward witnesses · 211200 vector digests · 264000 tensor digests · 60,825,600 MACs (20,275,200 forward + 40,550,400 backward) · 1,731,840 optimizer parameter updates
  [ok] answer accuracy (separate from trace certification): 384/384 held-out probes equal the generator's own golds after training; 54/384 before training
  [ok] model-prediction agreement between page and independent implementation: 384/384 probes agree; loss fell on 24/24 runs (mean 2.083 → 0.0007)
  [ok] 59/59 mutations rejected by both implementations — 0 false accepts
  [ok] 55/55 malformed, out-of-fragment and cross-shape cases refused by both implementations (39 producer inputs, 16 certificate inputs)
```

A third, distinct shape ships the stacked case:
`certifiedStackedTransformerTrainingRun` produces a
`stacked-transformer-training-run` proof over token + learned absolute
positional embeddings, `layers` (1–3) stacked blocks each with **multi-head**
causal self-attention (`Q/K/V/O` per layer, per-head `q·k / sqrt(headDim)`,
causal mask `j <= i`, stable softmax, `context = A V`), a residual +
**LayerNorm** (`normEps` in `(0, 0.01]`), a tanh feed-forward layer with a
second residual + LayerNorm, and a final-position projection to vocab logits,
with the same AdamW bounds and binary64 canonical order. Its parameter tensors
are `E, P`, per layer `L{l}.Wq/Wk/Wv/Wo/W1/b1/W2/b2` plus
`L{l}.ln1g/ln1b/ln2g/ln2b`, and `Wout, bout`; its digest domains are
`rarext.stacked.train.*`; and each per-example forward witness carries, per
layer, attention-matrix, context, FFN-hidden and block-output digests. The
independent implementation
(`tools/rank/independent-stacked-transformer-verifier.mjs`) has its own
stacked multi-head attention forward/backward with LayerNorm gradients and its
own structural validator; the shape name differs, so no training verifier
accepts another shape's certificate.

```console
$ npm run eval:stacked-transformer
CERTIFIED STACKED TRANSFORMER TRAINING RUNS — 24 held-out tasks over 3 families
  [ok] 24/24 runs certified across 3/3 families
  [ok] 24/24 certificates verify on the page
  [ok] 24/24 certificates re-verify under the independent implementation (own crypto, Merkle, PRNG, stacked multi-head causal attention + LayerNorm forward/backward/AdamW)
  [ok] 24/24 independent runs are byte-identical to the certified proof
  [ok] 24/24 repeated certifications are byte-identical
  [ok] coverage: 9216 training steps · 3072 dataset examples · 73728 example passes · 73728 per-example forward witnesses · 737280 vector digests · 921600 tensor digests · 311,427,072 MACs (103,809,024 forward + 207,618,048 backward) · 3,686,400 optimizer parameter updates
  [ok] answer accuracy (separate from trace certification): 384/384 held-out probes equal the generator's own golds after training; 36/384 before training
  [ok] model-prediction agreement between page and independent implementation: 384/384 probes agree; loss fell on 24/24 runs (mean 2.3587 → 0.0078)
  [ok] 69/69 mutations rejected by both implementations — 0 false accepts
  [ok] 70/70 malformed, out-of-fragment and cross-shape cases refused by both implementations (50 producer inputs, 19 certificate inputs, 1 cross-shape pair)
```

Answer accuracy is reported separately from trace certification: a certified
trace of a wrong probe answer is still certified. The limits are named: the
MLP fragment is 440 parameters per task and 180 steps, the single-head
attention fragment 328 parameters and 220 steps, the stacked fragment 400
parameters and 384 steps (2 layers, 2 heads, `dim` 4); all are CPU binary64
only, with no GPU, BF16/FP32 kernels, distributed training, zero-knowledge
proof, data provenance for external corpora or existing weights, RLVR reward
soundness or frontier-scale training. Even the stacked fragment has no
dropout, no KV cache, no learned relative positions (RoPE/ALiBi), no mixed
precision and no fused kernels. Each plan commits its own embedded dataset;
weight smuggling and the verifier–truth gap remain outside this boundary. The
public testnet anchor and external contract audit remain operator-gated.

Every one of these layers is reachable without a terminal: the entangled
workbench (`apps/web/public/entangled.html`, mirrored to the registry) ships a
**certified-training panel** (all three shapes certified in-tab, verified, and
a tampered copy refused), a **glassbox panel** (a run of the digest-verified
model the page loaded, with the honest `trainingData: null` provenance line),
and a **formal panel** (logic, linear, date and graph certificates recomputed
in-tab, tamper-refused). The panels are regression-guarded by
`apps/web/test/certified-training-panel.test.ts` and
`apps/web/test/formal-panel.test.ts`, which also pin the page ↔ registry
mirror byte-identity. The measurement suites share a worker-pool harness
(`tools/rank/*-eval-shared.mjs` + `stacked-eval-pool.mjs`): one shared
implementation feeds both the pooled and `--sequential` paths, results
aggregate in input order, and receipts are byte-identical either way
(`eval-training` 48→22 s, `eval-transformer` 74→34 s,
`eval-stacked-transformer` 308→119 s, `eval-glassbox` 130→49 s). The formal
and latent-step suites stay sequential by measurement — their certificates
cost microseconds, so per-job pool overhead exceeds the check cost.

## 4. What this implies for "ASI, or better"

The research does not support the claim that a verifier for open-ended
reasoning is one engineering sprint away. It supports a sharper statement:

1. **Soundness is a property of the fragment, not of the model.** No amount of
   parameters, samples, or judge training turns a heuristic into a proof.
2. **Coverage, not accuracy, is the ASI distance.** Every fragment we formalize
   moves the verified frontier by a measurable amount; the unformalized
   remainder is exactly the part that must be refused or labelled unverified.
3. **The translation layer is the bottleneck.** The next real advance is not a
   better judge; it is a *decidable* natural-language→formal mapping for a
   controlled language, where faithfulness is a total function rather than a
   model's opinion.

## 5. Research agenda — falsifiable milestones

| milestone | what must be true | how it is falsified |
| --- | --- | --- |
| **M1. Controlled-language compiler** | for a restricted English subset (quantities, comparisons, sums, conditions), NL→formal is a total deterministic function | any accepted mistranslation on a held-out set; back-translation must be the exact inverse, not an LLM |
| **M2. Proof-carrying decomposition** | every answer is a DAG of formal subclaims; each edge type-checks | a DAG that compiles but whose dependency edges are wrong (the ProofFlow failure mode) |
| **M3. Fragment coverage ledger** | each shipped fragment reports (soundness, completeness, coverage) | a fragment that silently accepts outside its declared grammar |
| **M4. Refusal rate as a first-class metric** | unformalized questions are refused, not answered | any certified answer outside the fragment |
| **M5. Translation soundness under paraphrase** | the compiler is invariant to meaning-preserving paraphrase | two paraphrases that compile to non-equivalent formulas |

The honest target is not "ASI by scaling". It is **monotone growth of verified
coverage with a hard refusal boundary** — the same rule the ledger, the visual
format, the composition layer and now the formal fragments already follow.

## 6. Limits of this report

* The cited FPRs are from different datasets and protocols; they are evidence
  of the *existence* of unsoundness, not a single comparable benchmark.
* The shipped fragments are deliberately small. They prove the method, not
  general reasoning. The decidable NL→formal fragment (3.4) is shipped and
  measured, and on it the live rivals **tie** RAREXT on accuracy — the
  fragment is the proof-carrying axis, not a claim to be smarter.
* The claim "no verifier for open-ended reasoning exists" is a statement about
  the current literature, not a theorem. A future decidable translation layer
  would falsify it — which is precisely what M1 is designed to test.

## Reproduce

```console
npm run eval:formal          # 200 logic + five equation kinds + 5,200 mutations + neural control
npm run eval:formal2         # two-vars, graph reachability, dates, combinatorics: 400/400 + 4,300 mutations (two verifiers)
npm run eval:prose           # prose reports with distractors: 42/42 + 504 mutations rejected by both implementations
npm run eval:multireport     # multi-report entity joins: 48/48 + 1,008 mutations rejected by both implementations
npm run eval:latent          # latent-step machines: 48/48 + 1,248 mutations rejected by both, 3e12-step scale witness
npm run eval:glassbox        # glassbox runs: 24/24 traces + 57/57 mutations rejected by both, top-8 + attention + logit digests, 128-step run
npm run eval:training        # training runs: 24/24 certified + independently verified, 384/384 held-out probes, 54/54 mutations, 53/53 refusals
npm run eval:transformer     # single-head attention training: 24/24 certified + independently verified, 384/384 probes, 59/59 mutations, 55/55 refusals
npm run eval:stacked-transformer  # stacked multi-head + LayerNorm training: 24/24 certified + independently verified, 384/384 probes, 69/69 mutations, 70/70 refusals
node tools/rank/eval-openended.mjs          # the decidable NL→formal fragment: 60 questions + 600 mutations
node tools/rank/eval-openended-head-to-head.mjs --per-family 2   # the same fragment, against live rivals
npm run verify:future-best   # the formal check inside the future frame
npm run verify:asi-claim     # why the ASI claim stays falsified
```
