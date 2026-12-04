"""Widen a GGUF's declared context window without touching any tensor byte.

A GGUF stores `qwen2.context_length` as a uint32 metadata value. This model
uses RoPE with no learned position table, so the declared context is metadata,
not weights: positions below the old limit are bit-identical, and positions
above it are extrapolation. That makes a metadata-only extension a real,
checkable change — and one whose long-range accuracy must be measured, not
assumed.

The tool finds the key, verifies the GGUF string length / uint32 type / old
value, rewrites only those four value bytes, and proves the diff is exactly
four bytes before writing.

    python tools/entangle/widen_ctx.py \
        --in apps/web/public/rarext-entangled-chi48.gguf \
        --out /tmp/ctx-meta-512/rarext-entangled-chi48.gguf --ctx 512

    node tools/entangle/measure_candidate.mjs \
        --candidate /tmp/ctx-meta-512/rarext-entangled-chi48.gguf \
        --out /tmp/ctx-meta-512/neural.json
"""
import argparse
import hashlib
from pathlib import Path

KEY = b"qwen2.context_length"
GGUF_UINT32 = 4


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", dest="dst", required=True)
    ap.add_argument("--ctx", type=int, required=True)
    a = ap.parse_args()

    src = Path(a.src)
    data = bytearray(src.read_bytes())
    hits = []
    start = 0
    while True:
        i = data.find(KEY, start)
        if i < 0:
            break
        hits.append(i)
        start = i + 1
    if len(hits) != 1:
        raise SystemExit(f"expected exactly one {KEY!r}, found {len(hits)}")
    i = hits[0]
    n = int.from_bytes(data[i - 8:i], "little")
    if n != len(KEY):
        raise SystemExit(f"string length prefix is {n}, expected {len(KEY)}")
    typ = int.from_bytes(data[i + len(KEY):i + len(KEY) + 4], "little")
    if typ != GGUF_UINT32:
        raise SystemExit(f"value type is {typ}, expected uint32 ({GGUF_UINT32})")
    vs = i + len(KEY) + 4
    old = int.from_bytes(data[vs:vs + 4], "little")
    if old == a.ctx:
        raise SystemExit(f"already at context {a.ctx}")

    old_bytes = src.read_bytes()
    data[vs:vs + 4] = int(a.ctx).to_bytes(4, "little")
    outside = sum(1 for j, (x, y) in enumerate(zip(data, old_bytes))
                  if x != y and not (vs <= j < vs + 4))
    changed = sum(1 for j in range(vs, vs + 4) if data[j] != old_bytes[j])
    if outside:
        raise SystemExit(f"refusing to write: {outside} byte(s) changed outside the value field")

    dst = Path(a.dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(bytes(data))

    new = int.from_bytes(data[vs:vs + 4], "little")
    print(f"context {old} → {new} ({changed} of 4 value bytes; "
          f"{len(data):,} total bytes, 0 changed outside the field)")
    print(f"in  {src}  sha256 {hashlib.sha256(src.read_bytes()).hexdigest()}")
    print(f"out {dst}  sha256 {hashlib.sha256(dst.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    main()
