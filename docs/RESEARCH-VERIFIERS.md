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

**Constructive result.** Four decidable shapes now ship with certificates and
are measured: 200/200 propositional formulas (truth table, ≤ 8 variables),
100/100 linear integer equations, 100/100 quadratic integer equations and
100/100 modular integer equations (all over a declared finite interval,
re-enumerated by the verifier) — 3,500 mutations rejected, 0 false accepts,
while the neural generator alone scores 0/200. This does not close the gap; it
makes its edge exact.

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

The same certificate covers **three equation shapes**, and the certificate
**names its shape** (`kind`), so a verifier cannot read a quadratic's
coefficients as a linear equation's:

| shape | example | operands the certificate carries |
| --- | --- | --- |
| `linear` | `eq: 5x+3=13` | `a`, `b`, `c` |
| `quadratic` | `eq: x^2=16` | `qa`, `qb`, `qc` |
| `modular` | `eq: x mod 5 = 3` | `mod`, `rem` |

Each shape carries **only** its own operands: a quadratic's coefficients
inside a linear proof are a **refusal**, not a re-read under another shape.
The suite's golds are computed by a **different algorithm** from the page's
enumeration — the quadratic formula's discriminant for quadratics, the
arithmetic progression for modular — so an enumeration bug cannot agree with
itself.

### 3.3 Measurement

```console
$ npm run eval:formal
PROPOSITIONAL LOGIC — 200 formulas, truth-table certificates, ≤ 8 variables
  [ok] 0 silent errors on 200 logic formulas
  [ok] 200/200 logic answers certified-correct (table matches the generating AST)

LINEAR INTEGER EQUATIONS — 100 equations over declared intervals
  [ok] 0 silent errors on 100 equations
  [ok] 100/100 linear answers certified-correct (interval re-enumerated)

QUADRATIC AND MODULAR INTEGER EQUATIONS — 100 + 100 equations, independent solvers
  [ok] 0 silent errors on 100 quadratic equations
  [ok] 100/100 quadratic answers certified-correct (roots from the discriminant)
  [ok] 0 silent errors on 100 modular equations
  [ok] 100/100 modular answers certified-correct (the arithmetic progression)

NEGATIVE CLAIMS — a property the formula does not have must be refused
  [ok] 5/5 false claims refused (soundness direction)
  [ok] 5/5 malformed or >8-variable formulas refused
  [ok] 11/11 malformed or out-of-bound equations refused

MUTATIONS — table row, claim, formula, solutions, equation, roots, prompt byte
  [ok] 3500 mutations rejected — 0 false accepts

GENERATOR-ALONE CONTROL — the neural model, free decoding, 50 + 50 + 50 + 50 prompts
  neural alone: 0/200 exact
  [ok] formal layer lifts this class 0/200 → 500/500 with 0 silent errors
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
arithmetic progression. Anything outside the fragment is refused, not guessed.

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
  [ok] 480/480 mutations rejected — 0 false accepts
  [ok] 9/9 out-of-fragment questions refused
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
npm run eval:formal          # 200 logic + 100 linear + 100 quadratic + 100 modular + 3,500 mutations + neural control
node tools/rank/eval-openended.mjs          # the decidable NL→formal fragment: 60 questions + 480 mutations
node tools/rank/eval-openended-head-to-head.mjs --per-family 2   # the same fragment, against live rivals
npm run verify:future-best   # the formal check inside the future frame
npm run verify:asi-claim     # why the ASI claim stays falsified
```
