"""Contrastive min/max data for the single word-feature router.

The single word-feature map (router_words.py) is the best measured router at
71.5% on unseen paraphrase templates, but the poles are still the weak spot:
cheapest 85/92, priciest 49/108. The direction words are the whole signal for
those two families, and the training split only ever shows them in one
phrasing per pole, so the classifier leans on row content and loses the
"most/highest" pole on unseen templates.

The hypothesis is narrow: give the router *contrastive* pole examples — the
same rows asked with a min-direction word and with a max-direction word — and
the direction opposition becomes a lexical feature instead of a memorized
template. This adds training pairs whose literal wording varies over the
direction vocabulary (cheapest/least expensive/lowest price/budget vs
most expensive/priciest/highest price/premium) while the rows are held fixed
inside each pair, so the only thing that changes is direction.

Same MLP, optimizer, seed, and unseen-template holdout as router_words.py, so
the two numbers are directly comparable. Receipts: router-contrastive-receipt.json.

    python3 tools/next-arch/router_contrastive.py
"""
import json
import random
import time
from pathlib import Path

import torch
import torch.nn as nn

from router_prefill import FAMILIES, SEED, Router, dataset, make_prompt, make_name, TEMPLATES
from router_words import word_features, labels as word_labels, accuracy as word_accuracy

HERE = Path(__file__).resolve().parent

PAIRS = [
    ("cheapest", "most expensive"),
    ("least expensive", "priciest"),
    ("lowest price", "highest price"),
    ("budget", "premium"),
    ("cheapest of the bunch", "most expensive of them all"),
]


def contrastive_rows(rng, n):
    """n pairs of (min-question, max-question) over identical rows."""
    out = []
    for _ in range(n):
        rows = []
        for _ in range(rng.choice([2, 3, 3, 4])):
            nm = make_name(rng)
            if nm in [r[0] for r in rows]:
                continue
            rows.append((nm, rng.randint(5, 9999)))
        body = "\n".join(f"-{nm}|${p}" for nm, p in rows)
        minw, maxw = rng.choice(PAIRS)
        out.append((f"rows: {body}\nq: which one is {minw}?\na: ", "cheapest"))
        out.append((f"rows: {body}\nq: which one is {maxw}?\na: ", "priciest"))
    return out


def encode_word(rows):
    import numpy as np
    return torch.tensor(np.stack([word_features(p) for p, _ in rows]))


def main():
    torch.manual_seed(SEED)
    t0 = time.time()

    base = dataset(SEED, 2, 900)
    pair_rng = random.Random(SEED + 7)
    contrastive = contrastive_rows(pair_rng, 450)          # 900 pole examples
    train = base + contrastive

    # Identical evaluation split to router_words.py.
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
    tri = json.loads((HERE / "router-receipt.json").read_text())["testTemplateHoldout"]

    print(f"\ncontrastive word map, train rows {len(train)} (base 900 + 900 pole pairs)")
    print(f"held-out ID        {id_acc:.1%}   (same templates)")
    print(f"template holdout   {ood_acc:.1%}   (unseen paraphrases)")
    print("  by family (OOD): " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in ood_per.items()))
    print(f"word single-map    {words['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in words["byFamily"].items()))
    print(f"trigram baseline   {tri['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in tri["byFamily"].items()))

    receipt = {
        "kind": "rarext.next-arch-router-contrastive.v1",
        "seed": SEED,
        "trainSeconds": round(time.time() - t0, 2),
        "feature": "hashed word unigrams+bigrams + reserved keyword indicators (same as router_words.py)",
        "router": "MLP 4096-64-64-6, AdamW 800 steps, lr 2e-3",
        "train": {
            "base": len(base),
            "contrastivePairs": len(contrastive) // 2,
            "contrastiveRows": len(contrastive),
            "pairs": [list(p) for p in PAIRS],
        },
        "testId": {"n": len(test_id), "accuracy": round(id_acc, 4), "byFamily": id_per},
        "testTemplateHoldout": {"n": len(test_ood), "accuracy": round(ood_acc, 4),
                                "byFamily": ood_per},
        "wordSingleMap": {"accuracy": words["accuracy"], "byFamily": words["byFamily"]},
        "trigramSingleMap": {"accuracy": tri["accuracy"], "byFamily": tri["byFamily"]},
        "reading": ("Same rows inside each pole pair, only the direction wording changes, so the "
                    "model can learn the lexical min/max opposition instead of a template. If the "
                    "holdout and especially priciest rise over the 71.5% single map, the pole gap "
                    "was missing direction data, not capacity; if it does not, the holdout wording "
                    "is the binding limit and the gate must abstain rather than guess."),
    }
    (HERE / "router-contrastive-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'router-contrastive-receipt.json'}")


if __name__ == "__main__":
    main()
