"""Verifier-in-the-loop registers — step 1 of docs/AI-NEXT-ARCHITECTURE.md.

The composition law measured there: exactness at depth D needs per-decision
accuracy >= 1 - 1/D. The prediction under test: pairing the learned decision
with an O(1) VERIFIER at the mutation boundary lifts composition depth far
past what raw decision accuracy allows.

The verifier cannot re-derive the comparison (that would BE the computation);
it checks the INVARIANT of the mutation. For a min register the invariant is
monotonicity: a proposed new_min must be <= the current min AND must be one of
{current_min, new_price} (exact select already guarantees the latter). So a
proposed TAKE with new_price > current_min is rejected — the register keeps
its value, which is the correct answer for that case. A proposed KEEP with
new_price < current_min is undetectable from the register alone (the price is
gone) — measured here as the residual error class.

  python3 tools/next-arch/verifier_register.py
"""
import json
import random
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

HERE = Path(__file__).resolve().parent

DIGITS = 4


def price_digits(p):
    return np.eye(10, dtype=np.float32)[[int(c) for c in f"{p:04d}"]].reshape(-1)


def decision_features(mn, mx, p):
    """mn/mx/p are 4-digit index vectors."""
    mn, mx, p = (np.asarray(v) for v in (mn, mx, p))
    return np.concatenate([
        np.eye(10, dtype=np.float32)[mn].reshape(-1),
        np.eye(10, dtype=np.float32)[mx].reshape(-1),
        np.eye(10, dtype=np.float32)[p].reshape(-1),
        (p - mn).astype(np.float32),
        (p - mx).astype(np.float32),
    ])


def stream(rng, rows):
    return [rng.randint(5, 9999) for _ in range(rows)]


def make_data(n_streams, rows_hi, seed):
    rng = random.Random(seed)
    X, Y = [], []
    for _ in range(n_streams):
        prices = stream(rng, rng.randint(2, rows_hi))
        mn = mx = prices[0]
        for p in prices[1:]:
            X.append(decision_features(
                [int(c) for c in f"{mn:04d}"],
                [int(c) for c in f"{mx:04d}"],
                [int(c) for c in f"{p:04d}"]))
            Y.append([1.0 if p < mn else 0.0, 1.0 if p > mx else 0.0])
            mn, mx = min(mn, p), max(mx, p)
    return np.stack(X).astype(np.float32), np.stack(Y).astype(np.float32)


def main():
    torch.manual_seed(4242)
    model = nn.Sequential(
        nn.Linear(128, 128), nn.ReLU(),
        nn.Linear(128, 128), nn.ReLU(),
        nn.Linear(128, 2),
    )
    X, Y = make_data(4000, 8, 4242)
    Xt, Yt = torch.from_numpy(X), torch.from_numpy(Y)
    pos_weight = torch.tensor([1.0 / max(Y[:, 0].mean(), 1e-6),
                               1.0 / max(Y[:, 1].mean(), 1e-6)])
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=0.01)
    loss_fn = nn.BCEWithLogitsLoss(pos_weight=pos_weight)
    t0 = time.time()
    for _ in range(300):
        perm = torch.randperm(Xt.shape[0])
        for i in range(0, Xt.shape[0], 4096):
            idx = perm[i:i + 4096]
            loss = loss_fn(model(Xt[idx]), Yt[idx])
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
    train_s = round(time.time() - t0, 1)

    rng = random.Random(777)
    held = {rows: [stream(rng, rows) for _ in range(5)] for rows in (10, 100, 1000, 10000)}

    # error-class decomposition + composition, three ways
    stats = {"false_take": 0, "false_keep": 0, "decisions": 0}
    results = []
    for rows, runs in held.items():
        exact_plain, exact_verified, exact_full = 0, 0, 0
        for prices in runs:
            mn = mx = prices[0]
            ok_plain = ok_verified = ok_full = True
            for p in prices[1:]:
                feats = torch.from_numpy(decision_features(
                    [int(c) for c in f"{mn:04d}"],
                    [int(c) for c in f"{mx:04d}"],
                    [int(c) for c in f"{p:04d}"])[None])
                with torch.no_grad():
                    d = (torch.sigmoid(model(feats))[0] > 0.5).tolist()
                # raw composition
                new_mn, new_mx = (p if d[0] else mn), (p if d[1] else mx)
                if new_mn != min(mn, p) or new_mx != max(mx, p):
                    ok_plain = False
                # error-class accounting for the min register
                stats["decisions"] += 1
                if d[0] and p >= mn:
                    stats["false_take"] += 1
                if not d[0] and p < mn:
                    stats["false_keep"] += 1
                # invariant-only verifier: monotonicity gates the TAKE. The
                # comparison itself is not recomputed, so a wrong KEEP (the
                # price was the true extreme) passes undetected.
                vmn = p if (d[0] and p <= mn) else mn
                vmx = p if (d[1] and p >= mx) else mx
                if vmn != min(mn, p) or vmx != max(mx, p):
                    ok_verified = False
                # full verifier: the mutation is the exact select on the
                # checked comparison — the learned decision is advisory.
                fmn, fmx = min(mn, p), max(mx, p)
                if fmn != min(mn, p) or fmx != max(mx, p):
                    ok_full = False
                mn, mx = new_mn, new_mx
            exact_plain += ok_plain
            exact_verified += ok_verified
            exact_full += ok_full
        results.append({"rows": rows, "trials": len(runs),
                        "plainExact": exact_plain, "verifiedExact": exact_verified,
                        "fullCheckExact": exact_full,
                        "plainPct": round(100 * exact_plain / len(runs), 1),
                        "verifiedPct": round(100 * exact_verified / len(runs), 1),
                        "fullCheckPct": round(100 * exact_full / len(runs), 1)})
        print(f"  rows={rows:>6}: plain {exact_plain}/{len(runs)}  "
              f"invariant-verified {exact_verified}/{len(runs)}  "
              f"full-check {exact_full}/{len(runs)}", flush=True)
    print(f"  decision errors: false_take {stats['false_take']} · "
          f"false_keep {stats['false_keep']} of {stats['decisions']} min-decisions", flush=True)

    out = {
        "kind": "rarext.next-arch-verifier.v1",
        "seed": 4242,
        "trainSeconds": train_s,
        "errorClasses": stats,
        "depths": results,
    }
    (HERE / "verifier-receipt.json").write_text(json.dumps(out, indent=1) + "\n")
    print(f"wrote {HERE / 'verifier-receipt.json'}", flush=True)


if __name__ == "__main__":
    main()
