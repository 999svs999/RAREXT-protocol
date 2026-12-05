#!/usr/bin/env bash
# verify-remote.sh — the physical-device acceptance test, one command.
#
#   device/verify-remote.sh <device-ip-or-host> [port]
#
# Checks, over the wire, that a REAL pocket device is running the published
# model. Produces the evidence that the physical-device goal is met:
#   1. /attestation.json exists, names the device, and its weights.sha256
#      equals the published pin 6867538d…;
#   2. attestation selfTest is 14/14 and context is 512;
#   3. the weights bytes served by the device hash to the same pin;
#   4. the offline page serves (HTTP 200);
#   5. the certified answer path answers exactly and abstains
#      out-of-grammar.
# Exit 0 only if every check passes.
set -euo pipefail

HOST="${1:-}"
PORT="${2:-8080}"
PIN="6867538db452539ecefa8a14d8da651b18ed8f61099b91cb6db0831d719964b6"
[[ -n "$HOST" ]] || { echo "usage: device/verify-remote.sh <device-ip> [port]"; exit 2; }
BASE="http://$HOST:$PORT"
fail(){ echo "FAIL: $*"; exit 1; }

echo "[accept $BASE]"

A=$(curl -fsS --max-time 10 "$BASE/attestation.json") || fail "no attestation at $BASE/attestation.json — is the device up?"
echo "$A" | grep -q '"kind": "rarext.device-attestation.v1"' || fail "attestation kind mismatch"
SHA=$(echo "$A" | grep -oE '"sha256": "[0-9a-f]{64}"' | head -1 | grep -oE '[0-9a-f]{64}')
[[ "$SHA" == "$PIN" ]] || fail "attestation weights digest $SHA != published pin"
SELF=$(echo "$A" | grep -oE '"selfTest": "[^"]+"' | cut -d'"' -f4)
[[ "$SELF" == "14/14" ]] || fail "selfTest is '$SELF', want 14/14"
CTX=$(echo "$A" | grep -oE '"context": [0-9]+' | grep -oE '[0-9]+')
[[ "$CTX" == "512" ]] || fail "context is $CTX, want 512"
echo "  [ok] attestation weights: ${SHA:0:16}…"
echo "  [ok] selfTest $SELF · context $CTX · device $(echo "$A" | grep -oE '"device": "[^"]+"' | cut -d'"' -f4)"

curl -fsS --max-time 30 "$BASE/rarext-entangled-chi48.gguf" | shasum -a 256 | grep -q "$PIN" \
  || fail "served weights bytes do not hash to the pin"
echo "  [ok] served weights bytes hash to the pin (over the wire)"

CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$BASE/")
[[ "$CODE" == "200" ]] || fail "page returned HTTP $CODE"
echo "  [ok] offline page serves (HTTP 200)"

ANS=$(curl -fsS --max-time 30 "$BASE/answer?rows=-tee%7C%2442%0A-cap%7C%24100&q=which%20is%20cheapest%3F")
echo "$ANS" | grep -q '"certified": true' || fail "certified path did not certify: $ANS"
echo "$ANS" | grep -q 'The price is \$42 delivered.' || fail "certified answer wrong: $ANS"
echo "  [ok] certified answer exact: The price is \$42 delivered."

OOD=$(curl -fsS --max-time 30 "$BASE/answer?rows=-tee%7C%2442&q=what%20is%20the%20weather%20in%20paris%3F")
echo "$OOD" | grep -q '"certified": false' || fail "out-of-grammar did not abstain: $OOD"
echo "  [ok] out-of-grammar abstains (certified: false)"

echo "PASS — $HOST is a RAREXT Pocket running the published model (6867538d…, ctx 512, selfTest 14/14)."
