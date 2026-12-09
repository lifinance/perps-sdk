<div align="center">

[![license](https://img.shields.io/github/license/lifinance/perps-sdk)](/LICENSE)
[![npm latest package](https://img.shields.io/npm/v/@lifi/perps-types/latest.svg)](https://www.npmjs.com/package/@lifi/perps-types)
[![npm downloads](https://img.shields.io/npm/dm/@lifi/perps-types.svg)](https://www.npmjs.com/package/@lifi/perps-types)
[![Follow on Twitter](https://img.shields.io/twitter/follow/lifiprotocol.svg?label=follow+LI.FI)](https://twitter.com/lifiprotocol)

</div>

<h1 align="center"><code>@lifi/perps-types</code></h1>

Shared, zero-dependency types for the [LI.FI Perps SDK](https://www.npmjs.com/package/@lifi/perps-sdk) and its provider plugins. You rarely install it directly — it arrives transitively with `@lifi/perps-sdk`, which re-exports every type.

## Installation

```bash
pnpm add @lifi/perps-types
```

## Internal transfers

`ActivityItem` includes `InternalTransferActivity` with `type: ActivityType.INTERNAL_TRANSFER`.
It requires `asset`, the unchanged venue `amount` as a `DecimalString`, `sourceBalance`, and `destinationBalance`.
`InternalTransferBalance` is `'spot' | 'perps' | 'staking' | 'borrowLend'`.
These values identify balances within the queried account at one provider, not `ProviderCategory.id` values.
The interface permits `meta` and `explorerLink`. It has no direction, counterparty, or fee field.

The balance pair determines direction, not the amount sign.
An internal transfer is not an external deposit, withdrawal, income, or trading profit.
A borrow or repayment also affects a liability. Consumers must preserve and inspect the operation metadata.

`TransferActivity` still requires a counterparty and describes movements between distinct accounts.
Only the Hyperliquid provider emits `INTERNAL_TRANSFER`.
Its staking, borrow-lend, and spot/perps rows use `INTERNAL_TRANSFER`, not `TRANSFER`.
An `[ActivityType.INTERNAL_TRANSFER]` filter returns no rows from other providers.
Add `INTERNAL_TRANSFER` to activity filters and handle its union member explicitly.
Use `[ActivityType.TRANSFER, ActivityType.INTERNAL_TRANSFER]` to request both types.
An omitted filter includes both types.

## Fee and reward activities

`ActivityItem` includes `FeeActivity` (`ActivityType.FEE`) and `RewardActivity`
(`ActivityType.REWARD`). Both extend `BaseActivity` and carry a resolved
`asset: Asset` and `amount: DecimalString`. Both permit `meta` and `explorerLink`.
Neither requires a direction, counterparty, or market.

`FEE` identifies a standalone charge. `REWARD` identifies income. The amount
uses the asset's units and retains the venue decimal string, including its
precision. Providers do not negate, round, or convert the amount to a number.
Fees embedded in trades, transfers, and withdrawals keep their existing fields.

## Provider rules

`Provider.rules` is a `ProviderRuleSet`: the static venue rules that the
backend reports on `/providers`. The value is `null` only for a provider with
`active: false`.

All groups except `portfolio` are required. A `null` value means that the
venue has no such rule. The rule set has these groups:

- `orders`: the orders that the market minimum order value applies to, the
  reduce-only limit behavior, the trigger order rules, and the TWAP
  child-order range.
- `margin`: the accepted `MarginMode` values and the decimal places of leverage.
- `fees`: the LI.FI builder fee for each `TradeType`, and the published
  `VenueFeeSchedule` of the venue.
- `transfers`: the deposit and withdrawal minimums and fees in USD, and the
  assets that a user can withdraw.
- `funding`: the `ProviderFunding` rate period and payout cadence.
- `portfolio.historyRanges`: the ranges for which the venue gives correct PnL
  and equity history, from shortest to longest. An empty list means no range
  meets this rule. If the backend omits `portfolio`, SDK `getProviders` uses
  `PORTFOLIO_HISTORY_RANGES`: `24h`, `7d`, `30d`, and `all`.

The minimum order values are market rules. `Market.minOrderValueUsd` and
`Market.minReduceOrderValueUsd` hold them, and
`rules.orders.minOrderValueScope` names the orders that the market minimum
applies to.

## Documentation

- [Full documentation](https://public-perps-docs.mintlify.app/)
- [API reference](https://public-perps-docs.mintlify.app/api-reference)
- [Source and issues](https://github.com/lifinance/perps-sdk)
