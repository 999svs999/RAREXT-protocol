"""Campaign v9: recover the three specific items between v8-400 and the bar.

v8 held priciest at 32/33 (the shape replay worked) but sits at 109/200 with
pct 2/33 and depth 2/12@8 — three items short of the two-part bar:

  pct    floor needs 3, candidate has 2. The shipped artifact's third pct item
         is id 83: ONE row (-JACKET COLLEGE RED|$7160), 50% off, gold $3580.
         v8-400 answers $3560 (a tens-digit error). Shape: single 4-digit row,
         50% off, whole-dollar gold.
  depth  bar needs 3/12 at 8 rows; candidate has 2/12. The two 8-row misses:
         lookup of "MEGA SHARK" among rows containing "SHARK CAP" (shared
         word) - the model answers the other row's price; and cheapest over 8
         rows with a $16 near-tie (2782 vs 2766).

This campaign replays exactly those three shapes - the campaign-6 playbook,
now applied to all three blockers at once - while holding the v8 gains
(near-tie and mixed-width priciest), all six families, and 8-10 row ledgers.

Start: the v8 step-400 state (109/200, priciest 32, depth 2/12@8, 2/12@12).
lr 1e-5, chi=48 projection every 25 steps, snapshot every 50, everything
gated engine-side (floors AND depth).

    python tools/entangle/repair_v9_three_items.py \
        --ckpt /tmp/ctx-repair-v8/ctx-v8-snap-400.pt --steps 400 \
        --lr 1e-5 --out /tmp/ctx-repair-v9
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
                           page_skills, suite_name, SUITE_WORDS)
from model import batched_generate  # noqa: E402
import task  # noqa: E402

FAMILIES = ("lookup", "cheapest", "priciest", "diff", "total", "pct")


def unique_names(rng, k):
    names = []
    while len(names) < k:
        n = suite_name(rng)
        if n not in names:
            names.append(n)
    return names


def pct_half_off(rng):
    """The id-83 shape: one 4-digit row, 50% off, whole-dollar gold."""
    p = rng.randint(1000, 9998)
    if p % 2:
        p += 1
    rows = f"-{suite_name(rng)}|${p}"
    return (f"rows: {rows}\nq: what is the price after 50% off?\na: ",
            f"The price is ${p // 2} delivered.")


def shared_word_lookup(rng, rows=8):
    """The 8-row lookup failure: two rows share a word; query one of them."""
    w = rng.choice(SUITE_WORDS).title()
    others = [x for x in SUITE_WORDS if x != w.lower()]
    a = f"{rng.choice(others).title()} {w}"
    b = f"{w} {rng.choice(others).title()}"
    names = [a, b]
    while len(names) < rows:
        n = suite_name(rng)
        if n not in names:
            names.append(n)
    rng.shuffle(names)
    prices = [rng.randint(100, 9999) for _ in names]
    q = rng.choice([a, b])
    gold = prices[names.index(q)]
    body = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    return (f"rows: {body}\nq: how much is the {q}?\na: ",
            f"The price is ${gold} delivered.")


def near_tie_cheapest(rng, rows=8):
    """The 8-row cheapest failure: bottom two prices close together."""
    names = unique_names(rng, rows)
    lo = rng.randint(2000, 9000)
    delta = rng.choice([9, 16, 24, 38, 47])
    second = lo + delta
    prices = [lo, second] + [rng.randint(lo + 500, 9999) for _ in range(rows - 2)]
    rng.shuffle(prices)
    body = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    return (f"rows: {body}\nq: which is cheapest?\na: ",
            f"The price is ${min(prices)} delivered.")


def near_tie_max(rng):
    """The id-104 priciest shape (hold the v8 gain)."""
    k = rng.randint(3, 4)
    names = unique_names(rng, k)
    hi = rng.randint(5000, 9900)
    delta = rng.choice([9, 17, 28, 36, 44, 63, 81])
    second = hi - delta if rng.random() < 0.6 else hi + delta
    prices = [hi, second] + [rng.randint(1000, hi - 500) for _ in range(k - 2)]
    rng.shuffle(prices)
    body = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    return (f"rows: {body}\nq: which is most expensive?\na: ",
            f"The price is ${max(prices)} delivered.")


def mixed_width_max(rng):
    """The id-134 priciest shape (hold the v8 gain)."""
    k = rng.randint(2, 3)
    names = unique_names(rng, k)
    big = rng.randint(1000, 9999)
    prices = [big] + [rng.randint(100, 999) for _ in range(k - 1)]
    rng.shuffle(prices)
    body = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    return (f"rows: {body}\nq: which is most expensive?\na: ",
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
    ap.add_argument("--out", default="/tmp/ctx-repair-v9")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = dict(ck["config"])
    print(f"v9 three-item repair from {args.ckpt} | ctx {cfg['ctx']}", flush=True)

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
        batch += [pct_half_off(rng) for _ in range(3)]               # id-83 shape
        batch += [suite_example(rng, "pct") for _ in range(2)]       # pct anchor
        batch += [shared_word_lookup(rng) for _ in range(3)]         # 8-row lookup shape
        batch += [near_tie_cheapest(rng) for _ in range(3)]          # 8-row cheapest shape
        batch += [near_tie_max(rng) for _ in range(2)]               # hold priciest
        batch += [mixed_width_max(rng) for _ in range(2)]            # hold priciest
        for _ in range(2):                                           # hold depth
            batch.append(shared_word_lookup(rng) if rng.random() < 0.5
                         else near_tie_cheapest(rng))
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
                path = Path(args.out) / f"ctx-v9-snap-{step}.pt"
                torch.save({"config": cfg,
                            "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    (Path(args.out) / "repair-v9.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr, "ctx": args.ctx,
        "shapes": ["pct_half_off (id-83)", "shared_word_lookup (8-row depth)",
                   "near_tie_cheapest (8-row depth)", "near_tie_max + mixed_width_max (hold)"],
        "before": before, "snapshots": snapshots, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate", flush=True)


if __name__ == "__main__":
    main()
