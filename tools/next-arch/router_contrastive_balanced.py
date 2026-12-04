"""Balanced contrastive pole data: same pole share, more direction variety.

router_contrastive.py proved the poles are solvable (cheapest 92/92,
priciest 108/108) but it *added* 900 pole rows to a 900-row base, doubling the
pole share and starving lookup/total/pct (overall 62.5%).

This experiment keeps the training set the same size and the pole share the
same, and only swaps the base pole rows for contrastive pole pairs: the same
rows asked with a min-direction word and a max-direction word, over the fixed
direction vocabulary. So the pole families see direction diversity instead of
one template, but do not gain batch mass.

Same MLP, seed, and unseen-template holdout as the two baselines, so all three
numbers are directly comparable. Receipts: router-contrastive-balanced-receipt.json.

    python3 tools/next-arch/router_contrastive_balanced.py
"""
import json
import random
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

from router_prefill import FAMILIES, SEED, Router, dataset, make_prompt, TEMPLATES
from router_words import word_features, labels as word_labels, accuracy as word_accuracy
from router_contrastive import contrastive_rows

HERE = Path(__file__).resolve().parent


def encode_word(rows):
    return torch.tensor(np.stack([word_features(p) for p, _ in rows]))


def main():
    torch.manual_seed(SEED)
    t0 = time.time()

    base = dataset(SEED, 2, 900)
    pole = [(p, f) for p, f in base if f in ("cheapest", "priciest")]
    rest = [(p, f) for p, f in base if f not in ("cheapest", "priciest")]
    pair_rng = random.Random(SEED + 7)
    swapped = contrastive_rows(pair_rng, len(pole) // 2)       # same pole row count
    train = rest + swapped

    test_id = dataset(SEED + 1, 2, 600)
    test_ood = []
    rng = random.Random(SEED + 2)
    for _ in range(600):
        fam = rng.choice(FAMILIES)
        ti = rng.randrange(2, len(TEMPLATES[fam]))
        test_ood.append(make_prompt(rng, fam, ti))

    model = Router(word_features.__defaults__[0], len(FAMILIES))
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-2)
    lossf = nn.CrossEntropyLoss()
    X, y = encode_word(train), word_labels(train)
    for step in range(1, 801):
        model.train()
        opt.zero_grad()
        loss = lossf(model(X), y)
        loss.backward()
        opt.step()
        if step % 200 == 0:
            print(f"  step {step} loss {loss.item():.3f}  ({len(train)} rows)", flush=True)

    id_acc, id_per = word_accuracy(model, test_id)
    ood_acc, ood_per = word_accuracy(model, test_ood)

    words = json.loads((HERE / "router-words-receipt.json").read_text())["testTemplateHoldout"]
    added = json.loads((HERE / "router-contrastive-receipt.json").read_text())["testTemplateHoldout"]
    tri = json.loads((HERE / "router-receipt.json").read_text())["testTemplateHoldout"]

    print(f"\nbalanced contrastive word map, train rows {len(train)} "
          f"(pole {len(swapped)} vs base pole {len(pole)})")
    print(f"held-out ID        {id_acc:.1%}   (same templates)")
    print(f"template holdout   {ood_acc:.1%}   (unseen paraphrases)")
    print("  by family (OOD): " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in ood_per.items()))
    print(f"word single-map    {words['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in words["byFamily"].items()))
    print(f"added contrastive  {added['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in added["byFamily"].items()))

    receipt = {
        "kind": "rarext.next-arch-router-contrastive-balanced.v1",
        "seed": SEED,
        "trainSeconds": round(time.time() - t0, 2),
        "feature": "hashed word unigrams+bigrams + reserved keyword indicators (same as router_words.py)",
        "router": "MLP 4096-64-64-6, AdamW 800 steps, lr 2e-3",
        "train": {
            "rows": len(train),
            "basePoleRows": len(pole),
            "swappedPoleRows": len(swapped),
            "note": "pole share held constant; base pole rows replaced by contrastive pairs",
        },
        "testId": {"n": len(test_id), "accuracy": round(id_acc, 4), "byFamily": id_per},
        "testTemplateHoldout": {"n": len(test_ood), "accuracy": round(ood_acc, 4),
                                "byFamily": ood_per},
        "wordSingleMap": {"accuracy": words["accuracy"], "byFamily": words["byFamily"]},
        "addedContrastive": {"accuracy": added["accuracy"], "byFamily": added["byFamily"]},
        "trigramSingleMap": {"accuracy": tri["accuracy"], "byFamily": tri["byFamily"]},
        "reading": ("Same size, same pole share, only direction diversity changes. If poles stay "
                    "high while lookup/total/pct recover, the earlier collapse was the doubled pole "
                    "mass, not the contrastive data itself, and a balanced sampler is the win."),
    }
    (HERE / "router-contrastive-balanced-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'router-contrastive-balanced-receipt.json'}")


if __name__ == "__main__":
    main()
