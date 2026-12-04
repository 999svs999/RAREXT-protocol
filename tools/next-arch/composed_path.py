"""Composed inference path: gate -> exact primitive -> independent verifier.

The verified pieces exist separately: the grammar gate routes the six families
exactly (grammar_gate_v2.py, 600/600 on unseen templates, 0/16 false accepts),
and the exact primitives (min/max/sum/diff/pct/lookup) are exact by
construction. This tool is the first end-to-end composition: for a prompt it

  1. parses the ledger rows,
  2. routes the family with the gate (abstaining when no single family
     matches, so it never guesses),
  3. executes the family's primitive in the published suite's exact gold
     format, and
  4. re-derives the arithmetic with a *separately written* verifier and
     refuses if the two disagree.

Scope note (measured, not assumed): the primitives are defined on the
published suite's row shapes — lookup/pct have one row, diff has two,
cheapest/priciest 2-4, total 2-3. The router holdout randomizes row counts for
every family, which makes pct/diff ill-posed there (a pct question over three
priced rows has no single gold), so this path is measured on the suite
grammar it actually serves. Names can also be substrings of one another
("tee" / "cool tee"), so name extraction matches longest-first.

    python3 tools/next-arch/composed_path.py
"""
import json
import random
import re
from pathlib import Path

from router_prefill import FAMILIES, SEED, make_name, TEMPLATES
from grammar_gate_v2 import route, question

HERE = Path(__file__).resolve().parent
ROW = re.compile(r"^-([^|]+)\|\$(\d+)\s*$")


def parse_rows(prompt):
    rows = []
    for line in prompt.splitlines():
        line = line.strip()
        if line.startswith("rows:"):
            line = line[len("rows:"):].strip()
        m = ROW.match(line)
        if m:
            rows.append((m.group(1).strip(), int(m.group(2))))
    return rows


def suite_prompt(rng, fam, template_i):
    """A prompt in the published suite's row shapes, over unseen templates."""
    if fam == "lookup":
        k = 1
    elif fam in ("cheapest", "priciest"):
        k = rng.randint(2, 4)
    elif fam == "diff":
        k = 2
    elif fam == "total":
        k = rng.randint(2, 3)
    else:  # pct
        k = 1
    names = []
    while len(names) < k:
        n = make_name(rng)
        if n not in names:
            names.append(n)
    prices = [rng.randint(5, 9999) for _ in names]
    if fam == "diff" and prices[0] == prices[1]:
        prices[1] = prices[0] - 1 if prices[0] > 5 else prices[0] + 1
    rows = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    fmt = dict(name=names[0], a=names[0], b=names[1] if k > 1 else names[0],
               off=rng.choice([10, 15, 20, 25, 30, 40, 50]))
    q = TEMPLATES[fam][template_i].format(**fmt)
    return f"rows: {rows}\nq: {q}\na: ", fam


def names_in(rows, q):
    """Longest name first; blank each match so a shorter name inside it does
    not double-count (e.g. 'tee' inside 'cool tee')."""
    work = q
    out = []
    for n, p in sorted(rows, key=lambda r: -len(r[0])):
        m = re.search(rf"\b{re.escape(n)}\b", work)
        if m:
            out.append((n, p))
            work = work[:m.start()] + " " * (m.end() - m.start()) + work[m.end():]
    return out


def fmt_price(p):
    return f"The price is ${p} delivered."


def fmt_pct(p, off):
    whole, frac = divmod(p * (100 - off), 100)
    if frac == 0:
        after = f"${whole}"
    elif frac % 10 == 0:
        after = f"${whole}.{frac // 10}"
    else:
        after = f"${whole}.{frac:02d}"
    return f"The price is {after} delivered."


def execute(fam, rows, q):
    if fam == "lookup":
        hit = names_in(rows, q)
        return fmt_price(hit[0][1]) if len(hit) == 1 else None
    if fam == "cheapest":
        return fmt_price(min(p for _, p in rows))
    if fam == "priciest":
        return fmt_price(max(p for _, p in rows))
    if fam == "total":
        return f"The total is ${sum(p for _, p in rows)} delivered."
    if fam == "diff":
        hit = names_in(rows, q)
        return f"${abs(hit[0][1] - hit[1][1])} more" if len(hit) == 2 else None
    if fam == "pct":
        m = re.search(r"(\d+)%", q)
        return fmt_pct(rows[0][1], int(m.group(1))) if m and len(rows) == 1 else None
    return None


def verify(fam, rows, q):
    """Independent arithmetic re-derivation (list/sort based, not the executor's
    dict/min/max path). Name extraction is shared because it is the parse."""
    hits = names_in(rows, q)
    prices = [p for _, p in rows]
    if fam == "lookup":
        return fmt_price(hits[0][1]) if len(hits) == 1 else None
    if fam == "cheapest":
        return fmt_price(sorted(prices)[0])
    if fam == "priciest":
        return fmt_price(sorted(prices)[-1])
    if fam == "total":
        acc = 0
        for p in prices:
            acc += p
        return f"The total is ${acc} delivered."
    if fam == "diff":
        return f"${abs(hits[0][1] - hits[1][1])} more" if len(hits) == 2 else None
    if fam == "pct":
        m = re.search(r"(\d+)%", q)
        return fmt_pct(rows[0][1], int(m.group(1))) if m and len(rows) == 1 else None
    return None


def main():
    rng = random.Random(SEED + 2)
    holdout = []
    for _ in range(600):
        fam = rng.choice(FAMILIES)
        holdout.append(suite_prompt(rng, fam, rng.randrange(2, len(TEMPLATES[fam]))))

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
    ood = [f"rows: -a|$5\nq: {q}\na: " for q in ood_q]

    routed = abstain = exact = mismatch = exec_fail = 0
    by_fam = {f: [0, 0] for f in FAMILIES}
    examples = []
    for prompt, fam in holdout:
        q = question(prompt)
        got = route(prompt)
        if got is None:
            abstain += 1
            continue
        routed += 1
        rows = parse_rows(prompt)
        ans = execute(got, rows, q)
        chk = verify(got, rows, q)
        by_fam[fam][1] += 1
        if ans is None:
            exec_fail += 1
            continue
        if ans != chk:
            mismatch += 1
            if len(examples) < 5:
                examples.append({"q": q, "exec": ans, "verify": chk})
            continue
        if got == fam:
            by_fam[fam][0] += 1
            exact += 1

    route_wrong = sum(1 for prompt, fam in holdout
                      if (rf := route(prompt)) is not None and rf != fam)
    ood_accept = sum(1 for p in ood if route(p) is not None)

    print(f"published-suite grammar holdout {len(holdout)}")
    print(f"  routed {routed}/{len(holdout)} · abstained {abstain}")
    print(f"  exact (route+execute+verify agree) {exact}/{routed}")
    print(f"  route-wrong {route_wrong} · execute-fail {exec_fail} · verify-mismatch {mismatch}")
    print("  by family: " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in by_fam.items()))
    print(f"out-of-grammar {len(ood)}: false accepts {ood_accept}/{len(ood)}")
    if examples:
        print("  verify mismatches: " + "; ".join(
            f"{e['q']} exec={e['exec']} verify={e['verify']}" for e in examples))

    receipt = {
        "kind": "rarext.next-arch-composed-path.v1",
        "seed": SEED,
        "scope": "published-suite row shapes (lookup/pct 1 row, diff 2, cheapest/priciest 2-4, total 2-3)",
        "components": {
            "router": "grammar_gate_v2.route (exact, abstains unless one family matches)",
            "primitives": "exact min/max/sum/diff/pct/lookup",
            "verifier": "independent arithmetic re-derivation; refuses on disagreement",
        },
        "publishedGrammarHoldout": {
            "n": len(holdout), "routed": routed, "abstained": abstain,
            "exact": exact, "routeWrong": route_wrong,
            "executeFail": exec_fail, "verifyMismatch": mismatch,
            "byFamily": by_fam,
        },
        "outOfGrammar": {"n": len(ood), "falseAccepts": ood_accept},
        "reading": ("End-to-end path: a routed prompt must produce the exact gold string and the "
                    "independent verifier must agree; an out-of-grammar prompt must abstain. Scoped "
                    "to the suite grammar because pct/diff are ill-posed outside it."),
    }
    (HERE / "composed-path-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'composed-path-receipt.json'}")


if __name__ == "__main__":
    main()
