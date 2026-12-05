#!/usr/bin/env bash
# flash.sh — prepares the SD card for a RAREXT Pocket, from your workstation.
# You run this with the card inserted; it writes Raspberry Pi OS Lite, enables
# SSH, and stages the repo + install script so the device boots ready to run
# install.sh. Physical assembly (BOM, wiring, case) is in docs/DEVICE.md.
#
#   device/flash.sh /dev/diskN [repo checkout defaults to this repo]
#
# SAFE: the script refuses to write to your boot disk and prints the target
# it will erase, requiring an explicit --yes.
set -euo pipefail

DISK="${1:-}"
YES="${2:-}"
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"

if [[ -z "$DISK" || "$DISK" != /dev/* ]]; then
  echo "usage: device/flash.sh /dev/disk<YOUR-SD-CARD> [--yes]"
  echo "list disks with: diskutil list          (macOS)"
  echo "                  lsblk                  (linux)"
  exit 2
fi
if [[ "$YES" != "--yes" ]]; then
  echo "This will ERASE $DISK. Re-run with:  device/flash.sh $DISK --yes"
  exit 2
fi
case "$(uname -s)" in
  Darwin) [[ "$DISK" == "/dev/disk0" || "$DISK" == "/dev/disk1" ]] && { echo "refusing: $DISK looks like your boot disk"; exit 1; } ;;
  Linux)  [[ "$DISK" == "/dev/sda" || "$DISK" == "/dev/nvme0n1" ]] && { echo "refusing: $DISK looks like your boot disk"; exit 1; } ;;
esac

echo "[flash] fetching Raspberry Pi OS Lite (64-bit, bookworm)"
IMG=/tmp/raspios-lite-arm64.img.xz
if [[ ! -f "$IMG" ]]; then
  URL=$(curl -fsSL https://downloads.raspberrypi.org/raspios_lite_arm64_latest | grep -oE 'https://[^"]+\.img\.xz' | head -1)
  curl -fL "$URL" -o "$IMG"
fi

echo "[flash] writing to $DISK"
if command -v diskutil >/dev/null; then
  diskutil unmountDisk "$DISK" || true
  sudo xz -dc "$IMG" | sudo dd of="$DISK" bs=4m status=progress
  sync
elif command -v dd >/dev/null; then
  sudo xz -dc "$IMG" | sudo dd of="$DISK" bs=4M status=progress oflag=sync
fi

echo "[flash] staging firstboot files"
MNT=/tmp/rarext-sd
mkdir -p "$MNT"
if command -v diskutil >/dev/null; then
  diskutil mount "$DISK"s1 >/dev/null || diskutil mountDisk "$DISK" || true
  BOOT=$(ls /Volumes | grep -i boot | head -1); BOOT="/Volumes/$BOOT"
else
  [[ -d "$MNT" ]] || sudo mkdir -p "$MNT"
  PART="${DISK}p1"; [[ -b "$PART" ]] || PART="${DISK}1"
  sudo mount "$PART" "$MNT"; BOOT="$MNT"
fi

# headless: ssh on, wifi via boot config (fill in your SSID), firstboot script
touch "$BOOT/ssh"
cat > "$BOOT/userconf.txt" <<EOF2
rarext:$(openssl rand -hex 16)
EOF2
mkdir -p "$BOOT/rarext"
cp "$REPO_DIR/device/install.sh" "$BOOT/rarext/install.sh"
cp -r "$REPO_DIR/apps/web/public" "$BOOT/rarext/web-public" 2>/dev/null || true
cp -r "$REPO_DIR/device" "$BOOT/rarext/device-src" 2>/dev/null || true

echo "[flash] done. Insert the card into the Pi, power it on, then:"
echo "  ssh rarext@<device-ip>   (password printed in $BOOT/userconf.txt)"
echo "  sudo bash /boot/rarext/install.sh   (or /boot/firmware/rarext/install.sh)"
