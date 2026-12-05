# RAREXT Pocket — the physical device

A handheld that runs the committed model offline and shows its proofs. Not a
concept: the software stack is in this repo and **already verified on this
machine** (`device/serve.mjs --selftest` → digest pin + 14/14 self-test +
attestation; see `device/test/device.test.mjs`). What remains to hold one in
your hand is buying the parts and running two scripts.

## What the device is

The same artifacts that ship on the web — engine `entangled-engine.js`,
weights `rarext-entangled-chi48.gguf` (4,673,760 B, sha256 `6867538d…`,
ctx 512), the certified-answer path — served by a small Node runtime
(`device/serve.mjs`) on a pocket ARM computer. Boot contract, enforced before
the device accepts anything:

1. weights digest equals the published pin (a flipped byte is refused);
2. the page self-test is **14/14 on this hardware**;
3. an attestation is written (`device-attestation.json`: digests, self-test,
   boot time) — the device's boot proof, recomputable by anyone.

Served surfaces: the offline page at `:8080`, `/attestation.json`, and
`/answer?rows=…&q=…` through the certified path (in-grammar → exact answer,
out-of-grammar → abstain — verified in the device test).

## Bill of materials (~USD 60–80)

| part | why | ~cost |
| --- | --- | --- |
| Raspberry Pi Zero 2 W (512 MB) | quad-core ARM, runs Node 22; the whole stack | $15 |
| microSD 16 GB+ (A1) | OS + runtime + weights | $8 |
| Waveshare 2.8" TFT (SPI, 320×240) or 2.13" e-ink HAT | screen; e-ink sips power and keeps the answer with the device off | $20–25 |
| Pi Zero W "Sugar" / LiPo HAT + 1200 mAh battery | pocket power, ~4–6 h | $15–20 |
| case (3D print, STL of your choice) or Pi Zero case | housing | $0–10 |

Any computer that runs Node 22 works identically — the runtime is
platform-agnostic; the Pi is just the smallest honest one.

## Assembly (30–60 min)

1. Flash the SD: `device/flash.sh /dev/diskN --yes` (writes Pi OS Lite
   headless + stages the repo + install script). The script refuses to touch
   your boot disk and needs the explicit `--yes`.
2. Attach the display HAT to the Pi's GPIO; insert the SD; power on.
3. SSH in (`rarext@<ip>`, credentials in `userconf.txt` on the boot volume)
   and run `sudo bash /boot/rarext/install.sh` — installs Node, stages
   `/opt/rarext`, runs the boot verification, enables `rarext-pocket.service`.
4. Open `http://<device-ip>:8080` — the same offline page, served from the
   device. The attestation is at `/attestation.json`.

Display (optional kiosk): the browser on the Pi can open the page fullscreen
(`chromium --kiosk http://localhost:8080`); the e-ink route renders the
attestation + last certified answer via the device's own API.

## Verification, from cold

Anyone with the device (or just its SD) can recompute everything:

```
node device/serve.mjs --selftest        # pin + 14/14 + attestation
curl :8080/attestation.json            # digests, boot time, self-test
shasum -a 256 /opt/rarext/web/rarext-entangled-chi48.gguf
```

The published pin lives in `apps/web/public/entangled.js` and is enforced by
the loader — the device cannot run different weights and still pass.

## Honest scope

The device runs the same 2.1M-param model as the page: published suite
**110/200** neural-alone; the composed gate → exact primitive → verifier layer
certifies the whole supported grammar (`docs/AI-NEXT-ARCHITECTURE.md`,
"The two layers"). The pocket form factor adds hardware, battery, and a
screen — it does not add parameters. Depth strengthening (16/22 rows) and any
window growth remain the GPU campaign (`tools/entangle/colab-gpu-ctx512.ipynb`).
