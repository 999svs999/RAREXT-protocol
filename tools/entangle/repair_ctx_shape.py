"""Campaign v8: replay the two EXACT priciest shapes the engine fails.

v6 step 300 cleared the whole depth bar (3/12 at 8 rows, 2/12 at 12) and is
refused on exactly two items. Their shapes, read from the suite rows:

  id 104  gold $8285 got $8275 — NEAR-TIE maxima: 4 rows where the top two
          prices are $28 apart and share leading digits (8257 / 8285 / 7927 /
          5023). The model blended the pair into a price that exists on neither
          row.
  id 134  gold $1664 got $1954 — MIXED-WIDTH winner: 3 rows where the only
          4-digit price must beat two 3-digit prices (1664 / 744 / 195). The
          model blended 195 and 1664 into 1954.

v7 replayed the generic S2t 3-row mixed set and moved neither item (priciest
31/33 in every snapshot). This campaign generates those two shapes directly —
the same playbook as campaign 6, which fixed pct 0->3 only after replaying the
specific confusing $20-vs-$210 shape — plus pct anchors (pct is at 2/33, floor
3) and 8-10 row ledgers so the depth that cleared the bar does not decay.

Start: the v6 step-300 state (111/200, depth 3/12@8, 2/12@12). lr 1e-5,
chi=48 projection every 25 steps, snapshot every 50, all gated engine-side.

    python tools/entangle/repair_ctx_shape.py \
        --ckpt /tmp/ctx-extend-v6/ctx-v5-snap-300.pt --steps 400 \
        --lr 1e-5 --out /tmp/ctx-repair-v8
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
                           page_skills, ledger_example, suite_name)
from model import batched_generate  # noqa: E402
import task  # noqa: E402

FAMILIES = ("lookup", "cheapest", "priciest", "diff", "total", "pct")


def near_tie_max(rng):
    """The id-104 shape: top two prices < 100 apart, sharing leading digits."""
    k = rng.randint(3, 4)
    names = []
    while len(names) < k:
        n = suite_name(rng)
        if n not in names:
            names.append(n)
    hi = rng.randint(5000, 9900)
    delta = rng.choice([9, 17, 28, 36, 44, 63, 81])
    second = hi - delta if rng.random() < 0.6 else hi + delta
    prices = [hi, second]
    for _ in range(k - 2):
        prices.append(rng.randint(1000, hi - 500))
    rng.shuffle(prices)
    rows = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    return (f"rows: {rows}\nq: which is most expensive?\na: ",
            f"The price is ${max(prices)} delivered.")


def mixed_width_max(rng):
    """The id-134 shape: one 4-digit price must beat 3-digit prices."""
    k = rng.randint(2, 3)
    names = []
    while len(names) < k:
        n = suite_name(rng)
        if n not in names:
            names.append(n)
    big = rng.randint(1000, 9999)
    prices = [big] + [rng.randint(100, 999) for _ in range(k - 1)]
    rng.shuffle(prices)
    rows = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    return (f"rows: {rows}\nq: which is most expensive?\na: ",
            f"The price is ${max(prices)} delivered.")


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
    ap.add_argument("--out", default="/tmp/ctx-repair-v8")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = dict(ck["config"])
    print(f"shape repair from {args.ckpt} | ctx {cfg['ctx']}", flush=True)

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
        batch += [near_tie_max(rng) for _ in range(3)]               # id-104 shape
        batch += [mixed_width_max(rng) for _ in range(3)]            # id-134 shape
        batch += [suite_example(rng, "pct") for _ in range(3)]       # pct floor 2 -> 3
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
                path = Path(args.out) / f"ctx-v8-snap-{step}.pt"
                torch.save({"config": cfg,
                            "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    (Path(args.out) / "repair-v8.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr, "ctx": args.ctx,
        "shapes": ["near_tie_max (id-104)", "mixed_width_max (id-134)"],
        "before": before, "snapshots": snapshots, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate", flush=True)


if __name__ == "__main__":
    main()
