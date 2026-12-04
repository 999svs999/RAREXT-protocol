"""Closing the union router's lookup gap: a cue and a detector stage.

The union map (router_union.py, 88.0% holdout) recovers every family from the
feature trade except `lookup` (67/117 vs the trigram map's 87/117). Class
weighting moved it one item (router_union_class_weighted.py), so the remaining
gap is informational: lookup questions turn on the question's *shape* ("how
much is the X", "price of the X"), which the word half of the union vector
dilutes. Two measured fixes, same training set, same 600-item unseen-template
holdout:

  cue       — append a lookup-pattern indicator to the union vector: 1.0 when
              the question matches the lookup shapes (how much is/does, price
              of, what does the X cost, sticker price). One classifier, one
              extra feature.
  two-stage — a trigram lookup-vs-rest detector routes first; if it fires,
              predict lookup, else take the union map's argmax. This is the
              composition the two-head experiment hinted at, but one stage
              with the strong map behind it, not a full decomposition.

Both are compared against the union map's recorded 88.0% and by-family
profile. Receipts: router-lookup-stage-receipt.json.

    python3 tools/next-arch/router_lookup_stage.py
"""
import json
import random
import re
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

from router_prefill import FAMILIES, SEED, Router, dataset, features as trigram_features, make_prompt, TEMPLATES
from router_words import word_features, labels as word_labels, accuracy as word_accuracy
from router_contrastive import contrastive_rows

HERE = Path(__file__).resolve().parent

LOOKUP_PAT = re.compile(
    r"how much (is|does|do)\b|price of\b|what does the .+ cost\b|sticker price\b|how much\b", re.I)


def cue_flags(prompt):
    q = prompt.split("\nq: ", 1)[-1]
    return np.array([1.0 if LOOKUP_PAT.search(q) else 0.0], dtype=np.float32)


def union_cue_features(prompt):
    return np.concatenate([word_features(prompt), trigram_features(prompt), cue_flags(prompt)])


def union_features(prompt):
    return np.concatenate([word_features(prompt), trigram_features(prompt)])


def encode(fn, rows):
    return torch.tensor(np.stack([fn(p) for p, _ in rows]))


def accuracy(model, rows, fn):
    model.eval()
    with torch.no_grad():
        pred = model(encode(fn, rows)).argmax(-1)
    y = word_labels(rows)
    per = {f: [0, 0] for f in FAMILIES}
    for p, t in zip(pred.tolist(), y.tolist()):
        per[FAMILIES[t]][1] += 1
        per[FAMILIES[t]][0] += int(p == t)
    return float((pred == y).float().mean()), per


def train_router(fn, rows, n_out):
    model = Router(len(fn(rows[0][0])), n_out)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-2)
    lossf = nn.CrossEntropyLoss()
    X, y = encode(fn, rows), word_labels(rows)
    for _ in range(800):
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

    # identical balanced training set to router_union.py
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

    # (a) union + lookup cue: one classifier, one extra feature
    cue_model = train_router(union_cue_features, train, len(FAMILIES))
    cue_id, cue_id_per = accuracy(cue_model, test_id, union_cue_features)
    cue_ood, cue_per = accuracy(cue_model, test_ood, union_cue_features)

    # (b) two-stage: trigram lookup detector, then the union map.
    # Re-seed before the union model so its init matches the baseline
    # router_union.py run exactly (the detector's training must not consume
    # the union model's init randomness) - otherwise the comparison is
    # confounded by retrain variance.
    det_labels = torch.tensor([1.0 if f == "lookup" else 0.0 for _, f in train])
    detector = Router(len(trigram_features(train[0][0])), 2)
    opt = torch.optim.AdamW(detector.parameters(), lr=2e-3, weight_decay=1e-2)
    lossf = nn.CrossEntropyLoss()
    Xd = encode(trigram_features, train)
    for _ in range(800):
        detector.train()
        opt.zero_grad()
        loss = lossf(detector(Xd), det_labels.long())
        loss.backward()
        opt.step()
    detector.eval()
    torch.manual_seed(SEED)
    union_model = train_router(union_features, train, len(FAMILIES))

    def compose(prompt):
        with torch.no_grad():
            d = detector(torch.tensor(trigram_features(prompt))[None]).argmax(-1).item()
        if d == 1:
            return FAMILIES.index("lookup")
        with torch.no_grad():
            return union_model(torch.tensor(union_features(prompt))[None]).argmax(-1).item()

    comp_correct, comp_per = 0, {f: [0, 0] for f in FAMILIES}
    det_fires = det_agree = det_on_lookup = 0
    for prompt, truth in test_ood:
        pred = compose(prompt)
        comp_per[truth][1] += 1
        comp_per[truth][0] += int(pred == FAMILIES.index(truth))
        comp_correct += int(pred == FAMILIES.index(truth))
        with torch.no_grad():
            fired = detector(torch.tensor(trigram_features(prompt))[None]).argmax(-1).item() == 1
        det_fires += int(fired)
        det_on_lookup += int(fired and truth == "lookup")
        det_agree += int(fired == (truth == "lookup"))
    comp_acc = comp_correct / len(test_ood)

    union = json.loads((HERE / "router-union-receipt.json").read_text())["testTemplateHoldout"]
    tri = json.loads((HERE / "router-receipt.json").read_text())["testTemplateHoldout"]

    print(f"union + lookup cue   {cue_ood:.1%}  (ID {cue_id:.1%})")
    print("  by family: " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in cue_per.items()))
    print(f"two-stage (detector+union) {comp_acc:.1%}  "
          f"detector fires {det_fires}/600 ({det_on_lookup} on true lookups), "
          f"agree {det_agree}/600")
    print("  by family: " + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in comp_per.items()))
    print(f"union (baseline)     {union['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in union["byFamily"].items()))
    print(f"trigram single-map   {tri['accuracy']:.1%}  "
          + " ".join(f"{k}={v[0]}/{v[1]}" for k, v in tri["byFamily"].items()))

    receipt = {
        "kind": "rarext.next-arch-router-lookup-stage.v1",
        "seed": SEED,
        "trainSeconds": round(time.time() - t0, 2),
        "train": {"rows": len(train), "base": len(base), "swappedPoleRows": len(swapped)},
        "cue": {"accuracy": round(cue_ood, 4), "byFamily": cue_per,
                "id": round(cue_id, 4), "feature": "union 8192 + lookup-pattern indicator"},
        "twoStage": {"accuracy": round(comp_acc, 4), "byFamily": comp_per,
                     "detectorFires": det_fires, "detectorFiresOnTrueLookup": det_on_lookup,
                     "detectorAgreements": det_agree,
                     "detector": "trigram lookup-vs-rest",
                     "note": "union model re-seeded to match the baseline init exactly"},
        "unionBaseline": {"accuracy": union["accuracy"], "byFamily": union["byFamily"]},
        "trigramBaseline": {"accuracy": tri["accuracy"], "byFamily": tri["byFamily"]},
        "reading": ("Two ways to spend the trigram map's lookup strength inside the "
                    "union router. The cue keeps one classifier and adds the question-shape "
                    "feature; the two-stage routes lookup first. Whichever wins on the "
                    "holdout without giving other families back is the step-4 answer; if "
                    "neither does, the gap is an information limit and the exact lookup "
                    "primitive remains the right tool for that family."),
    }
    (HERE / "router-lookup-stage-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'router-lookup-stage-receipt.json'}")


if __name__ == "__main__":
    main()
