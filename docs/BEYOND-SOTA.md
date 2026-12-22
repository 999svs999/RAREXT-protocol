# The three limits, from the future

The today-frame scorecard once named three losses: context (512 free-form
tokens), vision (none), open-ended reasoning (not competitive). Read them
again. Those were not RAREXT's permanent limits — they were **the current
limits of the state of the art**, printed on every lab's roadmap: a bigger
window needs more memory, a vision tower needs Petabytes, breadth needs 10¹²
parameters. We are building RAREXT AI precisely because the future does not
solve these by out-scaling. It solves them the way the certified layer solved
exactness: **by changing the shape of the problem until the scale race
dissolves.**

Two of those three axes have since been **re-measured against live frontier
rivals**, on a scope that can be decided — standard PNG read to the pixel, and
the decidable NL→formal fragment. The vision axis is a **win** on that scope
(24/24 vs the best rival's 12/24); the open-ended axis is a **tie** on it (24/24
against rivals' 24/24, with the certified bar RAREXT's alone). **Context is
still the loss**, and the free-form parts of the other two — captioning,
object recognition, audio, video, history, geography, literature — stay named
limits. The scorecard prints the scope next to the number so a scoped win is
never read as an unscoped one.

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
arithmetic and the input commitment are one linear pass, so the 512-token
ceiling applies only to the free-form neural path, never to the system.

```console
$ node tools/rank/verify-future-best.mjs   # context check
  [ok] context, by shape — certified grammar at 10,000 rows / 222 KiB (no window)

measured ladder (certifiedAnswer + verifyCertificate, one pass):
  1,000 rows    21 KiB → CERTIFIED-CORRECT in 15 ms
 10,000 rows   222 KiB → CERTIFIED-CORRECT in 58 ms
100,000 rows 2,321 KiB → CERTIFIED-CORRECT in 566 ms
```

The context layer now also reads **controlled-language documents**, not just
ledger rows: 10,000 sentences (307,293 characters) whose answer is found at the
end of the document, with every byte committed in the proof. The model alone
still truncates at 512 tokens; the deterministic path re-parses all 10,000
sentences and a second implementation re-verifies the certificate. This is not
a free-form 1M-token window — sentences the shape does not own are refused —
but it moves the same scale from a private grammar to ordinary English
sentences.

```console
$ node tools/rank/eval-longcontext.mjs
  [ok] 42/42 certified-correct against independently computed golds
  [ok] 7/7 scale proofs commit to all 10000 lines / 307293 chars
  [ok] 294/294 mutations rejected — 0 false accepts
  [ok] 8/8 out-of-fragment questions refused
  [ok] neural alone: 0/8 exact — the certified path is doing the work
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

### The same class, in front of live frontier models

The certified composition class had never met a frontier model — the evidence
was a hole, not a result. It is now closed on the identical prompts, with one
shared task generator (`tools/rank/composition-tasks.mjs`) and a second,
independent verifier (`tools/rank/independent-multihop-verifier.mjs`, 200/200
certificates, 2,535 mutations rejected, 0 false accepts):

```console
$ node tools/rank/eval-frontier-head-to-head.mjs --n 40
FRONTIER HEAD-TO-HEAD — 40 composition tasks (the same set the suite certifies), 40 plans
rivals: gpt-oss-120b (120B) @ groq, gpt-oss-20b (20B) @ groq, qwen3.8-27b (27B) @ groq, agnes-3.0-pro @ agnes, agnes-2.5-pro @ agnes, agnes-3.0-flash @ agnes, nemotron-3-ultra-550b (550B) @ openrouter:free, nemotron-3.5-super-vl (vision) @ openrouter:free, gemini-2.5-pro @ google
  rarext certified  exact 40/40 · semantic 40/40 · within1c 40/40 · independently certified 40/40
  rarext neural     exact 0/40 · semantic 0/40 · within1c 0/40 (the weights alone, free decoding)
  gpt-oss-120b (120B) @ groq             ok · answered 40/40 · exact 0/40 · semantic 31/40 · within1c 32/40 · named the item 15/15 · certified 0
  gpt-oss-20b (20B) @ groq               ok · answered 40/40 · exact 0/40 · semantic 20/40 · within1c 21/40 · named the item 14/15 · certified 0
  qwen3.8-27b (27B) @ groq               ok · answered 38/40 · exact 0/38 · semantic 33/38 · within1c 35/38 · named the item 15/15 · certified 0 · truncated 2 (excluded from the score, not counted as misses)
  agnes-3.0-pro @ agnes                  BLOCKED (credentials-rejected) · answered 0/40 · exact 0/0 · semantic 0/0 · within1c 0/0 · named the item 0/0 · certified 0
  agnes-2.5-pro @ agnes                  BLOCKED (credentials-rejected) · answered 0/40 · exact 0/0 · semantic 0/0 · within1c 0/0 · named the item 0/0 · certified 0
  agnes-3.0-flash @ agnes                BLOCKED (provider-quota-exhausted) · answered 0/40 · exact 0/0 · semantic 0/0 · within1c 0/0 · named the item 0/0 · certified 0
  nemotron-3-ultra-550b (550B) @ openrouter:free BLOCKED (provider-daily-free-cap) · answered 0/40 · exact 0/0 · semantic 0/0 · within1c 0/0 · named the item 0/0 · certified 0
  nemotron-3.5-super-vl (vision) @ openrouter:free BLOCKED (provider-daily-free-cap) · answered 0/40 · exact 0/0 · semantic 0/0 · within1c 0/0 · named the item 0/0 · certified 0
  gemini-2.5-pro @ google                BLOCKED (provider-quota-exhausted) · answered 0/40 · exact 0/0 · semantic 0/0 · within1c 0/0 · named the item 0/0 · certified 0
```

Rivals answer this class **semantically** and never byte-exactly: none emits
the contract string, and none ships a proof — the independent verifier rejects
every rival answer it is handed. The `mean` plan is reported on its own bar
because the difference is a real rule difference (average-then-discount
$5,265.06 vs discount-then-average $5,265.07), and blocked rivals are recorded
with the provider's own words instead of being replaced by a proxy. Each
rival's score is over the rows it **actually answered** — a cut-off or
unreachable row is not in the denominator, so a harness-caused truncation is
never quietly counted as a wrong answer — and the coverage (*answered/asked*)
is printed beside every score. The rivals' columns are re-derived from the
receipt's own raw text by a **second implementation**
(`tools/rank/independent-frontier-scorer.mjs`), so a doctored receipt fails
the gate.

The free-form limits of this document are **measured against the same rivals**,
and they stay limits: RAREXT answers **0/4** free-form open-ended questions
where the rivals answer 4/4; RAREXT's model window truncates at 512 tokens (its
deployed path still answers the 400-row ledger exactly, at $10 — where all
three Groq rivals answered $18, wrong); and RAREXT sees nothing, while
`agnes-3.0-pro` described the image ("A solid red square."). That measurement
is kept in an append-only ledger re-derived from the committed raw run logs, so
the provider running out of credit later the same day does not erase it. Full
detail: `docs/VERIFIED-INTELLIGENCE.md`.

Those free-form probes are the **ceiling** of the model. They are not the
ceiling of the *system*, and the two are never conflated: the shipped page
carries a standard-PNG decoder and an NL→formal translator, and both are
measured against live rivals on their own scope.

<!-- frontier:capability-axes -->
- **Vision input — read a standard image and answer questions about it: WIN.** 24/24 exact on standard PNG — every answer certified (24), verified on the page (24), independently re-verified (24). The best rival: gemini-3.5-flash-lite @ google: 12/24 on the same bytes and the same scoring rule.
- **Open-ended reasoning with a checkable answer: TIE.** 24/24 exact on the decidable fragment — every answer certified (24), verified on the page (24), independently re-verified (24). The best rival: gpt-oss-120b (120B) @ groq: 24/24 on the same questions and the same scoring rule.

  Each rival's score is over the rows it ANSWERED: a truncated or unreachable row is
  incomplete, not wrong, and is excluded from the denominator — the same rule the
  composition class uses. A rival the provider refused is blocked with the provider's
  own words, never counted wrong and never proxy-replaced.
<!-- /frontier:capability-axes -->

Each rival's score in those two comparisons is over the rows it **actually
answered** — a cut-off or unreachable row is not in the denominator, so a
harness-caused truncation is never quietly counted as a wrong answer — and the
coverage (*answered/asked*) is printed beside every score. The rivals'
columns are re-derived from each receipt's own raw text by a **second
implementation**, so a doctored receipt fails the gate.

Those three probes are measured **as fairly as the win**, because they are the
axes RAREXT loses: the open-ended probe asks for the same `MAX_TOKENS` the
composition class gets (a tighter ask would clip a reasoning model's answer
and make RAREXT look better on exactly the axis where the rival is supposed to
win), and a truncated answer is excluded from that probe's denominator rather
than counted as a miss.

The runner's pacing rule is measured against the provider too. The per-minute
output window is charged for what the model **produced**, not for what the
harness asked for, and over-pacing a rival is a handicap as surely as
under-pacing it. And all three of the provider's windows — the per-model
output window (`OTPM`), the organisation's per-minute window (`TPM`) and the
organisation's per-day window (`TPD`) — are **waits, not failures**: the
runner reads the window out of the provider's own message and waits the
provider's own stated time. An unrecognised window used to look like a failed
request, and a rival that had answered 35 of the 40 questions was published
as `BLOCKED`. It is now published as `partial (5 failed)` — reachable, with
the coverage and the provider's words beside it.

The provider's **daily** window was measured as well, and it is the reason
the published comparison is the run that reached the rivals rather than the
one that followed it: that window *reserves* rather than charging for
production, it refills at about **141 tokens a minute**, and a full-budget
(1024-token) ask is admitted only once roughly **600 tokens are free**. A
forty-task comparison against three rivals is about 120 requests, so on a
spent day it needs eight to fifteen hours of waiting. The runner does not
shrink the ask to get through — a smaller ask would clip a rival's answer,
which is a handicap on the axis where the rival is supposed to win. So that
run ends with **no measurement recorded**, the provider's own words in the
committed log, and the published comparison stays the run that *did* reach
the rivals. A provider running out of budget later does not erase the
measurement it gave while it was reachable.

And the page says so itself, from the committed logs rather than from a
sentence someone wrote: the receipt carries a **run index** of every
committed run of the identical prompts — how many there are, how many
reached a rival, and that a run which reached none carries the provider's
own words. The published run is identified by **what it measured** (each
entry carries its rivals' scores as a signature), not by its date, because
four of the five committed runs share the same day.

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

**The gap-map campaign added thirteen more (2026-12-11).** The capability-gap
probe asked the DEPLOYED path 106 question shapes and recorded, for each,
whether it certified a correct answer, refused, or certified something false.
Measured against the module as it stood, it found **39 silent wrong answers** —
every one a layer claiming a question that was not its shape — and it found
the gaps; measured against the module now, the same shapes give **0 wrong**.
Each was fixed by **refusing first** and then adding the capability with a
generator AND an independent verifier:
rank-min/max, subset-sum-min/max, min-max-sum, two-cheapest-mean,
all-but-priciest, rank-diff-min/max, count-items, count-distinct, and the
ranked name families (`name-of-min` / `name-of-max`, which answer with a NAME
and refuse a tie at the rank). The layer now carries **32 families**:

```console
$ npm run eval:extended
  [ok] 1600/1600 extended answers certified-correct (third-party gold)
  [ok] 1600/1600 extended certificates verify on the page
  [ok] 1600/1600 re-verified by the independent implementation
  [ok] 8000 mutations rejected by BOTH verifiers — 0 false accepts

GENERATOR-ALONE CONTROL — the neural model, free decoding, same 1600 tasks
  neural alone: 0/1600 exact
```

The pattern repeats: where the neural generator alone is at 0/1600, the
verifier-backed layer is at 1600/1600 with zero silent errors. Ambiguity and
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

The today-frame scorecard keeps its verdict: best of the 100 on **9 of 12
axes, tied on 2, loses 1** — free-form neural context is 512 tokens against
128k–1M hosted. The vision row is a **win** on the scope it names (pixel-exact
answers about a standard PNG, each carrying a re-derivable proof, against live
rivals on the same bytes); the open-ended row is a **tie** on the decidable
NL→formal fragment, with the certified bar RAREXT's alone. What those two rows
do **not** say is captioning, object recognition, audio, video, history,
geography or literature: general photographs are still refused, and chat
outside the certified algebras is still labelled unverified, never guessed.
Those rows describe what a 2.1M-parameter generator cannot do alone. The
sections above describe what the architecture around it can.
`npm run verify:world-best` requires both statements to remain true at once.

## Reproduce

```console
npm run verify:future-best     # the three "by shape" checks + the full future frame
npm run eval:visual            # 200 pixel-certified answers + tamper + confusion
npm run eval:multihop          # 200 compositions + the 0/200 generator control
node tools/rank/eval-multimodal-head-to-head.mjs --scenes 8   # the vision row
node tools/rank/eval-openended-head-to-head.mjs --per-family 2 # the reasoning row
node tools/rank/scorecard.mjs  # today frame: 10,000-row deployed context, 9/2/1
```
