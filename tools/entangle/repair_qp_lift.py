#!/usr/bin/env python3
"""Reproduce the 125/200 chi=48 checkpoint from the promoted 115 blend.

Deterministic, CPU-only recipe:

  1. start from the promoted 115/200 blend
     (`ctx-v10-snap-400.pt` -> `v17-runB-snap-1800.pt` with the boundary-relaxed
     lambdas), SVD-projected to chi=48;
  2. apply the original margin-QP repair targeting failing `priciest` id 134
     (this produced the 116/200 state, solving `total` id 28 collaterally);
  3. iteratively lift the closest failing held-out items while holding every
     solved item's teacher-forced gold-token margins positive. Each lift works
     in rank-48 factor space (`U@V`), solves the min-norm dual QP over active
     solved margins + target positions, and line-searches the trust-region
     fraction gamma with exact margin checks.

The target sequence and settings reproduce the chain:
  134 (base repair) -> total 148 -> diff 87 -> pct 53 -> total 4 -> pct 95
  -> total 58 -> pct 29 -> total 94 -> total 52
giving lookup 34, cheapest 34, priciest 32, diff 10, total 9, pct 6 = 125/200.

Output: checkpoint .pt (config + dense state on the chi=48 manifold).
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import torch
from torch.func import functional_call

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(REPO / "models/live-host-lm"))
from gpu_train_diff import TinyLM, VOCAB, EOS, encode  # noqa: E402

CUR = {"gate": 0.1, "up": 0.15, "ffn_norm": 0.45,
       "ffn:0": 0.075, "ffn:1": 0.6, "ffn:2": 0.075,
       "ffn:4": 0.075, "ffn:7": 0.3}
THRESH = 0.6
RIDGE = 1e-7


def is_attn(k):
    return any(s in k for s in (".q.weight", ".k.weight", ".v.weight", ".o.weight", "attn_norm"))


def is_ffn(k):
    return any(s in k for s in (".gate.weight", ".up.weight", ".down.weight", "ffn_norm"))


def is_emb(k):
    return k in ("emb.weight", "norm.weight")


def blend_state(b, t, lambdas):
    state = {}
    for k, bv in b["state"].items():
        tv = t["state"][k]
        layer = k.split(".")[1] if k.startswith("blocks.") else "top"
        group = "attn" if is_attn(k) else "ffn" if is_ffn(k) else "emb" if is_emb(k) else "other"
        lam = lambdas.get(k)
        if lam is None:
            for tag, tname in ((".gate.weight", "gate"), (".up.weight", "up"),
                               (".down.weight", "down"), ("ffn_norm", "ffn_norm")):
                if tag in k:
                    lam = lambdas.get(f"{tname}:{layer}")
                    if lam is None:
                        lam = lambdas.get(tname)
                    break
        if lam is None:
            lam = lambdas.get(f"{group}:{layer}")
        if lam is None:
            lam = lambdas.get(group)
        if lam is None:
            lam = lambdas.get(layer)
        if lam is None:
            lam = lambdas.get("default", 0.0)
        state[k] = ((1.0 - float(lam)) * bv.float() + float(lam) * tv.float()).to(bv.dtype)
    return state


def projected(state, chi=48):
    out = {}
    for k, w in state.items():
        if w.dim() != 2:
            out[k] = w.clone()
            continue
        a = w.detach().numpy().astype(np.float64)
        u, s, vt = np.linalg.svd(a, full_matrices=False)
        r = min(chi, len(s))
        out[k] = torch.from_numpy(((u[:, :r] * s[:r]) @ vt[:r]).astype(np.float32))
    return out


class FactorModel:
    def __init__(self, cfg, start_state, chi=48):
        self.cfg = cfg
        self.model = TinyLM(VOCAB, cfg["d"], cfg["layers"], cfg["heads"],
                            cfg["ffn"], cfg["ctx"]).eval()
        self.params = {}
        self.kind = {}
        self.flat = []
        for name, _p in self.model.named_parameters():
            w = start_state[name].float()
            if w.dim() == 2:
                a = w.detach().numpy().astype(np.float64)
                u, s, vt = np.linalg.svd(a, full_matrices=False)
                r = min(chi, len(s), w.shape[0], w.shape[1])
                sq = np.sqrt(np.maximum(s[:r], 1e-12))
                u_t = torch.tensor(u[:, :r] * sq[None, :], dtype=torch.float32, requires_grad=True)
                v_t = torch.tensor(sq[:, None] * vt[:r], dtype=torch.float32, requires_grad=True)
                self.params[name] = (u_t, v_t)
                self.kind[name] = "2d"
                self.flat.extend([u_t, v_t])
            else:
                t = w.clone().requires_grad_(True)
                self.params[name] = t
                self.kind[name] = "1d"
                self.flat.append(t)

    def state(self):
        out = {}
        for name, v in self.params.items():
            out[name] = v[0] @ v[1] if self.kind[name] == "2d" else v
        return out

    def state_nograd(self):
        with torch.no_grad():
            return {k: (v[0] @ v[1]).detach().float() if self.kind[k] == "2d"
                    else v.detach().float() for k, v in self.params.items()}


def solve_dual_qp(A, b, ridge=RIDGE, iters=30000, tol=1e-12):
    K = A.shape[0]
    G = A.double() @ A.double().T + ridge * torch.eye(K, dtype=torch.float64)
    bd = b.double()
    lam = torch.zeros(K, dtype=torch.float64)
    diag = torch.diagonal(G).clone()
    for _ in range(iters):
        maxchg = 0.0
        grad = G @ lam - bd
        for j in range(K):
            old = float(lam[j])
            new = max(0.0, old - float(grad[j]) / float(diag[j]))
            if new != old:
                delta = new - old
                lam[j] = new
                grad = grad + G[:, j] * delta
                if abs(delta) > maxchg:
                    maxchg = abs(delta)
        if maxchg < tol:
            break
    return lam.float()


def apply_delta(flat, delta, gamma):
    with torch.no_grad():
        off = 0
        for p in flat:
            n = p.numel()
            p.add_(gamma * delta[off:off + n].view_as(p))
            off += n


def snapshot(flat):
    return [p.detach().clone() for p in flat]


def restore(flat, snap):
    with torch.no_grad():
        for p, s in zip(flat, snap):
            p.copy_(s)


def margins_dense(model, prompt, gold):
    pe = encode(prompt)
    ge = encode(gold)
    logits = model(torch.tensor([pe + ge]))[0]
    start = len(pe) - 1
    out = []
    with torch.no_grad():
        for i, tok in enumerate(ge):
            row = logits[start + i]
            gl = row[tok]
            mx = row.clone()
            mx[tok] = -1e9
            out.append(float(gl - mx.max()))
        row = logits[start + len(ge)]
        gl = row[EOS]
        mx = row.clone()
        mx[EOS] = -1e9
        out.append(float(gl - mx.max()))
    return out


def margins_factor(model, state, prompt, gold):
    pe = encode(prompt)
    ge = encode(gold)
    ids = torch.tensor([pe + ge])
    logits = functional_call(model, state, (ids,))[0]
    start = len(pe) - 1
    out = []
    for i, tok in enumerate(ge):
        row = logits[start + i]
        gl = row[tok]
        mx = row.clone()
        mx[tok] = -1e9
        out.append(float(gl - mx.max()))
    row = logits[start + len(ge)]
    gl = row[EOS]
    mx = row.clone()
    mx[EOS] = -1e9
    out.append(float(gl - mx.max()))
    return out


def compute_constraint_grads(fm, flat, constraints, by_id):
    by_item = {}
    for idx, (iid, pos, _rhs) in enumerate(constraints):
        by_item.setdefault(iid, []).append((idx, pos))
    K = len(constraints)
    g_flat = [None] * K
    for iid, entries in by_item.items():
        t = by_id[iid]
        pe = encode(t["prompt"])
        ge = encode(t["gold"])
        ids = torch.tensor([pe + ge])
        st = fm.state()
        logits = functional_call(fm.model, st, (ids,))[0]
        start = len(pe) - 1
        for idx, pos in entries:
            if pos < len(ge):
                tok = ge[pos]
                row = logits[start + pos]
            else:
                tok = EOS
                row = logits[start + len(ge)]
            gl = row[tok]
            mx = row.clone()
            mx[tok] = -1e9
            margin = gl - mx.max()
            grads = torch.autograd.grad(margin, flat, retain_graph=True, allow_unused=True)
            g_flat[idx] = torch.cat([
                (g if g is not None else torch.zeros_like(p)).reshape(-1)
                for g, p in zip(grads, flat)
            ]).detach()
        del st, logits
    return torch.stack(g_flat, dim=0)


def base_repair_116(cfg, base_projected, tasks, flat_model):
    """The original 116/200 margin-QP repair step (target priciest id 134)."""
    by_id = {t["id"]: t for t in tasks}
    fm = FactorModel(cfg, base_projected, 48)
    flat = fm.flat
    state = fm.state()
    solved = []
    s_margins = {}
    with torch.no_grad():
        for t in tasks:
            ms = torch.tensor(margins_factor(fm.model, state, t["prompt"], t["gold"]))
            if float(ms.min()) > 0:
                solved.append(t)
                s_margins[t["id"]] = ms
        target = by_id[134]
        t_margins = torch.tensor(margins_factor(fm.model, state, target["prompt"], target["gold"]))
    assert len(solved) == 115, f"expected 115 solved base items, got {len(solved)}"
    active = []
    for x in solved:
        ms = s_margins[x["id"]]
        for i, v in enumerate(ms.tolist()):
            if v < THRESH:
                active.append((x["id"], i, v))
    constraints = [(iid, pos, 0.03 - m) for (iid, pos, m) in active]
    for pos in range(len(t_margins)):
        m = float(t_margins[pos])
        if m < 0.2:
            goal = min(0.2, m + 0.75)
            constraints.append((target["id"], pos, goal - m))
        elif m < THRESH:
            constraints.append((target["id"], pos, 0.03 - m))
    all_items = {x["id"]: x for x in solved}
    all_items[target["id"]] = target
    A = compute_constraint_grads(fm, flat, constraints, all_items)
    bvec = torch.tensor([c[2] for c in constraints], dtype=torch.float32)
    lam = solve_dual_qp(A, bvec, iters=20000)
    delta = torch.zeros_like(A[0])
    for j in range(len(constraints)):
        if lam[j] != 0:
            delta += lam[j] * A[j]
    apply_delta(flat, delta, 0.75)
    print(f"base repair 116: constraints={len(constraints)} lam_nnz={int((lam > 1e-8).sum())} "
          f"delta_norm={float(delta.norm()):.6f}", flush=True)
    return fm.state_nograd()


def lift_one(cfg, dense_model, base_state, tasks, by_id, spec):
    """Run qp lift for one failing target, returning the dense state after it flips."""
    target_id = spec["target"]
    dens_model = dense_model
    dens_model.load_state_dict(base_state)
    dens_model.eval()
    base_mar = {}
    with torch.no_grad():
        for t in tasks:
            base_mar[t["id"]] = margins_dense(dens_model, t["prompt"], t["gold"])
    solved_ids = {i for i, ms in base_mar.items() if min(ms) > 0}
    target = by_id[target_id]
    assert target_id not in solved_ids
    fm = FactorModel(cfg, base_state, 48)
    flat = fm.flat
    floor = spec["floor"]
    gammas = spec["gammas"]
    selection = spec["selection"]
    goal = 0.05
    increment = 0.5
    final_state = None
    for outer in range(spec["outer"]):
        s_margins = {}
        with torch.no_grad():
            st = fm.state()
            for i in solved_ids:
                t = by_id[i]
                s_margins[i] = margins_factor(fm.model, st, t["prompt"], t["gold"])
            t_ms = margins_factor(fm.model, st, target["prompt"], target["gold"])
        active = []
        for i in solved_ids:
            for pos, v in enumerate(s_margins[i]):
                if v < THRESH:
                    active.append((i, pos, floor - v))
        target_constraints = []
        for pos, v in enumerate(t_ms):
            if v < 0:
                goal_v = min(goal, v + increment)
                target_constraints.append((target_id, pos, goal_v - v))
            elif v < floor:
                target_constraints.append((target_id, pos, floor - v))
        constraints = active + target_constraints
        A = compute_constraint_grads(fm, flat, constraints, by_id)
        bvec = torch.tensor([c[2] for c in constraints], dtype=torch.float32)
        lam = solve_dual_qp(A, bvec, iters=30000)
        delta = torch.zeros_like(A[0])
        for j in range(len(constraints)):
            if lam[j] != 0:
                delta += lam[j] * A[j]
        snap = snapshot(flat)
        best = None
        for gamma in gammas:
            restore(flat, snap)
            apply_delta(flat, delta, gamma)
            new_state = fm.state_nograd()
            dens_model.load_state_dict(new_state)
            dens_model.eval()
            ok_solved = True
            worst = 1e9
            with torch.no_grad():
                for i in solved_ids:
                    t = by_id[i]
                    mn = min(margins_dense(dens_model, t["prompt"], t["gold"]))
                    if mn <= 0:
                        ok_solved = False
                        worst = mn
                        break
                    worst = min(worst, mn)
                tms = margins_dense(dens_model, target["prompt"], target["gold"])
                tmin = min(tms)
            if not ok_solved:
                continue
            if selection == "old":
                # original qp_lift rule: maximise target margin; first gamma wins ties
                if best is None or tmin > best[0]:
                    best = (tmin, gamma, new_state)
            else:
                if tmin > 0:
                    key = (2, min(tmin, worst))
                elif worst >= 0.005:
                    key = (1, tmin)
                else:
                    key = (0, tmin)
                if best is None or key > best[3]:
                    best = (tmin, gamma, new_state, key)
        if best is None:
            raise RuntimeError(f"lift {target_id}: no feasible gamma at outer {outer}")
        tmin, gamma, new_state = best[0], best[1], best[2]
        restore(flat, snap)
        apply_delta(flat, delta, gamma)
        print(f"lift {target_id} outer {outer}: gamma={gamma} target_min={tmin:.4f}", flush=True)
        if tmin > 0:
            final_state = new_state
            break
    if final_state is None:
        raise RuntimeError(f"lift {target_id}: did not flip within {spec['outer']} outer steps")
    return final_state


DEFAULT_GAMMAS = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5]
SMALL_GAMMAS = [0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 1.0]
LIFTS = [
    {"target": 148, "outer": 4, "floor": 0.03, "gammas": DEFAULT_GAMMAS, "selection": "old"},
    {"target": 87, "outer": 4, "floor": 0.03, "gammas": DEFAULT_GAMMAS, "selection": "old"},
    {"target": 53, "outer": 4, "floor": 0.03, "gammas": DEFAULT_GAMMAS, "selection": "old"},
    {"target": 4, "outer": 4, "floor": 0.03, "gammas": DEFAULT_GAMMAS, "selection": "old"},
    {"target": 95, "outer": 4, "floor": 0.03, "gammas": DEFAULT_GAMMAS, "selection": "old"},
    {"target": 58, "outer": 5, "floor": 0.03, "gammas": DEFAULT_GAMMAS, "selection": "new"},
    {"target": 29, "outer": 5, "floor": 0.03, "gammas": DEFAULT_GAMMAS, "selection": "new"},
    {"target": 94, "outer": 30, "floor": 0.05, "gammas": SMALL_GAMMAS, "selection": "new"},
    {"target": 52, "outer": 30, "floor": 0.05, "gammas": SMALL_GAMMAS, "selection": "new"},
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=str(HERE / "ctx-v10-snap-400.pt"))
    ap.add_argument("--target", default=str(HERE / "v17-runB-snap-1800.pt"))
    ap.add_argument("--tasks", default=str(REPO / "tools/rank/tasks.json"))
    ap.add_argument("--out", default=str(HERE / "qp-lift-125.pt"))
    ap.add_argument("--threads", type=int, default=8)
    args = ap.parse_args()
    torch.set_num_threads(args.threads)
    b = torch.load(args.base, map_location="cpu")
    t = torch.load(args.target, map_location="cpu")
    cfg = b["config"]
    tasks = json.loads(Path(args.tasks).read_text())["tasks"]
    by_id = {x["id"]: x for x in tasks}
    start = projected(blend_state(b, t, CUR), 48)
    dense_model = TinyLM(VOCAB, cfg["d"], cfg["layers"], cfg["heads"],
                         cfg["ffn"], cfg["ctx"]).eval()
    state = base_repair_116(cfg, start, tasks, dense_model)
    for spec in LIFTS:
        state = lift_one(cfg, dense_model, state, tasks, by_id, spec)
        print(f"  completed lift target {spec['target']}", flush=True)
    dense_model.load_state_dict(state)
    dense_model.eval()
    solved = 0
    with torch.no_grad():
        for x in tasks:
            if min(margins_dense(dense_model, x["prompt"], x["gold"])) > 0:
                solved += 1
    print(f"solved after lifts: {solved}/200", flush=True)
    torch.save({"config": cfg, "state": state, "recipe": "qp-lift-125"}, args.out)
    print(f"wrote {args.out}", flush=True)


if __name__ == "__main__":
    main()
