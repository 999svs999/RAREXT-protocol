#!/usr/bin/env bash
# install.sh — runs ON the pocket device at first boot (Raspberry Pi OS).
# It needs NO repo checkout: everything it stages was written to the boot
# partition by flash.sh ($BOOT/rarext/{web-public,device-src,install.sh}).
# Installs Node, stages /opt/rarext, runs the boot verification, enables the
# service. Idempotent.
set -euo pipefail

# Where flash.sh staged the payload: try both known boot mounts.
SRC=""
for cand in /boot/firmware/rarext /boot/rarext; do
  [[ -d "$cand" ]] && SRC="$cand" && break
done
[[ -n "$SRC" ]] || { echo "no staged payload found (expected /boot/firmware/rarext or /boot/rarext)"; exit 2; }
echo "[rarext-pocket] payload: $SRC"

STAGE=/opt/rarext

echo "[rarext-pocket] installing node (arm64)"
if ! command -v node >/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node --version

echo "[rarext-pocket] staging $SRC -> $STAGE"
sudo mkdir -p "$STAGE/web" "$STAGE/device"
sudo cp "$SRC/web-public/entangled.js" "$STAGE/web/"
sudo cp "$SRC/web-public/entangled-engine.js" "$STAGE/web/"
sudo cp "$SRC/web-public/rarext-entangled-chi48.gguf" "$STAGE/web/"
sudo cp "$SRC/web-public/styles.css" "$STAGE/web/"
sudo cp "$SRC/web-public/favicon.svg" "$STAGE/web/"
sudo cp "$SRC/web-public/manifest.webmanifest" "$STAGE/web/"
sudo cp "$SRC/web-public/sw.js" "$STAGE/web/"
sudo cp "$SRC/web-public/icon-192.png" "$STAGE/web/"
sudo cp "$SRC/web-public/icon-512.png" "$STAGE/web/"
# the future frame travels with the device: the receipt and the page that
# renders it, so the pocket can show (and re-measure) the frame offline
sudo cp "$SRC/web-public/future.html" "$STAGE/web/" 2>/dev/null || true
sudo cp "$SRC/web-public/future-frame-measure.js" "$STAGE/web/" 2>/dev/null || true
sudo cp "$SRC/web-public/future-frame.json" "$STAGE/web/" 2>/dev/null || true
sudo cp "$SRC/device-src/serve.mjs" "$STAGE/device/serve.mjs"
sudo cp "$SRC/device-src/rarext-pocket.service" "$STAGE/device/rarext-pocket.service" 2>/dev/null \
  || sudo cp "$SRC/device-src/device/rarext-pocket.service" "$STAGE/device/" 2>/dev/null || true

echo "[rarext-pocket] boot verification on-device (digest pin + 14-skill self-test)"
sudo node "$STAGE/device/serve.mjs" --selftest --name rarext-pocket

echo "[rarext-pocket] enabling the boot service"
sudo cp "$STAGE/device/rarext-pocket.service" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now rarext-pocket.service
sleep 2
sudo systemctl is-active rarext-pocket.service

IP=$(hostname -I | awk '{print $1}')
echo "[rarext-pocket] DONE — open http://${IP}:8080"
echo "[rarext-pocket] acceptance: curl -s http://${IP}:8080/attestation.json"
