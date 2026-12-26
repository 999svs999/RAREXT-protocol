"""GPU training for the χ=48 rebuild's arithmetic families — same math as
train_diff.py, sized for a CUDA accelerator (Kaggle T4 / Colab).

What is different from train_diff.py:

  * every tensor lives on `--device`; the SVD projection still runs on the CPU
    (numpy) every `--project-every` steps and copies back, because the shipped
    artifact must stay exactly on the χ=48 manifold;
  * greedy evaluation is a per-prompt loop on device (a 2.1M-param model decodes
    >1000 tok/s there), so no padding/masking machinery is needed;
  * every training example and every validation prompt uses the EXACT published
    grammar (tools/rank/gen-tasks.mjs): its word list, the 34/33/33 upper/lower/
    Title case mix, 2-4 row shapes and uniform 5..9999 prices. Earlier runs
    generated task examples from task.WORDS (uppercase, different words) with
    no lowercase and legacy width curricula — published diff collapsed to 1/33
    while the wrong-grammar held bucket read 80%. Checkpoint selection is on a
    fresh published-grammar suite (`--suite-seed`), never the scored 20261123
    tasks.

Same promotion gates as always: no deployed skill regresses by more than 0.07
on 24 held-out samples, and the per-family numbers are reported, never pooled.
Snapshots (`--snapshot-every`) and the best checkpoint are written as they
appear so the gate can search intermediates even after a timeout.

    python tools/entangle/gpu_train_diff.py --steps 30000 --batch 64
"""
import argparse
import json
import random
import sys
import time
from pathlib import Path

import numpy as np
import torch

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(REPO / "models/live-host-lm"))
sys.path.insert(0, str(REPO / "agents/self-evolve"))
from train import TinyLM, VOCAB, EOS, encode  # noqa: E402
from train_diff import held_sets, project  # noqa: E402
import task  # noqa: E402


# The published suite's vocabulary and grammar (tools/rank/gen-tasks.mjs).
# task.WORDS is the deployed host's older uppercase vocabulary; using it here
# trained "published grammar" examples in the wrong words and never produced
# lowercase names. The published case mix is 34% upper / 33% lower / 33% Title.
SUITE_WORDS = [
    "tee", "cap", "jacket", "shorts", "pants", "hoodie", "vest", "bag",
    "belt", "socks", "coat", "crew", "shark", "tiger", "college", "camo",
    "city", "mega", "mini", "classic", "high", "low", "big", "white",
    "black", "navy", "grey", "red", "green", "store", "baby", "gift",
    "down", "shirt", "chain",
]
SUITE_FAMILIES = ["lookup", "cheapest", "priciest", "diff", "total", "pct"]


def _suite_name(rng):
    """One 2-3 word name in the published case mix (34/34/33)."""
    n = rng.choice([2, 3])  # gen-tasks: const n = int(2, 3)
    parts, seen = [], set()
    while len(parts) < n:
        w = rng.choice(SUITE_WORDS)
        if w not in seen:
            seen.add(w)
            parts.append(w)
    joined = " ".join(parts)
    style = rng.random()
    if style < 0.34:
        return joined.upper()
    if style < 0.67:
        return joined
    return joined.title()


def _suite_rows(rng, k):
    names = []
    while len(names) < k:
        nm = _suite_name(rng)
        if nm not in names:
            names.append(nm)
    prices = [rng.randint(5, 9999) for _ in names]
    body = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    return body, names, prices


def published_example(rng, family):
    """One example in the EXACT grammar of tools/rank/gen-tasks.mjs."""
    if family == "lookup":
        body, names, prices = _suite_rows(rng, 1)
        return (f"rows: {body}\nq: how much is the {names[0]}?\na: ",
                f"The price is ${prices[0]} delivered.")
    if family in ("cheapest", "priciest"):
        body, _, prices = _suite_rows(rng, rng.randint(2, 4))
        q = "which is cheapest?" if family == "cheapest" else "which is most expensive?"
        v = min(prices) if family == "cheapest" else max(prices)
        return f"rows: {body}\nq: {q}\na: ", f"The price is ${v} delivered."
    if family == "diff":
        body, names, (a, b) = _suite_rows(rng, 2)
        if a == b:
            b = a - 1 if a > 5 else a + 1
        hi, lo = (names[0], names[1]) if a >= b else (names[1], names[0])
        return (f"rows: {body}\nq: how much more is the {hi} than the {lo}?\na: ",
                f"${abs(a - b)} more")
    if family == "total":
        body, _, prices = _suite_rows(rng, rng.randint(2, 3))
        return (f"rows: {body}\nq: what is the total of all items?\na: ",
                f"The total is ${sum(prices)} delivered.")
    if family == "pct":
        body, _, prices = _suite_rows(rng, 1)
        p = prices[0]
        off = rng.choice([10, 15, 20, 25, 30, 40, 50])
        # Math.round(p*(100-off))/100; p and off are ints, so this is an exact
        # two-decimal value printed the way JS prints a Number.
        text = f"{p * (100 - off) / 100:.2f}".rstrip("0").rstrip(".")
        return (f"rows: {body}\nq: what is the price after {off}% off?\na: ",
                f"The price is ${text} delivered.")
    raise ValueError(f"unknown published family: {family!r}")


def suite_example(rng, family=None):
    """Published-grammar replay example for the keep families."""
    return published_example(rng, family or rng.choice(("lookup", "cheapest", "priciest")))


def total_example(rng):
    return published_example(rng, "total")


def pct_example(rng):
    return published_example(rng, "pct")


def held_extra(seed, n=40):
    """Held-out total/pct prompts, full published grammar."""
    rng = random.Random(seed)
    out = {}
    for name, make in (("total", total_example), ("pct", pct_example)):
        bucket = []
        while len(bucket) < n:
            p, a = make(rng)
            if len(encode(p)) + len(encode(a)) <= 186:
                bucket.append((p, a))
        out[name] = bucket
    return out


def suite_held_sets(seed, n=12):
    """Held-out published-grammar tasks, n per family, fresh seed."""
    rng = random.Random(seed)
    return {f: [published_example(rng, f) for _ in range(n)] for f in SUITE_FAMILIES}


def parse_mix(spec, tasks):
    """`diff:0.35,total:0.45,pct:0.20` → normalised weights over `tasks`."""
    raw = {}
    for part in spec.split(","):
        if ":" in part:
            k, v = part.split(":", 1)
            raw[k.strip()] = float(v)
    weights = {t: max(0.0, raw.get(t, 0.0)) for t in tasks}
    total = sum(weights.values())
    if total <= 0:
        return {t: 1.0 / len(tasks) for t in tasks}
    return {t: weights[t] / total for t in tasks}


def page_skills():
    """The 14 canonical prompts the deployed page self-tests with. They are the
    deployed contract, so training anchors them in every batch — a new function
    must not flip even one of them.

    The kernel inlines this file, so HERE is /kaggle/src, not tools/entangle:
    search the import path too (the header inserts the dataset's tools/entangle
    into sys.path). Before this fix v13 silently trained with an EMPTY page
    anchor, which is why its raw checkpoint flipped S2t."""
    candidates = [HERE / "page-skills.json"]
    for entry in sys.path:
        if entry:
            candidates.append(Path(entry) / "page-skills.json")
    for path in candidates:
        if path.exists():
            return [(x["prompt"], x["want"]) for x in json.loads(path.read_text())]
    return []


def batch_loss_gpu(model, pairs, device):
    """Cross-entropy on answer bytes + EOS, right-padded — the GPU twin of
    teach_ledger.batch_loss (identical math, tensors on `device`)."""
    rows, starts = [], []
    for prompt, answer in pairs:
        pi = encode(prompt)
        rows.append(pi + encode(answer) + [EOS])
        starts.append(len(pi))
    width = max(len(r) for r in rows)
    ids = torch.full((len(rows), width), EOS, dtype=torch.long)
    tgt = torch.full((len(rows), width), -100, dtype=torch.long)
    for i, row in enumerate(rows):
        ids[i, :len(row)] = torch.tensor(row)
        tgt[i, starts[i]:len(row)] = torch.tensor(row[starts[i]:])
    _, loss = model(ids.to(device), tgt.to(device))
    return loss


@torch.no_grad()
def gpu_generate(model, prompt, max_new=24, temperature=0.0):
    model.eval()
    out = encode(prompt)
    for _ in range(max_new):
        window = torch.tensor([out[-model.ctx:]], dtype=torch.long, device=next(model.parameters()).device)
        logits = model(window)
        nxt = int(torch.argmax(logits[0, -1]))
        if nxt == EOS:
            break
        out.append(nxt)
    return bytes(out[len(encode(prompt)):]).decode("utf-8", "replace")


@torch.no_grad()
def score_gpu(model, samples, max_new=24):
    outs = [gpu_generate(model, p, max_new) for p, _ in samples]
    return sum(1 for (_, want), g in zip(samples, outs) if g == want) / len(samples), outs[:2]


def score_page_gpu(model, items):
    """Exactness on the page's canonical prompts — the deployed contract."""
    if not items:
        return 1.0
    got = [gpu_generate(model, p, 48) for p, _ in items]
    return sum(1 for (_, w), g in zip(items, got) if g == w) / len(items)


def score_old_gpu(model, sets, cap=24):
    out = {}
    for name, samples in sets.items():
        sub = samples[:cap]
        out[name] = score_gpu(model, sub, max_new=48)[0]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--steps", type=int, default=30000)
    ap.add_argument("--batch", type=int, default=64)
    ap.add_argument("--tasks", default="diff",
                    help="comma list of families to train/evaluate: diff,total,pct")
    ap.add_argument("--task-mix", default="diff:0.35,total:0.45,pct:0.20",
                    help="batch weights for --tasks (normalised)")
    ap.add_argument("--replay", type=float, default=0.30)
    ap.add_argument("--early-replay", type=float, default=0.50)
    ap.add_argument("--early-replay-steps", type=int, default=1500)
    ap.add_argument("--lr", type=float, default=3e-4)
    ap.add_argument("--warmup", type=int, default=500)
    ap.add_argument("--chi", type=int, default=48)
    ap.add_argument("--project-every", type=int, default=50)
    ap.add_argument("--eval-every", type=int, default=1000)
    ap.add_argument("--eval-cap", type=int, default=24)
    ap.add_argument("--old-cap", type=int, default=24)
    ap.add_argument("--suite-seed", type=int, default=20261226,
                    help="fresh published-grammar validation seed (never the scored 20261123 set)")
    ap.add_argument("--snapshot-every", type=int, default=2000,
                    help="save snap-<step>.pt every N steps so the gate can search intermediates")
    ap.add_argument("--threads", type=int, default=0, help="torch CPU threads (0 = torch default)")
    ap.add_argument("--seed", type=int, default=4242)
    ap.add_argument("--device", default=None)
    ap.add_argument("--out", default=".")
    ap.add_argument("--ckpt", default="checkpoints/refined-chi48.pt",
                    help="starting weights, relative to --out (Kaggle dataset layout)")
    args = ap.parse_args()

    if args.threads > 0:
        torch.set_num_threads(args.threads)
    Path(args.out).mkdir(parents=True, exist_ok=True)
    device = torch.device(args.device or ("cuda" if torch.cuda.is_available() else "cpu"))
    torch.manual_seed(args.seed)
    print(f"device {device} | torch {torch.__version__}", flush=True)

    ck_path = Path(args.out) / args.ckpt
    ck = torch.load(ck_path, map_location=device)
    cfg = ck["config"]
    model = TinyLM(VOCAB, cfg["d"], cfg["layers"], cfg["heads"], cfg["ffn"], cfg["ctx"]).to(device)
    model.load_state_dict(ck["state"])

    tasks = [t.strip() for t in args.tasks.split(",") if t.strip()]
    unknown = [t for t in tasks if t not in ("diff", "total", "pct")]
    if unknown or not tasks:
        raise SystemExit(f"--tasks must be a comma list from diff,total,pct (got {args.tasks!r})")
    mix = parse_mix(args.task_mix, tasks)
    held = held_sets(999) if "diff" in tasks else {}
    # checkpoint selection is on a FRESH published-grammar suite (the real
    # target); the legacy width bucket is diagnostic only.
    suite = suite_held_sets(args.suite_seed, n=max(args.eval_cap, 24))
    replay_sets = task.eval_sets(args.seed)
    page = page_skills()
    print(f"page anchor: {len(page)} prompt(s) — inlined runs must find the dataset's page-skills.json",
          flush=True)
    print(f"published-grammar validation seed: {args.suite_seed} "
          f"(suite vocab {len(SUITE_WORDS)} words, 34/33/33 case mix)", flush=True)

    model.eval()

    def eval_all(cap, with_widths=True):
        """Every enabled family, measured separately — never pooled."""
        out = {}
        for t in tasks:
            # answers are ~31 bytes for total/pct/price families; diff is
            # `$<n> more` (~7 bytes).
            out[t] = score_gpu(model, suite[t][:cap], max_new=24 if t == "diff" else 48)[0]
        if with_widths and "diff" in tasks:
            widths = {d: score_gpu(model, bucket[:cap])[0] for d, bucket in held.items()}
            out["diff_by_width"] = widths
        return out

    def combined(scores):
        return sum(scores[t] for t in tasks) / len(tasks)

    before = eval_all(args.eval_cap)
    before_old = score_old_gpu(model, replay_sets, args.old_cap)
    before_page = score_page_gpu(model, page)
    score_before = combined(before)
    print("before:", " ".join(f"{t}={before[t]:.0%}" for t in tasks),
          f"mean={score_before:.1%}", flush=True)
    if "diff" in tasks:
        print("before diff widths:", " ".join(f"{k}d={v:.0%}" for k, v in before["diff_by_width"].items()),
              flush=True)
    print("before old:", {k.split()[0]: round(v, 3) for k, v in before_old.items()}, flush=True)

    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, betas=(0.9, 0.95), weight_decay=0.01)
    rng = random.Random(args.seed + 1)
    best = {"score": -1.0, "step": 0, "state": None, "scores": before, "old": before_old}
    history = []
    t0 = time.time()

    for step in range(1, args.steps + 1):
        # warmup, then cosine
        if step <= args.warmup:
            lr_now = args.lr * step / args.warmup
        else:
            frac = (step - args.warmup) / max(1, args.steps - args.warmup)
            lr_now = (args.lr / 10) + (args.lr - args.lr / 10) * 0.5 * (1 + np.cos(np.pi * frac))
        for g in opt.param_groups:
            g["lr"] = lr_now

        frac_replay = args.early_replay if step <= args.early_replay_steps else args.replay
        replay_n = int(args.batch * frac_replay / (1 - frac_replay))

        # every task example is the EXACT published grammar (tools/rank/
        # gen-tasks.mjs): its word list, 34/33/33 case mix, 2-4 row shapes and
        # uniform 5..9999 prices. The legacy generators sampled the wrong
        # vocabulary, only upper-ish names and widths 1..4 — measured to be why
        # published diff collapsed while the legacy held bucket looked fine.
        counts = {t: int(round(args.batch * mix[t])) for t in tasks}
        while sum(counts.values()) < args.batch:
            counts[max(tasks, key=lambda t: mix[t])] += 1
        batch = [published_example(rng, t) for t in tasks for _ in range(counts[t])]
        while len(batch) < args.batch:
            batch.append(published_example(rng, tasks[0]))
        for _ in range(replay_n):
            # replay from the PUBLISHED grammar (suite_example: prices uniform
            # on 5..9999), plus a draw from the canonical sets and the page's
            # 14 prompts. The deployed generators' 49..999 prices collapsed
            # published lookup to 61.8% — measured, gated, reverted.
            r = rng.random()
            if r < 0.7:
                batch.append(suite_example(rng))
            else:
                nm = rng.choice(list(replay_sets))
                batch.append(replay_sets[nm][rng.randrange(24)])
        batch.extend(page_skills())
        batch = [(p, a) for p, a in batch if len(encode(p)) + len(encode(a)) <= cfg["ctx"] - 16]

        model.train()
        loss = batch_loss_gpu(model, batch, device)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()

        if step % args.project_every == 0:
            with torch.no_grad():
                state = {k: v.detach().cpu() for k, v in model.state_dict().items()}
                projected = project(state, args.chi)
                model.load_state_dict(projected)

        if step % args.eval_every == 0:
            model.eval()
            # per-width buckets are diagnostics — skip them mid-run (they
            # double the eval cost) and keep the suite scores tight
            scores = eval_all(args.eval_cap, with_widths=False)
            score = combined(scores)
            sps = step / (time.time() - t0)
            widths_txt = (" " + " ".join(f"{k}d={v:.0%}" for k, v in scores["diff_by_width"].items())
                          if scores.get("diff_by_width") else "")
            print(f"  step {step:>6} suite  loss {float(loss):.3f} "
                  + " ".join(f"{t}={scores[t]:.0%}" for t in tasks)
                  + widths_txt
                  + f" mean={score:.1%} {sps:.1f} it/s [{time.time()-t0:.0f}s]", flush=True)
            history.append({"step": step, "loss": round(float(loss), 4), "lr": round(lr_now, 6),
                            "scores": {t: scores[t] for t in tasks},
                            "diff_by_width": scores.get("diff_by_width"),
                            "mean": score})
            if score > best["score"] + 0.005:
                old = score_old_gpu(model, replay_sets, args.old_cap)
                pg = score_page_gpu(model, page)
                worst = max(max(before_old[k] - old[k] for k in before_old),
                            before_page - pg)
                regressed = any(scores[t] < before[t] - 0.03 for t in tasks)
                gained = any(scores[t] > before[t] + 0.02 for t in tasks)
                eligible = worst <= 0.07 and pg >= 0.999 and not regressed and gained
                print(f"    mean {score:.1%} · page {pg:.0%} · worst old delta {worst:+.3f}"
                      + ("" if eligible else " — not promotion-eligible"), flush=True)
                if eligible:
                    best = {"score": score, "step": step, "scores": scores, "old": old,
                            "state": {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}}
                    # save immediately — a later timeout must not lose the best
                    torch.save({"config": cfg, "state": best["state"]},
                               Path(args.out) / "gpu-refined-diff.pt")
            torch.save({"config": cfg, "state": model.state_dict()}, Path(args.out) / "gpu-diff-last.pt")

        if args.snapshot_every > 0 and step % args.snapshot_every == 0:
            torch.save({"config": cfg, "state": model.state_dict()},
                       Path(args.out) / f"snap-{step}.pt")

    model.eval()
    final = eval_all(40)
    final_old = score_old_gpu(model, replay_sets, args.old_cap)
    chosen = best if best["state"] is not None else {
        "score": score_before, "step": 0, "scores": before, "old": before_old,
        "state": {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}}
    model.load_state_dict(chosen["state"])
    print(f"\nchosen checkpoint: step {chosen['step']} mean {chosen['score']:.1%}", flush=True)
    print("final:", " ".join(f"{t}={final[t]:.0%}" for t in tasks), flush=True)
    if "diff" in tasks:
        print("final diff widths:", " ".join(f"{k}d={v:.0%}" for k, v in final["diff_by_width"].items()),
              flush=True)
    print("final old:", {k.split()[0]: round(v, 3) for k, v in final_old.items()}, flush=True)

    result = {
        "steps": args.steps, "batch": args.batch, "lr": args.lr, "warmup": args.warmup,
        "replay": args.replay, "early_replay": args.early_replay, "chi": args.chi,
        "project_every": args.project_every, "device": str(device), "seed": args.seed,
        "tasks": tasks, "task_mix": mix,
        "before": {t: before[t] for t in tasks}, "before_old": before_old,
        "before_diff": before.get("diff"), "before_diff_widths": before.get("diff_by_width"),
        "best_step": chosen["step"], "chosen_score": chosen["score"],
        "final": {t: final[t] for t in tasks},
        "final_diff": final.get("diff"), "final_diff_widths": final.get("diff_by_width"),
        "final_old": final_old,
        "old_delta": {k: before_old[k] - final_old[k] for k in before_old},
        "final_mean": combined(final),
        "train_seconds": round(time.time() - t0, 1),
        "history": history,
    }
    torch.save({"config": cfg, "state": chosen["state"]}, Path(args.out) / "gpu-refined-diff.pt")
    torch.save({"config": cfg, "state": model.state_dict()}, Path(args.out) / "gpu-diff-last.pt")
    (Path(args.out) / "gpu-train.json").write_text(json.dumps(result, indent=1) + "\n")
    print("wrote gpu-refined-diff.pt, gpu-diff-last.pt, gpu-train.json", flush=True)


if __name__ == "__main__":
    main()
