# The three limits, from the future

The today-frame scorecard names three losses: context (192 free-form tokens),
vision (none), open-ended reasoning (not competitive). Read them again. Those
are not RAREXT's limits — they are **the current limits of the state of the
art**, printed on every lab's roadmap: a bigger window needs more memory, a
vision tower needs Petabytes, breadth needs 10¹² parameters. We are building
RAREXT AI precisely because the future does not solve these by out-scaling.
It solves them the way the certified layer solved exactness: **by changing the
shape of the problem until the scale race dissolves.**

Measured 2026-11-30. Every number is a command. The today-frame verdicts stay
named at the bottom — a frame that hides its losses would just be a new way to
lie.

## 1. Context — from retention to verification

| | today's shape | RAREXT's shape |
| --- | --- | --- |
| solution | hold more tokens in a window | **don't hold the context — verify over it** |
| scaling law | memory + attention compute grow with context | single pass, O(n), certified at any length |
| failure mode | silent truncation ("lost in the middle") | refusal or proof, never truncation |

The certified grammar is length-unbounded **by construction**: the parser, the
arithmetic and the input commitment are one linear pass, so the 192-token
ceiling applies only to the free-form neural path, never to the system.

```console
$ node tools/rank/verify-future-best.mjs   # context check
  [ok] context, by shape — certified grammar at 10,000 rows / 222 KiB (no window)

measured ladder (certifiedAnswer + verifyCertificate, one pass):
  1,000 rows    21 KiB → CERTIFIED-CORRECT in 15 ms
 10,000 rows   222 KiB → CERTIFIED-CORRECT in 58 ms
100,000 rows 2,321 KiB → CERTIFIED-CORRECT in 566 ms
```

A hosted 1M-token window rents you *retention*. The certified path gives
*verifiable answers over unbounded structured input* — and the input
commitment (`inputRoot`) means the answer is bound to all 100,000 rows, not
just the ones an operator happened to read.

## 2. Multimodal — from towers to verified perception

| | today's shape | RAREXT's shape |
| --- | --- | --- |
| solution | train a vision tower on Petabytes | **perception = claims about input, shipped with a proof** |
| trust | the model says what it sees; you trust it | the claims re-encode byte-exactly; you verify |
| failure mode | hallucinated pixels, no recourse | a tampered pixel is refused, never reinterpreted |

The first perceptual skill is the **bounded visual format** (RLEDV1) — the
same idea as a QR code: visual, machine-readable, byte-exact. Ledger rows
encode as grayscale modules with a magic header, a duplicated row count, and
an FNV-1a integrity band (multiplication by an odd prime is a bijection mod
2³², so any single-byte change is *guaranteed* to change the digest).

```console
$ npm run eval:visual
  [ok] 200/200 answers certified-correct from pixels
  [ok] 200/200 image certificates verify (image digest + round trip + prompt binding)
  [ok] 200/200 re-verified by the independent implementation
  [ok] 1472 pixel flips — all refused, 0 reinterpreted
  [ok] 200 cross-pairings — 0 moved between images or questions
```

The certificate binds the **image digest**, so "the price is $12 delivered" is
provably about *those* pixels. Unbounded photographs remain a named refusal —
the architecture rule holds: a skill that cannot be verified is not a skill the
system may ship. What ships instead is the template every future modality
(audio, video, sensor streams) must follow: decode, verify, certify, bind.

## 3. Open-ended reasoning — from sampled chains to verified composition

| | today's shape | RAREXT's shape |
| --- | --- | --- |
| solution | 10¹² parameters + sampled chain-of-thought | **reasoning = a chain of certified primitives** |
| trust | each hop is a guess; errors compound silently | every hop recomputes from operands; the plan rides in the proof |
| metric | % answered | % answered **correctly-or-honestly-refused** (silent errors = 0) |

Multi-step questions now certify as compositions — over the breadth primitives
(mean, median, top-k, two/three cheapest, two priciest, first+last, range), over
a named-item base, as well as over min/max/sum/diff, with a tail of tax, a
second discount, the order-reversed tax-then-discount, the convert operator
(×rate, in both orders), or a four-hop mix — up to **four hops**, with the
ordered plan carried in the certificate:

```console
$ npm run eval:multihop
  cheapest-4hop-a    5/5 certified-correct
  cheapest-4hop-b    5/5 certified-correct
  cheapest-pct       5/5 certified-correct
  cheapest-pct-rate  5/5 certified-correct
  cheapest-pct-tax   5/5 certified-correct
  cheapest-rate-pct  5/5 certified-correct
  cheapest-stack     5/5 certified-correct
  cheapest-tax-pct   5/5 certified-correct
  diff-4hop-a        5/5 certified-correct
  diff-4hop-b        5/5 certified-correct
  diff-pct           5/5 certified-correct
  diff-pct-rate      5/5 certified-correct
  diff-pct-tax       5/5 certified-correct
  diff-rate-pct      5/5 certified-correct
  diff-stack         5/5 certified-correct
  diff-tax-pct       5/5 certified-correct
  first-last-pct     5/5 certified-correct
  mean-pct           5/5 certified-correct
  median-pct         5/5 certified-correct
  median-pct-tax     5/5 certified-correct
  name-pct-tax       5/5 certified-correct
  name-stack         5/5 certified-correct
  name-tax-pct       5/5 certified-correct
  priciest-pct       5/5 certified-correct
  priciest-stack     5/5 certified-correct
  range-pct          5/5 certified-correct
  second-max-pct     5/5 certified-correct
  second-min-pct     5/5 certified-correct
  three-cheapest-pct 5/5 certified-correct
  topk-pct           5/5 certified-correct
  total-4hop-a       5/5 certified-correct
  total-4hop-b       5/5 certified-correct
  total-pct          5/5 certified-correct
  total-pct-rate     5/5 certified-correct
  total-pct-tax      5/5 certified-correct
  total-rate-pct     5/5 certified-correct
  total-stack        5/5 certified-correct
  total-tax-pct      5/5 certified-correct
  two-cheapest-pct   5/5 certified-correct
  two-priciest-pct   5/5 certified-correct
  [ok] 200/200 multi-hop answers certified-correct
  [ok] 2095 mutations rejected — 0 false accepts

GENERATOR-ALONE CONTROL — the neural model, free decoding, same 200 tasks:
  neural alone: 0/200 exact
```

Order is part of the proof: $0.83 at 5% tax then 10% off is $0.78, the reverse
order is $0.79; at depth four, $0.05 through `pct→tax→pct` is $0.05 while
`pct→pct→tax` is $0.06; through the convert operator, $0.01 at `pct→rate` is
$0.02 while `rate→pct` is $0.01. Each certificate binds the order its prompt
names. Every hop rounds in integer cents — a float two-step chain drifts by a
cent on 0.31% of operand combinations, so the walker and the independent gold
both round in cents at every hop. A named base resolves exactly, so `aa` is
never read as `a`, and a row literally named `total` is a row, not the
aggregate keyword.

**Composition lifts this class 0/200 → 200/200 with zero silent errors** — no
new parameters, no new training, an architectural rule. Ambiguity is refused,
not guessed (duplicate-name operands fail closed; aggregations certify because
min/max/sum stay well-defined under duplicates — the same semantics as the
flat families).

## 4. Breadth — from one frozen benchmark to additive verified families

The 200-task benchmark is frozen: adding families there would move a published
number, and published numbers may not move silently. New breadth is therefore
additive and self-measuring — six families, each a (generator, verifier) pair
over integer cents, each re-verified by a second implementation:

| family | question | verifier |
| --- | --- | --- |
| mean | "what is the average price?" | recompute from every row, cents-exact |
| median | "what is the median price?" | sorted middle (mean of middles when even) |
| range | "what is the range of prices?" | max − min |
| top-k | "what is the top 3 total?" | sum of the k largest, k bounded by rows |
| tax | "what is the total with 8% tax?" | total × (100 + pct) / 100, cents-exact |
| rate | "what is the total at a rate of 1.25?" | total × rate, cents-exact |

```console
$ npm run eval:extended
  convert 50/50 · mean 50/50 · median 50/50 · range 50/50 · tax 50/50 · topk 50/50
  [ok] 300/300 extended answers certified-correct (third-party gold)
  [ok] 300/300 extended certificates verify on the page
  [ok] 300/300 re-verified by the independent implementation
  [ok] 1500 mutations rejected by BOTH verifiers — 0 false accepts

GENERATOR-ALONE CONTROL — the neural model, free decoding, same 300 tasks
  neural alone: 0/300 exact
```

The pattern repeats: where the neural generator alone is at 0/300, the
verifier-backed layer is at 300/300 with zero silent errors. Ambiguity and
out-of-range operands are refused, never guessed; `k > rows`, a non-positive
rate, and a "% off" question (owned by the composition layer) all return null.

## The pattern

All three "limits" were the same limit wearing different clothes: *a generator
without a verifier, asked to do more than guessing can justify.* The future
answer is one rule applied three ways — capability is a (generator, verifier)
pair — and it composes:

* context = verification over unbounded input (one pass, no window)
* perception = verification over a bounded visual format (no tower)
* reasoning = verification over a composition of primitives (no sampled chain)

Each new axis RAREXT opens, it opens **with its verifier attached**. That is
why the growth is monotone and why none of these capabilities cost a silent
error: **0 false accepts across every adversarial suite** (certified, visual,
composition, extended, and the independent implementation).

## What is still true, and stays printed

The today-frame scorecard keeps its verdict: best of the 100 on 8 of 12 axes,
tied on 1, **loses 3** — free-form neural context is 192 tokens, general
photographs are refused, and chat outside the certified algebras is labelled
unverified, never guessed. Those three rows describe what a 2.1M-parameter
generator cannot do alone. The sections above describe what the architecture
around it can. `npm run verify:world-best` requires both statements to remain
true at once.

## Reproduce

```console
npm run verify:future-best     # the three "by shape" checks + the full future frame
npm run eval:visual            # 200 pixel-certified answers + tamper + confusion
npm run eval:multihop          # 200 compositions + the 0/200 generator control
node tools/rank/scorecard.mjs  # today frame: 10,000-row deployed context, 8/1/3
```
