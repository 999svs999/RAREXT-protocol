"""The register experiment — first measured brick of the next architecture.

Two questions decide whether the context axis can be WON rather than merely
extended (see docs/AI-CONTEXT-EXTENSION.md, "What winning the axis would
actually take"):

  A. Capacity wall — a fixed d² linear-attention state as an associative
     store: how fast does exact retrieval collapse as the store grows? This
     sizes the lookup memory the new architecture needs.

  B. Exact aggregation registers — a LEARNED update network with the register
     state explicit in its input (not hidden in activations): can it maintain
     exact running min/max over ledger streams at depths the deployed 2.1M
     transformer cannot see at all (10,000 rows / ~227,720 chars — the
     scorecard's own deployed-path probe)?

Both are measured, written to receipts, and make no shipped-artifact claim:
this is the design evidence for the next model, not a promoted one.

  python3 tools/next-arch/register_experiment.py
"""
import json
import random
import time
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]

# ── shared ledger grammar (mirrors agents/self-evolve task.py / the trainer) ──
WORDS = [
    "BAPE", "STA", "BABY", "MILO", "SHARK", "TEE", "HOODIE", "CREW", "SOCKS",
    "CAP", "BOX", "GIFT", "QUILTED", "VEST", "DOWN", "SHORTS", "PANTS", "JACKET",
    "CAMO", "BIG", "APE", "HEAD", "CITY", "TIGER", "COLLEGE", "STORE", "LOW",
    "HIGH", "WHITE", "BLACK", "GREY", "NAVY", "RED", "MEGA", "MINI", "CLASSIC",
]
PRICE_LO, PRICE_HI = 5, 9999
DIGITS = 4  # prices are 1-4 digits; fixed-width zero-padded


def price_digits(p):
    """Price as 4 one-hot digit rows (thousands..units)."""
    s = f"{p:04d}"
    return np.eye(10, dtype=np.float32)[[int(c) for c in s]].reshape(-1)


def digits_to_price(rows_onehot):
    d = rows_onehot.reshape(DIGITS, 10).argmax(axis=1)
    return int("".join(str(x) for x in d))


# ── A. capacity wall: linear-attention state as an associative store ─────────
def capacity_wall():
    """Store n (name → price) pairs in one d×v linear-attention state
    S = Σ k_i v_iᵀ, query with the exact stored key, and ask whether the
    price vocabulary argmax recovers the stored price. Random unit keys are
    the BEST case for interference — real learned keys cannot beat them."""
    rng = np.random.default_rng(4242)
    v_dim = 32  # price value embedding dim
    results = []
    for d in (128, 512):
        for n in (32, 128, 512, 2048, 8192):
            keys = rng.standard_normal((n, d)).astype(np.float32)
            keys /= np.linalg.norm(keys, axis=1, keepdims=True)
            values = rng.standard_normal((n, v_dim)).astype(np.float32)
            values /= np.linalg.norm(values, axis=1, keepdims=True)
            S = keys.T @ values  # the entire memory: d × v floats
            sims = keys @ S  # (n, v): each stored key reads the whole store
            # exact retrieval = the retrieved vector is closest to ITS value
            # among all stored values (the answer must be THE row's price)
            got = 0
            for i in range(n):
                j = int(np.argmax(values @ sims[i]))
                if j == i:
                    got += 1
            results.append({"d": d, "store": n, "stateFloats": int(S.size),
                            "exact": got, "n": n, "pct": round(100 * got / n, 2)})
            print(f"  d={d:>4}  store={n:>5}  state={S.size:>7} floats  "
                  f"exact {got}/{n} ({100 * got / n:.2f}%)", flush=True)
    return results


# ── B. learned exact aggregation registers ───────────────────────────────────
def make_stream(rng, rows):
    """A ledger stream: rows of (name, price); the queries the grammar asks."""
    prices = [rng.randint(PRICE_LO, PRICE_HI) for _ in range(rows)]
    return prices


def register_dataset(n_streams, rows_hi, seed):
    """(min, max, new_price) → (new_min, new_max) update triples drawn from
    real ledger streams of 2..rows_hi rows — the training distribution."""
    rng = random.Random(seed)
    X, ymin, ymax = [], [], []
    for _ in range(n_streams):
        prices = make_stream(rng, rng.randint(2, rows_hi))
        mn = mx = prices[0]
        for p in prices[1:]:
            X.append(np.concatenate([price_digits(mn), price_digits(mx), price_digits(p)]))
            ymin.append(price_digits(min(mn, p)))
            ymax.append(price_digits(max(mx, p)))
            mn, mx = min(mn, p), max(mx, p)
    return (np.stack(X).astype(np.float32),
            np.stack(ymin).astype(np.float32),
            np.stack(ymax).astype(np.float32))


def run_registers():
    import torch
    import torch.nn as nn

    torch.manual_seed(4242)
    in_dim = 3 * DIGITS * 10
    hid = 128
    model = nn.Sequential(
        nn.Linear(in_dim, hid), nn.ReLU(),
        nn.Linear(hid, hid), nn.ReLU(),
        nn.Linear(hid, 2 * DIGITS * 10),
    )
    X, ymin, ymax = register_dataset(4000, 8, 4242)
    # targets: concatenated one-hot digit distributions
    Y = np.concatenate([ymin, ymax], axis=1).astype(np.float32)
    Xt = torch.from_numpy(X)
    Yt = torch.from_numpy(Y)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=0.01)
    loss_fn = nn.BCEWithLogitsLoss()
    t0 = time.time()
    for epoch in range(300):
        perm = torch.randperm(Xt.shape[0])
        for i in range(0, Xt.shape[0], 4096):
            idx = perm[i:i + 4096]
            loss = loss_fn(model(Xt[idx]), Yt[idx])
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
    train_s = round(time.time() - t0, 1)

    # held-out streams: compose the learned update over full ledgers. Any
    # single wrong digit at any row poisons every later answer — exactness at
    # depth D means the update was exact at every one of the D rows.
    rng = random.Random(777)
    results = []
    for rows in (10, 100, 1000, 10000):
        trials, exact_runs, max_err = 5, 0, 0
        for t in range(trials):
            prices = make_stream(rng, rows)
            mn = mx = prices[0]
            ok = True
            for p in prices[1:]:
                x = torch.from_numpy(np.concatenate(
                    [price_digits(mn), price_digits(mx), price_digits(p)])[None])
                out = model(x)[0].reshape(2, DIGITS, 10).argmax(axis=2)
                new_min = int("".join(map(str, out[0].tolist())))
                new_max = int("".join(map(str, out[1].tolist())))
                if new_min != min(mn, p) or new_max != max(mx, p):
                    ok = False
                    max_err += 1
                    break
                mn, mx = new_min, new_max
            # the composed answer must also match the true extremes exactly
            if ok and mn == min(prices) and mx == max(prices):
                exact_runs += 1
        results.append({"rows": rows, "exactRuns": exact_runs, "trials": trials,
                        "pct": round(100 * exact_runs / trials, 1)})
        print(f"  rows={rows:>6}: exact full-stream runs {exact_runs}/{trials}", flush=True)
    return {"trainSeconds": train_s, "streams": X.shape[0], "hidden": hid,
            "depths": results}


def main():
    print("A. capacity wall — linear-attention state as an associative store", flush=True)
    wall = capacity_wall()
    print("\nB. learned exact aggregation registers", flush=True)
    regs = run_registers()
    out = {
        "kind": "rarext.next-arch-register.v1",
        "seed": 4242,
        "capacityWall": wall,
        "registers": regs,
    }
    (HERE / "register-receipt.json").write_text(json.dumps(out, indent=1) + "\n")
    print(f"\nwrote {HERE / 'register-receipt.json'}", flush=True)


if __name__ == "__main__":
    main()
