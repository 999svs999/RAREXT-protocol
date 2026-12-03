"""Step 2 — the lookup memory, sized.

Step 1 proved exact aggregation composes to 10k rows when the mutation is
verified. Lookup is the other half of the grammar, and the capacity wall
(docs/AI-NEXT-ARCHITECTURE.md) says a fixed d² linear-attention state cannot
hold 10k exact associations with random keys. This measures whether
STRUCTURED keys beat that wall for the scorecard's own probe grammar
(`-item N`, counters 0..n-1), and extracts the sizing rule.

Key families, all queried with the exact stored key (the best case):

  random     — unit random keys (the wall's baseline)
  binary     — the counter's bits mapped to ±1 (d = ceil(log2 n)); close
               counters are hamming-1 apart, so interference is structured
  decimal    — one-hot digit codes (d = 4 x 10 = 40 effective)

Exact retrieval = the retrieved vector's nearest stored value is its own.

  python3 tools/next-arch/lookup_memory.py
"""
import json
import time
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
V_DIM = 32


def random_keys(n, d, rng):
    k = rng.standard_normal((n, d))
    return k / np.linalg.norm(k, axis=1, keepdims=True)


def binary_keys(n, d, rng):
    """Counter i -> ±1 vector over its bits, projected/padded into d dims."""
    bits = max(1, int(np.ceil(np.log2(max(n, 2)))))
    k = np.zeros((n, d), dtype=np.float32)
    for i in range(n):
        for b in range(bits):
            k[i, b % d] = 1.0 if (i >> b) & 1 else -1.0
    return k / np.linalg.norm(k, axis=1, keepdims=True)


def decimal_keys(n, d, rng):
    """Counter i -> one-hot decimal digits (40 dims), zero-padded into d."""
    k = np.zeros((n, d), dtype=np.float32)
    for i in range(n):
        s = f"{i:04d}"
        for pos, ch in enumerate(s):
            k[i, pos * 10 + int(ch)] = 1.0
    norm = np.linalg.norm(k, axis=1, keepdims=True)
    norm[norm == 0] = 1.0
    return k / norm


FAMILIES = {"random": random_keys, "binary": binary_keys, "decimal": decimal_keys}


def exact_rate(keys, values):
    S = keys.T @ values
    sims = keys @ S  # (n, v) — each stored key reads the whole store
    got = 0
    for i in range(keys.shape[0]):
        if int(np.argmax(values @ sims[i])) == i:
            got += 1
    return got / keys.shape[0]


def main():
    rng = np.random.default_rng(4242)
    grid = [(64, 100), (64, 1000), (256, 1000), (256, 5000),
            (1024, 5000), (1024, 10000), (4096, 10000), (16384, 10000)]
    results = []
    t0 = time.time()
    for d, n in grid:
        values = rng.standard_normal((n, V_DIM)).astype(np.float32)
        values /= np.linalg.norm(values, axis=1, keepdims=True)
        row = {"d": d, "store": n, "stateFloats": d * V_DIM}
        for name, gen in FAMILIES.items():
            if name == "decimal" and d < 40:
                row[name] = None
                continue
            keys = gen(n, d, rng)
            rate = round(100 * exact_rate(keys, values), 2)
            row[name] = rate
        results.append(row)
        cells = "  ".join(f"{k}={row[k]}%" for k in FAMILIES if row.get(k) is not None)
        print(f"  d={d:>5} n={n:>5} (state {d * V_DIM:>6} floats): {cells}", flush=True)
    out = {
        "kind": "rarext.next-arch-lookup.v1",
        "seed": 4242,
        "valueDim": V_DIM,
        "grid": results,
        "orthogonalityBound": "exact linear retrieval of n items needs n "
                              "mutually-near-orthogonal keys: n <= d is the "
                              "sizing rule; no key structure escapes it",
    }
    (HERE / "lookup-receipt.json").write_text(json.dumps(out, indent=1) + "\n")
    print(f"\nwrote {HERE / 'lookup-receipt.json'} ({round(time.time() - t0, 1)}s)", flush=True)


if __name__ == "__main__":
    main()
