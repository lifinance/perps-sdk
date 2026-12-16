<div align="center">

[![license](https://img.shields.io/github/license/lifinance/perps-sdk)](/LICENSE)
[![npm latest package](https://img.shields.io/npm/v/@lifi/perps-sdk-provider-lighter/latest.svg)](https://www.npmjs.com/package/@lifi/perps-sdk-provider-lighter)
[![npm downloads](https://img.shields.io/npm/dm/@lifi/perps-sdk-provider-lighter.svg)](https://www.npmjs.com/package/@lifi/perps-sdk-provider-lighter)
[![Follow on Twitter](https://img.shields.io/twitter/follow/lifiprotocol.svg?label=follow+LI.FI)](https://twitter.com/lifiprotocol)

</div>

<h1 align="center"><code>@lifi/perps-sdk-provider-lighter</code></h1>

Lighter provider plugin for the [LI.FI Perps SDK](https://public-perps-docs.mintlify.app/). Register it on a `PerpsClient` to trade Lighter perpetuals through the SDK's unified interface; signing runs through a bundled Go WASM signer.

## Installation

```bash
pnpm add @lifi/perps-sdk @lifi/perps-sdk-provider-lighter viem@2.58.7
```

## Quick start

```ts
import { createPerpsClient } from '@lifi/perps-sdk'
import { lighterProvider, lighterRhProvider } from '@lifi/perps-sdk-provider-lighter'

const client = createPerpsClient({
  apiKey: 'your-api-key',
  providers: [lighterProvider(), lighterRhProvider()],
})
```

Each factory owns its deployment's endpoints, zkLighter signing chain id and collateral asset, and creates its own WASM signer, API-key store and read-only token manager. Registering both keeps their keys, tokens and caches separate.

The [`lighter/01-market-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/01-market-data.ts) and [`lighter-rh/01-market-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter-rh/01-market-data.ts) examples read the public market data of each deployment.

## Portfolio value

Account summaries and the current portfolio-history anchor include Lighter's settlement equity (`total_asset_value`), every spot-route holding, and the marked USD value of non-settlement margin-route holdings. Settlement margin is already included in equity and is not added again. The deployment's settlement metadata distinguishes USDC on mainnet from USDG on Robinhood chain.

WebSocket account summaries retain spot and margin quantities from account snapshots and balance updates, and revalue non-settlement holdings on spot-market price updates. Assets without a matching spot price retain a zero USD value. These holdings do not change available margin or trading capacity.

The [`05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/05-account-data.ts) example reads the account summary over REST. The [`09-account-stream.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/09-account-stream.ts) example subscribes to it over WebSocket.

## Portfolio history without bounds

Without `bounds`, Lighter and Lighter RH request one extra bucket for `24h`, `7d`, and `30d`. If the venue returns a valid snapshot at or before the range start, `points[0]` holds that snapshot instead of `opening`. The first point has zero `pnl` and `netTransfers`. The `volume` spans the first point through the last point.

## Bounded portfolio history

`getPortfolioHistory` with `bounds` keeps the resolution of `range` (`1h` for `24h` and `7d`, `1d` for `30d` and `all`) and reads `/api/v1/pnl` with `start_timestamp` one bucket before `bounds.start` and `end_timestamp` at `bounds.end`, both in Unix seconds. A `start_timestamp` below 0 becomes 0, because the venue takes no earlier start. The standard finite ranges send `count_back` plus one (`25`, `169`, `31`), so the snapshot before the start is in the response. `all` keeps `count_back` 1000. Lighter documents `count_back` as a sizing hint for a `start_timestamp` of 0: an explicit range takes precedence, so bounds wider than `range` are not cut. The venue keeps `1h` snapshots for the last 10 days, so a `24h` or `7d` read with an older `end` has no samples. Both deployments (`lighterProvider` and `lighterRhProvider`) share this read.

The latest valid snapshot at or before `bounds.start` is the `opening`. For a 30D start after midnight, the daily snapshot of that midnight is the opening, and the next midnight snapshot is the first point. `volume` is the venue volume between the first and the last retained snapshot. The account values keep their anchor: the last fetched snapshot equals the current `portfolioValue`, so an `end` in the past shifts every account value by the change since that snapshot. The `@lifi/perps-sdk` README § Portfolio history describes the common contract.

## API key storage

Setup registers an API key user-side; the bundled WASM signer uses it to sign orders locally. Key material is persisted through a `StorageAdapter` — the default adapter encrypts values with AES-GCM before writing to browser `localStorage`, holding the master key as a non-extractable `CryptoKey` handle in IndexedDB, so key material is never stored as plaintext. Pass `storage` to use another backend:

```ts
lighterProvider({ storage: myStorageAdapter })
```

The [`lighter/03-onboarding.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/03-onboarding.ts) and [`lighter-rh/03-onboarding.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter-rh/03-onboarding.ts) examples register the API key and store it with `LocalJSONFileAdapter`. Each deployment uses its own storage file.

## Referral and read authentication

Lighter applies a referral code permanently at sign-up. Any code on the account therefore satisfies `SET_REFERRAL`, whichever integrator owns it.

The `SET_REFERRAL` action uses a short-lived standard token. It first reads the referral code Lighter reports for the address. When Lighter reports a code, the action stores that code with the local API key and sends no `referral/use` request. When Lighter reports no code, the action sends the request and stores the code it sent. Lighter code `41003` on a non-5xx response answers that the account already carries a code, so the action stores the marker and reports no result. When Lighter accepts the request, the action reports an `Accepted` result. A parseable rejection code on a non-5xx response gives a `Failed` result with the venue `message`, and the mapped `errorCode` (`ExchangeRejected` when no mapping exists). A transport failure, HTTP 5xx, or response without a valid integer result code reports `Indeterminate`, because the SDK cannot tell if Lighter applied the code; it does not mark the referral applied or retry the request. A failed read of the applied code sends the request and lets Lighter decide.

`getAccount` reports `referralPresent: true` when the local key record carries a marker. It does not send a read-only token to a referral endpoint. A key record from an earlier package version has no marker, so `getAccount` reports `referralPresent: false` until the `SET_REFERRAL` action runs again. A `REGISTER_API_KEY` action keeps the marker on the new key record.

Before `getAccount` starts an authenticated read, it compares the local public key with the registered Lighter public key. A missing or different key prevents token creation and authenticated reads. If Lighter returns code `61006` for a read-only token, the provider creates one replacement and retries the read once. REST responses with HTTP `401`, HTTP `403`, or code `20013` do not remove or replace the token.

The WebSocket path is different. A private wire subscribe carries the resolved token. Lighter answers a rejected token with code `20013` in one of two forms:

- `{"error":{"code":20013,"message":"invalid auth: <channel>"}}` for an invalid token.
- `{"error":{"code":20013,"message":"invalid auth: invalid api token: <channel>"}}` for an expired or revoked read token.

The provider accepts a `20013` message as a rejection only when it starts with `invalid auth: ` and ends with `: <channel>` for a private wire that carried a token. It only logs other `20013` messages. The WebSocket provider stops every private subscription that presented that token with `PerpsErrorCode.Unauthorized`, removes those wires from reconnect replay, and reports the token to `rejectAuthToken` on the registered `lighterProvider()`. The next `resolveAuthToken` call does not return a rejected token: it replaces a rejected read-only token through the same path as a `61006` revocation, and it signs a new standard token. The wallet signer and the trading API key stay in storage. A standalone `lighterWsProvider({ resolveAuthToken })` keeps its own rejected-token list and throws `Unauthorized` while the resolver returns a rejected token.

Lighter does not evict API keys through `onExecuteResults`. A failed action alone does not establish that the stored key is invalid; the registered-public-key check determines whether authenticated operations may use it.

Each provider instance shares one request hold across its Lighter API clients, polls, and token-management requests. An HTTP `429` or HTTP `405` response starts the hold and fails at once with `RateLimitExceeded`. The provider does not retry that request. The provider uses `Retry-After` when Lighter supplies it, up to a maximum of five minutes. Otherwise, the hold lasts 60 seconds. All Lighter requests from that provider fail before network dispatch until the hold expires. Separate provider instances do not share a hold.

A `lighterWsProvider()` reads the account index for an account channel through the `lighterProvider()` or `lighterRhProvider()` registered for its provider key. That read uses the REST host and the request hold of the registered provider. A standalone `lighterWsProvider()` reads the account index from its `restUrl` option, or from mainnet without that option, and has its own hold.

## Activity asset identity

Deposit, withdrawal, and transfer rows carry a registry `Asset`.
The provider resolves each numeric `asset_id` by its primary registry ID.
Read `asset.displaySymbol` for display and `asset.logoURI` for its icon.
An unresolved identity raises a stale or mis-keyed registry error.
`Fee.asset` remains a string.

Activity cursors with overflow rows use format version `2`. The provider rejects
older overflow formats instead of treating a display symbol as asset identity.
Restart pagination when the SDK reports this `ValidationError`.

## Deposit status

A deposit row from `getActivity` carries `txHash` from the venue `l1_tx_hash` and `status` from the venue `status`.
An empty `l1_tx_hash` gives no `txHash`. A status that Lighter does not document gives no `status`.

| Lighter status | `DepositStatus` |
| --- | --- |
| `pending` | `PENDING` |
| `completed` | `CREDITED` |
| `failed` | `FAILED` |
| `claimable` | `FAILED` |

Lighter does not define `claimable` for a deposit. The zkLighter contract returns a cancelled deposit to the L1 pending balance (`cancelOutstandingDepositsForDesertMode`), and the owner claims it with `withdrawPendingBalance`.
Lighter `withdraw_history` also uses `claimable` for funds in that pending balance. The deposit does not credit the account, so the provider reports `FAILED`.

`getDepositStatus` reads `/api/v1/deposit/history` with the account index, the L1 address, and the auth token.
It reads the next page with `cursor` until a row matches or the history ends.
A row matches when its `l1_tx_hash` equals `txHash` in any letter case. The read does not filter by `chainId`.
The read gives `undefined` when no row matches, and when Lighter has no account for the address.
For an account without an auth token, the read throws `SetupRequired`.
Both deployments (`lighterProvider` and `lighterRhProvider`) share this read.

## WASM signer loading

The package vendors Lighter's `web-wasm/main.wasm`, not the separate `wasm/` build. Market IDs retain the upstream integer range. The SDK passes order IDs as decimal strings. It also uses decimal strings for the create-order amount, price, and trigger price.

`wasm/lighter-signer.manifest.json` preserves the upstream build manifest. It records the source commit, source-tree hash, Go version, binary hash, runtime hash, and exports. The package build checks the binary and runtime hashes against that manifest.

Signer-global cleanup uses the manifest's export names. The package build also signs through the built ESM and CommonJS packages. Negative checks reject an altered binary or runtime with an unchanged manifest.

The Go signer binary ships as a separate asset that the package resolves itself. The ESM build uses `new URL('../../wasm/lighter-signer.wasm', import.meta.url)`. Webpack, Turbopack, and Vite production builds rewrite this expression into an emitted asset URL. Node reads the installed binary from disk. The loader checks the WASM preamble of the response. Vite's dependency optimizer can relocate the package into `.vite/deps`, which invalidates the static URL. The loader then resolves the asset through the bundler's own asset pipeline.

Go's `wasm_exec.js` ships inside a generated initializer that compiles into both CommonJS and ESM. Package imports do not initialize Go or install its globals. `loadLighterWasm()` initializes the runtime after reading the binary, so callers can install required polyfills after import. The package evaluates no script text.

Under a Content Security Policy, `script-src` must include `'wasm-unsafe-eval'` so the browser can run `WebAssembly.instantiate`. `'unsafe-eval'` is not required.

Applications need no `optimizeDeps.exclude`, no `?url`/`?raw` imports, no `public/` copy step, no caller-supplied URL and no bundler configuration. `loadLighterWasm()` is exported for hosts that want to load the signer before the user's first trade:

```ts
import { loadLighterWasm } from '@lifi/perps-sdk-provider-lighter'

await loadLighterWasm()
```

Each example with a signed action calls `loadLighterWasm()` first, for example [`06-limit-order.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/06-limit-order.ts).

## Consumer verification

Run these commands from the repository root:

```sh
pnpm --filter @lifi/perps-sdk-provider-lighter exec playwright install chromium
pnpm --filter @lifi/perps-sdk-provider-lighter test:consumers
```

On Linux systems without browser libraries, use `playwright install --with-deps chromium` for the installation step.

The four Next targets execute the client probe in headless Chromium. They cover development and production with webpack and Turbopack. Browser exceptions, failed probes, missing results, and invalid WASM responses fail the checks. The checks also verify the emitted asset and its chunk reference.

Playwright is a development dependency. SDK consumers do not need it.

## Order reads

`getOrders` returns `{ provider, orders, pagination }`. Each order belongs to the `Order` union.
The `type` field selects `RegularOrder`, `TriggerOrder`, or `TwapOrder`.
Every row includes its lifecycle `status`, original size, remaining size, filled size, side, and timestamps.
Trigger rows include `triggerPrice`, a derived `triggerCondition`, and `limitPrice` from the venue `price`.
On a market trigger, `limitPrice` is the slippage-adjusted limit price that Lighter holds.
TWAP rows include `durationSeconds` and `startedAt`. TWAP children are regular orders with a `parentOrderId`.

`orderId` contains the venue `order_index`. `clientOrderId` contains the nonzero `client_order_index`.
`parentOrderId` contains `parent_order_id` when the venue supplies it.
Lighter order rows contain no transaction hash, so `explorerLink` stays absent.
`getOrder` uses the same mapper and accepts a venue id or a `client_order_index:<index>` reference.

| Lighter status | SDK status |
| --- | --- |
| `in-progress` | `ACCEPTED` |
| `pending` | `OPEN` |
| `open` with `trigger_status: parent-order` | `PENDING` |
| `open` with a positive filled amount | `PARTIALLY_FILLED` |
| `open` | `OPEN` |
| `triggered` | `TRIGGERED` |
| `filled` | `FILLED` |
| `canceled` and documented cancellation variants | `CANCELLED` |
| `canceled-expired` | `EXPIRED` |

Cancelled rows give a short display text for the venue status in `statusReason`, not the venue status code.
Only an unknown status throws `PerpsError`.

```ts
import { getOrders, OrderStatus } from '@lifi/perps-sdk'

const history = await getOrders(client, {
  provider: 'lighter',
  address,
  statuses: [OrderStatus.FILLED, OrderStatus.CANCELLED, OrderStatus.EXPIRED],
})
```

The [`05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/05-account-data.ts) example reads the orders. The [`06-limit-order.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/06-limit-order.ts) example reads one order by its placement reference.

Without `statuses`, the provider requests `PENDING`, `OPEN`, `PARTIALLY_FILLED`, and `TRIGGERED`.
An empty status list returns no orders.
Active filters use `accountActiveOrders`. Terminal filters use `accountInactiveOrders`.
A mixed filter reads both endpoints. Running and finished TWAP parents use these same reads.
Active reads return the complete snapshot and do not apply `limit` or `cursor`.
History reads apply `limit` and `cursor`; the response retains the venue continuation cursor even when filtering removes rows.
WebSocket order updates contain `{ orders, terminated }`, including terminal order rows and their ids.

## Position leverage and return on equity

`Position.leverage` shows `100 ÷ initial_margin_fraction`, rounded half-up directly to one decimal place.
`Position.initialMarginFractionBps` retains the exact integer basis-point IMF as a decimal string.
For example, a 15x request stores IMF `'667'`. The account percent is `'6.67'`, and the position display leverage is `'15'`.

`getMarketSettings` returns `isDefault: true` and the market defaults for `marginMode` and `leverage` in three cases:

- The address has no Lighter account.
- The account has no position row for this market.
- The row has a zero or negative `initial_margin_fraction`.

A positive `initial_margin_fraction` indicates a stored setting.
The provider then omits `isDefault`, even when the values match the defaults.

`getMarketSettings` returns three distinct values:

- `leverage`: the request-compatible value for `UPDATE_LEVERAGE`. The provider rounds stored leverage to two decimal places.
- `displayLeverage`: the leverage that the provider rounds to one decimal place directly from the IMF.
- `initialMarginFractionBps`: the exact initial margin fraction (IMF) in basis points, as an integer string.

Call `provider.isLeverageEqual(requested, reportedSettings)` to compare the request with the native setting.
The comparison does not impose a decimal-place limit on the requested leverage.
It rejects invalid requested leverage, a zero requested IMF, and a missing or invalid reported IMF.
It compares the encoded integer IMF with `initialMarginFractionBps`. It does not use order or display leverage as proof of the stored setting.

Our API accepts leverage changes with up to two decimal places. The backend rejects higher precision.
This submission policy does not apply to reading existing settings or comparing their IMF.
Display rounding does not change the stored setting.

`provider.calculateRoe(position)` uses `unrealizedPnl ÷ (|size| × entryPrice × initialMarginFractionBps ÷ 10000) × 100`.
`provider.remarkPosition(position, markPrice)` retains the IMF and display leverage at each mark.
Without a usable IMF, the provider leaves ROE absent rather than substituting display leverage.
`initialMarginRequirement` and cross `marginUsed` continue to use the original IMF.

For IMF `'700'`, display leverage is `'14.3'`. A position with size `'1'` and entry price `'100'` has these results:

| Mark price | Unrealized PnL | SDK ROE (%) |
| --- | --- | --- |
| 107 | 7 | 100 |
| 114 | 14 | 200 |

The [`07-position-lifecycle.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/07-position-lifecycle.ts) example sets an isolated leverage setting with `UPDATE_LEVERAGE` and then opens a position.

## Fill and trade prices

`Fill.price` shows the venue `price` of the trade, with one exception.
Lighter reports a `price` of zero on a `deleverage` trade, on mainnet and on Robinhood chain.
The `usd_amount` of that trade holds the execution notional.
Thus the provider sets `Fill.price` to `usd_amount` divided by `size`.
The division rounds half-up to 40 decimal places.
`Fill.realizedPnl` uses the same price.

A `deleverage` trade with a non-zero `price` keeps the venue value.
If the provider cannot divide `usd_amount` by `size`, `Fill.price` shows the venue `price`.

The `trades` WebSocket channel uses the same rule for the `price` of a public trade.
Lighter sends `deleverage` trades on the public `trade/{market_id}` channel with a `price` of zero.
Thus the `price` of a `deleverage` trade on the `trades` channel is also `usd_amount` divided by `size`.

## Liquidations

A Lighter order of type `liquidation` maps to a `MARKET` `RegularOrder` with
`isLiquidation: true`.

Lighter marks a forced trade with the trade `type`. The liquidation engine
sends the order of the liquidated account as the taker. Thus `Fill.liquidation`
is set on the taker fill only, on mainnet and on Robinhood chain:

| Trade `type` | `Fill.liquidation.method` |
| --- | --- |
| `liquidation`: a partial liquidation on the order book | `MARKET` |
| `deleverage`: a takeover by the LLP, or auto-deleveraging | `DELEVERAGE` |

The maker fill of a forced trade carries no `liquidation`. A `trade` row and a
`market-settlement` row also carry none. Lighter reports no mark price on a
trade, so `markPrice` stays absent.

## Market TP/SL slippage

A Lighter market TP/SL order needs a slippage-adjusted limit price: the lowest fill for a sell, or the highest fill for a buy.
`getProviders` gives the slippage range in `Provider.rules.orders.trigger.marketSlippagePct`. `LIGHTER_MARKET_SLIPPAGE_PERCENT` holds the same range. Its `min`, `max`, `step`, and `default` are `'1'`, `'10'`, `'0.01'`, and `'1'`, in percent.
Keep the slippage percent from `min` to `max`.
Calculate the price with `snapOrderPrice(sdk, market, calculateSlippagePrice(triggerPrice, slippagePercent, isBuy))` from `@lifi/perps-sdk`, where `isBuy` is `true` for a buy trigger order.
`calculateSlippagePrice` multiplies `triggerPrice` by `1 + slippagePercent / 100` for a buy and divides it by that value for a sell.
`snapOrderPrice` rounds the result half-up to the market `priceDecimals`, and throws a `ValidationError` for a market without `priceDecimals`.
Send the result as the `limitPrice` of a `MARKET` trigger leg.

A Lighter modify cannot change the order type, so `Provider.rules.orders.trigger.modifyChangesType` is `false`.

The [`07-position-lifecycle.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/07-position-lifecycle.ts) example sends a `limitPrice` on each market TP/SL leg.

## Grouped orders

A TP/SL that the user attaches to a new entry order goes to Lighter as one grouped transaction.
The backend builds it as a `PLACE_ORDER` step with `SigningMethod.WASM_BLOB`. No new `ActionType` exists for it.
The signer tells a grouped step from a single order by the `grouping_type` field of `wasmSignParams`.
`isLtGroupedOrderStep(action, wasmSignParams)` gives that test.

The `wasmSignParams` of a grouped step hold the `LtCreateGroupedOrdersWasmParams` fields and the `nonce` of the transaction.
The type omits `nonce`, as `LtCreateOrderWasmParams` does. The backend sends it with every WASM step, and the signer reads it from `wasmSignParams`.

| Field | Value |
| --- | --- |
| `grouping_type` | `LT_GROUPING_TYPE_OTO` (`1`), `LT_GROUPING_TYPE_OCO` (`2`), or `LT_GROUPING_TYPE_OTOCO` (`3`) |
| `orders` | The orders of the group, parent first. Each order has the `LtCreateOrderWasmParamsBase` fields of a single order. |
| `integrator_account_index`, `integrator_taker_fee`, `integrator_maker_fee` | The integrator fields of the whole transaction, as on a single order |
| `nonce` | The nonce of the whole transaction. The backend sends it on every WASM step. |

An OTO group holds the parent and one child. An OTOCO group holds the parent, then a take-profit child and a stop-loss child.
A child has `base_amount` `0`, the opposite `is_ask` of the parent, and `reduce_only` `true`. It takes the filled size of the parent.
The signer passes the orders to `_signCreateGroupedOrders` in the given sequence.
The bundled WASM signer owns the group rules (`ValidateOTO`, `ValidateOCO`, `ValidateOTOCO` in `lighter-go`), as it owns the field rules of a single order.
It rejects an unknown `grouping_type`, an empty `orders` list, or an order count that does not match the grouping type with `SignatureInvalid` before it signs.
A missing or malformed order field fails with `ValidationError` before the WASM call, as on a single order.
A `grouping_type` of `null` fails the same way.

The signed transaction of a grouped step has the transaction type `LT_TX_TYPE_CREATE_GROUPED_ORDERS` (`28`).
A `PLACE_ORDER` step without `grouping_type` keeps the transaction type `LT_TX_TYPE_CREATE_ORDER` (`14`).
`resolveLtTxType(action, wasmSignParams)` gives the transaction type of a step. `LT_TX_TYPE_BY_ACTION` gives the transaction type of an action that is not grouped.

Lighter reports a child of a grouped order as its own order row with `parent_order_id`.
While the parent rests, the child has `trigger_status` `parent-order` and an `initial_base_amount` of `0`.
`getOrders` and the WebSocket `orderUpdates` channel map such a row to a `TriggerOrder` with `parentOrderId` and the status `PENDING`.

The [`07-position-lifecycle.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter/07-position-lifecycle.ts) example attaches a take-profit and a stop-loss to the entry order.

## Examples

Two folders hold type-checked examples for this package:

- [`examples/lighter/`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter) uses `lighterProvider()` on Lighter mainnet.
- [`examples/lighter-rh/`](https://github.com/lifinance/perps-sdk/tree/main/examples/lighter-rh) uses `lighterRhProvider()` on Robinhood Chain, with USDG collateral.

Each folder has the files `01-market-data.ts` to `13-error-management-troubleshooting.ts`. The `@lifi/perps-sdk` README § Examples describes the numbered file set.

## Documentation

- [`@lifi/perps-sdk` README](https://www.npmjs.com/package/@lifi/perps-sdk) — client setup, options, and the WebSocket API
- [Full documentation](https://public-perps-docs.mintlify.app/) — the exported surface, the auth-token model, and the browser/Vite WASM configuration
- [API reference](https://public-perps-docs.mintlify.app/api-reference)
- [Source and issues](https://github.com/lifinance/perps-sdk)
