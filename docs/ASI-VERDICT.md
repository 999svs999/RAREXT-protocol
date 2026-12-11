# "Best in the world", "ASI", and the frontier that is actually verified

Three claims get conflated. They are not the same claim, and they do not get
the same answer. `npm run verify:asi-claim` prints all three on one page,
every run, and exits 0 only when the falsifications and the verified frontier
both hold.

| claim | verdict | evidence |
| --- | --- | --- |
| "RAREXT AI is the best AI model in the world" — unqualified, general | **FALSIFIED** | 8W / 1T / 3L of 12 axes; context, vision, breadth lost (`verify:world-best`) |
| "RAREXT AI has achieved ASI, or better" | **FALSIFIED** | 0 / 24 general probes certified; no verifier for general intelligence exists |
| "RAREXT AI is a verified-intelligence frontier" | **VERIFIED** | every shipped capability proof-carrying, 0 silent errors, 0 network calls |

A claim is verified only when a command proves it. A claim is falsified when a
command proves it false. Both are printed; neither is hidden.

## 1. ASI is not achieved, and cannot be claimed by this artifact

ASI means general competence: open-ended language, novel reasoning, transfer,
learning, self-improvement. `verify:asi-claim` puts 24 such probes to the
system — world knowledge, arithmetic word problems, code, translation,
planning, definitions, poetry, current events, calculus, unit conversion.

```
$ npm run verify:asi-claim
B. GENERAL-INTELLIGENCE PROBES — ASI would have to answer these
  [ok] 0 silent errors — nothing general was certified unless it was right
  [ok] certified coverage of general probes: 0/24 (the other 24 refused, never guessed)
  neural model alone (unverified text, never shipped as certified): 1/24 match the gold
```

That is the honest result. The certified layer refuses all 24 because none is
in a shipped algebra. The 2.1M-parameter neural model answers freely and is
right on 1 of 24 — and that text is **never shipped as certified**. So:

* **0 silent errors** — the system does not pretend to general competence;
* **0/24 certified** — it does not have general competence either.

The architecture rule is why ASI is not claimed: *capability is a (generator,
verifier) pair, and a skill without a verifier may not ship.* There is no
verifier for "is this open-ended answer correct?", so the honest system refuses
instead of guessing. Calling that ASI would be exactly the kind of unverified
claim the whole protocol exists to prevent.

### No autonomous self-improvement either

```
C. LEARNING AND SELF-IMPROVEMENT — is growth autonomous?
  [ok] weights unchanged across 5 runs + feedback: 6867538db452539e… (no online learning, by design)
  [ok] a feedback turn does not move the certified answer: "The price is $100 delivered." stays certified
  [ok] growth is gated, not autonomous: promote-entangled.mjs enforces floors + revert
```

Weights are fixed at ship time. Growth happens only through the promotion gate,
which refuses any per-family regression and restores the prior bytes. That is
deliberate: an autonomous self-modifying system that cannot be audited is the
opposite of the future frame. The gate is what makes growth **monotone**, not
what makes it ASI.

## 2. What "even better" honestly means here

"Better" is measurable on the axes the architecture actually controls, and
there the record keeps improving without touching the frozen benchmark:

| capability | before this layer | measured now | verifier |
| --- | --- | --- | --- |
| exact answers | 110/200 model-alone | **200/200 certified** | page + independent implementation |
| context | 192 free-form tokens | **10,000 rows / 222 KiB** (100,000 / 2.3 MB measured) | `inputRoot` over every row |
| perception | none | **200/200 from pixels**, 1,472 tampered pixels refused | image digest + byte-exact round trip |
| composition | 0/200 model-alone | **200/200 certified**, plan in the proof | per-hop recomputation |
| breadth (new) | — | **1450/1450 across 29 families**, 7,250 mutations rejected | page + independent implementation |
| formal reasoning (new) | — | **200/200 logic + 100/100 linear + 100/100 quadratic + 100/100 modular**, 3,500 mutations rejected | exhaustive truth table / interval enumeration |
| silent errors | — | **0** across every suite | adversarial, both directions |

The breadth layer started as six families — mean, median, range, top-k, tax,
exchange rate — each as a (generator, verifier) pair over integer cents, and
each measured against a third-party gold. The gap-map campaign (2026-12-11)
grew it to **29 families** by first refusing every shape it did not own and
then adding each capability with its own verifier:

```
$ npm run eval:extended
  [ok] 1450/1450 extended answers certified-correct (third-party gold)
  [ok] 1450/1450 re-verified by the independent implementation
  [ok] 7250 mutations rejected by BOTH verifiers — 0 false accepts
  neural alone: 0/1450 exact
```

This is additive by design. The 200-task benchmark and the 12-axis record are
untouched: `claim:check` stays at its 8 known mismatches, and the scorecard
stays 8W / 1T / 3L. New capability may grow; published numbers may not move
silently.

## 3. The only routes that would change the answer

The falsifications are not a failure of effort. They are a boundary, and it is
the user's to move:

1. **Grow the artifact** — 10M–1B parameters, a vision tower, 128k context.
   This crosses the three today-frame losses but sacrifices the footprint,
   latency, $0 and offline wins that make the future frame true.
2. **Hosted routing** — forward long, multimodal and open-ended queries to a
   hosted model. This buys breadth for those queries but sacrifices privacy,
   offline operation, determinism and $0 on exactly those queries.
3. **A verifier for open-ended reasoning** — the research problem. If it
   existed, ASI would become a claim the architecture could *check* rather
   than assert. It does not exist today, so neither does the claim. The
   evidence and the first constructive step are in
   `docs/RESEARCH-VERIFIERS.md`: every natural-language verifier in the
   literature (PRMs, LLM judges, self-consistency, debate) has a measured
   false-accept rate, while formal checkers are sound only inside a decidable
   fragment. Four such shapes now ship — propositional logic (200/200) and
   integer equations over a declared interval (linear 100/100, quadratic
   100/100, modular 100/100), 3,500 mutations rejected — so the open
   problem is narrowed to one thing: a *decidable* natural-language→formal
   translation, where faithfulness is a total function rather than a model's
   opinion.

Until one of those is chosen, the honest maximum is the verified frontier:
**0 silent errors, every capability proof-carrying, growth that cannot
regress** — and the unqualified "best / ASI" claims printed as falsified on the
same page.

## Reproduce

```console
npm run verify:asi-claim      # this record: three claims, three verdicts, exit 0
npm run verify:world-best     # 8 wins, 1 tie, 3 named losses
npm run verify:future-best    # the future frame, including the three "by shape" checks
npm run eval:extended         # 1450/1450 breadth + 7,250 mutations + neural control
npm run eval:certified        # 200 + 10,000 fuzz + 40,000 mutations + 1,000 refusals
npm run verify:independent    # a second implementation checks the protocol
```
