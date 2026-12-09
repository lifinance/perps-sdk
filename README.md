<div align="center">

[![license](https://img.shields.io/github/license/lifinance/perps-sdk)](/LICENSE)
[![npm latest package](https://img.shields.io/npm/v/@lifi/perps-sdk/latest.svg)](https://www.npmjs.com/package/@lifi/perps-sdk)
[![npm downloads](https://img.shields.io/npm/dm/@lifi/perps-sdk.svg)](https://www.npmjs.com/package/@lifi/perps-sdk)
[![Follow on Twitter](https://img.shields.io/twitter/follow/lifiprotocol.svg?label=follow+LI.FI)](https://twitter.com/lifiprotocol)

</div>

<h1 align="center">LI.FI Perps SDK</h1>

[**LI.FI Perps SDK**](https://public-perps-docs.mintlify.app/) is a TypeScript SDK for trading perpetuals across multiple DEXes through one unified interface. This repository is the pnpm + Changesets monorepo that builds and publishes it.

**Using the SDK?** Start with the [`@lifi/perps-sdk` package README](./packages/perps-sdk) for installation, quick start, and the WebSocket API, or read the [full documentation](https://public-perps-docs.mintlify.app/). The rest of this page is for working *on* the repository.

## Packages

Published packages live under [`packages/`](./packages). `@lifi/perps-types` sits at the base with zero dependencies; the core `@lifi/perps-sdk` depends on it; each provider plugin depends on the types directly and takes the core SDK as a peer dependency.

| Package | Install for | Description |
| --- | --- | --- |
| [`@lifi/perps-sdk`](./packages/perps-sdk/README.md) | every project | Core SDK — `PerpsClient`, service functions, `PerpsWsClient` WebSocket client |
| [`@lifi/perps-sdk-provider-extended`](./packages/perps-sdk-provider-extended/README.md) | Extended | Extended provider plugin |
| [`@lifi/perps-sdk-provider-hyperliquid`](./packages/perps-sdk-provider-hyperliquid/README.md) | Hyperliquid | Hyperliquid provider plugin |
| [`@lifi/perps-sdk-provider-lighter`](./packages/perps-sdk-provider-lighter/README.md) | Lighter | Lighter provider plugin |
| [`@lifi/perps-sdk-provider-ondo`](./packages/perps-sdk-provider-ondo/README.md) | Ondo | Ondo provider plugin |
| [`@lifi/perps-types`](./packages/perps-types/README.md) | (transitive) | Shared types; re-exported from `@lifi/perps-sdk` |

Each package has the `.` code entry point in its `exports` field. `@lifi/perps-sdk` also has the `./node` code entry point. It exports `LocalJSONFileAdapter`, a Node.js storage adapter that keeps values in a JSON file. `@lifi/perps-sdk-provider-hyperliquid` also has the `./utils` code entry point, which exports its utility helpers. Each `exports` field also lists `./package.json`, which gives package metadata and no code.

## Portfolio transfer history

`getPortfolioHistory()` returns optional `PortfolioHistoryPoint.netTransfers` values.
Each value is cumulative net capital in USD, relative to the first returned sample.
On a bounded read (`bounds`), the first returned sample is the `opening` sample when present.
An opening balance is never a transfer.
Positive values mean inflow. Reliable coverage starts at `'0'`.
An absent value means unavailable, not zero. Other history fields keep their existing meaning.
The `@lifi/perps-sdk` README § Portfolio history describes the bounded read.

- Lighter subtracts the first retained cumulative flow from each snapshot.
  Flow includes perps and spot inflow minus their outflow.
  The existing invalid-snapshot policy still applies.
- Ondo subtracts the first retained deposits-minus-withdrawals total.
  Invalid transfer totals omit only `netTransfers`.
  An invalid first baseline makes all transfer values unavailable.
- Hyperliquid reads raw ledger rows for the complete sample interval.
  Activity and portfolio reads share one raw ledger read and the existing capped-window paginator.
  Movements after the first sample and through each sample timestamp count once.
  Per-dex collateral accounts use the perps-only window.
  Unified and portfolio-margin accounts use the combined spot-and-perps window.

Hyperliquid classifies raw deltas, not display activity types:

| Delta | Capital treatment |
| --- | --- |
| `deposit`, `withdraw` | USDC enters or leaves the account. Separate fees do not add another movement. |
| `accountClassTransfer` | Spot-to-perps inflow or perps-to-spot outflow for perps-only history. Zero for combined history. |
| `internalTransfer`, `subAccountTransfer` | Count distinct addresses relative to the queried account. Same-address transfers remain inside the balances. |
| `send` | Compare sender, recipient, `sourceDex`, and `destinationDex` against the selected balances. |
| `spotTransfer` | Count distinct addresses for combined history only. |
| `vaultCreate`, `vaultDeposit` | Capital leaves the account for the separate vault address. A vault-side deposit lacks the depositor and has unavailable coverage. |
| `vaultWithdraw` | The user receives `netWithdrawnUsd`. The vault releases `requestedUsd`. A vault-to-itself movement contributes zero. |
| `cStakingTransfer` | Staking sits outside spot-and-perps balances. Combined history counts the spot leg for USDC. Perps-only history counts zero. |
| `borrowLend` | Lending sits outside spot-and-perps balances. Combined history counts the USDC spot principal and excludes recorded interest. Perps-only history counts zero. |
| Funding, liquidation, rewards, vault leader commissions, deployment gas, gossip priority gas, account activation gas, spot genesis | Income or expenses, not capital transfers. |

USDC amounts use venue USD units. Transfers of other tokens require the recorded `usdcValue`.
The SDK never uses current token prices for historical movements.
Staking and lending rows carry no `usdcValue`, so a non-USDC staking or lending movement makes coverage unavailable in combined history.
Unknown deltas, ambiguous scope, and missing or invalid valuation make that sample and all later cumulative values unavailable.
The SDK keeps account values and PnL. Ledger errors and cancellation still reject the read.
The paginator rejects a saturated single timestamp instead of returning partial coverage.

The field describes net movement between samples, not individual transactions.
Opposite movements can cancel between two samples.

## Development

pnpm workspace — Node `>=26.13.0` (the `engines` field of `package.json`), pnpm `12` (pinned via `packageManager`). CI reads the Node version from `.nvmrc`. From the repository root:

| Command | Does |
| --- | --- |
| `pnpm install` | Install workspace dependencies |
| `pnpm build` | Build every package (CJS + ESM + types) |
| `pnpm test` | Run all package tests (vitest) |
| `pnpm test:unit` | Unit tests only (`*.unit.spec.ts`) |
| `pnpm test:affected` | Tests that Vitest finds affected since the last run |
| `pnpm test:changed` | Unit tests that import a file changed since `origin/main` |
| `pnpm test:cov` | Tests with coverage |
| `pnpm check` | Biome lint/format check |
| `pnpm check:write` | Biome auto-fix |
| `pnpm check:write:unsafe` | Biome auto-fix, including unsafe fixes |
| `pnpm check:types` | TypeScript type checking across packages and `examples/` |
| `pnpm check:types:spec` | TypeScript type checking for `*.spec.ts` files (excluded from `check:types`) |
| `pnpm check:circular-deps` | Check production packages for import cycles with Fallow. Fallow does not report a cycle of only `import type` edges, because TypeScript erases those imports |
| `pnpm fallow:deps` | Check for new unused files, dependency issues, and unresolved imports |
| `pnpm exec fallow fix --dry-run` | Preview optional fixes, including changes to exports |
| `pnpm clean` | Delete the build output of every package |
| `pnpm clean:modules` | Delete every `node_modules` directory |

`pnpm build` for `@lifi/perps-sdk-provider-lighter` also generates the Go WASM runtime initializer, copies the WASM signer into `dist/`, and verifies the package assets. `pnpm build` for `@lifi/perps-sdk-provider-extended` copies the Stark WASM into `dist/` and verifies the package assets.

Each of these two packages has one more script, `test:consumers`, which checks the package against consumer bundlers. For example, run `pnpm --filter @lifi/perps-sdk-provider-lighter test:consumers`. The Extended package also has `sync:wasm`, which refreshes its Stark WASM file.

### Git hooks and CI

Husky runs three hooks after `pnpm install`:

| Hook | Runs |
| --- | --- |
| `pre-commit` | [`scripts/check-no-local-links.sh`](./scripts/check-no-local-links.sh), then `pnpm pre-commit` (`check`, `check:types`, `check:types:spec`, `check:circular-deps`, `fallow:deps`) |
| `commit-msg` | `commitlint` with the Conventional Commits config |
| `pre-push` | `pnpm test:changed`: `test:changed` in each package, one package at a time |

CI ([`.github/workflows/checks.yaml`](./.github/workflows/checks.yaml)) runs `check`, `build`, `check:types`, `check:types:spec`, `check:circular-deps`, `fallow:deps`, and the full `test` script of each package.

## Publishing

Releases are automated with [Changesets](https://github.com/changesets/changesets). You never edit versions or run `npm publish` by hand — you describe each change in a *changeset*, and CI ([`.github/workflows/publish.yaml`](./.github/workflows/publish.yaml)) versions and publishes from `main`.

### Every package change needs a changeset

After a change that affects a published package, add a changeset:

```bash
pnpm changeset
```

It asks which packages changed and the bump level for each, then writes a markdown file under `.changeset/`. Commit that file with your PR. A changeset records exactly two things:

| Field | Controls |
| --- | --- |
| package + `patch` / `minor` / `major` | the semver bump magnitude |
| summary | the changelog entry |

Choose the bump by consumer impact: `patch` for fixes, `minor` for backward-compatible additions, `major` for breaking changes.

A PR that touches no published code (CI, `examples/`, root config) needs no release — record that explicitly with an empty changeset so the intent is visible:

```bash
pnpm changeset --empty
```

### How a release happens

1. Merge your PR (with its changeset) to `main`.
2. CI opens or refreshes a **`chore: version packages`** PR that consumes all pending changesets, bumps versions, and updates changelogs.
3. Merge that PR → CI publishes the bumped packages to npm (OIDC trusted publishing) and creates GitHub releases.

### Release channels

The bump level never selects a channel — the channel is whole-repo state, not a per-changeset field.

| Channel | npm dist-tag | How |
| --- | --- | --- |
| Stable | `latest` | default; merge changesets as above |
| Preview | `preview` | label a PR `release-preview` → publishes a throwaway `0.0.0-preview-<sha>` for each package that has a changeset, then comments the install command on the PR. After a successful run, CI removes the label |
| Alpha / Beta | `alpha` / `beta` | enter pre-release mode (below) |

For a sustained pre-release line, enter pre mode on `main`:

```bash
pnpm changeset pre enter beta   # commit the generated .changeset/pre.json
# every release from main is now X.Y.Z-beta.N on the `beta` dist-tag
pnpm changeset pre exit         # commit the deletion to return to stable
```

While in pre mode, authors still write ordinary changesets — pre mode applies the `-beta.N` suffix to all of them. Consumers opt in with `npm i @lifi/perps-sdk@beta`.

## Examples

The [examples](./examples/README.md) show common SDK operations as standalone TypeScript snippets. The root `pnpm check:types` checks them against the workspace packages.

## Documentation

- [Full documentation](https://public-perps-docs.mintlify.app/)
- [API reference](https://public-perps-docs.mintlify.app/api-reference)
