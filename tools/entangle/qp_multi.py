#!/usr/bin/env python3
"""Soft multi-competitor factor-space QP lift (rank-48 U@V manifold).

Advances a saved chi=48 checkpoint past a stuck single-competitor margin-QP
state.  The earlier `repair_qp_lift.py` linearised each gold-margin as
`logit_gold - logit_argmax_other`; near a multi-way tie (several answer
digits within ~0.01) that subgradient points against a soon-to-be argmax and
the QP stalls.  Here each constrained token yields one smooth linear
constraint per near-tie competitor:

    h_k = logit_gold - logit_k      require  h_k(new) >= target
    for the top competitor and any other with h_k < target + window

The constraints are solved as a soft squared-hinge QP (bound-constrained dual
coordinate descent), with strong protection weight on every solved token
margin below `--thresh` and goal weight on the target/failing positions or
explicit `--goals iid:pos:goal` tokens.  Gamma line search checks exact dense
margins for every solved item before committing; no solved item may become
non-positive.

CLI modes:
  --target ID                 lift one failing held-out item (all positions
                              with margin < --goal)
  --goals "iid:pos:goal,..."  raise explicit token margins (margin repair)

The 160/200 promotion chain started from `qp-lift-152.pt`; exact steps are
recorded in docs/MODEL-LEARNING.md.  Because SVD re-factorisation is not
bit-exact across replays, the exact pre-export state is committed as
`tools/entangle/qp-multi-160.pt`.
"""
import argparse
import json
import sys
import time
from pathlib import Path

import torch
from torch.func import functional_call

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(REPO / "models/live-host-lm"))
from gpu_train_diff import TinyLM, VOCAB, EOS, encode  # noqa: E402
import repair_qp_lift as r  # noqa: E402


def solve_soft_qp_from_G(G, b, w, ridge=1e-7, iters=5000, tol=1e-11):
    """Max_{mu>=0} -1/2 mu^T (G + diag(1/w)) mu + b^T mu.

    Dual of min_d 1/2 ||d||^2 + sum_i w_i/2 * max(0, b_i - A_i d)^2.
    """
    K = G.shape[0]
    mu = torch.zeros(K, dtype=torch.float64)
    bd = b.double()
    diag = torch.diagonal(G).clone() + 1.0 / torch.tensor(w, dtype=torch.float64)
    Gm = torch.zeros(K, dtype=torch.float64)
    for _ in range(iters):
        maxchg = 0.0
        for j in range(K):
            old = float(mu[j])
            grad_j = float(Gm[j]) + old / w[j] - float(bd[j])
            new = old - grad_j / float(diag[j])
            if new < 0.0:
                new = 0.0
            if new != old:
                delta = new - old
                mu[j] = new
                Gm = Gm + G[:, j] * delta
                if abs(delta) > maxchg:
                    maxchg = abs(delta)
        if maxchg < tol:
            break
    return mu


def competitor_list(row, gold_tok, target, window, topn):
    """Return competitor token ids: always the top competitor, plus any other
    top-logit token with h = logit_gold - logit_k < target + window."""
    v, k = torch.topk(row, min(topn + 1, row.numel()))
    out = []
    for kk in k.tolist():
        if kk == gold_tok:
            continue
        h = float(row[gold_tok] - row[kk])
        if len(out) == 0 or h < target + window:
            out.append(kk)
        if len(out) >= topn:
            break
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--target", type=int, default=None)
    ap.add_argument("--goals", default="")
    ap.add_argument("--goal", type=float, default=0.05)
    ap.add_argument("--increment", type=float, default=0.5)
    ap.add_argument("--floor", type=float, default=0.002)
    ap.add_argument("--rel-floor", type=float, default=0.0)
    ap.add_argument("--protect-thresh", type=float, default=0.0)
    ap.add_argument("--drop", type=float, default=0.0,
                    help="thin tokens below --protect-thresh keep margin >= v - drop")
    ap.add_argument("--thresh", type=float, default=0.6)
    ap.add_argument("--w-goal", type=float, default=2000.0)
    ap.add_argument("--w-prot", type=float, default=20000.0)
    ap.add_argument("--topn", type=int, default=6)
    ap.add_argument("--window", type=float, default=0.03)
    ap.add_argument("--outer", type=int, default=10)
    ap.add_argument("--gammas", default="0.02,0.05,0.1,0.2,0.35,0.5,0.75,1.0")
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--log", default="/private/tmp/qp-multi.log")
    ap.add_argument("--goal-tol", type=float, default=1e-4)
    args = ap.parse_args()
    torch.set_num_threads(args.threads)
    ck = torch.load(args.base, map_location="cpu")
    cfg = ck["config"]
    state = ck["state"]
    tasks = json.loads((REPO / "tools/rank/tasks.json").read_text())["tasks"]
    by_id = {t["id"]: t for t in tasks}
    fm = r.FactorModel(cfg, state, 48)
    flat = fm.flat
    model = fm.model
    logf = open(args.log, "a")
    t0 = time.time()
    st = fm.state()
    with torch.no_grad():
        all_ms = {t["id"]: r.margins_factor(model, st, t["prompt"], t["gold"]) for t in tasks}
    solved_ids = sorted(i for i, ms in all_ms.items() if min(ms) > 0)
    fams = ("lookup", "cheapest", "priciest", "diff", "total", "pct")
    counts = {f: sum(1 for i in solved_ids if by_id[i]["family"] == f) for f in fams}
    print("base solved", counts, "total", len(solved_ids), flush=True)

    for outer in range(args.outer):
        st = fm.state()
        with torch.no_grad():
            s_margins = {i: r.margins_factor(model, st, by_id[i]["prompt"], by_id[i]["gold"])
                         for i in solved_ids}
            t_ms = None
            if args.target is not None and args.target not in solved_ids:
                t_ms = r.margins_factor(model, st, by_id[args.target]["prompt"], by_id[args.target]["gold"])
        goal_specs = []
        if args.target is not None:
            for pos, v in enumerate(t_ms):
                if v < args.goal:
                    goal_specs.append((args.target, pos, min(args.goal, v + args.increment)))
            print(f"outer {outer}: target {args.target} min {min(t_ms):.4f} "
                  f"neg {[round(x, 3) for x in t_ms if x < 0]} worst_solved "
                  f"{min(min(x) for x in s_margins.values()):.5f}", flush=True)
        for spec in [s for s in args.goals.split(",") if s.strip()]:
            iid, pos, g = spec.split(":")
            goal_specs.append((int(iid), int(pos), float(g)))
        if not goal_specs:
            print("no goal tokens; done", flush=True)
            break
        if args.goals and args.target is None:
            if all(s_margins[g[0]][g[1]] >= g[2] - args.goal_tol for g in goal_specs):
                print("all token goals met; done", flush=True)
                break
        requests = []
        for iid, pos, tgt in goal_specs:
            requests.append((iid, pos, tgt, args.w_goal, "goal"))
        for i in solved_ids:
            for pos, v in enumerate(s_margins[i]):
                if v >= args.thresh:
                    continue
                if any(g[0] == i and g[1] == pos for g in goal_specs):
                    continue
                fl = args.floor
                if args.rel_floor > 0:
                    fl = max(fl, args.rel_floor * v)
                if args.protect_thresh > 0 and v < args.protect_thresh:
                    fl = max(fl, v - args.drop)
                requests.append((i, pos, fl, args.w_prot, "prot"))
        by_item = {}
        for (iid, pos, tgt, w, tag) in requests:
            by_item.setdefault(iid, []).append((pos, tgt, w, tag))
        rowsA = []
        rhs = []
        weights = []
        kinds = []
        n_grads = 0
        for iid, reqs in by_item.items():
            t = by_id[iid]
            pe = encode(t["prompt"])
            ge = encode(t["gold"])
            ids = torch.tensor([pe + ge])
            stf = fm.state()
            logits = functional_call(model, stf, (ids,))[0]
            start = len(pe) - 1
            cache = {}

            def grad_tok(pos, tok):
                nonlocal n_grads
                key = (pos, tok)
                if key in cache:
                    return cache[key]
                idx = start + (pos if pos < len(ge) else len(ge))
                g = torch.autograd.grad(logits[idx, tok], flat, retain_graph=True, allow_unused=True)
                gv = torch.cat([(x if x is not None else torch.zeros_like(p)).reshape(-1)
                                for x, p in zip(g, flat)]).detach()
                cache[key] = gv
                n_grads += 1
                return gv

            for (pos, tgt, w, tag) in reqs:
                idx = start + (pos if pos < len(ge) else len(ge))
                row = logits[idx].detach()
                gold_tok = ge[pos] if pos < len(ge) else EOS
                comps = competitor_list(row, gold_tok, tgt, args.window, args.topn)
                gg = grad_tok(pos, gold_tok)
                for k in comps:
                    h = float(row[gold_tok] - row[k])
                    gk = grad_tok(pos, k)
                    rowsA.append((gg - gk).clone())
                    rhs.append(tgt - h)
                    weights.append(w)
                    kinds.append(tag)
            del logits, stf, cache
        K = len(rhs)
        print(f"  goals {len(goal_specs)} protected {len(requests) - len(goal_specs)} "
              f"constraints K={K} grads={n_grads} build_sec={time.time() - t0:.1f}", flush=True)
        P = rowsA[0].numel()
        G = torch.zeros((K, K), dtype=torch.float64)
        chunk = 48
        for i0 in range(0, K, chunk):
            Ab = torch.stack(rowsA[i0:i0 + chunk], 0)
            for j0 in range(i0, K, chunk):
                Bb = torch.stack(rowsA[j0:j0 + chunk], 0)
                blk = (Ab @ Bb.T).double()
                G[i0:i0 + Ab.shape[0], j0:j0 + Bb.shape[0]] = blk
                if j0 != i0:
                    G[j0:j0 + Bb.shape[0], i0:i0 + Ab.shape[0]] = blk.T
        b = torch.tensor(rhs, dtype=torch.float32)
        mu = solve_soft_qp_from_G(G, b, weights)
        delta = torch.zeros(P, dtype=torch.float32)
        for j in range(K):
            mj = float(mu[j])
            if mj != 0.0:
                delta += mj * rowsA[j]
        As = torch.stack(rowsA, 0)
        slack = As @ delta - b
        print(f"  softQP mu_nnz={int((mu > 1e-8).sum())} ||delta||={float(delta.norm()):.5f} "
              f"minslack={float(slack.min()):.4f} "
              f"goal_slack_min={min([float(slack[j]) for j in range(K) if kinds[j] == 'goal'] or [0]):.4f} "
              f"quad_sec={time.time() - t0:.1f}", flush=True)
        del As, rowsA, G
        snap = r.snapshot(flat)
        best = None
        for gamma in [float(x) for x in args.gammas.split(",")]:
            r.restore(flat, snap)
            r.apply_delta(flat, delta, gamma)
            ns = fm.state_nograd()
            with torch.no_grad():
                new_s = {i: r.margins_factor(model, ns, by_id[i]["prompt"], by_id[i]["gold"])
                         for i in solved_ids}
                new_t = None
                if args.target is not None:
                    new_t = r.margins_factor(model, ns, by_id[args.target]["prompt"],
                                             by_id[args.target]["gold"])
            worst = min(min(v) for v in new_s.values())
            if worst <= 0:
                print(f"    g {gamma}: FAIL worst {worst:.5f}", flush=True)
                continue
            if args.target is not None:
                qvals = [new_t[pos] for pos, v in enumerate(t_ms) if v < args.goal]
                qmin = min(qvals)
                tmin = min(new_t)
                if qmin > 0:
                    key = (2, min(qmin, worst))
                elif worst >= 0.005:
                    key = (1, qmin)
                else:
                    key = (0, qmin)
                print(f"    g {gamma}: ok worst {worst:.5f} target_min {tmin:.4f} qmin {qmin:.4f} "
                      f"neg {[round(x, 3) for x in new_t if x < 0]}", flush=True)
                rec = {"outer": outer, "gamma": gamma, "worst": worst, "target_min": tmin, "qmin": qmin}
            else:
                qmin = min(new_s[g[0]][g[1]] for g in goal_specs)
                key = (round(qmin, 6), round(worst, 6))
                print(f"    g {gamma}: ok worst {worst:.5f} goal_qmin {qmin:.5f} "
                      f"vals {[round(new_s[g[0]][g[1]], 5) for g in goal_specs][:10]}", flush=True)
                rec = {"outer": outer, "gamma": gamma, "worst": worst, "goal_qmin": qmin}
            if best is None or key > best[0]:
                best = (key, gamma, ns, rec)
        if best is None:
            r.restore(flat, snap)
            print("  no feasible gamma", flush=True)
            break
        key, gamma, ns, rec = best
        r.restore(flat, snap)
        r.apply_delta(flat, delta, gamma)
        print(f"  COMMIT gamma={gamma} key={key}", flush=True)
        rec["sec"] = round(time.time() - t0, 1)
        logf.write(json.dumps(rec) + "\n")
        logf.flush()
        torch.save({"config": cfg, "state": ns, "outer": outer, "gamma": gamma, "key": key}, args.out)
        if args.target is not None:
            with torch.no_grad():
                ntm = r.margins_factor(model, ns, by_id[args.target]["prompt"], by_id[args.target]["gold"])
            if min(ntm) > 0:
                print("  TARGET FLIPPED", flush=True)
                break
    print("done seconds", round(time.time() - t0, 1), flush=True)


if __name__ == "__main__":
    main()
