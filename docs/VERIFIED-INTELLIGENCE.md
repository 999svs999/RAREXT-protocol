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
  "weights": "3f7f98d0b9460034…",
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

Note what this does **not** measure: the neural model alone is 200/200. The
certified path is 200/200 and still refuses what it cannot prove. Both numbers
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

## The live frontier head-to-head: the same plans, in front of live models (2026-12-08)

The scorecard's capability row had been measured against **one** hosted endpoint,
on the **flat** suite. RAREXT's strongest capability — certified multi-hop
composition over forty plans — had never met a frontier model at all. That was a
hole in the evidence, not a result, and it is now closed.

**One measuring stick.** `tools/rank/composition-tasks.mjs` generates the tasks,
and BOTH the certifying suite (`npm run eval:multihop`) and the live comparison
(`npm run eval:frontier`) import it. A generator forked into two files is two
measuring sticks, and a comparison between them would mean nothing. The 200
prompts and golds are byte-identical before and after the extraction.

**A second verifier.** `tools/rank/independent-multihop-verifier.mjs` is a
separate implementation — Node's crypto, its own ledger parser, its own question
parser, its own plan derivation, its own cents walker, **no shared code** with
the page. It verifies **200/200** composition certificates across all 40 plans
and rejects **2,535** mutations with **0 false accepts**. It is now in the
committed-suite list of `verify:future-best`, so "the certificate is a protocol,
not self-attestation" covers composition too.

```console
$ node tools/rank/independent-multihop-verifier.mjs
  [ok] 200/200 composition certificates verified by the independent implementation (40/40 plans)
  [ok] 2535 mutations rejected — 0 false accepts
```

**A second scorer for the rivals' columns.** The certificate verifier proves
RAREXT's column. It does not prove the rivals' — and a comparison that is
honest about RAREXT's wins has to be honest about the rivals' losses too.
`tools/rank/independent-frontier-scorer.mjs` is a second implementation of the
scoring rules (a character scan for numbers rather than a regex; its own
normalisation; no shared code with the runner). It re-scores every rival from
the receipt's **own raw text**, so a doctored receipt — one claiming a rival
answered 30/40 when its raw text supports 34/40 — fails the gate.

```console
$ node tools/rank/independent-frontier-scorer.mjs apps/web/public/frontier-head-to-head.json
  openai/gpt-oss-120b                    ok
  openai/gpt-oss-20b                     ok
  qwen/qwen3.8-27b                       ok
  …
  [ok] every published rival column re-derives from the receipt's own raw text
```

Two implementations that agree are evidence. One implementation that agrees
with itself is a tautology.

**And the receipt's own derived fields re-derive from its raw rows.** A
receipt holds a *measurement* (the rivals' raw answers) and *numbers derived
from it* (the scores, the denominator, the status). The numbers are what the
page publishes, so they are derived from the raw text by
`tools/rank/frontier-rescore.mjs` — which can **only add or correct a derived
field** (`scored`, `coverage`, `status`) and **refuses to change a measured
value**. That matters when the provider will not let the comparison run again:
the measurement is kept, the missing denominator is derived from the answers
that were actually given, and nothing is hand-edited.

```console
$ node tools/rank/eval-frontier-head-to-head.mjs --rescore tools/rank/frontier-head-to-head.json
  openai/gpt-oss-120b.scored: (absent) → 40
  openai/gpt-oss-20b.scored: (absent) → 40
  qwen/qwen3.8-27b.scored: (absent) → 38
  …

$ node tools/rank/eval-frontier-head-to-head.mjs --rescore doctored.json
  [REFUSED] the receipt's measured values do not re-derive from its own rows:
    openai/gpt-oss-120b.semantic: receipt says 30, re-derivation says 31
  nothing was written — a receipt that disagrees with its own raw text is not a receipt to publish
```

The status is derived on the same terms: a rival that answered some rows was
**reachable**, so it is `partial`, never `blocked`. Publishing a rival that
answered 35 of the 40 questions as one that answered none is a handicap in
the direction that flatters RAREXT, and a receipt that claims `blocked` for a
rival whose own rows show answers is refused outright.

**And the receipt says which run it is.** A page that prints a date invites
the question *"is that the latest run?"* — and the honest answer is sometimes
**no**, because a provider can run out of budget the next day. So the receipt
carries a **run index**, derived from the committed raw run logs rather than
typed by anyone: how many runs of the identical prompts exist, how many of
them reached a rival, and — for a run that reached none — that the
provider's own words are in its log. The published run is identified by
**what it measured**, not by its date: four of the five committed runs share
the same day, so each entry carries its rivals' scores as a signature and the
page matches the receipt's own scores against it. The rule is pinned by
`tools/rank/test/frontier-run-index.test.mjs`, which fails if a run that
reached nothing is indexed without the provider saying why.

Then the live comparison, on the identical prompts:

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

**What that says, read carefully.**

- RAREXT is exact **40/40**, and every one of those 40 answers carries a
  certificate the independent implementation accepts. **No rival emitted the
  contract string** (0 exact), and **no rival's answer can be independently
  re-derived**: the same independent verifier was handed every rival answer and
  rejected every one of them — a bare string carries no proof, so nobody can
  re-derive the arithmetic from the answer alone. That bar is measured, not
  asserted.
<!-- frontier:rivals-are-good -->
- The rivals are good, and the record says so: **qwen3.8-27b (27B) 33/38**, **gpt-oss-120b (120B) 31/40**, **gpt-oss-20b (20B) 20/40** on the semantic bar.
  On this class RAREXT is right where they are wrong — 5 wrong answers for the
  best rival, 20 for the weakest. The asymmetry is real and it is named:
  RAREXT's 40/40 comes from a hand-built **verified grammar** for this class,
  not from general intelligence.
<!-- /frontier:rivals-are-good -->
<!-- frontier:determinism -->
- **The rivals' score moves between runs; RAREXT's does not.** Across the 5 committed runs of the identical prompts
  (2026-12-08-run-a.log, 2026-12-08-run-b.log, 2026-12-08-run-c.log, 2026-12-08-run-d.log, 2026-12-09-run-e.log), RAREXT's certified column was
  **40/40, 40/40, 40/40, 40/40, 40/40 — the same every time**.
  4 of those runs reached the rivals; the rest were cut short by the provider's own budget.
  `gpt-oss-120b` measured 31 → 31 → 30 → 31 semantic (of 40); `gpt-oss-20b`
  measured 21 → 20 → 21 → 20 semantic (of 40); `qwen3.8-27b` measured 34/40 →
  34/40 → 34/40 → 33/38 semantic. That is the determinism claim, measured
  where it matters: a reasoning model samples its way to a slightly different
  answer, a certified composition does not.
  `agnes-3.0-pro` held 31 of 40, `agnes-2.5-pro` held 31 of 36.
<!-- /frontier:determinism -->
- The scoring rule has five bars, and each one exists because a stricter
  matcher would have flattered RAREXT:
  - **exact** — byte-identical to `The price is $X delivered.`
  - **semantic** — the correct number is present (thousand separators are
    formatting: "$4 549.20" and "$29{,}706" are read as the numbers they are).
  - **within 1¢** — a real rule difference, reported instead of hidden: on the
    `mean` plan the certificate's rule is *average in cents, then discount*
    ($5,265.06) while every rival *discounts each price, then averages*
    ($5,265.07). One cent, and it is a rule difference, not a scoring artifact.
  - **item named** — a rival that answers "grey cap" instead of "$10.80" did not
    answer the price question, so it is not credited as a price answer — but it
    is reported rather than dropped.
  - **certified** — the independent verifier accepts a proof for this answer.
- **A blocked rival is recorded as blocked, with the provider's own words.** It
  is never replaced by a proxy and never counted as a rival that got the answers
  wrong:
  - `nemotron-3-ultra-550b-a55b:free` and `nemotron-3.5-super-vl:free` →
    HTTP 429 *"Rate limit exceeded: free-models-per-day. Add 10 credits to
    unlock 1000 free model requests per day"* (the OpenRouter account holds
    0 credits; the paid frontier models on that account return HTTP 402).
  - `gemini-2.5-pro` → HTTP 429 *"Quota exceeded for quota metric 'Generate
    Content API requests per minute'"*.
  - `agnes-3.0-flash` → HTTP 429 *"You have used up today's text quota … 1
    request every 5 minutes"*.
  - `agnes-3.0-pro` and `agnes-2.5-pro` → HTTP 403 *"Insufficient user quota,
    remaining: ＄-0.000484"* — the account's balance had gone negative later
    the same day. Earlier the same day it answered **40/40** with 31/40
    semantic; that measurement is kept, not erased (see the ledger below).
- **The harness never handicaps a rival.** Five ways a live comparison
  usually flatters the home system, and what this runner does about each:
  - *An oversized ask* — `qwen3.8-27b` publishes a **1000-token/minute output
    budget** on Groq. Asking for 1024 tokens is refused outright (*"Request too
    large … OTPM: Limit 1000, Requested 1024"*), which would make the rival
    look unreachable when it is a budget. The runner asks for the model's
    **full published budget** — a smaller ask would only buy shorter answers,
    and a clipped answer is a handicap. The ask each rival actually got is
    published as `maxTokens`.
  - *A spent window* — the same model's budget filling up mid-run (*"Rate
    limit reached … Limit 1000, Used 977"*) is the opposite problem: the ask
    was fine and the minute was spent. The runner waits for the window to
    refill and paces the spend against the limit **before** the request that
    would exceed it, so the rival is never blocked by the harness's own
    accounting. A window wait is not a failure and does not consume the
    attempt budget.
  - *A window the runner did not recognise* — the harder version of the same
    failure, and it was found by a live run. Groq names **three** windows,
    and the runner originally handled only the per-model output one:

    ```console
    Rate limit reached … on output tokens per minute (OTPM): Limit 1000, Used 977, …
    Rate limit reached … on tokens per minute (TPM): Limit 8000, Used 7704, …
    Rate limit reached … on tokens per day (TPD): Limit 200000, Used 199465, …
    ```

    All three arrive as HTTP 429 with the provider's own *"Please try again
    in X"* and a `retry-after` header. An unrecognised window looked like a
    **failed request**: the runner spent its attempt budget on a model that
    was merely waiting, and then wrote the whole rival off as `BLOCKED` —
    even though it had already answered **35 of the 40 questions**. That is a
    handicap in the direction that flatters RAREXT: a rival that answered
    most of the questions was published as one that answered none. The runner
    now reads the window out of the provider's own message, waits the
    provider's own stated time, and — if a row still cannot be made — records
    that **row** as failed, not the rival. A rival that answered 35 of 40 is
    printed as `partial (5 failed)`, never as `blocked`.
  - *Over-pacing* — the harder half of the same rule, and the one that is
    easy to get wrong in the *other* direction. The runner originally
    **reserved the ask** against the output window (`spent + ask` must fit),
    which is stricter than the provider's own accounting, and it starved one
    rival to a task every 2.6 minutes. **Measured against the provider**, the
    window is charged for what the model actually **produced**, not for what
    the harness asked for:

    ```console
    $ node tools/rank/frontier-pacing.mjs   # the probe, as a test
      request | HTTP | completion | provider
         0    | 200  |    372     | ok
         1    | 200  |    372     | ok
         2    | 200  |    372     | ok
         3    | 429  |     -      | OTPM: Limit 1000, Used 997
    ```

    Three consecutive **full-budget** (1000-token) asks were admitted back to
    back with no wait; the fourth was refused only because 997 output tokens
    had actually been produced. The runner now waits only when the tokens
    *produced* have reached the published budget — the measured rule, not the
    assumed one. Over-pacing a rival is a handicap just as surely as
    under-pacing it.
  - *A daily window the provider will not wait out* — the third measurement,
    and the one that decides whether a comparison can happen at all. The
    per-minute output window charges for what the model **produced**; the
    organisation's per-**day** window behaves like the *"ask too large"*
    case — it reserves. Read from the provider's own refusal message, with
    the free amount measured over time:

    ```console
      t(s) | HTTP | used/limit | free | requested | hint
         0 | 429  | 199736/200000 | 264 |       473 | 1m30.288s
        61 | 429  | 199595/200000 | 405 |       582 | 1m16.464s
       122 | 429  | 199455/200000 | 545 |       576 | 13.392s
       143 | 200  |            - |    |         - | admitted
    ```

    The budget **refills at about 141 tokens a minute** (47 tokens every
    20 s), and a full-budget (1024-token) ask is **admitted only once roughly
    600 tokens are free**. A forty-task comparison against three rivals is
    about 120 requests, so it needs **eight to fifteen hours** of waiting on
    a spent day.

    The runner does **not** shrink the ask to get through. A smaller ask
    would clip a rival's answer, and a clipped answer is a handicap on the
    axis where the rival is supposed to win — so the ask stays at the
    model's full published budget, the runner waits the provider's own stated
    time, and the run ends honestly: **no measurement recorded**, with the
    provider's own words in the committed log. The published comparison is
    the run that *did* reach the rivals, and the log that shows the later run
    was cut short is committed beside it — the same rule the loss ledger
    already follows: a provider running out of budget later does not erase
    the measurement it gave while it was reachable.
  - *A cut-off answer* — an answer clipped at the token ceiling is
    **incomplete, not wrong**. It is retried with more room (never past the
    model's own budget); if it still truncates it is reported as `truncated`
    and **excluded from the score** rather than counted as a miss. Counting a
    clipped answer as a miss would have flattered RAREXT, which is the one
    direction this script must never err in.
  - *The denominator* — a rival's score is over the rows it **actually
    answered**. A truncated or unreachable row is not in the denominator
    either: leaving it there would silently turn a harness-caused cut-off
    into a wrong answer. The receipt publishes `coverage` (*answered/asked*)
    beside every score, so the reader sees exactly how many of the forty
    questions each rival was really given.
  - The rules are pinned by tests: `tools/rank/test/frontier-scoring.test.mjs`
    (formatting is not wrong, one cent is its own bar, naming an item is not
    naming a price) and `tools/rank/test/frontier-budget.test.mjs` (the two
    provider complaints are told apart; the ask is the full published budget;
    the window is charged for tokens **produced**; **all three provider
    windows are waits, not failures**; a truncated answer is excluded, not
    counted as a miss; every wait is bounded and visible).
  - **Every wait is bounded and logged.** A silent multi-minute sleep is
    indistinguishable from a hang: an earlier version of this runner sat in
    an unbounded sleep for 37 minutes and looked like a stalled process. No
    wait in the runner now exceeds the cap, and every one prints its length
    and its reason. The bound is on **time**, not on a count of waits — the
    provider asks for 1s on its per-minute window and for 67s on its per-day
    one (both measured), so "twelve waits" could mean twelve seconds or
    thirteen minutes.

**The free-form loss probes, measured against the same rivals** — they are
losses, and they stay named:

| probe | RAREXT | the same rivals |
| --- | --- | --- |
| open-ended reasoning, free-form | **0/4** — refuses "the capital of France" | gpt-oss-120b **4/4** ("Paris.", "William Shakespeare…", "391"), gpt-oss-20b 4/4, qwen3.8-27b 4/4, agnes-3.0-pro 4/4 |
| context | model alone **512/512 tokens, truncated=true**; the deployed path answered the 400-row ledger exactly ($10) | all three Groq rivals held the same 400-row prompt and answered **$18** (wrong) |
| multimodal, free-form | **null** — no tower | agnes-3.0-pro answered the image — *"A solid red square."* (HTTP 200); Groq's models rejected the image payload (HTTP 400) |

Those probes measure the **model**'s free-form ceiling, and they stay on the
record. The **system** around the model has since been measured too, on two
scopes that can be decided — and the scope is printed next to the number, so a
scoped win is never read as an unscoped one:

<!-- frontier:capability-axes -->
- **Vision input — read a standard image and answer questions about it: WIN.** 24/24 exact on standard PNG — every answer certified (24), verified on the page (24), independently re-verified (24). The best rival: gemini-3.5-flash-lite @ google: 12/24 on the same bytes and the same scoring rule.
- **Open-ended reasoning with a checkable answer: TIE.** 24/24 exact on the decidable fragment — every answer certified (24), verified on the page (24), independently re-verified (24). The best rival: gpt-oss-120b (120B) @ groq: 24/24 on the same questions and the same scoring rule.

  Each rival's score is over the rows it ANSWERED: a truncated or unreachable row is
  incomplete, not wrong, and is excluded from the denominator — the same rule the
  composition class uses. A rival the provider refused is blocked with the provider's
  own words, never counted wrong and never proxy-replaced.
<!-- /frontier:capability-axes -->

The vision row reads a **standard PNG** — the bytes a browser, a phone or a
hosted vision model reads — not RAREXT's private visual code, because a rival
handed a private code sees nothing and that would be the harness handing one
side a key. The open-ended row is the **decidable NL→formal fragment**:
sentences whose answer is a function of the question text alone, translated
into formal arithmetic whose result travels in the certificate. Neither row
claims captioning, object recognition, audio, video, history, geography or
literature; the free-form probes above are exactly those gaps, and they stay.

**The loss probes are measured as fairly as the win.** This is the direction
that is easiest to get wrong: these are the axes RAREXT **loses**, so anything
that makes the rival's answer smaller makes RAREXT look better on exactly the
axis where the rival is supposed to win. Two rules, both applied:

- **The same ask.** The open-ended probe used to give rivals a 200-token
  budget while the composition class got the model's full published budget.
  A reasoning model spends its budget on reasoning before it answers, so the
  tighter ask clipped the answer — and the rival would have been marked wrong
  for the harness's own ceiling. The probe now asks for the **same**
  `MAX_TOKENS` the composition class gets.
- **A truncated answer is incomplete, not wrong.** On all three probes a
  clipped answer is excluded from that probe's denominator and reported as
  `truncated`, exactly as on the composition class. The published open-ended
  score is `correct/scored` — over the rows the rival actually answered —
  with the truncated count beside it.

The point is not that RAREXT loses *more* gracefully. It is that the free-form
losses are named **without the harness doing the losing for the rivals** — and
that the two new comparisons obey the same rule in the other direction, so a
harness-caused truncation is never counted as a rival's miss there either.

**The loss ledger — a provider outage never erases a measurement.** The three
probes are an append-only ledger, not a snapshot, and the ledger is
**re-derived from the committed raw run logs** rather than living only inside
the receipt. `tools/rank/frontier-run-log.mjs` parses
`tools/rank/frontier-runs/*.log` back into structured rows; each row names the
log it was read from. So the multimodal row still carries agnes-3.0-pro's
successful image answer from the run before the account ran out of credit,
while the later outage is recorded as its own dated entry.

```console
$ node tools/rank/frontier-run-log.mjs tools/rank/frontier-runs/2026-12-08-run-a.log
  … "multimodal": [{ "id": "agnes-3.0-pro", "status": 200, "answered": true, "text": "\n\nA solid red square." }]
```

**What this does not say.** RAREXT is not more knowledgeable, writes no better
prose, and the **model** still sees nothing. The closed frontier — Claude-class
and GPT-class models and Gemini 2.5 Pro — could not be reached with the
operator's credentials (HTTP 402 for credits, HTTP 429 for quota), and that is
recorded in the receipt rather than papered over with a proxy. The unqualified
"best AI in the world" claim stays **falsified**; the axis-scoped claim — best
on exactness, certifiability, cost, privacy, determinism, footprint and
pixel-exact vision, tied on checkable open-ended reasoning, lost on free-form
context — is what the receipts support, and the remaining loss is printed on
the same page as the wins. The receipts are
`tools/rank/frontier-head-to-head.json`, `apps/web/public/multimodal-head-to-head.json`
and `apps/web/public/openended-head-to-head.json`, published on the rank page
under those names.

## The verifier at the generator, and inside the decode loop

`tools/rank/eval-verifier-gate.mjs` measures the architecture against the
weakest generator available — the 2.1M-parameter neural model — over the 200
published tasks:

```
$ node tools/rank/eval-verifier-gate.mjs
GENERATOR ALONE — the neural model, free decoding (temperature 0)
  cheapest  generator alone 34/34 exact · verifier caught 0
  diff      generator alone 33/33 exact · verifier caught 0
  lookup    generator alone 34/34 exact · verifier caught 0
  pct       generator alone 33/33 exact · verifier caught 0
  priciest  generator alone 33/33 exact · verifier caught 0
  total     generator alone 33/33 exact · verifier caught 0
  [ok] 200/200 certificates issued and verified
  generator alone: 200/200 exact (100.0%)
  [ok] 0 generator mistake(s) caught by the certificate — 0 silent errors shipped

PINNED DECODE — certificate bytes through the neural path
  cheapest  model top-1 agreed with certificate at 971/971 positions (100.0%)
  diff      model top-1 agreed with certificate at 323/323 positions (100.0%)
  lookup    model top-1 agreed with certificate at 982/982 positions (100.0%)
  pct       model top-1 agreed with certificate at 1000/1000 positions (100.0%)
  priciest  model top-1 agreed with certificate at 957/957 positions (100.0%)
  total     model top-1 agreed with certificate at 980/980 positions (100.0%)
  [ok] 200/200 pinned runs emitted the certified bytes exactly
  model top-1 agreed at 5213/5213 positions (100.0%) · 200 run(s) in full agreement
  [ok] disagreement positions are labeled training data with guaranteed-correct targets (0 positions)
```

Three facts fall out of this run:

1. **The generator is not the system guarantee.** With the 200/200 generator
   there were zero mistakes to catch, so the user-visible silent-error count
   is **0**; if a future generator disagrees, the certificate catches and
   replaces the answer exactly as before. The guarantee is a property of the
   architecture, not of the generator's accuracy.
2. **Decode-time enforcement.** The engine's `pinnedTokens` extension runs
   every certified byte through a real forward pass in the neural path: the
   run cannot drift from the certificate even by one token, and trace,
   logprobs and the context guard all still apply. 200/200 pinned runs
   emitted the certified bytes exactly.
3. **The verifier is also the teacher.** At 100.0% of positions the model's
   own top-1 token already agreed with the certificate; the full-agreement
   runs (200) are exactly the tasks the generator answers correctly
   free-running — an internal consistency check of the logprob machinery
   itself. No disagreement positions remain on this suite; any future
   disagreement positions are labeled training data whose target is
   guaranteed correct. Capability can be grown by training on the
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

Breadth is still lost in its free-form part (512-token free-form context, no
free-form vision, no free-form knowledge). Those limits stay printed on the
same scorecard, and the two capability rows that are now **won or tied** say
exactly what scope they cover. The claim is not that RAREXT knows more; it is
that **RAREXT is the only system here that can prove it is not lying** — and
under the future definition above, that is the axis that matters.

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
node tools/rank/verify-world-best.mjs   # the wins, the ties and the remaining loss
node tools/rank/eval-multimodal-head-to-head.mjs --scenes 8   # the vision row
node tools/rank/eval-openended-head-to-head.mjs --per-family 2 # the reasoning row
node tools/rank/scorecard.mjs           # the 12-axis comparison
```
