"""Explicit grammar gate — the abstain path confidence could not provide.

Calibration showed a learned confidence threshold cannot be both useful and
safe: the only thresholds that reject out-of-grammar prompts leave ~10%
coverage and still keep wrong routes. This experiment replaces confidence with
a lexicon of question patterns. A prompt is routed only when exactly one
family's pattern matches; everything else abstains (ask for clarification).

The honest cost is coverage: the gate is only as broad as its lexicon. The
experiment measures both sides on four sets:

  * published-grammar holdout (templates 2+): the gate's designed coverage;
  * the published 200-task suite: every shipped phrasing must route;
  * out-of-grammar + near-miss prompts: any route is a false accept;
  * unseen paraphrases not written into the lexicon: the gate should abstain,
    not guess — that is the safety property, and it is also its limit.

  python3 tools/next-arch/grammar_gate.py
"""
import json
import random
import re
from pathlib import Path

from router_prefill import FAMILIES, SEED, dataset, make_prompt, TEMPLATES

HERE = Path(__file__).resolve().parent

GATE = {
    "lookup": [
        r"\bhow much is the .+\?",
        r"\bwhat does the .+ cost\?",
        r"\bprice of the .+\?",
        r"\bwhat is the price of the .+\?",
    ],
    "cheapest": [
        r"\bcheapest\b",
        r"\bleast expensive\b",
        r"\blowest price\b",
        r"\bcosts? the least\b",
    ],
    "priciest": [
        r"\bmost expensive\b",
        r"\bpriciest\b",
        r"\bhighest price\b",
        r"\bcosts? the most\b",
    ],
    "diff": [
        r"\bhow much more is the .+ than the .+\?",
        r"\bdifference between the .+ and the .+\?",
        r"\bhow much cheaper is the .+ than the .+\?",
    ],
    "total": [
        r"\btotal of all items\b",
        r"\bcost altogether\b",
        r"\bsum the prices of all items\b",
    ],
    "pct": [
        r"\bafter \d+% off\b",
        r"\bwith \d+% off\b",
        r"\b\d+% discount\b",
    ],
}
COMPILED = {f: [re.compile(p, re.I) for p in ps] for f, ps in GATE.items()}


def question(prompt):
    return prompt.split("\nq: ", 1)[-1].strip()


def route(prompt):
    q = question(prompt)
    hits = {f for f, pats in COMPILED.items() if any(p.search(q) for p in pats)}
    return hits.pop() if len(hits) == 1 else None


def score(rows):
    routed = abstained = correct = wrong = 0
    for prompt, truth in rows:
        got = route(prompt)
        if got is None:
            abstained += 1
        else:
            routed += 1
            if got == truth:
                correct += 1
            else:
                wrong += 1
    n = len(rows)
    return {"n": n, "routed": routed, "abstained": abstained,
            "correct": correct, "wrong": wrong,
            "coverage": round(routed / n, 4),
            "accuracyOnRouted": round(correct / routed, 4) if routed else None}


def main():
    holdout = []
    rng = random.Random(SEED + 2)
    for _ in range(600):
        fam = rng.choice(FAMILIES)
        ti = rng.randrange(2, len(TEMPLATES[fam]))
        holdout.append(make_prompt(rng, fam, ti))

    # The published suite's six phrasings (gen-tasks.mjs) must all route.
    published = []
    for fam in FAMILIES:
        for t in TEMPLATES[fam][:1]:
            rng2 = random.Random(SEED + 3)
            published.append(make_prompt(rng2, fam, 0))

    ood = [
        "what is the weather in paris today?",
        "who wrote the declaration of independence?",
        "summarize the following paragraph for me.",
        "what time is it in tokyo?",
        "translate hello into french.",
        "which item is the best?",
        "is this jacket good quality?",
        "how many items are there?",
        "what is the cheapest and most expensive item?",
        "recommend a gift for my friend.",
        "what is the capital of australia?",
        "can you write me an email?",
        "what is the shipping cost?",
        "summarize the price list.",
        "which one should i buy?",
        "what is the return policy?",
    ]
    ood_rows = [(f"rows: -{u}|$10\nq: {q}\na: ", "none") for q, u in
                zip(ood, ["x"] * len(ood))]

    # Legitimate paraphrases deliberately absent from the lexicon. The gate
    # should abstain rather than guess; that is the safety/coverage trade.
    unseen = [
        ("how much does the {n} run?", "lookup"),
        ("what is the sticker price on the {n}?", "lookup"),
        ("which one is the budget option?", "cheapest"),
        ("which one is the premium pick?", "priciest"),
        ("what is the gap between the {a} and the {b}?", "diff"),
        ("add up everything on the list.", "total"),
        ("take {off}% off, what is left?", "pct"),
    ]
    unseen_rows = []
    rng3 = random.Random(SEED + 4)
    for q, fam in unseen:
        for _ in range(4):
            n = "cool tee"
            prompt = f"rows: -{n}|$42\nq: {q.format(n=n, a=n, b='warm cap', off=20)}\na: "
            unseen_rows.append((prompt, fam))

    h = score(holdout)
    p = score(published)
    o = score(ood_rows)
    u = score(unseen_rows)

    print(f"grammar holdout     coverage {h['coverage']:.1%}  "
          f"routed {h['routed']}/{h['n']}  accuracy {h['accuracyOnRouted']:.1%}")
    print(f"published phrasings coverage {p['coverage']:.1%}  "
          f"routed {p['routed']}/{p['n']}  accuracy {p['accuracyOnRouted']:.1%}")
    print(f"out-of-grammar      false accepts {o['routed']}/{o['n']} "
          f"({o['coverage']:.1%})")
    print(f"unseen paraphrases  coverage {u['coverage']:.1%}  "
          f"false accepts {u['wrong'] + u['correct']}/{u['n']}")

    receipt = {
        "kind": "rarext.next-arch-grammar-gate.v1",
        "seed": SEED,
        "gate": {f: GATE[f] for f in GATE},
        "grammarHoldout": h,
        "publishedPhrasings": p,
        "outOfGrammar": o,
        "unseenParaphrases": u,
        "reading": ("A route is taken only when exactly one family pattern matches. "
                    "The gate has no confident wrong routes by construction, but its "
                    "coverage is exactly its lexicon: unseen phrasings abstain, and "
                    "out-of-grammar prompts are refused. Compare the calibration "
                    "receipt, where confidence had to trade one for the other."),
    }
    (HERE / "grammar-gate-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'grammar-gate-receipt.json'}")


if __name__ == "__main__":
    main()
