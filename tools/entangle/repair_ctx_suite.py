"""Campaign: repair the published `diff` and `pct` families on the ctx-512 state.

The ctx-512 extension holds lookup/cheapest/priciest at their floors and adds
long-ledger depth, but the promotion floors refused it on diff (0/33 vs
baseline 4) and pct (0/33 vs baseline 3). The earlier suite-anchoring attempt
failed because each batch carried only ~0.33 diff examples: 14 page anchors +
4 long ledgers + 2 replay + 2 suite examples split over six families. This is
the FOCUSED repair the refusal note called for — the original baseline reached
4/33 and 3/33 only through dedicated repair loops of this shape.

Batch composition (n=20): page 3, old skills 3, long ledgers 3, **diff 6**,
total 2, pct 2, keep-family suite 1. Deep protections are anchored every step,
the χ=48 projection is maintained, and snapshots are kept only when the page
self-test and the keep-families still hold.

    python tools/entangle/repair_ctx_suite.py --ckpt tools/entangle/ctx512-recovery.pt \
        --steps 1200 --lr 1e-4 --snapshot-every 100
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
from gpu_train_ctx import (  # noqa: E402
    suite_example, suite_held_sets, long_held, ledger_example,
    page_skills, SUITE_FAMILIES,
)
from model import batched_generate  # noqa: E402
import task  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--steps", type=int, default=1200)
    ap.add_argument("--batch", type=int, default=20)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--chi", type=int, default=48)
    ap.add_argument("--project-every", type=int, default=10)
    ap.add_argument("--snapshot-every", type=int, default=100)
    ap.add_argument("--eval-every", type=int, default=100)
    ap.add_argument("--rows-hi", type=int, default=22)
    ap.add_argument("--seed", type=int, default=4242)
    ap.add_argument("--out", default="/tmp/ctx-repair")
    args = ap.parse_args()
    Path(args.out).mkdir(parents=True, exist_ok=True)

    torch.manual_seed(args.seed)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = ck["config"]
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
    before = {
        "page": score_page(),
        "old": score_old(),
        "suite": score_suite(),
        "long": score_long(),
    }
    print("before page", f"{before['page']:.0%}",
          "| suite", {k: round(v, 2) for k, v in before["suite"].items()},
          "| long", {k: round(v, 2) for k, v in before["long"].items()}, flush=True)

    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, betas=(0.9, 0.95), weight_decay=0.01)
    t0 = time.time()
    snapshots = []
    hist = []

    for step in range(1, args.steps + 1):
        # short warmup, then cosine decay to lr/10
        if step <= 50:
            lr_now = args.lr * step / 50
        else:
            frac = (step - 50) / max(1, args.steps - 50)
            lr_now = (args.lr / 10) + (args.lr - args.lr / 10) * 0.5 * (1 + torch.cos(torch.tensor(3.141592653589793 * frac)).item())
        for g in opt.param_groups:
            g["lr"] = lr_now

        batch = []
        batch += [page[rng.randrange(len(page))] for _ in range(3)]
        for _ in range(3):
            name = rng.choice(list(replay_sets))
            batch.append(replay_sets[name][rng.randrange(24)])
        for _ in range(3):
            ex = ledger_example(rng, rng.randint(4, args.rows_hi))
            if ex and len(encode(ex[0])) + len(encode(ex[1])) <= cfg["ctx"] - 64:
                batch.append(ex)
        batch += [diff_example(rng, 4) for _ in range(6)]
        batch += [suite_example(rng, "total") for _ in range(2)]
        batch += [suite_example(rng, "pct") for _ in range(2)]
        batch.append(suite_example(rng, rng.choice(["lookup", "cheapest", "priciest"])))
        batch = [(p, a) for p, a in batch if len(encode(p)) + len(encode(a)) <= cfg["ctx"] - 64]

        model.train()
        rows, starts = [], []
        for prompt, answer in batch:
            pi = encode(prompt)
            rows.append(pi + encode(answer) + [EOS])
            starts.append(len(pi))
        width = max(len(r) for r in rows)
        ids = torch.full((len(rows), width), EOS, dtype=torch.long)
        tgt = torch.full((len(rows), width), -100, dtype=torch.long)
        for i, row in enumerate(rows):
            ids[i, :len(row)] = torch.tensor(row)
            tgt[i, starts[i]:len(row)] = torch.tensor(row[starts[i]:])
        _, loss = model(ids, tgt)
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
            keep_ok = (suite.get("lookup", 0) >= 0.75 and suite.get("cheapest", 0) >= 0.75
                       and suite.get("priciest", 0) >= 0.75)
            row = {
                "step": step, "loss": round(float(loss), 4), "lr": lr_now,
                "page": pg, "worstOldDelta": worst_old,
                "suite": suite, "long": long_,
            }
            hist.append(row)
            print(f"  step {step:>4} loss {float(loss):.3f} page {pg:.0%} "
                  + " ".join(f"{k}={v:.0%}" for k, v in suite.items())
                  + " | long " + " ".join(f"{k}r={v:.0%}" for k, v in long_.items())
                  + f" | worstOld {worst_old:+.2f} [{time.time()-t0:.0f}s]", flush=True)
            if pg == 1.0 and worst_old <= 0.07 and keep_ok:
                path = Path(args.out) / f"ctx-suite-snap-{step}.pt"
                torch.save({"config": cfg,
                            "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": path.name, "suite": suite,
                                  "long": long_, "worstOldDelta": worst_old})
                print(f"    snapshot {path.name}", flush=True)

    (Path(args.out) / "repair-ctx-suite.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr,
        "before": before, "snapshots": snapshots, "history": hist,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate", flush=True)


if __name__ == "__main__":
    main()
