"""Campaign v5: extend context from the shipped-quality checkpoint.

v1-v4 all tried to *repair* diff/pct on top of `ctx512-recovery.pt`, a
context-trained state whose published diff/pct are already 0. They failed for
a structural reason: 800-1800 low-rate steps cannot re-learn 4-digit
subtraction, and the original from-scratch campaign needed 6000 steps.

`diff15-snap-400.pt` is the campaign-6 source: exported at chi=48 it scores
exactly the shipped floors (lookup 34, cheapest 34, priciest 32, diff 4,
pct 3 = 107/200, page 14/14). It already has the arithmetic and keep
circuits. This campaign only *adds* long-ledger depth at ctx 512 while
anchoring every published family on every step, so the floors are protected
rather than re-learned.

Batch shape (page skills are 14 short prompts, cheap):
  * all 14 page skills;
  * one published-suite example from each of the six families (diff/pct
    included every step, not sampled);
  * 3 extra 4-digit differences + 2 extra pct examples;
  * 3 long ledgers at a depth curriculum that grows toward --rows-hi;
  * 2 replay examples from the old skill sets.

The base state is rank 48, so the chi=48 projection every 25 steps is a
near-no-op on the circuits that must be preserved. Snapshots are written on
every evaluation so the engine gate can batch every checkpoint into a
candidate GGUF and score it against the exact floors.

    python tools/entangle/extend_ctx_from_shipped.py \
        --ckpt tools/entangle/diff15-snap-400.pt --steps 1200 \
        --ctx 512 --lr 3e-5 --out /tmp/ctx-extend-v5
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
from train_diff import diff_example, project  # noqa: E402
from teach_ledger import batch_loss  # noqa: E402
from gpu_train_ctx import suite_example, suite_held_sets, long_held, page_skills, ledger_example  # noqa: E402
from model import batched_generate  # noqa: E402
import task  # noqa: E402

FAMILIES = ("lookup", "cheapest", "priciest", "diff", "total", "pct")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--steps", type=int, default=1200)
    ap.add_argument("--lr", type=float, default=3e-5)
    ap.add_argument("--ctx", type=int, default=512)
    ap.add_argument("--chi", type=int, default=48)
    ap.add_argument("--rows-hi", type=int, default=22)
    ap.add_argument("--eval-every", type=int, default=100)
    ap.add_argument("--project-every", type=int, default=25)
    ap.add_argument("--warmup", type=int, default=50)
    ap.add_argument("--seed", type=int, default=4242)
    ap.add_argument("--out", default="/tmp/ctx-extend-v5")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = dict(ck["config"])
    print(f"base ctx {cfg['ctx']} -> {args.ctx} | base checkpoint {args.ckpt}", flush=True)
    cfg["ctx"] = args.ctx
    model = TinyLM(VOCAB, cfg["d"], cfg["layers"], cfg["heads"], cfg["ffn"], cfg["ctx"])
    model.load_state_dict(ck["state"])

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

    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, betas=(0.9, 0.95), weight_decay=0.01)
    t0 = time.time()
    snapshots, hist = [], []

    for step in range(1, args.steps + 1):
        if step <= args.warmup:
            lr_now = args.lr * step / args.warmup
        else:
            frac = (step - args.warmup) / max(1, args.steps - args.warmup)
            lr_now = (args.lr / 10) + (args.lr - args.lr / 10) * 0.5 * (1 + torch.cos(torch.tensor(3.141592653589793 * frac)).item())
        for g in opt.param_groups:
            g["lr"] = lr_now

        frac = min(1.0, step / max(1, args.steps))
        rows_hi = max(4, min(args.rows_hi, int(4 + frac * (args.rows_hi - 4))))

        batch = []
        batch += list(page)                                          # 14 short page skills
        batch += [suite_example(rng, fam) for fam in FAMILIES]       # all six families every step
        batch += [diff_example(rng, 4) for _ in range(3)]            # hold the 4-digit diff circuit
        batch += [suite_example(rng, "pct") for _ in range(2)]       # hold pct
        for _ in range(3):                                           # add long-ledger depth
            ex = ledger_example(rng, rng.randint(4, rows_hi))
            if ex:
                batch.append(ex)
        for _ in range(2):                                           # replay old skills
            name = rng.choice(list(replay_sets))
            batch.append(replay_sets[name][rng.randrange(24)])
        batch = [(p, a) for p, a in batch if len(encode(p)) + len(encode(a)) <= cfg["ctx"] - 64]

        model.train()
        loss = batch_loss(model, batch)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()

        if step % args.project_every == 0:
            model.eval()
            with torch.no_grad():
                state = {k: v.detach().cpu() for k, v in model.state_dict().items()}
                model.load_state_dict(project(state, args.chi))

        if step % args.eval_every == 0:
            model.eval()
            pg = score_page()
            old = score_old()
            suite = score_suite()
            long_ = score_long()
            worst_old = max(before["old"][k] - old[k] for k in before["old"])
            row = {"step": step, "loss": round(float(loss), 4), "rowsHi": rows_hi,
                   "page": pg, "worstOldDelta": worst_old, "suite": suite, "long": long_}
            hist.append(row)
            print(f"  step {step:>4} rows<={rows_hi:>2} loss {float(loss):.3f} page {pg:.0%} "
                  + " ".join(f"{k}={v:.0%}" for k, v in suite.items())
                  + " | long " + " ".join(f"{k}r={v:.0%}" for k, v in long_.items())
                  + f" | worstOld {worst_old:+.2f} [{time.time()-t0:.0f}s]", flush=True)
            if pg == 1.0:
                path = Path(args.out) / f"ctx-v5-snap-{step}.pt"
                torch.save({"config": cfg,
                            "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    (Path(args.out) / "extend-ctx-v5.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr, "ctx": args.ctx,
        "rowsHi": args.rows_hi, "before": before, "snapshots": snapshots, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate", flush=True)


if __name__ == "__main__":
    main()
