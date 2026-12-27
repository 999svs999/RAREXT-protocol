"""Merge the FFN weights of a target checkpoint into a base checkpoint.

The v17 CPU probe (`gpu_train_diff.py --steps 3600 --batch 32 --tasks
diff,total ...`) produced `v17-runB-snap-3000.pt` with published diff 9/33
but pct 0/33 and priciest 31/33. Linearly blending the full model at 20%
keeps the diff gain but loses one pct item (pct 2/33). This merges ONLY the
FFN tensors (`gate`/`up`/`down` + `ffn_norm`) at lambda 0.08 and keeps every
attention/embedding/norm tensor from the base — measured to lift total
2→3 while keeping pct 3/33, diff 5/33 and priciest 32/33:

    python tools/entangle/merge_ffn.py \\
      --base tools/entangle/ctx-v10-snap-400.pt \\
      --target tools/entangle/v17-runB-snap-3000.pt \\
      --lambda-ffn 0.08 --out /tmp/v17-ffn08.pt

    RAREXT_PY=... python tools/entangle/export_ctx.py \\
      --ckpt /tmp/v17-ffn08.pt --chi 48 --skip-refine --out /tmp/v17-ffn08
    node tools/entangle/measure_candidate.mjs \\
      --candidate /tmp/v17-ffn08/entangled-factored-ctx.gguf

The export produces the 4,673,760-byte, 56-factor-pair ctx-512 artifact
(sha256 9621170af607df717af8eadbe0e9626b63d88c2e7ae5abc7c5c95cb32bcf4485)
that `scripts/promote-entangled.mjs` promoted at 111/200.
"""
import argparse
import sys
from pathlib import Path

import torch

HERE = Path(__file__).resolve().parent


def is_ffn(key):
    return any(s in key for s in (".gate.weight", ".up.weight", ".down.weight",
                                  "ffn_norm"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--target", required=True)
    ap.add_argument("--lambda-ffn", type=float, default=0.08)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    base = torch.load(args.base, map_location="cpu")
    target = torch.load(args.target, map_location="cpu")
    if base["config"] != target["config"]:
        raise SystemExit("base and target configs differ")
    state = {}
    for key, b in base["state"].items():
        t = target["state"][key]
        lam = args.lambda_ffn if is_ffn(key) else 0.0
        state[key] = ((1.0 - lam) * b.float() + lam * t.float()).to(b.dtype)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    torch.save({"config": base["config"], "state": state}, args.out)
    print(f"wrote {args.out} (FFN lambda {args.lambda_ffn})")


if __name__ == "__main__":
    main()
