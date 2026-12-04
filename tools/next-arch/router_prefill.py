"""Neural prefill/router — step 3 of docs/AI-NEXT-ARCHITECTURE.md.

The two verified primitives (exact registers, addressable lookup) are tools.
What makes a *model* is a learned layer that reads the prompt and proposes
which primitive to run. This experiment measures that proposer honestly:

  * in-distribution — the six published families on a held-out seed, same
    question templates as training;
  * template-holdout — two unseen paraphrases per family. The published suite
    uses one fixed suffix per family, so a router that only memorizes those
    suffixes would look perfect and generalize to nothing. This split is the
    number that matters;
  * the cost of a misroute — the primitives are exact, so a routed task is
    either exactly right (right primitive) or wrong (wrong primitive). There
    is no partial credit and no register verifier that can recover a wrong
    operation, so router accuracy IS end-to-end accuracy.

The deployed baseline is the published 200-item suite's per-family rate
(107/200). Like the earlier next-arch receipts, this makes no shipped-artifact
claim: it is design evidence for the next model.

  python3 tools/next-arch/router_prefill.py
"""
import json
import random
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

HERE = Path(__file__).resolve().parent
SEED = 4242
FAMILIES = ["lookup", "cheapest", "priciest", "diff", "total", "pct"]
PUBLISHED_BY_FAMILY = {  # tools/rank/neural-heldout.json, 2026-12-03
    "lookup": [34, 34], "cheapest": [34, 34], "priciest": [32, 33],
    "diff": [4, 33], "total": [0, 33], "pct": [3, 33],
}

WORDS = ["tee", "cap", "jacket", "shorts", "pants", "hoodie", "vest", "bag",
         "belt", "socks", "coat", "crew", "shark", "tiger", "college", "camo",
         "city", "mega", "mini", "classic", "high", "low", "big", "white",
         "black", "navy", "grey", "red", "green", "store", "baby", "gift",
         "down", "shirt", "chain"]

TEMPLATES = {
    "lookup": [
        "how much is the {name}?",
        "what does the {name} cost?",
        "price of the {name}?",
        "what is the price of the {name}?",
    ],
    "cheapest": [
        "which is cheapest?",
        "which item is the least expensive?",
        "what is the lowest price?",
        "which one costs the least?",
    ],
    "priciest": [
        "which is most expensive?",
        "which item is the priciest?",
        "what is the highest price?",
        "which one costs the most?",
    ],
    "diff": [
        "how much more is the {a} than the {b}?",
        "what is the difference between the {a} and the {b}?",
        "how much cheaper is the {b} than the {a}?",
    ],
    "total": [
        "what is the total of all items?",
        "what do all the items cost altogether?",
        "sum the prices of all items.",
    ],
    "pct": [
        "what is the price after {off}% off?",
        "what does it cost with {off}% off?",
        "apply a {off}% discount, what is the price?",
    ],
}


def make_name(rng):
    parts = []
    while len(parts) < rng.choice([2, 2, 3]):
        w = rng.choice(WORDS)
        if w not in parts:
            parts.append(w)
    joined = " ".join(parts)
    r = rng.random()
    return joined.upper() if r < 0.34 else (joined.title() if r < 0.67 else joined)


def make_prompt(rng, family, template_i):
    names, prices = [], []
    for _ in range(rng.choice([1, 2, 2, 3, 3, 4])):
        n = make_name(rng)
        if n in names:
            continue
        names.append(n)
        prices.append(rng.randint(5, 9999))
    rows = "\n".join(f"-{n}|${p}" for n, p in zip(names, prices))
    a = b = names[0]
    if family == "diff":
        a, b = names[0], names[1 % len(names)]
        while b == a:
            b = make_name(rng)
    fmt = dict(name=names[0], a=a, b=b, off=rng.choice([10, 15, 20, 25, 30, 40, 50]))
    q = TEMPLATES[family][template_i].format(**fmt)
    return f"rows: {rows}\nq: {q}\na: ", family


def dataset(seed, templates_per_family, n):
    rng = random.Random(seed)
    out = []
    for _ in range(n):
        fam = rng.choice(FAMILIES)
        ti = rng.randrange(templates_per_family)
        out.append(make_prompt(rng, fam, ti))
    return out


# ── feature map: hashed character trigrams, nothing task-specific ───────────
BUCKETS = 4096


def features(prompt, nbytes=BUCKETS):
    v = np.zeros(nbytes, dtype=np.float32)
    s = prompt.lower()
    for i in range(len(s) - 2):
        h = (ord(s[i]) * 31 + ord(s[i + 1]) * 17 + ord(s[i + 2])) % nbytes
        v[h] += 1.0
    norm = np.linalg.norm(v)
    return v / norm if norm else v


class Router(nn.Module):
    def __init__(self, d_in, n_out, hidden=64):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(d_in, hidden), nn.ReLU(),
            nn.Linear(hidden, hidden), nn.ReLU(),
            nn.Linear(hidden, n_out),
        )

    def forward(self, x):
        return self.net(x)


def encode(rows):
    return torch.tensor(np.stack([features(p) for p, _ in rows]))


def labels(rows):
    return torch.tensor([FAMILIES.index(f) for _, f in rows])


def accuracy(model, rows):
    model.eval()
    with torch.no_grad():
        pred = model(encode(rows)).argmax(-1)
    y = labels(rows)
    per = {f: [0, 0] for f in FAMILIES}
    for p, t in zip(pred.tolist(), y.tolist()):
        per[FAMILIES[t]][1] += 1
        per[FAMILIES[t]][0] += int(p == t)
    return float((pred == y).float().mean()), per


def main():
    torch.manual_seed(SEED)
    t0 = time.time()

    # Train on templates 0-1 of each family; test ID on the same templates with
    # a new seed; test OOD on templates 2+ the model never saw.
    train = dataset(SEED, 2, 900)
    test_id = dataset(SEED + 1, 2, 600)
    test_ood = []
    rng = random.Random(SEED + 2)
    for _ in range(600):
        fam = rng.choice(FAMILIES)
        ti = rng.randrange(2, len(TEMPLATES[fam]))
        test_ood.append(make_prompt(rng, fam, ti))

    model = Router(BUCKETS, len(FAMILIES))
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-2)
    lossf = nn.CrossEntropyLoss()
    X, y = encode(train), labels(train)
    for step in range(1, 801):
        model.train()
        opt.zero_grad()
        loss = lossf(model(X), y)
        loss.backward()
        opt.step()
        if step % 200 == 0:
            print(f"  step {step} loss {loss.item():.3f}", flush=True)

    id_acc, id_per = accuracy(model, test_id)
    ood_acc, ood_per = accuracy(model, test_ood)
    train_acc, _ = accuracy(model, train)

    # End-to-end: a correct route executes an exact primitive; a wrong route is
    # wrong. Compare with the deployed model's published per-family rate on the
    # same family mix.
    deployed_total = sum(v[0] for v in PUBLISHED_BY_FAMILY.values())
    deployed_n = sum(v[1] for v in PUBLISHED_BY_FAMILY.values())

    print(f"\ntrain accuracy      {train_acc:.1%}")
    print(f"held-out ID         {id_acc:.1%}   (same templates)")
    print(f"template holdout    {ood_acc:.1%}   (unseen paraphrases)")
    print("  by family (OOD): " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in ood_per.items()))
    print(f"deployed model      {deployed_total}/{deployed_n} = {deployed_total/deployed_n:.1%}")
    print(f"routed primitives   {round(ood_acc*600)}/600 = {ood_acc:.1%} on template holdout")

    receipt = {
        "kind": "rarext.next-arch-router.v1",
        "seed": SEED,
        "trainSeconds": round(time.time() - t0, 2),
        "feature": f"hashed character trigrams, {BUCKETS} buckets",
        "router": "MLP 4096-64-64-6, AdamW 800 steps, lr 2e-3",
        "train": len(train),
        "templatesPerFamilyTrain": 2,
        "testId": {"n": len(test_id), "accuracy": round(id_acc, 4), "byFamily": id_per},
        "testTemplateHoldout": {"n": len(test_ood), "accuracy": round(ood_acc, 4),
                                "byFamily": ood_per},
        "deployedPublishedBaseline": {
            "passed": deployed_total, "n": deployed_n,
            "accuracy": round(deployed_total / deployed_n, 4),
            "byFamily": PUBLISHED_BY_FAMILY,
        },
        "reading": ("A correct route runs an exact primitive; a wrong route is wrong. "
                    "Router accuracy is therefore end-to-end accuracy. The template "
                    "holdout is the honest number: the published suite has one fixed "
                    "suffix per family, so same-template accuracy overstates the router."),
    }
    (HERE / "router-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'router-receipt.json'}")


if __name__ == "__main__":
    main()
