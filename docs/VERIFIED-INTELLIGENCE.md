# RAREXT Verified Intelligence — the future definition of "best"

The current benchmark rewards breadth. The future constraint is trust: an
answer you cannot check is a liability, and a system that is right 99% of the
time while hiding which 1% is wrong is not deployable where the answer matters.

This document defines the axis RAREXT competes on, states the architectural
rule that makes it true, and records the measurements. It does **not** claim
general intelligence; it claims a property no system in the 100-model registry
has, and proves it adversarially.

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
  "weights": "6e449058edfeda0f…",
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
node tools/rank/verify-world-best.mjs   # the wins and the three losses
node tools/rank/scorecard.mjs           # the 12-axis comparison
```
