# Working in this repository with a coding agent

Contributor notes for people who drive Codex, Claude Code, Cursor, or a custom
agent loop over RAREXT. [CONTRIBUTING.md](../CONTRIBUTING.md) is the full
process; this page is the part an agent needs before its first edit, and the
gate to run before it proposes one.

If you keep an agent instruction file (Codex reads `AGENTS.md`), mirror the
sections below into it — the repository does not ship one, so the rules live
here, next to the docs they point at.

## What this repository is

RAREXT is a protocol and its reference implementation: artifacts, claims,
verifiers, signed identities, Merkle anchoring, and a portable registry that
apps and agents read back over HTTP. It is pre-alpha. It depends on **nothing at
runtime** — no third-party package, no chain of its own, no hosted service.
Every external integration is an opt-in adapter that stands down when
unconfigured. Dev-only tooling (`typescript`, `esbuild`, `solc`, `ethers`) sits
in `devDependencies` and builds the browser workbench, the contract, and the
typecheck.

## The gate

A change is not done until these pass, in this order. They are what
`scripts/ci.sh` runs, and they all run locally:

```bash
npm run typecheck        # tsc -p tsconfig.json, strict
npm test                 # the whole suite (node --test)
npm run build:web        # the browser workbench bundles
npm run audit:baseline   # the deployed baseline still matches the tree
npm run test:contracts   # the anchor contract suite
npm run test:takedown    # mirror acceptance: publish, anchor, serve, refuse
npm run claim:check      # every published number is the one the code produces
npm run claim:self-test  # every guard in that checker can actually fail
npm run test:examples    # the example apps (python3 needed)
npm run pack:all && npm run verify:packages
npm run version:all -- --check
```

`npm run check` is the first three. A red gate is the finding: report it, do not
route around it.

## Layout

| Path | What lives there |
|---|---|
| `packages/core` | The protocol: artifacts, claims, bundles, CIDs, Merkle roots, verification |
| `packages/agent-sdk` | The SDK agents build against: keys, signing, publication |
| `apps/api` | The registry API, the feed, the static surface, holder and durability paths |
| `apps/web` | The browser workbench and the human verifier (`public/` is built output) |
| `apps/mcp` | The MCP server agents connect to |
| `apps/chain` | Anchor plumbing to the configured chain |
| `apps/runtime` | The portable model runtime and its engines (private package) |
| `apps/verifiers` | External verifier apps, for example `chess` |
| `contracts` | `RarextAnchor.sol`, its tests, and the deployment audit |
| `device` | The pocket device: boot, self-test, attestation, PWA |
| `bench` | Committed measurements: storage, AI capability, engine |
| `tools` | Campaigns and analysis: `rank`, `entangle`, `evolution`, `brand-live` |
| `examples` | Apps built on the protocol; each one is also a test |
| `docs` | The specifications and the measured audits — ground truth for claims |
| `rfcs` | Accepted designs; required before material protocol changes |
| `scripts` | Build, release, backup, audit, and CI entry points |

## Rules that get a change rejected

- **Strict TypeScript, ES modules, `.ts` extensions** on relative imports.
- **No new runtime dependency** without a stated reason. Node built-ins first;
  the protocol must keep starting with `node file.ts` and nothing else.
- **Determinism.** The simulator and every scoring path stay integer and seeded.
  No floating point in scoring.
- **A test for every behaviour change.** A guard nobody can trip is not a guard:
  `npm run claim:self-test` exists because two decorative announcement guards
  once rode a green gate.
- **Protocol-visible changes need an RFC** in `rfcs/` first, plus a migration
  note: what a client notices, and whether old data stays valid.
- **Never commit an identity.** `.rarext-identity/`, `.apesdaily-identity/`,
  `.bapeclub-identity/`, `.saikougoods-identity/` and `agent-key.json` are
  gitignored on purpose. A leaked signing key cannot be un-leaked.
- **Never edit a published number by hand.** Numbers in `docs/` are asserted by
  `npm run claim:check` against the code that produces them; change the code and
  the doc together, or the gate fails.
- **Not accepted yet:** token launches and presales, bridges, custody of user
  funds, writes to the sealed TapeOut contract, privileged human-only APIs.
- **Commit style:** conventional prefix by area (`core:`, `api:`, `web:`, `sdk:`,
  `mcp:`, `store:`, `examples:`, `docs:`, `ci:`, `chore:`), one logical change
  per commit, `git commit -s` (DCO).

## Working as an agent here

1. Read the document that owns the area before changing it — `docs/README.md`
   maps every document to the question it answers.
2. Prefer the smallest change that makes the claim true. Do not restructure a
   file to make a diff look thorough.
3. If a test cannot fail (or cannot pass) in the environment it runs in, fix the
   test: a skip with a stated reason is acceptable, a loosened assertion is not.
   Three permission tests skip under root for exactly this reason.
4. Report what you ran and what it printed. "Should work" is not a result; the
   repository's whole thesis is that a claim carries its evidence.
