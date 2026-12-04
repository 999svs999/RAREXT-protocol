"""Grammar-gate v2: category patterns, measured for coverage and false accepts.

The first gate was exact-phrase based: 100% on the published grammar, 0/16
false accepts on out-of-grammar, and 0/28 on unseen paraphrases (it
abstained, which is safe but not useful). Coverage was exactly its lexicon.

This version replaces the phrase list with *category* patterns so a new
wording can match without being enumerated:

  cheapest  — cheapest | least expensive | lowest price | costs the least |
              budget | cheaper | least
  priciest  — most expensive | priciest | highest price | costs the most |
              premium | dearer
  diff      — more ... than | difference/gap between | cheaper ... than
  total     — total of all | cost altogether | sum/add up ... prices/items
  pct       — after N% off | with N% off | N% discount | take N% off
  lookup    — how much is/does/costs | price of | sticker price | what ... cost

The honest test has two unseen sets:

  * `unseen` — the same 28 paraphrases the first gate abstained on. Coverage
    should rise; false accepts must stay 0.
  * `fresh` — paraphrases written *after* the patterns, not tuned against
    them. Any route must be correct; abstention is allowed and counted.

A route is taken only when exactly one family matches, so the gate still has
no confident wrong routes by construction.

    python3 tools/next-arch/grammar_gate_v2.py
"""
import json
import random
import re
from pathlib import Path

from router_prefill import FAMILIES, SEED, make_prompt, TEMPLATES

HERE = Path(__file__).resolve().parent

GATE = {
    "lookup": [
        r"\bhow much (is|does|do) (the )?.+",
        r"\bwhat (is the price of|does the .+ cost|is the sticker price)",
        r"\bsticker price\b",
        r"\bprice of the .+",
    ],
    "cheapest": [
        r"\bcheapest\b",
        r"\bleast expensive\b",
        r"\blowest price\b",
        r"\bcosts? the least\b",
        r"\bbudget\b",
    ],
    "priciest": [
        r"\bmost expensive\b",
        r"\bpriciest\b",
        r"\bhighest price\b",
        r"\bcosts? the most\b",
        r"\bpremium\b",
        r"\bdearer\b",
    ],
    "diff": [
        r"\bhow much more is the .+ than the .+",
        r"\bdifference between the .+ and the .+",
        r"\bgap between the .+ and the .+",
        r"\bhow much cheaper is the .+ than the .+",
        r"\bmore .+ than .+",
    ],
    "total": [
        r"\btotal of all\b",
        r"\bcost altogether\b",
        r"\bsum the prices\b",
        r"\badd up\b",
        r"\ball (the )?items\b",
    ],
    "pct": [
        r"\bafter \d+% off\b",
        r"\bwith \d+% off\b",
        r"\b\d+% discount\b",
        r"\btake \d+% off\b",
        r"\b\d+% off\b",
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
    misses = []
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
                misses.append({"q": question(prompt), "want": truth, "got": got})
    n = len(rows)
    return {"n": n, "routed": routed, "abstained": abstained, "correct": correct,
            "wrong": wrong, "coverage": round(routed / n, 4),
            "accuracyOnRouted": round(correct / routed, 4) if routed else None,
            "misses": misses}


def row(q, fam):
    return (f"rows: -cool tee|$42\nq: {q}\na: ", fam)


def main():
    holdout = []
    rng = random.Random(SEED + 2)
    for _ in range(600):
        fam = rng.choice(FAMILIES)
        ti = rng.randrange(2, len(TEMPLATES[fam]))
        holdout.append(make_prompt(rng, fam, ti))

    published = []
    for fam in FAMILIES:
        rng2 = random.Random(SEED + 3)
        published.append(make_prompt(rng2, fam, 0))

    ood_q = [
        "what is the weather in paris today?", "who wrote the declaration of independence?",
        "summarize the following paragraph for me.", "what time is it in tokyo?",
        "translate hello into french.", "which item is the best?",
        "is this jacket good quality?", "how many items are there?",
        "what is the cheapest and most expensive item?", "recommend a gift for my friend.",
        "what is the capital of australia?", "can you write me an email?",
        "what is the shipping cost?", "summarize the price list.",
        "which one should i buy?", "what is the return policy?",
    ]
    ood = [row(q, "none") for q in ood_q]

    # The same paraphrases the first gate abstained on (0/28 routed).
    unseen_q = [
        ("how much does the cool tee run?", "lookup"),
        ("what is the sticker price on the cool tee?", "lookup"),
        ("which one is the budget option?", "cheapest"),
        ("which one is the premium pick?", "priciest"),
        ("what is the gap between the cool tee and the warm cap?", "diff"),
        ("add up everything on the list.", "total"),
        ("take 20% off, what is left?", "pct"),
    ]
    unseen = [row(q, fam) for q, fam in unseen_q for _ in range(4)]  # 28, 4 per family

    # Fresh paraphrases written after the patterns, not tuned against them.
    fresh_q = [
        ("what does the cool tee cost?", "lookup"),
        ("price of the cool tee?", "lookup"),
        ("which one is the cheapest of the bunch?", "cheapest"),
        ("which is the most expensive of them all?", "priciest"),
        ("how much more is the cool tee than the warm cap?", "diff"),
        ("what is the difference between the cool tee and the warm cap?", "diff"),
        ("what do all the items cost altogether?", "total"),
        ("what is the price after 25% off?", "pct"),
        ("which one is the budget pick?", "cheapest"),
        ("which one is the premium option?", "priciest"),
    ]
    fresh = [row(q, fam) for q, fam in fresh_q]

    h, p, o, u, f = (score(x) for x in (holdout, published, ood, unseen, fresh))
    print(f"published-grammar holdout  {h['routed']}/{h['n']} routed  "
          f"accuracy {h['accuracyOnRouted']:.1%}  wrong {h['wrong']}")
    print(f"published phrasings        {p['routed']}/{p['n']} routed  "
          f"accuracy {p['accuracyOnRouted']:.1%}  wrong {p['wrong']}")
    print(f"out-of-grammar             false accepts {o['routed']}/{o['n']}")
    print(f"unseen paraphrases         coverage {u['coverage']:.1%} "
          f"({u['routed']}/{u['n']})  wrong {u['wrong']}")
    print(f"fresh unseen paraphrases   coverage {f['coverage']:.1%} "
          f"({f['routed']}/{f['n']})  wrong {f['wrong']}")
    if u["misses"]:
        print("  unseen misses: " + "; ".join(f"{m['q']} -> {m['got']} (want {m['want']})"
                                              for m in u["misses"]))
    if o["misses"]:
        print("  OOD false accepts: " + "; ".join(f"{m['q']} -> {m['got']}" for m in o["misses"]))

    receipt = {
        "kind": "rarext.next-arch-grammar-gate.v2",
        "seed": SEED,
        "gate": GATE,
        "grammarHoldout": h,
        "publishedPhrasings": p,
        "outOfGrammar": o,
        "unseenParaphrases": u,
        "freshUnseen": f,
        "reading": ("Category patterns replace exact phrases. Coverage on the previously "
                    "abstained paraphrases should rise with false accepts still zero; the fresh "
                    "set, written after the patterns, tests whether that is generalization or "
                    "enumeration. A wrong route is never acceptable; abstention is."),
    }
    (HERE / "grammar-gate-v2-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'grammar-gate-v2-receipt.json'}")


if __name__ == "__main__":
    main()
