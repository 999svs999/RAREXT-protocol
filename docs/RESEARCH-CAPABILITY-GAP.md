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
  TOTAL          certified 70  refused 30  gap  6  wrong  0  partial 0
```

Same shapes, same reference answers, same routing order — only the deployed
module moved: **39 wrong → 0 wrong**, 38 certified → 70 certified.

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

### The extended (breadth) layer: 16 → 29 families

Thirteen families were added, each answering a shape the probe measured as a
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

The two name families are **ranked**: `name-of-min` / `name-of-max` carry `k`
(1 = cheapest / most expensive), and they **refuse a tie at that rank** — the
k-th price must be held by exactly one row, or the question names two rows and
has no single answer. They answer with a name, never a price:

```
The second cheapest item is beta cap.
```

The family count went from 16 to **29**; the suite from 800 to **1450** tasks.

```
$ npm run eval:extended
  [ok] 1450/1450 extended answers certified-correct (third-party gold)
  [ok] 1450/1450 extended certificates verify on the page
  [ok] 1450/1450 re-verified by the independent implementation
  [ok] 7250 mutations rejected by BOTH verifiers — 0 false accepts
  [ok] extended layer lifts this breadth 0/1450 → 1450/1450 with 0 silent errors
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

### The formal layer: one enumeration certificate, three equation shapes

The linear layer now covers **quadratic** and **modular** integer equations
over a declared interval as well. The certificate **names its shape**
(`kind`), and carries **only that shape's operands**:

| shape | example | operands |
| --- | --- | --- |
| `linear` | `eq: 5x+3=13` | `a`, `b`, `c` |
| `quadratic` | `eq: x^2=16` | `qa`, `qb`, `qc` |
| `modular` | `eq: x mod 5 = 3` | `mod`, `rem` |

A quadratic's coefficients inside a linear proof are a **refusal**, not a
re-read under another shape. The suite's golds are computed by a **different
algorithm** from the page's enumeration — the quadratic formula's discriminant
for quadratics, the arithmetic progression for modular — so an enumeration bug
cannot agree with itself.

```
$ npm run eval:formal
  [ok] 200/200 logic answers certified-correct (table matches the generating AST)
  [ok] 100/100 linear answers certified-correct (interval re-enumerated)
  [ok] 100/100 quadratic answers certified-correct (roots from the discriminant)
  [ok] 100/100 modular answers certified-correct (the arithmetic progression)
  [ok] 11/11 malformed or out-of-bound equations refused
  [ok] 3500 mutations rejected — 0 false accepts
  [ok] formal layer lifts this class 0/200 → 500/500 with 0 silent errors
```

## The map, after the campaign

```console
$ node tools/rank/capability-gap-probe.mjs
CAPABILITY GAP MAP — the DEPLOYED path (apps/web/public/entangled.js), page routing order
106 candidate shapes · certified 70 · refused 30 · gap 6 · wrong 0 · partial 0
```

| domain | certified | refused | gap | wrong |
| --- | --- | --- | --- | --- |
| aggregation | 25 | 0 | 0 | 0 |
| gap | 20 | 4 | 6 | 0 |
| refuse | 0 | 22 | 0 | 0 |
| composition | 15 | 0 | 0 | 0 |
| formal | 10 | 0 | 0 | 0 |
| outside | 0 | 4 | 0 | 0 |
| **total** | **70** | **28** | **6** | **0** |

**Zero wrong, zero partial, zero threw** — and **six gaps that remain**, which
is the point. A map with nothing missing is a brochure.

### Before and after, on the same shapes

| | certified | refused | gap | **wrong** |
| --- | --- | --- | --- | --- |
| module at `HEAD` | 38 | 14 | 15 | **39** |
| module now | 70 | 30 | 6 | **0** |

Same 106 shapes, same independent reference answers, same routing order. The
gaps went from 15 to 6 because the campaign closed nine of them with a
generator and an independent verifier; the wrong answers went from 39 to zero
because every layer now **refuses** a shape it does not own.

### The six gaps that remain

| gap | the answer is known | why it is still a gap |
| --- | --- | --- |
| `gap/mean-of-three-cheapest` | "The average of the three cheapest is $46 delivered." | no family owns the mean of a three-row subset |
| `gap/median-of-three-cheapest` | "The median of the three cheapest is $45 delivered." | no family owns the median of a three-row subset |
| `gap/range-of-two-cheapest` | "The range of the two cheapest is $27 delivered." | no family owns the range of a two-row subset |
| `gap/average-of-two-cheapest-pct` | "The price is $28.35 delivered." | the composition layer does not compose the two-cheapest mean with a pct tail |
| `formal/cubic` | `x in {2}` for `eq: x^3=8` | the equation certificate covers linear, quadratic and modular only |
| `formal/exponential` | `x in {3}` for `eq: 2^x=8` | the equation certificate covers linear, quadratic and modular only |

Each is a **named refusal with a known answer**, not a guess. The cubic and
the exponential are the sharpest examples: the roots are trivially known, and
the system still refuses, because a certificate it cannot re-enumerate is not
a certificate.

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
4. **Gaps must still exist.** The test asserts `GAP.length > 0` — a map with
   nothing missing is not measuring refusals.
5. **The before/after comparison must stay evidence.** The test runs the probe
   against the module at `HEAD` and asserts it still certifies something false
   (`j.wrong > 0`), that the current module certifies nothing false, and that
   the `--at` run did not touch the working tree. If a future change makes the
   old module look clean, the comparison has lost its evidence and the test
   fails rather than quietly passing.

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
✔ the gap map still reports gaps — a map with nothing missing is a brochure
✔ the measured shadow is gone: the two-cheapest sum is not answered by the flat layer
✔ the measured shadow is gone: the three-cheapest sum is not answered by the flat layer
✔ the measured shadow is gone: the two-priciest sum is not answered by the flat layer
✔ the composed and formal surfaces still certify their answers
✔ the named-item questions are answered with NAMES, never with prices
✔ the shapes that were silently wrong are now REFUSED, not answered
✔ the equation shapes the formal layer does not own stay NAMED GAPS
✔ the probe can measure the module at any git ref, without touching the tree
```

## What this does not change

The 12-axis record now stands **9W / 2T / 1L**. The unqualified "best AI in
the world" claim stays **falsified**; ASI stays **falsified**. Free-form context
is the named loss on every surface, and the free-form parts of perception and
open-ended reasoning stay named as gaps — the vision and open-ended rows are
won or tied only on the scope they print beside the number (standard PNG read
to the pixel; the decidable NL→formal fragment). This campaign deepened the
**certified composition layer**, not the neural weights, and it added nothing
that could move a published number: every addition is additive,
verifier-backed, and measured on its own list.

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
npm run eval:extended        # 1450/1450 breadth + 7,250 mutations
npm run eval:multihop        # 200 published + 90 extension compositions
npm run eval:formal          # 200 logic + 100 linear + 100 quadratic + 100 modular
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
