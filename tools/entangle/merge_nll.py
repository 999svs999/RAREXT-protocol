"""Merge the NLL-guided blend into the shipped ctx-512 checkpoint.

The teacher-forced NLL search (`gate`, `up`, `ffn_norm` global, `down` per
layer) selected a blend that holds pct 3/33 and total 3/33 while lifting diff
toward the target snapshot. Swept over `v17-runB` snapshots with the base
lambdas, `snap-1800` reached diff 8/33 (114/200 intermediate). Scaling that
recipe to 1.5x and relaxing `gate` 0.15->0.10 lifts diff to 9/33 while
holding pct 3/33 and total 3/33: 115/200, page 14/14. This script applies
the exact same selector as the search (`likelihood.blend_state`): per-tensor
tag lambdas win over per-layer lambdas; attention, embeddings and the final
norm stay at the base.

    python tools/entangle/merge_nll.py \
      --base tools/entangle/ctx-v10-snap-400.pt \
      --target tools/entangle/v17-runB-snap-1800.pt \
      --lambdas '{"gate":0.1,"up":0.15,"ffn_norm":0.45,
                  "ffn:0":0.075,"ffn:1":0.6,"ffn:2":0.075,
                  "ffn:4":0.075,"ffn:7":0.3}' \
      --out /tmp/v17-nll-t1800-115.pt

Then export and gate:

    RAREXT_PY=... python tools/entangle/export_ctx.py \
      --ckpt /tmp/v17-nll-t1800-115.pt --chi 48 --skip-refine --out /tmp/v17-nll-t1800-115
    node tools/entangle/measure_candidate.mjs \
      --candidate /tmp/v17-nll-t1800-115/entangled-factored-ctx.gguf

The export produces the 4,673,760-byte, 56-factor-pair ctx-512 artifact
(sha256 e7c6bc96a0b3c67b9ed9cb8d04c9b1134ca0173b217558e8f7635f0c5af29e04)
that `scripts/promote-entangled.mjs` promoted at 115/200
(lookup 34, cheapest 34, priciest 32, diff 9, total 3, pct 3). The same
recipe with the base lambdas (`gate` 0.1, `up` 0.1, `ffn_norm` 0.3,
`ffn:0` 0.05, `ffn:1` 0.4, `ffn:2` 0.05, `ffn:4` 0.05, `ffn:7` 0.2) was
the 114/200 intermediate toward snap-1800
(sha256 0424846981b9caa0a961e7ab07a1af3ad66c4869cb32f61177d837af6634ae60),
and toward `v17-runB-snap-3000.pt` the prior 113/200 intermediate
(sha256 59c9e635c5286c2b5f518a7a049aed9b6b4c84c2d1d35ecc4cc5adf6508dbf31).
"""
import argparse
import json
from pathlib import Path

import torch

TAG_GROUPS = (
    (".gate.weight", "gate"),
    (".up.weight", "up"),
    (".down.weight", "down"),
    ("ffn_norm", "ffn_norm"),
)


def is_attn(key):
    return any(s in key for s in (".q.weight", ".k.weight", ".v.weight", ".o.weight", "attn_norm"))


def is_ffn(key):
    return any(s in key for s in (".gate.weight", ".up.weight", ".down.weight", "ffn_norm"))


def is_emb(key):
    return key in ("emb.weight", "norm.weight")


def lambda_for(key, lambdas):
    layer = key.split(".")[1] if key.startswith("blocks.") else "top"
    group = "attn" if is_attn(key) else "ffn" if is_ffn(key) else "emb" if is_emb(key) else "other"
    lam = lambdas.get(key)
    if lam is None:
        for tag, tname in TAG_GROUPS:
            if tag in key:
                lam = lambdas.get(f"{tname}:{layer}")
                if lam is None:
                    lam = lambdas.get(tname)
                break
    if lam is None:
        lam = lambdas.get(f"{group}:{layer}")
    if lam is None:
        lam = lambdas.get(group)
    if lam is None:
        lam = lambdas.get(layer)
    if lam is None:
        lam = lambdas.get("default", 0.0)
    return float(lam)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--target", required=True)
    ap.add_argument("--lambdas", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    lambdas = json.loads(args.lambdas)
    base = torch.load(args.base, map_location="cpu")
    target = torch.load(args.target, map_location="cpu")
    if base["config"] != target["config"]:
        raise SystemExit("base and target configs differ")
    state = {}
    for key, b in base["state"].items():
        t = target["state"][key]
        lam = lambda_for(key, lambdas)
        state[key] = ((1.0 - lam) * b.float() + lam * t.float()).to(b.dtype)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    torch.save({"config": base["config"], "state": state}, args.out)
    print(f"wrote {args.out} ({len(lambdas)} lambda coordinate(s))")


if __name__ == "__main__":
    main()
