# rarext-native-3 — a language model RAREXT trained from scratch

RAREXT's own language model. The weights begin as a seeded
xorshift32 draw and are moved only by gradients computed from RAREXT's own
frozen corpus; the container declares `pretrained=false` and
`externalModelBytes=0`. There is no downloaded checkpoint, no third-party
tokenizer, no framework, and no network call in the training path.

This is a small model. It is published as a reproducible artifact and an honest
baseline, not as a frontier model.

## Model facts

| field | value |
| --- | --- |
| canonical model | `rarext-native-3` |
| architecture | `byte-context-mlp` (byte-context MLP, tanh) |
| parameters | 99,418 |
| context / dim / hidden | 24 / 16 / 192 |
| vocabulary | 122 bytes (UTF-8; no borrowed tokenizer) |
| training steps / batch | 24,000 / 32 |
| learning rate / seed | 0.003 / 1380012614 |
| training wall time | 694.9 s on the recorded host |
| container size | 399,101 bytes |
| container sha256 | `1ebedfc800aca1b08ba4783ed50acd6ecdb52c25b8ea8ed98199d6f3714fb55d` |
| training report kind | `rarext.native-lm-training.v1` |
| engine artifact | `rarext-native-lm-engine.js` · 18,088 bytes · `57d2ba488111ef09f9c87cae10ed0aec16eddbd08db932eb067c2061e9cb2054` |
| corpus | `bench/native/corpus.txt` · 321,246 bytes · `1eddb9f745964ef647929046a8ca9ac1aa07567f87bed42bda7ecf89564952ed` |

## What was measured

**Language-modeling loss** (reported separately from certification):

- held-out loss: **1.9254 nats/byte**
- held-out bits/byte: **2.7777 bits/byte**
- holdout: the final 8% of the frozen corpus; training never updates on it.
- initial/final sample record: `report.history` in `rarext-native-3.json`.

**Lineage:**

- initialization: xorshift32 seeded in scripts/train-native-lm.mjs
- corpus: RAREXT's own documents, snapshotted in-repo
- trainer: scripts/train-native-lm.mjs (pure JS, no framework)
- `pretrained: false` · `externalModelBytes: 0`

**Deterministic engine run** (the shipped artifact, greedy, 48 steps from
"RAREXT is "):

```text
on the verified it fixes by can a binded is the 
```

Raw output is not instruction-following, is not fact-checked, and is not a
chat answer. Read the sample as a byte-level language model's local fluency,
not as reasoning.

## Certification, stated separately

No `training-run`, `transformer-training-run`, or
`stacked-transformer-training-run` certificate is attached to this model.
Those certificate shapes commit their own fixed generators, datasets and
architectures; none of them certifies arbitrary training or this model's task
quality. The evidence for this artifact is its container digest, training
report, frozen corpus digest, deterministic engine replay and reproducible
training command.

## Reproduce and run

The corpus snapshot is frozen. Same corpus, seed and config produce the same
container bytes.

```sh
node scripts/train-native-lm.mjs \
  --steps 24000 --batch 32 --lr 0.003 \
  --context 24 --dim 16 --hidden 192 \
  --seed 1380012614 --label rarext-native-3
```

Run the packaged model with RAREXT's own engine artifact (no dependencies):

```sh
node infer.mjs "RAREXT is " 48
```

The weights are a custom `rarext.native-lm.v1` container, not a Transformers
checkpoint with a third-party architecture config. Use the bundled
`infer.mjs` (or the RAREXT engine) rather than `AutoModel` loaders.

Or use the repository's full check:

```sh
npm run demo:native -- models/rarext-native-3/rarext-native-3.rnlm
```

## Distribution

| surface | prepared path | live state |
| --- | --- | --- |
| RAREXT GitHub repository | `models/rarext-native-3/` | canonical source in the tree; push is operator-gated |
| RAREXT website / mirror | `apps/web/public/models.html` + mirror copies | staged with pinned SHA-256 verification; deploy is operator-gated |
| Hugging Face | `release/rarext-native-3/huggingface/` | upload package generated; not live until an operator uploads with credentials |
| Kaggle | `release/rarext-native-3/kaggle/` | dataset package generated; not live until an operator uploads with credentials |
| RAREXT network | `release/rarext-native-3/network/bundle.json` | weights + engine verified as RAREXT shards by `npm run demo:our-ai-web4`; public network pin is operator-gated |

Links: [RAREXT GitHub model folder](https://github.com/999svs999/RAREXT-protocol/tree/main/models/rarext-native-3) ·
[website model page](https://rarext.com/mirror/models.html) ·
[source repository](https://github.com/999svs999/RAREXT-protocol).

## Honest limits

- **Small:** 99,418 parameters at
  2.778 bits/byte. This is not frontier scale,
  not a chat model, and not a general task solver.
- **No GPU or external-data claim:** trained on CPU in pure JavaScript on
  RAREXT's own corpus snapshot.
- **Custom container, not a Transformers model:** the artifact is a
  `rarext.native-lm.v1` `RNLM` file loaded by the bundled `infer.mjs` or the
  RAREXT engine; there is no Hugging Face `AutoModel` compatibility claim.
- **No accuracy overclaim:** held-out bits/byte measures next-byte prediction on
  this corpus only. No instruction-following, reasoning, safety or benchmark
  accuracy is claimed.
- **No fabricated publication:** the Hugging Face, Kaggle, website deploy and
  public network pin lines above turn live only when an operator publishes them
  with credentials and records the resulting receipt.
