# The next architecture — what measurement says so far

`docs/AI-CONTEXT-EXTENSION.md` ended by naming what winning the context axis
would actually take: a different memory law — retrieval capacity beyond d² and
exact aggregation registers. This document is the first measured work on that
design, in `tools/next-arch/register_experiment.py` with receipts in
`tools/next-arch/register-receipt.json` (seed 4242). Nothing here is shipped
or claimed as a model; it is the design evidence the next model will be built
on — the same way `bell_demo.py` measured what entanglement can and cannot do
before the rebuild existed.

## A. The capacity wall, measured

One linear-attention state `S = Σ kᵢvᵢᵀ` acting as an associative store:
store n (name → price) pairs, query with the *exact* stored key (the best
case — learned keys cannot beat it), ask whether the price vocabulary argmax
recovers the right row:

| store n | d=128 state | exact | d=512 state | exact |
| --- | --- | --- | --- | --- |
| 32 | 4,096 floats | 100% | 16,384 floats | 100% |
| 128 | 4,096 | 98.4% | 16,384 | 100% |
| 512 | 4,096 | 32.2% | 16,384 | 96.3% |
| 2,048 | 4,096 | 2.3% | 16,384 | 20.2% |
| 8,192 | 4,096 | 0.16% | 16,384 | 0.68% |

The collapse is not a tuning problem: a fixed d² state holds roughly d²
confident associations and interference grows with the store. 10k-row lookup
needs either a much larger key space, structured keys (the scorecard probe's
`-item N` names are sequential integers — a counter-based key, not a hash), or
an external addressable memory. Three designs, all now quantified.

## B. Exact aggregation: three designs, one law

Can a learned system maintain exact running min/max over the ledger grammar
at depths the deployed transformer cannot see at all? Three architectures,
composed over held-out streams (5 trials per depth; any single wrong update
poisons every later answer):

1. **Soft regression** — the network emits the 8 digits of the new extremes
   each row: **0/5 exact at every depth.** A soft map needs per-update
   perfection, and 0.999^10000 ≈ 0.
2. **Decision + exact select** — the network makes one *decision* per
   register (does the new price take the extreme?), and the mutation is an
   exact copy the harness performs. At 99.3% decision accuracy: **5/5 at 10
   rows, 3/5 at 100, 0/5 at 1000+.**
3. **Decision + exact select with digit-difference features** — the signed
   digit-wise differences make comparison nearly separable. At 99.6%: **5/5
   at 10 rows, 3/5 at 100, 0/5 at 1000+.**

The three runs measure one law:

> Exactness at depth D requires per-decision accuracy ≥ 1 − 1/D.

At 10,000 rows that is 99.99% — a bar gradient descent does not hand you, no
matter how clean the features. (For scale: the trained 2.1M transformer's
decision-equivalent accuracy on its *own* in-window tasks is what the floors
already gate.)

## The conclusion the measurements force

Unbounded-depth exactness cannot be bought with per-step neural accuracy. It
is bought by making the state mutation **verifiable**. A min/max comparison is
checkable in O(1); a lookup is checkable by recomputation; a register write is
checkable by its own invariant. The architecture that wins the axis is:

- **neural proposals** (where the model is good: parsing, disambiguation,
  generalization), feeding
- **verified exact primitives** (registers, addressed memory — the deployed
  exact tool's logic, promoted from an external tool into the model's own
  state), gated by
- **a verifier at the mutation boundary** — an incorrect proposal is caught
  where it happens, not after 10k rows of silent drift.

That is the deployed system's proof-carrying thesis, extended inward: not just
"the answer carries a proof" but "each state transition carries one." The
context axis stops being a window-size comparison and becomes a correctness-at-
depth comparison, where this design wins at any D and a hosted transformer
must quote its window.

## Step 1, executed: verifier-in-the-loop registers (2026-12-03)

`tools/next-arch/verifier_register.py` (receipts in
`verifier-receipt.json`) runs the same decision network three ways over
held-out streams (5 trials per depth):

| depth | plain | invariant-only verifier | full-check verifier |
| --- | --- | --- | --- |
| 10 | 5/5 | 5/5 | 5/5 |
| 100 | 3/5 | 3/5 | **5/5** |
| 1,000 | 0/5 | 1/5 | **5/5** |
| 10,000 | 0/5 | 0/5 | **5/5** |

The prediction held: with the verifier at the mutation boundary the registers
compose to the scorecard's 10,000-row probe depth exactly, at any depth, with
a decision network that is only 99.67% accurate. The table also measures the
boundary of the weaker design:

- the **invariant-only** check (monotonicity — the comparison is not
  recomputed) catches the dominant error class, 156 false-takes vs 25
  false-keeps in 55,530 min-decisions (86%), and extends composition to
  ~1,000 rows — but a wrong KEEP is information-theoretically invisible to
  the register alone (the price is gone), so 10k stays out of reach;
- the **full check** recomputes the O(1) comparison that is in hand at
  mutation time anyway, and is exact at every depth — for these primitives
  the verified primitive subsumes the learned decision, which is precisely
  the point: the learned layer belongs where it adds capability (parsing,
  routing, generalization), not where it must be perfect.

## Step 2, executed: the lookup memory, sized (2026-12-04)

`tools/next-arch/lookup_memory.py` (receipts in `lookup-receipt.json`)
measures exact retrieval of n (name → price) associations from one d×v state
for three key families, including the counter keys the scorecard probe's
`-item N` grammar suggests:

| d | n | random | binary ±1 | decimal one-hot |
| --- | --- | --- | --- | --- |
| 64 | 100 | 91.0% | 11.0% | 3.0% |
| 256 | 1,000 | 26.6% | 0.3% | 0.2% |
| 1,024 | 10,000 | 1.7% | 0.03% | 0.04% |
| 4,096 | 10,000 | 26.4% | 0.02% | 0.0% |
| **16,384** | **10,000** | **98.6%** | 0.01% | 0.05% |

The measured rule is the orthogonality bound, and it is not escapable by key
structure: **exact retrieval needs n near-orthogonal keys, so n ≤ d.** The
surprise is that structured keys are strictly *worse* — a counter's hamming-1
neighbors are themselves stored (`item 4230` sits next to `item 4231`), so
binary keys collide by construction; decimal digits collide worse.

The sizing rule for the new architecture follows: 10k-row lookup does not fit
any compressed state at practical d — the lookup memory **is an addressable
key-value table** (capacity = memory size, O(1) exact addressing), not a
compressed state. Combined with step 1: the grammar's two needs split into
(a) verified exact registers and (b) an addressable memory, both exact by
construction, with the neural layer doing what it is good at.

## Step 3, executed: the neural router, measured (2026-12-04)

`tools/next-arch/router_prefill.py` (receipts in `router-receipt.json`) trains
a 4096→64→64→6 MLP on hashed character trigrams over generated prompts from
the published grammar, then splits the evaluation two ways:

- **same templates**, held-out seed: **98.8%** (593/600). This is the number a
  router demo would quote, and it is not the honest one.
- **unseen paraphrase templates**: **65.2%** (391/600). Two templates per
  family trained, the remaining one or two held out. The published suite has
  exactly one fixed suffix per family, so suffix memorization scores near
  perfect and generalizes to nothing.

The failure is concentrated where the grammar is symmetric: the held-out
`cheapest` paraphrases fall to 38/92 and `priciest` to 20/108, because "which
is cheapest / least expensive / lowest price / costs the least" and the max
counterparts are lexically close and the router has seen only one pole's
wording. `lookup` (87/117), `diff` (95/106), `total` (77/84) and `pct`
(74/93) hold up better.

The end-to-end reading is deliberately stark: a correct route executes an
exact primitive, a wrong route is simply wrong — no register verifier can
recover a wrong operation. On this split the routed system lands at **65.2%**
versus the deployed model's **110/200 = 55.0%** on the published suite. The
gain is real but small, and it comes only when the router is right on
phrasings it has never seen. That makes paraphrase coverage — not classifier
capacity — the binding constraint, and it is the same lesson as the capacity
wall: the learned layer belongs where it can be verified or where errors are
recoverable, not as an unverified single point of failure.

Consequence for the design: the router either trains on a much broader
paraphrase distribution (pairing min/max paraphrases contrastively so the
poles cannot collapse), or it routes only to a grammar the prompt provably
matches and asks for clarification otherwise. "Cheapest" and "priciest" must
never share an unverified decision boundary.

### Calibration check: confidence cannot be the abstain gate (2026-12-04)

`tools/next-arch/router_calibration.py` (receipts in
`router-calibration-receipt.json`) trains the same router on the same split
and asks whether a confidence threshold can separate right routes from wrong
ones. It cannot do so usefully:

| threshold | coverage | accuracy on covered | wrong routes kept |
| --- | --- | --- | --- |
| 0.50 | 92.5% | 67.6% | 180 |
| 0.80 | 59.2% | 78.9% | 75 |
| 0.90 | 44.0% | 82.6% | 46 |
| 0.99 | 10.8% | 89.2% | 7 |
| 0.999 | 1.5% | 88.9% | 1 |

The 142 min/max misroutes are not uncertain: mean confidence **0.748**, max
**0.999**. On out-of-grammar prompts the router routes *everything* at 0.50
(100%), still 50% at 0.90, and only reaches 0% at 0.99 — the same threshold
that leaves 10.8% coverage and seven wrong routes. There is no operating point
that is both useful and safe.

The design consequence is stronger than "tune the threshold": the abstain
path must be an **explicit grammar/lexicon check** (the prompt must prove its
family before a route is taken), not a learned confidence. Confidence is a
useful ranking signal, not a safety certificate. This is the same lesson as
the composition law and the verifier result: the learned layer belongs behind
a check that can actually reject an error.

### The grammar gate: safety by abstention (2026-12-04)

`tools/next-arch/grammar_gate.py` (receipts in `grammar-gate-receipt.json`)
implements that check: 16 question patterns across the six families, routing
only when exactly one family matches, abstaining otherwise.

| set | routed | accuracy on routed | false accepts |
| --- | --- | --- | --- |
| published-grammar holdout (600) | 600/600 | 100% | 0 |
| published phrasings (6) | 6/6 | 100% | 0 |
| out-of-grammar (16) | 0/16 | — | **0** |
| unseen paraphrases (28) | 0/28 | — | **0** |

The trade is explicit and inverted relative to confidence: the gate has no
confident wrong routes by construction, but its coverage *is* its lexicon.
Unseen phrasings abstain (0/28 routed), so the system asks rather than
guesses. On the known grammar it is exact because the primitives are exact.

This is the verifier pattern applied to routing: the learned layer proposes,
an explicit check disposes. Expanding coverage is then a data/lexicon task
(write the paraphrase, or learn it and prove it against the grammar), not a
confidence threshold to tune. A routed task is exact; an abstained task is a
clarification, not an error.

### Gate v2: category patterns, coverage without false accepts (2026-12-04)

`tools/next-arch/grammar_gate_v2.py` (`grammar-gate-v2-receipt.json`) replaces
the exact-phrase list with category patterns — budget/premium, gap/between,
add up/altogether, take N% off, sticker price — so a wording can match without
being enumerated. It keeps the exactly-one-match rule (a multi-family match
abstains).

| set | routed | accuracy on routed | wrong |
| --- | --- | --- | --- |
| published-grammar holdout (600) | 600/600 | 100% | 0 |
| published phrasings (6) | 6/6 | 100% | 0 |
| out-of-grammar (16) | 0/16 | — | **0** |
| the 28 previously-abstained paraphrases | 28/28 | 100% | **0** |
| fresh unseen paraphrases (10) | 10/10 | 100% | **0** |

Coverage went from 0/28 to 28/28 on the set the first gate abstained on,
with false accepts still zero, and the fresh set (written after the
patterns) also routes correctly. The first attempt at v2 is instructive:
including a bare `cheaper` cue in the cheapest family made "how much
cheaper is X than Y?" match both cheapest and diff, so the gate abstained
and published coverage fell to 494/600. Removing the ambiguous cue restored
600/600 — the exactly-one-match rule converts a sloppy lexicon into
abstentions rather than wrong routes.

The honest limit stays: the gate is only as broad as its patterns. But the
measured result is that a category lexicon generalizes to unseen phrasings
without buying false accepts, which is exactly the property confidence did
not have.

## Step 5, first result: features, not capacity (2026-12-04)

The trigram router failed on unseen min/max phrasing because character
trigrams encode the suffix wording and overfit the two templates seen per
family. `tools/next-arch/router_words.py` (receipts in
`router-words-receipt.json`) keeps the same data, split, MLP, and optimizer
and changes only the feature map: hashed word unigrams + adjacent bigrams,
plus reserved indicators for direction words (least/lowest/cheapest/min vs
most/highest/priciest/max, expensive, cost, discount, off, total,
difference).

| feature | ID (same templates) | template holdout | cheapest | priciest | lookup | diff | total | pct |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| char trigrams | 98.8% | 65.2% | 38/92 | 20/108 | 87/117 | 95/106 | 77/84 | 74/93 |
| word uni+bigrams | 99.5% | **71.5%** | **85/92** | **49/108** | 62/117 | 82/106 | 69/84 | 82/93 |

The min/max poles move the way the hypothesis predicted: word features nearly
fix `cheapest` (38→85) and more than double `priciest` (20→49). The overall
holdout gains 6.3 points. But the gain is a **trade, not a free win**:
word features give back `lookup` (87→62), `diff` (95→82), and `total` (77→69),
because those questions turn on the row content more than the direction word.

The reading is a design constraint, not a leaderboard: no single feature map
dominates, and the poles remain the hardest. Since routing errors are
unrecoverable (a wrong primitive is simply wrong), the safe composition is
the grammar gate (which disposes) over a router that proposes, with features
chosen per family or a two-stage direction/content split — not one
monolithic classifier. `priciest` at 49/108 also shows the asymmetry: the
"most/highest" pole generalizes worse than the "least/lowest" pole and needs
its own contrastive examples.

### The decomposition does not compose (negative result)

The obvious follow-up — a direction head (min/max/none) on word features plus
a content head (lookup/diff/total/pct) on trigrams — was measured in
`tools/next-arch/router_two_head.py` (`router-two-head-receipt.json`). It is
**worse than either single map**:

| router | holdout | cheapest | priciest | lookup | diff | total | pct |
| --- | --- | --- | --- | --- | --- | --- | --- |
| char trigrams | 65.2% | 38/92 | 20/108 | 87/117 | 95/106 | 77/84 | 74/93 |
| word uni+bigrams | **71.5%** | 85/92 | 49/108 | 62/117 | 82/106 | 69/84 | 82/93 |
| two-head | 58.5% | 14/92 | 27/108 | 86/117 | 85/106 | 66/84 | 73/93 |

The 3-class direction head collapses toward `none` on unseen pole phrasing
(cheapest 14/92), so min/max questions fall through to the content head and
are misrouted. Splitting the problem reduced the training signal that made
the direct 6-way word classifier work. The honest conclusion: the single
word-feature map is the best measured router, the poles still need dedicated
contrastive data, and "decompose it" is not a free improvement. Any
composition must be measured against the single map, not assumed better.

### Contrastive pole data solves the poles — and starves the rest (2026-12-04)

`tools/next-arch/router_contrastive.py` (`router-contrastive-receipt.json`)
adds 900 contrastive pole examples: the same rows asked with a min-direction
word and a max-direction word, over a fixed direction vocabulary
(cheapest/least expensive/lowest price/budget/cheapest of the bunch vs
most expensive/priciest/highest price/premium/most expensive of them all).
Only the direction wording changes inside a pair, so the model can learn the
lexical opposition instead of a template. Same MLP, seed, and holdout as the
word single map.

| router | holdout | cheapest | priciest | lookup | diff | total | pct |
| --- | --- | --- | --- | --- | --- | --- | --- |
| char trigrams | 65.2% | 38/92 | 20/108 | 87/117 | 95/106 | 77/84 | 74/93 |
| word uni+bigrams | 71.5% | 85/92 | 49/108 | 62/117 | 82/106 | 69/84 | 82/93 |
| word + contrastive poles (added) | 62.5% | **92/92** | **108/108** | 18/117 | 97/106 | 45/84 | 15/93 |
| word + contrastive poles (balanced) | **78.8%** | 91/92 | 105/108 | 20/117 | 103/106 | 66/84 | 88/93 |
| union word+trigram (balanced) | **88.0%** | 92/92 | 96/108 | 67/117 | 105/106 | 83/84 | 85/93 |

The poles go to **100%** — both of them, on unseen templates. That settles
the question the earlier runs left open: the pole gap was **missing direction
data, not classifier capacity**. But adding 900 pole rows to a 900-row base
doubles the pole share of every batch, and the other four families collapse
(lookup 62→18, total 69→45, pct 82→15). The overall holdout drops to 62.5%.

So the lever is real but must not be spent as raw extra mass. The balanced
variant (`router_contrastive_balanced.py`,
`router-contrastive-balanced-receipt.json`) keeps the training set at 900 rows
and the pole share constant, and only **swaps** the base pole rows for
contrastive pairs, so the poles see direction diversity without extra batch
mass. That is the best measured router so far: **78.8%** on the unseen-template
holdout (was 71.5%), poles at 91/92 and 105/108, and diff/pct fully recovered
(103/106, 88/93). The one remaining casualty is `lookup` (20/117): that family
wants row content, which word features discard, and it is exactly the family
where char trigrams win (87/117).

The measured composition is therefore per-family, and it is not hypothetical:
- **poles** → balanced contrastive word map (or the grammar gate, 100%/0 FA);
- **lookup** → char trigrams (87/117) or the exact addressable lookup;
- **diff/pct** → balanced contrastive word map (103/106, 88/93);
- **total** → either map is comparable (66–77/84).

A single map still does not win every family, but the balanced pole result
shows the earlier "trade" was mostly a sampling artifact, not an information
limit. Any final router must be assembled per family and measured against
these numbers.

### The union map recovers both strengths (2026-12-04)

The per-family strengths cannot be selected at inference time without already
knowing the family, so `tools/next-arch/router_union.py`
(`router-union-receipt.json`) concatenates the two feature maps — hashed word
unigrams+bigrams with the direction indicators (4096) and hashed character
trigrams (4096) — into one 8192-dim vector, and trains the same MLP on the
same balanced pole set and holdout.

| router | holdout | cheapest | priciest | lookup | diff | total | pct |
| --- | --- | --- | --- | --- | --- | --- | --- |
| char trigrams | 65.2% | 38/92 | 20/108 | 87/117 | 95/106 | 77/84 | 74/93 |
| word uni+bigrams | 71.5% | 85/92 | 49/108 | 62/117 | 82/106 | 69/84 | 82/93 |
| balanced word map | 78.8% | 91/92 | 105/108 | 20/117 | 103/106 | 66/84 | 88/93 |
| **union word+trigram** | **88.0%** | **92/92** | 96/108 | 67/117 | 105/106 | **83/84** | 85/93 |

The union beats every single map on the holdout and recovers `lookup` from
20/117 to 67/117 while holding the poles at 92/92 and 96/108 and `total` at
83/84. That resolves the per-family question measured in the previous section:
the trade was a **feature-map limitation, not an information limit** — one
classifier over the concatenated map gets most of each map's strength at once,
without knowing the family in advance. (`priciest` is the one small give-back,
96/108 vs 105/108 for the balanced word map, and `lookup` at 67% is still
below the trigram map's 87%, so a gate or a lookup-specific primitive remains
the right tool for exact lookups.)

The measured progression across step 5 is now: prefix-router 65.2% → word
71.5% → balanced contrastive 78.8% → union 88.0%, each change isolated and
re-measured on the same 600-item unseen-template holdout. The union map is the
best measured router and the natural base for the composed inference path.

A class-weighted union (`router_union_class_weighted.py`,
`router-union-class-weighted-receipt.json`, weighted cross-entropy from
inverse training frequency) moved the holdout only 88.0% → **88.2%** and
lookup 67 → 68/117. The class prior is real but not the lever: the remaining
lookup gap is a feature-ceiling issue (the union's word half dilutes the
trigram signal on lookup phrasing), so an exact lookup primitive or a gate is
the right tool rather than more loss shaping.

### The composed path: gate → exact primitive → independent verifier (2026-12-04)

`tools/next-arch/composed_path.py` (`composed-path-receipt.json`) is the first
end-to-end composition of the verified pieces: parse the ledger rows, route the
family with the grammar gate (abstaining when no single family matches),
execute the family's exact primitive in the published suite's gold format, and
re-derive the arithmetic with a separately written verifier, refusing on
disagreement.

Measured on 600 fresh unseen-template prompts in the published-suite row shapes:

| metric | result |
| --- | --- |
| routed / abstained | 600 / 0 |
| exact (route + execute + verify agree) | **600/600** |
| route-wrong | 0 |
| execute-fail | 0 |
| verify-mismatch | 0 |
| out-of-grammar false accepts | **0/16** |

The first pass of this tool is itself informative. Run over the *router*
holdout — which randomizes row counts for every family — it failed 100/600:
`pct` questions over three priced rows and `diff` questions with names that are
substrings of others ("tee" inside "cool tee") have no single gold. That is a
scope finding about the primitives, not a routing failure: the primitives are
defined on the suite's row shapes (lookup/pct one row, diff two, cheapest/
priciest 2-4, total 2-3), so the composed path is measured there, with
longest-name-first extraction. Within its real grammar it is exactly 600/600
with zero false accepts — the verifier pattern applied to the whole answer
path, not just the router.

## What is next (in order)

4. ~~Take the union map forward with a lookup-specific cue or route lookup to
   the trigram map / exact lookup~~ — **measured 2026-12-04: both compositions
   lose to the single union map (87.2% / 86.3% vs 88.0%); the lookup gap is an
   information limit of the feature maps, and lookup belongs to the exact
   certified primitive. Closed.**
5. ~~Score the composed path on the scorecard probes~~ — **strengthened
   2026-12-04: 15/15 exact across five independent 10k-row ledgers
   (median 246 ms), every answer independently verified.**

## Step 6 is already shipped — and enforced (verified 2026-12-04)

The planned step "wire the grammar gate in front of the deployed model so an
out-of-grammar or ambiguous prompt abstains" turned out to be satisfied by the
certified-answer architecture itself, and verified rather than re-implemented:

- `certifiedAnswer(prompt)` returns **null** when it cannot prove an answer —
  the abstention mechanism is the refuse path, not a bolt-on gate. Measured on
  the deployed module: five out-of-grammar prompts ("what is the weather in
  paris today?", "who wrote the declaration of independence?", "which item is
  the best?", "how many items are there?", "what is the cheapest and most
  expensive item?") all abstain; the in-grammar prompt certifies
  ("The price is $42 delivered.").
- The property is **enforced**, not just observed: `verify-asi-claim.mjs`
  certifies coverage of 24 general probes and fails if any of them receives a
  certified guess — its standing receipt is "0/24 certified (the other 24
  refused, never guessed)". The neural model's unverified text is labeled as
  such and never shipped as certified.

So the composed system's contract on the deployed page is exactly the
verifier pattern this document has been building: in-grammar prompts get
proof-carrying exact answers; out-of-grammar prompts get a refusal, never a
confident wrong primitive; the neural generator's text is never mistaken for
a certified answer. What remains open is the *learned* router for phrasings
the certified grammar does not cover (step 4) and pushing the exact
primitives to the scorecard's largest probes (step 5).

## Step 5 strengthened: 15/15 across seeds (2026-12-04)

The single-seed 3/3 could have been luck.
`tools/next-arch/composed_scorecard_seeds.py`
(`composed-scorecard-seeds-receipt.json`) repeats the probe across five
independent 10,000-row ledgers — fresh names, fresh prices, three probes per
seed (10k-row cheapest, 10k-row priciest, 10k-key lookup of the middle item):

```
seed 4253: cheapest=$5     priciest=$9999 lookup=$5608 — 3/3 exact
seed 4254: cheapest=$6     priciest=$9998 lookup=$6292 — 3/3 exact
seed 4255: cheapest=$6     priciest=$9998 lookup=$2286 — 3/3 exact
seed 4256: cheapest=$8     priciest=$9999 lookup=$4125 — 3/3 exact
seed 4257: cheapest=$6     priciest=$9999 lookup=$5245 — 3/3 exact
composed exact 15/15 across 5 seeds · median 246.2 ms · max 485.4 ms
```

Every answer independently verified. The composed path's exactness does not
depend on the ledger's contents.

### The two layers, measured on the published suite (2026-12-05)

`tools/next-arch/composed_suite_cover.py`
(`composed-suite-cover-receipt.json`) runs both layers over the same 200-item
published suite, so the claim is reproducible rather than asserted:

| layer | what it is | score |
| --- | --- | --- |
| neural-alone | the deployed 2.1M model, on its own | **110/200** |
| gate → exact primitive → verifier | the composed path, independently verified | **200/200** |

The gate routes all 200 (none are out-of-grammar), and the composed path
certifies every one of them, rescuing all **90** the model misses — exactly
the near-miss arithmetic items v12's census showed the model can't generalize.
Each answer is verified by a separately written re-derivation.

The honest split: the **published capability row stays 110/200** — that is
what a 2.1M transformer actually learned, and inflating it to 200 would be
dishonest. The **usable number for the deployed system is the composed
layer**: a routed ledger question is answered exactly and certified, so the
system is correct on the whole supported grammar, not just on the model's
110. This is the verifier pattern applied to the shipped product — the model
proposes, the exact path disposes.

## Step 4's lookup branch closed: neither composition beats the union map (2026-12-04)

The union map's one remaining gap is `lookup` (67/117 vs the trigram map's
87/117). Both documented fixes were measured
(`tools/next-arch/router_lookup_stage.py`,
`router-lookup-stage-receipt.json`) on the same training set and 600-item
holdout:

| router | holdout | lookup | cheapest | priciest | diff | total | pct |
| --- | --- | --- | --- | --- | --- | --- | --- |
| union (baseline) | **88.0%** | 67/117 | 92/92 | 96/108 | 105/106 | 83/84 | 85/93 |
| union + lookup cue | 87.2% | 70/117 | 92/92 | **108/108** | 86/106 | 79/84 | 88/93 |
| two-stage (detector → union) | 86.3% | 67/117 | 91/92 | 92/108 | 100/106 | 83/84 | 85/93 |

The cue lifts lookup by three and drives the poles to 100% — but gives back
19 items of `diff`. The two-stage is honest now (the union model re-seeded to
match the baseline init exactly, removing a retrain-variance confound in the
first run), and it exposes the real problem: the trigram lookup detector fires
on only **12/600** holdout prompts, one of them a true lookup — it does not
isolate lookup on unseen templates, so almost everything falls through to the
union map unchanged.

The measured conclusion: the lookup gap is an information limit of these
feature maps, not a composition problem. The union map at **88.0%** stands as
the best measured router, and `lookup` belongs to the exact certified lookup
primitive — which already answers that family perfectly in the deployed path.
Chasing the remaining ~20 lookup items with more feature engineering has
negative expected value against the single map; the frontier is elsewhere
(more contrastive direction data, or an updated window).

## The composed path reaches where the window cannot (2026-12-04)

`tools/next-arch/composed_scorecard.py` (`composed-scorecard-receipt.json`)
runs the composed path on the scorecard's own deployed-path probes — a
10,000-row ledger, which is 157,848 characters. The deployed 2.1M model was a
192-token window (~768 characters) when this was measured, so these probes were
**206× over** its limit: it cannot ingest the input, and its score there is a
hard zero, not a tuning problem. (The artifact was promoted to a 512-token
window on 2026-12-04 — the probes are still ~77× over it, and the score there
is still a hard zero.)

| probe | answer | exact | verified | time |
| --- | --- | --- | --- | --- |
| 10,000-row cheapest | `$5` | yes | yes | 466 ms |
| 10,000-row priciest | `$9999` | yes | yes | 467 ms |
| 10,000-key lookup (`item5000`) | `$5608` | yes | yes | 980 ms |

3/3 exact, each verified by the independent re-derivation. The point is not
that a neural model learned 10k-row aggregation — it did not, and this
receipt makes no such claim. It is that the next architecture reaches where
the window cannot because the operation is explicit: retrieval and registers
are exact in bounded time, independent of sequence length. That is the honest
answer to the context axis for this grammar — not a bigger window, but an
architecture that does not need one for exact operations.
