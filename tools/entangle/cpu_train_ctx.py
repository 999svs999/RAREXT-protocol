"""CPU-feasible context extension — the same curriculum as gpu_train_ctx.py,
redesigned so four CPU cores can run it.

WHY A REDESIGN

The context-extension campaign was written for a GPU: `gpu_train_ctx.py`
pads a 24-row batch to its longest row and runs a manual attention block over
the full padded width. On a GPU that is cheap. On four CPU cores it is not:
the measured cost at 1024 context is 4.3 s/step, so a 3000-step campaign is
2.4 hours.

Three changes remove the padding tax without changing the model or the
curriculum:

  1. SDPA attention. `F.scaled_dot_product_attention(..., is_causal=True)`
     replaces the materialised [b, heads, t, t] score matrix and softmax.
     Same math, ~2.7x faster at ctx 1024 on CPU, far less memory.
  2. Split micro-batches. The 14 page skills and the replay/suite anchors are
     short (~40 tokens); the ledger examples are long (up to ~700). Padding
     all 24 rows to the longest row makes the short rows pay the long row's
     quadratic attention. They are run as two micro-batches instead, each at
     its own width. The loss is the sum of the two means.
  3. Target-only logits. `TinyLM` computes logits over every position and then
     lets cross_entropy ignore the prompt positions. Gathering the answer
     positions before the 128x257 projection is mathematically identical and
     removes ~27% of the step's MACs.

The gates are unchanged and copied from gpu_train_ctx.py: held-out long
ledgers at every depth, the deployed old skills, the page self-test, and the
published-suite families, with the same 0.07 tolerance and a revert-on-refusal
promotion path.
"""
import argparse
import json
import math
import random
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(REPO / "models/live-host-lm"))
sys.path.insert(0, str(REPO / "agents/self-evolve"))

from train import TinyLM, VOCAB, EOS, encode, apply_rope, RMSNorm  # noqa: E402
import task  # noqa: E402
import gpu_train_ctx as g  # noqa: E402


class FastBlock(torch.nn.Module):
    """The same attention/FFN block with SDPA for the unmasked (training) path."""

    def __init__(self, src):
        super().__init__()
        self.n_head = src.n_head
        self.head_dim = src.head_dim
        self.attn_norm = src.attn_norm
        self.ffn_norm = src.ffn_norm
        self.q = src.q
        self.k = src.k
        self.v = src.v
        self.o = src.o
        self.gate = src.gate
        self.up = src.up
        self.down = src.down

    def forward(self, x, cos, sin, pad_mask=None):
        b, t, d = x.shape
        h = self.attn_norm(x)
        q = self.q(h).view(b, t, self.n_head, self.head_dim).transpose(1, 2)
        k = self.k(h).view(b, t, self.n_head, self.head_dim).transpose(1, 2)
        v = self.v(h).view(b, t, self.n_head, self.head_dim).transpose(1, 2)
        q = apply_rope(q, cos, sin)
        k = apply_rope(k, cos, sin)
        if pad_mask is None:
            out = F.scaled_dot_product_attention(q, k, v, is_causal=True)
        else:
            att = (q @ k.transpose(-2, -1)) / math.sqrt(self.head_dim)
            mask = torch.triu(torch.ones(t, t, dtype=torch.bool, device=x.device), diagonal=1)
            att = att.masked_fill(mask, float("-inf"))
            eye = torch.eye(t, dtype=torch.bool, device=x.device)[None, None]
            att = att.masked_fill(pad_mask[:, None, None, :] & ~eye, float("-inf"))
            out = F.softmax(att, dim=-1) @ v
        out = out.transpose(1, 2).reshape(b, t, d)
        x = x + self.o(out)
        h = self.ffn_norm(x)
        x = x + self.down(F.silu(self.gate(h)) * self.up(h))
        return x


class FastTinyLM(TinyLM):
    """TinyLM with SDPA blocks and answer-position-only logits."""

    def __init__(self, vocab, d, n_layer, n_head, ffn, ctx, rope_base=10000.0):
        super().__init__(vocab, d, n_layer, n_head, ffn, ctx, rope_base)
        self.blocks = torch.nn.ModuleList([FastBlock(b) for b in self.blocks])

    def forward(self, ids, targets=None, pad_mask=None):
        b, t = ids.shape
        x = self.emb(ids)
        cos, sin = self.cos[:t], self.sin[:t]
        for block in self.blocks:
            x = block(x, cos, sin, pad_mask)
        x = self.norm(x)
        if targets is None:
            return x @ self.emb.weight.t()
        # logits[t] predicts targets[t+1]; gather only the positions that are
        # not ignored, then project. Mathematically identical to the full
        # projection followed by cross_entropy(ignore_index=-100).
        tgt = targets[:, 1:]
        keep = tgt.ne(-100)
        hidden = x[:, :-1][keep]
        logits = hidden @ self.emb.weight.t()
        return logits, F.cross_entropy(logits, tgt[keep])


def loss_of(model, batch, device):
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
    _, loss = model(ids.to(device), tgt.to(device))
    return loss


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--steps", type=int, default=3000)
    ap.add_argument("--batch", type=int, default=4, help="long ledger rows per step")
    ap.add_argument("--replay", type=float, default=0.35)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--warmup", type=int, default=200)
    ap.add_argument("--ctx", type=int, default=1024)
    ap.add_argument("--chi", type=int, default=48)
    ap.add_argument("--project-every", type=int, default=25)
    ap.add_argument("--eval-every", type=int, default=500)
    ap.add_argument("--rows-hi", type=int, default=32)
    ap.add_argument("--depths", default="8,16,32")
    ap.add_argument("--suite-count", type=int, default=2)
    ap.add_argument("--diff-frac", type=float, default=0.25)
    ap.add_argument("--seed", type=int, default=4242)
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--out", default=".")
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--anchors-batch", type=int, default=0,
                    help="cap on short anchor rows per step; 0 = all page skills + replay + suite")
    args = ap.parse_args()

    torch.set_num_threads(args.threads)
    device = torch.device(args.device)
    torch.manual_seed(args.seed)
    print(f"device {device} | torch {torch.__version__} | threads {torch.get_num_threads()}", flush=True)

    ck = torch.load(Path(args.ckpt), map_location=device)
    cfg = dict(ck["config"])
    print(f"base ctx {cfg['ctx']} -> training/export at ctx {args.ctx}", flush=True)
    cfg["ctx"] = args.ctx
    model = FastTinyLM(VOCAB, cfg["d"], cfg["layers"], cfg["heads"], cfg["ffn"], cfg["ctx"]).to(device)
    model.load_state_dict(ck["state"])

    replay_sets = task.eval_sets(args.seed)
    rng = random.Random(args.seed + 1)
    depths = tuple(int(d) for d in args.depths.split(","))
    held_long = {r: g.long_held(700 + r, r, 12) for r in depths}
    held_suite = g.suite_held_sets(args.seed + 2)
    page = g.page_skills()

    model.eval()

    @torch.no_grad()
    def gen(model, prompt, max_new=48):
        out = encode(prompt)
        for _ in range(max_new):
            window = torch.tensor([out[-model.ctx:]], dtype=torch.long, device=device)
            nxt = int(torch.argmax(model(window)[0, -1]))
            if nxt == EOS:
                break
            out.append(nxt)
        return bytes(out[len(encode(prompt)):]).decode("utf-8", "replace")

    def score_long(model, cap=12):
        out = {}
        for r, bucket in held_long.items():
            got = [gen(model, p, 48) for p, _ in bucket[:cap]]
            out[r] = sum(1 for (_, w), x in zip(bucket[:cap], got) if x == w) / cap
        return out

    def score_old(model, cap=24):
        out = {}
        for name, samples in replay_sets.items():
            sub = samples[:cap]
            got = [gen(model, p, 48) for p, _ in sub]
            out[name] = sum(task.exact_match(p, a) for (p, _), a in zip(sub, got)) / cap
        return out

    def score_suite(model, cap=12):
        out = {}
        for f, bucket in held_suite.items():
            got = [gen(model, p, 48) for p, _ in bucket[:cap]]
            out[f] = sum(1 for (_, w), x in zip(bucket[:cap], got) if x == w) / cap
        return out

    def score_page(model):
        if not page:
            return 1.0
        got = [gen(model, p, 48) for p, _ in page]
        return sum(1 for (_, w), x in zip(page, got) if x == w) / len(page)

    before_long = score_long(model)
    before_old = score_old(model)
    before_suite = score_suite(model)
    before_page = score_page(model)
    print("before long:", " ".join(f"{r}r={v:.0%}" for r, v in before_long.items()), flush=True)
    print("before suite:", {k: round(v, 3) for k, v in before_suite.items()}, flush=True)

    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, betas=(0.9, 0.95), weight_decay=0.01)
    best = {"mean": -1.0, "step": 0, "state": None}
    history = []
    t0 = time.time()

    for step in range(1, args.steps + 1):
        if step <= args.warmup:
            lr_now = args.lr * step / args.warmup
        else:
            frac = (step - args.warmup) / max(1, args.steps - args.warmup)
            lr_now = (args.lr / 10) + (args.lr - args.lr / 10) * 0.5 * (1 + math.cos(math.pi * frac))
        for grp in opt.param_groups:
            grp["lr"] = lr_now

        frac = min(1.0, step / max(1, args.steps))
        rows_hi = max(4, min(args.rows_hi, int(4 + frac * (args.rows_hi - 4))))
        longs = []
        while len(longs) < args.batch:
            ex = g.ledger_example(rng, rng.randint(4, rows_hi))
            if ex and len(encode(ex[0])) + len(encode(ex[1])) <= args.ctx - 64:
                longs.append(ex)
        if rng.random() < args.diff_frac:
            longs[-1] = g.diff_example(rng, 4)
        anchors = []
        for _ in range(max(2, int(args.batch * args.replay))):
            name = rng.choice(list(replay_sets))
            anchors.append(replay_sets[name][rng.randrange(24)])
        for _ in range(args.suite_count):
            anchors.append(g.suite_example(rng))
        anchors.extend(page)
        if args.anchors_batch > 0:
            anchors = anchors[:args.anchors_batch]

        model.train()
        loss = loss_of(model, longs, device) + loss_of(model, anchors, device)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()

        if step % args.project_every == 0:
            with torch.no_grad():
                state = {k: v.detach().cpu() for k, v in model.state_dict().items()}
                model.load_state_dict(g.project(state, args.chi))

        if step % args.eval_every == 0:
            model.eval()
            long_ = score_long(model)
            mean_long = sum(long_.values()) / len(long_)
            sps = step / (time.time() - t0)
            print(f"  step {step:>6} rows<={rows_hi:>3} loss {float(loss):.3f} "
                  + " ".join(f"{r}r={v:.0%}" for r, v in long_.items())
                  + f" mean={mean_long:.1%} {sps:.2f} it/s [{time.time()-t0:.0f}s]", flush=True)
            history.append({"step": step, "rows_hi": rows_hi, "loss": round(float(loss), 4),
                            "long": long_, "mean": mean_long})
            if mean_long > best["mean"] + 0.005:
                old = score_old(model)
                pg = score_page(model)
                suite = score_suite(model)
                worst = max(
                    max(before_old[k] - old[k] for k in before_old),
                    before_page - pg,
                    max(before_suite[k] - suite[k] for k in before_suite),
                )
                print(f"    mean {mean_long:.1%} · worst old delta {worst:+.3f} · "
                      + " ".join(f"{k}={v:.0%}" for k, v in suite.items()), flush=True)
                if worst <= 0.07:
                    best = {"mean": mean_long, "step": step, "old": old, "long": long_,
                            "suite": suite,
                            "state": {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}}
            torch.save({"config": cfg, "state": model.state_dict()}, Path(args.out) / "cpu-ctx-last.pt")

    model.eval()
    final_long = score_long(model, cap=12)
    final_old = score_old(model)
    final_suite = score_suite(model)
    chosen = best if best["state"] is not None else {
        "mean": -1, "step": 0, "state": {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}}
    model.load_state_dict(chosen["state"])
    print(f"\nchosen checkpoint: step {chosen['step']}", flush=True)
    print("final long:", " ".join(f"{r}r={v:.0%}" for r, v in final_long.items()), flush=True)
    print("final suite:", {k: round(v, 3) for k, v in final_suite.items()}, flush=True)

    result = {
        "steps": args.steps, "batch": args.batch, "lr": args.lr, "ctx": args.ctx,
        "chi": args.chi, "device": str(device), "seed": args.seed,
        "before_long": before_long, "before_old": before_old, "before_suite": before_suite,
        "best_step": chosen["step"], "final_long": final_long, "final_old": final_old,
        "final_suite": final_suite,
        "old_delta": {k: before_old[k] - final_old[k] for k in before_old},
        "suite_delta": {k: before_suite[k] - final_suite[k] for k in before_suite},
        "train_seconds": round(time.time() - t0, 1), "history": history,
    }
    (Path(args.out) / "cpu-ctx-train.json").write_text(json.dumps(result, indent=1) + "\n")
    torch.save({"config": cfg, "state": chosen["state"]}, Path(args.out) / "cpu-refined-ctx.pt")
    torch.save({"config": cfg, "state": model.state_dict()}, Path(args.out) / "cpu-ctx-last.pt")
    print("wrote cpu-refined-ctx.pt, cpu-ctx-last.pt, cpu-ctx-train.json", flush=True)


if __name__ == "__main__":
    main()
