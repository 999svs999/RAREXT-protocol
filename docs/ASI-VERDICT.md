# "Best in the world", "ASI", and the frontier that is actually verified

Three claims get conflated. They are not the same claim, and they do not get
the same answer. `npm run verify:asi-claim` prints all three on one page,
every run, and exits 0 only when the falsifications and the verified frontier
both hold.

| claim | verdict | evidence |
| --- | --- | --- |
| "RAREXT AI is the best AI model in the world" — unqualified, general | **FALSIFIED** | 9W / 2T / 1L of 12 axes; free-form context lost (`verify:world-best`) |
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
| context | 512 free-form tokens | **10,000 rows / 222 KiB** (100,000 / 2.3 MB measured); **10,000 controlled-language sentences / 307,293 chars** certified | `inputRoot` over every row; SHA-256 over every document byte |
| perception | none | **200/200 from pixels**, 1,472 tampered pixels refused | image digest + byte-exact round trip |
| composition | 0/200 model-alone | **200/200 certified**, plan in the proof | per-hop recomputation |
| breadth (new) | — | **1600/1600 across 32 families**, 8,000 mutations rejected | page + independent implementation |
| formal reasoning (new) | — | **200/200 logic + 100/100 each of linear/quadratic/modular/cubic/exponential + 100/100 each of two-variable, graph, dates, combinatorics**, 9,500 mutations rejected | truth table / enumeration / exact factor and logarithm / witness path / JDN / Pascal |
| standard-PNG vision (new) | — | **24/24 exact against live rivals**, every answer proof-carrying | re-decoded raster + independent implementation |
| decidable open-ended reasoning (new) | — | **24/24 exact against live rivals**, a tie on accuracy and the only certified bar | formal form in the proof + independent implementation |
| silent errors | — | **0** across every suite | adversarial, both directions |

The breadth layer started as six families — mean, median, range, top-k, tax,
exchange rate — each as a (generator, verifier) pair over integer cents, and
each measured against a third-party gold. The gap-map campaign (2026-12-11)
grew it to **32 families** by first refusing every shape it did not own and
then adding each capability with its own verifier:

```
$ npm run eval:extended
  [ok] 1600/1600 extended answers certified-correct (third-party gold)
  [ok] 1600/1600 re-verified by the independent implementation
  [ok] 8000 mutations rejected by BOTH verifiers — 0 false accepts
  neural alone: 0/1600 exact
```

Two axes have since been re-measured against **live frontier rivals** on a
scope that can be decided — standard PNG read to the pixel, and the decidable
NL→formal fragment — and the scope is printed next to the number, so a scoped
win is never read as an unscoped one. Free-form captioning, object
recognition, audio, video, history, geography and literature remain named
gaps, and the **model** still has no input tower and 2,132,224 parameters: the
neural path alone scores 0 on both suites.

This is additive by design. The 200-task benchmark is untouched, and new
capability may grow; published numbers may not move silently. The 12-axis
record is now **9W / 2T / 1L**, and it is **derived** from the two live
receipts by `tools/rank/axis-verdicts.mjs` rather than typed — so the page,
the scorecard generator and the gates cannot disagree about it.

## 3. The only routes that would change the answer

The falsifications are not a failure of effort. They are a boundary, and it is
the user's to move:

1. **Grow the artifact** — 10M–1B parameters, a vision tower, 128k context.
   This crosses the remaining today-frame loss and the free-form parts of the
   other two axes, but sacrifices the footprint,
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
   fragment. Ten such shapes now ship — propositional logic (200/200),
   integer equations over a declared interval (linear 100/100, quadratic
   100/100, modular 100/100, cubic 100/100, exponential 100/100), and four
   more with a second independent verifier (two-variable equations, graph
   reachability, date intervals, subset counting: 400/400), 9,500 mutations
   rejected — plus the decidable
   NL→formal fragment itself (12 published families, 60/60 certified and
   independently re-verified, 600 mutations rejected), so the open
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
npm run verify:world-best     # 9 wins, 2 ties, 1 named loss (free-form context)
npm run verify:future-best    # the future frame, including the "by shape" checks
npm run eval:extended         # 1600/1600 breadth + 8,000 mutations + neural control
npm run eval:certified        # 200 + 10,000 fuzz + 40,000 mutations + 1,000 refusals
npm run verify:independent    # a second implementation checks the protocol
```
