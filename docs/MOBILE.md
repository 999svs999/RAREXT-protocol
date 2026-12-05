# RAREXT on a mobile device

The committed model runs on the phone itself. After one install, the page
works with the network fully off — the weights (4.7 MB, ctx 512, promoted
`6867538d…`) and the engine live in the device's storage, and the service
worker refuses to cache tampered bytes.

## Install (Android / Chrome)

1. Open the deployed mirror page (the AI page on the live site).
2. The browser offers **Install app** (or ⋮ → *Add to Home screen*).
3. Launch from the home screen — it runs standalone, no browser chrome.
4. First launch caches the shell + engine + weights; afterwards, airplane
   mode changes nothing. Answers still carry their certificates.

## Install (iOS / Safari)

1. Open the mirror page in Safari.
2. Share → **Add to Home Screen**.
3. Launch from the home screen. iOS caches the assets on first use; keep the
   tab visited once online so the worker completes its install.

## What "offline" means here — measured

* The service worker pins the weights digest: at install it hashes the bytes
  with `crypto.subtle` and **refuses a cache whose sha256 is not
  `6867538d…`** — a swapped shard cannot enter the offline cache silently.
* The cache name is the digest (`rarext-offline-6867538d`): a promoted
  artifact is a new cache, and the old one is deleted on activate.
* The in-page certified path is unchanged — out-of-grammar prompts abstain,
  in-grammar answers carry proof. Enforced by `device/test/device.test.mjs`.

## What this is not

This is not the model getting bigger. The phone runs the same 2.1M-param
ctx-512 model — published suite **110/200** neural-alone, with the composed
gate → exact primitive → verifier layer certifying the whole supported
grammar (see `docs/AI-NEXT-ARCHITECTURE.md`, "The two layers"). A phone is a
physical device that runs RAREXT; a *pocket device* with its own case and
screen is `docs/DEVICE.md`.
