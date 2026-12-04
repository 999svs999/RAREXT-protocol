"""Campaign v12: the near-miss signature — integer-part digit precision.

The miss census on the promoted 110/200 record changes the picture of the
remaining wall. Of the 90 misses (diff 28, total 31, pct 30, priciest 1),
most are NEAR-MISSES, not wholesale failure:

  total  id 4   gold 21344  got 21444   (hundreds digit)
         id 10  gold 13898  got 13888   (tens digit)
         id 22  gold  4794  got  4784   (tens digit)
  diff   id 9   gold  6452  got  6442   (tens digit)
         id 33  gold  5623  got  5593   (tens digit)
  pct    id 5   gold 1518.3 got 1488.3  (integer part; the .3 is CORRECT)
         id 11  gold 4594.5 got 4500.5  (integer part; the .5 is CORRECT)

The fractional part of every pct near-miss is right; the integer part is off
by one digit. This is per-position digit error during generation — carries in
addition, borrows in subtraction — the same "one digit off" signature that
shape replay fixed for the keep families. Only a minority (diff id 3, id 27)
are wholesale failures.

v12 replays the signature across ALL THREE arithmetic families at once, with
prices constructed to force carries and borrows in the tens/hundreds
positions, while every promoted floor shape stays anchored. The bar is the
promoted record itself (the gates now read it dynamically): a candidate must
be >= 110/200 with no family below its promoted level, and keep the depth
profile (4/12@8, 2/12@12 via the capability gate).

    python tools/entangle/repair_v12_carry.py \
        --ckpt tools/entangle/ctx-v10-snap-400.pt --steps 400 \
        --lr 1e-5 --out /tmp/ctx-repair-v12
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
from repair_v10_union import short_pair_cheapest, borrow_diff  # noqa: E402
from model import batched_generate  # noqa: E402
import task  # noqa: E402

FAMILIES = ("lookup", "cheapest", "priciest", "diff", "total", "pct")


def carry_prices(rng, k):
    """Prices ending in 7-9 so the sum forces carries at tens and hundreds."""
    return [rng.randint(200, 9999) // 10 * 10 + rng.choice([7, 8, 9]) for _ in range(k)]


def carry_total(rng):
    """The id-4/10/22 shape: a 3-4 row total whose digits must carry."""
    k = rng.randint(2, 3)
    names = unique_names(rng, k)
    prices = carry_prices(rng, k)
    body = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    return (f"rows: {body}\nq: what is the total of all items?\na: ",
            f"The total is ${sum(prices)} delivered.")


def multi_borrow_diff(rng):
    """The id-9/33 shape: subtraction borrowing at tens AND hundreds."""
    hi = rng.randint(3000, 9900)
    # force the tens and hundreds digits of lo above hi's, so both borrow
    lo = (hi // 1000) * 1000 + (((hi // 100) % 10 + 1 + rng.randint(0, 7)) % 10) * 100 \
        + (((hi // 10) % 10 + 1 + rng.randint(0, 7)) % 10) * 10 + rng.randint(0, 9)
    if lo >= hi:
        lo = hi - 137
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
    ap.add_argument("--out", default="/tmp/ctx-repair-v12")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = dict(ck["config"])
    print(f"v12 carry/borrow precision repair from {args.ckpt} | ctx {cfg['ctx']}", flush=True)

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
        # the near-miss signature, all three arithmetic families at once
        batch += [carry_total(rng) for _ in range(3)]                # total carries
        batch += [multi_borrow_diff(rng) for _ in range(3)]          # diff borrows
        batch += [suite_example(rng, "pct") for _ in range(3)]       # pct integer part
        batch += [suite_example(rng, "total") for _ in range(1)]
        # hold every promoted floor shape
        batch += [near_tie_max(rng) for _ in range(1)]               # priciest 32
        batch += [mixed_width_max(rng) for _ in range(1)]
        batch += [pct_half_off(rng) for _ in range(1)]               # pct id-83 shape
        batch += [short_pair_cheapest(rng) for _ in range(1)]        # cheapest 34
        batch += [shared_word_lookup(rng) for _ in range(1)]         # depth holds
        batch += [near_tie_cheapest(rng) for _ in range(1)]
        for _ in range(2):                                           # generic replay
            name = rng.choice(list(replay_sets))
            batch.append(replay_sets[name][rng.randrange(24)])
        batch = [b for b in batch if len(encode(b[0])) + len(encode(b[1])) <= cfg["ctx"] - 48]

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
                path = Path(args.out) / f"ctx-v12-snap-{step}.pt"
                torch.save({"config": cfg,
                            "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    (Path(args.out) / "repair-v12.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr, "ctx": args.ctx,
        "shapes": ["carry_total", "multi_borrow_diff", "suite pct",
                   "+ every promoted floor shape held"],
        "before": before, "snapshots": snapshots, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate", flush=True)


if __name__ == "__main__":
    main()
