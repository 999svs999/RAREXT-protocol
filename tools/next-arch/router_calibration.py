"""Router calibration — can confidence gate a misroute?

Step 3 measured the router at 65.2% on unseen paraphrase templates, with the
errors concentrated in the symmetric cheapest/priciest poles. The design note
said the router must not be an unverified single point of failure: either the
grammar proves the route, or the router abstains. Abstaining is only useful if
confidence separates right from wrong.

This experiment trains the same router on the same split and asks:

  * at a confidence threshold t, what coverage remains and how accurate is the
    covered subset? (accuracy-coverage curve)
  * are the min/max misroutes high-confidence? I.e. can a threshold remove
    them without also removing most correct routes?
  * on out-of-grammar prompts, how often does the router route anyway?

If high-confidence accuracy stays low, confidence cannot gate the router and
an explicit grammar/abstain rule is required. That is a negative result worth
recording, not a knob to tune away.

  python3 tools/next-arch/router_calibration.py
"""
import json
import random
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

# Reuse the exact data, feature map, and model from the step-3 experiment.
from router_prefill import (
    BUCKETS, FAMILIES, SEED, Router, dataset, encode, labels, make_prompt,
)

HERE = Path(__file__).resolve().parent
THRESHOLDS = [0.50, 0.80, 0.90, 0.99, 0.999]

OOD = [
    "what is the weather in paris today?",
    "who wrote the declaration of independence?",
    "summarize the following paragraph for me.",
    "what time is it in tokyo?",
    "translate hello into french.",
    "which item is the best?",
    "is this jacket good quality?",
    "how many items are there?",
    "what is the cheapest and most expensive item?",
    "recommend a gift for my friend.",
    "what is the capital of australia?",
    "can you write me an email?",
]


def softmax(logits):
    z = logits - logits.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


def evaluate(model, rows):
    model.eval()
    with torch.no_grad():
        logits = model(encode(rows)).numpy()
    prob = softmax(logits)
    pred = prob.argmax(axis=1)
    y = labels(rows).numpy()
    conf = prob.max(axis=1)
    return pred, y, conf


def main():
    torch.manual_seed(SEED)
    t0 = time.time()
    train = dataset(SEED, 2, 900)
    test_ood = []
    rng = random.Random(SEED + 2)
    for _ in range(600):
        fam = rng.choice(FAMILIES)
        ti = rng.randrange(2, len(__import__("router_prefill").TEMPLATES[fam]))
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

    pred, truth, conf = evaluate(model, test_ood)
    correct = pred == truth
    curve = []
    for t in THRESHOLDS:
        keep = conf >= t
        cov = float(keep.mean())
        acc = float(correct[keep].mean()) if keep.any() else None
        wrong_kept = int((keep & ~correct).sum())
        curve.append({"threshold": t, "coverage": round(cov, 4),
                      "accuracyOnCovered": None if acc is None else round(acc, 4),
                      "wrongKept": wrong_kept, "kept": int(keep.sum())})

    # How many of the min/max confusions survive a high threshold?
    minmax = np.array([i for i, f in enumerate(FAMILIES) if f in ("cheapest", "priciest")])
    mm_wrong = (~correct) & np.isin(truth, minmax)
    mm_conf = conf[mm_wrong]

    # Out-of-grammar routing: false routes at each threshold.
    ood_pred, _, ood_conf = evaluate(model, [(p, "lookup") for p in OOD])  # family unused
    ood_prompts = OOD
    ood_curve = []
    for t in THRESHOLDS:
        ood_curve.append({"threshold": t,
                          "falseRouteRate": round(float((ood_conf >= t).mean()), 4)})

    ood_preds = [FAMILIES[i] for i in ood_pred]
    print(f"template holdout: {int(correct.sum())}/{len(correct)} = {correct.mean():.1%}")
    print(f"{'threshold':>9} {'coverage':>9} {'accuracy':>9} {'wrongKept':>9}")
    for row in curve:
        print(f"{row['threshold']:>9} {row['coverage']:>9.1%} "
              f"{(row['accuracyOnCovered'] or 0):>9.1%} {row['wrongKept']:>9}")
    print(f"\nmin/max misroutes: {int(mm_wrong.sum())} "
          f"(confidence mean {mm_conf.mean():.3f}, max {mm_conf.max():.3f})")
    print("out-of-grammar false-route rate: "
          + " ".join(f"t={r['threshold']}:{r['falseRouteRate']:.0%}" for r in ood_curve))
    print("sample OOD routes: "
          + ", ".join(f"{p[:38]!r}->{q}" for p, q in zip(ood_prompts[:4], ood_preds[:4])))

    receipt = {
        "kind": "rarext.next-arch-router-calibration.v1",
        "seed": SEED,
        "trainSeconds": round(time.time() - t0, 2),
        "holdout": {"n": int(len(correct)), "accuracy": round(float(correct.mean()), 4)},
        "curve": curve,
        "minMaxMisroutes": {
            "count": int(mm_wrong.sum()),
            "confidenceMean": round(float(mm_conf.mean()), 4),
            "confidenceMax": round(float(mm_conf.max()), 4),
        },
        "outOfGrammar": {"n": len(OOD), "curve": ood_curve,
                         "routes": [{"prompt": p, "route": q}
                                    for p, q in zip(ood_prompts, ood_preds)]},
        "reading": ("Abstention is only useful if confidence separates right from wrong. "
                    "The curve shows the accuracy/coverage trade; minMaxMisroutes shows "
                    "whether the pole confusions are confidently wrong; outOfGrammar "
                    "shows whether unrelated prompts are refused."),
    }
    (HERE / "router-calibration-receipt.json").write_text(json.dumps(receipt, indent=1) + "\n")
    print(f"\nwrote {HERE / 'router-calibration-receipt.json'}")


if __name__ == "__main__":
    main()
