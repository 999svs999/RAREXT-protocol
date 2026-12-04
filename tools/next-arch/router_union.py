"""Union feature map: word (poles) + trigram (content) in one classifier.

The balanced contrastive word map is the best single router (78.8% holdout)
but still collapses on lookup (20/117) — that family wants the row content,
which word features discard and char trigrams keep (87/117). The per-family
strengths cannot be selected at inference time without already knowing the
family, so the honest composition is a single classifier over the *union* of
both feature maps.

This experiment concatenates the hashed word unigrams+bigrams (with the
reserved direction indicators) and the hashed character trigrams into an
8192-dim vector, trains the same MLP on the same balanced training set (900
rows: non-pole base + contrastive min/max pole pairs), and scores the same
unseen-template holdout. If the union beats both single maps, the per-family
trade was a feature-map limitation and concatenation recovers both; if lookup
stays low, the two maps are not additive and the composition has to happen at
the gate/two-stage level.

    python3 tools/next-arch/router_union.py
"""
import json
import random
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

from router_prefill import FAMILIES, SEED, Router, dataset, features as trigram_features, make_prompt, TEMPLATES
from router_words import word_features, labels as word_labels, accuracy as word_accuracy
from router_contrastive import contrastive_rows

HERE = Path(__file__).resolve().parent


def union_features(prompt):
    w = word_features(prompt)
    t = trigram_features(prompt)
    return np.concatenate([w, t])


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

    model = Router(len(union_features(test_ood[0][0])), len(FAMILIES))
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-2)
    lossf = nn.CrossEntropyLoss()
    X, y = encode_union(train), word_labels(train)
    for step in range(1, 801):
        model.train()
        opt.zero_grad()
        loss = lossf(model(X), y)
        loss.backward()
        opt.step()
        if step % 200 == 0:
            print(f"  step {step} loss {loss.item():.3f}  ({len(train)} rows)", flush=True)

    id_acc, id_per = accuracy(model, test_id)
    ood_acc, ood_per = accuracy(model, test_ood)

    bal = json.loads((HERE / "router-contrastive-balanced-receipt.json").read_text())["testTemplateHoldout"]
    words = json.loads((HERE / "router-words-receipt.json").read_text())["testTemplateHoldout"]
    tri = json.loads((HERE / "router-receipt.json").read_text())["testTemplateHoldout"]

    print(f"\nunion word+trigram map, train rows {len(train)}")
    print(f"held-out ID        {id_acc:.1%}")
    print(f"template holdout   {ood_acc:.1%}   (unseen paraphrases)")
    print("  by family (OOD): " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in ood_per.items()))
    print(f"balanced word map  {bal['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in bal["byFamily"].items()))
    print(f"word single-map    {words['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in words["byFamily"].items()))
    print(f"trigram baseline   {tri['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in tri["byFamily"].items()))

    receipt = {
        "kind": "rarext.next-arch-router-union.v1",
        "seed": SEED,
        "trainSeconds": round(time.time() - t0, 2),
        "feature": "concat(hashed word unigrams+bigrams + keywords, hashed char trigrams) = 8192 dims",
        "router": "MLP 8192-64-64-6, AdamW 800 steps, lr 2e-3",
        "train": {"rows": len(train), "basePoleRows": len(pole), "swappedPoleRows": len(swapped)},
        "testId": {"n": len(test_id), "accuracy": round(id_acc, 4), "byFamily": id_per},
        "testTemplateHoldout": {"n": len(test_ood), "accuracy": round(ood_acc, 4),
                                "byFamily": ood_per},
        "balancedWordMap": {"accuracy": bal["accuracy"], "byFamily": bal["byFamily"]},
        "wordSingleMap": {"accuracy": words["accuracy"], "byFamily": words["byFamily"]},
        "trigramSingleMap": {"accuracy": tri["accuracy"], "byFamily": tri["byFamily"]},
        "reading": ("Concatenation is the only way to use both maps without knowing the family "
                    "first. If the union lifts lookup toward the trigram map while holding the poles "
                    "near the balanced word map, the per-family trade is a feature-map limit that "
                    "concatenation recovers; if lookup stays low, the maps are not additive and the "
                    "composition belongs at the gate."),
    }
    (HERE / "router-union-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'router-union-receipt.json'}")


if __name__ == "__main__":
    main()
