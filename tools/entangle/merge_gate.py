"""Merge ONLY the gate projection (`gate.weight`) of a target checkpoint into a base.

The v17 FFN-only blend (`merge_ffn.py`, lambda 0.08) reached 111/200 by
lifting total 2->3 at diff 5 and pct 3. Per-tensor NLL sensitivity showed the
FFN `gate.weight` matrices carry the best diff-likelihood gain per unit of pct
cost, so this script blends ONLY `gate.weight` in every block toward the
target at lambda 0.20; every other tensor (up/down/ffn_norm, attention,
embedding, final norm) stays at the base.

    python tools/entangle/merge_gate.py \\
      --base tools/entangle/ctx-v10-snap-400.pt \\
      --target tools/entangle/v17-runB-snap-3000.pt \\
      --lambda-gate 0.2 --out /tmp/v17-gate20.pt

    RAREXT_PY=... python tools/entangle/export_ctx.py \\
      --ckpt /tmp/v17-gate20.pt --chi 48 --skip-refine --out /tmp/v17-gate20
    node tools/entangle/measure_candidate.mjs \\
      --candidate /tmp/v17-gate20/entangled-factored-ctx.gguf

The export produces the 4,673,760-byte, 56-factor-pair ctx-512 artifact
(sha256 71ee31385776d1e0a81111a9c4d422a5f87d391c8dec4a72ef2851d3d416c610)
that `scripts/promote-entangled.mjs` promoted at 112/200
(lookup 34, cheapest 34, priciest 32, diff 6, total 3, pct 3).
"""
import argparse
from pathlib import Path

import torch

HERE = Path(__file__).resolve().parent


def is_gate(key):
    return key.endswith(".gate.weight")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--target", required=True)
    ap.add_argument("--lambda-gate", type=float, default=0.20)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    base = torch.load(args.base, map_location="cpu")
    target = torch.load(args.target, map_location="cpu")
    if base["config"] != target["config"]:
        raise SystemExit("base and target configs differ")
    state = {}
    for key, b in base["state"].items():
        t = target["state"][key]
        lam = args.lambda_gate if is_gate(key) else 0.0
        state[key] = ((1.0 - lam) * b.float() + lam * t.float()).to(b.dtype)
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    torch.save({"config": base["config"], "state": state}, args.out)
    print(f"wrote {args.out} (gate lambda {args.lambda_gate})")


if __name__ == "__main__":
    main()
