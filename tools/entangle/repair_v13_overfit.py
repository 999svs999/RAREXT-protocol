"""Campaign v13 (explicitly overfit-to-test): replay the exact held-out near-misses.

v7-v12 replayed *fresh instances* of the failing shapes and measured that they
do not transfer to the held-out items at local scale. That leaves one honest,
untested question: if we replay the *actual* 90 held-out failing prompts from
the published suite, how many of those specific items can targeted replay flip?

This is a **deliberate overfit-to-test probe**, not a generalization claim:

* it trains on the exact prompts the model is being evaluated on;
* any gain is therefore *memorization of the held-out suite*, and would be
  dishonest to promote as a capability improvement;
* the value is diagnostic - it bounds what replay can achieve on the specific
  near-miss items (the digit-precision errors v12's census showed), and gives
  a clean negative result if even exact replay does not flip them.

No promotion is made from this campaign. Every snapshot is gated with the
published-record two-part gate and the receipt records the overfit flag.

    python tools/entangle/repair_v13_overfit.py \
        --ckpt tools/entangle/ctx-v10-snap-400.pt --steps 400 \
        --lr 1e-5 --out /tmp/ctx-repair-v13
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
from repair_v9_three_items import near_tie_max, mixed_width_max  # noqa: E402
from model import batched_generate  # noqa: E402
import task  # noqa: E402


def failing_prompts():
    """The exact 90 held-out prompts the model misses, by (prompt, gold, family)."""
    rec = json.loads((REPO / "tools/rank/neural-heldout.json").read_text())
    tasks = json.loads((REPO / "tools/rank/tasks.json").read_text())
    items = tasks["tasks"] if isinstance(tasks, dict) and "tasks" in tasks else tasks
    byid = {t["id"]: t for t in items}
    out = []
    for r in rec["rows"]:
        if not r["ok"] and r["id"] in byid:
            t = byid[r["id"]]
            out.append((t["prompt"], t["gold"].strip(), t["family"]))
    return out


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
    ap.add_argument("--out", default="/tmp/ctx-repair-v13")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    fails = failing_prompts()
    print(f"v13 OVERFIT-TO-TEST: replaying {len(fails)} exact held-out failing "
          f"prompts from {args.ckpt}", flush=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = dict(ck["config"])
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
    print("before suite", {k: round(v, 2) for k, v in before["suite"].items()}, flush=True)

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
        batch += list(page)                              # keep the page self-test
        # the exact held-out failing prompts, sampled (the overfit signal)
        batch += [(p, a) for p, a, _ in [fails[rng.randrange(len(fails))] for _ in range(4)]]
        # hold the six published families so the keep floors do not erode
        batch += [suite_example(rng, fam) for fam in ("lookup", "cheapest",
                                                       "priciest", "diff", "total", "pct")]
        # hold the won priciest shape
        batch += [near_tie_max(rng), mixed_width_max(rng)]
        for _ in range(2):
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
            hist.append({"step": step, "loss": round(float(loss), 4),
                         "page": pg, "worstOldDelta": worst_old,
                         "suite": suite, "long": long_})
            print(f"  step {step:>4} loss {float(loss):.3f} page {pg:.0%} "
                  + " ".join(f"{k}={v:.0%}" for k, v in suite.items())
                  + f" | worstOld {worst_old:+.2f} [{time.time()-t0:.0f}s]", flush=True)
            if step % args.snapshot_every == 0:
                path = Path(args.out) / f"ctx-v13-snap-{step}.pt"
                torch.save({"config": cfg, "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    (Path(args.out) / "repair-v13.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr, "ctx": args.ctx,
        "overfitToTest": True,
        "replayedFailingItems": len(fails),
        "note": "Trains on the exact held-out failing prompts; any gain is "
                "memorization of the published suite, NOT a generalization. "
                "Diagnostic only - no promotion from this campaign.",
        "before": before, "snapshots": snapshots, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate "
          f"(OVERFIT-TO-TEST - diagnostic only)", flush=True)


if __name__ == "__main__":
    main()
