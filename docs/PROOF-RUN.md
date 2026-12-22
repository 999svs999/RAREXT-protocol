# Proof Run

`rarext.com/play/` — a daily game whose rounds are real verification steps against
the live registry. There is no backend and no account: the page fetches
`proofs.json`, hashes with WebCrypto, and stores progress in `localStorage`.

## Why it exists

The site's claim is "don't trust the model, check it". Proof Run makes a visitor
perform that check: fold a leaf up its inclusion path, notice a swapped sibling,
and watch the recomputed root miss — then match once the real sibling is
restored. A game that faked its arithmetic would contradict the product, so the
game ships the same Merkle code the protocol uses (`packages/core/src/merkle.ts`,
mirrored in `site/play/proof-run-core.mjs`) and is tested against the real
bundle root.

## The three round types

| Type | What the player does | What is real |
| --- | --- | --- |
| Path | Six sibling hashes, one swapped; pick it | Folding the shown path misses the anchored root; folding the real path lands on it |
| Leaf | Name the publication a leaf belongs to | Leaves come from `bundle.manifest.publications` |
| Root | Pick the honest root of four leaves | The browser computes the pair-wise SHA-256; decoys differ by one character |

## Data

`site/play/proofs.json` is generated — never hand-edited:

```bash
npm run build:proof-run
```

It reads `site/registry/bundle.json`, recomputes the Merkle root, and refuses to
write if the result disagrees with `manifest.root`. The output carries, per
publication: `id`, `title`, `app`, `claimKind`, `createdAt`, `leaf`, `index`,
and the inclusion `path`. It also carries the real counts the page displays
(publications, anchors, challenges, apps).

`tools/proof-run/test/proof-run.test.mjs` re-derives the root from the leaves and
the paths, so CI fails if the game's copy drifts from the published registry.

## Scoring

- Six rounds a day, seeded by `sha256(UTC date | anchored root | version)` — the
  same course for every player, changing at 00:00 UTC.
- 100 points per correct check, up to 20 for speed, +200 for a clean run.
- One **scored** run per day. Re-running the course is allowed and adds nothing;
  the result panel says so.
- Ranks: Observer → Verifier → Auditor → Attester → Sentinel → Notary.
- Eight achievements, unlocked once and kept.
- A run receipt (`PRF-YYMMDD-score-checksum`) is a checksum over date, score and
  the anchored root. The page says plainly that it is not a signature.

## Verifying it

```bash
node --test tools/proof-run/test/proof-run.test.mjs
node tools/proof-run/e2e.mjs http://127.0.0.1:8099/play/ shot.png   # real Chrome
```

The e2e script starts a run, answers every round with the course the same module
computes for today, and asserts the XP, streak, receipt and the refusal of a
second scored run.
