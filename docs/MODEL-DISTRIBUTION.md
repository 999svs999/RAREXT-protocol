# Distributing RAREXT's own AI

`rarext-native-3` is RAREXT's own language model: a 99K-class
byte-level context MLP grown from a seeded xorshift32 initialization on RAREXT's
frozen corpus, trained by pure JavaScript with no pretrained weights, no
borrowed tokenizer, no framework and no network call. Its canonical artifact is
`models/rarext-native-3/`, and its measured held-out language-modeling loss is
in that folder's [model card](../models/rarext-native-3/README.md) and
`rarext-native-3.json` training report.

This page describes how the same bytes travel to the five distribution surfaces
and which steps are local automation versus operator publication.

The prior releases stay archived, not overwritten: `models/rarext-native-2/`
(18,000 steps, held-out loss 1.9867 nats/byte / 2.866 bits/byte) and the
original `rarext-native-1` scaling run remain in the repo, and both publishers
keep the `rarext-native-2.rnlm` / `rarext-native-2.json` files in the mirror so
older links keep resolving. Only the current release is the page the website
serves.

## Surfaces

| target | staged artifact | how it is checked | live publication |
| --- | --- | --- | --- |
| RAREXT GitHub repository | `models/rarext-native-3/` (`README.md` card, `.rnlm` weights, `.json` training report, byte-identical copy of the native engine, standalone `infer.mjs`, `checksums.sha256`, `LICENSE`) | `npm run model:install` rebuilds from `bench/native/rarext-native-3.rnlm`; tests assert byte identity with canonical weights, report and engine | commit and push are operator-gated |
| RAREXT website / mirror | `apps/web/public/models.html`, `rarext-native-3.rnlm`, `rarext-native-3.json`, `rarext-native-lm-engine.js`, mirrored at `site/registry/mirror/` | the page fetches the weights, report and engine, verifies all three pinned SHA-256 digests with `crypto.subtle`, and executes `rarext-native-3` in the browser through `RAREXT_NATIVE_LM` (greedy replay checked); tests assert page/copy byte identity; both publishers carry the four files in their mirror copy lists | live on `rarext.com/mirror/models.html`: `deploy:site` updates GitHub Pages, and the ship pipeline's `brand:com` step (`scripts/deploy-brand-com.mjs`) deploys the Cloudflare Pages project `rarext-com` and verifies the served root, weights, engine and page against the committed tree; operator-gated when `CLOUDFLARE_API_TOKEN` is absent |
| Hugging Face | `release/rarext-native-3/huggingface/` (YAML model card, weights, training report, corpus, engine, `infer.mjs`, checksums, license) | `npm run model:build` validates container/report/corpus digests before writing; `scripts/publish-model-release.mjs` validates the staged copy against `manifest.json` | operator-gated: requires `--confirm`, an HF token or stored token, and the `hf` CLI; a receipt is written only after the CLI exits 0 |
| Kaggle | `release/rarext-native-3/kaggle/` (dataset, `dataset-metadata.json`, trainer copy, model card, checksums, license) | same digest validation; metadata `id` is rewritten from `--kaggle-owner` only when publishing with `--confirm` and credentials | operator-gated: requires `--confirm`, Kaggle credentials, and the `kaggle` CLI; a receipt is written only after `kaggle datasets create` exits 0 |
| RAREXT network | `release/rarext-native-3/network/bundle.json` plus the repo model folder | `npm run demo:our-ai-web4` commits the weights and the native engine into RAREXT, lets two independent nodes fetch and verify the shards, compares their canonical traces, replays, and perturbs weights to show dependence | public node/network pin is operator-gated |

## Local commands

```sh
# validate and stage GitHub / Hugging Face / Kaggle / RAREXT network layouts
npm run model:build

# write the canonical model folder and the website + mirror page/artifacts
npm run model:install

# serve the model over two RAREXT nodes with the native engine
npm run demo:our-ai-web4

# run only the release regression suite
node --test apps/runtime/test/native-model-release.test.ts
```

`model:build` writes under `release/` (git-ignored) and never uploads.
`model:install` writes tracked repository files and also never uploads.
`model:publish` is a refusal by default:

```sh
npm run model:publish -- --target huggingface --repo OWNER/NAME
# refuses: --confirm is required; nothing was uploaded

npm run model:publish -- --target kaggle --kaggle-owner USERNAME
# refuses: --confirm is required; nothing was uploaded
```

## Operator publication

These steps were **not** performed by the coding session; no credentials,
commits, pushes, deploys or network pins are fabricated here.

```sh
# 1. Review and commit the repository changes (model, page, docs, tests).
git status
npm test

# 2. Publish the website projection (requires committed site/ and credentials).
npm run deploy:site

# 3. Hugging Face (requires HF_TOKEN / HUGGING_FACE_HUB_TOKEN and `hf`).
npm run model:publish -- --target huggingface --repo OWNER/NAME --confirm

# 4. Kaggle (requires ~/.kaggle/kaggle.json or KAGGLE_USERNAME/KAGGLE_KEY and `kaggle`).
npm run model:publish -- --target kaggle --kaggle-owner USERNAME --confirm

# 5. RAREXT network: run the local proof before any public pin.
npm run demo:our-ai-web4
```

A successful HF or Kaggle upload writes
`release/rarext-native-3/publication-<target>.json` containing the container,
engine and corpus digests. Until that receipt exists, treat the target as
staged, not live.

## What the release does not claim

- **Not frontier scale.** The model has roughly 99K parameters and is trained on
  CPU with binary64/f32 tensor storage; there is no GPU, BF16, FP32, distributed
  or frontier-scale training claim.
- **Not a chat or benchmark model.** The reported number is held-out
  language-modeling loss on the frozen RAREXT corpus in nats/byte; no
  instruction-following, reasoning, safety or benchmark accuracy is claimed.
- **No training-trace certificate attached.** The certified
  `training-run`, `transformer-training-run` and
  `stacked-transformer-training-run` shapes verify their own fixed workloads
  and architectures. They are reported separately from model quality and are
  not issued for this model.
- **No fabricated publication.** Hugging Face, Kaggle, website deploy and public
  network publication remain operator-gated until performed with credentials
  and recorded receipts.
