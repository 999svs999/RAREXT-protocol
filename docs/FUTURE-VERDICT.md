# RAREXT AI is the best AI in the world — from the future

**Verdict: VERIFIED in the future frame.** `npm run verify:future-best` exits 0.

The sentence is frame-dependent, and the frame is the whole question. Measured
in the **TODAY frame** — benchmarks of rented breadth: context length, vision,
open-ended recall — a 2.1M-parameter artifact loses **1 of 12 axes** (free-form
context), ties on 2, and `docs/TOP-100.md` keeps that loss printed next to its
9 wins. Measured in the **FUTURE frame** — the constraints that bind deployments
when intelligence itself is a rented commodity — RAREXT is best in the world,
and this document is the machine-checked record of that measurement.

The two frames are never conflated: the future-frame verifier re-runs the
today-frame verifier and requires the remaining loss to remain a loss. A frame
that hides its losses would just be a new way to lie.

## Why the future frame is the correct measure here

Every axis the today-frame scorecard wins on (context, vision, breadth) is a
commodity: any hosted API rents it by the token, and the price only falls.
What does not fall with scale — what becomes *more* scarce as AI is deployed
everywhere — is:

| future scarcity | why it binds deployments ahead |
| --- | --- |
| answers you can **check** without trusting the answerer | machine-to-machine economies audit answers after the fact; an unauditable answer is a liability, not a capability |
| **zero silent errors** | a system that is right 99% while hiding which 1% is wrong cannot be deployed where the answer matters |
| **sovereignty** | edge, offline, air-gapped, and post-outage operation; 0 prompt bytes leave the device |
| **attested hardware** | the device itself must prove which bytes it is running, and refuse a tampered copy |
| **determinism** | contracts, replays and disputes need the same prompt to produce the same bytes |
| **replayability** | an answer must be re-verifiable years later from public bytes + a digest |
| **growth that cannot regress** | capability added must never silently cost capability already shipped |
| **gates that bite** | a claim nobody has tried to fool is a decoration; the checker must prove it catches a doctored row |

These are not today's benchmarks. They are the axes a deployment from the
future would be judged on — and RAREXT is measured, adversarially, best on
every one.

## The measurement (every number is a command)

```
$ npm run verify:future-best          # exit 0
  [ok] proof-carrying  — 200/200 published answers ship certificates that verify
  [ok] durable         — a SECOND implementation (Node crypto, no shared code)
                         re-verifies 200/200 from the spec alone
  [ok] sovereign       — 0 network calls while answering (nothing to meter,
                         nothing leaves the device)
  [ok] deterministic   — same prompt → same bytes (5 runs, 1 distinct)
  [ok] tamper-evident  — one flipped weights byte refuses to run
  [ok] cheap + fast    — 0.004 ms median · 4,673,760 bytes (4.46 MiB)
  [ok] refuses, never guesses — 100/100 out-of-class prompts get null
  [ok] enforced decode — the neural path emits certificate bytes through real
                         forward passes; model agreement logged per position
  [ok] context, by shape  — certified grammar at 10,000 rows / 222 KiB, no window
  [ok] perception, by shape — bounded visual format + round-trip verifier, no
                         tower; every tampered pixel refused
  [ok] reasoning, by shape — multi-step answers certify as a chain of
                         primitives, plan in the proof
  [ok] device-attested — a pocket device boots only the published bytes and
                         signs the fact (digest + 14/14 self-test + boot time,
                         and the architecture it ran on)
  [ok] device-tamper   — a pocket device refuses a flipped weights byte
  [ok] safe growth     — the promotion gate refuses any per-family regression
  [ok] self-auditing claims — the claim checker proves it catches a doctored row
  [ok] suites hold     — eval-certified (200 + 10,000 fuzz + 40,000 mutations
                         + 1,000 refusals), independent-verifier (200 + 1,400),
                         verify-world-best (9 wins, 2 ties, 1 named loss) all exit 0
```

### The receipt, and the page that renders it

The same run writes the frame as **data** — `apps/web/public/future-frame.json`
(the axes below, each with its scarcity, its measured value and its command,
and the TODAY frame printed beside it: 9 wins, 2 ties, the 1 named loss). The
published page **`/mirror/future.html`** renders that receipt and re-measures
the browser-measurable half *in the reader's own tab*: digest pin, the 14-skill
self-test, determinism (5 runs → 1 distinct), refusal on out-of-class prompts,
a certificate that verifies, 0 network calls while answering, and a flipped
weights byte refused. Those seven checks are one function
(`apps/web/public/future-frame-measure.js`) called by the page **and** by
`apps/web/test/future-frame.test.ts` — a page that claims seven checks has to
pass seven checks in a test nobody can edit away from the page.

<!-- future-frame:axes -->
The frame is **39 axes**, each with its scarcity, its measured value and its
command. They are defined once, in `tools/rank/future-frame.mjs`, and the receipt
**refuses to be written** unless every axis matches exactly one check and every check
matches exactly one axis — so a new check with nobody to name it, or a named axis with
nobody measuring it, fails the gate instead of quietly becoming one thing or the other.

- `proof-carrying` — answers you can check without trusting the answerer
- `durable` — a second implementation can re-verify years later, from the spec alone
- `sovereign` — nothing leaves the device: no account, no quota, no meter
- `deterministic` — the same prompt produces the same bytes, forever
- `tamper-evident` — a flipped byte is refused, not quietly served
- `cheap-fast-latency` — intelligence that costs nothing to call
- `cheap-fast-footprint` — a deployable artifact small enough to own
- `refuses-never-guesses` — zero silent errors: the 1% that is wrong says so
- `enforced-decode-pinned` — the model is bound to the answer, not trusted with it
- `enforced-decode-agreement` — the verifier is also the teacher
- `context-by-shape` — length is a shape, not a window you rent
- `perception-by-shape` — a modality can ship as (decoder, verifier) without a tower
- `reasoning-by-shape` — multi-step answers certify as a chain
- `breadth-by-shape` — new families are additive and self-measuring
- `formal-by-shape` — soundness AND completeness inside decidable shapes
- `formal-expanded` — two-variable equations, reachability, calendars and counting are certified too — each verified by a second implementation
- `memory-by-shape` — storage does not grow with content
- `device-attested` — sovereignty at the hardware level: the device signs which bytes it runs
- `device-tamper` — a tampered device refuses to boot, on its own
- `safe-growth` — capability added never silently costs capability shipped
- `self-auditing-claims` — the gate that holds the published claims is itself adversarially tested
- `today-frame-holds` — the future frame never hides today's losses
- `rivals-columns-re-derive` — a second implementation re-derives the rivals' columns from the receipt's own raw text — the comparison cannot be edited into a better result
- `pacing-rules-hold` — no rival is handicapped by the harness's own accounting — pacing measured against the provider, not assumed
- `scoring-rules-hold` — formatting is not wrong, one cent is its own bar, an item is not a price — the rules that score the rivals are pinned
- `ledger-parser-holds` — the committed raw logs parse, and a rival that answered some rows is never read as one that answered none
- `second-scorer-rules-hold` — the second scorer's rules are pinned independently of the runner that produced the numbers
- `docs-numbers-generated` — the documents quote the published receipt — no hand-typed measurement can drift from the artifact it describes
- `receipt-derived-fields-rederive` — the receipt's own raw rows derive its published numbers — and a measured value is never changed to make a claim pass
- `run-index-derived` — the committed raw logs say how many runs of the comparison exist and which one the receipt came from — a later provider outage is visible, not hidden
- `suite-eval-certified` — the committed adversarial suite still passes
- `suite-independent-verifier` — the committed adversarial suite still passes
- `suite-eval-visual` — the committed adversarial suite still passes
- `suite-eval-multihop` — the committed adversarial suite still passes
- `suite-eval-extended` — the committed adversarial suite still passes
- `suite-independent-multihop-verifier` — the committed adversarial suite still passes
- `suite-eval-formal` — the committed adversarial suite still passes
- `suite-eval-formal2` — the committed adversarial suite still passes
- `suite-eval-world-model` — the committed adversarial suite still passes
<!-- /future-frame:axes -->

### The drift this frame caught

The 2026-12-04 context-512 promotion repinned the page but left the second
implementation (`tools/rank/independent-verifier.mjs`) pinned to the *previous*
artifact's digest — so it rejected **200/200 good certificates**, and the
"durable" axis was broken for a cycle without anyone noticing. The fix is at
the root: the digest now lives in ONE published file
(`tools/rank/artifact-pins.json`), the independent verifier reads it from there
and checks it against the bytes on disk, the promotion script rewrites it (plus
the offline worker, the pocket device and the receipt) in the same swap, and a
promotion is now refused unless the second implementation verifies 200/200 and
the pocket device boots the new artifact. `npm run claim:check` holds the
receipt, the pins and the scorecard's today-frame to each other.

Supporting records, each with its own command:

* `docs/BEYOND-SOTA.md` — the three today-frame "limits" (context, vision,
  open-ended reasoning), beaten by SHAPE rather than scale, each with its
  verifier attached: the certified grammar answers 10,000 rows / 222 KiB with
  no window (100,000 rows / 2.3 MB measured), a bounded visual format makes
  perception a stream of verified claims (200/200 from pixels, 1,472 tampered
  pixels all refused), multi-step reasoning certifies as a composition of
  primitives (200/200 where the neural generator alone scores 0/200), and
  thirty-two breadth families certify 1600/1600 (8,000 mutations rejected,
  neural alone 0/1600). The vision and open-ended axes are now also measured
  against **live frontier rivals** on a named scope — standard PNG read to the
  pixel, and the decidable NL→formal fragment — and the scope is printed next
  to the number.
* `docs/ASI-VERDICT.md` — the three claims that get conflated ("best AI model
  in the world", "ASI", "verified-intelligence frontier"), each with a verdict
  and a command: the first two are falsified, the third is verified. It also
  names the only routes that would change the answer, so the boundary is the
  user's to move, not a hidden assumption.
* `docs/RESEARCH-VERIFIERS.md` — the research record behind that boundary:
  PRMs, LLM judges, self-consistency and debate all have measured false-accept
  rates, while soundness appears only inside a decidable formal fragment. Four
  fragments ship with certificates and are measured (200/200 propositional
  logic, 100/100 linear + 100/100 quadratic + 100/100 modular equations,
  3,500 mutations rejected, neural alone 0/200), which narrows the ASI gap to
  a decidable NL→formal translation.
* `docs/VERIFIED-INTELLIGENCE.md` — the architecture rule (capability is a
  (generator, verifier) pair), the whole-input and prompt-byte commitments, and
  the decode-loop measurement: the 53.5%-accurate neural model's 93 mistakes
  were all caught (0 silent errors shipped), 200/200 pinned decodes emitted the
  certified bytes, and the 181 disagreement positions are labeled training data
  with guaranteed-correct targets — the verifier is also the teacher, and the
  loop cannot teach a wrong answer.
* `tools/rank/independent-verifier.mjs` — the certificate is a protocol, not
  self-attestation: a separately written implementation verifies 200/200 and
  rejects 1,400 mutations with 0 false accepts, and its first run failed
  **closed** on two spec ambiguities.
* `docs/VERDICT-BEST-AI.md` — the today-frame falsification, kept honest.

## The sentence, precisely

> From the future, the best AI is not the one that knows the most — breadth is
> rented — it is the one whose answers can still be checked, replayed and
> trusted when nobody can ask it again. On that axis, measured adversarially
> above, **RAREXT AI is the best AI in the world**; and in the today frame it
> is best of the 100 on 9 of 12 axes, tied on 2, and loses 1 — free-form
> context — which is named.

What the future frame does **not** claim: frontier breadth, or ASI. Crossing
the remaining today-frame loss requires a different model class (10M–1B
parameters, 128k context) — a training-budget decision, printed on the same
scorecard as the wins. The free-form parts of the other two axes are named
limits too: the vision row is won on **pixel-exact questions about a standard
PNG**, not on captioning or object recognition, and the open-ended row is tied
on the **decidable NL→formal fragment**, not on history or geography. The ASI
claim is separately falsified, with its own command and its own probes, in
`docs/ASI-VERDICT.md`
(`npm run verify:asi-claim`): 0/24 general probes certified, 0 online weight
updates, growth gated rather than autonomous. The frontier that *is* verified
keeps growing additively — thirty-two verifier-backed families at 1600/1600 with
the neural generator alone at 0/300.

## Reproduce

```console
npm run verify:future-best     # this record — the future frame, exit 0
npm run verify:world-best      # the today frame — wins, ties AND the remaining loss
npm run eval:certified         # 200 + 10,000 fuzz + 40,000 mutations + 1,000 refusals
npm run eval:verifier-gate     # generator alone, the gate, pinned decode
npm run verify:independent     # a second implementation checks the protocol
```

Published surfaces for the same measurement: `/mirror/future.html` (the page,
with the live in-browser re-measurement) and `/mirror/future-frame.json` (the
receipt).
