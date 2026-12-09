<div align="center">

[![license](https://img.shields.io/github/license/lifinance/perps-sdk)](/LICENSE)
[![npm latest package](https://img.shields.io/npm/v/@lifi/perps-sdk-provider-hyperliquid/latest.svg)](https://www.npmjs.com/package/@lifi/perps-sdk-provider-hyperliquid)
[![npm downloads](https://img.shields.io/npm/dm/@lifi/perps-sdk-provider-hyperliquid.svg)](https://www.npmjs.com/package/@lifi/perps-sdk-provider-hyperliquid)
[![Follow on Twitter](https://img.shields.io/twitter/follow/lifiprotocol.svg?label=follow+LI.FI)](https://twitter.com/lifiprotocol)

</div>

<h1 align="center"><code>@lifi/perps-sdk-provider-hyperliquid</code></h1>

Hyperliquid provider plugin for the [LI.FI Perps SDK](https://public-perps-docs.mintlify.app/). Register it on a `PerpsClient` to trade Hyperliquid perpetuals through the SDK's unified interface.

## Installation

```bash
pnpm add @lifi/perps-sdk @lifi/perps-sdk-provider-hyperliquid viem@2.58.7
```

## Quick start

```ts
import { createPerpsClient } from '@lifi/perps-sdk'
import { hyperliquidProvider } from '@lifi/perps-sdk-provider-hyperliquid'

const client = createPerpsClient({
  apiKey: 'your-api-key',
  providers: [hyperliquidProvider()],
})
```

The [`01-market-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/01-market-data.ts)
example reads the public market data with this provider.

## Account boundary

A Hyperliquid account exists only after its first deposit. `accountExists`
returns `false` before then. Account-scoped HTTP reads — `getAccount`,
`getWithdrawableBalances`, `getAvailableToTrade`, `getMarketSettings`,
`getPositions`, `getOrders`, `getOrder`, `getFills`, `getActivity`, and
`getPortfolioHistory` — throw `PerpsErrorCode.AccountNotFound` for that wallet.
The `orderUpdates`, `fills`, `positions`, `spotBalances`, `accountSummary`, and
`availableToTrade` WebSocket subscriptions reject with the same error before
opening a venue channel.

Public market reads and the deposit flow remain available before account
creation. Existing accounts with no positions, orders, fills, or activity
return their normal empty data.

The [`03-onboarding.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/03-onboarding.ts)
example stops setup until the account exists. The
[`04-deposit.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/04-deposit.ts)
example makes the deposit.

## Bounded portfolio history

`getPortfolioHistory` with `bounds` reads the same one `portfolio` request
and keeps the account scope: `perpDay`, `perpWeek`, `perpMonth`, and
`perpAllTime` for a per-dex collateral account, and `day`, `week`, `month`,
and `allTime` for a unified or portfolio-margin account. The native preset of
`range` supplies the samples when it has a valid sample at or before
`bounds.start`. Otherwise the read takes the samples of the narrowest wider
preset of the same scope that has one. The account values of every preset
share one basis, and the ledger read covers the retained samples, so a wider
preset gives comparable equity and transfer data. Without such a preset, the
read returns the native samples without an `opening`. A wider preset that
the venue did not send is skipped. A wider preset whose PnL samples match no
account-value timestamp is skipped with a warning, because the native
samples are already usable.

The ledger read starts at the first returned sample, the `opening` when
present, and movements at that timestamp do not count. `volume` stays the
native preset total. A sample after `bounds.end` is never a point. The
`@lifi/perps-sdk` README § Portfolio history describes the common contract.

## Agent key storage

Setup registers an agent keypair whose private key signs orders locally, so trading needs no per-order wallet popups. The agent key authorizes trading only — it cannot withdraw funds.

The keypair is persisted through a `StorageAdapter`. The default adapter encrypts values with AES-GCM before writing to browser `localStorage`, holding the master key as a non-extractable `CryptoKey` handle in IndexedDB, so key material is never stored as plaintext. Pass your own `StorageAdapter` as the `storage` option of `hyperliquidProvider()` to use a different backend — a custom adapter bypasses this encryption and is responsible for protecting the key at rest.

After a `REVOKE_SESSION_AGENT` result is `Submitted` or `Accepted`, the provider removes the local agent key so it is no longer used for signing. `Submitted` is an acknowledgement, not proof of venue revocation. An `Indeterminate` or `Failed` revoke keeps the key; a refused revoke does not mean the credential itself was refused.

The [`03-onboarding.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/03-onboarding.ts)
example approves the agent and stores its key with `LocalJSONFileAdapter`. The
[`13-revoke-agent.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/13-revoke-agent.ts)
example revokes the agent.

## Live portfolio valuation

`spotBalances` and `accountSummary` subscriptions own their shared price feeds;
neither requires a separate `marketsContext` subscriber. Price
updates revalue the latest spot snapshot without waiting for another balance
frame. Releasing another market consumer does not interrupt portfolio pricing.

For a held token with a listed spot market, balance and summary emissions wait
for its first price rather than reporting a zero USD value. Tokens without a
listed market retain their unpriced balances. In every account mode,
`accountSummary` adds the spot balances to `portfolioValue`, and the first
summary waits for both the spot state and the clearinghouse state. For unified
and portfolio-margin accounts, `availableMargin` adds each spot margin token's
total minus its hold. A hold above the token's total reduces the sum. If a
WebSocket frame contains an invalid margin amount, the summary retains the
last valid available margin until the next valid amount. A provider without an
SDK client cannot read the account mode, so its `accountSummary` reports the
perps equity only.

The [`09-account-stream.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/09-account-stream.ts)
example subscribes to the `accountSummary` and the other account channels.

## Ledger asset identity

Transfers, fees, and rewards carry the backend registry `Asset`, including its logo, numeric `id`,
and optional `l1Address`. A Hyperliquid ledger row moves a spot asset, and its
`token` field holds the bare spot symbol. The mapper resolves that symbol in
the spot asset registry, which the HIP-1 ticker auction keeps unique. The
registry holds only the tokens of listed spot pairs. The mapper skips a row
whose symbol is not in the registry. It warns once per provider key while the
warning remains in the cache. The mapper never fabricates an asset. Missing
collateral raises a stale or mis-keyed registry error.

The fixed-USDC `deposit` and `withdraw` deltas resolve the registry `Asset`
by reserved spot token index `0`. Their `usdc` field identifies the venue's
collateral, not an arbitrary token. Consumers read `asset.displaySymbol` and
`asset.logoURI` on every ledger activity without a string exception.
`Fee.asset` remains a display string.

### Hyperliquid ledger coverage

The following table enumerates the ledger variants in the
[primary WebSocket definitions](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/subscriptions#data-type-definitions).
The [exchange API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint)
also documents `sendAsset`. Its ledger wire type is `send`.
The [spot metadata API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint/spot)
defines token indices and `tokenId`.

| Delta | Activity or explicit exclusion |
| --- | --- |
| `spotTransfer` | Transfer between distinct accounts. Resolve the bare token symbol. |
| `send` | Transfer between distinct accounts. Resolve the bare token symbol. A same-account move between spot and perps is an `INTERNAL_TRANSFER`. |
| `internalTransfer` | USDC transfer between distinct accounts; resolve token index `0`. |
| `subAccountTransfer` | USDC transfer between master and subaccount addresses; resolve token index `0`. |
| `deposit` | Deposit with the USDC registry asset at token index `0`. |
| `withdraw` | Withdrawal with the USDC registry asset at token index `0`. |
| `liquidation` | Liquidation with resolved positions. |
| `accountClassTransfer` | `INTERNAL_TRANSFER` between spot and perps. Resolve collateral token index `0` and retain `usdc`. |
| `vaultCreate` | Excluded: vault creation and capital allocation require a vault activity model. |
| `vaultDeposit` | Outbound USDC transfer to the vault; resolve token index `0` and use `usdc`. For a query of the vault account, the mapper skips the row. |
| `vaultDistribution` | Excluded: a vault distribution requires vault identity and investment semantics. |
| `vaultWithdraw` | USDC transfer from the vault to the user; use `netWithdrawnUsd` and preserve accounting fields in `meta`. |
| `vaultLeaderCommission` | Excluded: commission income is not a transfer instruction and lacks a source counterparty. |
| `spotGenesis` | Excluded: token allocation has no source counterparty. |
| `rewardsClaim` | `REWARD` income with the resolved token asset and unchanged amount. |
| `cStakingTransfer` | `INTERNAL_TRANSFER` between spot and staking. Resolve `token` and retain `amount`. |
| `borrowLend` | `INTERNAL_TRANSFER` between spot and borrow-lend. Resolve `token` and retain `amount`, `meta.operation`, and `meta.interestAmount`. |
| `gossipPriorityGasAuction` | `FEE` charge with the resolved token asset and unchanged amount. |
| `accountActivationGas` | `FEE` charge with the resolved token asset and unchanged amount. |

Fee and reward activities keep the original delta type in `meta.ledgerType`.
Their amount retains the venue decimal string, including its precision.
`FEE` identifies a charge, and `REWARD` identifies income. Neither activity
has a counterparty, direction, or market. Embedded trade, transfer, and
withdrawal fees retain their current representation without duplicate activities.
For a zero hash, the mapper uses `<delta type>:<token>:<amount>:<ISO time>`
as the activity id and omits the explorer link.

The mapper excludes a fee or reward row without a string `token` and a string
`amount`.

Vault withdrawal direction follows the queried account: inbound for the user,
outbound for the vault. The documented `vaultDeposit` payload has no depositor
field. For a query of the vault account, the mapper skips that row and retains
the other rows. It warns about the missing depositor once per provider key
while the warning remains in the cache. Depositor-account queries map normally.
Portfolio transfer history keeps unavailable coverage for the vault-side row.

`TRANSFER` describes movements between distinct accounts and requires a counterparty.
The mapper excludes same-account `spotTransfer` rows.
It also excludes a same-account `send` row unless the row moves value between spot and perps.
`INTERNAL_TRANSFER` describes movements between balances of the queried account, without a counterparty or `IN`/`OUT` direction.
Its balance identifiers are not trading-category identifiers.

| Delta condition | `sourceBalance` | `destinationBalance` |
| --- | --- | --- |
| `cStakingTransfer`, `isDeposit: true` | `spot` | `staking` |
| `cStakingTransfer`, `isDeposit: false` | `staking` | `spot` |
| `borrowLend`, `operation: 'supply'` | `spot` | `borrowLend` |
| `borrowLend`, `operation: 'withdraw'` | `borrowLend` | `spot` |
| `borrowLend`, `operation: 'borrow'` | `borrowLend` | `spot` |
| `borrowLend`, `operation: 'repay'` | `spot` | `borrowLend` |
| `accountClassTransfer`, `toPerp: true` | `spot` | `perps` |
| `accountClassTransfer`, `toPerp: false` | `perps` | `spot` |
| Same-account `send`, `sourceDex: 'spot'`, any other `destinationDex` | `spot` | `perps` |
| Same-account `send`, `destinationDex: 'spot'`, any other `sourceDex` | `perps` | `spot` |

A `send` names the main perp dex `""`, spot `"spot"`, and another perp dex by its name.
Thus, a move between two perp dexes, a move from spot to spot, and a row without a string dex produce no row.
A same-account `send` row keeps `meta.sourceDex` and `meta.destinationDex`.

All internal rows preserve `meta.transferType`.
The balance pair determines direction. The amount retains the venue decimal string, including its sign and precision.
Borrow-lend amounts already include reported interest. The mapper does not apply interest again.
A borrow or repayment also affects a liability. Internal transfers are not income, expenses, or trading profit.
Unknown operations, missing or non-boolean direction flags, and account-class rows without a `usdc` string produce no row.

Include `INTERNAL_TRANSFER` in activity filters to retain staking, borrow-lend, and spot/perps history.
`[TRANSFER]` returns genuine transfers only.
Use `[TRANSFER, INTERNAL_TRANSFER]` to request both types, or omit the filter.
An internal-transfer-only request synchronizes assets without markets.

Zero-hash staking and borrow-lend rows retain their synthesized identifiers:
`cStakingTransfer:<token>:<IN or OUT>:<amount>:<ISO time>` and
`borrowLend:<token>:<operation>:<amount>:<ISO time>`.
A zero-hash account-class row uses
`accountClassTransfer:USDC:<sourceBalance>:<destinationBalance>:<usdc>:<ISO time>`.
These rows have no explorer link.
Within one ledger response, a repeated row id of one activity type gets an occurrence suffix (`:1`, `:2`) after the first row.
Identical zero-hash rows in one millisecond therefore stay distinct across pages.
Unknown future delta types remain outside the supported activity model.
For a supported row with an unknown ledger token, the mapper skips the row and
writes a warning. Missing fixed collateral instead raises a stale or mis-keyed
registry error.

## History pagination

`getFills` and `getActivity` return deterministic newest-first pages. Pass the
opaque `pagination.cursor` back unchanged with the same address, time bounds
and activity filters. Malformed cursors and timestamp or `time:trade-id` cursors
from older provider releases are rejected with `PerpsErrorCode.ValidationError`.
Discard those stored cursors and restart the traversal without a cursor.

Both time bounds are inclusive. Activity cursors distinguish different event
types and IDs at the same timestamp; fill cursors also distinguish trade IDs.
Subsequent pages exclude newer arrivals beyond the first page's time boundary.

`limit` must be a positive safe integer; invalid values raise
`PerpsErrorCode.ValidationError`. It defaults to 50, and valid values above 200
are capped at 200.

Hyperliquid's [info endpoint](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)
paginates time ranges forwards and caps funding/ledger responses at 500 entries
or blocks, and fills at 2,000. The provider narrows saturated time windows before
returning newest-first pages. A single millisecond that saturates the venue cap
raises an error because the upstream time-only API cannot prove completeness.
Failures and cancellation reject the request rather than returning a partial page.

Only the latest 10,000 fills are available upstream, including liquidation fills;
pagination cannot recover older venue-discarded history. Liquidation-inclusive
activity reads scan this bounded retained fill history on each SDK page so all
fills of an order are aggregated before pagination. Matching ledger liquidations
are excluded using ledger history between the earliest and latest retained
liquidation fills, independently of the current SDK page. Their cursors retain
the original upper time bound, preventing subsequent pages from regrouping an
order using newly arriving fills. Funding/ledger-only activity and ordinary fill
pages use bounded newest-first windows instead of repeatedly downloading full history.

The [`05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/05-account-data.ts)
example reads the first page of fills and of activity.

### TWAP slice fills

Hyperliquid reports the executions of a TWAP on separate feeds. The regular
feeds (`userFills` and `userFillsByTime`) omit them. `getFills` reads
`userTwapSliceFills` or `userTwapSliceFillsByTime` next to the regular feed
of each window, and merges both into one newest-first page. A slice fill
appears regardless of the lifecycle state of its parent TWAP. The cap of 2,000
rows applies to each feed: a window that saturates either feed narrows. A
failed request on either feed rejects the read.

A slice fill maps with the same fields as a regular fill. `Fill.orderId` is
the child order ID of the slice, not the TWAP ID. The venue gives a slice fill
the zero transaction hash, so the row carries no `explorerLink`.

One `fills` WebSocket subscription opens both the `userFills` and the
`userTwapSliceFills` venue channels. Listeners share the pair, the last
release closes both, and a reconnect replays both. The snapshot frame of each
channel emits an empty event. A live `userTwapSliceFills` frame can omit
`isSnapshot`.

## Order reads

`getOrders` returns `{ provider, orders, pagination }`. Each `Order` carries a
venue `orderId`, optional `clientOrderId`, lifecycle `status`, decimal quantities,
and timestamps. `type` distinguishes `RegularOrder`, `TriggerOrder`, and
`TwapOrder`. Trigger rows include a derived ABOVE or BELOW `triggerCondition`.

Attached TP/SL legs appear as separate PENDING rows with the parent's `oid` in
`parentOrderId`. Position-level triggers have no parent. A null `cloid` omits
`clientOrderId`.

The order feeds carry no transaction hash. `getOrders` resolves `explorerLink`
from the explorer RPC instead: one `userDetails` read per call returns the
address's recent HyperCore transactions, and each row links to the transaction
whose action names its `clientOrderId`. A row with no `clientOrderId`, or one
whose placement transaction has left the explorer window, keeps `explorerLink`
absent. The read is skipped when no row carries a `clientOrderId`, and an
explorer failure leaves the rows unlinked instead of failing the order read.

| Venue state | SDK status |
| --- | --- |
| Attached child while its parent rests | PENDING |
| `open`, no fills | OPEN |
| `open`, positive filled size | PARTIALLY_FILLED |
| `triggered` | TRIGGERED |
| `filled` | FILLED |
| `canceled`, `scheduledCancel`, documented cancellation reasons, unknown `...Canceled` statuses | CANCELLED |
| `rejected`, documented rejection reasons, unknown `...Rejected` statuses | REJECTED |
| TWAP `activated` | OPEN, PARTIALLY_FILLED, or FILLED according to executed size |
| TWAP `waitingForTrigger` | OPEN |
| TWAP `finished` | FILLED |
| TWAP `terminated`, `stopped` | CANCELLED |
| TWAP `error` | REJECTED |

Hyperliquid does not document an EXPIRED order status. Cancel and rejection
rows give a short display text for the venue reason in `statusReason`, not the
venue status code. An unknown status that ends with `Canceled` gives
`Cancelled by the venue.`. An unknown status that ends with `Rejected` gives
`Rejected by the venue.`. All other unknown status strings throw `PerpsError`.

```ts
import { getOrders, OrderStatus } from '@lifi/perps-sdk'

const { orders } = await getOrders(client, {
  provider: 'hyperliquid',
  address: '0xUser',
  statuses: [OrderStatus.FILLED, OrderStatus.CANCELLED],
})
```

The [`05-account-data.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/05-account-data.ts)
example reads the orders. The
[`06-limit-order.ts`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid/06-limit-order.ts)
example reads one order with `getOrder`.

The default filter is `ACTIVE_ORDER_STATUSES`: PENDING, OPEN,
PARTIALLY_FILLED, and TRIGGERED. Active filters read `frontendOpenOrders`.
Terminal filters read `historicalOrders`. Mixed filters read both.
`twapHistory` supplies both running and finished TWAP parents.
Hyperliquid writes the `activated` row of a TWAP one time, at activation.
When the filter includes an active status or FILLED, `getOrders` reads
`userTwapSliceFills` only when the newest row of at least one TWAP is
`activated`. A running TWAP takes its filled size and average price from the
slice fills of its `twapId`.
`getOrder` reads `orderStatus` and uses the same mapper. For a running TWAP,
`getOrder` also reads `userTwapSliceFills`.
`userTwapSliceFills` holds only the 2,000 newest slice fills of the account.
When it is full and its oldest row is not newer than the start of a running
TWAP, both reads also read `userTwapSliceFillsByTime`. This read covers the
time from the earliest running TWAP start to the oldest row.
Both reads reject a failed required slice-fill request instead of reporting
activation-time totals as current execution. Caller cancellation also rejects
the read.

An `activated` TWAP maps to FILLED when its filled size reaches its original
size. The remaining size never falls below zero. The filled size preserves the
actual execution, even when it exceeds the original size.

Hyperliquid can reduce the remaining size of a reduce-only order without a
trade. Thus, `getOrders`, `getOrder`, and `orderUpdates` use the status of a
reduce-only order with `sz` below `origSz` to set `filledSize`:

| SDK status | `filledSize` |
| --- | --- |
| FILLED | `origSz` minus `sz` |
| All other statuses, for example OPEN, TRIGGERED, and CANCELLED | `null` |

A `null` value means that the order data does not give the traded size. The
reads do not infer a partial fill from the difference. When a filled
reduce-only order was larger than the position, Hyperliquid limits the trade
to the position size. Then `filledSize` is larger than the traded size.
All reads preserve `originalSize` as `origSz` and `remainingSize` as `sz`.
These order reads do not query the account fills to calculate the filled size.

`getOrders` merges the regular, trigger, and TWAP rows into one list, newest
`createdAt` first. `createdAt` is the placement time, and it does not change
when an order changes status. Two regular orders or two TWAP orders with the
same `createdAt` put the larger order ID first. A TWAP row and a regular row
with the same `createdAt` keep a fixed sequence across pages, but the API does
not specify that sequence. Without `limit`, the response holds all matching
rows. With `limit`, the response holds at most `limit` rows.
`pagination.cursor` then continues after the last row. Pass the cursor back
unchanged with the same address and filters. `limit` follows the rules of the
history reads: it must be a positive safe integer, and values above 200 are
capped at 200. A malformed cursor raises `PerpsErrorCode.ValidationError`.

Each page reads the venue feeds again. An order placed after the first page
appears only on a read without a cursor. The `historicalOrders` feed returns
at most 2,000 orders, so no page holds a terminal regular or trigger order
older than that window. Open orders and TWAP orders come from other feeds, and
this cap does not apply to them.

The `orderUpdates` WebSocket feed omits execution metadata. The provider reads
`orderStatus` for each update, then retains the stream's status and quantities.
The provider emits frames in stream order after these HTTP reads finish.
Unavailable metadata reports a decode failure instead of inventing an order type.
An open trigger order that is not a position TP/SL needs one more read. The
provider reads `frontendOpenOrders` for the dex of its market, one time for each
frame. When that read lists the order under a resting parent, the update gives
PENDING and the parent's `oid` in `parentOrderId`, as `getOrders` does.
The parent read is optional. A failed read, or a read that takes more than
`WS_FRAME_ENRICHMENT_TIMEOUT_MS` (5 seconds), logs a warning. The update then
keeps the stream status OPEN without `parentOrderId`. The update also keeps OPEN
when the read does not list the order under a parent. A later `getOrders` read
gives PENDING while the parent rests.

## Liquidations

Hyperliquid closes a liquidated position with a `LiquidationMarket` order or
with a backstop takeover.

- A `LiquidationMarket` order maps to a `MARKET` `RegularOrder` with
  `isLiquidation: true`. Its `price` is the order limit, not the execution price.
- Hyperliquid attaches a `liquidation` block to the fills of both parties.
  `getFills` and the `fills` WebSocket stream set `Fill.liquidation` only when
  `liquidatedUser` is the requested address.
- `Fill.liquidation.method` is `MARKET` for the venue `market` method and
  `BACKSTOP` for `backstop`. An unknown method leaves `method` absent.
- `Fill.liquidation.markPrice` is the venue `markPx`. `Fill.price` stays the
  execution price.
- A fill of the liquidated account has no `type`. A backstop takeover fills
  that account as the maker, but no resting limit order exists.

## Examples

The [`examples/hyperliquid/`](https://github.com/lifinance/perps-sdk/tree/main/examples/hyperliquid)
folder holds type-checked examples for this provider. It has the files
`01-market-data.ts` to `14-error-management-troubleshooting.ts`. The
`@lifi/perps-sdk` README §
Examples describes the numbered file set.

## Documentation

- [`@lifi/perps-sdk` README](https://www.npmjs.com/package/@lifi/perps-sdk) — client setup, options, and the WebSocket API
- [Full documentation](https://public-perps-docs.mintlify.app/) — the exported surface and the agent signing model
- [API reference](https://public-perps-docs.mintlify.app/api-reference)
- [Source and issues](https://github.com/lifinance/perps-sdk)
