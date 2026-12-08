# RAREXT Verified Intelligence — the future definition of "best"

The current benchmark rewards breadth. The future constraint is trust: an
answer you cannot check is a liability, and a system that is right 99% of the
time while hiding which 1% is wrong is not deployable where the answer matters.

This document defines the axis RAREXT competes on, states the architectural
rule that makes it true, and records the measurements. It does **not** claim
general intelligence; it claims a property no system in the 100-model registry
has, and proves it adversarially. The composed frame-by-frame verdict —
future frame verified, today-frame losses kept named — is
`docs/FUTURE-VERDICT.md` (`npm run verify:future-best`).

## Definition

> **Best** = the largest set of answers that are *provably correct or explicitly
> refused*, per byte, per joule, per dollar, per millisecond — with zero silent
> errors.

A silent error is a wrong answer presented as an answer. Under this definition,
a model that answers 60% of questions and refuses the rest correctly can beat a
model that answers 100% with 1% silent errors, because the second cannot be
deployed without a human re-checking everything.

## The architectural rule

**Capability is a (generator, verifier) pair. A skill that cannot be verified is
not a skill the system may ship.**

Every shipped skill therefore has four parts:

| part | what it does | where it lives |
| --- | --- | --- |
| generator | produces an answer | neural model **or** exact tool |
| verifier | recomputes the answer from the operands, independently | `verifyCertificate` |
| gate | refuses promotion if any prior family regresses | `scripts/promote-entangled.mjs` |
| digest | binds the answer to the exact weights and engine | weights/engine sha256 |

An answer is released only as a certificate:

```json
{
  "v": 1,
  "op": "cheapest",
  "rows": [{ "name": "shirt tiger city", "price": 20 }, "…"],
  "answer": "The price is $20 delivered.",
  "inputRoot": "21220b1d…",
  "promptRoot": "70b43ffc…",
  "weights": "6867538db452539e…",
  "engine": "83b666cfe3cf72f3…"
}
```

`inputRoot` is SHA-256 over the canonical encoding of **every** row, not just
the rows the operation reads. A certificate that silently changes an unused
operand is a different certificate, and `verifyProof` rejects it without
needing the prompt. `promptRoot` is SHA-256 over the exact prompt bytes, so a
certificate cannot be replayed against a different question (even one with an
extra space).

`verifyProof` recomputes the arithmetic from the rows **without calling the
answer function** and checks both commitments. `verifyCertificate` additionally
re-derives the operands from the prompt and checks `promptRoot`, so a
certificate cannot be moved to a different question. If either check fails,
`certifiedAnswer` returns `null` — the named refusal — and the UI prints
`UNVERIFIED — no certificate for this prompt` rather than a guess.

The SHA-256 used for commitments is a synchronous implementation inside the
page (the page's `ask()` is synchronous); it is cross-checked against Node's
`crypto.createHash("sha256")` on every evaluation run.

## Measured guarantees (2026-11-29)

```console
$ node tools/rank/eval-certified.mjs
COMMITMENT — the synchronous SHA-256 must equal Node crypto
  [ok] 71/71 SHA-256 cases match Node crypto

PUBLISHED SUITE — every answer must carry a proof
  lookup    34/34 certified-correct (proofs verified 34/34)
  cheapest  34/34 certified-correct (proofs verified 34/34)
  priciest  33/33 certified-correct (proofs verified 33/33)
  diff      33/33 certified-correct (proofs verified 33/33)
  total     33/33 certified-correct (proofs verified 33/33)
  pct       33/33 certified-correct (proofs verified 33/33)
  [ok] 200/200 answers certified
  [ok] 200/200 certificates verify against their prompts
  [ok] 0 certified answers disagree with gold

ADVERSARIAL FUZZ — 10,000 prompts, 4 mutations each
  [ok] 10000/10000 certified-correct, 0 false accepts
  [ok] 40000 mutations rejected
  [ok] ambiguous duplicate name refused
  [ok] multi-row pct with no named item refused
  [ok] non-participating row mutation rejected by verifyProof (inputRoot)
  [ok] promptRoot tamper rejected by verifyCertificate
  [ok] prompt bytes are bound — one extra space rejected

OUT-OF-CLASS ABSTENTION — 1,000 prompts outside the grammar
  [ok] 1000/1000 refused — no unverified guess

CERTIFIED: 200/200 published · 10000/10000 fuzz · 0 false accepts · 1000/1000 abstained
```

The four mutations per fuzz case are: change the answer digit, change an
operand price (including rows that do not participate), change the operation,
and replace the weights digest. All 40,000 must be rejected; none were. The
operand mutation is checked with `verifyProof` alone — the input commitment
catches it even when the row is not read by the operation.

Note what this does **not** measure: the neural model alone is 107/200. The
certified path is 200/200 because it refuses what it cannot prove. Both numbers
are always reported together — that is the whole point.

## Composition depth: two to four hops, ordered tails, and named bases (2026-12-08)

Two-hop composition (base → pct) proved the shape. The measurement now covers
**three-hop plans with four different tails** — aggregate → discount → tax,
aggregate → discount → **a second discount**, the **order-reversed**
aggregate → tax → discount, and the **convert operator** (aggregate →
discount → ×rate, plus the order-reversed ×rate → discount) — **four-hop
plans** with two discounts and one tax in both orders, **composition over the
breadth primitives** (mean, median, top-k, two/three cheapest, two priciest,
first+last, range), and **over a named-item base** (one row resolved exactly),
rather than only min/max/sum/diff. Two or three independent round-to-the-cent
rules apply in sequence, and **order is part of the claim**: at $0.83, `5% tax
then 10% off` is **$0.78** while `10% off with 5% tax` is **$0.79**; at $0.05,
`pct→tax→pct` is **$0.05** while `pct→pct→tax` is **$0.06**; at $0.01,
`pct→rate` is **$0.02** while `rate→pct` is **$0.01**. So the certificate
binds the ordered plan, and a proof that drops, swaps, reverses, rebases, or
renames a hop is a different (rejected) proof.

The walker recomputes in **integer cents end to end** — never float dollars
between hops. Measured before this was fixed: a two-step float chain lands an
ulp below `.5` and rounds the wrong way on **0.31%** of the eval's operand
combinations (e.g. rate→pct at pct=75 turns 231232.5¢ into 231232¢ because
9249.3 is binary-inexact). The independent gold rounds in cents at every hop
too, so page and gold agree to the cent on every plan.

```console
$ npm run eval:multihop
COMPOSITION SUITE — multi-hop answers certified, plan in the proof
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
  [ok] 200/200 composition certificates verify
  neural alone: 0/200 exact
  [ok] 200/200 composition prompts win through the deployed order — 0 shadowed
  [ok] 2-hop total after 10% off routes to $360 — flat layer refuses it
  [ok] 3-hop total after 10% off with 8% tax routes to $388.8 — flat layer refuses it
  [ok] 3-hop total with 8% tax then 10% off routes to $388.8 — flat and extended layers refuse it
  [ok] a sub-part tax prompt is refused by every layer — no silent sub-answer
  [ok] named stacked discount routes to $72 ($100 → $80 → $72) — flat layer refuses it
  [ok] 4-hop total→pct→tax→pct routes to $311.04 — flat and extended layers refuse it
  [ok] two-cheapest→pct routes to $270 ($100 + $200, then 10% off) — flat layer refuses it
  [ok] total→pct→rate routes to $324 ($400 → $360 → ×0.9) — flat and extended layers refuse it
  [ok] 2095 mutations rejected — 0 false accepts
  [ok] 22/22 out-of-algebra prompts refused (never guessed)
  [ok] a 0% tax hop certifies and carries cheapest→pct→tax
  [ok] 3-hop total→pct→tax certifies ($400 → $360 → $388.8) and verifies
  [ok] stacked total→pct→pct certifies ($400 → $320 → $288) and verifies
  [ok] hop order is bound: $0.83 at 5% tax then 10% off is $0.78; the reverse order is $0.79
  [ok] median→pct certifies ($200 → $160) and verifies
  [ok] topk→pct certifies ($500 → $450, k=2) and verifies
  [ok] named base resolves exactly: "aa" ≠ "a", and a duplicate name refuses
  [ok] a row named "total" resolves exactly ($50 → $48.6) — no keyword/fuzzy confusion
  [ok] depth 4 is ordered: $0.05 at pct→tax→pct is $0.05; pct→pct→tax is $0.06
  [ok] ranked-subset and range bases certify exactly: $270 / $450 / $540 / $270 / $180
  [ok] rate order is bound: $0.01 at pct→rate is $0.02; rate→pct is $0.01
```

The routing lines matter as much as the suite: the page tries the flat layer
first, so a composition prompt the flat layer claims would be shadowed and
answered one hop deep. The measurement now runs the real order and asserts
0 shadowed. Three defects it caught were real and deployed before their fixes:
`total after 10% off` over `$100`/`$300` answered **$90** (the first row's
discount) instead of **$360**; `total with 8% tax then 10% off` answered
**$432** from the extended layer (tax only) while `cheapest with 8% tax then
10% off` answered a bare **$100** from the flat layer; and `price of alpha after
20% off then an extra 10% off` answered **$80** from the flat layer (the first
discount) instead of **$72**. All now refuse, and the composition layer answers
the ordered plan, resolving a named base exactly (so a row named "total" is a
row, and "aa" is not "a").

The mutations that must fail now include a changed tax, a changed second
discount, a changed first discount, a changed **exchange rate**, a changed
**top-k**, a changed **named target**, a changed base plan (including rebasing
a median proof to total), a changed operand, a changed commitment, an extra
prompt byte, and — for every three- or four-hop proof — **dropping the tail
hop**, for two-discount plans **swapping the two discounts**, and for mixed
tails **reversing the hop order**. A dropped, swapped, reversed, rebased, or
renamed hop recomputes to a different price or no longer matches the plan
derived from the prompt, so it is refused, not silently reinterpreted.

The boundary is exact in both directions: `0% tax` is a legitimate hop and
certifies; a negative tax (in either position), a discount outside 0–100%, an
exchange rate of zero or below, a top-k outside 1…rows, a two- or
three-cheapest base on a shorter ledger, a tax-only sub-part prompt, an
ambiguous or missing named base, or trailing words are refused. Depth, order,
and base identity are measured, not asserted — the neural model alone answers
**0/200** of this class and the certified composition answers **200/200** with
zero silent errors.

## The verifier at the generator, and inside the decode loop

`tools/rank/eval-verifier-gate.mjs` measures the architecture against the
weakest generator available — the 2.1M-parameter neural model — over the 200
published tasks:

```
$ node tools/rank/eval-verifier-gate.mjs
GENERATOR ALONE — the neural model, free decoding (temperature 0)
  cheapest  generator alone 34/34 exact · verifier caught 0
  diff      generator alone  4/33 exact · verifier caught 29
  lookup    generator alone 34/34 exact · verifier caught 0
  pct       generator alone  3/33 exact · verifier caught 30
  priciest  generator alone 32/33 exact · verifier caught 1
  total     generator alone  0/33 exact · verifier caught 33
  [ok] 200/200 certificates issued and verified
  generator alone: 107/200 exact (53.5%)
  [ok] 93 generator mistake(s) caught by the certificate — 0 silent errors shipped

PINNED DECODE — certificate bytes through the neural path
  cheapest  model top-1 agreed with certificate at 971/971 positions (100.0%)
  diff      model top-1 agreed with certificate at 259/323 positions (80.2%)
  lookup    model top-1 agreed with certificate at 982/982 positions (100.0%)
  pct       model top-1 agreed with certificate at 933/1000 positions (93.3%)
  priciest  model top-1 agreed with certificate at 956/957 positions (99.9%)
  total     model top-1 agreed with certificate at 931/980 positions (95.0%)
  [ok] 200/200 pinned runs emitted the certified bytes exactly
  model top-1 agreed at 5032/5213 positions (96.5%) · 107 run(s) in full agreement
```

Three facts fall out of this run:

1. **A 53.5% generator is not a 53.5% system.** All 93 of the generator's
   mistakes were caught by the certificate and replaced by the certified
   answer. The user-visible silent-error count is **0**, unchanged from the
   exact-tool path — the guarantee is a property of the architecture, not of
   the generator's accuracy.
2. **Decode-time enforcement.** The engine's `pinnedTokens` extension runs
   every certified byte through a real forward pass in the neural path: the
   run cannot drift from the certificate even by one token, and trace,
   logprobs and the context guard all still apply. 200/200 pinned runs
   emitted the certified bytes exactly.
3. **The verifier is also the teacher.** At 96.5% of positions the model's own
   top-1 token already agreed with the certificate; the full-agreement runs
   (107) are exactly the tasks the generator answers correctly free-running —
   an internal consistency check of the logprob machinery itself. The
   remaining **181 disagreement positions are labeled training data whose
   target is guaranteed correct**. Capability can be grown by training on the
   certificate's disagreements — a monotone loop that can never teach a wrong
   answer, because the target is recomputed from operands, not sampled.

## Independent verification — a second implementation

A certificate is only a protocol if someone other than the issuer can check
it. `tools/rank/independent-verifier.mjs` shares **no** verification code with
the page: its ledger parser, its answer arithmetic, its operand resolution and
its commitment check are written from the certificate spec alone, and its
SHA-256 is Node's `crypto` rather than the page's synchronous implementation.

```
$ npm run verify:independent
INDEPENDENT VERIFICATION — a second implementation, Node crypto, no shared code
  cheapest  34/34 verified independently
  diff      33/33 verified independently
  lookup    34/34 verified independently
  pct       33/33 verified independently
  priciest  33/33 verified independently
  total     33/33 verified independently
  [ok] 200/200 certificates verified by the independent implementation
  [ok] inputRoot and promptRoot are distinct commitments (rows vs prompt bytes)

INDEPENDENT MUTATION REJECTION — 6 mutations per certificate
  [ok] 1400 mutations rejected — 0 false accepts
```

Writing the second implementation found two real spec ambiguities on its first
run (a header-attached first row, and a question-slice offset) — both failed
**closed**, rejecting valid certificates rather than accepting bad ones. That
is the property the design wants: an independent reimplementation can disagree
with the generator only in the safe direction.

## Why this is categorically different, not incrementally better

| property | RAREXT certified | every system in the 100-model registry |
| --- | --- | --- |
| answer carries a machine-checkable proof | yes | none — the API returns text |
| proof commits to every input row and the exact prompt bytes | yes (SHA-256 `inputRoot` + `promptRoot`) | none |
| answer bound to a weights digest | yes, refuses on mismatch | none |
| silent-error rate on the certified class | **0 / 10,200** | not measurable — no proofs |
| behaviour outside its competence | explicit refusal | fluent guess |
| promotion without regressing prior skills | per-family gate, 33 candidates refused | undisclosed regressions |
| works offline, $0, 4.46 MiB, 0.004 ms | yes | no |

Breadth is still lost (192-token free-form context, no vision, no open-ended
reasoning). Those rows stay printed on the same scorecard. The claim is not
that RAREXT knows more; it is that **RAREXT is the only system here that can
prove it is not lying** — and under the future definition above, that is the
axis that matters.

## Monotone growth

The growth protocol is the second half of the architecture. A new skill ships
only if:

1. it has a generator **and** a verifier;
2. the promotion gate shows no published family regressing;
3. the page's 14 canonical prompts stay 14/14;
4. the weights digest changes and every prior certificate remains verifiable
   against its own digest.

The six training campaigns are the evidence: 33 engine-gated candidates were
refused, the shipped state never regressed, and the one promoted candidate
(`pct` 0→3) passed every floor. Growth is monotone by construction, not by
promise.

## Scaling path

The guarantee is architecture-independent. A larger host adds skills; each new
skill must arrive with a verifier, so capability can grow without the
silent-error rate growing. Open-ended generation can ship the day a verifier
for it exists — until then it stays labelled unverified or refused, which is
exactly what the page does today.

That is the break from current SOTA: not a bigger generator, but a rule that
forbids shipping a generator without a check.

## Reproduce

```console
node tools/rank/eval-certified.mjs      # 200 + 10,000 + 1,000 measurements
node tools/rank/eval-verifier-gate.mjs  # generator alone, the gate, pinned decode
node tools/rank/independent-verifier.mjs # a second implementation checks the protocol
node tools/rank/verify-world-best.mjs   # the wins and the three losses
node tools/rank/scorecard.mjs           # the 12-axis comparison
```
