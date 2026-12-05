#!/usr/bin/env bash
# install.sh — runs ON the pocket device (Raspberry Pi OS, first boot).
# Installs Node, stages /opt/rarext from the repo checkout on the SD card,
# and enables the boot service. Idempotent.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/opt/rarext

echo "[rarext-pocket] installing node"
if ! command -v node >/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node --version

echo "[rarext-pocket] staging $REPO_DIR -> $STAGE"
sudo mkdir -p "$STAGE"
sudo rsync -a --delete \
  "$REPO_DIR/apps/web/public/entangled.js" \
  "$REPO_DIR/apps/web/public/entangled-engine.js" \
  "$REPO_DIR/apps/web/public/rarext-entangled-chi48.gguf" \
  "$REPO_DIR/apps/web/public/styles.css" \
  "$REPO_DIR/apps/web/public/favicon.svg" \
  "$REPO_DIR/apps/web/public/manifest.webmanifest" \
  "$REPO_DIR/apps/web/public/sw.js" \
  "$REPO_DIR/apps/web/public/icon-192.png" \
  "$REPO_DIR/apps/web/public/icon-512.png" \
  "$STAGE/web/" 2>/dev/null || {
    sudo mkdir -p "$STAGE/web"
    for f in entangled.js entangled-engine.js rarext-entangled-chi48.gguf styles.css favicon.svg manifest.webmanifest sw.js icon-192.png icon-512.png; do
      sudo cp "$REPO_DIR/apps/web/public/$f" "$STAGE/web/$f"
    done
  }
sudo mkdir -p "$STAGE/device"
sudo cp "$REPO_DIR/device/serve.mjs" "$STAGE/device/serve.mjs"
sudo cp "$REPO_DIR/device/rarext-pocket.service" "$STAGE/device/"

echo "[rarext-pocket] first-boot verification (digest + 14-skill self-test)"
sudo node "$STAGE/device/serve.mjs" --selftest --name rarext-pocket

echo "[rarext-pocket] enabling the boot service"
sudo cp "$STAGE/device/rarext-pocket.service" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now rarext-pocket.service
sudo systemctl status rarext-pocket.service --no-pager || true

echo "[rarext-pocket] done — http://$(hostname -I | awk '{print $1}'):8080"
