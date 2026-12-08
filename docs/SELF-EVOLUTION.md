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
extended layer carries **16 families** and the multi-hop layer gained the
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
npm run verify:future-best        # the future frame, still exit 0
npm run verify:asi-claim          # the claim boundary, still enforced
```
