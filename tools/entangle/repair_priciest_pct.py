"""Campaign v7: lift the last two floor items from the v6 step-300 state.

v6 step 300 is the closest any ctx-512 candidate has measured:

  floors  111/200 · lookup 34/34 · cheapest 34/34 · priciest 31/33 (needs 32)
          diff 6/33 · total 4/33 · pct 2/33 (needs 3)
  depth   8 rows 3/12 · 12 rows 2/12 · 16 rows 1/12 — clears the whole
          depth bar (>= 3/12 at 8, >= 1/12 at 12)

So the only missing items are ONE priciest and ONE pct example. This campaign
does exactly what campaign 6 did for pct 0->3: protective replay of the known
hard shapes at a very low rate, from the floor-adjacent state, with long
ledgers anchored so the depth that is already there does not decay.

Batch shape (~31 rows):
  * all 14 page skills;
  * one published-suite example from each of the six families;
  * 4 hard priciest replays — the S2t 3-row mixed-digit set, the shape the
    engine self-test fails on;
  * 2 suite pct + 1 replay pct;
  * 2 long ledgers at rows 8-10 (hold the 8-row depth that just cleared);
  * 2 generic replays.

lr 1e-5, chi=48 projection every 25 steps, snapshot every 50, everything
gated engine-side after.

    python tools/entangle/repair_priciest_pct.py \
        --ckpt /tmp/ctx-extend-v6/ctx-v5-snap-300.pt --steps 400 \
        --lr 1e-5 --out /tmp/ctx-repair-v7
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
from train_diff import project  # noqa: E402
from teach_ledger import batch_loss  # noqa: E402
from gpu_train_ctx import suite_example, suite_held_sets, long_held, page_skills, ledger_example  # noqa: E402
from model import batched_generate  # noqa: E402
import task  # noqa: E402

FAMILIES = ("lookup", "cheapest", "priciest", "diff", "total", "pct")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--steps", type=int, default=400)
    ap.add_argument("--lr", type=float, default=1e-5)
    ap.add_argument("--ctx", type=int, default=512)
    ap.add_argument("--chi", type=int, default=48)
    ap.add_argument("--eval-every", type=int, default=50)
    ap.add_argument("--snapshot-every", type=int, default=50)
    ap.add_argument("--warmup", type=int, default=20)
    ap.add_argument("--seed", type=int, default=4242)
    ap.add_argument("--out", default="/tmp/ctx-repair-v7")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = dict(ck["config"])
    print(f"repair from {args.ckpt} | ctx {cfg['ctx']}", flush=True)

    model = TinyLM(VOCAB, cfg["d"], cfg["layers"], cfg["heads"], cfg["ffn"], cfg["ctx"])
    model.load_state_dict(ck["state"])

    page = page_skills()
    replay_sets = task.eval_sets(args.seed)
    held_suite = suite_held_sets(args.seed + 2)
    held_long = {r: long_held(700 + r, r, 8) for r in (4, 8, 12, 16, 22)}
    s2t = replay_sets["S2t priciest-3row-mixed"]
    rng = random.Random(args.seed + 1)

    def score(items, cap=14, max_new=48):
        sub = items[:cap]
        got = batched_generate(model, [p for p, _ in sub], max_new=max_new, temperature=0.0)
        return sum(1 for (_, w), g in zip(sub, got) if g == w) / len(sub)

    def score_old(cap=8):
        return {name: score(samples, cap) for name, samples in replay_sets.items()}

    def score_suite(cap=8):
        return {f: score(bucket, cap) for f, bucket in held_suite.items()}

    def score_long(cap=4):
        return {r: score(bucket, cap) for r, bucket in held_long.items()}

    model.eval()
    before = {"page": score(page), "old": score_old(),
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
            lr_now = (args.lr / 5) + (args.lr - args.lr / 5) * 0.5 * (1 + torch.cos(torch.tensor(3.141592653589793 * frac)).item())
        for g in opt.param_groups:
            g["lr"] = lr_now

        batch = []
        batch += list(page)                                          # 14 page skills
        batch += [suite_example(rng, fam) for fam in FAMILIES]       # all six families
        batch += [s2t[rng.randrange(len(s2t))] for _ in range(4)]    # hard priciest shape
        batch += [suite_example(rng, "priciest") for _ in range(2)]  # suite-format priciest
        batch += [suite_example(rng, "pct") for _ in range(2)]       # pct anchor
        for _ in range(2):                                           # hold 8-row depth
            ex = ledger_example(rng, rng.randint(8, 10))
            if ex:
                batch.append(ex)
        for _ in range(2):                                           # generic replay
            name = rng.choice(list(replay_sets))
            batch.append(replay_sets[name][rng.randrange(24)])
        batch = [(p, a) for p, a in batch if len(encode(p)) + len(encode(a)) <= cfg["ctx"] - 64]

        model.train()
        loss = batch_loss(model, batch)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()

        if step % 25 == 0:
            model.eval()
            with torch.no_grad():
                state = {k: v.detach().cpu() for k, v in model.state_dict().items()}
                model.load_state_dict(project(state, args.chi))

        if step % args.eval_every == 0:
            model.eval()
            pg = score(page)
            old = score_old()
            suite = score_suite()
            long_ = score_long()
            worst_old = max(before["old"][k] - old[k] for k in before["old"])
            row = {"step": step, "loss": round(float(loss), 4),
                   "page": pg, "worstOldDelta": worst_old, "suite": suite, "long": long_}
            hist.append(row)
            print(f"  step {step:>4} loss {float(loss):.3f} page {pg:.0%} "
                  + " ".join(f"{k}={v:.0%}" for k, v in suite.items())
                  + " | long " + " ".join(f"{k}r={v:.0%}" for k, v in long_.items())
                  + f" | worstOld {worst_old:+.2f} [{time.time()-t0:.0f}s]", flush=True)
            if step % args.snapshot_every == 0:
                path = Path(args.out) / f"ctx-v7-snap-{step}.pt"
                torch.save({"config": cfg,
                            "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    (Path(args.out) / "repair-v7.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr, "ctx": args.ctx,
        "before": before, "snapshots": snapshots, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate", flush=True)


if __name__ == "__main__":
    main()
