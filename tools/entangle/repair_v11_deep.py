"""Campaign v11: push usable depth deeper inside the shipped 512 window.

The promoted artifact (v10-400) answers 4/12 at 8 rows and 2/12 at 12 rows but
collapses at 16/22 rows (1/12 and 0/12, with degenerate generations like
"The pri pre $19998 delivered."). v9's replay moved 8-row depth from 2 to 4 by
replaying the exact failing shapes; this campaign applies the same discipline
one and two levels deeper.

Batch shape: every promoted floor is anchored every step (14 page skills, all
six published-suite families, and the exact shapes that won them — near-tie
and mixed-width priciest, the id-83 pct shape, the $20-vs-$210 cheapest
short-pair, the tens-borrow diff), plus SIX deep ledgers at rows sampled 12→22
with the two known failure shapes planted at depth: shared-word lookups and
near-tie min/max among many rows.

The strengthening criterion, documented before measurement
(docs/AI-CONTEXT-EXTENSION.md): floors unchanged (110/200) AND depth 16 rows
>= 3/12 and 22 rows >= 1/12, against the shipped control's 1/12@16 and
0/12@22. Everything is gated engine-side on floors AND depth.

    python tools/entangle/repair_v11_deep.py \
        --ckpt tools/entangle/ctx-v10-snap-400.pt --steps 400 \
        --lr 1e-5 --out /tmp/ctx-repair-v11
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
                           page_skills, ledger_example)
from repair_v9_three_items import (pct_half_off, shared_word_lookup,  # noqa: E402
                                   near_tie_cheapest, near_tie_max,
                                   mixed_width_max, unique_names)
from repair_v10_union import short_pair_cheapest, borrow_diff  # noqa: E402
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
    ap.add_argument("--out", default="/tmp/ctx-repair-v11")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = dict(ck["config"])
    print(f"v11 deep-depth repair from {args.ckpt} | ctx {cfg['ctx']}", flush=True)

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

        # depth curriculum grows 12 -> 22 over the run
        frac = min(1.0, step / max(1, args.steps))
        rows_hi = max(12, min(22, int(12 + frac * 10)))

        batch = []
        batch += list(page)                                          # 14 page skills
        batch += [suite_example(rng, fam) for fam in FAMILIES]       # all six families
        # hold every promoted floor shape
        batch += [near_tie_max(rng) for _ in range(2)]               # priciest 32
        batch += [mixed_width_max(rng) for _ in range(1)]
        batch += [pct_half_off(rng) for _ in range(2)]               # pct 3
        batch += [short_pair_cheapest(rng) for _ in range(2)]        # cheapest 34
        batch += [borrow_diff(rng) for _ in range(1)]                # diff 5
        # push depth: six deep ledgers, failure shapes planted at depth
        for _ in range(6):
            rows = rng.randint(max(12, rows_hi - 6), rows_hi)
            pick = rng.random()
            if pick < 0.4:
                batch.append(shared_word_lookup(rng, rows=rows))
            elif pick < 0.7:
                batch.append(near_tie_cheapest(rng, rows=rows))
            else:
                ex = ledger_example(rng, rows)
                if ex:
                    batch.append(ex)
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
            row = {"step": step, "loss": round(float(loss), 4), "rowsHi": rows_hi,
                   "page": pg, "worstOldDelta": worst_old, "suite": suite, "long": long_}
            hist.append(row)
            print(f"  step {step:>4} rows<={rows_hi:>2} loss {float(loss):.3f} page {pg:.0%} "
                  + " ".join(f"{k}={v:.0%}" for k, v in suite.items())
                  + " | long " + " ".join(f"{k}r={v:.0%}" for k, v in long_.items())
                  + f" | worstOld {worst_old:+.2f} [{time.time()-t0:.0f}s]", flush=True)
            if step % args.snapshot_every == 0:
                path = Path(args.out) / f"ctx-v11-snap-{step}.pt"
                torch.save({"config": cfg,
                            "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    (Path(args.out) / "repair-v11.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr, "ctx": args.ctx,
        "criterion": {"floors": "110/200 unchanged", "depth16": ">= 3/12", "depth22": ">= 1/12"},
        "before": before, "snapshots": snapshots, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate", flush=True)


if __name__ == "__main__":
    main()
