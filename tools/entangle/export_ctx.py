"""Export a context-extended checkpoint through the repo's own toolchain.

Uses refine_rebuild.build/export_gguf and teach_ledger.export_factored — the
same code path `factor_export.py` runs — but pointed at a checkpoint instead
of the hardcoded gen-000.pt. The factored GGUF carries qwen2.context_length
from cfg["ctx"], which gpu_train_ctx.py set to --ctx.

    python tools/entangle/export_ctx.py --ckpt tools/entangle/ctx512-recovery.pt \
        --chi 48 --skip-refine --out /tmp/ctx-export

    node tools/entangle/measure_candidate.mjs \
        --candidate /tmp/ctx-export/entangled-factored-ctx.gguf \
        --out /tmp/ctx-export/neural.json
"""
import argparse
import sys
from pathlib import Path

import torch

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(REPO / "models/live-host-lm"))
sys.path.insert(0, str(REPO / "agents/self-evolve"))

from refine_rebuild import build, export_gguf, projected_refine  # noqa: E402
from teach_ledger import export_factored  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--chi", type=int, default=48)
    ap.add_argument("--ctx", type=int, default=0,
                    help="override the checkpoint's context length (metadata + rope); "
                         "0 keeps cfg['ctx']")
    ap.add_argument("--out", default="/tmp/ctx-export")
    ap.add_argument("--skip-refine", action="store_true",
                    help="the trainer already projected to chi every N steps")
    a = ap.parse_args()

    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    ck = torch.load(a.ckpt, map_location="cpu")
    cfg, state = ck["config"], ck["state"]
    if a.ctx:
        cfg = {**cfg, "ctx": a.ctx}
    print(f"ckpt {a.ckpt} · cfg {cfg}", flush=True)

    if a.skip_refine:
        rstate = {k: v.clone() for k, v in state.items()}
    else:
        print(f"projected_refine χ={a.chi} (320 steps) …", flush=True)
        refined = projected_refine(state, cfg, a.chi, steps=320, report_every=0)
        rstate = {k: v.clone() for k, v in refined.state_dict().items()}

    dense_path = out / "entangled-dense-ctx.gguf"
    export_gguf(build(rstate, cfg), dense_path, cfg, cfg["ctx"])
    fac_path = out / "entangled-factored-ctx.gguf"
    # Same general.name as the deployed artifact (teach_ledger.py exports the
    # shipped chi48 model under this name); the context kv distinguishes builds.
    # teach_ledger.export_factored returns None; report sizes from the files.
    export_factored(rstate, cfg, fac_path, a.chi, "rarext-entangled-chi48-ledger")

    print(f"dense    {dense_path.name} {dense_path.stat().st_size:,} bytes", flush=True)
    print(f"factored {fac_path.name} {fac_path.stat().st_size:,} bytes "
          f"({fac_path.stat().st_size / dense_path.stat().st_size:.1%} of dense)", flush=True)
    print(f"candidate: {fac_path}", flush=True)


if __name__ == "__main__":
    main()
