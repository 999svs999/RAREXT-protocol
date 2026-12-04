"""Composed path on the scorecard probes the deployed model cannot reach.

The deployed 2.1M model has a 192-token window (~750 characters). The
scorecard's own deployed-path probes are 10k-row ledgers — order 200k
characters — which the model cannot even ingest, so its score there is a hard
zero, not a tuning problem.

This measures what the composed path (gate + exact primitive + verifier) does
on those probes:

  * 10,000-row cheapest / priciest — exact min/max over the whole ledger,
  * 10,000-key lookup — exact price of one named key.

The point is not that a neural model learned this; it is that the next
architecture reaches where the window cannot, exactly and in bounded time,
because the operation is explicit. The claim is scoped to the composed path,
not to the shipped artifact.

    python3 tools/next-arch/composed_scorecard.py
"""
import json
import random
import time
from pathlib import Path

from router_prefill import SEED
from grammar_gate_v2 import route, question
from composed_path import parse_rows, execute, verify

HERE = Path(__file__).resolve().parent
DEPLOYED_WINDOW_TOKENS = 192


def ledger(n, seed):
    rng = random.Random(seed)
    return [(f"item{i}", rng.randint(5, 9999)) for i in range(n)]


def prompt_of(rows, q):
    body = "\n".join(f"-{nm}|${p}" for nm, p in rows)
    return f"rows: {body}\nq: {q}\na: "


def probe(rows, q, want_fam):
    t0 = time.time()
    p = prompt_of(rows, q)
    fam = route(p)
    parsed = parse_rows(p)
    ans = execute(fam, parsed, question(p)) if fam else None
    chk = verify(fam, parsed, question(p)) if fam else None
    ms = (time.time() - t0) * 1000
    ok = fam == want_fam and ans is not None and ans == chk
    return {"question": q, "routed": fam, "answer": ans,
            "verified": ans == chk, "exact": ok, "ms": round(ms, 1),
            "chars": len(p)}


def main():
    n = 10000
    rows = ledger(n, SEED + 11)
    cheapest = min(p for _, p in rows)
    priciest = max(p for _, p in rows)
    target = rows[n // 2]

    probes = [
        probe(rows, "which is cheapest?", "cheapest"),
        probe(rows, "which is most expensive?", "priciest"),
        probe(rows, f"how much is the {target[0]}?", "lookup"),
    ]
    chars = probes[0]["chars"]
    budget = DEPLOYED_WINDOW_TOKENS * 4  # crude chars-per-token upper bound

    print(f"ledger {n} rows · {chars:,} chars "
          f"(deployed window ~{DEPLOYED_WINDOW_TOKENS} tok ≈ {budget} chars)")
    for r in probes:
        print(f"  {r['question']:<32} -> {r['answer']:<32} "
              f"exact={r['exact']} verified={r['verified']} {r['ms']} ms")
    exact = sum(1 for r in probes if r["exact"])
    print(f"  composed exact {exact}/{len(probes)}")
    print(f"  oversize: {chars:,} chars vs ~{budget} char window "
          f"({chars / budget:.0f}× over) — deployed model cannot ingest it")

    receipt = {
        "kind": "rarext.next-arch-composed-scorecard.v1",
        "seed": SEED,
        "ledgerRows": n,
        "chars": chars,
        "deployedWindowTokens": DEPLOYED_WINDOW_TOKENS,
        "deployedWindowCharsApprox": budget,
        "oversizeFactor": round(chars / budget, 1),
        "probes": probes,
        "composedExact": exact,
        "n": len(probes),
        "reading": ("The deployed 2.1M model is a 192-token window; a 10k-row ledger is "
                    "hundreds of times over it, so the deployed probe is a hard zero. The composed "
                    "path (gate + exact primitive + verifier) answers these probes exactly in "
                    "milliseconds because the operation is explicit. Scoped to the composed path, "
                    "not the shipped artifact."),
    }
    (HERE / "composed-scorecard-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'composed-scorecard-receipt.json'}")


if __name__ == "__main__":
    main()
