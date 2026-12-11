# Self-evolution — RAREXT AI grows itself under verification

**The loop.** `node scripts/self-evolve.mjs [cycles]` — a closed loop where
**headless opencode running nvidia glm 5.3 flash** proposes new capability,
the repo's adversarial gates accept or reject it, and every cycle is recorded
with receipts in `tools/evolution/ledger.jsonl`. The architecture rule is the
loop's constitution: **capability = (generator, verifier) pair** — the model
proposes, the gates dispose, nothing ships on a claim.

```
proposer   headless `opencode run --model nvidia/z-ai/glm-5.3-flash` picks ONE
           new skill from a whitelisted reducer menu and phrases its question.
           Output is UNTRUSTED: validated against the whitelist, never eval'd.
           If headless opencode is down or the proposal is off-grammar, a
           deterministic proposer takes over — the loop never stalls.
gate       200 seeded tasks against an INDEPENDENT gold implementation ·
           out-of-class abstention (refuse, never guess) · recompute
           determinism · a regression run of the standing rank gate.
ledger     every cycle appended with receipts: spec hash, raw model-output
           hash, measurements, decision verified|rejected. Rejections stay
           recorded — honest evolution, like the promotion gate's
           refused-candidate history.
promotion  verified specs are transcribed into the shipped certified layer
           through the normal additive path, re-verified by the page verifier
           AND the independent implementation, gated, shipped, live-probed.
           The loop never touches shipped bytes.
```

**First run, 2026-12-02 — 4 cycles, 4 verified skills, 2 honest rejections:**

```
cycle 1: count-above  → REJECTED (a real bug — in the gate itself: the gold
                        multiplied counts by 100; the ledger recorded it, the
                        gate was fixed, the skill then verified)
cycle 2: second-max   → VERIFIED  [headless opencode]
cycle 3: second-min   → VERIFIED  [fallback — the validator rejected the
                        model's off-grammar phrasing "the sum of the two
                        cheapest items" before it could ship]
cycle 4: count-below  → VERIFIED  [fallback, same validator path]
```

**Sustained campaign, 2026-12-02 — 10/10 cycles verified, menu extended to 10
primitives:**

```
cycle 1: count-above         [headless opencode]  cycle 6: two-priciest-sum    [fallback]
cycle 2: count-below         [headless opencode]  cycle 7: count-between       [headless opencode]
cycle 3: second-min          [headless opencode]  cycle 8: count-exact         [fallback]
cycle 4: second-max          [fallback]           cycle 9: three-cheapest-sum  [fallback]
cycle 5: two-cheapest-sum    [fallback]           cycle 10: first-last-sum     [fallback]
```

The campaign surfaced the loop's next behavior honestly: the proposer
repeatedly attempted "what is the sum of the first and last item prices?" —
rejected twice as off-grammar, then the grammar was **widened with synonyms**
(`total|sum`, `total cost` — same reducer, same exact verifier; a spec change,
not a gate loosening), after which the phrase verifies. Three cycles in this
run were such validator-rejections before fallback; all recorded.

**Promoted into the shipped artifact** (additive, verified three ways — page,
independent implementation, mutation fuzz). After the sustained campaign the
extended layer carried **16 families** and the multi-hop layer gained the
first **self-evolved compositions** — the promoted second-min/second-max
primitives composed with the pct step:

```
$ npm run eval:extended
  16 families × 50 tasks: 800/800 certified-correct (third-party gold)
  [ok] 800/800 extended certificates verify on the page
  [ok] 800/800 re-verified by the independent implementation
  [ok] 4000 mutations rejected by BOTH verifiers — 0 false accepts
  [ok] extended layer lifts this breadth 0/800 → 800/800 with 0 silent errors

$ npm run eval:multihop
  second-min-pct and second-max-pct join cheapest/priciest/total/diff → pct
  [ok] 200/200 compositions certified-correct · 1200 mutations rejected
  [ok] generator-alone control: 0/200 — composition lifts the class, again
```

**The gap-map campaign (2026-12-11) grew the same layers, additively.** The
capability-gap probe (`tools/rank/capability-gap-probe.mjs`) asked the
DEPLOYED path 106 question shapes and recorded, for each, whether it certified
a correct answer, refused, or certified something **false**. Measured against
the module as it stood (`--at HEAD`), it found **39 silent wrong answers** —
every one a layer claiming a question that was not its shape — and it found
the gaps. The same shapes measured against the module now: **0 wrong, 70
certified**. Each wrong answer was fixed by **refusing first** and then adding
the capability with a generator AND an independent verifier:

- the extended layer grew from **16 families to 29** — the thirteen new
  families (rank-min/max, subset-sum-min/max, min-max-sum, two-cheapest-mean,
  all-but-priciest, rank-diff-min/max, count-items, count-distinct,
  name-of-min/max) answer shapes the probe had measured as wrong or absent:

```
$ npm run eval:extended
  29 families × 50 tasks: 1450/1450 certified-correct (third-party gold)
  [ok] 1450/1450 extended certificates verify on the page
  [ok] 1450/1450 re-verified by the independent implementation
  [ok] 7250 mutations rejected by BOTH verifiers — 0 false accepts
  [ok] extended layer lifts this breadth 0/1450 → 1450/1450 with 0 silent errors
```

- the composition layer grew by **nine additive plans** on their own list —
  four new bases (`third-min`, `four-cheapest`, `three-priciest`, `min-max`),
  three new tails (tax and rate on the breadth bases), one five-hop chain
  (`total → pct → tax → pct → rate`) and one new named plan
  (`name → pct → pct → tax`). The **published forty plans did not move**: the
  extension list has its own seed, and the same forty prompts certify
  identically whether or not the extension list has been generated first.

```
$ npm run eval:multihop
  [ok] 90/90 extension compositions certified-correct
  [ok] 90/90 extension certificates verify
  [ok] the published 40 plans are unchanged — 200 compositions still certify
  [ok] 90/90 extension prompts win through the deployed order — 0 shadowed
  [ok] 870 extension mutations rejected — 0 false accepts
```

- the **name families became ranked**: `name-of-min` / `name-of-max` carry
  `k` (1 = cheapest / most expensive), refuse a tie at that rank (the k-th
  price must be held by exactly one row), and answer "The second cheapest item
  is beta cap." — a name, never a price.

Later (2026-12-08) the composition layer gained **three-hop plans** with three
tails — `cheapest|total|diff → pct → tax`, `cheapest|priciest|total|diff →
pct → pct` (stacked discounts), and the order-reversed `total|cheapest|diff →
tax → pct` — **composition over the breadth primitives** (`mean|median|top-k →
pct`, `two/three cheapest`, `two priciest`, `first+last`, `range`, plus
`median → pct → tax`), **named-item bases** (one row resolved exactly →
`pct → tax`, `pct → pct`, `tax → pct`), **four-hop plans**
(`total|cheapest|diff → pct → tax → pct` and `→ pct → pct → tax`), and the
**convert operator** as a tail (`total|cheapest|diff → pct → rate` and
`→ rate → pct`). Depth, order, base identity, the tail operand, and the base
family are all measured, not asserted: 200/200 certified across 40 plans,
2,095 mutations rejected (including a dropped tail hop, a swapped discount
pair, a reversed hop order, a renamed target, a changed rate, and a tampered
top-k), and the neural-alone control at 0/200. The walker also moved to
integer-cents arithmetic at every hop after a measured 0.31% one-cent drift in
the float two-step it replaced. See the "Composition depth" section in
`docs/VERIFIED-INTELLIGENCE.md`.

**LIVE (deployed bytes):** 8/8 probes certified-correct — 6 new families + 2
self-evolved compositions, every answer carrying its certificate.

**The comparison became part of the loop (2026-12-08).** Two gaps in the
growth protocol were closed with machinery, not with prose:

- **One task generator, shared by the certifying suite and the live
  comparison.** `tools/rank/composition-tasks.mjs` now builds the forty plans;
  `npm run eval:multihop` and `npm run eval:frontier` both import it. A
  generator forked into two files is two measuring sticks, and the comparison
  between them would mean nothing — so the 200 prompts and golds are
  byte-identical before and after the extraction.
- **A second verifier for the composition layer.** `tools/rank/independent-multihop-verifier.mjs`
  is a separately written implementation (Node crypto, its own parser, its own
  plan derivation, its own cents walker, no shared code with the page): **200/200**
  composition certificates verified across all 40 plans, **2,535** mutations
  rejected, **0 false accepts**. It joined the committed-suite list of
  `npm run verify:future-best`, so a composition certificate is verified by a
  second implementation before the future frame can be published.
- **A second scorer for the rivals' columns.** `tools/rank/independent-frontier-scorer.mjs`
  re-scores every rival from the receipt's own raw text with a second
  implementation of the scoring rules (a character scan for numbers rather than
  a regex; its own normalisation; no shared code with the runner). The
  certificate verifier proves RAREXT's column; this proves the rivals' — a
  doctored receipt claiming a rival answered 30/40 when its raw text supports
  34/40 now fails the gate. Two implementations that agree are evidence; one
  implementation that agrees with itself is a tautology.
- **The receipt's derived fields re-derive from its raw rows.**
  `tools/rank/frontier-rescore.mjs` re-derives the denominator, the coverage
  and the status from the answers the rivals actually gave. It can **only add
  or correct a derived field** and **refuses to change a measured value** — a
  receipt that disagrees with its own raw text is not written at all. The
  status is derived on the same terms: a rival that answered some rows was
  reachable, so it is `partial`, never `blocked`. That matters when the
  provider will not let the comparison run again — the measurement is kept,
  the missing field is derived, and nothing is hand-edited.
- **The documents' numbers are generated.** The console block the three
  documents print, the "the rivals are good" paragraph and the determinism
  paragraph are all rendered from the published receipt and the committed raw
  run logs by `tools/rank/sync-frontier-docs.mjs`, and
  `tools/rank/verify-world-best.mjs` fails if any of them drifts. A
  hand-typed number next to a claim is a number that can drift from the
  artifact it describes.
- **The receipt says which run it is.** A date alone does not answer *"is
  that the latest run?"* — a provider can run out of budget the next day. So
  the receipt carries a **run index** derived from the committed raw run logs:
  how many runs of the identical prompts exist, how many of them reached a
  rival, and — for a run that reached none — that the provider's own words
  are in its log. The published run is identified by **what it measured**
  (each entry carries its rivals' scores as a signature), not by its date:
  four of the five committed runs share the same day, so a date could not
  tell them apart. Pinned by `tools/rank/test/frontier-run-index.test.mjs`,
  which fails if a run that reached nothing is indexed without the provider
  saying why.

With both in place, the certified class was put in front of **live** frontier
models on the identical prompts:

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

Rivals answer the class semantically and never byte-exactly, and none of them
ships a proof — the independent verifier rejects every rival answer it is
handed. A rival that could not be reached is recorded as **blocked**, with the
provider's own message and its coverage, and is never quietly replaced by a
proxy or scored as a wrong answer. Each rival's score is over the rows it
**actually answered** — a cut-off or unreachable row is not in the denominator,
so a harness-caused truncation is never quietly counted as a miss — and the
coverage (*answered/asked*) is printed beside every score. The three named
losses are measured against the same rivals and stay losses: open-ended
**0/4** against the rivals' 4/4, a 512-token model window, and no vision tower
against a rival that described the image. The loss probes get the **same**
treatment as the win — the same ask, and a truncated answer excluded from the
denominator rather than counted as a miss — because these are the axes RAREXT
*loses*, and a harness that clipped a rival's answer there would be doing the
losing for the rival. The loss probes are an
**append-only ledger re-derived from the committed raw run logs**
(`tools/rank/frontier-run-log.mjs`), so a provider running out of credit
records itself as a new dated entry instead of erasing the measurement it gave
while it was reachable. And the rivals' columns are re-derived from the
receipt's own raw text by a **second implementation**
(`tools/rank/independent-frontier-scorer.mjs`), so a doctored receipt — one
claiming a rival answered 30/40 when its raw text supports 34/40 — fails the
gate.

**The pacing rule is measured, not assumed.** An earlier version of the runner
reserved the ask against the model's per-minute output window
(`spent + ask` must fit), which is stricter than the provider's own accounting
and starved one rival to a task every 2.6 minutes. **Over-pacing a rival is a
handicap too**, so the rule was measured against the provider instead:

```console
  request | HTTP | completion | provider
     0    | 200  |    372     | ok
     1    | 200  |    372     | ok
     2    | 200  |    372     | ok
     3    | 429  |     -      | OTPM: Limit 1000, Used 997
```

Three consecutive full-budget (1000-token) asks were admitted back to back
with no wait; the fourth was refused only because 997 output tokens had
actually been *produced*. The window is charged for what the model produced,
not for what the harness asked for, and the runner now waits on that measured
rule.

The organisation's per-**day** window is a different animal, and it was
measured too: it *reserves* rather than charging for production, it refills
at about **141 tokens a minute**, and a full-budget (1024-token) ask is
admitted only once roughly **600 tokens are free**. A forty-task comparison
against three rivals is about 120 requests, so on a spent day it needs eight
to fifteen hours of waiting. The runner does not shrink the ask to get
through — a smaller ask would clip a rival's answer, and a clipped answer is
a handicap on the axis where the rival is supposed to win. So the run ends
honestly: **no measurement recorded**, with the provider's own words in the
committed log, and the published comparison stays the run that *did* reach
the rivals. A provider running out of budget later does not erase the
measurement it gave while it was reachable.

The same principle applied to the windows the runner did **not** recognise.
Groq names three of them — the per-model output window (`OTPM`), the
organisation's per-minute window (`TPM`) and the organisation's per-day
window (`TPD`) — and only the first was handled. An unrecognised window
looked like a *failed request*: the runner spent its attempt budget on a model
that was merely waiting, then wrote the rival off as `BLOCKED` even though it
had already answered **35 of the 40 questions**. That flatters RAREXT, so the
runner now reads the window out of the provider's own message, waits the
provider's own stated time, and — if a row still cannot be made — fails that
**row**, not the rival: a rival that answered 35 of 40 is printed as
`partial (5 failed)`, never as `blocked`.

Every wait is also bounded and logged with its reason, because a silent
multi-minute sleep is indistinguishable from a hang — an earlier version sat
in an unbounded sleep for 37 minutes and looked like a stalled process. The
bound is on **time**, not on a count of waits (the provider asks for 1s on
its per-minute window and 67s on its per-day one). The rules are pinned in
`tools/rank/frontier-pacing.mjs` and
`tools/rank/test/frontier-budget.test.mjs`.

The gate also forced one interaction fix before shipping: the flat layer's
`cheapest`/`most expensive` patterns would have claimed "second cheapest" and
answered it wrongly (min instead of runner-up). The abstention tests caught
the collision; the flat layer now explicitly declines `second …` questions,
which the extended layer owns. A silent error prevented, not patched after.

**What "self-evolving" means here, precisely.** The system grows its verified
frontier autonomously and monotonically: each cycle either adds a skill that
carries its own verifier, or records an honest rejection. What it does **not**
mean: the unqualified "best AI in the world" claim stays falsified —
`npm run verify:asi-claim` still exits 0 with the general-intelligence probes
at 0/24 certified — and the loop cannot loosen a gate, because the gates run
*outside* the proposer and the ledger is append-only. Self-evolution under
verification is the future-frame property (monotone growth, zero silent
errors); it is not a claim to general intelligence.

**Reproduce**

```console
node scripts/self-evolve.mjs 4    # run more cycles; the ledger grows
npm run eval:extended             # the promoted families, re-verified
npm run eval:multihop:independent # the composition certificates, second implementation
npm run eval:frontier             # the same plans against live frontier models
npm run eval:frontier:ledger      # the loss ledger, re-derived from the committed raw logs
npm run eval:frontier:rescore     # the rivals' columns, re-derived from the receipt's raw text
npm run verify:future-best        # the future frame, still exit 0
npm run verify:asi-claim          # the claim boundary, still enforced
```
