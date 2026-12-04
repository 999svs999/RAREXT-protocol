"""Router features: character trigrams vs word unigrams/bigrams.

Step 3 measured the trigram router at 65.2% on unseen paraphrase templates,
with the symmetric min/max poles collapsing (cheapest 38/92, priciest
20/108). Character trigrams encode the *suffix wording* and overfit the two
templates seen per family, so an unseen paraphrase shares little.

The hypothesis here is narrow and falsifiable: the direction of a min/max
question is carried by a few content words (least/lowest/cheapest/min vs
most/highest/priciest/max), which word features expose directly. If word
features lift the template-holdout accuracy — especially the two poles —
while same-template accuracy stays high, the router's problem is feature
choice, not classifier capacity.

Same data, same split, same MLP and optimizer as router_prefill.py; only the
feature map changes. Receipts go to router-words-receipt.json.

    python3 tools/next-arch/router_words.py
"""
import json
import random
import re
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

from router_prefill import (
    BUCKETS, FAMILIES, SEED, Router, dataset, make_prompt, TEMPLATES,
)

HERE = Path(__file__).resolve().parent
WORD_BUCKETS = 4096
TOKEN = re.compile(r"[a-z0-9]+")


def word_features(prompt, nbytes=WORD_BUCKETS):
    """Hashed word unigrams + adjacent bigrams, plus a few exact keyword
    indicators so the min/max direction cannot be hashed away."""
    s = prompt.lower()
    toks = TOKEN.findall(s)
    v = np.zeros(nbytes, dtype=np.float32)
    grams = list(toks) + [f"{a}_{b}" for a, b in zip(toks, toks[1:])]
    for g in grams:
        h = 0
        for ch in g:
            h = (h * 131 + ord(ch)) % nbytes
        v[h] += 1.0
    for kw, idx in (("least", 0), ("lowest", 1), ("cheapest", 2), ("min", 3),
                    ("most", 4), ("highest", 5), ("priciest", 6), ("max", 7),
                    ("expensive", 8), ("cost", 9), ("discount", 10),
                    ("off", 11), ("total", 12), ("difference", 13)):
        if kw in toks:
            v[nbytes - 16 + idx] += 4.0   # reserved, never hashed
    norm = np.linalg.norm(v)
    return v / norm if norm else v


def encode_word(rows):
    return torch.tensor(np.stack([word_features(p) for p, _ in rows]))


def labels(rows):
    return torch.tensor([FAMILIES.index(f) for _, f in rows])


def accuracy(model, rows):
    model.eval()
    with torch.no_grad():
        pred = model(encode_word(rows)).argmax(-1)
    y = labels(rows)
    per = {f: [0, 0] for f in FAMILIES}
    for p, t in zip(pred.tolist(), y.tolist()):
        per[FAMILIES[t]][1] += 1
        per[FAMILIES[t]][0] += int(p == t)
    return float((pred == y).float().mean()), per


def main():
    torch.manual_seed(SEED)
    t0 = time.time()
    train = dataset(SEED, 2, 900)
    test_id = dataset(SEED + 1, 2, 600)
    test_ood = []
    rng = random.Random(SEED + 2)
    for _ in range(600):
        fam = rng.choice(FAMILIES)
        ti = rng.randrange(2, len(TEMPLATES[fam]))
        test_ood.append(make_prompt(rng, fam, ti))

    model = Router(WORD_BUCKETS, len(FAMILIES))
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-2)
    lossf = nn.CrossEntropyLoss()
    X, y = encode_word(train), labels(train)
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

    trigram = json.loads((HERE / "router-receipt.json").read_text())
    tri_ood = trigram["testTemplateHoldout"]
    print(f"\nword features, train accuracy {train_acc:.1%}")
    print(f"held-out ID        {id_acc:.1%}   (same templates)")
    print(f"template holdout   {ood_acc:.1%}   (unseen paraphrases)")
    print("  by family (OOD): " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in ood_per.items()))
    print(f"trigram holdout    {tri_ood['accuracy']:.1%} "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in tri_ood["byFamily"].items()))

    receipt = {
        "kind": "rarext.next-arch-router-words.v1",
        "seed": SEED,
        "trainSeconds": round(time.time() - t0, 2),
        "feature": f"hashed word unigrams+bigrams, {WORD_BUCKETS} buckets, + reserved keyword indicators",
        "router": "MLP 4096-64-64-6, AdamW 800 steps, lr 2e-3",
        "train": len(train),
        "testId": {"n": len(test_id), "accuracy": round(id_acc, 4), "byFamily": id_per},
        "testTemplateHoldout": {"n": len(test_ood), "accuracy": round(ood_acc, 4),
                                "byFamily": ood_per},
        "trigramBaseline": {"accuracy": tri_ood["accuracy"], "byFamily": tri_ood["byFamily"]},
        "reading": ("Same split, same model, only the feature map changes. If word-level "
                    "features lift the template holdout and especially the cheapest/priciest "
                    "poles, the earlier failure was feature choice (suffix memorization), not "
                    "classifier capacity."),
    }
    (HERE / "router-words-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'router-words-receipt.json'}")


if __name__ == "__main__":
    main()
