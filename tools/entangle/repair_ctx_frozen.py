"""Campaign v4: repair diff/pct by training only the last blocks.

v1-v3 all eroded the keep floors while diff stayed at 0. The state starts
exactly at the floors (lookup 34/34, cheapest 34/34, priciest 32/33), so any
global update that buys arithmetic by selling comparison fails the gate. The
projection every 10 steps also redistributes every weight, including the ones
that hold the keep circuits.

This campaign changes the structure, not just the rate:

  * freeze the tied embedding and blocks 0..k-1 (default k = 5 of 8), so the
    lookup/keep features live in weights that arithmetic training cannot move;
  * train only the last blocks + final norm, with the published diff
    curriculum (width_for/noborrow_for) and answer-only loss;
  * project to chi=48 once per evaluation (every 100 steps), not every 10;
  * no long-ledger examples in the batch (the frozen early layers carry the
    depth result); long-ledger accuracy is still evaluated every 100.

If the keep floors hold and diff/pct appear, the engine gate decides whether
the final projected checkpoint is promotable.

    python tools/entangle/repair_ctx_frozen.py --ckpt tools/entangle/ctx512-recovery.pt \
        --steps 800 --lr 1e-4 --train-blocks 3 --out /tmp/ctx-repair-v4
"""
import argparse
import json
import random
import sys
import time
from pathlib import Path

import torch

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(REPO / "models/live-host-lm"))
sys.path.insert(0, str(REPO / "agents/self-evolve"))
from train import TinyLM, VOCAB, EOS, encode  # noqa: E402
from train_diff import diff_example, project, width_for, noborrow_for  # noqa: E402
from teach_ledger import batch_loss  # noqa: E402
from gpu_train_ctx import suite_example, suite_held_sets, long_held, page_skills  # noqa: E402
from model import batched_generate  # noqa: E402
import task  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--steps", type=int, default=800)
    ap.add_argument("--batch", type=int, default=20)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--chi", type=int, default=48)
    ap.add_argument("--train-blocks", type=int, default=3,
                    help="number of LAST blocks to train; earlier blocks + emb freeze")
    ap.add_argument("--eval-every", type=int, default=100)
    ap.add_argument("--seed", type=int, default=4242)
    ap.add_argument("--out", default="/tmp/ctx-repair-v4")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = ck["config"]
    model = TinyLM(VOCAB, cfg["d"], cfg["layers"], cfg["heads"], cfg["ffn"], cfg["ctx"])
    model.load_state_dict(ck["state"])

    n_layer = cfg["layers"]
    keep_from = n_layer - args.train_blocks
    trainable_prefixes = tuple(f"blocks.{i}." for i in range(keep_from, n_layer)) + ("norm.",)
    for name, p in model.named_parameters():
        p.requires_grad = name.startswith(trainable_prefixes)
    trainable = [p for p in model.parameters() if p.requires_grad]
    n_params = sum(p.numel() for p in trainable)
    frozen = [n for n, p in model.named_parameters() if not p.requires_grad]
    print(f"train blocks {keep_from}..{n_layer - 1} + norm · "
          f"{n_params:,} trainable params · {len(frozen)} frozen tensors", flush=True)

    page = page_skills()
    replay_sets = task.eval_sets(args.seed)
    held_suite = suite_held_sets(args.seed + 2)
    held_long = {r: long_held(700 + r, r, 8) for r in (4, 8, 12, 16, 22)}
    rng = random.Random(args.seed + 1)

    def score(items, cap=14, max_new=48):
        sub = items[:cap]
        got = batched_generate(model, [p for p, _ in sub], max_new=max_new, temperature=0.0)
        return sum(1 for (_, w), g in zip(sub, got) if g == w) / len(sub)

    def score_page():
        return score(page, cap=14)

    def score_old(cap=8):
        return {name: score(samples, cap) for name, samples in replay_sets.items()}

    def score_suite(cap=8):
        return {f: score(bucket, cap) for f, bucket in held_suite.items()}

    def score_long(cap=4):
        return {r: score(bucket, cap) for r, bucket in held_long.items()}

    model.eval()
    before = {"page": score_page(), "old": score_old(),
              "suite": score_suite(), "long": score_long()}
    print("before page", f"{before['page']:.0%}",
          "| suite", {k: round(v, 2) for k, v in before["suite"].items()},
          "| long", {k: round(v, 2) for k, v in before["long"].items()}, flush=True)

    opt = torch.optim.AdamW(trainable, lr=args.lr, betas=(0.9, 0.95), weight_decay=0.01)
    t0 = time.time()
    snapshots = []
    hist = []

    def project_once():
        model.eval()
        with torch.no_grad():
            state = {k: v.detach().cpu() for k, v in model.state_dict().items()}
            model.load_state_dict(project(state, args.chi))

    for step in range(1, args.steps + 1):
        if step <= 50:
            lr_now = args.lr * step / 50
        else:
            frac = (step - 50) / max(1, args.steps - 50)
            lr_now = (args.lr / 10) + (args.lr - args.lr / 10) * 0.5 * (1 + torch.cos(torch.tensor(3.141592653589793 * frac)).item())
        for g in opt.param_groups:
            g["lr"] = lr_now

        progress = step / args.steps
        width = width_for(progress)
        noborrow = noborrow_for(progress)

        batch = []
        batch += [page[rng.randrange(len(page))] for _ in range(3)]
        for _ in range(2):
            name = rng.choice(list(replay_sets))
            batch.append(replay_sets[name][rng.randrange(24)])
        batch += [suite_example(rng, fam) for fam in ("lookup", "cheapest", "priciest")]
        batch += [diff_example(rng, rng.randint(1, width), noborrow=noborrow) for _ in range(9)]
        batch += [suite_example(rng, "pct") for _ in range(3)]
        batch = [(p, a) for p, a in batch if len(encode(p)) + len(encode(a)) <= cfg["ctx"] - 64]

        model.train()
        loss = batch_loss(model, batch)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(trainable, 1.0)
        opt.step()

        if step % args.eval_every == 0:
            project_once()
            pg = score_page()
            old = score_old()
            suite = score_suite()
            long_ = score_long()
            worst_old = max(before["old"][k] - old[k] for k in before["old"])
            row = {"step": step, "loss": round(float(loss), 4), "lr": lr_now,
                   "width": width, "noborrow": noborrow,
                   "page": pg, "worstOldDelta": worst_old, "suite": suite, "long": long_}
            hist.append(row)
            print(f"  step {step:>4} loss {float(loss):.3f} w{width} "
                  + ("nb " if noborrow else "   ")
                  + f"page {pg:.0%} "
                  + " ".join(f"{k}={v:.0%}" for k, v in suite.items())
                  + " | long " + " ".join(f"{k}r={v:.0%}" for k, v in long_.items())
                  + f" | worstOld {worst_old:+.2f} [{time.time()-t0:.0f}s]", flush=True)
            if pg == 1.0:
                path = Path(args.out) / f"ctx-v4-snap-{step}.pt"
                torch.save({"config": cfg,
                            "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    project_once()
    final = Path(args.out) / "ctx-v4-final.pt"
    torch.save({"config": cfg,
                "state": {k: v.clone() for k, v in model.state_dict().items()}}, final)
    model.eval()
    final_eval = {"page": score_page(), "suite": score_suite()}
    print(f"\nfinal {final.name} · page {final_eval['page']:.0%} · suite "
          + " ".join(f"{k}={v:.0%}" for k, v in final_eval["suite"].items()), flush=True)

    (Path(args.out) / "repair-ctx-v4.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr,
        "trainBlocks": args.train_blocks, "trainableParams": n_params,
        "before": before, "snapshots": snapshots, "final": final_eval, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) + final for the engine gate", flush=True)


if __name__ == "__main__":
    main()
