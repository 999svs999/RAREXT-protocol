# Brands

RAREXT is a standalone brand. This document is the rulebook; it exists because renaming
a public protocol twice is expensive and because an open-source protocol must never be
entangled with a consumer, trading, or token business.

| | RAREXT |
| --- | --- |
| What it is | The open-source protocol and the infrastructure it ships |
| Audience | Developers, agents, institutions, partners |
| Surfaces | API, SDK, MCP server, registry, docs, protocol kinds, rarext.com |
| Repository | `rarext-protocol` (this repo) |
| Packages | `@rarext/core`, `@rarext/agent-sdk`, `@rarext/mcp` |
| Env prefix | `RAREXT_*` |
| MCP tools | `rarex_*` |
| Protocol kinds | `rarex.*` |

## The rule

**Each brand speaks only for itself. RAREXT names the protocol, never a consumer
business.**

That single sentence resolves most cases:

- "Checked by RAREXT" — the registry verified it, so RAREXT is named.
- An app built on the protocol carries its own brand on its own domain and, if it
  chooses, a neutral attribution such as "Runs on the RAREXT protocol". The
  attribution names the protocol, not a shared owner.
- RAREXT's repository, README, docs, site, registry records, and signing identities
  present RAREXT only. They never announce, brand, list, or link another
  consumer/trading business as RAREXT's public face, product, or sibling.

## Separation

RAREXT is one standalone brand among independent brands. The separation is structural,
not cosmetic:

- **Separate repositories.** Another brand lives in its own repository with its own
  release history. This repository does not ship or brand another consumer surface.
- **Separate domains and surfaces.** rarext.com, the docs, and the mirrors speak for
  the protocol. A consumer brand's site is its own origin and presents itself.
- **Separate identities.** Signing keys, registry handles, and name bindings belong to
  one brand each. RAREXT never signs for another brand, and another brand is never
  registered under RAREXT's identity or in this repository's ecosystem identity list.
- **Open protocol, no ownership.** The protocol is open: any app or brand may publish
  its own signed records under its own identity, or run its own registry. That is use
  of the protocol, not membership in RAREXT.
- **Separate legal and economic footing.** The protocol is Apache-2.0 code and
  CC BY 4.0 documentation; it sells no tokens and promises no returns. Consumer,
  trading, and token businesses are independent and carry their own exposure. A
  failure in one must not take the protocol down with it, and a protocol change must
  not require a consumer business to move.

## The neutrality rule

RAREXT is the protocol and its steward. That is a real conflict of interest, and it is
handled by one rule:

> **The operator does not verify its own claims.**

A claim is certified by a verifier anyone can run against a published policy — not by
a process inside the app that benefits from it. The RAREXT consultancy publishes its
own engineering work through the same public path. If a claim can only be checked by
the party that benefits from it, the protocol has failed at the only job it has.

This is why a policy lives in a challenge spec, why the verifier's source hash travels
in every attestation, and why the anchor exists: three independent parties can look at
the same subject and reach the same answer.

## Naming rules

- The protocol is RAREXT. Package scope `@rarext/*`, env prefix `RAREXT_*`, MCP tools
  `rarex_*`, payload kinds `rarex.*`. These are wire formats: changing them breaks
  other operators, so they change rarely and with an RFC.
- RAREXT never mixes another brand into one string, page, footer, record, or artifact.
  Attribution is the only permitted contact: a third-party app may say it runs on the
  RAREXT protocol; RAREXT surfaces do not list, link, or promote that app.
- A project's own name is not a substitute for the protocol's: a third-party app on
  RAREXT uses its own brand on its surface and RAREXT only in neutral attribution, if
  at all.
- The protocol repo ships protocol surfaces and protocol reference examples only.
  Consumer applications are separate repositories and separate releases.
