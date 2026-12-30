<div align="center">

[![license](https://img.shields.io/github/license/lifinance/perps-sdk)](/LICENSE)
[![npm latest package](https://img.shields.io/npm/v/@lifi/perps-sdk/latest.svg)](https://www.npmjs.com/package/@lifi/perps-sdk)
[![npm downloads](https://img.shields.io/npm/dm/@lifi/perps-sdk.svg)](https://www.npmjs.com/package/@lifi/perps-sdk)
[![Follow on Twitter](https://img.shields.io/twitter/follow/lifiprotocol.svg?label=follow+LI.FI)](https://twitter.com/lifiprotocol)

</div>

<h1 align="center"><code>@lifi/perps-sdk</code></h1>

Core of the [LI.FI Perps SDK](https://public-perps-docs.mintlify.app/) — a TypeScript SDK for trading perpetuals across multiple DEXes through one unified interface.

- **Unified API** across perpetual DEXes (Extended, Hyperliquid, Lighter, Ondo).
- **Provider plugins** — each DEX ships as a separate package you register on the client.
- **Agent-based signing** — trades execute without per-order wallet popups (one-time wallet signature during setup).
- **Two layers** — low-level service functions and the high-level `PerpsClient`.
- **Streaming** — WebSocket subscriptions for prices, orderbook, and fills.
- **Fully typed** — all types exported, sourced from `@lifi/perps-types`.

## Installation

Install the core SDK plus the provider plugin(s) for the DEX(es) you target:

```bash
pnpm add @lifi/perps-sdk @lifi/perps-sdk-provider-hyperliquid @lifi/sdk viem@2.58.7
```

`viem` is a peer dependency of each SDK package. The host app supplies the
`viem` copy that the SDK uses. The peer dependency range is `2.57.11 || ^2.57.17`.
`@lifi/sdk` (`^4.12.1`) is an optional peer dependency of `@lifi/perps-sdk`.
The deposit planner reads LI.FI routes and tokens through it, and loads it on
the first `planDeposit()` call. Install it to plan a deposit. Other features do
not need it. `@lifi/sdk-provider-ethereum` (`^4.2.12`) is a second optional
peer dependency. The deposit runner executes LI.FI routes through it, and loads
it on the first `executeDeposit()` or `resumeDeposit()` call. Install both to
run a deposit. `@lifi/sdk-provider-ethereum` depends on one exact `@lifi/sdk`
version, for example `4.2.12` on `4.12.1` and `4.3.2` on `4.14.0`. Install
that same `@lifi/sdk` version, so that one copy of `@lifi/sdk` holds the
route execution state that `executeDeposit()` and `resumeDeposit()` read.

| Package | Install for |
| --- | --- |
| `@lifi/perps-sdk` | every project |
| [`@lifi/perps-sdk-provider-extended`](https://www.npmjs.com/package/@lifi/perps-sdk-provider-extended) | Extended |
| [`@lifi/perps-sdk-provider-hyperliquid`](https://www.npmjs.com/package/@lifi/perps-sdk-provider-hyperliquid) | Hyperliquid |
| [`@lifi/perps-sdk-provider-lighter`](https://www.npmjs.com/package/@lifi/perps-sdk-provider-lighter) | Lighter |
| [`@lifi/perps-sdk-provider-ondo`](https://www.npmjs.com/package/@lifi/perps-sdk-provider-ondo) | Ondo |

`apiKey` is optional. The default host `https://li.quest/v1/perps` accepts
anonymous requests. The `develop.li.quest` and `staging.li.quest` hosts require
a key. Get a key from the [LI.FI Partner Portal](https://portal.li.fi/); it
identifies your integration to the backend. `integrator` is optional too: the
SDK sends it as an assertion only when your `apiKey` is non-empty.

## Quick start

Create a client, register the providers you installed, and call the service functions:

```ts
import { createPerpsClient, getMarkets } from '@lifi/perps-sdk'
import { hyperliquidProvider } from '@lifi/perps-sdk-provider-hyperliquid'

const client = createPerpsClient({
  providers: [hyperliquidProvider()],
})

const { markets } = await getMarkets(client, { provider: 'hyperliquid' })
```

The [`hyperliquid/01-market-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/01-market-data.ts)
example reads the providers, the markets, an order book, candles, the funding
history, and a quote.

Pass your key when you have one, or when you target `develop.li.quest` or
`staging.li.quest`:

```ts
const client = createPerpsClient({
  apiKey: 'your-api-key',
  providers: [hyperliquidProvider()],
})
```

### Client options

`createPerpsClient()` returns a `PerpsSDKClient`. The service functions, for
example `getMarkets`, and `PerpsWsClient` take this client. `PerpsClient`
creates its own `PerpsSDKClient`, and its `client` property gives that client.
The two constructors accept different options:

| Option | `createPerpsClient()` | `new PerpsClient()` |
| --- | --- | --- |
| `integrator`, `apiKey`, `apiUrl`, `providers` | Yes | Yes |
| `userWallet` | Yes | No. Call `setUserWallet()`. |
| `retry`, `fetch`, `requestInterceptor` | Yes | No |
| `switchChain` | No | Yes. You can also call `setSwitchChain()`. |
| `storage` | No | Yes. Holds a deposit run that is not complete. Defaults to `localStorageAdapter`. |

## Reference registry caching

Asset and market registries are scoped to each SDK client and provider. In Node,
the default HTTP transport reuses the indexed snapshot while the response's
explicit `Cache-Control: max-age` remains fresh. `Age`, `Date`, and request
duration reduce the remaining lifetime; cache hits never extend it. Backend URL
and SDK credential changes invalidate reuse.

Missing or invalid freshness metadata, `no-store`, `no-cache`, and `Vary: *`
cause another HTTP request. There is no guessed TTL or stale-on-error fallback:
an expired refresh failure rejects `sync()`, leaving the last successful snapshot
available only for existing index lookups. Concurrent requests with the same
identity share a refresh.

Browsers continue to use their native HTTP cache. A `requestInterceptor` or
custom `fetch` can change credentials, headers, or cache policy on every call,
so either disables registry-level reuse and request coalescing. Such hooks still
run on every `sync()`. This cache applies only to reference registries, not account,
price, or authenticated trading responses.

## Platform notices

`getMeta(client)` returns the API `version` and the `notices` that the backend
serves. The scope of a `Notice` comes from `providerKeys`:

- A notice without `providerKeys` is global. It applies to all users.
- A notice with `providerKeys` applies only to the listed providers. An
  imported provider notice always lists one or more providers.

All `Notice` times are Unix epoch milliseconds. The visibility interval is
`[validFrom, validTo)`: it includes `validFrom` and excludes `validTo`. An
absent bound has no limit. The visibility bounds do not describe a maintenance
window. `startsAt`, `endsAt`, and `resolvedAt` describe the event. An absent
`endsAt` means that the end is not known, and a scheduled `endsAt` does not
prove recovery.

`id` identifies a notice across polls. `revision` is an opaque value that
changes when the user-facing content changes. `lastCheckedAt` is the last
successful observation of the source, not the last poll attempt.

The SDK returns the notices as the backend serves them. It does not filter
them by visibility, scope, or acknowledgement. The caller does that work.

## Market filters

`getMarkets`, `getMarketsContext`, and `getFundingAverages` accept an optional
`marketIds` list of opaque `Market.id` values. The value of this filter
controls the result:

- An omitted `marketIds` selects all markets of the provider.
- A non-empty list selects only the listed markets. The SDK sends the
  identifiers as one comma-separated `marketIds` query parameter.
- An empty list returns an empty result: `{ markets: [] }`, `{ prices: [] }`,
  or `{ averages: [] }`. The SDK sends no request. An empty list never
  selects all markets.

`getMarkets` also removes delisted markets from its result. Thus, an omitted
`marketIds` gives all active markets of the provider.

The SDK does not validate `provider` itself. The backend validates it. Thus,
an empty list with an unknown `provider` returns an empty result, not an error.

## Funding averages and history

`getFundingAverages(client, { provider, marketIds? })` returns the settled
funding averages of each market for the windows `8h`, `24h`, `3d`, and `7d`.
`getFundingHistory(client, { provider, marketId, range })` returns the
settled funding history of one market, oldest point first. Pick `range` from
`Provider.fundingHistoryRanges`.

- Each rate is a signed fraction for one hour, the unit of
  `MarketContext.funding.rate`. A positive rate means that the long pays.
- A window with no settled rate has no key in `rate`. The rate is absent,
  not `null` and not zero. A measured zero rate is a decimal string, for
  example `'0'`. Code that reads a window rate must handle `undefined`.
- An average does not include the open hour. The live rate of the open hour
  stays in `MarketContext.funding`.
- `coveredFrom` is the first settled funding. A window that starts before it
  covers only the time from `coveredFrom`.
- The backend returns no point for a bucket with no settled rate, so the
  history can have gaps.

The backend calculates all values. The SDK returns them unchanged and keeps
no cache. The HTTP cache follows the backend `Cache-Control` header.

`annualizeFundingRate(rate, ratePeriodSeconds)` gives the simple APR of a
rate as a signed fraction: `rate × (365 × 24 × 60 × 60 ÷ ratePeriodSeconds)`.
It does not compound. Use `Provider.rules.funding.ratePeriodSeconds` for the
live rate and for the settled rates, because they have the same unit.

The [`hyperliquid/01-market-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/01-market-data.ts)
example reads the funding history of one market.

## Portfolio history

`getPortfolioHistory(client, { provider, address, range, bounds? })` returns
the account value, the cumulative PnL, and the cumulative net transfers of
one venue account, oldest point first. `range` is a venue preset: `24h`,
`7d`, `30d`, or `all`. Each venue starts its preset at its own first sample,
so two venues can answer the same preset with different first timestamps.
A request without `bounds` keeps this preset read.

`bounds` is an opt-in `PortfolioHistoryBounds`: an inclusive `start` and
`end` in Unix milliseconds, with `start` at or before `end`. The client
throws `PerpsError(ValidationError)` for other values. `range` still selects
the preset or the sample resolution. A bounded response has this contract:

- `opening` is the latest valid sample at or before `start`. It is absent
  when the venue has no such sample. An absent `opening` never means a zero
  balance: the caller must not infer a balance from a missing sample.
- `points` holds only the valid samples after `start` through `end`. A
  sample at `start` is the `opening`, not a point. A sample after `end` is
  never a point.
- `pnl` and `netTransfers` are relative to the first returned sample: the
  `opening` when present, else the first point. That sample carries `'0'`
  for both. An opening balance is never a transfer.
- `netTransfers` keeps its unavailable semantics: when the first returned
  sample has no value, no sample has one.
- `totalPnl` is the `pnl` of the last point, or absent without points.
- `volume` keeps each venue's own span, described below.

Each venue reads its samples in its own way:

- Lighter and Lighter RH keep the resolution of `range` and read
  `/api/v1/pnl` from one bucket before `start` through `end`. The standard
  finite ranges ask for one more bucket (`count_back` plus one). `all` keeps
  its 1000 daily buckets. Lighter documents `count_back` as a sizing hint,
  so bounds wider than `range` are not cut. `volume` spans the retained
  samples. Lighter anchors its last fetched snapshot to the current account
  value, so an `end` in the past shifts every account value by the change
  since then.
- Hyperliquid reads its presets from one `portfolio` request and keeps the
  account scope: perps-only presets for a per-dex collateral account, and
  combined presets for a unified or portfolio-margin account. When the
  native preset has no sample at or before `start`, the read takes the
  samples of the narrowest wider preset of the same scope that has one.
  Without such a preset, the read returns the native samples without an
  `opening`. A wider preset the SDK cannot join is skipped with a warning.
  The ledger read starts at the first returned sample. `volume` stays the
  native preset total.
- Ondo reads the native `/v1/portfolio/summary/graph` preset first. When it
  has no point at or before `start`, the read requests the next wider
  preset, one at a time, until one has an opening point. Without such a
  preset, the read returns the native points without an `opening`. A wider
  graph read that fails is skipped with a warning. `volume` stays the native
  preset total from `/v1/portfolio/summary`.

A preset has limits. The `24h` and `7d` presets can start after `start`, so
a bounded `24h` read often takes its opening from a wider preset. The `all`
preset has no wider preset. A venue sample cadence sets the gap between the
`opening` and `start`: a daily snapshot at midnight is the opening of a
start at 19:44 on the same day, and a later snapshot does not replace it.

```ts
const end = Date.now()
const history = await client.getPortfolioHistory({
  provider: 'lighter',
  address: '0xUser',
  range: '30d',
  bounds: { start: end - 30 * 24 * 60 * 60 * 1_000, end },
})
if (history.opening === undefined) {
  // No balance is known at the start. Do not use zero.
}
```

Provider plugins call the exported `buildPortfolioHistoryWindow(provider,
points, bounds)` for the cut and the rebase. See
[`src/math/README.md`](https://github.com/lifinance/perps-sdk/tree/main/packages/perps-sdk/src/math/README.md).

The [`hyperliquid/05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/05-account-data.ts)
example reads the portfolio history without `bounds`.

## High-level client

`PerpsClient` owns the end-to-end action pipeline. Its trade wrappers include
`placeOrder()`, `placeTriggerOrder()`, `placeTwapOrder()`, `cancelOrders()`,
`cancelTwapOrder()`, and `modifyOrders()`.

`modifyOrders()` accepts an optional `assetId`, like `cancelOrders()`.
Use the order's opaque `market.id` for this market context, not a display symbol.
The SDK sends the value unchanged in the action parameters.
Calls without `assetId` keep the same behavior.

These examples show the trade wrappers:

- [`hyperliquid/06-limit-order.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/06-limit-order.ts):
  `placeOrder()`, `modifyOrders()`, and `cancelOrders()`.
- [`hyperliquid/07-position-lifecycle.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/07-position-lifecycle.ts):
  `placeOrder()` with take-profit and stop-loss orders.
- [`hyperliquid/08-twap-order.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/08-twap-order.ts):
  `placeTwapOrder()` and `cancelTwapOrder()`.

Account-specific reads go directly to the venue. `getOrders()` returns the
`Order` union with regular, trigger, and TWAP rows. Its default filter includes
PENDING, OPEN, PARTIALLY_FILLED, and TRIGGERED. Use `statuses` to read history.
The [`hyperliquid/05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/05-account-data.ts)
example reads the orders and the other account data.

Orders and fills show a venue liquidation:

- `RegularOrder.isLiquidation` is `true` on an order that the venue placed to
  liquidate the account. Its `price` is the order limit, not an execution price.
- `Fill.liquidation` is present only on a fill of the liquidated account. A
  counterparty fill of the same trade never carries it.
- `Fill.liquidation.method` is a `LiquidationMethod`: `MARKET`, `BACKSTOP`, or
  `DELEVERAGE`. It is absent when the venue reports no known method.
- `Fill.liquidation.markPrice` is the mark price of the liquidation, when the
  venue reports one. `Fill.price` stays the execution price.

Each provider README tells which of these values its venue reports.

`getWithdrawableBalances()` returns the `(asset, category)` pairs an address can
withdraw at the venue. Hyperliquid, Lighter, and Ondo implement it. The client
joins each row onto the registry `Asset` and drops a row below the per-asset
venue minimum. A row carries `withdrawalFee`, in the asset's own units, when a
fee source is known for that asset:

- Hyperliquid: the backend `/providers` `rules.transfers.withdrawalFeeUsd`, on
  USDC rows only. This read also calls the backend. A `null` fee rule, or
  `null` rules, leaves the key absent. `isFeeDeducted` is `true`.
- Ondo: the account's `/v1/account` `withdrawalFeeUSD`, on the collateral row.
  The USD fee counts 1:1 as collateral units, because Ondo collateral is USDC.
  `isFeeDeducted` is `false`.
- Lighter: never set.

Every row carries `max`: the largest `amount` the row can fund. A row with a
fee can also carry `isFeeDeducted`. With `true`, the venue takes the fee out
of the requested amount, so an amount at or below the fee delivers nothing,
and `max` equals `available`. With `false`, the venue charges the fee in
addition to the requested amount, so `max` is `available` minus the fee,
floored at zero. A `max` of zero funds no withdrawal. An absent
`isFeeDeducted` means unknown. It does not mean `true`.

An absent `withdrawalFee` means that no fee source is known. It does not prove
that the venue charges no fee. `max` then equals `available`.

The [`hyperliquid/10-withdraw.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/10-withdraw.ts)
example reads the withdrawable balances and withdraws USDC.

`getWithdrawalTypes()` returns the withdrawal types an address can choose per
withdrawable holding. Each row has a `source` (`categoryId` and `asset.id`) and
one option per `WithdrawalType`. An option has its own `max` and the
`withdrawalOptions` to send unchanged in `WithdrawalParams`, together with the
row's `source`. Lighter implements it: every row offers `STANDARD`, and the
collateral asset's perps row also offers `FAST` when Lighter's fast-withdraw
operator accepts the account. The `FAST` `max` is also capped by the venue's
fast-withdraw limits. Without a Lighter API key, or when a fast-withdraw read
fails, Lighter offers `STANDARD` only. The client removes each option whose
`max` is below the asset's `minWithdrawalAmount`. The client resolves
`undefined` for Hyperliquid and Ondo.

The [`lighter/10-withdraw.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/10-withdraw.ts)
example reads the withdrawal types and withdraws with the selected type.

`getDepositStatus()` reads the status of one deposit as a `DepositStatus`:
`PENDING`, `CREDITED`, or `FAILED`. Pass the `address`, and the `chainId` and
`txHash` of the source-chain transaction that funded the deposit. The read gives
`undefined` when the venue has no record of the transaction or the provider
has no status read. Lighter, Lighter RH, and Ondo implement the read. Extended
and Hyperliquid do not. A `DepositActivity` row carries `txHash` and `status`
when the venue reports them.

`planDeposit()` resolves the ordered steps that fund an account from one
source asset. Pass the `provider`, the `address`, and the `source`: its
`chainId`, `tokenAddress`, and `amount` in base units. The result is a
`DepositPlan` of plain data that a runner executes and can save:

- `{ kind: 'setupRequired', setup }` when the venue flow needs setup first,
  for example an Ondo login or deposit address.
- `{ kind: 'ready', provider, address, flow, createsAccount, steps }`
  otherwise. `createsAccount` is `true` when the provider reports no account
  for the address before the deposit.

Each step carries the data that its runner needs. A `lifiSwap`, `fundingSwap`,
or `refuel` step holds a LI.FI `Route`. A `rawTransfer` step holds the chain,
the token, the base-unit amount, and the recipient. A `venueDeposit` step holds
the params of the venue `DEPOSIT` action. The planner takes the route in
`params.route` for the `lifiSwap` or `fundingSwap` step when the caller passes
one that moves the source to the destination, else the recommended LI.FI route.
Each LI.FI route request denies the bridges in `DEPOSIT_DENIED_BRIDGES`
(`polymerStandard`). The planner also checks each route: it takes the first
recommended route that uses no denied bridge, and it rejects a caller route that
uses one with `ValidationError`. The check reads the `tool` and the
`toolDetails.key` of each step and included step, with no case difference.

The flow decides the steps:

- A `lifiSwap` flow gives one `lifiSwap` step.
- When a `lifiSwap` flow names a venue deposit address and the source is the
  destination token itself, the plan gives a `rawTransfer` step instead. A
  `refuel` step comes first when the wallet holds less native gas on that chain
  than the LI.FI gas suggestion.
- A `lifiSwap` flow without a venue deposit address rejects a source that is
  the destination token itself with `ValidationError`, because the wallet
  already holds the venue collateral.
- A `venueDepositPipeline` flow gives a `venueDeposit` step of the source
  amount when the source is the pipeline collateral.
- For another source, a `venueDepositPipeline` flow gives a `fundingSwap` step
  into the collateral and a `venueDeposit` step of the route `toAmountMin`.
- A `venueDepositPipeline` flow puts a `refuel` step first when the wallet
  holds less native gas on the pipeline chain than the requirement. The
  planner uses the LI.FI gas suggestion when the flow does not declare
  `gasUnits`. When the flow declares `gasUnits`, as Lighter does, the planner
  uses the larger of the suggestion and the gas units at the live fees
  (`2 × baseFee + max(maxPriorityFee, 2 gwei)`). If neither estimate is
  available, the planner does not add a `refuel` step.

A `refuel` step spends source tokens in addition to `source.amount`, sized by
`calculateRefuelAmount`. A source that is the native gas token on the gas chain
pays for the deposit out of the same balance. The planner checks the gas
against the balance that remains after `source.amount`. It throws
`InsufficientBalance` when that balance is too small, and when the wallet cannot
pay a refuel beside `source.amount`. The planner reads the balances and the
fees from the chain's RPC in the LI.FI chain list. It throws `ValidationError`
when `source.amount` is not a positive base-unit integer, and `RouteNotFound`
when LI.FI offers no route.

```ts
const plan = await client.planDeposit({
  provider: 'lighter',
  address: '0xUser',
  source: { chainId: 42161, tokenAddress: '0xUsdc', amount: '100000000' },
})
if (plan.kind === 'ready') {
  console.log(plan.createsAccount, plan.steps.map((step) => step.kind))
}
```

`executeDeposit(plan, { onUpdate?, signal? })` runs the steps of a `ready`
plan in order with the configured `userWallet` and `switchChain` hook.
Each step has its own completion signal:

- A `lifiSwap`, `refuel`, or `fundingSwap` step runs through `@lifi/sdk`
  `executeRoute` and completes when LI.FI `/status` is `DONE`.
- A `rawTransfer` step sends an ERC-20 `transfer` and completes at its
  receipt.
- A `venueDeposit` step runs the venue `DEPOSIT` action through `execute()`
  and completes at its receipt. Its `legs` hold the `SignActionProgress` of
  each transaction.

`onUpdate` receives a serializable `DepositRunState` after each change. It
holds the `plan`, one `DepositStepState` per step (`pending`, `sending`,
`sent`, or `failed`, with its `txHash`), and the `phase`:

- `sending` while a step runs.
- `sent` after the last step completes. For a transfer or venue deposit to
  an existing account, the runner polls `getDepositStatus()` if the provider
  implements it. An `undefined` result from that provider keeps the poll
  active. If the provider has no status read, the call returns `sent` with
  the confirmed transaction hash. The receipt does not prove venue credit.
- `credited` or `failed` when the runner can determine the outcome. A final
  `lifiSwap` gives `credited` when LI.FI reports `DONE`. No completion check
  uses balance growth.

When `plan.createsAccount` is `true`, the runner also waits until
`accountExists()` is `true` before `credited`, and sets `accountCreated: true`.

The `storage` option holds the state while the phase is `sending` or `sent`.
`getPendingDeposit({ provider, address })` reads it, and
`resumeDeposit(state, { onUpdate?, signal? })` continues it. A step whose
transaction is broadcast waits for that transaction instead of a second
broadcast: a LI.FI step resumes its saved route with `resumeRoute`, and a
`rawTransfer` or a submitted `venueDeposit` leg waits for its receipt.
For a final `rawTransfer` or `venueDeposit` step to an existing account,
`resumeDeposit()` returns the saved `sent` state if the provider has no status
read. The SDK does not broadcast again or poll for credit.

The age limit, `DEPOSIT_RUN_MAX_AGE_MS` (one hour), applies only when no step
completed or broadcast a transaction. Without a status read, the saved `sent`
state can stay visible in `getPendingDeposit()` until a new deposit replaces
it. This state does not indicate an active credit poll.

An aborted `signal` stops the polling and keeps the saved state. The call
rejects with the abort reason. If an error leaves a completed or in-flight
transaction, the run stays saved for a resume and the call rejects. If no
transaction remains, a step error resolves with a `failed` state and removes
the record. A failed storage write logs a warning and does not stop the run.

If a wallet rejection causes a step to fail, the run and its failed step
have `userRejected: true`. Both keep the error text. Other failures omit
`userRejected`. When a run stays saved after a wallet rejection, `onUpdate`
and `getPendingDeposit()` expose the marker. `resumeDeposit()` clears the
marker and its error text when it retries the failed step.

Each step checks that the user wallet holds `plan.address` before it
broadcasts. One `PerpsClient` runs one deposit per provider and address at a
time: a second `executeDeposit()` or `resumeDeposit()` for the same pair
rejects with `SDKError` while the first runs. Read `getPendingDeposit()`
before `executeDeposit()`, because a new run replaces the saved record of the
same pair.

```ts
const pending = await client.getPendingDeposit({ provider: 'lighter', address })
const state = pending
  ? await client.resumeDeposit(pending, { onUpdate })
  : await client.executeDeposit(plan, { onUpdate })
if (state.phase === 'credited') {
  console.log(state.accountCreated, state.steps.map((step) => step.txHash))
}
```

```ts
import { PerpsClient, isTwapOrder } from '@lifi/perps-sdk'
import { hyperliquidProvider } from '@lifi/perps-sdk-provider-hyperliquid'

const client = new PerpsClient({
  apiKey: 'your-api-key',
  providers: [hyperliquidProvider()],
})

const { orders } = await client.getOrders({
  provider: 'hyperliquid',
  address: '0xUser',
  marketId: 'ETH',
})
const runningTwaps = orders.filter(isTwapOrder)
```

### Execution reports

Every write wrapper, setup step, setup option, and revoke resolves to an
`ExecuteActionResponse`. The response holds one `ActionResult` per action
step, in step order. Each result carries a `UserActionStatus`:

- `Submitted`: the venue acknowledged the step. The acknowledgement is not
  proof that the venue applied the step.
- `Accepted`: the venue provably took and applied the step.
- `Indeterminate`: the SDK cannot tell if the venue applied the step. Read the
  account state before you send the step again.
- `Failed`: the venue refused the step. Nothing was applied.

`Submitted` and `Accepted` mean that the action took effect. Call
`isSubmittedOrAccepted(result)` to test for them. For any other result, show
`result.error`. An `Indeterminate` error ends with advice to check the account
before a retry.

```ts
import { isSubmittedOrAccepted } from '@lifi/perps-sdk'

const { results } = await client.placeOrder(params)
for (const result of results) {
  if (!isSubmittedOrAccepted(result)) {
    console.warn(result.status, result.error)
  }
}
```

The [`hyperliquid/06-limit-order.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/06-limit-order.ts)
example checks each write result with `isSubmittedOrAccepted()`.

A failed or indeterminate step is a result, not an exception. The SDK signs
and sends no further client step after a step that is not `Submitted` or
`Accepted`, so those steps have no result. A result keeps the identifiers the venue returned
(`orderId`, `twapId`, `txHash`, `explorerLink`) for every status.

When a later stage throws after some results are known, the client throws a
`PerpsExecutionError`. Its `response` holds the known results and its `cause`
holds the original error. A failure before any result is known throws the
original error.
For a `PerpsError` cause, the wrapper preserves its `code` and provider `tool`.

An `Accepted` result describes the venue effect, not successful local bookkeeping.
For example, an Ondo login can be accepted before saving its session token fails.
The call then throws `PerpsExecutionError` with that accepted result and the storage
failure as its cause; it does not report that the account is ready to trade.
Re-read `checkSetup()` before trading after setup, including when the report is empty.

Provider authors can use the exported `rethrowWithKnownResults(known, error)`.
It prepends `known` to a nested `PerpsExecutionError` report and retains the original
cause. With no known results, it rethrows the original error unchanged.

```ts
import { PerpsExecutionError, UserActionStatus } from '@lifi/perps-sdk'

try {
  const { results } = await client.cancelOrders(params)
  for (const result of results) {
    if (result.status === UserActionStatus.Indeterminate) {
      // Read the open orders before you cancel again.
    }
  }
} catch (error) {
  if (error instanceof PerpsExecutionError) {
    console.log(error.response.results, error.cause)
  }
}
```

### Setup-stale signal

`onSetupStale(listener)` registers a listener for one signal: a venue refused
a write because the trading credential is not valid. The method returns a
function that removes the registration. Use the signal to mark the cached
setup result as stale in one place, not in each write path.

The listener receives a `SetupStaleEvent`: `{ provider, address, action,
errorCode }`. `action` is the action that the write asked the client to run.
`SETUP_STALE_ERROR_CODES` holds the codes `SetupRequired`,
`AgentUnauthorized`, `Unauthorized`, and `SignatureInvalid`.

- The client calls each listener one time for each execution report that
  holds a `Failed` result with one of these codes.
- The client calls the listeners after the provider plugin reads the report.
  Thus, a plugin removes a refused credential before the listener runs.
- The client also calls each listener one time when a write throws a
  `PerpsError` with one of these codes. A `PerpsExecutionError` whose
  `response` holds such a result also calls the listeners.
- An action that runs again sends one signal for each report.
- A `Failed` result with another code, an `Indeterminate` result, and a
  result without `errorCode` send no signal.
- The client does not wait for listeners. If a listener throws or returns a
  rejection, the client logs a warning without the error details.

The signal covers each write wrapper, setup step, setup option, and revoke.
Meta actions, such as `submitOnboarding()`, have no provider and send no
signal. The SDK reads the error codes only. It does not read the venue error
text.

`checkSetup()` can send the signal when it runs an SDK-signed setup step.
Concurrent calls for the same provider and address share one result. Read
`checkSetup()` outside the listener, when you need the setup result.

```ts
const removeListener = client.onSetupStale(({ provider, address }) => {
  setupCache.markStale(provider, address)
})
```

### Market fee rates

Call `client.getFeeTierForMarket({ provider, address, market })` for the
venue maker and taker rates of one market after any applicable referral discount.
Pass the market's `marketId` and `categoryId`. The rates exclude builder fees.
If the plugin omits this read, the client returns `undefined`, not the account fee tier.

Public REST and WebSocket quotes use the base tier from `/providers`.
With stored credentials, Extended reads the account rates of the market from `GET /api/v1/user/fees`.
Extended uses these rates as the venue returns them.
If the read fails or has no row for the market, Extended uses the public rate.
Extended does not retry this read and uses the public rate if it takes more than 3 seconds.
Extended keeps each account rate, or the fallback to the public rate, for one minute.
A refused API key on this read also gives the public rate and keeps the stored key.
Without credentials, Extended sends no account request and uses the public rate.
For the public rate, Extended selects the rate by fee group.
If the market is unknown or delisted, Extended uses the default perps rate.
Other request errors for the market metadata still reject the read.
Ondo uses the public default without a fee group when the account has no session.
To read the public base tier directly, pass `{ feeGroup: market.feeGroup }`
as the fourth argument to `getBaseFeeTier`.
To select a rate from any public tier, call
`resolveTakerRate(tier, tradeType, market.feeGroup)`.
The optional `Market.feeGroup` selects a rate from `tier.takerByFeeGroup`.
A missing group or rate selects `tier.taker[tradeType]`.
A zero rate applies. A `null` default excludes the trade type, even for a group with a rate.
The fee group does not affect `Market.categoryId` or account routing.

The Extended account snapshot reads the account rates of `BTC-USD`.
If that read is not available, the snapshot uses the public perps base tier without a fee group.
Ondo account snapshots use the public perps base tier without a fee group.
`EXTENDED_MAX_PERPS_TAKER_FEE_RATE` from `@lifi/perps-sdk-provider-extended` is the highest perps taker fee that an Extended order signs.
It is not an account rate.
These reads reject with `SDKError` if the required base tier is unavailable.
The SDK does not estimate a rate for a provider with `rules: null`.

Lighter returns its account tier. Without a read token or an API key to create
one, the account tier returns zero for both rates. This does not confirm the
account's actual rates.

The `/providers` response can include `Provider.rules.fees.builderFeeSides`.
When present, the builder fee applies only to the listed sides of each trade type.
When absent, the applicable sides are unknown.

Lighter fills report an integrator fee in `Fill.builderFee` when the venue reports it.
`Fill.fee` remains the total and already includes that amount when the total is known.

### Available balance reads

`getAccountSummary()` rolls an account snapshot up into an `AccountSummary`.
Its `availableMargin` is account-scoped. `getAvailableToTrade()` reads the
per-market figure for one market, as separate `buy` and `sell` amounts in the
market's margin asset. The order panel reads the per-market figure, and account
displays read the account-scoped figure.

Some providers answer it directly. Hyperliquid reads it from
`activeAssetData`, and also streams it on the `availableToTrade` WebSocket
channel. Ondo reads it from `/v1/perps/max_order_size` over REST only, and
needs a session. Lighter publishes no per-market figure, so the Lighter
provider calculates it over REST only, from `availableMargin` and the open
position on each perps market. The side that adds to the position gets
`availableMargin`. The side that reduces or flips the position gets the
initial margin requirement of the position, plus `availableMargin` and the
margin that the close releases. Without an Ondo session, for Lighter spot
markets, and for every other provider, the client falls back to the account
summary, so `buy` and `sell` both equal `availableMargin`.

Each collateral row in `Account.collateralBalances` and each spot row carries
`transferable`: the part of `units` that the venue releases from that category.
The value is always from `0` to `units`. No WebSocket channel updates it. It is
not the withdrawal ceiling: read `getWithdrawableBalances` for that.

- Hyperliquid: the sub-dex `clearinghouseState.withdrawable`, one row per
  sub-dex.
- Lighter: the account's `available_balance` on the settlement-asset row, and
  `0` on every other asset's row, since a category transfer moves only the
  settlement asset.
- Ondo: the `/v1/perps/balance` `withdrawableMargin`.
- Hyperliquid spot rows: the `spotClearinghouseState` `total` minus `hold`.
- Lighter spot rows: the asset `balance` minus `locked_balance`.
- Lighter unified accounts: the settlement asset is one spot row and has no
  collateral row. Its `units` is `balance` plus `margin_balance`. Its
  `transferable` is `balance` minus `locked_balance`, plus `margin_balance` up
  to `available_balance`. A `sendAsset` for a unified account fails with
  `PooledCategoryTransfer`.

`PerpsWsClient.streamsAvailableToTrade(provider)` tells a caller, before the
first subscribe, whether the provider streams the `availableToTrade` channel.
Hyperliquid streams it for perps markets only, and rejects a spot-market
subscription with a `ValidationError`.

```ts
const availableToTrade = await client.getAvailableToTrade({
  provider: 'hyperliquid',
  address: '0xUser',
  marketId: 'ETH',
})
console.log(availableToTrade.buy, availableToTrade.sell)
```

The [`hyperliquid/05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/05-account-data.ts)
example reads `getAccountSummary()` and `getAvailableToTrade()`.

### Margin health

`getMarginHealth()` reads the current cross-margin health of an account as a
`MarginHealth`. `ratio` is maintenance margin divided by equity, as a fraction.
A higher ratio means a greater liquidation risk. The venue liquidates when
`ratio` exceeds `liquidationThreshold`. The read gives `undefined` when the
provider or the account mode has no health.

Each provider calculates the ratio with its own venue formula:

- Hyperliquid Standard: the cross maintenance margin of one dex divided by the
  cross account value of that dex. `categoryId` selects the dex. The default is
  the main dex.
- Hyperliquid Unified: the largest ratio over the collateral tokens, from the
  venue `computeUnifiedAccountRatio`. `categoryId` has no effect.
- Hyperliquid Portfolio Margin and DEX abstraction: `undefined`.
- Lighter and Lighter RH: the venue `cross_maintenance_margin_requirement`
  divided by the total account liquidation value.
- Ondo: the venue `marginRatio` from `/v1/perps/balance`. It needs a session.
  Ondo gives `9999` when the margin balance is zero or below.

Hyperliquid and Lighter give `undefined` when the account has maintenance
margin but no positive equity.

```ts
const health = await client.getMarginHealth({
  provider: 'hyperliquid',
  address: '0xUser',
})
console.log(health?.ratio, health?.liquidationThreshold)
```

### Leverage confirmation

`provider.isLeverageEqual(requested, reportedSettings)` compares a positive decimal request with the complete `MarketSettings` read.
Lighter compares the half-up integer IMF of the request with `reportedSettings.initialMarginFractionBps`.
It can reject different stored IMFs even when both display values are `15`.
Hyperliquid and Ondo compare `reportedSettings.leverage` with exact decimal arithmetic.
Each provider implements this required method without I/O or a default comparison.
Invalid or non-positive comparison inputs throw `ValidationError`.
Lighter compares the encoded integer IMF with `initialMarginFractionBps`, without a decimal-place limit on the request. It rejects invalid requested leverage, a zero requested IMF, and a missing or invalid reported IMF. Order and display leverage do not affect the comparison.

`MarketSettings.leverage` remains the request-compatible value for `UPDATE_LEVERAGE`.
Use `displayLeverage ?? leverage` for presentation; Lighter calculates `displayLeverage` directly from its native source at one decimal place.
The comparison method does not change either value or confirm the margin mode.
Call the bound provider directly and handle its errors at the operation boundary.

### Order amounts and venue grids

Order amounts cross the API as a `DecimalString`: a plain decimal string with
no grouping, exponent or currency sign. Never convert one to a `number`. A
`number` holds 15 significant digits, so `Number('1234567.0000000001')` is
`1234567` and the order loses a lot step before it reaches the venue.

`snapOrderSize(sdk, market, size)` snaps a size onto the venue lot grid of the
market's own provider. It truncates toward zero, so the snapped size never
exceeds the size the user asked for. `snapOrderPrice(sdk, market, price)`
snaps a price onto the venue tick grid and rounds half-up. Each one resolves
the provider from `market.providerId`, so a caller never applies one venue's
rules to another venue's market. `safeSnapOrderPrice(sdk, market, price)`
gives the same result for a display, or `undefined` where `snapOrderPrice`
throws. It writes one warning per market, not one per call.

A TP/SL leg (`TriggerOrderInput`) has an explicit `type`: `MARKET` or `LIMIT`.
Its `takeProfit` or `stopLoss` key gives the TP or SL kind. `limitPrice` is
the resting limit price of a `LIMIT` leg, and the slippage-adjusted limit
price of a `MARKET` leg on a provider that takes one. `getProviders` gives
the TP/SL rules of each provider in `Provider.rules.orders.trigger`.
`modifyChangesType` tells if a modify can change the `type` of a trigger
order. `marketSlippagePct` is not `null` when a `MARKET` leg on the provider
takes a slippage-adjusted `limitPrice`. It gives the `min`, `max`, `step` and
`default` of the slippage input as percents (`'1'` is 1%). Calculate that
price with the same pair as a market order:
`snapOrderPrice(sdk, market, calculateSlippagePrice(triggerPrice, slippagePercent, isBuy))`,
where `isBuy` is `true` for a buy trigger order.

`calculateOrderAmounts()` gives the three order-entry amounts from whichever
one the user typed. Every venue places an order by size alone, so the size is
the only amount that snaps onto a grid: the venue lot grid. Margin and notional
are display and comparison values. No quote grid applies to them.

| held       | `size`                                     | `notional`     | `margin`              |
| ---------- | ------------------------------------------ | -------------- | --------------------- |
| `size`     | `snapOrderSize(amount)`                    | `size × price` | `notional ÷ leverage` |
| `notional` | `snapOrderSize(amount ÷ price)`            | `size × price` | `notional ÷ leverage` |
| `margin`   | `snapOrderSize(amount × leverage ÷ price)` | `size × price` | `amount`, unchanged   |

- A held margin comes back byte-identical to the input string.
- `notional` is always the snapped size times the price, so it describes the
  order that the venue opens, not the input before the snap.
- A derived margin is SDK division: 40 decimal places, rounded up, with no
  trailing zeros. Pass it back as a held margin, with the same price and
  margin rate, and the call gives the same size.
- A derived margin is the smallest value of 40 decimal places at or above
  the exact margin. Thus, a comparison value of at most 40 decimal places
  that is at or above the exact margin is also at or above the derived
  margin. A comparison value with more than 40 places can fall between the
  two: when the exact margin does not terminate, a decimal string at or
  above it is always strictly above it.
- A derived size truncates onto the lot grid, so a held margin always funds
  its size: `size × price ≤ margin × leverage`.

The call throws `PerpsError(ValidationError)` that names `amount` or `price`
when it is not a positive decimal, or `leverage` when it is not a finite number
above zero. It also throws, with the lot size in the message, when the snapped
size is zero (below one lot). `safeCalculateOrderAmounts` gives `undefined` in
place of the throw. A sub-cent margin is a valid order when the lot grid takes
the size.

`OrderAmountsInput.leverage` is a `number`. `Position.leverage` is a
`DecimalString`, so a caller converts it with `safeDecimalStringToNumber`.

```ts
import { calculateOrderAmounts } from '@lifi/perps-sdk'

const amounts = calculateOrderAmounts({
  sdk: client.client,
  market,
  held: 'margin',
  amount: '100',
  leverage: 5,
  price: '1000',
})
// { margin: '100', size: '0.5', notional: '500' }
```

Send `amounts.size` as `PlaceOrderParams.size`. It is the same string that the
size field shows.

`roundDecimalString(value, decimals, rounding)` rounds to `decimals` places,
with `'truncate'`, `'round'` (half-up), or `'up'` (away from zero), and keeps
no trailing zeros.
`numberToDecimalString(value)` spells a `number` from a venue or browser API as
a plain decimal string, so `1e-7` becomes `'0.0000001'`.
`bpsToFraction(bps)` and `fractionToBps(fraction)` change between basis points
and a fraction with exact arithmetic, so `'5'` bps becomes `'0.0005'`.

A provider plugin implements the same two rules for its own venue:
`snapOrderPrice(market: Market, price: DecimalString): DecimalString` and
`snapOrderSize(market: Market, size: DecimalString): DecimalString`.
`estimateLiquidationPrice()` takes and gives a decimal string.

### Account-side wire helpers

Three helpers take and give a `DecimalString`, so an account figure never
passes through a `number`:

- `calculateTransferable(venueFigure, units)` clamps a venue free figure to
  `[0, units]`. It is the single cap behind `Balance.transferable` on every
  provider.
- `calculateWithdrawMax(row)` gives `WithdrawableBalance.max` from
  `available`, `withdrawalFee` and `isFeeDeducted`.
- `calculateRefuelAmount({ recommendedAmount, recommendedUsd, nativeBalance, priceUsd, decimals })`
  gives the source-token amount that buys the native gas deficit. The
  deficit is `recommendedAmount` minus `nativeBalance`, both in base units,
  valued pro rata on `recommendedUsd`. The helper adds
  `REFUEL_FEE_MARGIN_PERCENT` (20%) for the route fees, divides by
  `priceUsd`, rounds **up** onto the token grid and keeps trailing zeros to
  `decimals`, so a refuel never lands short. It gives `undefined` when the
  wallet already holds the recommendation, or when the recommendation, its
  USD value or the price is not greater than zero.

Each one throws `PerpsError(ValidationError)` when an input does not match the
decimal pattern. `calculateRefuelAmount` also throws when a
base-unit input is not an integer string.

### Position values

Each provider sets four calculated fields on a `Position`, on the REST reads
and on the `positions` stream:

- `positionValue`: the absolute position value in quote-asset units.
  Hyperliquid sends `positionValue`, Lighter sends `position_value` and Ondo
  sends `notionalValue`.
- `returnOnEquity`: a percent (`'10'` is 10%) calculated under the provider's
  initial-margin-at-entry rules. Hyperliquid and Ondo map valid venue fractions
  to percents. Lighter calculates the entry margin from its exact IMF.
  Added isolated margin does not change the ROE denominator. The SDK does not
  round ROE for display.
- `effectiveLeverage`: `positionValue ÷ marginUsed`, rounded half-up to two
  decimal places for display.
- `liquidationDistance`: the distance from `markPrice` to `liquidationPrice`,
  as a percent of `markPrice`, rounded half-up to two decimal places for
  display.

`Position.leverage` is a display multiple. Lighter rounds it directly from the
IMF to one decimal place and retains the integer IMF in `initialMarginFractionBps`.
For example, IMF `'667'` gives display leverage `'15'`. Hyperliquid and Ondo
leave `initialMarginFractionBps` absent.

A field is absent when one of its inputs is absent or is not usable. A
`liquidationPrice` that is not above zero gives no `liquidationDistance`.
`buildPosition(position)` completes provider-independent position fields.
It retains explicit ROE and recalculates `effectiveLeverage` and
`liquidationDistance`. Each provider implements `calculateRoe(position)` for
its financial rules. The separate `calculateRoe(pnl, margin)` utility remains
provider-independent arithmetic.

`provider.remarkPosition(position, markPrice)` gives a new `Position` for a
live mark price. It recalculates `markPrice`, `positionValue`, `unrealizedPnl`,
`returnOnEquity`, `effectiveLeverage`, and `liquidationDistance`.
It does not change its input. An invalid mark returns the input unchanged.

Provider remarking retains `leverage`, `initialMarginFractionBps`, `marginUsed`, and
`initialMarginRequirement` from the input snapshot. Effective leverage uses
the snapshot margin. Read positions again for updated venue margin figures.
Lighter ROE uses the retained IMF, never its rounded display leverage.
Hyperliquid and Ondo use entry notional divided by their leverage.
Invalid entry prices or sizes retain the input unrealized PnL.

The shared `remarkPositionValues` helper only recalculates provider-independent
mark fields and clears stale ROE. Consumers use the bound provider method.

```ts
const livePosition = provider.remarkPosition(position, liveMarkPrice)
```

### Closing fill values

Each provider sets three calculated fields on a `Fill` that reduces a
position, on the `getFills` read and on the `fills` stream:

- `closedSize`: the part of the fill that reduced the position, in base-asset
  units. With `startPosition`, it is the smaller of `|startPosition|` and
  `size`. Without `startPosition` (Ondo), it is `size` for a close, and absent
  for a flip.
- `entryPrice`: the average entry price of the position before the fill.
  Lighter sends the entry basis (`*_entry_quote_before` ÷
  `|*_position_size_before|`). Hyperliquid and Ondo calculate it from
  `realizedPnl`, `closedSize` and `price`.
- `returnOnEquity`: a percent (`'10'` is 10%):
  `realizedPnl ÷ (closedSize × entryPrice ÷ leverage) × 100`. It uses
  `realizedPnl` as the venue sends it, and does not deduct fees. Lighter uses
  `Fill.leverage`, the leverage at the fill. Hyperliquid and Ondo send no fill
  leverage, so the provider reads the current leverage setting of each market
  of a closing fill one time for each read or stream frame.

A fill that opens or increases a position has none of the three fields. A
field is absent when one of its inputs is absent or is not usable. A failed
leverage read keeps the fills and leaves only `returnOnEquity` absent. On the
`fills` stream, a frame waits for its leverage read for a maximum of
`WS_FRAME_ENRICHMENT_TIMEOUT_MS` (5 seconds). After that time, the frame emits
without `returnOnEquity`, and the frames keep their arrival order.
Lighter takes `realizedPnl` from `ask_account_pnl` or `bid_account_pnl` of
the viewer's side when the trade row has it. Otherwise, the SDK calculates it.

`buildFill(fill, leverage)` calculates the three fields, and
`calculateFillClosedSize(fill)` gives `closedSize` alone. All three providers
use them.

## Numbers

### Decimal strings

Every monetary or quantity value is a decimal string (`DecimalString` is an
alias of `string`). Inside the SDK every calculation uses `big.js`; no exported
signature carries a `Big` or does float math on an amount.

- Display shows the venue string unchanged. The SDK tests a string only where
  it sorts or calculates with it.
- To read a string for a calculation, the SDK tests `DECIMAL_PATTERN` (an
  optional `-`, an integer part, and an optional `.` with digits), then reads
  it with `big.js`. The integer part is `0` or digits that start with `1` to
  `9`. The SDK does not clean the string. A display form such as `'$4'` or
  `'0.05%'`, an exponent form such as `'1e-7'`, or a leading zero such as
  `'01'` or `'01.00'` fails the test and throws.
- `isDecimalString(value)` tests a value against `DECIMAL_PATTERN`. It never
  throws.
- `isDecimalStringEqual(a, b)` tests two decimal strings for exact equality,
  so `'1'`, `'1.0'` and `'1.00'` are equal. Use it for an equality test. Use
  `compareDecimalStrings(a, b)` (`-1`, `0` or `1`) to order or sort values.
- `decimalStringToNumber` is for chart and pixel values only. A `number` holds
  about 15 significant digits.

### `X` and `safeX`

Each fallible function has two forms:

- `X(...)` throws `PerpsError(ValidationError)` on an input that does not
  match the decimal pattern, or on a degenerate input such as a zero divisor.
  The message names the parameter.
- `safeX(...)` calls `X`, catches any error, logs a `console.warn` with the
  function name and the error, and gives `undefined`. It has no default: the
  caller writes `?? fallback`.

The usage of a value sets the form. A money-path value becomes, or limits, a
user action sent to a venue: order size, price, margin, fees, slippage, close
size, TP/SL, and withdraw, transfer or deposit amounts. It uses `X`. A display
value already exists: position, order and fill rows, PnL, history, account
totals and WebSocket updates. It uses `safeX`, and the row stays.

| Group      | Functions                                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Arithmetic | `addDecimalString`, `addDecimalStrings`, `subtractDecimalString`, `multiplyDecimalString`, `divideDecimalString` (40 places, half-up), `divideDecimalStringRoundDown` (40 places, truncate) |
| Compare    | `compareDecimalStrings`, `isDecimalStringEqual`, `isDecimalStringGreaterThan`, `isDecimalStringZero`, `isDecimalStringInteger`                 |
| Convert    | `roundDecimalString`, `scaledIntegerToDecimalString`, `numberToDecimalString`, `decimalStringToNumber`, `decimalStringToScaledInteger`, `bpsToFraction`, `fractionToBps`, `timestampToIsoString` |
| Formulas   | every `calculate*`, `estimate*`, `annualizeFundingRate`, `buildQuote`, `resolveCloseSize` and `wouldImmediatelyLiquidate` in `math/`         |
| Wire       | `calculateOrderAmounts`                                                                                                                      |

`format*` is display only. It formats with `big.js`, shows a string that does
not match the decimal pattern unchanged, and shows the placeholder for `null`
or `undefined`. It never throws and has no `safe` form.

### Three tiers

| Tier       | Holds                                                         | In → out          | Rule                                                       |
| ---------- | ------------------------------------------------------------- | ----------------- | ---------------------------------------------------------- |
| `decimal/` | arithmetic, compare, `<a>To<B>` conversions, `format*`        | string → string; `number` from `decimalStringToNumber` and `decimalStringToScaledInteger` | No domain words. See the vocabulary for each failure mode. |
| `math/`    | trading formulas (`calculate*`, `estimate*`, …)               | string → string   | Estimates for a screen or a preview.                       |
| `wire/`    | `calculateOrderAmounts`, `snapOrder*`, account helpers        | string → string   | Venue-ready values, snapped by the market's own provider.  |

A value for a venue comes from `wire/` or from a provider field.

### Vocabulary

One verb names one kind of transformation.

| Verb                        | Input → output                                     | Fallible                          | Example                                                    |
| --------------------------- | -------------------------------------------------- | --------------------------------- | ---------------------------------------------------------- |
| `parse<X>`                  | `string` → typed value, or `undefined` on garbage  | yes                               | `parseStoredRecord`                                        |
| `<a>To<B>`                  | representation A → B, no domain meaning; A and B are each `scaledInteger`, `decimalString`, `number`, `unknown`, `bps` or `fraction` | throws on invalid; `safe<a>To<B>` gives `undefined` | `scaledIntegerToDecimalString`, `numberToDecimalString`, `unknownToDecimalString` |
| `format<X>`                 | value → human string (grouped, localised)          | no; renders the value or a placeholder | `formatUsd`, `formatNumber`                                |
| `snap<X>`                   | `DecimalString` → venue-grid `DecimalString`       | throws on a missing grid          | `snapOrderSize`, `snapOrderPrice`                          |
| `calculate<X>`              | values → exact result by formula                   | throws; `safe` form               | `calculateNotionalValue`, `calculateOrderAmounts`          |
| `estimate<X>`               | values → approximation or forward-looking value    | throws; `safe` form               | `estimateLiquidationPrice`, `estimateAverageEntryPrice`    |
| `resolve<X>`                | candidates and rules → the one to use              | throws; `safe` form               | `resolveCloseSize`, `resolveQuote`                         |
| `is<X>`                     | value → `boolean`, a pattern test                  | no                                | `isDecimalString`                                          |
| `is<X>` compare predicates  | decimal strings → `boolean`                        | throws; `safe` form               | `isDecimalStringEqual`, `isDecimalStringZero`, `isDecimalStringGreaterThan` |
| `would<X>` `has<X>`         | → `boolean`                                        | throws; `safe` form               | `wouldImmediatelyLiquidate`                                |
| `build<X>`                  | inputs → payload struct                            | —                                 | `buildQuote`, `buildPosition`                              |
| `aggregate<X>`              | collection → total                                 | throws; `safe` form               | —                                                          |
| `add` `subtract` `multiply` `divide` `abs` `compare` `round` | decimal strings → exact `DecimalString`, or `-1 \| 0 \| 1` for `compare` | throws; `safe` form | `addDecimalString`, `addDecimalStrings`, `compareDecimalStrings`, `roundDecimalString` |
| `validate<X>`               | value → the value, or an error if a rule fails     | throws                            | —                                                          |
| `classify<X>`               | values → a domain category                         | —                                 | `classifyFillFromPosition`                                 |
| `remark<X>`                 | `Position` and a mark price → a new `Position` at that mark | no; gives the input on a mark that is not a positive decimal | `provider.remarkPosition`                |
| `annualize<X>`              | rate for one period → simple rate for one year     | throws; `safe` form               | `annualizeFundingRate`                                     |

No function in `decimal/`, `math/` or `wire/` uses a `derive`, `predict` or
`convert` verb, or a bare noun as its name. The boundary spec checks every
name in these tiers against this table. It allows no exception.

## WebSocket

`PerpsWsClient` streams prices, orderbook, and account events over WebSocket. Register a WS provider per DEX; `subscribe()` returns an unsubscribe function, and multiple listeners on the same channel share one wire subscription:

```ts
import { PerpsWsClient } from '@lifi/perps-sdk'
import { hyperliquidWsProvider } from '@lifi/perps-sdk-provider-hyperliquid'

const ws = new PerpsWsClient(client, {
  wsProviders: { hyperliquid: hyperliquidWsProvider() },
})

const unsubscribe = await ws.subscribe(
  { channel: 'orderbook', dex: 'hyperliquid', marketId: markets[0].id },
  (event) => console.log(event.data)
)
```

`PerpsWsClient` takes the `PerpsSDKClient` from `createPerpsClient()`. With a
`PerpsClient`, pass its `client` property. The
[`hyperliquid/02-market-stream.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/02-market-stream.ts)
example subscribes to the market channels, and the
[`hyperliquid/09-account-stream.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/09-account-stream.ts)
example subscribes to the account channels.

### Subscription errors and account authorization

`subscribe(sub, listener, onStatus?, onError?)` accepts a fourth argument of type
`SubscriptionErrorListener`: `(error: unknown) => void`. Existing three-argument
calls remain valid.

The promise resolves to an idempotent unsubscribe after the provider completes
local registration. Until then, an initial failure rejects the promise and does
not invoke `onError`. After registration, a failure invokes `onError` instead.
Registration does not prove that the venue accepted the credential.

`SubscriptionEvent` contains data only. `WsConnectionStatus` describes the
transport only. A `connected` socket does not prove account authorization.
An empty account stream does not prove credential rejection.

An explicit authentication rejection produces `PerpsErrorCode.Unauthorized`.
Missing credentials still produce `SetupRequired`. The provider stops the
rejected private subscriptions and removes their wires from reconnect replay.
Public subscriptions remain active. A network reconnect does not restore the
rejected subscriptions.

A reconnect sends each registered wire subscription again. A replay send that
throws `SetupRequired` or `Unauthorized` delivers that error, with its code,
to the `onError` listeners of each affected subscription. The provider removes
the wire from replay and tears the channel down. The subscribe promise
resolved earlier, so `onError` is the only delivery path at this stage.
Lighter reads its credential on each send, so a deleted or expired read token
produces `SetupRequired` at the replay. Ondo reads its session again after
each socket close, so a removed or expired session produces `SetupRequired`
at the replay. A failure on one account or channel does not stop the replay
of other accounts or public channels. A replay that fails after `unsubscribe`
or `close` delivers no callback.

Any other replay failure, for example a closed socket, keeps the wire
registered and logs the failure. The next socket open sends the wire again.

The consumer owns the recovery. The SDK does not retry a subscription after a
credential failure, and it does not read a new credential for the stopped
subscription.

After successful credential recovery, refresh account access and call
`subscribe` again. The new subscription obtains the current credential.
It does not restore the old listeners. Ondo removes only the rejected session.
Lighter retains the trading key and replaces the rejected read token through
its provider-owned resolver. A standalone Lighter client must supply a current
token through `resolveAuthToken` in its provider options.

A custom `WsProviderBase` subclass reports a venue rejection through the
protected `rejectChannel(key, error)`. The call invokes the channel teardown,
delivers `error` to each registered `onError` listener once, and drops the
channel without a change to the transport status. The subclass removes the
rejected wire from the protected `wireSubs` registry, or calls
`unregisterSub(key)`, before the teardown runs. A subclass whose registry
keys differ from its channel keys overrides the protected
`resolveChannelKeys(key, state)`. It returns the channel keys that a
credential failure on that wire stops. The default returns the wire key.
The Lighter and Ondo provider READMEs describe each venue rejection frame and
recovery path.

### Venue rejection evidence

The [Lighter WebSocket reference](https://docs.lighter.xyz/api/websocket)
defines an `error: {code, message}` envelope without a required `type`.
A production probe on 2026-11-10 presented a synthetic invalid credential:

```json
{"error":{"code":20013,"message":"invalid auth: account_all_orders:42"}}
```

Live checks on 2026-11-13 and 2026-11-16 received this frame for an expired or revoked read token:

```json
{"error":{"code":20013,"message":"invalid auth: invalid api token: account_all_orders:735022"}}
```

The SDK matches code `20013`, the `invalid auth: ` prefix, and the private wire named at the end of the message.
It does not treat malformed-request codes or internal-server codes as
authentication rejection.

The [Ondo login reference](https://docs.ondoperps.xyz/api-reference/connection/login)
defines `loggedIn` as login acceptance. It lists connection-limit and
duplicate-login errors separately. A production probe on 2026-11-10 presented
a synthetic JWT with an invalid signing method:

```json
{"type":"error","msg":"error parsing jwt: token signature is invalid: signing method HS256 is invalid"}
```

The SDK identifies the `error parsing jwt: ` prefix as credential rejection.
It keeps connection-limit and duplicate-login failures as other server errors.
The callbacks and logs do not include the presented credential.

### Status-only observation

`PerpsWsClient.subscribeStatus(provider, listener)` observes one provider socket without a data subscription.
It returns an idempotent release function synchronously.
The listener immediately receives the current `WsConnectionStatus`, or `null` when the provider does not exist.
This includes unknown provider keys.

```ts
const releaseStatus = ws.subscribeStatus('hyperliquid', (status) => {
  console.log(status)
})
releaseStatus()
```

Registration and release do not create a provider, request discovery, open a socket, acquire a channel, or initiate reconnect.
An observer follows provider creation when a real data or quote consumer subscribes later.
Observers remain separate by provider key.
Multiple registrations remain independent, even with the same callback.

`connected` means that the transport socket is open.
It does not prove channel freshness or authentication.
`reconnecting` includes the initial connection and automatic recovery.
`disconnected` means explicit closure or an exhausted retry budget.
Observation does not recover this state. Call `ws.reconnect(provider)` to request recovery.
The Online indicator and the `/providers` response describe separate concerns.

`ws.close()` silently releases all status-only observers.
It does not send a final status to them.
Later status-only registration throws `PerpsError`, as data subscriptions do after close.
An initialization that completes after close cannot restore observers or create a socket.

Custom `WsProvider` implementations must implement `subscribeStatus(listener: WsStatusListener): () => void`.
The method must report the current transport status synchronously and return an idempotent release function.
It must observe transport transitions without data demand or reconnect.
If the method throws, the SDK logs the failure and that observer receives no transport status.
The failure does not reject a data or quote subscription, and other observers continue.
`WsProviderBase` supplies this method for Hyperliquid, Lighter, and Ondo.
This required contract method is a breaking SDK change for custom providers.

## Architecture

### Package layering

`@lifi/perps-types` is a zero-dependency wire-type package at the base. The core `@lifi/perps-sdk` depends on it. Each provider plugin depends on `@lifi/perps-types` directly and takes the core SDK as a peer dependency — so your project installs exactly one copy of the SDK.

### Credential storage

Every provider persists its trading credentials (agent keys, API keys, session tokens) through a pluggable `StorageAdapter`. The default `localStorageAdapter` encrypts values with AES-GCM before writing to browser `localStorage`, holding the master key as a non-extractable `CryptoKey` handle in IndexedDB — key material is never stored as plaintext. Environments without WebCrypto or IndexedDB degrade to non-persistent sessions rather than plaintext writes. To use another backend, pass a custom adapter as the `storage` option of `hyperliquidProvider()`, `lighterProvider()`, `lighterRhProvider()`, or `ondoProvider()`.

Node.js scripts can use `LocalJSONFileAdapter` from `@lifi/perps-sdk/node`. Pass the adapter as the provider's `storage` option.
The adapter stores credentials in plaintext. Keep the file private and use one adapter instance to write to it.

```ts
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import { hyperliquidProvider } from '@lifi/perps-sdk-provider-hyperliquid'

const storage = new LocalJSONFileAdapter('./.perps-storage.json')
const provider = hyperliquidProvider({ storage })
```

The [`hyperliquid/03-onboarding.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/03-onboarding.ts)
example stores the agent key with `LocalJSONFileAdapter`.

## Examples

The [`examples/`](https://github.com/lifinance/perps-sdk/tree/main/examples)
folder holds type-checked TypeScript examples in the folders below:

- [`hyperliquid/`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid): Hyperliquid, with `hyperliquidProvider()`.
- [`lighter/`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter): Lighter mainnet, with `lighterProvider()`.
- [`lighter-rh/`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter-rh): Lighter on Robinhood Chain, with `lighterRhProvider()`.
- [`ondo/`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo): Ondo, with `ondoProvider()`.

The repository does not include an example folder for Extended.

The folders use a common numbering scheme. Each file stands alone.

| File | Shows |
| --- | --- |
| `01-market-data.ts` | Public reads: providers, markets, an order book, candles, funding history, and a quote. |
| `02-market-stream.ts` | Market WebSocket subscriptions. |
| `03-onboarding.ts` | Terms acceptance and provider setup. |
| `04-deposit.ts` | A deposit to an existing account. |
| `05-account-data.ts` | Reads of the account, positions, orders, fills, activity, portfolio history, and market settings. |
| `06-limit-order.ts` | A post-only limit order: place, read, modify, and cancel. |
| `07-position-lifecycle.ts` | A position with take-profit and stop-loss orders, closed with a reduce-only order. |
| `08-twap-order.ts` | A TWAP order: place and cancel. |
| `09-account-stream.ts` | Account WebSocket subscriptions. |
| `10-withdraw.ts` | A withdrawal to the wallet. |
| `11-isolated-margin.ts` | Margin added to an isolated position. |
| `12-send-asset.ts` | A transfer between perps and spot. |
| `13-revoke-agent.ts` | Revocation of the Hyperliquid agent. |
| `14-error-management-troubleshooting.ts` | Error codes and recovery. |

Some folders do not have each number:

- Lighter and Lighter RH have no revoke example. Their error example is `13-error-management-troubleshooting.ts`.
- Ondo has no `11`, `12`, or `13` example. Its `06-limit-order.ts` does not modify the order, because Ondo has no order modification.

The README of the `examples/` folder gives the prerequisites and a table of
common failures for the providers in the list above.

## Documentation

- [Full documentation](https://public-perps-docs.mintlify.app/)
- [API reference](https://public-perps-docs.mintlify.app/api-reference)
- [Source and issues](https://github.com/lifinance/perps-sdk)
