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
import torch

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


def decision_features(mn_digits, mx_digits, p_digits):
    """One-hot digit rows plus digit-wise signed differences — comparison from
    the difference vector is nearly linear-separable, the fair version of the
    decision problem (the model still has to LEARN to use them)."""
    d_mn = (p_digits - mn_digits).astype(np.float32)
    d_mx = (p_digits - mx_digits).astype(np.float32)
    return np.concatenate([mn_digits, mx_digits, p_digits, d_mn, d_mx])


def featurize_row(mn_onehot, mx_onehot, p_onehot):
    mn_idx = mn_onehot.reshape(DIGITS, 10).argmax(axis=1).astype(np.float32)
    mx_idx = mx_onehot.reshape(DIGITS, 10).argmax(axis=1).astype(np.float32)
    p_idx = p_onehot.reshape(DIGITS, 10).argmax(axis=1).astype(np.float32)
    return np.concatenate([mn_onehot, mx_onehot, p_onehot,
                           p_idx - mn_idx, p_idx - mx_idx])


def featurize(batch):
    mn = batch[:, :DIGITS * 10].reshape(-1, DIGITS, 10)
    mx = batch[:, DIGITS * 10:2 * DIGITS * 10].reshape(-1, DIGITS, 10)
    p = batch[:, 2 * DIGITS * 10:].reshape(-1, DIGITS, 10)
    return torch.from_numpy(np.stack(
        [featurize_row(mn[i].reshape(-1), mx[i].reshape(-1), p[i].reshape(-1))
         for i in range(len(batch))]).astype(np.float32))


def run_registers():
    import torch
    import torch.nn as nn

    # The first version regressed 8 output digits per update and composed to
    # exactness nowhere (0/5 at every depth): a soft map needs per-update
    # perfection, and 0.999^10000 ~ 0. The fix is architectural, not more
    # training — the network makes one DECISION per register (is the new price
    # the new min? the new max?), and the register mutation itself is an exact
    # select the harness performs. Copying cannot be off by a digit.
    torch.manual_seed(4242)
    raw_dim = 3 * DIGITS * 10
    feat_dim = raw_dim + 2 * DIGITS  # + signed digit differences
    hid = 128
    model = nn.Sequential(
        nn.Linear(feat_dim, hid), nn.ReLU(),
        nn.Linear(hid, hid), nn.ReLU(),
        nn.Linear(hid, 2),
    )

    X, ymin, ymax = register_dataset(4000, 8, 4242)
    # decision targets: did the new price take over the running extreme?
    new_prices = X[:, 2 * DIGITS * 10:].reshape(-1, DIGITS, 10).argmax(axis=2)
    old_min = X[:, :DIGITS * 10].reshape(-1, DIGITS, 10).argmax(axis=2)
    old_max = X[:, DIGITS * 10:2 * DIGITS * 10].reshape(-1, DIGITS, 10).argmax(axis=2)
    new_p = (new_prices * [1000, 100, 10, 1]).sum(axis=1)
    old_mn = (old_min * [1000, 100, 10, 1]).sum(axis=1)
    old_mx = (old_max * [1000, 100, 10, 1]).sum(axis=1)
    took_min = (new_p < old_mn).astype(np.float32)
    took_max = (new_p > old_mx).astype(np.float32)
    Yt = torch.from_numpy(np.stack([took_min, took_max], axis=1))
    Xt = featurize(X)  # noqa: F821 — defined above via featurize_row
    feat_dim = Xt.shape[1]
    pos_weight = torch.tensor([
        1.0 / max(took_min.mean(), 1e-6), 1.0 / max(took_max.mean(), 1e-6)])
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=0.01)
    loss_fn = nn.BCEWithLogitsLoss(pos_weight=pos_weight)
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

    # per-update decision accuracy on fresh held-out streams
    Xh, _, _ = register_dataset(500, 8, 999)
    with torch.no_grad():
        pred = (torch.sigmoid(model(featurize(Xh))) > 0.5).numpy()
    new_h = Xh[:, 2 * DIGITS * 10:].reshape(-1, DIGITS, 10).argmax(axis=2)
    mn_h = Xh[:, :DIGITS * 10].reshape(-1, DIGITS, 10).argmax(axis=2)
    mx_h = Xh[:, DIGITS * 10:2 * DIGITS * 10].reshape(-1, DIGITS, 10).argmax(axis=2)
    p_h = (new_h * [1000, 100, 10, 1]).sum(axis=1)
    a_h = (p_h < (mn_h * [1000, 100, 10, 1]).sum(axis=1))
    b_h = (p_h > (mx_h * [1000, 100, 10, 1]).sum(axis=1))
    bit_acc = float((pred[:, 0] == a_h).mean()), float((pred[:, 1] == b_h).mean())

    # held-out streams: compose decision + exact select over full ledgers.
    rng = random.Random(777)
    results = []
    for rows in (10, 100, 1000, 10000):
        trials, exact_runs = 5, 0
        for t in range(trials):
            prices = make_stream(rng, rows)
            mn = mx = prices[0]
            ok = True
            for p in prices[1:]:
                x = featurize(np.concatenate(
                    [price_digits(mn), price_digits(mx), price_digits(p)])[None])
                d = (torch.sigmoid(model(x))[0] > 0.5).tolist()
                # the mutation is an exact select on the learned decision
                if d[0]:
                    mn = p
                if d[1]:
                    mx = p
                if mn != min(mn, p) or mx != max(mx, p):
                    ok = False
                    break
            if ok and mn == min(prices) and mx == max(prices):
                exact_runs += 1
        results.append({"rows": rows, "exactRuns": exact_runs, "trials": trials,
                        "pct": round(100 * exact_runs / trials, 1)})
        print(f"  rows={rows:>6}: exact full-stream runs {exact_runs}/{trials}", flush=True)
    print(f"  held-out decision bits: min {bit_acc[0]:.6f} · max {bit_acc[1]:.6f}", flush=True)
    return {"trainSeconds": train_s, "streams": X.shape[0], "hidden": hid,
            "decisionBits": {"min": bit_acc[0], "max": bit_acc[1]},
            "design": "decision+exact-select, digit-difference features",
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
