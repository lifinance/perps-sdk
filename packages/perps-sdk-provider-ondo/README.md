<div align="center">

[![license](https://img.shields.io/github/license/lifinance/perps-sdk)](/LICENSE)
[![npm latest package](https://img.shields.io/npm/v/@lifi/perps-sdk-provider-ondo/latest.svg)](https://www.npmjs.com/package/@lifi/perps-sdk-provider-ondo)
[![npm downloads](https://img.shields.io/npm/dm/@lifi/perps-sdk-provider-ondo.svg)](https://www.npmjs.com/package/@lifi/perps-sdk-provider-ondo)
[![Follow on Twitter](https://img.shields.io/twitter/follow/lifiprotocol.svg?label=follow+LI.FI)](https://twitter.com/lifiprotocol)

</div>

<h1 align="center"><code>@lifi/perps-sdk-provider-ondo</code></h1>

Ondo Perps provider plugin for the [LI.FI Perps SDK](https://public-perps-docs.mintlify.app/). Register it on a `PerpsClient` to trade Ondo perpetuals through the SDK's unified interface.

Ondo authenticates in two stages, both completed client-side. A SIWE (ERC-4361) login — challenge issued by the backend, signed by the user's wallet — yields a JWT session token used for authenticated reads. The package then creates a trading API key via the JWT (`POST /v1/api_keys`) and signs every mutating trade action with it per-request (HMAC-SHA256). None of the wallet's login signature, the JWT, or the API key secret transits the LI.FI backend; the JWT and key are persisted on the client through the storage adapter.

The [`03-onboarding.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/03-onboarding.ts) example completes the SIWE login and stores the session with `LocalJSONFileAdapter`.

## Installation

```bash
pnpm add @lifi/perps-sdk @lifi/perps-sdk-provider-ondo viem@2.58.7
```

## Quick start

```ts
import { createPerpsClient } from '@lifi/perps-sdk'
import { ondoProvider } from '@lifi/perps-sdk-provider-ondo'

const client = createPerpsClient({
  apiKey: 'your-api-key',
  providers: [ondoProvider()],
})
```

The [`01-market-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/01-market-data.ts) example reads the public market data with this provider.

## What this package provides

- `ondoProvider()` — the `PerpsProviderPlugin` for Ondo. It supports SIWE login, account reads, API-key-signed trade actions, and market fee reads.
- `ondoWsProvider()` — the WebSocket provider registered via `new PerpsWsClient(client, { wsProviders: { ondo: ondoWsProvider() } })`: orderbook, trades, candles and market context, plus JWT-authenticated order/fill/position streams.
- `OndoApiClient` — HTTP boundary against Ondo's REST API. Unwraps Ondo's `GenericResponse` envelope, attaches `Authorization: Bearer <JWT>` when a session token is supplied, and surfaces typed errors (`OndoApiError`, `OndoSessionExpiredError`).
- `completeSiweLogin` — signs a SIWE challenge with the user's wallet and exchanges it for an Ondo session token (`OndoAuthToken`).
- `OndoTokenStore` — persists the session token per wallet address and environment via a `StorageAdapter`; expired tokens read back as absent.
- `OndoApiKeyStore` — persists the trading API key per wallet address and environment; the key is created on first use via the JWT (the venue reveals the secret only once) and signs mutating requests thereafter.

Market fee reads use the session to request Ondo's rates for the selected market.
Ondo applies the referral discount to positive perps fees only.
Without a session, market fee reads use the public base tier from `/providers`.
Public quotes always use this base tier.

`OndoApiClient` requires an authenticated request path to start with one `/`.
It rejects requests or responses outside the configured origin and rejects redirects with `PerpsError` (`SDKError`).
A custom `fetchImpl` must honor `redirect: 'manual'` for authenticated requests. This also applies to the Ondo provider's `client.config.fetch`.
The SDK can reject a response after a custom transport returns it. It cannot undo a request that the transport already sent.

## WebSocket market context

The `marketsContext` and `marketContext` channels use two Ondo wire channels:

- `markPricesPerps` gives `markPrice` and `oraclePrice`.
- `fundingRatesPerps` gives `funding`.

A `marketsContext` subscription sends the two subscribe frames with no
`markets` filter. A `marketContext` subscription sends them with
`markets: [marketId]`. The provider emits the context of a market after the
first mark price of that market. Ondo contexts have no `midPrice` property.
The best bid and the best ask are on the `orderbook` channel (`depthBooksPerps`).

The [`02-market-stream.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/02-market-stream.ts)
example subscribes to `marketContext` and the other market channels.

## WebSocket account summaries

`accountSummary` seeds from `/v1/perps/balance` and refreshes after fills and
positions frames. Each balance read belongs to its wallet subscription: after
that subscription is torn down or the provider is closed, pending responses
cannot update a replacement subscription, including one for the same wallet.
The summary shares ref-counted wire subscriptions with `fills` and `positions`.
Pending authentication from a closed provider cannot send login or subscription
frames on a replacement connection or release its shared wire subscriptions.
Authenticated channels reserve their wallet binding while registry and balance
reads are pending, before acquiring wires. Releasing the last wire does not
retire a binding still owned by another pending or active channel. A failed
opening releases only its own reservation, leaving sibling streams intact.

The [`09-account-stream.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/09-account-stream.ts)
example subscribes to `accountSummary` and the other account channels.

## Positions

`getPositions` and the `positions` stream map each Ondo `ApiPosition` row to a
`Position`. `marginUsed` and `initialMarginRequirement` are both the venue
`usedMargin`. `returnOnEquity` is the venue `returnOnEquity` × 100.

The [Ondo Get Positions reference](https://docs.ondoperps.xyz/api-reference/positions/get-positions)
describes `returnOnEquity` as "Return on equity for this position" and states no
unit. A live `positionsPerps` message shows that the field is a fraction of the
entry notional ÷ the current leverage, not of `usedMargin`. For an XAU short with
`netQuantity` `0.035`, `averageEntryPrice` `4045.34`, `leverage` `25` and
`unrealizedPnl` `1.391301`, the venue sent `0.245662…`. That is
`1.391301 ÷ (0.035 × 4045.34 ÷ 25)`. `unrealizedPnl ÷ usedMargin` gives
`0.248103…`, because `usedMargin` follows the mark price.

`provider.remarkPosition` does not keep the venue figure. It calculates the same formula
at the new mark: `unrealizedPnl ÷ (|size| × entryPrice ÷ leverage) × 100`.

The [`05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/05-account-data.ts)
example reads the positions.

## Orders

`getOrders` returns `{ provider, orders, pagination }`. Each `Order` has one
`type` discriminator and one lifecycle `status`:

- `MARKET` and `LIMIT` rows carry `timeInForce` and an optional `price`.
- `STOP_MARKET`, `STOP_LIMIT`, `TAKE_PROFIT_MARKET`, and `TAKE_PROFIT_LIMIT`
  rows carry `triggerPrice` and `triggerCondition`. Limit triggers also carry `limitPrice`.
- `TWAP` rows carry `durationSeconds` and `startedAt`.

Every row carries the venue `orderId`, sizes, side, market, `reduceOnly`, and
creation/update times. Ondo's optional `clientOrderId` and `parentOrderId` remain
separate fields. The mapper omits `explorerLink` because these venue rows carry no transaction hash.

Fills expose the venue rebate as `fee.rebate` when present.
`fee.amount` remains the net amount charged, after the rebate. The amount is
negative when the rebate exceeds the fee.

| Ondo status | SDK status |
| --- | --- |
| `open`, `untriggered` | `OPEN`, or `PARTIALLY_FILLED` when the filled size is positive |
| `fullyfilled` | `FILLED` |
| `canceled` | `CANCELLED`; `statusReason` gives a short display text for the venue `cancelReason` |
| TWAP `running` | `OPEN`, or `PARTIALLY_FILLED` when the filled size is positive |
| TWAP `finished`, `completed` | `FILLED` |
| TWAP `cancelled` | `CANCELLED`; `statusReason` gives a short display text for the venue `twapCancelReason` |
| `pending` | `PENDING` |
| An unknown status | The mapper throws `PerpsError` |

Only an unknown status throws `PerpsError`.

`getOrders({ statuses })` defaults to `ACTIVE_ORDER_STATUSES`: `PENDING`,
`OPEN`, `PARTIALLY_FILLED`, and `TRIGGERED`. An active read uses
`/v1/perps/orders?activeOnly=true` and `/v1/perps/twap/orders/running`.
A terminal read uses `/v1/perps/orders` with no status filter, because the
venue rejects a `status` query. It also uses `/v1/perps/twap/orders/history`.
A mixed filter reads both endpoint groups. In that case, the terminal read
replaces the `activeOnly=true` read.
The provider applies the exact requested status filter after the mapper.

```ts
import { getOrders, OrderStatus } from '@lifi/perps-sdk'

const history = await getOrders(client, {
  provider: 'ondo',
  address,
  statuses: [OrderStatus.FILLED, OrderStatus.CANCELLED],
})
```

`getOrders` returns the regular, trigger, and TWAP rows in one list. The
list starts with the row of the newest `createdAt`. The `createdAt` of a TWAP
row is the venue `startTime`.

A page can hold fewer rows than `limit` while `pagination.hasMore` is `true`.
This occurs when an Ondo endpoint has more rows on a next page. The provider
cannot place the rows of the other endpoints before it reads that page. To get
the next rows, pass the returned cursor unchanged.

`marketId` restricts provider reads to one market. The pagination cursor keeps
each endpoint's position independent. Pass the returned cursor unchanged to
the next request, with the same market and status filter.
The cursor stores unconsumed running TWAP rows from the first snapshot.
Later pages do not read the running feed again.
`getOrder` uses the same order mapper as the list read. After a regular
lookup returns `order_not_found`, it checks `/v1/perps/twap/order/{orderID}`.
WebSocket `orderUpdates.data.orders` includes terminal rows.
`orderUpdates.data.terminated` also contains their ids.
Fills carry no lifecycle status.

The [`05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/05-account-data.ts)
example reads the orders. The
[`06-limit-order.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/06-limit-order.ts)
example places, reads, and cancels one order.

An order with a non-empty `liquidationId` maps to a `RegularOrder` with
`isLiquidation: true`. The Ondo liquidation engine places these orders for the
liquidated account.

Ondo fills do not name the liquidated party, so `Fill.liquidation` stays
absent on Ondo. The venue `isADL` flag marks an auto-deleveraging fill, but it
does not tell which party the venue liquidated. To find the fills of a
liquidation order, match `Fill.orderId` to an order with `isLiquidation`.

## Activity coverage

`getActivity` reports four movement types from Ondo's authenticated REST API:

| Activity type | Endpoint                        | Paging           |
| ------------- | ------------------------------- | ---------------- |
| `FUNDING`     | `/v1/perps/funding_fees`        | cursor           |
| `LIQUIDATION` | `/v1/perps/liquidation_history` | cursor           |
| `DEPOSIT`     | `/v1/wallet/deposits`           | none — full list |
| `WITHDRAWAL`  | `/v1/wallet/withdrawals`        | none — full list |

`/v1/wallet/deposits` and `/v1/wallet/withdrawals` accept no cursor and return
the whole history in one response, so `getActivity` calls each on the first
page only and carries the rows past the page `limit` in the activity cursor.

`asset` on a `DEPOSIT` or a `WITHDRAWAL` is the registry `Asset` resolved by
Ondo's `coin` identity. Read `asset.displaySymbol` for display and `asset.logoURI`
for its icon. A missing registry entry raises an explicit error.
Ondo charges a withdrawal fee in USD (`usdFee`) rather than
in the withdrawn asset, so `WithdrawalActivity.fee` carries `asset: 'USD'` on
a withdrawal where Ondo reports a `usdFee`, and is absent otherwise. A
consumer that formats the fee must read `fee.asset` and never reuse the
withdrawal's own `asset`. A withdrawal Ondo reports as
`failure` or `cancelled` moved no value and is dropped.

A `DEPOSIT` carries `txHash` from Ondo's `txid` when it is not empty. Its
`status` comes from Ondo's `status`: `pending` maps to `PENDING`, and
`confirmed` maps to `CREDITED`. The feed keeps pending deposits.

`getDepositStatus` reads `/v1/wallet/deposits` and finds the deposits whose
`txid` equals `txHash`, without case, on the same chain. The provider converts
the Ondo wire `chainId` to its EVM chain id. The Ondo REST spec shows two forms,
a slug (for example `eth-mainnet`) and the EVM chain id as a string (for
example `'1'`), and the provider accepts both. Only Ethereum, Avalanche C-Chain,
and BNB Smart Chain have an EVM chain id. One transaction can carry several
deposits: the read gives `PENDING` while any of them is pending, and `CREDITED`
when all of them are confirmed. Ondo reports no failed deposit, so the read
never gives `FAILED`. The read gives `undefined` for an empty `txHash`, when no
deposit matches, and for a status that the REST spec does not list.

`getWithdrawableBalances` reads the account's `/v1/account` `withdrawalFeeUSD`
and sets it as `withdrawalFee` on the collateral row. That row is in collateral
units, not USD. The provider uses the USD fee 1:1 because the Ondo collateral
is USDC. Ondo charges the fee in addition to the requested amount, so the row
sets `isFeeDeducted` to `false`.

The [`05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/05-account-data.ts)
example reads the activity. The
[`10-withdraw.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/10-withdraw.ts)
example reads the withdrawable balances and withdraws USDC.

Activity cursors with overflow rows use format version `2`. The provider rejects
older overflow formats instead of treating a display symbol as asset identity.
Restart pagination when the SDK reports this `ValidationError`.

`getActivity` never returns a `TRANSFER` item for Ondo. Ondo's transfer surface
moves value between the `main` and `margin` wallets of one account, and
`TransferActivity` reports movements between two distinct accounts only. A
request that filters for `TRANSFER` alone returns an empty page and makes no
upstream call.

## Available to trade

`getAvailableToTrade` reads the per-market figure from
`/v1/perps/max_order_size` with `buffer=1`, so the SDK applies no safety
margin. The provider reads the `percent100` tier. `maxBidBaseSize` becomes
`buy` and `maxAskBaseSize` becomes `sell`. The venue reports base-asset units,
and the provider converts each side into margin-asset units as
`baseSize × markPrice ÷ leverage`, truncated toward zero. `leverage` comes from `/v1/perps/leverage`
and `markPrice` from `/v1/perps/mark_prices`. A venue `insufficient_margin`
rejection returns `"0"` on both sides. Without a session the method throws
`SetupRequired` (see [Reads without a session](#reads-without-a-session)). Ondo does not
stream this figure, so the `availableToTrade` WebSocket channel stays
unsupported.

The [`05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/05-account-data.ts)
example reads `getAvailableToTrade` with the session from onboarding.

## Referral rebate rate

`getAccount` reads `/v1/account/referral` with the session token.
`config.referralSet` is `true` when a referral code applies to the account.
`config.referralRebateRate` is the current fraction of eligible trading fees
that Ondo credits back to the user. For example, `0.1` is 10%. Ondo sends the
rate as decimal text, for example `"0.05"`, and the provider reads it as a
number. A numeric `rebate` stays unchanged. An explicit `"0"` or `0` gives `0`.

The field is absent in these cases:

- No session is stored, or Ondo rejects the session.
- No referral applies to the account.
- Ondo omits `rebate` from the referral, or `rebate` is not a valid decimal.

The rate is not the builder fee. It is also not the amount that Ondo credited
on a past fill. Fills give that amount as `fee.rebate`.

## Bounded portfolio history

`getPortfolioHistory` with `bounds` reads the `/v1/portfolio/summary/graph`
preset of `range` first. When that graph has no valid point at or before
`bounds.start`, the read requests the next wider preset (`7d`, then `30d`,
then `all`), one request at a time, until a preset has one. Every preset
reports `marginBalance` and the all-time deposit and withdrawal totals on the
same basis, so a wider preset gives comparable equity and transfer data.
Without such a preset, the read returns the native points without an
`opening`. A wider graph read that fails is skipped with a warning, because
the native points are already usable. A rejected session and a caller abort
still reject the read. `volume` stays the `/v1/portfolio/summary` total of
`range`, and a point after `bounds.end` is never returned. The
`@lifi/perps-sdk` README § Portfolio history describes the common contract.

## Reads without a session

A data read throws the session state as a `PerpsError`. A status read returns
it as a value.

These data reads throw: `getWithdrawableBalances`, `getAvailableToTrade`,
`getMarketSettings`, `getPositions`, `getOrders`, `getOrder`, `getFills`,
`getActivity` and `getPortfolioHistory`. Each code names one fact:

| Fact | Code |
| --- | --- |
| No session token is stored for the address. The provider sends no request to Ondo. | `PerpsErrorCode.SetupRequired` |
| Ondo rejected the stored session token. The provider removes that token, so the next read throws `SetupRequired`. | `PerpsErrorCode.Unauthorized` |
| The account has no rows. | No error. The read returns an empty list. |

Ondo opens the account at the SIWE login, so a data read does not throw
`PerpsErrorCode.AccountNotFound`. For both codes, complete the SIWE login to get
a new session. The WebSocket account channels throw `SetupRequired` at
subscribe time when no session is stored.

The [`14-error-management-troubleshooting.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo/14-error-management-troubleshooting.ts)
example reads the `SetupRequired` and `Unauthorized` codes from a read.

A data read removes the session only when the rejected token is still the stored
token. A newer session from a later SIWE login stays in the store.

The action paths use the same codes. `signActions` and the `WITHDRAWAL`
`resolveActionRequest` throw `SetupRequired` when no session is stored, and send
no request to Ondo. When Ondo rejects the stored session, `signActions` removes
that token and throws `OndoSessionExpiredError` (`PerpsErrorCode.Unauthorized`).

These status and flow reads do not throw without a session, or after Ondo
rejects the session. `getAccount` returns an empty account, and `accountExists`
returns `false`. `getDepositFlow` and `getWithdrawFlow` return
`kind: 'setupRequired'`. `getDepositStatus` returns `undefined`.

### WebSocket login rejection

The WebSocket provider sends one `login` op per connection, before the first
private subscribe, and waits for the venue answer. A `loggedIn` frame accepts the
login. An `error` frame whose `msg` starts with `error parsing jwt: ` rejects the
presented token. The provider then removes that token from the store when it is
still the stored token, stops every private subscription of the bound address
with `PerpsErrorCode.Unauthorized`, and removes those wires from reconnect
replay. Public subscriptions continue. A `loggedIn` frame followed by a later
`error parsing jwt: ` frame on the same connection is a venue-side session
invalidation and gets the same treatment.

The connection-limit errors `already logged in on this connection` and `account
already has too many connections` keep the stored session and stop the private
subscriptions with `PerpsErrorCode.ThirdPartyError`. When no answer arrives
within 10 seconds, the provider stops the private subscriptions with
`PerpsErrorCode.TimeoutError` and cycles the connection. A new `subscribe` call
after a SIWE login reads the current session and sends a new `login` op.

## Environments

Production `https://api.ondoperps.xyz` is the default; the sandbox `https://api.ondoperps-sandbox.xyz` can be selected by passing its base URL.

## Examples

The [`examples/ondo/`](https://github.com/lifinance/perps-sdk/tree/main/examples/ondo)
folder holds type-checked examples for this provider. It has the files
`01-market-data.ts` to `10-withdraw.ts` and
`14-error-management-troubleshooting.ts`. Ondo has no isolated margin, no
`sendAsset`, and no revoke action, so the folder has no `11`, `12`, or `13`
example. The `@lifi/perps-sdk` README § Examples describes the numbered file
set.

## Documentation

- [`@lifi/perps-sdk` README](https://www.npmjs.com/package/@lifi/perps-sdk) — client setup, options, and the WebSocket API
- [Full documentation](https://public-perps-docs.mintlify.app/)
- [API reference](https://public-perps-docs.mintlify.app/api-reference)
- [Source and issues](https://github.com/lifinance/perps-sdk)
