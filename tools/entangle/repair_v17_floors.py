"""Restore the published floors on a v17 grammar-corrected checkpoint.

The v17 trainer fixes the measured grammar bug (wrong vocabulary / case mix in
the old generators) and its CPU probe lifted published diff to 9/33 — but the
snapshots paid a 1-item priciest tax and drifted total/pct below their floors
(109/200: priciest 31, total 1, pct 0). This is the campaign-6 pattern applied
to that state: a SHORT, LOW-LR protective repair whose batch is majority
cheapest/priciest protection — the page's 14 prompts, exact published-grammar
keep-family replay, the `$20`-vs-`$210` short-pair shape — plus enough
published diff/total/pct to hold the new diff skill and walk total/pct back
onto the board. Snapshots are saved whenever the page self-test is 14/14; the
promotion gate (`scripts/promote-entangled.mjs` via
`tools/entangle/measure_candidate.mjs`) is the only authority.

    python tools/entangle/repair_v17_floors.py \
        --ckpt /tmp/rarext-v17-runB/snap-3000.pt --steps 600 --lr 4e-5 \
        --snapshot-every 100 --out /tmp/rarext-v17-repair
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
from train import TinyLM, VOCAB, encode  # noqa: E402
from train_diff import batch_loss, project  # noqa: E402
from gpu_train_diff import (  # noqa: E402
    published_example, suite_example, suite_held_sets,
)
from repair_shortpair import shortpair_example  # noqa: E402
from model import batched_generate  # noqa: E402
import task  # noqa: E402


def page_skills():
    return [(s["prompt"], s["want"]) for s in
            json.loads((HERE / "page-skills.json").read_text())]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--steps", type=int, default=600)
    ap.add_argument("--batch", type=int, default=24)
    ap.add_argument("--lr", type=float, default=4e-5)
    ap.add_argument("--chi", type=int, default=48)
    ap.add_argument("--project-every", type=int, default=10)
    ap.add_argument("--snapshot-every", type=int, default=100)
    ap.add_argument("--suite-seed", type=int, default=777)
    ap.add_argument("--seed", type=int, default=811)
    ap.add_argument("--out", default=str(HERE))
    ap.add_argument("--counts", default="page:6,suite:5,shortpair:3,diff:7,total:1,pct:2",
                    help="per-batch example counts; must sum to --batch (remainder goes to diff)")
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(args.seed)
    torch.set_num_threads(4)
    ck = torch.load(Path(args.ckpt), map_location="cpu")
    cfg = ck["config"]
    model = TinyLM(VOCAB, cfg["d"], cfg["layers"], cfg["heads"], cfg["ffn"], cfg["ctx"])
    model.load_state_dict(ck["state"])

    page = page_skills()
    replay_sets = task.eval_sets(args.seed)
    suite = suite_held_sets(args.suite_seed, n=12)
    rng = random.Random(args.seed + 1)

    def score_page():
        got = batched_generate(model, [p for p, _ in page], max_new=48, temperature=0.0)
        return sum(1 for (_, w), g in zip(page, got) if g == w) / len(page)

    def score_set(samples, cap=12, max_new=48):
        sub = samples[:cap]
        got = batched_generate(model, [p for p, _ in sub], max_new=max_new, temperature=0.0)
        return sum(1 for (_, w), g in zip(sub, got) if g == w) / len(sub)

    def score_suite(cap=12):
        return {fam: score_set(items, cap, max_new=24 if fam == "diff" else 48)
                for fam, items in suite.items()}

    def score_old(cap=24):
        return {name: score_set(samples, cap) for name, samples in replay_sets.items()}

    model.eval()
    page0 = score_page()
    suite0 = score_suite()
    old0 = score_old()
    pair0 = score_set([shortpair_example(rng) for _ in range(24)])
    print("before: page", f"{page0:.0%}",
          "| suite", " ".join(f"{k}={v:.0%}" for k, v in suite0.items()),
          f"| short-pair {pair0:.0%}", flush=True)
    print("before old:", {k.split()[0]: round(v, 3) for k, v in old0.items()}, flush=True)

    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
    t0 = time.time()
    snapshots = []
    for step in range(1, args.steps + 1):
        # 24-example batch (default): page 6, exact keep-family replay 5,
        # short-pair 3, published diff 7, total 1, pct 2 → cheapest/priciest
        # protection 14/24. --counts re-weights; the remainder goes to diff.
        n = args.batch
        counts = {}
        for part in args.counts.split(","):
            k, v = part.split(":", 1)
            counts[k.strip()] = max(0, int(v))
        counts["diff"] = max(0, n - sum(counts.values()))
        batch = [page[rng.randrange(len(page))] for _ in range(counts["page"])]
        batch += [suite_example(rng) for _ in range(counts["suite"])]
        batch += [shortpair_example(rng) for _ in range(counts["shortpair"])]
        batch += [published_example(rng, "diff") for _ in range(counts["diff"])]
        batch += [published_example(rng, "total") for _ in range(counts["total"])]
        batch += [published_example(rng, "pct") for _ in range(counts["pct"])]
        while len(batch) < n:
            batch.append(published_example(rng, "diff"))
        batch = [(p, a) for p, a in batch if len(encode(p)) + len(encode(a)) <= cfg["ctx"] - 16]

        model.train()
        loss = batch_loss(model, batch)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        if step % args.project_every == 0:
            model.eval()
            with torch.no_grad():
                model.load_state_dict(project(model.state_dict(), args.chi))

        if step % args.snapshot_every == 0:
            model.eval()
            pg = score_page()
            s = score_suite()
            sp = score_set([shortpair_example(rng) for _ in range(24)])
            print(f"  step {step:>4} loss {float(loss):.3f} page {pg:.0%} "
                  + " ".join(f"{k}={v:.0%}" for k, v in s.items())
                  + f" short-pair {sp:.0%} [{time.time()-t0:.0f}s]", flush=True)
            if pg == 1.0:
                path = out / f"v17fix-snap-{step}.pt"
                torch.save({"config": cfg, "state": {k: v.clone() for k, v in model.state_dict().items()}}, path)
                snapshots.append({"step": step, "path": str(path), "suite": s,
                                  "short_pair": sp})
                print(f"    page 14/14 — snapshot {path.name}", flush=True)

    (out / "repair-v17-floors.json").write_text(json.dumps({
        "ckpt": args.ckpt, "steps": args.steps, "lr": args.lr, "batch": args.batch,
        "suite_seed": args.suite_seed,
        "before": {"page": page0, "suite": suite0, "short_pair": pair0, "old": old0},
        "snapshots": snapshots,
    }, indent=1) + "\n")
    print(f"\n{len(snapshots)} snapshot(s) for the engine gate → {out}", flush=True)


if __name__ == "__main__":
    main()
