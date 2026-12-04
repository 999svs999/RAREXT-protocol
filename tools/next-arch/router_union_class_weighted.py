"""Class-weighted union router: push lookup toward the trigram map.

The union map (router_union.py) is the best measured router at 88.0% holdout,
but lookup is still 67/117 — below the trigram map's 87/117 — because the word
half of the feature vector and the balanced pole training set pull attention
toward the direction families. Lookup is not rare enough to be drowned out by
frequency alone, so this experiment tries an explicit class prior: weighted
cross-entropy with per-class weights from the inverse training frequency
(capped), which raises the gradient on the under-served families.

Same union features, same balanced pole training set, same holdout, same MLP
and optimizer. Only the loss is re-weighted, so the comparison isolates the
effect of the class prior. Receipts: router-union-class-weighted-receipt.json.

    python3 tools/next-arch/router_union_class_weighted.py
"""
import json
import random
import time
from collections import Counter
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

from router_prefill import FAMILIES, SEED, Router, dataset, features as trigram_features, make_prompt, TEMPLATES
from router_words import word_features, labels as word_labels
from router_contrastive import contrastive_rows

HERE = Path(__file__).resolve().parent


def union_features(prompt):
    return np.concatenate([word_features(prompt), trigram_features(prompt)])


def encode_union(rows):
    return torch.tensor(np.stack([union_features(p) for p, _ in rows]))


def accuracy(model, rows):
    model.eval()
    with torch.no_grad():
        pred = model(encode_union(rows)).argmax(-1)
    y = word_labels(rows)
    per = {f: [0, 0] for f in FAMILIES}
    for p, t in zip(pred.tolist(), y.tolist()):
        per[FAMILIES[t]][1] += 1
        per[FAMILIES[t]][0] += int(p == t)
    return float((pred == y).float().mean()), per


def main():
    torch.manual_seed(SEED)
    t0 = time.time()

    base = dataset(SEED, 2, 900)
    pole = [(p, f) for p, f in base if f in ("cheapest", "priciest")]
    rest = [(p, f) for p, f in base if f not in ("cheapest", "priciest")]
    pair_rng = random.Random(SEED + 7)
    swapped = contrastive_rows(pair_rng, len(pole) // 2)
    train = rest + swapped

    test_id = dataset(SEED + 1, 2, 600)
    test_ood = []
    rng = random.Random(SEED + 2)
    for _ in range(600):
        fam = rng.choice(FAMILIES)
        ti = rng.randrange(2, len(TEMPLATES[fam]))
        test_ood.append(make_prompt(rng, fam, ti))

    counts = Counter(f for _, f in train)
    n_max = max(counts.values())
    weights = torch.tensor([(n_max / counts[f]) ** 0.5 for f in FAMILIES], dtype=torch.float32)
    print("class weights: " + " ".join(f"{f}={w:.2f}" for f, w in zip(FAMILIES, weights.tolist())),
          flush=True)

    model = Router(len(union_features(test_ood[0][0])), len(FAMILIES))
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-2)
    lossf = nn.CrossEntropyLoss(weight=weights)
    X, y = encode_union(train), word_labels(train)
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

    union = json.loads((HERE / "router-union-receipt.json").read_text())["testTemplateHoldout"]
    print(f"\nclass-weighted union map")
    print(f"held-out ID        {id_acc:.1%}")
    print(f"template holdout   {ood_acc:.1%}   (unseen paraphrases)")
    print("  by family (OOD): " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in ood_per.items()))
    print(f"union (unweighted) {union['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in union["byFamily"].items()))

    receipt = {
        "kind": "rarext.next-arch-router-union-class-weighted.v1",
        "seed": SEED,
        "trainSeconds": round(time.time() - t0, 2),
        "feature": "concat(hashed word unigrams+bigrams + keywords, hashed char trigrams) = 8192 dims",
        "router": "MLP 8192-64-64-6, AdamW 800 steps, lr 2e-3",
        "loss": "weighted cross-entropy, weight = sqrt(max_count / class_count)",
        "classWeights": {f: round(w, 4) for f, w in zip(FAMILIES, weights.tolist())},
        "train": {"rows": len(train), "counts": dict(counts)},
        "testId": {"n": len(test_id), "accuracy": round(id_acc, 4), "byFamily": id_per},
        "testTemplateHoldout": {"n": len(test_ood), "accuracy": round(ood_acc, 4),
                                "byFamily": ood_per},
        "unionUnweighted": {"accuracy": union["accuracy"], "byFamily": union["byFamily"]},
        "reading": ("Only the loss is re-weighted, so any change is the class prior. If lookup rises "
                    "toward 87/117 without losing the poles, frequency weighting is the lever; if it "
                    "trades poles for lookup, the union map is at its measured balance and a gate or "
                    "exact lookup is the correct split."),
    }
    (HERE / "router-union-class-weighted-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'router-union-class-weighted-receipt.json'}")


if __name__ == "__main__":
    main()
