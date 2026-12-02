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

**Promoted into the shipped artifact** (additive, verified three ways — page,
independent implementation, mutation fuzz):

```
$ npm run eval:extended
  count-above 50/50 · count-below 50/50 · second-max 50/50 · second-min 50/50
  [ok] 500/500 extended answers certified-correct (third-party gold)
  [ok] 500/500 extended certificates verify on the page
  [ok] 500/500 re-verified by the independent implementation
  [ok] 2500 mutations rejected by BOTH verifiers — 0 false accepts
  [ok] extended layer lifts this breadth 0/500 → 500/500 with 0 silent errors
```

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
