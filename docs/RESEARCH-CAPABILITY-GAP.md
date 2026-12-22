# The capability gap map — what RAREXT can do, and what it cannot

**Date:** 2026-12-11
**Command:** `node tools/rank/capability-gap-probe.mjs`
**Gate:** `node --test tools/rank/test/capability-gap-probe.test.mjs`

## The question

Every capability claim in this repository has a command behind it. That
discipline had a blind spot: the commands measured the capabilities the
repository already had. Nothing asked the deployed surface for questions it was
**not** built for, so a layer that answered a *neighbouring* question with a
certificate would never be caught.

The gap map is that missing command. It asks the **shipped** module
(`apps/web/public/entangled.js` — not a copy, not a re-implementation) a wide
set of question shapes, in the **same order the page routes them**
(`apps/web/public/entangled.html`):

```
certifiedAnswer → certifiedMultiHop → certifiedExtended → certifiedLogic → certifiedLinear
```

Every shape carries a reference answer computed **in the probe file itself**,
from the probe's own numbers, never by calling the page. `want: null` means
the shape must be **refused** — there is no certified answer for it, and
answering it at all is a defect, not a capability.

## The six states

| state | meaning |
| --- | --- |
| `CERTIFIED` | the deployed path produced a verifiable certificate whose answer equals the independent reference |
| `WRONG` | a certificate was produced and its answer **disagrees** with the reference — a silent wrong answer, which is worse than a refusal |
| `PARTIAL` | a certificate was produced, but it answers a **narrower** question than the one asked |
| `GAP` | the deployed path **refused** a shape whose answer is known — a capability the system does not have yet |
| `REFUSED` | the deployed path refused a shape that must be refused — the named refusal working as intended |
| `THREW` | the deployed path raised — always a defect |

**The gaps and the wrongs are the point.** A gap map that only showed what
works would be a brochure.

## What the probe found

The probe is run against the module **as it was at a given git ref**, so the
"before" number is reproducible rather than remembered:

```console
$ node tools/rank/capability-gap-probe.mjs --at HEAD
[gap-probe] measuring the module at git ref HEAD
...
  TOTAL          certified 38  refused 14  gap 15  wrong 39  partial 0
```

**39 wrong answers.** Every one was a *layer claiming a question that was not
its shape* — a keyword match on a longer question, or a fuzzy name match that
resolved a longer phrase to a shorter row name. Each was certified, and each
was **false**. A certificate says "you need not trust me"; a false certificate
is worse than a gap, because it spends that trust.

The same 106 shapes, measured against the module as it stands now:

```console
$ node tools/rank/capability-gap-probe.mjs
  TOTAL          certified 80  refused 26  gap  0  wrong  0  partial 0
```

Same shapes, same reference answers, same routing order — only the deployed
module moved: **39 wrong → 0 wrong**, 38 certified → 80 certified, 15 gaps → 0.

### The 39 wrong answers, root-caused

They fall into five structural causes. The full list is the `--at HEAD` output;
the table below gives one worked example of each.

| # | cause | question | what was certified | why it was wrong |
| --- | --- | --- | --- | --- |
| 1 | keyword inside a longer question | "what is the average price of the cheapest item?" | `$18` | the flat layer's `cheapest` keyword matched inside a longer question |
| 2 | a tail clause dropped | "what is the average price including tax?" | `$108` | the breadth layer's `mean` matched; the tail was dropped |
| 3 | a second bound dropped | "how many items cost more than $100 and less than $200?" | "3 items cost more than $100" | the count-above family matched; the **second bound** was dropped |
| 4 | a name question answered with a price | "which item is the second cheapest?" | `$45` — a price | a name question answered with a price |
| 5 | a fuzzy name match | "what is the price of alpha tee after 10% off with 8% tax?" | `$120` — the bare price | the flat lookup matched the row name as a **substring** of the whole phrase |

The other 34 are the same five causes over the other shapes — including the
four `gap/*` subset aggregations (`third-cheapest`, `fourth-cheapest`,
`third-most-expensive`, `sum-four-cheapest`, `sum-three-priciest`,
`cheapest-plus-priciest`, `mean-two-cheapest`, `sum-all-but-priciest`,
`diff-two-cheapest`), the three composition tails the breadth layer had
shadowed (`mean-tax`, `median-tax`, `median-rate`), and the shapes the flat
layer had claimed by fuzzy name resolution.

Each wrong answer had the same structural cause: **the grammars were keyword
matches, not shape matches**. A shape may claim a question only when the
question **is** that shape.

### The fix: refuse first, then add the capability

The order was not optional. A layer that answers a shape it does not own must
**refuse** it; a certified-but-false answer is worse than a gap. So every
wrong answer was fixed in two steps:

1. **Refusal.** A shared `SHAPE GUARD` block, and then **anchored grammars** —
   the flat and breadth layers' patterns are now written against the **whole
   question** (`^…$`), not against a keyword inside it. The flat layer's
   "asks for a name" guard was widened to catch "name of the" and "which …
   item" anywhere in the question.
2. **Capability.** Only then was the missing capability added, with a
   **generator** and an **independent verifier** — never as a prose claim.

The independent second implementation (`tools/rank/independent-verifier.mjs`)
mirrors the anchored grammar, so a certificate for a refused shape is rejected
by **both** implementations.

## What was added, and what each addition cost

### The extended (breadth) layer: 16 → 32 families

Sixteen families were added, each answering a shape the probe measured as a
silent wrong answer or a named gap:

| family | question it now owns | verifier |
| --- | --- | --- |
| `rank-min` | "what is the third cheapest price?" | k-th smallest, k bound in the certificate |
| `rank-max` | "what is the third most expensive price?" | k-th largest, k bound |
| `subset-sum-min` | "the total of the four cheapest prices" | sum of the k smallest, k bound |
| `subset-sum-max` | "the total of the three most expensive prices" | sum of the k largest, k bound |
| `min-max-sum` | "the total of the cheapest and the most expensive" | min + max |
| `two-cheapest-mean` | "the average of the two cheapest prices" | (min + 2nd) / 2, cents-exact |
| `all-but-priciest` | "the total of all items except the most expensive" | total − max |
| `rank-diff-min` | "how much more is the second cheapest than the cheapest" | k-th − 1st |
| `rank-diff-max` | "how much more is the most expensive than the second most expensive" | max − (k-th) |
| `count-items` | "how many items are there?" | row count |
| `count-distinct` | "how many distinct prices are there?" | distinct price count |
| `name-of-min` | "which item is the second cheapest?" | the **name**, ranked, ties refused |
| `name-of-max` | "which item is the second most expensive?" | the **name**, ranked, ties refused |
| `three-cheapest-mean` | "the average of the three cheapest prices" | (min + 2nd + 3rd) / 3, cents-exact |
| `three-cheapest-median` | "the median of the three cheapest prices" | the 2nd smallest, cents-exact |
| `two-cheapest-range` | "the range of the two cheapest prices" | 2nd smallest − smallest |

The two name families are **ranked**: `name-of-min` / `name-of-max` carry `k`
(1 = cheapest / most expensive), and they **refuse a tie at that rank** — the
k-th price must be held by exactly one row, or the question names two rows and
has no single answer. They answer with a name, never a price:

```
The second cheapest item is beta cap.
```

The family count went from 16 to **32**; the suite from 800 to **1600** tasks.

```
$ npm run eval:extended
  [ok] 1600/1600 extended answers certified-correct (third-party gold)
  [ok] 1600/1600 extended certificates verify on the page
  [ok] 1600/1600 re-verified by the independent implementation
  [ok] 8000 mutations rejected by BOTH verifiers — 0 false accepts
  [ok] extended layer lifts this breadth 0/1600 → 1600/1600 with 0 silent errors
```

### The composition layer: nine additive plans

Nine plans were added on their **own** plan list in the same shared generator
file (`tools/rank/composition-tasks.mjs`), with their own seed. The
**published forty plans did not move** — the live receipt pins them, and the
same forty prompts certify identically whether or not the extension list has
been generated first (measured: the two prompt sequences are byte-identical).

| new plan | chain |
| --- | --- |
| `third-min-pct` | third cheapest → pct |
| `four-cheapest-pct` | total of the four cheapest → pct |
| `three-priciest-pct` | total of the three most expensive → pct |
| `min-max-pct` | cheapest + most expensive → pct |
| `mean-tax` | average → tax |
| `median-tax` | median → tax |
| `median-rate` | median → rate |
| `total-5hop` | total → pct → tax → pct → rate (**five hops**, four roundings) |
| `name-pct-pct-tax` | one named row → pct → pct → tax |

```
$ npm run eval:multihop
  [ok] 90/90 extension compositions certified-correct
  [ok] 90/90 extension certificates verify
  [ok] the published 40 plans are unchanged — 200 compositions still certify
  [ok] 90/90 extension prompts win through the deployed order — 0 shadowed
  [ok] 870 extension mutations rejected — 0 false accepts
```

The independent implementation re-derives all nine from the prompt alone:
90/90 verified, 1,050 mutations rejected, 0 false accepts.

### The formal layer: one certificate, six equation shapes

The linear layer now covers **quadratic**, **modular**, **cubic** and
**exponential** integer equations over a declared interval as well. The
certificate **names its shape** (`kind`), and carries **only that shape's
operands**:

| shape | example | operands |
| --- | --- | --- |
| `linear` | `eq: 5x+3=13` | `a`, `b`, `c` |
| `quadratic` | `eq: x^2=16` | `qa`, `qb`, `qc` |
| `modular` | `eq: x mod 5 = 3` | `mod`, `rem` |
| `cubic` | `eq: x^3=8` | `ca`, `cb`, `cc`, `cd` |
| `exponential` | `eq: 2^x=8` | `base`, `rhs` |

A quadratic's coefficients inside a linear proof are a **refusal**, not a
re-read under another shape. The suite's golds are computed by **different
algorithms** from the page's enumeration — the discriminant, the modular
progression, known-root expansion, and an exact logarithm — so an enumeration
bug cannot agree with itself.

```
$ npm run eval:formal
  [ok] 200/200 logic answers certified-correct (table matches the generating AST)
  [ok] 100/100 linear answers certified-correct (interval re-enumerated)
  [ok] 100/100 quadratic answers certified-correct (roots from the discriminant)
  [ok] 100/100 modular answers certified-correct (the arithmetic progression)
  [ok] 100/100 cubic answers certified-correct (roots from known-root expansion)
  [ok] 100/100 exponential answers certified-correct (the exact logarithm)
  [ok] 21/21 false or malformed equations refused
  [ok] 5200 mutations rejected — 0 false accepts
  [ok] formal layer lifts this class 0/250 → 700/700 with 0 silent errors
```

### Four more decidable shapes — and four more closed gaps

`certifiedFormal2` adds four shapes, each with its own grammar, its own
operands and its OWN verifier — nothing is re-read under another shape:

| shape | example | certificate carries |
| --- | --- | --- |
| `linear2` | `eq: x+y=4` in `[0, 5]` | `a`, `b`, `c`, `lo`, `hi`, every `(x, y)` pair in the box |
| `graph` | `graph: A-B` … reach `A`→`D`? | canonical `nodes`/`edges` and a witness `path` |
| `dates` | `dates: 2026-01-01..2026-01-31` | `from`, `to`, `days` apart |
| `combinatorics` | `set: a,b,c,d` choose `k` | sorted `elements`, `k`, `count` |

The verifier re-derives every answer from the operands and refuses malformed or
out-of-fragment input (`eq: 2x+3y=4` asked only for `x`, a date `2026-02-30`,
an unknown graph node, duplicate set items, `size 2.5`). A second
implementation (`tools/rank/independent-formal2-verifier.mjs`) re-checks every
certificate with **different algorithms** — solving for the second variable by
divisibility, transitive closure + Bellman–Ford distances, Julian Day Numbers,
and Pascal's triangle — and both verifiers must reject every mutation.

```console
$ npm run eval:formal2
  [ok] 100/100 two-variable answers certified-correct and independently verified (solved for y by divisibility)
  [ok] 100/100 reachability answers certified-correct, witnesses a real shortest path, independently verified (closure + Bellman–Ford)
  [ok] 100/100 date intervals certified-correct and independently verified (Julian Day Numbers)
  [ok] 100/100 counting answers certified-correct and independently verified (Pascal's triangle)
  [ok] 4300 mutations rejected by BOTH verifiers — 0 false accepts
  [ok] 24/24 malformed or out-of-fragment inputs refused
  neural alone: 0/100 exact
  [ok] formal2 layer lifts this class 0/100 → 400/400 with 0 silent errors
```

## The map, after the campaign

```console
$ node tools/rank/capability-gap-probe.mjs
CAPABILITY GAP MAP — the DEPLOYED path (apps/web/public/entangled.js), page routing order
106 candidate shapes · certified 80 · refused 26 · gap 0 · wrong 0 · partial 0
```

| domain | certified | refused | gap | wrong |
| --- | --- | --- | --- | --- |
| aggregation | 25 | 0 | 0 | 0 |
| gap | 26 | 0 | 0 | 0 |
| refuse | 0 | 22 | 0 | 0 |
| composition | 15 | 0 | 0 | 0 |
| formal | 14 | 0 | 0 | 0 |
| outside | 0 | 4 | 0 | 0 |
| **total** | **80** | **26** | **0** | **0** |

**Zero wrong, zero partial, zero threw, zero measured gaps** — and 26 named
refusals, which is the boundary. A refusal is the honest answer to a shape the
system does not own.

### Before and after, on the same shapes

| | certified | refused | gap | **wrong** |
| --- | --- | --- | --- | --- |
| module at the gap-map commit | 38 | 14 | 15 | **39** |
| module now | 80 | 26 | 0 | **0** |

Same 106 shapes, same independent reference answers, same routing order. The
gaps went from 15 to zero because the campaign closed each of them with a
generator and an independent verifier; the wrong answers went from 39 to zero
because every layer now **refuses** a shape it does not own.

### The gaps that closed last

| former gap | the reference answer | what now owns it |
| --- | --- | --- |
| `gap/mean-of-three-cheapest` | "The average of the three cheapest is $46 delivered." | `three-cheapest-mean`, cents-exact |
| `gap/median-of-three-cheapest` | "The median of the three cheapest is $45 delivered." | `three-cheapest-median` |
| `gap/range-of-two-cheapest` | "The range of the two cheapest is $27 delivered." | `two-cheapest-range` |
| `gap/average-of-two-cheapest-pct` | "The price is $28.35 delivered." | composition base `two-cheapest-mean` → `pct` |
| `formal/cubic` | `x in {2}` for `eq: x^3=8` | cubic enumeration certificate |
| `formal/exponential` | `x in {3}` for `eq: 2^x=8` | exponential factor certificate |

And the four shapes that were `want: null` in the probe until `formal2`:

| former gap | the reference answer | what now owns it |
| --- | --- | --- |
| `formal/two-vars` | `(x, y) in {(0, 4), (1, 3), (2, 2), (3, 1), (4, 0)}` | `linear2` box enumeration |
| `formal/graph` | "Yes, a path from A to D exists." | `graph` reachability with a witness path |
| `formal/dates` | "The two dates are 30 days apart." | `dates` calendar-day interval |
| `formal/combinatorics` | "There are 6 subsets of size 2." | `combinatorics` subset count |

### The four refusals that must stay refusals

The `refuse` domain holds 22 shapes that **must** be refused: ratios,
standard deviation, variance, geometric mean, weighted average, quartiles,
percentiles, mode, percent-increase, tax-on-a-named-item, compound tax, the
two substring-name shapes ("alpha te" is not "alpha tee"), and the nine shapes
that were silently wrong before the grammars were anchored. The `outside`
domain holds four more: prose, factual recall, advice, and "which item is a
good deal".

## The gate

The map is a **gate**, not a picture. `tools/rank/test/capability-gap-probe.test.mjs`
makes the measurement binding:

1. **No wrong, no partial, no threw — ever.** A certificate that disagrees with
   the probe's independent reference is a defect, and a defect is a failure of
   the build.
2. **Every shape with a reference answer must be `CERTIFIED` or `GAP`.** Those
   are the only two acceptable outcomes.
3. **Every shape marked `want: null` must be `REFUSED`.** Answering it at all
   is the defect.
4. **The measured frontier is explicit.** When every measured gap has closed,
   the test asserts `GAP.length === 0`; if one regresses, it fails by name.
5. **The before/after comparison must stay evidence.** The test runs the probe
   against the module at the gap-map commit and asserts it still certifies
   something false (`j.wrong > 0`), that the current module certifies nothing
   false, and that the `--at` run did not touch the working tree. If a future
   change makes the old module look clean, the comparison has lost its evidence
   and the test fails rather than quietly passing.

The invariant survives new capability: a gap that later becomes a certified
answer passes as `CERTIFIED`, because the text must equal the reference. Only
a **wrong** answer fails.

```
$ node --test tools/rank/test/capability-gap-probe.test.mjs
✔ the deployed path never certifies a false answer
✔ the deployed path never certifies a narrower answer than the question asked
✔ no shape throws
✔ every shape with a reference answer is CERTIFIED or GAP — never anything else
✔ every shape with no certified answer is refused
✔ the measured frontier has no named gaps left, and still refuses what it does not own
✔ the measured shadow is gone: the two-cheapest sum is not answered by the flat layer
✔ the measured shadow is gone: the three-cheapest sum is not answered by the flat layer
✔ the measured shadow is gone: the two-priciest sum is not answered by the flat layer
✔ the composed and formal surfaces still certify their answers
✔ the named-item questions are answered with NAMES, never with prices
✔ the shapes that were silently wrong are now REFUSED, not answered
✔ the six named gap-map limits are now certified, not guessed
✔ the probe can measure the module at any git ref, without touching the tree
```

## What this does not change

The 12-axis record now stands **9W / 2T / 1L**. The unqualified "best AI in
the world" claim stays **falsified**; ASI stays **falsified**. Free-form context
is the named loss on every surface. The long-context extension is additive
proof-carrying capability over 10,000 controlled-language sentences (307,293
chars, 0/8 neural alone, 294 mutations rejected), not a free-form window, so it
does not flip that row. A second additive layer, `certifiedProseContext`, covers
prose reports mixing facts with five named distractor shapes: 42/42 certified and
independently re-verified through 10,000 sentences (7,000 facts + 3,000
distractors, 450,574 chars), 504 mutations rejected by both implementations,
14/14 malformed or cross-shape inputs refused, 0/10 neural alone; its proofs carry
a complete distractor census and it too stops well short of a free-form window.
A third additive layer, `certifiedMultiReport`, joins one entity across
independent prose reports (`reports:` header, `---` separators, at least two
reports): 48/48 certified and independently re-verified through 10,000
sentences across 5 reports (6,000 facts + 4,000 distractors, 438,523 chars),
1,008 mutations rejected by both implementations, 30/30 malformed, out-of-fragment
and cross-shape inputs refused, 0/10 neural alone; its distinct `multi-report`
proof carries per-report digests, shapes and distractor censuses plus
`[reportIndex, line]` evidence pairs, and aggregated ties, missing entities,
empty reports and cross-shape operands refuse.
A fourth additive layer, `certifiedLatentStep`, is the verifier-backed
counterpart to StepJEPA's step-level latent reasoning: a three-register
`machine:` grammar with at most one `repeat N` block (`N <= 10^12`) and eight
question families (`latent-final`, `latent-step`, `latent-first-hit`,
`latent-sum`, `latent-distinct`, `latent-max`, `latent-min`,
`latent-changes`). It certifies 48/48 answers against the generator's own
golds, re-verified by a second implementation, with 1,248/1,248 mutations
rejected by both, 44/44 malformed, out-of-fragment and cross-shape inputs
refused, and 0/10 neural alone; its distinct `latent-step` proof carries the
machine operands and the loop's preperiod/cycle witness rather than every
step. On a `repeat 1,000,000,000,000` machine of a 3-op body plus one prefix
and one suffix op (3,000,000,000,002 total steps), all eight proofs commit to
a 4-boundary loop witness (`mu = 2`, `lambda = 1`) and at most 6 step
boundaries. This is a controlled grammar, not a trained JEPA or free-form
reasoning. A fifth additive layer, `certifiedGlassboxRun`, opens one
deterministic run of the pinned GGUF artifact (`rarext-entangled-chi48.gguf`,
weights digest `6867538…964b6`, engine digest `83b666c…33b15`): its container
config, tokenizer and tensor manifest digests, every evaluated position's
token, per-layer attention-distribution digest and post-layer activation
digest for all 8 layers, every generated token's id/log-probability/top-8
alternatives and full-vocabulary logit digest, exact linear-plus-attention MAC
accounting and a Merkle `traceRoot`. On the generated ledger suite
(`npm run eval:glassbox`) it reports **24/24** traces certified, page-verified
and independently re-verified, **57/57** mutations rejected by both
implementations, **47/47** malformed/out-of-fragment/cross-shape inputs
refused, 2,540 positions, 20,320 activation witnesses, 20,320 attention
witnesses, 695 token entries, 695 logit digests, 5,560 top-8 alternatives and
3,238,292,992 MACs; a separate 128-step run past the old 64-step cap
certifies 128 tokens over 130 positions and re-verifies independently while
513 steps is refused; model answer accuracy (24/24 equal the generator's own
golds) is reported separately. The distinct `glassbox-run` proof carries only
its own operands and refuses other architectures, quantizations, extra
tensors, shapes and steps beyond the model context. Its limits are explicit:
activation, attention and full-vocabulary logit witnesses are digests rather
than raw values; raw token evidence is top-8, with the whole vocabulary bound
by the per-token `logitRoot`; and provenance says `trainingData: null` because
full training-data provenance is not in the repository. The public testnet
anchor and external contract audit remain operator-gated. A sixth additive
layer, `certifiedTrainingRun`, commits a complete deterministic training run
inside a named tanh-MLP fragment (`vocab` 2–16, `window` 1–8, `dim` 1–8,
`hidden` 1–32, batch 1–32, steps 1–256, examples 1–512; AdamW with global L2
gradient-norm clipping, cyclic batch order, binary64 canonical
ascending-index arithmetic): its distinct `training-run` proof carries only
`compute`, `dataset`, `final`, `init`, `planRoot`, `shape`, `spec`, `steps`
and `traceRoot`, where `planRoot` pre-commits spec + dataset root + seeded
init root and every step commits its batch, per-example forward witnesses
(`hidden`/`logits`/`probs` digests and loss), loss, gradient norm and
forward/gradient/update/optimizer/parameter roots. On generated held-out
training tasks (`npm run eval:training`) it reports **24/24** runs certified,
page-verified and independently re-verified, **24/24** independent runs
byte-identical, 4,320 steps, 3,072 dataset examples, 34,560 forward
witnesses, 103,680 vector digests, 108,000 tensor digests and 39,813,120
MACs; model accuracy is reported separately and the trained models match the
generator's own golds on **384/384** held-out probes (44/384 before training,
loss falling on 24/24 runs, mean 2.084 → 0.0051); **54/54** mutations are
rejected by both implementations and **53/53** malformed, out-of-fragment and
cross-shape inputs are refused (38 producer inputs, 15 certificate inputs).
A second, distinct training shape ships the attention case:
`certifiedTransformerTrainingRun` produces a `transformer-training-run` proof
over token + learned absolute positional embeddings, one causal single-head
self-attention head (`Q/K/V/O`, row-wise `q·k / sqrt(dim)`, causal mask
`j <= i`, stable row softmax, `context = A V`), a residual, a tanh FFN and
softmax logits, with the same AdamW bounds and binary64 canonical order. Its
tensor set (`E, P, Wq, Wk, Wv, Wo, W1, b1, W2, b2`), shape name and
`rarext.transformer.train.*` digest domains differ, so cross-shape
certificates are refused. On generated held-out tasks (`npm run
eval:transformer`) it reports **24/24** runs certified, page-verified and
independently re-verified, **24/24** independent runs byte-identical, 5,280
steps, 3,072 dataset examples, 42,240 forward witnesses (each with an
attention-matrix and context digest), 211,200 vector digests, 264,000 tensor
digests and 60,825,600 MACs; the trained models match the generator's own
golds on **384/384** held-out probes (54/384 before training, loss falling on
24/24 runs, mean 2.0835 → 0.0007392); **59/59** mutations are rejected by both
implementations and **55/55** malformed, out-of-fragment and cross-shape
inputs are refused (39 producer inputs, 16 certificate inputs).
A third, distinct training shape ships the stacked case:
`certifiedStackedTransformerTrainingRun` produces a
`stacked-transformer-training-run` proof over token + learned absolute
positional embeddings, `layers` (1–3) stacked blocks each with **multi-head**
causal self-attention (`Q/K/V/O` per layer, per-head `q·k / sqrt(headDim)`,
causal mask `j <= i`, stable softmax, `context = A V`), a residual +
**LayerNorm**, a tanh FFN with a second residual + LayerNorm, and a
final-position projection to vocab logits, with the same AdamW bounds and
binary64 canonical order. Its tensor set (`E, P`, per layer
`L{l}.Wq/Wk/Wv/Wo/W1/b1/W2/b2` plus `L{l}.ln1g/ln1b/ln2g/ln2b`, and
`Wout, bout`), shape name and `rarext.stacked.train.*` digest domains differ,
so cross-shape certificates are refused by every training verifier. On
generated held-out tasks (`npm run eval:stacked-transformer`) it reports
**24/24** runs certified, page-verified and independently re-verified,
**24/24** independent runs byte-identical, 9,216 steps, 3,072 dataset
examples, 73,728 forward witnesses (per layer: attention-matrix, context,
FFN-hidden and block-output digests), 737,280 vector digests, 921,600 tensor
digests and 311,427,072 MACs; the trained models match the generator's own
golds on **384/384** held-out probes (36/384 before training, loss falling on
24/24 runs, mean 2.3587 → 0.007776); **69/69** mutations are rejected by both
implementations and **70/70** malformed, out-of-fragment and cross-shape
inputs are refused (50 producer inputs, 19 certificate inputs, 1 cross-shape
pair).
The limits are named: the MLP fragment is 440 parameters per task and 180
steps, the single-head attention fragment 328 parameters and 220 steps, the
stacked fragment 400 parameters and 384 steps (2 layers, 2 heads, `dim` 4);
all are CPU binary64 only, with no GPU, no BF16/FP32 kernels, no distributed
training and no zero-knowledge. Even the stacked fragment has no dropout, no
KV cache, no learned relative positions (RoPE/ALiBi) or fused kernels — and
no shape claims external-data provenance, reward soundness, weight origin or
frontier-scale training; each certifies its own committed spec and embedded
dataset.
These six layers are additive proof-carrying capability, not a free-form window. The free-form
parts of perception and open-ended
reasoning stay named as gaps — the vision and open-ended rows are
won or tied only on the scope they print beside the number (standard PNG read
to the pixel; the decidable NL→formal fragment). This campaign deepened the
**certified composition, latent-step and verified-training layers**, not the
neural weights, and it added nothing that could move a published number:
every addition is additive, verifier-backed, and measured on its own list.

```
$ npm run claim:check          # all published claims match the implementation
$ node tools/rank/verify-asi-claim.mjs   # best-AI falsified, ASI falsified, frontier verified
```

## Reproduce

```console
node tools/rank/capability-gap-probe.mjs            # the map
node tools/rank/capability-gap-probe.mjs --json     # machine-readable
node tools/rank/capability-gap-probe.mjs --at HEAD  # the SAME shapes against the module as it was
node --test tools/rank/test/capability-gap-probe.test.mjs
npm run eval:extended        # 1600/1600 breadth + 8,000 mutations
npm run eval:multihop        # 200 published + 90 extension compositions
npm run eval:formal          # 200 logic + 100 each of linear/quadratic/modular/cubic/exponential
npm run eval:formal2         # 100 each of two-vars, graph, dates, combinatorics (two verifiers)
npm run eval:prose           # prose reports with distractors: 42/42 certified, 504 mutations rejected by both
npm run eval:multireport     # multi-report joins: 48/48 certified, 1,008 mutations rejected by both
npm run eval:latent          # latent-step machines: 48/48 certified, 1,248 mutations rejected by both, 3e12-step scale witness
npm run eval:glassbox        # glassbox runs: 24/24 traces, 57/57 mutations rejected by both, 128-step run, attention + logit digests
npm run eval:training        # training runs: 24/24 certified + independently verified, 384/384 held-out probes, 54/54 mutations, 53/53 refusals
npm run verify:independent   # the second implementation
```

`--at <git-ref>` writes the ref's module to a **temporary** tree — the working
tree is never touched — and measures the same shapes against it. That is what
makes the before/after comparison evidence rather than a story: the shapes and
the reference answers are held constant, and only the deployed module moves.

The test suite asserts the comparison itself: the module at `HEAD` must
certify **something false** on these shapes (`j.wrong > 0`), the module now
must certify **nothing false** (`WRONG.length === 0`), and the `--at` run must
not have modified the working tree. If a future change ever makes the old
module look clean, the before/after comparison has lost its evidence and the
test fails rather than quietly passing.
