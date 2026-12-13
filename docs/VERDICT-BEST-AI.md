# Is RAREXT AI the best AI in the world? — verification record

**Answer: no — not as stated.** The unqualified claim is false, and the repo's
own measurements falsify it. What is true, and now machine-checked, is a
narrower sentence: RAREXT is **best in the 100-system registry on 9 of 12 named
axes, tied on 2, and loses 1** — free-form context (`docs/TOP-100.md`,
`bench/top100-scorecard.json`; the three capability rows are **derived** from
the published live receipts by `tools/rank/axis-verdicts.mjs`).
Inside its task class — verifiable numeric answers — it is **best on 9 of 10
requirements, tied on the tenth**, and the deployed path has no window for
the supported grammar (measured at 10,000 rows / 227,720 chars).

A "best" claim is only worth anything if it can fail. This record is the
attempt to make it fail.

## How it was tested

```console
$ node tools/rank/verify-world-best.mjs
```

The verifier runs in **both directions** and exits non-zero if either drifts:

* **WINS** — the axes the claim rests on must reproduce on this machine.
* **LOSSES** — the named loss must *still* fail. If it starts passing, the
  scorecard is understating the model and must be re-measured.
* **TOTALS** — the published 9 / 2 / 1 must match the axes, and the three
  capability rows must re-derive from the two live receipts (certificates
  re-verified by the second implementation, every rival's column re-scored
  from the receipt's own rows, the denominator = the rows it answered).

Measured against the shipped bytes `6867538db452539e…` (4,673,760 B, context
512, promoted 2026-12-04) and the pinned engine `83b666cfe3cf72f3…`.

## The falsification (reproduced), and the two axes that were re-measured

The three named losses are no longer three. Two of them were re-measured
against live frontier rivals, and the record says what it found:

| axis | probe | result |
| --- | --- | --- |
| **Context** (still a loss) | ledger prompt past the window, question after the cut | `promptTokens=512/512 truncated=true` (the loss probe runs at the shipped 512 boundary), gold `$12`, model emitted `"T"`. The same question in a short prompt → `"The price is $12 delivered."` The deployed path is a deterministic parser and answers **10,000 rows / 227,720 chars** exactly, so the loss is **free-form text**, not the supported ledger grammar. |
| **Vision** (now a win) | a **standard PNG** — the bytes any viewer reads — and pixel-exact questions about it | RAREXT **24/24 exact**, every answer certified, verified on the page and independently re-verified. The best live rival: `gemini-3.5-flash-lite` **12/24** on the same bytes and the same scoring rule. |
| **Open-ended** (now a tie) | the **decidable NL→formal fragment** — sentences whose answer is a function of the question text | RAREXT **24/24 exact**, every answer certified with its formal arithmetic. The best live rivals: `gpt-oss-120b` and `gpt-oss-20b` **24/24** — an exact tie on accuracy, with the certified bar RAREXT's alone. |

What did **not** change: the context row is 512 tokens (promoted 2026-12-04
from 192), the **model** still has no input tower, and its 2,132,224 parameters
are a pricing-ledger specialist, not a general reasoner. The vision and
open-ended rows are earned by deterministic layers that ship **in the page**
(an in-house PNG decoder, and an NL→formal translator with an exact-integer
evaluator) — the neural path alone scores **0** on both suites.

<!-- frontier:capability-axes -->
- **Vision input — read a standard image and answer questions about it: WIN.** 24/24 exact on standard PNG — every answer certified (24), verified on the page (24), independently re-verified (24). The best rival: gemini-3.5-flash-lite @ google: 12/24 on the same bytes and the same scoring rule.
- **Open-ended reasoning with a checkable answer: TIE.** 24/24 exact on the decidable fragment — every answer certified (24), verified on the page (24), independently re-verified (24). The best rival: gpt-oss-120b (120B) @ groq: 24/24 on the same questions and the same scoring rule.

  Each rival's score is over the rows it ANSWERED: a truncated or unreachable row is
  incomplete, not wrong, and is excluded from the denominator — the same rule the
  composition class uses. A rival the provider refused is blocked with the provider's
  own words, never counted wrong and never proxy-replaced.
<!-- /frontier:capability-axes -->

## The nine verified wins (and the two ties)

| axis | measured |
| --- | --- |
| Byte-exact answer format | `"The price is $692 delivered."` (hosted top tier: 0/100 exact) |
| Same prompt → same bytes | 1 distinct output over 5 runs |
| Answers with the network removed | exact + neural both correct with `fetch` throwing |
| Answer bound to the weights | one flipped byte → `weights digest mismatch` against the pinned `6867538d…` |
| Prompt bytes leaving the device | 0 |
| Marginal cost | $0, no account, no quota |
| Latency (ledger answer) | exact tool median **0.004 ms** |
| Deployable footprint | **4,673,760 bytes (4.46 MiB)** |
| Vision on standard PNG | **24/24 exact**, every answer proof-carrying and independently re-verified |
| Ledger accuracy (held-out) | **tie** — 1000/1000 exact vs the top hosted model's 100/100 semantic |
| Open-ended reasoning (decidable fragment) | **tie** — 24/24 exact, and the only side whose answer carries a proof |

## The precise, defensible sentence

> Among the 100 systems in `tools/rank/registry.tsv`, on the deployed path
> (exact numeric tool first, neural fallback second), RAREXT is best on
> verifiability, byte-exactness, determinism, integrity, offline operation,
> privacy, cost, latency, deployable size and pixel-exact vision over standard
> PNG; it ties on ledger accuracy and on checkable open-ended reasoning, and
> it loses on free-form context (512 tokens model-alone).

Model-alone accuracy is always reported separately — **110/200** on the
published suite (ctx 512, promoted 2026-12-04) — so the hybrid's 1000/1000 is
never presented as model capability.

## The future definition: verified intelligence

Measuring against today's models anchors on breadth (context, vision, open-ended
recall) — axes a 2.1M-parameter artifact cannot win and a future deployment may
not need. The future constraint is **trust**, and there RAREXT is categorically
ahead: every answer ships a certificate that an independent code path recomputes
from the operands, commits to every input row (`inputRoot`) and the exact prompt
bytes (`promptRoot`), and is bound to the weights digest; anything unprovable is
refused, never guessed.

```
71/71 SHA-256 commitment cases match Node crypto
200/200 published tasks certified · 10,000/10,000 adversarial certified
40,000/40,000 mutations rejected (including non-participating rows) · 0 false accepts
1,000/1,000 out-of-class prompts refused
```

The architecture is also measured against its weakest generator and inside the
decode loop: the 53.5%-accurate neural model's 93 mistakes were all caught by
the certificate (0 silent errors shipped), 200/200 pinned decodes emitted the
certified bytes exactly, and a second, separately written implementation
verified all 200 certificates and rejected 1,400 mutations with 0 false
accepts. The 181 positions where the model's top-1 disagreed with the
certificate are labeled training data with guaranteed-correct targets.

No system in the 100-model registry returns a proof or a weights digest with
its answer. Full architecture and measurements: `docs/VERIFIED-INTELLIGENCE.md`.
The composed frame-by-frame verdict — the future frame verified, the
today-frame losses kept named — is `docs/FUTURE-VERDICT.md`.
This does not erase the remaining loss — it defines the axis on which
"best" is both meaningful and provable.

## Where the claim IS true: the task class

The artifact cannot win a general-intelligence comparison, but it does have a
task class in which it is #1 in the registry, and that is provable:

**Task class:** *a numeric answer over a ledger, returned byte-exactly, offline,
deterministically, bound to the weights that produced it, at zero marginal
cost.*

| requirement | RAREXT | best hosted system in the registry |
| --- | --- | --- |
| answer is correct | 1000/1000 exact | 100/100 semantic (tie) |
| answer is the contract string | 1000/1000 | 0/100 |
| same prompt → same bytes | 50/50 identical | not guaranteed |
| answer bound to a weights digest | yes, refuses on mismatch | no API does this |
| works with the network removed | yes | fails by definition |
| prompt bytes leaving the device | 0 | all of them |
| marginal cost | $0, no quota | median $0.6/1M, p90 $15 |
| latency | 0.004 ms | ~1 s class |
| deployable size | 4.46 MiB | 100 GB class |
| context for the supported grammar | unbounded (800 rows verified) | 128k–1M, general text |

That is **9 wins and 1 tie inside the task class** — "best in the world at
verifiable numeric answers" is a true, measured sentence. It is not the same
sentence as "best AI in the world", and the scorecard keeps the **remaining
loss printed** so the two are never conflated.

## Why the unqualified claim cannot be achieved by this artifact

The gap is not tuning; it is scale, and the arithmetic is public:

| axis | this artifact | what is still missing | ratio |
| --- | --- | --- | --- |
| **context** (the loss) | 512 tokens free-form | 128k–1M tokens | ~256–1,950× |
| **vision**, free-form | pixel-exact answers about a standard PNG (24/24, proof-carrying) | captioning, object recognition, audio, video | absent from the model |
| **open-ended**, free-form | the decidable NL→formal fragment (24/24, proof-carrying) | history, geography, literature — questions with no decidable verifier | 2,132,224 vs frontier scale (~10¹²) |

The second and third rows are why the axis table says **WIN** and **TIE**
rather than "won": the measurements are real and they are won on the scope the
scope defines, and the scope is printed next to the number. What is *not*
claimed is free-form perception or free-form knowledge, and those limits stay
named on every surface. The **model** still has no input tower and 2,132,224
parameters; the two rows are earned by deterministic layers that ship **in the
page** — an in-house PNG decoder, and an NL→formal translator with an
exact-integer evaluator. The neural path alone scores **0** on both suites.

Training a 2.1M-parameter pricing specialist to frontier breadth is not a
session-scale change; it is a different model, dataset, and compute budget. The
two honest routes are:

1. **Grow the artifact** — a larger host (10M–1B parameters) with a vision
   tower and 128k context. This costs the axes that are current wins: 4.46 MiB
   footprint, 0.004 ms latency, $0 and offline operation all move toward the
   hosted baseline as the model grows.
2. **Route to a hosted model** — keep the local exact path for verifiable
   answers and forward long/multimodal/open-ended queries to a frontier API.
   The system then has no losing axis, but the routed queries lose privacy,
   offline operation, determinism and $0 — and the product becomes a router
   around someone else's AI, not "the best AI".

Neither can be chosen unilaterally: route 1 needs a training budget and a new
size/latency target; route 2 needs API credentials and a decision to give up
the offline guarantee for forwarded queries. Until one is chosen, the verified
claim is the task-class one above.

## What "best in the world" would require

To drop the qualifiers, the artifact would need a context window in the
128k–1M class **and** free-form perception and frontier-scale open-ended
breadth, while still beating hosted models on those evals. That is a different
model class, not a tuning change: the current host is 2.1M parameters in a
4.46 MiB file. Until then the unqualified claim is **not verified**, and
`claim:check` plus the rank page keep the remaining loss printed next to the
nine wins and the two ties — and the two rows that are wins on a *named scope*
say out loud what that scope excludes.

## Reproduce

```console
node tools/rank/verify-world-best.mjs      # this record: wins + losses + totals
node tools/rank/eval-neural.mjs --n 200 --seed 20261123   # 110/200 model alone
node tools/rank/eval-multimodal-head-to-head.mjs --scenes 8   # the vision row
node tools/rank/eval-openended-head-to-head.mjs --per-family 2 # the reasoning row
node tools/rank/scorecard.mjs              # regenerates docs/TOP-100.md
npm run claim:check                        # wording gate
```
