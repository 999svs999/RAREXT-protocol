"""Two-head router: direction (min/max/none) + content (lookup/diff/total/pct).

The single-map experiments found a trade: character trigrams are better on
lookup/diff/total, word features are far better on the cheapest/priciest
poles, and neither wins overall. That is a decomposition hint, not a tuning
problem — the min/max decision is carried by direction words, while the
remaining families are carried by the row/question content.

This experiment trains two heads on the same training split and composes
them:

  * direction head — 3 classes (cheapest=min, priciest=max, none), word
    features (the map that fixed the poles);
  * content head — 4 classes (lookup, diff, total, pct), character trigrams
    (the map that held those families).

Composition: if the direction head says min/max, route there; otherwise let
the content head choose. Evaluated on the same unseen-paraphrase holdout as
the earlier receipts, so the numbers are directly comparable.

    python3 tools/next-arch/router_two_head.py
"""
import json
import random
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

from router_prefill import (
    BUCKETS, FAMILIES, SEED, Router, dataset, features, make_prompt, TEMPLATES,
)
from router_words import word_features

HERE = Path(__file__).resolve().parent
CONTENT = ["lookup", "diff", "total", "pct"]
DIRECTION = {"cheapest": "min", "priciest": "max"}  # else "none"


def dir_label(fam):
    return DIRECTION.get(fam, "none")


def train_head(X, y, n_out):
    model = Router(X.shape[1], n_out)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-2)
    lossf = nn.CrossEntropyLoss()
    for _ in range(600):
        model.train()
        opt.zero_grad()
        loss = lossf(model(X), y)
        loss.backward()
        opt.step()
    model.eval()
    return model


def main():
    torch.manual_seed(SEED)
    t0 = time.time()
    train = dataset(SEED, 2, 900)
    test_ood = []
    rng = random.Random(SEED + 2)
    for _ in range(600):
        fam = rng.choice(FAMILIES)
        ti = rng.randrange(2, len(TEMPLATES[fam]))
        test_ood.append(make_prompt(rng, fam, ti))

    # Direction head: word features, 3 classes.
    d_names = ["min", "none", "max"]
    d_map = {n: i for i, n in enumerate(d_names)}
    Xd = torch.tensor(np.stack([word_features(p) for p, _ in train]))
    yd = torch.tensor([d_map[dir_label(f)] for _, f in train])
    dir_head = train_head(Xd, yd, len(d_names))

    # Content head: trigram features, 4 classes, trained only on non-min/max.
    content_train = [(p, f) for p, f in train if f in CONTENT]
    c_map = {n: i for i, n in enumerate(CONTENT)}
    Xc = torch.tensor(np.stack([features(p) for p, _ in content_train]))
    yc = torch.tensor([c_map[f] for _, f in content_train])
    content_head = train_head(Xc, yc, len(CONTENT))

    # Compose and score on the unseen-paraphrase holdout.
    per = {f: [0, 0] for f in FAMILIES}
    correct = 0
    dir_conf = []
    for prompt, truth in test_ood:
        with torch.no_grad():
            pd = dir_head(torch.tensor(word_features(prompt))[None]).argmax(-1).item()
        if d_names[pd] != "none":
            pred = "cheapest" if d_names[pd] == "min" else "priciest"
            dir_conf.append(d_names[pd] != "none")
        else:
            with torch.no_grad():
                pc = content_head(torch.tensor(features(prompt))[None]).argmax(-1).item()
            pred = CONTENT[pc]
            dir_conf.append(False)
        per[truth][1] += 1
        per[truth][0] += int(pred == truth)
        correct += int(pred == truth)

    acc = correct / len(test_ood)
    trigram = json.loads((HERE / "router-receipt.json").read_text())["testTemplateHoldout"]
    words = json.loads((HERE / "router-words-receipt.json").read_text())["testTemplateHoldout"]
    print(f"two-head holdout   {acc:.1%}  ({correct}/{len(test_ood)})")
    print("  by family: " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in per.items()))
    print(f"word single-map    {words['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in words["byFamily"].items()))
    print(f"trigram baseline   {trigram['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in trigram["byFamily"].items()))

    receipt = {
        "kind": "rarext.next-arch-router-two-head.v1",
        "seed": SEED,
        "trainSeconds": round(time.time() - t0, 2),
        "directionHead": {"classes": d_names, "features": "word unigrams+bigrams", "train": len(train)},
        "contentHead": {"classes": CONTENT, "features": "char trigrams", "train": len(content_train)},
        "testTemplateHoldout": {"n": len(test_ood), "accuracy": round(acc, 4), "byFamily": per},
        "wordSingleMap": {"accuracy": words["accuracy"], "byFamily": words["byFamily"]},
        "trigramSingleMap": {"accuracy": trigram["accuracy"], "byFamily": trigram["byFamily"]},
        "reading": ("Composes the map that fixed the poles with the map that held the content "
                    "families. If this beats both single maps on the same holdout, the "
                    "decomposition is the right structure, not a bigger single classifier."),
    }
    (HERE / "router-two-head-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'router-two-head-receipt.json'}")


if __name__ == "__main__":
    main()
