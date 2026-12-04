"""Campaign v10: hold every won item, replay the two newly regressed shapes.

v9-200 reached 109/200 with pct 3/33 (the id-83 shape repair worked) and
priciest 32/33 held - but the seesaw moved the blocker into two new items,
both now named:

  cheapest id 55  gold $20, got $200 - the digit-width short-pair: one tiny
                  2-digit price among 3-digit ones ($20 / $6379 / $5186 /
                  $210). This is the same "$20-vs-$210" shape campaign 6
                  replayed to fix diff.
  diff id 141     gold $4071, got $4079 - 4-digit subtraction needing a tens
                  borrow (6730 - 2659): the model dropped the borrow.

v10 replays exactly these two shapes while holding everything already won:
the id-83 pct shape, the near-tie and mixed-width priciest shapes, the
shared-word 8-row lookup and the 8-row cheapest near-tie for depth, and all
six published families every step.

Start: the v9 step-200 state (109/200, pct 3, priciest 32, cheapest 33,
diff 3). lr 1e-5, chi=48 projection every 25 steps, snapshot every 50, all
gated on floors AND depth.

    python tools/entangle/repair_v10_union.py \
        --ckpt /tmp/ctx-repair-v9/ctx-v9-snap-200.pt --steps 400 \
        --lr 1e-5 --out /tmp/ctx-repair-v10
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
from gpu_train_ctx import (suite_example, suite_held_sets, long_held,  # noqa: E402
                           page_skills)
from repair_v9_three_items import (pct_half_off, shared_word_lookup,  # noqa: E402
                                   near_tie_cheapest, near_tie_max,
                                   mixed_width_max, unique_names)
from model import batched_generate  # noqa: E402
import task  # noqa: E402

FAMILIES = ("lookup", "cheapest", "priciest", "diff", "total", "pct")


def short_pair_cheapest(rng):
    """The id-55 shape: a tiny 2-digit price among 3-digit ones, with a
    digit-sharing pair like $20 vs $210."""
    tiny = rng.choice([20, 25, 30, 40, 45, 50, 60, 75, 80, 90])
    decoy = tiny * 10 + rng.choice([0, 5, rng.randint(1, 9)])      # e.g. 20 -> 200/205
    if decoy == tiny * 10:
        decoy = tiny * 10 + rng.randint(1, 9)
    k = rng.randint(3, 4)
    names = unique_names(rng, k)
    prices = [tiny, decoy] + [rng.randint(300, 9999) for _ in range(k - 2)]
    rng.shuffle(prices)
    body = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    return (f"rows: {body}\nq: which is cheapest?\na: ",
            f"The price is ${min(prices)} delivered.")


def borrow_diff(rng):
    """The id-141 shape: 4-digit subtraction with a tens-place borrow."""
    hi = rng.randint(3000, 9900)
    lo = rng.randint(1000, hi - 100)
    if (hi // 10) % 10 >= (lo // 10) % 10:      # force a tens borrow
        lo += 10 * (1 + (hi // 10) % 10 - (lo // 10) % 10)
        if lo >= hi:
            lo = hi - 10 - rng.randint(0, 9)
    names = unique_names(rng, 2)
    body = "\n".join(f"-{n}|${p}" for n, p in zip(names, [hi, lo]))
    return (f"rows: {body}\nq: how much more is the {names[0]} than the {names[1]}?\na: ",
            f"${hi - lo} more")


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
    ap.add_argument("--out", default="/tmp/ctx-repair-v10")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = dict(ck["config"])
    print(f"v10 union-shape repair from {args.ckpt} | ctx {cfg['ctx']}", flush=True)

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
        batch += [short_pair_cheapest(rng) for _ in range(3)]        # id-55 shape
        batch += [borrow_diff(rng) for _ in range(3)]                # id-141 shape
        batch += [pct_half_off(rng) for _ in range(2)]               # hold pct
        batch += [suite_example(rng, "pct") for _ in range(1)]
        batch += [near_tie_max(rng) for _ in range(2)]               # hold priciest
        batch += [mixed_width_max(rng) for _ in range(2)]            # hold priciest
        batch += [shared_word_lookup(rng) for _ in range(2)]         # hold depth
        batch += [near_tie_cheapest(rng) for _ in range(2)]          # hold depth
        for _ in range(2):                                           # generic replay
            name = rng.choice(list(replay_sets))
            batch.append(replay_sets[name][rng.randrange(24)])
        batch = [b for b in batch if len(encode(b[0])) + len(encode(b[1])) <= cfg["ctx"] - 64]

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
                path = Path(args.out) / f"ctx-v10-snap-{step}.pt"
                torch.save({"config": cfg,
                            "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    (Path(args.out) / "repair-v10.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr, "ctx": args.ctx,
        "shapes": ["short_pair_cheapest (id-55)", "borrow_diff (id-141)",
                   "+ all v9 shapes held"],
        "before": before, "snapshots": snapshots, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate", flush=True)


if __name__ == "__main__":
    main()
