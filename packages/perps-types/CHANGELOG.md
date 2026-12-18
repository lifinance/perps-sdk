# @lifi/perps-types

## 33.5.0

### Minor Changes

- [#873](https://github.com/lifinance/perps-sdk/pull/873) [`377f6aa`](https://github.com/lifinance/perps-sdk/commit/377f6aac52bb0bb88d71825c0dff2a7e892730ae) Thanks [@mmioana](https://github.com/mmioana)! - Add the optional `unrealizedPnl` and `returnOnEquity` fields to `Balance`. Hyperliquid fills them on priced spot balances from the `entryNtl` cost basis, in the account read and in the `spotBalances` stream. A balance without a positive cost basis has neither field.

## 33.4.0

### Minor Changes

- [#886](https://github.com/lifinance/perps-sdk/pull/886) [`91f3209`](https://github.com/lifinance/perps-sdk/commit/91f32092941fbff497eabd27f7981b1e5c9d7044) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter returns `MarketSettings.isDefault: true` when the account has no saved setting and `marginMode` and `leverage` hold the market defaults.

## 33.3.0

### Minor Changes

- [#881](https://github.com/lifinance/perps-sdk/pull/881) [`eabda53`](https://github.com/lifinance/perps-sdk/commit/eabda5329339a48fb9d4640a6b43c62d49be7a02) Thanks [@Kayanski](https://github.com/Kayanski)! - The new required rule `ProviderRuleSet.orders.trigger.positionTpSlIsOneOrder` tells a client that the venue keeps a position's take profit and stop loss as one order, and that a new position TP/SL order replaces both legs. Send every leg to keep in each new position TP/SL order.

- [#884](https://github.com/lifinance/perps-sdk/pull/884) [`6c60f34`](https://github.com/lifinance/perps-sdk/commit/6c60f3459e531fee94b4bb406f1bf1b5bdc3f994) Thanks [@Kayanski](https://github.com/Kayanski)! - Add `Market.limitPriceBand`, how far a limit price may sit from the reference price: a buy at most `buyMaxAbove` above it, a sell at most `sellMaxBelow` below it, as ratios.

## 33.2.0

### Minor Changes

- [#865](https://github.com/lifinance/perps-sdk/pull/865) [`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read venue fees for each market, use optional builder fee side rules, and show the Lighter builder fee separately from the total fee.

  Extended, Hyperliquid, and Ondo remove the public constants `EXTENDED_BASE_FEE_TIER`, `HYPERLIQUID_FEE_TIER_FALLBACK`, and `ONDO_BASE_FEE_TIER`, respectively. Use `getBaseFeeTier` for the public base tier or `PerpsClient.getFeeTierForMarket` for the market rate for an account.

## 33.1.0

### Minor Changes

- [#858](https://github.com/lifinance/perps-sdk/pull/858) [`540d272`](https://github.com/lifinance/perps-sdk/commit/540d272c3a40197aa5d6259140cda57c74353888) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `portfolio.historyRanges` rule and use the full SDK range list when the backend omits it.

- [#859](https://github.com/lifinance/perps-sdk/pull/859) [`1414282`](https://github.com/lifinance/perps-sdk/commit/141428228e944b0d73f1acd01fd1a48cce31f23c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid account summaries use `config.spotAvailableMargin` for unified and portfolio-margin accounts. This field sums spot margin-token totals minus holds instead of using `config.availableAfterMaintenance`. The WebSocket summary retains the last valid margin when a spot frame contains an invalid margin amount.

### Patch Changes

- [#853](https://github.com/lifinance/perps-sdk/pull/853) [`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007) Thanks [@philippzentner](https://github.com/philippzentner)! - Use TypeScript 7 through TSRS to build the CommonJS, ESM, and declaration files. The package entry points stay the same.

## 33.0.0

### Major Changes

- [#840](https://github.com/lifinance/perps-sdk/pull/840) [`409c8aa`](https://github.com/lifinance/perps-sdk/commit/409c8aa7d28a33be8db66aa3ed5809217c319a40) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PlaceOrderParams` has no `leverage`, `marginMode`, or `initialMarginFractionBps`. An order does not change the leverage settings of a market. `UpdateLeverageParams` keeps the three fields, and `UPDATE_LEVERAGE` works as before.

  - `@lifi/perps-types`: the `PLACE_ORDER` params have no leverage settings.
  - `@lifi/perps-sdk`: the `placeOrder` params have no `leverage` or `marginMode`.
  - Lighter and Lighter RH add `initialMarginFractionBps` only to an `UPDATE_LEVERAGE` request.

  Action: send `UPDATE_LEVERAGE` through `execute` before `placeOrder` when the order needs a different leverage or margin mode.

### Patch Changes

- [#839](https://github.com/lifinance/perps-sdk/pull/839) [`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsProviderPlugin` has no `triggerOrders` member. The Hyperliquid, Lighter, Lighter RH, Ondo, and Extended providers do not declare it. Read the TP/SL rules of a provider from `Provider.rules.orders.trigger`, which `getProviders` gives. `LIGHTER_MARKET_SLIPPAGE_PERCENT` stays exported.

- [#842](https://github.com/lifinance/perps-sdk/pull/842) [`056f465`](https://github.com/lifinance/perps-sdk/commit/056f46502c99461229c54fa7d1a944a55a6d82db) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Hyperliquid `accountSummary` stream adds the spot balances to `portfolioValue` in every account mode. A Manual-mode account now streams the same `portfolioValue` as the REST `getAccountSummary`. The streamed `availableMargin` of a Manual-mode account does not include the spot balances. The stream now opens a spot state subscription in every account mode, and the first `accountSummary` waits for the spot state. A provider without an SDK client still streams the perps equity only.

## 32.0.0

### Major Changes

- [#820](https://github.com/lifinance/perps-sdk/pull/820) [`155402b`](https://github.com/lifinance/perps-sdk/commit/155402ba719dded18a2ff03d0637f059014b85d8) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `Provider.rules`, a `ProviderRuleSet` that holds the static venue rules from `/providers`. `Provider` no longer has `minDepositUsd`, `minOrderValueUsd`, `minReduceOrderValueUsd`, `minWithdrawalUsd`, `depositFeeUsd`, `withdrawalFeeUsd`, `leveragePrecision`, or `funding`. Read the transfer values from `rules.transfers`, the leverage precision from `rules.margin.leveragePrecision`, and the funding cadence from `rules.funding`. `Market` now holds `minOrderValueUsd` and `minReduceOrderValueUsd` for perps and spot markets, and `rules.orders.minOrderValueScope` names the orders that the minimum applies to. Hyperliquid `getWithdrawableBalances` reads the withdrawal fee from `rules.transfers.withdrawalFeeUsd`.

- [#824](https://github.com/lifinance/perps-sdk/pull/824) [`79286d9`](https://github.com/lifinance/perps-sdk/commit/79286d9f84f5af1a699c58e29e3c63175956bf60) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each `AccountConfig` arm has a required `pooledCollateral: boolean`. The value is `true` when the account holds spot and perps collateral in one balance.

  - Hyperliquid sets `true` for the `unifiedAccount` and `portfolioMargin` abstraction modes, and `false` for all other modes.
  - Lighter and Lighter RH set `true` for the unified trading mode (`accountTradingMode` `1`), and `false` for all other modes.
  - Ondo and Extended always set `false`.

  Action: code that builds a `HyperliquidAccountConfig`, `LighterAccountConfig`, `OndoAccountConfig`, or `ExtendedAccountConfig` must set `pooledCollateral`.

## 31.1.0

### Minor Changes

- [#750](https://github.com/lifinance/perps-sdk/pull/750) [`774aafb`](https://github.com/lifinance/perps-sdk/commit/774aafbb6efe9d1ceaee105457fb982fe6c66f56) Thanks [@Kayanski](https://github.com/Kayanski)! - Add `ExtendedAccountConfig` (with `apiKeyRegistered` and `accountCreated`) and `ExtendedAccountBalance`, and add `ExtendedAccountConfig` to the `AccountConfig` union. A consumer with an exhaustive switch on `AccountConfig.provider` must handle `'extended'`.

- [#749](https://github.com/lifinance/perps-sdk/pull/749) [`fdfa5da`](https://github.com/lifinance/perps-sdk/commit/fdfa5da8941d5d08e502f1fe3e967931994822a5) Thanks [@Kayanski](https://github.com/Kayanski)! - Add the API key revoke action.

  - **perps-types**: add `ActionType.REVOKE_API_KEY`, which takes no params. It deletes the venue API keys that the SDK created (Extended first).
  - **perps-sdk-provider-ondo**, **perps-sdk-provider-lighter**, **perps-sdk-provider-hyperliquid**: the account-config projection refuses `REVOKE_API_KEY` as a setup descriptor, like other actions that the venue does not use.

- [#748](https://github.com/lifinance/perps-sdk/pull/748) [`e8cc8b1`](https://github.com/lifinance/perps-sdk/commit/e8cc8b183d5c414d8fa5b625b0355832c6b70c57) Thanks [@Kayanski](https://github.com/Kayanski)! - Add the Stark signing step for venues that settle on Starknet (Extended first).

  - **perps-types**: add `SigningMethod.STARK`, `StarkActionStep` and `StarkSignedActionStep`.
    - `StarkActionStep`: the `stark` key holds a backend-built venue request and a list of `StarkMessage` items. Each venue defines its message `type` and `fields`, and its provider package exports the exact shapes. The provider signs each message with the account's Stark key and writes the signature into the request body at `signaturePath`. An empty message list marks a request that the API key alone authorizes, for example a cancel.
    - `StarkSignedActionStep`: the signed request for `executeAction`. When the provider already sent the request to the venue with its client-held API key, `clientSent` carries the venue order id, and the backend only records the request. Without `clientSent`, the backend sends the request.
  - **perps-types**: add `ActionType.CREATE_ACCOUNT`, for a venue that opens the account in a separate step (Extended onboarding).
  - **perps-sdk-provider-ondo**, **perps-sdk-provider-lighter**, **perps-sdk-provider-hyperliquid**: the account-config projection refuses `CREATE_ACCOUNT` as a setup descriptor, like other actions that the venue does not use.

## 31.0.0

### Major Changes

- [#788](https://github.com/lifinance/perps-sdk/pull/788) [`f8bcdf3`](https://github.com/lifinance/perps-sdk/commit/f8bcdf39ac656a40ae9fc645c29128e5c21f3b00) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Order consumers must handle `null` in `filledSize`. Hyperliquid reports `null` for a reduce-only order when its size can reflect a reduction rather than a trade. A size reduction alone no longer gives a partial fill.

## 30.6.0

### Minor Changes

- [#777](https://github.com/lifinance/perps-sdk/pull/777) [`7a1c3f3`](https://github.com/lifinance/perps-sdk/commit/7a1c3f39cc3cc2c7d35b794fcf55a9accf892369) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `ProviderCategory` has an optional `collateralLedgerDecimals` field. The field gives the precision of the category collateral on the perps ledger, which can differ from `quoteAsset.decimals`.

- [#774](https://github.com/lifinance/perps-sdk/pull/774) [`a78be88`](https://github.com/lifinance/perps-sdk/commit/a78be8873904a3c1c1f4a222888bc467c0410c4a) Thanks [@Kayanski](https://github.com/Kayanski)! - Add `Market.minOrderSize`, the minimum order size in base units of a market whose minimum is larger than one lot.

- [#786](https://github.com/lifinance/perps-sdk/pull/786) [`159c5af`](https://github.com/lifinance/perps-sdk/commit/159c5af283bd31acd1f6586c32d95c776471b9cf) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the `DepositStatus` enum, optional `txHash` and `status` fields on `DepositActivity`, an optional `getDepositStatus` provider method, and `PerpsClient.getDepositStatus`.

## 30.5.0

### Minor Changes

- [#776](https://github.com/lifinance/perps-sdk/pull/776) [`6c01f07`](https://github.com/lifinance/perps-sdk/commit/6c01f07b0142b6724b8cab5b85fc5c1fce269eb3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo `getAccount` gives the current referral rebate rate as `OndoAccountConfig.referralRebateRate`, a fraction of eligible trading fees.

## 30.4.0

### Minor Changes

- [#767](https://github.com/lifinance/perps-sdk/pull/767) [`7126499`](https://github.com/lifinance/perps-sdk/commit/7126499044def1ef0d822e05be77aee6f23a865a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `getMarginHealth` to the client and to the Hyperliquid, Lighter, Lighter RH, and Ondo providers. It gives the current cross-margin ratio and the venue liquidation threshold as a `MarginHealth`.

- [#768](https://github.com/lifinance/perps-sdk/pull/768) [`c1e1cf9`](https://github.com/lifinance/perps-sdk/commit/c1e1cf96f5d825c68f18dd8599e67a65a20ac1e7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the opt-in `bounds` to `getPortfolioHistory`: an inclusive `start` and `end` in Unix milliseconds. A bounded read returns the latest valid sample at or before `start` as `PortfolioHistoryResponse.opening`, when the venue has one, and only the samples after `start` through `end` as `points`. `pnl` and `netTransfers` are relative to the first returned sample, and an absent `opening` never means a zero balance. Lighter and Lighter RH read `/api/v1/pnl` from one bucket before `start` through `end`, at the earliest from 0, with `count_back` plus one for the finite ranges. Hyperliquid and Ondo take the opening from the native preset, or from the narrowest wider preset of the same scope that has one. A wider preset the SDK cannot join or read is skipped with a warning. `@lifi/perps-types` adds `PortfolioHistoryBounds`, and `@lifi/perps-sdk` exports `buildPortfolioHistoryWindow`. A request without `bounds` keeps its behavior.

## 30.3.0

### Minor Changes

- [#758](https://github.com/lifinance/perps-sdk/pull/758) [`1135f55`](https://github.com/lifinance/perps-sdk/commit/1135f556c6ac72e6da38247d882d4961a412877b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `BaseMarket.neverAliases` list of `ProviderMarketRef` values. Each reference names a market listing that must never share a group with this market.

## 30.2.0

### Minor Changes

- [#747](https://github.com/lifinance/perps-sdk/pull/747) [`a113ae9`](https://github.com/lifinance/perps-sdk/commit/a113ae94d35627995a4d49211e81034cea56844c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Send the exact native Lighter IMF on leverage actions and use it for order margin. `UpdateLeverageParams` and `PlaceOrderParams` accept an optional `initialMarginFractionBps`, the Lighter provider attaches the IMF to each `createAction` leverage request (a present value unchanged, else the half-up encoding of the leverage), `isLeverageEqual` compares a requested native IMF, `calculateOrderAmounts` takes the IMF as its exact margin rate, and `resolveExactLeverage` gives the formula leverage of a `MarketSettings` or `Position`. `resolveActionRequest` receives the caller's params.

## 30.1.0

### Minor Changes

- [#745](https://github.com/lifinance/perps-sdk/pull/745) [`8d1402c`](https://github.com/lifinance/perps-sdk/commit/8d1402c941dd9ca39a890ea3be59594bd57fa05e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Require provider-owned `calculateRoe`, `remarkPosition`, and leverage comparison against complete market settings.

  Replace the removed core SDK exports `isLeverageEqual`, `safeIsLeverageEqual`, and `remarkPosition` with bound-provider methods. The new `remarkPositionValues` export performs provider-independent mark arithmetic and clears stale ROE. `buildPosition` retains explicit `returnOnEquity` but no longer calculates it when absent; use `provider.calculateRoe(position)`.

  Lighter `Position.leverage` changes from a two-decimal calculation/display value to a one-decimal display value. The exact IMF remains in `initialMarginFractionBps`, an integer `DecimalString` measured in basis points. Position ROE uses that IMF rather than rounded leverage. Market settings retain request-compatible `leverage` and add `displayLeverage` and `initialMarginFractionBps`. Hyperliquid and Ondo retain their existing financial results.

  Lighter leverage comparison encodes the requested leverage as an integer IMF and compares it with `initialMarginFractionBps`. It does not impose order-submission precision limits or use rounded order and display leverage. Order-submission validation remains unchanged.

## 30.0.0

### Major Changes

- [#734](https://github.com/lifinance/perps-sdk/pull/734) [`44ec4bc`](https://github.com/lifinance/perps-sdk/commit/44ec4bc7846dccda7e21997cd602a40122c4ed1d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `MarketFundingAverages.rate` is a `Partial<Record<FundingWindow, DecimalString>>`. A window with no settled rate has no key, and the rate is not `null` or zero. A measured zero rate stays a decimal string, for example `'0'`. Code that reads a window rate must handle `undefined`. `getFundingAverages` returns the backend rates and the absent windows unchanged.

## 29.1.0

### Minor Changes

- [#725](https://github.com/lifinance/perps-sdk/pull/725) [`d02fc2b`](https://github.com/lifinance/perps-sdk/commit/d02fc2b4a8df2fbdf5f430dec3b6e34fdb3dfcc7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Fill` has three optional fields for a closing fill: `closedSize`, `entryPrice` and `returnOnEquity`. Each provider sets them on `getFills` and on the `fills` stream. Lighter takes `realizedPnl` from the venue `ask_account_pnl` or `bid_account_pnl` when the trade row has it. On the `fills` stream, a frame waits for a maximum of `WS_FRAME_ENRICHMENT_TIMEOUT_MS` for its leverage read, and then emits without `returnOnEquity`. `@lifi/perps-sdk` exports `buildFill`, `calculateFillClosedSize` and `WS_FRAME_ENRICHMENT_TIMEOUT_MS`.

- [#729](https://github.com/lifinance/perps-sdk/pull/729) [`91fb97a`](https://github.com/lifinance/perps-sdk/commit/91fb97a30fddccb609385dd03ac42b55c4ee8f69) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the funding types, the required `Provider.fundingHistoryRanges` field, the `getFundingAverages` and `getFundingHistory` reads of the settled funding rates, and the `annualizeFundingRate` utility.

## 29.0.0

### Major Changes

- [#704](https://github.com/lifinance/perps-sdk/pull/704) [`d7f06c6`](https://github.com/lifinance/perps-sdk/commit/d7f06c652528b9d5271e281d35780da66c9c583b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `InternalTransferActivity` and `InternalTransferBalance` to the shared activity contract. Hyperliquid staking, borrow-lend, and spot/perps movements return `INTERNAL_TRANSFER` with source and destination balances, not a counterparty. Include `INTERNAL_TRANSFER` in activity filters and handle the new union member. `TRANSFER` retains its counterparty requirement and returns genuine transfers only. Venue amounts and borrow-lend metadata remain unchanged. A repeated Hyperliquid ledger row id gets an occurrence suffix (`:1`, `:2`), so identical zero-hash rows stay distinct across pages.

### Minor Changes

- [#706](https://github.com/lifinance/perps-sdk/pull/706) [`08776f0`](https://github.com/lifinance/perps-sdk/commit/08776f00e6cb485bf7916205c25cd1729e377339) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `rebate` to `Fee`, and expose the Ondo fill rebate as `fee.rebate`. `fee.amount` stays the net amount charged. Ondo leaves out `fee` when `feeRebate` is negative.

- [#703](https://github.com/lifinance/perps-sdk/pull/703) [`09c13fc`](https://github.com/lifinance/perps-sdk/commit/09c13fcecd74cc9c8692a1129651f35afed0d30a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add optional cumulative net transfer amounts in USD to portfolio history, with account-specific scope and explicit unavailable coverage.

- [#702](https://github.com/lifinance/perps-sdk/pull/702) [`0a124cd`](https://github.com/lifinance/perps-sdk/commit/0a124cdd1b3384c1aaf2170c8d8d8844fcfd0eaf) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add standalone fee and reward activities for Hyperliquid priority gas, activation gas, and reward claims, with resolved assets and unchanged decimal amounts.

## 28.0.1

### Patch Changes

- [#718](https://github.com/lifinance/perps-sdk/pull/718) [`d959e5a`](https://github.com/lifinance/perps-sdk/commit/d959e5a50443ca86d8ef69db85b41a5a94abe0de) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position.returnOnEquity` uses the entry notional ÷ the current leverage: `unrealizedPnl ÷ (|size| × entryPrice ÷ leverage) × 100`. `buildPosition` and `remarkPosition` calculate it with `calculateInitialMarginRoe`, so margin that the user adds to an isolated position does not change it. The Hyperliquid mapper passes the venue `returnOnEquity` as a percent, and `HlPosition` declares it. Hyperliquid and Ondo use the same formula for their venue figure.

  `buildPosition` omits calculated ROE when PnL is not decimal, or size, entry price, or leverage is not positive.
  `remarkPosition` applies the same rule.

  Hyperliquid warns once per market when a present venue ROE is not decimal, then uses the calculated fallback when inputs permit.

## 28.0.0

### Major Changes

- [#711](https://github.com/lifinance/perps-sdk/pull/711) [`8342127`](https://github.com/lifinance/perps-sdk/commit/834212751d932dfe81f8502d714316da08cf396a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `MarketContext.midPrice` is optional. An absent `midPrice` means that the source gives no order-book midpoint in that message. Code that reads `midPrice` must handle `undefined`. The Hyperliquid and Lighter providers set `midPrice` as before.

### Minor Changes

- [#713](https://github.com/lifinance/perps-sdk/pull/713) [`be3da03`](https://github.com/lifinance/perps-sdk/commit/be3da034991fa396ada33b4e963880d609cd3c20) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position` has four optional fields: `positionValue`, `returnOnEquity`, `effectiveLeverage` and `liquidationDistance`.
  Each provider sets them on REST reads and on the `positions` stream.
  `effectiveLeverage` and `liquidationDistance` use half-up rounding to two decimal places.
  `buildPosition` removes stale calculated leverage and distance, and omits distance for nonpositive liquidation prices.

  `remarkPosition` recalculates fields for a live mark with the input snapshot's margin.
  It preserves snapshot PnL when the entry price or size cannot support recalculation.

## 27.2.0

### Minor Changes

- [#695](https://github.com/lifinance/perps-sdk/pull/695) [`e0a0e16`](https://github.com/lifinance/perps-sdk/commit/e0a0e165d94d3f756dee4a19e1dd2c5e54a62f37) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add optional visibility, provider scope, lifecycle, severity, and source fields to `Notice`. A legacy `{ timestamp, title, message, link? }` notice stays valid.

## 27.1.0

### Minor Changes

- [#692](https://github.com/lifinance/perps-sdk/pull/692) [`5be5585`](https://github.com/lifinance/perps-sdk/commit/5be5585ca07fd411b5b524e206d18fdabace3709) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Provider` has an optional `shortName` field. A client shows `shortName` in a compact place, for example a venue tab. When `shortName` is absent, the client shows `name`.

## 27.0.0

### Major Changes

- [#686](https://github.com/lifinance/perps-sdk/pull/686) [`13dcf3c`](https://github.com/lifinance/perps-sdk/commit/13dcf3c7cec2aa660d7545b2ae37d6942a417d47) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `MarketContext` has a required `provider` field, because a `marketId` is unique only within one provider. The Hyperliquid, Lighter, and Ondo WS providers set `provider` to the provider key of the instance on each `marketsContext` and `marketContext` emit. The `mapMarketContext` functions of the Hyperliquid and Lighter providers take the provider key as their first argument.

## 26.1.0

### Minor Changes

- [#684](https://github.com/lifinance/perps-sdk/pull/684) [`59ceada`](https://github.com/lifinance/perps-sdk/commit/59ceada74d3183dff6775838f5d0a4fd482e647e) Thanks [@mmioana](https://github.com/mmioana)! - Add a shared spot category id and an order direction label.

  - `@lifi/perps-types` exports `SPOT_CATEGORY_ID` and the type `OrderSideLabel`.
  - `@lifi/perps-sdk` exports `isSpotCategory(categoryId)` and `orderSideLabel(side, market)`. `orderSideLabel` returns an `OrderSideLabel`: `'Buy'` or `'Sell'` on a spot market, and `'Long'` or `'Short'` on a perp market.
  - The Hyperliquid and Lighter providers use `SPOT_CATEGORY_ID` and `isSpotCategory`.

  Migration: `@lifi/perps-sdk-provider-lighter` does not export `LIGHTER_SPOT_CATEGORY_ID`. Replace `LIGHTER_SPOT_CATEGORY_ID` with `SPOT_CATEGORY_ID` from `@lifi/perps-types`.

## 26.0.0

### Major Changes

- [#668](https://github.com/lifinance/perps-sdk/pull/668) [`7e36201`](https://github.com/lifinance/perps-sdk/commit/7e362012ac6f95297d481cd9b256506bbf68478f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position.liquidationPrice` is optional. An absent value means that the venue gives no liquidation price. The Hyperliquid provider leaves it absent for a `null` or empty `liquidationPx`, and does not give `'0'`.

  `LiquidationEstimateParams` has a required `marginMode`, an optional `size`, and an optional `position`. `estimateLiquidationPrice` takes an optional `size` and `current` position, and blends the order into that position. The Hyperliquid `calculateLiquidationPrice` takes `(params, maxLeverage)`. It gives `undefined` for a cross order or a cross position, and for an order against the side of the position. For an isolated add, it blends the order into the open position.

- [#673](https://github.com/lifinance/perps-sdk/pull/673) [`4b814fa`](https://github.com/lifinance/perps-sdk/commit/4b814fa0207bbdf51d27d04248d0d50027cb7d0b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position.liquidationPrice` is optional. An absent value means that the venue gives no liquidation price. The Lighter provider leaves it absent for a zero or empty `liquidation_price`, and does not give `'0'`.

### Minor Changes

- [#664](https://github.com/lifinance/perps-sdk/pull/664) [`c762ed9`](https://github.com/lifinance/perps-sdk/commit/c762ed9abbd33c97e24fc56b8c5d99a336d9e6bc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Orders and fills keep venue liquidation data: `RegularOrder.isLiquidation` marks a venue liquidation order, and `Fill.liquidation` gives the `LiquidationMethod` and mark price on the fill of the liquidated account only. Hyperliquid `mapFill` now takes the account address as its third argument.

### Patch Changes

- [#675](https://github.com/lifinance/perps-sdk/pull/675) [`5dd8643`](https://github.com/lifinance/perps-sdk/commit/5dd8643c3a2298eaa9e7836750b98459df3e633c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - A Hyperliquid `Fill` does not set `type`, because a Hyperliquid fill row does not name the type of the originating order. A maker fill can come from a limit order or from a triggered limit order.

## 25.0.1

### Patch Changes

- [#652](https://github.com/lifinance/perps-sdk/pull/652) [`beb8cb9`](https://github.com/lifinance/perps-sdk/commit/beb8cb977dd07d8ae968176e7d3166acbc82387c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Order.statusReason` gives a short display text for a cancelled or rejected order, not the raw venue code.

## 25.0.0

### Major Changes

- [#650](https://github.com/lifinance/perps-sdk/pull/650) [`56d5805`](https://github.com/lifinance/perps-sdk/commit/56d5805658edbf666c941160b749a78f6d8d622e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `TriggerOrderInput` has a required `type` (`MARKET` or `LIMIT`), and `ModifyOrderInput` has an optional `type`. `limitPrice` is the price limit of the execution for both types. `slippagePercent` is removed from both inputs. `PerpsProviderPlugin` has an optional `triggerOrders` member with the TP/SL settings of the provider. Calculate the slippage-adjusted limit price of a market trigger leg with `calculateSlippagePrice` and `snapOrderPrice`.

## 24.1.0

### Minor Changes

- [#648](https://github.com/lifinance/perps-sdk/pull/648) [`05ff418`](https://github.com/lifinance/perps-sdk/commit/05ff418613df93b9c219fde087e8e605551e60a1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `slippagePercent` to `TriggerOrderInput` and `ModifyOrderInput`. It sets the maximum slippage of a market trigger leg, as a percent of `triggerPrice`.

## 24.0.0

### Major Changes

- [#627](https://github.com/lifinance/perps-sdk/pull/627) [`9c62621`](https://github.com/lifinance/perps-sdk/commit/9c6262198924c1f246ae4be9e0a530ea6713f458) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `ActionResult` is one flat type. Remove the `refused` field. A `Failed` result means the venue refused the action. Add `isSubmittedOrAccepted` and `CHECK_ACCOUNT_BEFORE_RETRY_TEXT`. Every `Indeterminate` error ends with that advice.

## 23.0.0

### Major Changes

- [#626](https://github.com/lifinance/perps-sdk/pull/626) [`a34db4b`](https://github.com/lifinance/perps-sdk/commit/a34db4bbe4e866c4b00a97cf94323847058d5033) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the `UserActionStatus` lifecycle status to every `ActionResult` and keep complete execution reports.

  - `@lifi/perps-types` exports `UserActionStatus` (`Created`, `Indeterminate`, `Submitted`, `Accepted`, `Failed`). `ActionResult` is a union of `AcknowledgedActionResult`, `IndeterminateActionResult` and `FailedActionResult`. The `success` field is removed. A `FailedActionResult` has `refused: true` when the venue refused the action.
  - `executeProviderSetupAction`, `executeProviderOption` and `executeProviderRevoke` return `ExecuteActionResponse` and not `void`. These methods and `submitOnboarding` do not throw for a refused or uncertain step. The report holds that step.
  - `PerpsProviderPlugin.signActions` returns `SignActionsResult` (`{ signed, executed }`). The client-executed results (Lighter token-auth, confirmed EVM legs) go into the report before the backend results.
  - When a later stage or the `onExecuteResults` callback throws after results are known, the SDK throws `PerpsExecutionError`. Its `response` holds the known results. An error with no known result stays the original error.
  - `rethrowWithKnownResults(known, error)` is exported for provider implementations. It preserves the original error when no results are known and combines nested reports in execution order otherwise.
  - Hyperliquid removes the local session-agent key after a `Submitted` or `Accepted` revoke; a refused or indeterminate revoke keeps it. Ondo evicts a rejected API key only for `Failed` with `refused: true`.
  - An indeterminate result does not change to `ExchangeRejected`. `executeAction` is not retried.

## 22.0.0

### Major Changes

- [#610](https://github.com/lifinance/perps-sdk/pull/610) [`3d584a3`](https://github.com/lifinance/perps-sdk/commit/3d584a37cf56f6e79712505be785a4dcd4088088) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Make the number handling exact and fail loudly in the calculators, and keep venue rows when one venue value is bad.

  Breaking changes for consumers:

  - `@lifi/perps-types`: `PerpsMarket.maintenanceMarginRate` is now a `DecimalString`, not a `number`.
  - `@lifi/perps-sdk`: decimal readers accept only strings that match the decimal pattern. `'$1,234.5'`, `'0.05%'` and `'1e5'` now throw `ValidationError`.
  - `@lifi/perps-sdk`: the math formulas throw `ValidationError` on a degenerate input, such as a zero divisor or a zero leverage. Each formula keeps its `safeX` pair, which logs a warning and gives `undefined`.
  - `@lifi/perps-sdk`: `calculateOrderAmounts` throws `ValidationError` and does not give `null`. Use `safeCalculateOrderAmounts` for display code.
  - `@lifi/perps-sdk`: `estimateRealizedPnl` gives `undefined`, not `null`, when the order does not reduce the position.
  - `@lifi/perps-sdk`: `truncateDecimal` and `safeTruncateDecimal` are removed.
  - `@lifi/perps-sdk`: `warnSkippedVenueRow` takes an options object `{ marketId, expected }` as its fourth argument. The skipped-row warning names the market.
  - `@lifi/perps-sdk-provider-lighter`: `marginFractionToMaxLeverage` and `leverageToFraction` are removed from the exports.

  New exports in `@lifi/perps-sdk`: `addDecimalStrings`, `safeAddDecimalStrings`, `safeUnknownToDecimalString`, `safeCalculateOrderAmounts` and `createSafeFunction`.

  Provider behaviour:

  - Hyperliquid, Lighter and Ondo keep a position, order or fill row when one optional venue value is bad. The SDK logs a warning once and leaves the derived field absent.
  - A WebSocket account summary that has a bad required value keeps the last summary and logs a warning.
  - Lighter order sizes and fee rates pass the venue values verbatim. Account totals skip a bad term and log a warning.

## 21.0.0

### Major Changes

- [#584](https://github.com/lifinance/perps-sdk/pull/584) [`f9a708b`](https://github.com/lifinance/perps-sdk/commit/f9a708b66aca1e4de7871861a780589105a48a1e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Provider.minReduceOrderValueUsd` is now `DecimalString` instead of `number`. All the `Provider` descriptor order-value floors now carry one type, so a caller compares `minReduceOrderValueUsd` with `minOrderValueUsd` without a parse step.

- [#596](https://github.com/lifinance/perps-sdk/pull/596) [`e1b82a0`](https://github.com/lifinance/perps-sdk/commit/e1b82a00bc325ff8e060b2c35d42f812e9dd759d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Withdrawals now name their source holding and withdrawal type.

  - `@lifi/perps-types` adds `WithdrawalAssetRef` (`categoryId` and `asset.id`, so a `Balance` is assignable to it) and the `WithdrawalType` enum (`FAST`, `STANDARD`, `NATIVE`, `BRIDGE`). `WithdrawalParams` takes `source?: WithdrawalAssetRef` and `withdrawalOptions?: Record<string, unknown>`. Breaking: `WithdrawalParams.assetId`, `WithdrawalParams.route` and the `WithdrawalRoute` type are removed.
  - `@lifi/perps-sdk`: breaking: `ProviderWithdrawableBalance` and `WithdrawableBalance` carry `categoryId` (the provider category id, the same value as `Balance.categoryId`) in place of `route`. New `PerpsClient.getWithdrawalTypes({ provider, address })` returns one row per withdrawable holding with its `WithdrawalType` options, each with its own `max` and the `withdrawalOptions` to pass unchanged in `WithdrawalParams`. It resolves `undefined` when the provider plugin does not implement the optional `getWithdrawalTypes`.
  - `@lifi/perps-sdk-provider-lighter` implements `getWithdrawalTypes` on `lighterProvider()` and `lighterRhProvider()`. Every row offers `STANDARD`. The collateral asset's perps row also offers `FAST` when `/api/v1/fastwithdraw/info` names an operator account, capped at the lower of the row `max`, `withdraw_limit` and `max_withdrawal_amount`, with the fee from `/api/v1/transferFeeInfo`. No API key, a failed read or a code other than 200 gives `STANDARD` only. New exports: `LighterWithdrawalOptions`, `LighterFastWithdrawal`, `lighterFastWithdrawal`, `lighterWithdrawalTypes` and `LtTransferFeeInfoResponse`. Breaking: `lighterWithdrawableBalances` takes the perps category id as a third argument, and its rows carry `categoryId`.
  - `@lifi/perps-sdk-provider-hyperliquid` and `@lifi/perps-sdk-provider-ondo`: breaking: withdrawable rows carry `categoryId` (`spot` or the provider key) in place of `route`.

- [#608](https://github.com/lifinance/perps-sdk/pull/608) [`3a2890c`](https://github.com/lifinance/perps-sdk/commit/3a2890cf5917e5817d3a6a21550260ca09237af8) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Exact decimal-string arithmetic. One bad venue value no longer fails a whole list.

  `@lifi/perps-sdk`:

  - All calculations use Big.js internally. A public function takes a `DecimalString` and gives a `DecimalString`. No `Big` and no float crosses the public boundary.
  - Each fallible function `X` throws a `PerpsError`. Its pair `safeX` gives `undefined` and logs one warning with the error and the stack trace. There is no default parameter: the caller writes `?? fallback`.
  - The `math/` formulas take and give `DecimalString`. Each formula has a `safe` pair, for example `calculateNotionalValue` / `safeCalculateNotionalValue`.
  - Added the arithmetic functions `addDecimalString`, `subtractDecimalString`, `multiplyDecimalString`, `divideDecimalString` (40 places, half up), `divideDecimalStringRoundDown` (40 places, toward zero) and `absDecimalString`, each with a `safe` pair.
  - Added the compare functions `isDecimalStringGreaterThan`, `isDecimalStringZero` and `compareDecimalStrings`, each with a `safe` pair.
  - Added `roundDecimalString(value, decimals, rounding)` with the rounding `'truncate'`, `'round'` or `'up'`, and its `safe` pair.
  - Added `unknownToDecimalString(value, field, tool)`. It gives a `DecimalString` for a decimal string or a finite number, and throws `SDKError` that names the field and the provider for all other values.
  - Added `timestampToIsoString` / `safeTimestampToIsoString`.
  - Added `warnSkippedVenueRow`, `wsLog.skippedRow` and `wsLog.droppedRow`. The providers use them to log each skipped row once.
  - Removed `parseDecimal`. There is no alias. Use `decimalStringToNumber` (throws) or `safeDecimalStringToNumber` (gives `undefined`), only for a chart or pixel value.
  - Removed `validateDecimalString`. Use `isDecimalString` for a format test.
  - Renamed `baseUnitsToDecimal` → `scaledIntegerToDecimalString`, with a `safe` pair.
  - Replaced `decimalToBaseUnits` with `decimalStringToScaledInteger(value, decimals, rounding)`, with a `safe` pair. It gives a `number` and throws above `Number.MAX_SAFE_INTEGER`.
  - Replaced `applySlippage` with `applySlippageToPrice`, which takes and gives a `DecimalString`, with a `safe` pair.
  - Removed `areFinite`, `toFiniteNumber`, `toLocaleString` and `truncateAbs`. The `format*` functions use Big.js and show a bad string unchanged.
  - `subscribeQuote` takes `size` as a `DecimalString`.

  `@lifi/perps-types`:

  - `Position.leverage`, `MarketSettings.leverage` and `Fill.leverage` are `DecimalString`.
  - `Position.markPrice`, `Position.accruedFunding`, `Position.leverage`, `Position.initialMarginRequirement`, `TriggerOrder.triggerPrice`, `AccountResponse.marginUsed` and `AccountResponse.unrealizedPnl` are optional. A provider leaves the field out when the venue value is not valid.

  Provider packages:

  - Removed the provider decimal helpers: Hyperliquid `toWireBig`, Lighter `toRequiredBig`, `toPositiveRequiredBig` and `toBigOrNull`, and Ondo `toWireBig`.
  - A value that becomes or limits a venue action (size, price, margin, fee, withdraw, transfer and deposit amounts) throws `ValidationError` or `SDKError` when it is not valid. It never becomes `0` or a default.
  - A display value shows the venue string unchanged, with no test. The row stays. A value derived with arithmetic that is not valid gives an absent field and one warning.
  - A row skips only when an identity field (id, market), an order size, a position size or a row time is not valid.
  - An account total is a safe add over all rows. One bad term gives an absent total, never a partial sum.
  - The WebSocket order books skip a level with an invalid price. A book update with a valid price and an invalid size removes the old level at that price. The Lighter and Ondo books sort with an exact decimal compare.
  - Added Lighter `isOpenPosition`. A position row with a non-zero size or an invalid size is open, so an invalid size does not drop the position.
  - Hyperliquid `spotBalance` takes `total` as a `DecimalString`.
  - The account and balance decimal errors start with the lowercase provider key, for example `ondo field ...`.

### Minor Changes

- [#600](https://github.com/lifinance/perps-sdk/pull/600) [`dba4b08`](https://github.com/lifinance/perps-sdk/commit/dba4b0834f326ed23cb7333b8adc440bdd8c400c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `classifyFillFromPosition` takes `side` as an `OrderSide` in place of the Hyperliquid wire letter `'B'` / `'A'`. `classifyFillFromPosition` and `classifyFill` compare with exact decimal arithmetic. On a malformed decimal string they give the new `FillClassification.BUY` or `FillClassification.SELL` and do not throw, so one malformed venue fill still maps and the other fills are not lost.

## 20.2.0

### Minor Changes

- [#589](https://github.com/lifinance/perps-sdk/pull/589) [`a950fd6`](https://github.com/lifinance/perps-sdk/commit/a950fd63c2ca8394160fed86a5ecc228435ef894) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `Provider.leveragePrecision` and the Lighter `LIGHTER_LEVERAGE_PRECISION` constant (2). Lighter `getMarketSettings`, `Position.leverage` and `Fill.leverage` now round the read-back leverage half-up to 2 decimal places, so a 3x setting reads back as `3`, not `3.0003`.

## 20.1.0

### Minor Changes

- [#580](https://github.com/lifinance/perps-sdk/pull/580) [`e41117d`](https://github.com/lifinance/perps-sdk/commit/e41117dd078c638e66f652abd689e80ac4f8a6d7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter unified accounts now report the settlement asset (USDC on mainnet, USDG on the Robinhood deployment) as one `spot` balance row. Its `units` is the spot-route `balance` plus the perps-route `margin_balance`, and its `transferable` is the free spot route plus the perps route up to `available_balance`, floored at 0 and capped at `units`. In unified mode, `collateralBalances` has no settlement-asset row. Simple accounts keep the two separate rows.

  `LighterAccountConfig` gains the required `collateralSpotBalance`, the spot-route `balance` of the collateral asset. The Lighter `getAccountSummary` adds it to `totalAssetValue` and skips every settlement row, so `portfolioValue` and `availableMargin` keep the same figures for both modes.

  A Lighter `SEND_ASSET` (perps↔spot transfer on the same account) for a unified account now fails before it signs with the new `PerpsErrorCode.PooledCategoryTransfer` (2027).

## 20.0.0

### Major Changes

- [#574](https://github.com/lifinance/perps-sdk/pull/574) [`823307e`](https://github.com/lifinance/perps-sdk/commit/823307ea8a46a0bf51c125e2262ff33cacbeee37) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `calculateOrderAmounts` applies no quote grid. Only `size` snaps, onto the venue lot grid. A held margin comes back byte-identical, `notional` is always the snapped size times the price, and a derived margin is `notional ÷ leverage` at 40 decimal places, rounded half-up. The call gives `null` only for an invalid `amount`, `price` or `leverage`, or for a size below one lot, so a sub-cent margin is now a valid order.

  - `@lifi/perps-sdk`: `OrderAmountsInput.quoteDecimals` is removed. `truncateDecimal` and `decimalToBaseUnits` throw `PerpsError(ValidationError)` for a string that is not a `DecimalString`, such as `'1e-8'`, instead of parsing it. `isDecimalString`, `positionSupportsMarginAdjustment` and `positionSupportsMarginRemoval` are now exported from `@lifi/perps-sdk`.
  - `@lifi/perps-types`: `isDecimalString`, `positionSupportsMarginAdjustment` and `positionSupportsMarginRemoval` are removed. Import them from `@lifi/perps-sdk`. `DecimalString` and `DECIMAL_PATTERN` stay in `@lifi/perps-types`, which now exports no function.
  - Provider packages: import the moved functions from `@lifi/perps-sdk`, and need the `@lifi/perps-sdk` and `@lifi/perps-types` majors of this release.

## 19.0.0

### Major Changes

- [#568](https://github.com/lifinance/perps-sdk/pull/568) [`9e80782`](https://github.com/lifinance/perps-sdk/commit/9e807824275b2811c425f048fb348210cf0c4e17) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Provider.minDepositUsd`, `minOrderValueUsd`, `minWithdrawalUsd`, `depositFeeUsd` and `withdrawalFeeUsd` are now `DecimalString` instead of `number`. The venue-wide `Provider.minOrderValueUsd` and the per-market `PerpsMarket.minOrderValueUsd` therefore carry one type, so a caller parses both the same way before it compares them. Hyperliquid `getWithdrawableBalances` reads the descriptor fee as a decimal string.

### Minor Changes

- [#569](https://github.com/lifinance/perps-sdk/pull/569) [`13d3ae4`](https://github.com/lifinance/perps-sdk/commit/13d3ae446d9e12897af1c9887c0cd8d700ddb628) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Require `transferable` on every `spotBalances` frame row. The channel type is now `Balance & { locked: DecimalString; transferable: DecimalString }`, so a live spot frame carries the same released-units figure that a REST account snapshot carries.

### Patch Changes

- [#565](https://github.com/lifinance/perps-sdk/pull/565) [`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Drop the `Provider.minOrderValueUsd` doc reference to the removed SDK `validateMargin` helper.

- [#567](https://github.com/lifinance/perps-sdk/pull/567) [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Name the renamed provider methods `snapOrderPrice` and `snapOrderSize` in the `Market` grid-field docs.

## 18.1.0

### Minor Changes

- [#563](https://github.com/lifinance/perps-sdk/pull/563) [`66e23f1`](https://github.com/lifinance/perps-sdk/commit/66e23f199607a9cfb19c0b5cb9b7b10482e14c80) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the `DecimalString` boundary type, its `DECIMAL_PATTERN` regex and the `isDecimalString` guard, and apply the alias to every monetary and quantity field in the shared types.

## 18.0.0

### Major Changes

- [#531](https://github.com/lifinance/perps-sdk/pull/531) [`42dbc80`](https://github.com/lifinance/perps-sdk/commit/42dbc80292469bf453ca2b1dd24dc29ec8a8fe63) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `CreateReferralCodeParams.code` is now required, `RevokeAgentParams` is now an empty params type (the backend ignores `address` and `name`), and `WithdrawalParams` accepts the Lighter `assetId` and `route` fields. The TSDoc for deposit `amount` (base-unit integer string), `marginMode` and TWAP `randomize` now matches the backend.

### Minor Changes

- [#534](https://github.com/lifinance/perps-sdk/pull/534) [`ace0308`](https://github.com/lifinance/perps-sdk/commit/ace030844871ab1c89cd228701852516278a8637) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `availableMargin` is now the cross free collateral (`cross_asset_value` minus `cross_initial_margin_requirement`, floored at 0) instead of the withdrawable `available_balance`, and `LighterAccountConfig` carries the new `crossAssetValue` and `crossInitialMarginRequirement` fields.

- [#543](https://github.com/lifinance/perps-sdk/pull/543) [`2f61644`](https://github.com/lifinance/perps-sdk/commit/2f6164454c36a8047411f5059b8a5f9ae7cdbce7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsMarket` has an optional `defaultLeverage` field: the display leverage the venue applies to a market with no stored user setting.

### Patch Changes

- [#545](https://github.com/lifinance/perps-sdk/pull/545) [`35ca0b4`](https://github.com/lifinance/perps-sdk/commit/35ca0b43419eeb95d2a66c55598717027ead6cdc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getMarketSettings` is now a required provider method and `PerpsClient.getMarketSettings` returns `Promise<MarketSettings>`: it resolves the venue leverage and margin mode for a perps market (Lighter falls back to the market default initial margin fraction with cross margin, Ondo reads its leverage endpoint) and throws a `PerpsError` for a spot market, a failed read, or a response with no usable value.

  Migration: a custom `PerpsProviderPlugin` must implement `getMarketSettings` and resolve a `MarketSettings` or throw a `PerpsError`. A caller that branched on an `undefined` result must catch the `PerpsError` instead.

- [#546](https://github.com/lifinance/perps-sdk/pull/546) [`29c8698`](https://github.com/lifinance/perps-sdk/commit/29c8698b12e7d38e80cd8b1d8c97fab16cac5374) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Spot rows from `getAccount` now carry `transferable`: the part of `units` that the venue releases from that category. Hyperliquid sets it to `total` minus `hold`, and Lighter sets it to `balance` minus `locked_balance`, clamped to `[0, units]`. The `Balance.transferable` doc states that every collateral row and every spot row carries it.

## 17.0.0

### Major Changes

- [#521](https://github.com/lifinance/perps-sdk/pull/521) [`fd0eb69`](https://github.com/lifinance/perps-sdk/commit/fd0eb6994662b037a9cde06a7d8944c33201be29) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Describe every setup step and action by `signer`, `relay`, `options` and `revoke`, and remove `Provider.options`.

  Backend requirement: this release needs a `/providers` response that emits a single `signer` and a `relay` on every `Provider.setup` and `Provider.actions` descriptor, and `options` and `revoke` on every setup step. The former options (Lighter `ACCOUNT_TYPE` and `ACCOUNT_MODE`, Hyperliquid `ACCOUNT_MODE`) are choice setup steps. Against an older backend, every `PerpsClient` call that reads provider metadata throws `PerpsErrorCode.SDKError` that names the step, instead of reporting a not-onboarded account as ready. The SDK also rejects a `revoke` that `Provider.actions` does not declare, an empty choice, and a step with more than one `default` option.

  Breaking changes:

  - `ProviderAction.signers: PerpsSigner[]` is now `ProviderAction.signer: PerpsSigner`.
  - `ProviderAction.relay: ActionRelay` (`API` or `CLIENT`) is new and required.
  - `Provider.setup` is now `SetupAction[]`. A `SetupAction` carries `options: SetupOption[] | null` and `revoke: ActionType | null`. A `SetupOption` binds `{ title, type, params }` and can mark `default: true`, the recommended option a UI pre-selects.
  - `Provider.options` is deleted. A former option is a choice setup step.
  - `ActionType.REVOKE_BUILDER_FEE` is new.
  - `SignActionsContext.signers` is now `SignActionsContext.signer`, and `PerpsProviderPlugin.resolveActionRequest` takes one `PerpsSigner`.
  - `PerpsProviderPlugin.projectConfig(config, setup)` takes two arguments. The `options` argument is gone.
  - `PerpsProviderPlugin.internalSetupActions` is removed. An `SDK`-signed non-choice step states the same fact.
  - `PerpsClient.executeProviderOption` takes `{ provider, address, option }` and executes the option's bound `type` and `params`.
  - `selectUserSetupActions` takes `SetupAction[]`.
  - `PerpsClient.buildProviderSetup` stages only a `USER`-signed non-choice step.

  Migration:

  - Read `descriptor.signer` in place of `descriptor.signers`.
  - Read former options from `Provider.setup` where `options !== null`, not from `Provider.options`.
  - Pass the option the user taps to `executeProviderOption`. The SDK never executes a choice on its own, so a UI pre-selects the `default` option and waits for the tap.
  - Drop `internalSetupActions` from a custom plugin.
  - Call `projectConfig(config, setup)` with two arguments.
  - Pass the `checklist` returned by `checkSetup` to `executeProviderSetupAction` with its staged `step`; sequence validation uses that same snapshot without staging any action again.

  New behaviour:

  - `PerpsClient.checkSetup` shows every choice step and a `USER`-signed non-choice step on the checklist, and hides and executes an `SDK`-signed non-choice step. A choice step is never staged, and the SDK never executes it on its own, whatever its `signer` or `default`: the user taps an option and `executeProviderOption` executes it. Its satisfied state comes from the plugin projection.
  - `ProviderSetup.isReady` is `true` only when nothing is staged and every choice step on `checklist` is satisfied. An unsatisfied choice, such as a Lighter `ACCOUNT_TYPE` whose tier projects `null`, keeps the account not ready until the user picks an option.
  - `SetupChecklistItem.selected` is the option whose bound params equal the projected values, or `null`.
  - `PerpsClient.executeProviderRevoke({ provider, address, step })` executes the step's `revoke` action, signed by that action's `Provider.actions` descriptor. It throws `PerpsErrorCode.SDKError` when `revoke` is `null`.
  - `isSetupOptionFor(option, type)` narrows a `SetupOption` to its bound `ActionType`.
  - `PerpsClient.executeProviderSetupAction({ provider, address, step, checklist })` rejects a step with `PerpsErrorCode.SDKError` while a lower-`sequence` visible checklist item, a choice included, is unsatisfied, names that step, and executes nothing.
  - The Lighter plugin maps venue error code `21520` to `PerpsErrorCode.SetupRequired`, including on its client-executed `/changeAccountTier` and `/referral/use` calls.
  - The Lighter plugin reads the account tier before it signs an order batch and throws `PerpsErrorCode.SetupRequired` when the venue reports a tier no `ACCOUNT_TYPE` option binds. An unreadable tier or setup descriptor does not block the order.
  - The Hyperliquid `ACCOUNT_MODE` projection reads `null`, `default` and `disabled` as the off option, and reads a mode no option binds, such as `dexAbstraction`, as unsatisfied.

### Minor Changes

- [#517](https://github.com/lifinance/perps-sdk/pull/517) [`05d22e5`](https://github.com/lifinance/perps-sdk/commit/05d22e53ba60434b6bd8b3e0de9642db9b8ddf80) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `ProviderAction.docsUrl?: string` is new. It links to the venue's own documentation for the action, and a UI can show it as a "Documentation" link.

- [#517](https://github.com/lifinance/perps-sdk/pull/517) [`912e402`](https://github.com/lifinance/perps-sdk/commit/912e40278666a58c5652c20db7f4a56c876968af) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - - `@lifi/perps-types`: `ActionType.REVOKE_SESSION_AGENT` (`revokeSessionAgent`) and `ActionType.REVOKE_INTEGRATOR` (`revokeIntegrator`) are new. `REVOKE_INTEGRATOR` takes no params (`Record<string, never>`).

  - `@lifi/perps-sdk-provider-lighter`: `REVOKE_INTEGRATOR` is signed as Lighter's approve-integrator transaction (tx type 45) with the API key alone, using the step's `wasmSignParams` as given (every max fee and `approval_expiry` 0). No L1 signature is collected and the user wallet is never prompted.
  - `@lifi/perps-sdk-provider-hyperliquid`: `REVOKE_SESSION_AGENT` is signed with the user wallet, the same way as `REVOKE_AGENT`, and is not a setup step in the account-config projection.

- [#517](https://github.com/lifinance/perps-sdk/pull/517) [`25084e4`](https://github.com/lifinance/perps-sdk/commit/25084e400328e7b30a3a58db1b1267e74eb4d891) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - - `@lifi/perps-types`: `REVOKE_SESSION_AGENT` takes `RevokeSessionAgentParams` (`{ agentAddress: Address }`), so a revoke targets the session agent by address rather than by name.

  - `@lifi/perps-sdk-provider-hyperliquid`: `resolveActionRequest` fills `REVOKE_SESSION_AGENT`'s `agentAddress` from the stored session agent and never provisions a new one. With no stored agent it throws `PerpsErrorCode.SDKError` ("Nothing to revoke"). Once the venue confirms the revoke, the plugin clears the stored agent key.

- [#517](https://github.com/lifinance/perps-sdk/pull/517) [`126d85a`](https://github.com/lifinance/perps-sdk/commit/126d85a8f8a580607be61cfd6f3f65d1720b9f06) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - - `@lifi/perps-types`: `SetupOption.description?: string` is new. It carries option-specific prose that a UI shows beside the option in its selector. `SetupAction.description` stays the general prose for the whole choice.
  - `@lifi/perps-sdk`: `PerpsClient.executeProviderRevoke` now rejects with `PerpsErrorCode.SDKError` when `createAction` stages nothing to revoke, where it used to resolve silently.

## 16.2.0

### Minor Changes

- [#514](https://github.com/lifinance/perps-sdk/pull/514) [`c69c4cc`](https://github.com/lifinance/perps-sdk/commit/c69c4cc15a5fa3212b640a15c4a21aaf8a04e989) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Ondo withdrawal flow. `ActionType.ADD_WITHDRAWAL_ADDRESS` adds the login address to the Ondo address book. `PerpsClient.getWithdrawFlow` returns the withdrawal destination or the setup actions that must come first. `WithdrawalParams` gets an optional `accountId`, which the Ondo plugin supplies. The Ondo error classifier maps the address book error codes. The Hyperliquid and Lighter account-config mappers reject the new action type on setup and options. A consumer that reads `ActionType` exhaustively must handle the new member.

## 16.1.0

### Minor Changes

- [#512](https://github.com/lifinance/perps-sdk/pull/512) [`af14546`](https://github.com/lifinance/perps-sdk/commit/af14546383ec13201db9c5899fcc1719a16ab75f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `transferable` field to `Balance`, set on each perps-category collateral row: the amount the venue releases from that category in a category transfer. Hyperliquid reads it per sub-dex from `clearinghouseState.withdrawable`, Lighter from `available_balance` on the settlement-asset row (`0` on every other asset's row, since a category transfer moves only the settlement asset), and Ondo from `withdrawableMargin`. The value is always from `0` to the row's `units`.

### Patch Changes

- [#511](https://github.com/lifinance/perps-sdk/pull/511) [`1c0cd4a`](https://github.com/lifinance/perps-sdk/commit/1c0cd4abb7755c07a0e485ffa86eaafc551ea4c7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The `AccountResponse.collateralBalances` TSDoc now says that an entry is a held collateral balance, which can be a non-quote asset and can be unpriced. It points to `AccountSummary.availableMargin` for buying power.

## 16.0.0

### Major Changes

- [#502](https://github.com/lifinance/perps-sdk/pull/502) [`f6e392f`](https://github.com/lifinance/perps-sdk/commit/f6e392fd207ce3a9bc5e7f3f9410f7704dcbd7c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each provider now calculates its own removable isolated margin through `positionRemovableMargin(position)`, read through `PerpsClient.getPositionRemovableMargin(position)`. It returns `undefined` for a position with no individual margin adjustment and `'0'` for a position that accepts no margin removal. Hyperliquid returns `marginUsed − max(initialMarginRequirement, 0.1 × size × markPrice)` and no longer counts the unrealized PnL twice. Lighter returns `marginUsed + unrealizedPnl − initialMarginRequirement`. Ondo returns `undefined`. The shared `removableIsolatedMargin` helper, its `RemovableIsolatedMarginParams` type, the provider `positionMarginConstraints` exports, `PerpsClient.getPositionMarginConstraints`, and the `PositionMarginConstraints` type are removed. `Position.marginUsed` is the venue figure of each provider, and its unrealized-PnL treatment differs by venue.

### Patch Changes

- [#504](https://github.com/lifinance/perps-sdk/pull/504) [`383e96c`](https://github.com/lifinance/perps-sdk/commit/383e96cc2038095160e2f1b6542c8655dff48ed7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `getAccount` spot balance rows now carry a `price` and a USD value from the spot market's mark price, and `getAccountSummary` adds every spot row, the settlement row included, to `portfolioValue`. `getAccount` now also reads the backend `/marketsContext` and rejects when that read fails. The `LighterAccountConfig.totalAssetValue` doc now states that the figure is perps-route equity and excludes the spot-route balances.

## 15.0.0

### Major Changes

- [#493](https://github.com/lifinance/perps-sdk/pull/493) [`bb1a973`](https://github.com/lifinance/perps-sdk/commit/bb1a97350f9e7c7111b701174b9dbd722914a276) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read the Hyperliquid account summary from the venue figures instead of deriving it.

  `AccountSummary.marginUsed` is now `marginSummary.totalMarginUsed`, summed over every perps sub-dex. `availableMargin` is `accountValue` minus `totalMarginUsed` in standard, disabled and `dexAbstraction` modes, and the venue `tokenToAvailableAfterMaintenance` entry for the quote asset in `unifiedAccount` and `portfolioMargin` modes. A unified or portfolio-margin account that carries no such entry now throws `PerpsErrorCode.SDKError`.

  `Position.marginUsed` reports the venue value unchanged for an isolated position. The venue defines that value as position equity, so the previous subtraction of `unrealizedPnl` counted a loss twice.

  `HyperliquidAccountConfig` gains a required `dexStates` array of `HyperliquidDexAccountState`, which carries each sub-dex `marginSummary`, `crossMarginSummary`, `crossMaintenanceMarginUsed` and `withdrawable`. It also gains an optional `availableAfterMaintenance` for the two spot-held modes.

  `Balance.collateralWeight` is no longer populated. Hyperliquid reports borrow capacity directly, so the SDK no longer applies its own loan-to-value weight to portfolio-margin spot collateral. Non-quote spot tokens now appear in `AccountResponse.balances` instead of `collateralBalances`.

  `@lifi/perps-sdk` re-exports the whole `@lifi/perps-types` surface, so it carries the same breaking change.

- [#495](https://github.com/lifinance/perps-sdk/pull/495) [`320fad6`](https://github.com/lifinance/perps-sdk/commit/320fad69a055123912aff324da08f87134035a39) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read the Ondo and Lighter account summaries from the venue figures, and delete the shared collateral calculator.

  `summarizeAccount` and `CollateralSemantics` are removed from `@lifi/perps-sdk`. Every provider now reports the figures its venue publishes, so no caller needs the shared derivation. `Balance.collateralWeight` is removed from `@lifi/perps-types` because no provider populates it.

  `OndoAccountConfig` gains an optional `balance` of the new `OndoAccountBalance` type, which carries the venue `walletBalance`, `unrealizedPnl`, `marginBalance`, `usedMargin`, `availableMargin` and `withdrawableMargin`. The Ondo `getAccountSummary` reads `portfolioValue` from `marginBalance`, `availableMargin` from `availableMargin`, `marginUsed` from `usedMargin` and `unrealizedPnl` from `unrealizedPnl`. A logged-out account carries no venue balance and summarizes as zero. The Ondo WebSocket `accountSummary` channel emits the same four figures and re-reads the venue balance on a fills or positions frame, instead of recomputing them from the positions.

  `LighterAccountConfig` gains the required `availableBalance` and `totalAssetValue`, copied from the venue `available_balance` and `total_asset_value`. The Lighter `getAccountSummary` reads `availableMargin` from `availableBalance` and `portfolioValue` from `totalAssetValue`; the positions supply only `marginUsed` and `unrealizedPnl`. The previous `cross_asset_value` minus `cross_initial_margin_requirement` derivation is removed, and the Lighter collateral row now carries `available_balance`.

  `@lifi/perps-sdk` exports the `DecodeChain` frame-ordering helper. The Ondo WebSocket provider pushes the account-summary balance re-read onto a `'latest'` chain, so a fills frame and a positions frame that arrive together coalesce to one read and cannot apply out of order.

### Minor Changes

- [#494](https://github.com/lifinance/perps-sdk/pull/494) [`b49efcc`](https://github.com/lifinance/perps-sdk/commit/b49efcc12365bd16cf7837232fbfb17b69b3db6e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add a per-market available-to-trade read. `PerpsClient.getAvailableToTrade` reports the amounts an account can still buy and sell on one market, in that market's margin asset. The Hyperliquid provider reads the figure from `activeAssetData` and streams it on the new `availableToTrade` WebSocket channel. Every other provider falls back to the account summary `availableMargin`. The Lighter and Ondo WebSocket providers reject the new channel, which they do not stream.

## 14.1.0

### Minor Changes

- [#489](https://github.com/lifinance/perps-sdk/pull/489) [`ef234d8`](https://github.com/lifinance/perps-sdk/commit/ef234d810be0e3e32674ca401ebbb0afd13fe53f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `PerpsErrorCode.Forbidden` (2014) for a caller credential that is valid but lacks the privilege a route requires, so a 403 privilege refusal no longer shares a code with the venue agent rejection `AgentUnauthorized` or the 401 credential rejection `Unauthorized`.

## 14.0.0

### Major Changes

- [#484](https://github.com/lifinance/perps-sdk/pull/484) [`8ee8c42`](https://github.com/lifinance/perps-sdk/commit/8ee8c42bdcc37b23bb329e6a21174834290b8a9f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `OrderStatus.ACCEPTED` for an order that the venue accepted and has not yet placed on the book. `OrderStatus.PENDING` now covers only a placement TP/SL leg that waits for its parent order to fill. `ACTIVE_ORDER_STATUSES` includes `ACCEPTED`, so the order stays in the default order read. The Lighter mapper returns `ACCEPTED` for the `pending` and `in-progress` venue statuses. A consumer that reads `OrderStatus` exhaustively must handle the new member.

## 13.0.0

### Major Changes

- [#465](https://github.com/lifinance/perps-sdk/pull/465) [`ef23ec2`](https://github.com/lifinance/perps-sdk/commit/ef23ec23035d809a8e33e27a5158fbb862e11d8b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Replace the separate order read models with the `Order` union of `RegularOrder`, `TriggerOrder`, and `TwapOrder`. Every order includes `status`, decimal quantities, and separate venue and client identifiers. Attached orders include `parentOrderId`. Trigger orders include a derived `triggerCondition`.

  Remove `OpenOrder`, the former flat `TriggerOrder` and `TwapOrder` shapes, `Order.isTrigger`, order labels, `OrderType.TRIGGER_ONLY`, `FillStatus`, `TriggerOrderType`, `TriggerOrderStatus`, and `TwapOrderStatus`. Fills no longer include `status`. Remove separate mapper exports, including `mapOpenOrder`, `mapTriggerOrder`, `mapOrderDetail`, `classifyAndMapOrders`, provider `isTriggerOrder`, `isTriggerType`, and `mapStatusReason`.

  Replace `getRunningTwaps` with status-filtered `getOrders`. The response contains one `orders` array instead of `openOrders` and `triggerOrders`. Active statuses remain the default; explicit terminal statuses read venue history. `getOrder` uses the same mapper and returns the union. WebSocket order updates contain `orders` and terminal identifiers. Placement payloads remain unchanged.

- [#466](https://github.com/lifinance/perps-sdk/pull/466) [`0c7f1b1`](https://github.com/lifinance/perps-sdk/commit/0c7f1b1381b7afd77808eb0558d8a09fed2bb6e1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ledger deposits, withdrawals, and transfers return a resolved `Asset` instead of a display string. Hyperliquid's fixed-USDC bridge resolves reserved token index `0` through the registry. Read `asset.displaySymbol` and `asset.logoURI` directly on every ledger activity.

  `AssetRegistry.get` and `require` accept an optional `id` or `l1Address` selector. Registry refreshes replace all indexes atomically and reject duplicate identities. Unresolved ledger assets raise an explicit stale or mis-keyed registry error.

  Hyperliquid resolves a ledger row's spot token symbol in the asset registry, and includes internal, subaccount, and vault deposit/withdrawal transfers. Lighter resolves numeric asset IDs. Ondo resolves venue coin IDs. Hyperliquid and Ondo ledger mapper functions require an asset registry argument. Fee asset strings remain unchanged.

  Lighter and Ondo activity cursors with overflow rows use format version `2`. Restart pagination when the provider rejects an older overflow format with `ValidationError`.

  Hyperliquid vault-address deposit feeds omit the depositor identity. Those rows raise a specific `ValidationError`; normal depositor-account vault deposits and withdrawals return complete transfers.

### Minor Changes

- [#467](https://github.com/lifinance/perps-sdk/pull/467) [`a5dca06`](https://github.com/lifinance/perps-sdk/commit/a5dca069f97ee8d7818b33ea6f8f3acde3c7df03) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the optional `price` field to `Balance`. It is the USD price of one unit, as a decimal string. A consumer renders an asset price with no market lookup and no math. The field is absent when the provider holds no price for the asset.

  Hyperliquid fills `price` on every spot balance from the same spot price map that already makes `valueUsd`, on both the REST account read and the `spotBalances` WebSocket channel. A quote token gets `1`. A token with no spot market stays unpriced. Lighter and Ondo fill `price` with `1` on the settlement asset. Lighter leaves its other spot tokens unpriced.

### Patch Changes

- [#468](https://github.com/lifinance/perps-sdk/pull/468) [`5a800cc`](https://github.com/lifinance/perps-sdk/commit/5a800cc50843ad0b49c44f50c3f190e601236b88) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `account_type` is the account's `SubAccountType`, not an account tier. The account-config projection no longer decodes that integer into a tier, so a sub-account no longer reports the `premium` tier. Without a `user_tier_name` from `/accountLimits` the projected tier is now `null`.

## 12.3.0

### Minor Changes

- [#457](https://github.com/lifinance/perps-sdk/pull/457) [`c5be9cb`](https://github.com/lifinance/perps-sdk/commit/c5be9cb98e697a4ec1d67c2b7cb710dfd12bad81) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the optional `getPortfolioHistory` provider read and `PerpsClient.getPortfolioHistory`. The method returns the account value and the cumulative PnL over a `24h`, `7d`, `30d`, or `all` window. `@lifi/perps-types` exports `PortfolioHistoryRange`, `PortfolioHistoryPoint`, and `PortfolioHistoryResponse`. The Hyperliquid, Ondo, and Lighter providers implement the read.

## 12.2.0

### Minor Changes

- [#455](https://github.com/lifinance/perps-sdk/pull/455) [`79a5291`](https://github.com/lifinance/perps-sdk/commit/79a52915f0b6ce1db3d3bf7e12d0dd7d15a6f480) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `PerpsMarket.minOrderValueUsd` and map Lighter's maker-only minimum order notional to it.

  `PerpsMarket` gains an optional `minOrderValueUsd`, a plain decimal string. Lighter applies the floor to resting (post-only) orders only. The field is per-market and is separate from the venue-wide `Provider.minOrderValueUsd`, which is a `number`.

  **Breaking:** `mapMarketOrderLimits` now reads `min_quote_amount` as well as `order_quote_limit`, so its parameter requires both members. A caller that passes a whole `LtPerpsOrderBookDetail` row is unaffected, because that type already declares both. A caller that builds a narrow object literal such as `mapMarketOrderLimits({ order_quote_limit: limit })` no longer compiles and must supply `min_quote_amount`.

### Patch Changes

- [#453](https://github.com/lifinance/perps-sdk/pull/453) [`dc8914a`](https://github.com/lifinance/perps-sdk/commit/dc8914aba03ab834d42f074291526aa58dc2d51b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Omit zero-unit rows from `AccountResponse.balances` and `AccountResponse.collateralBalances`.

  Hyperliquid drops a sub-dex collateral row whose equity is not positive, drops a zero-unit spot row from both partitions, and drops a zero-total row from the WebSocket `spotBalances` event. Lighter drops the perps collateral row when available margin is not positive, and drops a zero-balance spot row. Ondo drops the collateral row when the wallet balance is not positive. Hyperliquid now parses every wire decimal on these paths with exact decimal arithmetic and throws a named `SDKError` that identifies the field, in place of a float comparison that let a non-numeric value through as `NaN`.

- [#454](https://github.com/lifinance/perps-sdk/pull/454) [`7595dad`](https://github.com/lifinance/perps-sdk/commit/7595dade0a895dccc1e8ab2996892f02aeadc6af) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Correct market open interest, funding times, and Ondo oracle prices.

  `MarketContext.openInterest` now states its unit: a quote-asset notional as a
  decimal string. The Hyperliquid provider converts the venue base-unit figure at
  the emitted mark price, and `mapMarketContext` takes the `fastAssetCtxs` context
  as a third argument so the notional and the mark come from the same feed. The
  Lighter provider points `funding.nextFundingTime` at the next payment. The Ondo
  provider declares `OndoMarkPrice.oraclePrice` and maps it to
  `MarketContext.oraclePrice`.

## 12.1.0

### Minor Changes

- [#441](https://github.com/lifinance/perps-sdk/pull/441) [`fa4ba25`](https://github.com/lifinance/perps-sdk/commit/fa4ba25135cd5fd1e54ee6d970fb9ee6d3ea060b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read Lighter orders through a single request and resolve an order by its client order index.

  `getOrders` with no `marketId` now issues one `accountActiveOrders` request with the venue's all-markets `market_id`, instead of one request per market that holds an order. `getOrders` with a `marketId` keeps its single filtered request.

  `getOrder` resolves an id prefixed with `LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX` through one `/api/v1/accountOrders` request, for an active and for a filled order. A bare id keeps its `order_index` meaning, so an `orderId` from the `orderUpdates` or `fills` stream resolves as before. When more than one row carries the same client order index, `getOrder` returns the active row.

  `WasmBlobSignedActionStep` gains an optional `clientOrderIndex`. The Lighter signer projects it from the params it signed, so a caller can resolve a placed order before the venue assigns an `order_index`.

## 12.0.1

### Patch Changes

- [#436](https://github.com/lifinance/perps-sdk/pull/436) [`f87ed41`](https://github.com/lifinance/perps-sdk/commit/f87ed417bac338be005a6cea31d0a528a49ecacb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The provider error boundaries now derive `PerpsErrorCode` from the HTTP status. A Hyperliquid `/info` failure carries `RateLimitExceeded` for a 429, `Unauthorized` for a 401 and `AgentUnauthorized` for a 403, and keeps `ThirdPartyError` for every other status. A LI.FI request with an unparseable body carries `RateLimitExceeded` for a 429 and keeps `DefaultError` for every other status. `resolveQuotePrice` throws `MarketNotFound` in place of `ServerError` when the provider returns no price. Consumers that branch on the code, or that match the status inside the message string, must update. `@lifi/perps-sdk` also exports `errorCodeFromStatus`, the helper each boundary shares, and `@lifi/perps-types` documents the contract of `ServerError` and `ThirdPartyError`.

## 12.0.0

### Major Changes

- [#425](https://github.com/lifinance/perps-sdk/pull/425) [`28b4a84`](https://github.com/lifinance/perps-sdk/commit/28b4a841b4c54e7f35a313c8a1726391d3fafaa3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Bind the `AcceptTerms` EIP-712 message to an explicit `nonce` and `deadline`.

  `AcceptTermsMessage` now declares `nonce` (a decimal string, `uint256`) and
  `deadline` (unix milliseconds), and drops `timestamp`. `acceptTermsTypeFields`
  lists the members in the same order, so `AcceptTerms` states its own replay
  protection in the digest exactly as `Onboard` and `CreateReferralCode` already
  do.

  This is a breaking contract change. The `AcceptTerms` type hash changes, so
  every outstanding `AcceptTerms` signature stops verifying and every client that
  builds the message must supply the two new fields. `@lifi/perps-sdk`
  re-exports the type, so the break reaches that package too.

## 11.6.0

### Minor Changes

- [#429](https://github.com/lifinance/perps-sdk/pull/429) [`3a40a77`](https://github.com/lifinance/perps-sdk/commit/3a40a7778b1cc721f6b531438dca657c3b5147b2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `gatesAccountReads` flag to `ProviderAction`. It marks the step whose satisfaction lets a venue authenticate account reads and account streams for the address.

### Patch Changes

- [#432](https://github.com/lifinance/perps-sdk/pull/432) [`aad278e`](https://github.com/lifinance/perps-sdk/commit/aad278ebd3f8c69ead3bae5336aac703262ea4a3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Correct the `Provider.referralCode` doc-comment. The field records the attribution code that the backend advertises on `/providers` for a venue with a `SET_REFERRAL` setup gate; it no longer claims an authenticated referral-state comparison.

## 11.5.1

### Patch Changes

- [#428](https://github.com/lifinance/perps-sdk/pull/428) [`29cfb9e`](https://github.com/lifinance/perps-sdk/commit/29cfb9e93adc2fc897458fcdcfb188b1dfc3dab6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Settle the Lighter `SET_REFERRAL` setup step when the account already carries a referral code. Lighter applies a referral code permanently at sign-up, so the executor now skips the `referral/use` request for any applied code and treats venue code `41003` as settled, and `referralPresent` reports `true` for any stored referral marker.

## 11.5.0

### Minor Changes

- [#419](https://github.com/lifinance/perps-sdk/pull/419) [`1058573`](https://github.com/lifinance/perps-sdk/commit/1058573783b315c9a63482311c7692cb9c19cf77) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose canonical per-market order caps and provider adapter mappings.

## 11.4.0

### Minor Changes

- [#396](https://github.com/lifinance/perps-sdk/pull/396) [`e6f120b`](https://github.com/lifinance/perps-sdk/commit/e6f120b3aabb0dc1814b125f1fd5ee882c6f0945) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the provider-independent onboarding and internal referral-code contract.

  `@lifi/perps-types` gains `referral.ts`: `ReferralStatus`, `ReferralActivityResponse`,
  `ReferralCodeValidation`, `ReferralCodeRejection`, `AttachedReferralCode`,
  `OwnedReferralCode`, `OwnedReferralCodeEligibility`, `OnboardingRequirement`, and the
  EIP-712 contracts for two new `ActionType` members — `META_ONBOARD` (`Onboard`) and
  `META_CREATE_REFERRAL_CODE` (`CreateReferralCode`). Each typed-data payload binds the
  signing address and every mutable field. `META_ACCEPT_TERMS` and
  `acceptTermsTypeFields` are unchanged, so existing signers keep working.

  `@lifi/perps-sdk` gains two address-scoped read services, `getReferralStatus` and
  `getReferralActivity`, and three signing helpers on `PerpsClient`:
  `executeMetaAction`, `submitOnboarding`, and `createReferralCode`. They run through
  the existing `createAction`/`executeAction` pipeline with the `META_PROVIDER`
  sentinel and submit at most one step; when the backend returns no step they resolve
  to `{ results: [] }` without a signature request.

  The three provider packages extend their `accountConfig` action switch to reject the
  two new provider-independent action types, which the exhaustive switch requires. No
  provider-native referral API changes.

## 11.3.0

### Minor Changes

- [#405](https://github.com/lifinance/perps-sdk/pull/405) [`a29315c`](https://github.com/lifinance/perps-sdk/commit/a29315c27d7419246f9d7d7939314edb63cffef0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Resolve the Lighter account tier from the `/accountLimits` tier string, so a `plus` account reports its tier instead of `null`. `LighterAccountConfig` gains the optional `userTierName`.

- [#408](https://github.com/lifinance/perps-sdk/pull/408) [`ff5f2bd`](https://github.com/lifinance/perps-sdk/commit/ff5f2bdb23d4ad92ea31c821baa3d6f585661b9b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `leverage` multiple to `Fill`, and populate it in the Lighter fill mapper from the venue's pre-trade initial margin fraction.

- [#407](https://github.com/lifinance/perps-sdk/pull/407) [`ad734ee`](https://github.com/lifinance/perps-sdk/commit/ad734ee904a50c7c99abd489d25e819e7d9bc957) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `counterpartyAddress` to `DepositActivity`. The Ondo activity mapper populates it from the deposit's `fromAddress`.

## 11.2.0

### Minor Changes

- [#400](https://github.com/lifinance/perps-sdk/pull/400) [`e5e25c8`](https://github.com/lifinance/perps-sdk/commit/e5e25c8a86e53f6e407252c9a2855a09a5901f3f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the `REVOKE_AGENT` action type and its params (ORD-1510)

  - `ActionType.REVOKE_AGENT` (`revokeAgent`) with an `ActionParamsMap` entry, so `CreateActionRequest` / `ExecuteActionRequest` cover the revoke action.
  - `RevokeAgentParams` with the revoke target: the agent `address` and the `name` the venue holds for it. Both are required, because HyperCore identifies a named API wallet by name.

## 11.1.0

### Minor Changes

- [#394](https://github.com/lifinance/perps-sdk/pull/394) [`41e447f`](https://github.com/lifinance/perps-sdk/commit/41e447f1acf0cd44ee03b6d92059dbfa2e8e4412) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Retain the Hyperliquid builder-fee amount and client order ID on `Fill`. `HlUserFill` now declares the optional `builderFee` and `cloid` fields `userFills` returns, and `mapFill` projects them into the new optional `Fill.builderFee` (a `Fee`, so the builder portion carries its own token — the same token Hyperliquid charges the total fee in) and `Fill.clientOrderId`. Each stays `undefined` when the wire payload omits it, so a consumer can separate the builder portion of a fill fee from the provider portion and join a fill back to the order that produced it. Adds `ActionType.SYNC_FEE_ATTRIBUTION` with wire value `syncFeeAttribution` and an empty params contract; it is never a `Provider.setup` or `Provider.options` descriptor, and each provider account-config mapper rejects it.

## 11.0.0

### Major Changes

- [#379](https://github.com/lifinance/perps-sdk/pull/379) [`08a3b76`](https://github.com/lifinance/perps-sdk/commit/08a3b76df9726deefd8933888bcc6209f85dc9b5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LiquidationActivity.liquidatedPositions` is now a non-empty tuple type, so a producer that builds one from an empty array no longer compiles. A consumer that reads `liquidatedPositions[0]` receives a `LiquidatedPosition` without a null guard.

## 10.0.0

### Major Changes

- [#360](https://github.com/lifinance/perps-sdk/pull/360) [`16f46bd`](https://github.com/lifinance/perps-sdk/commit/16f46bdf0b18b3169563a34a39624c2cab15e5df) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - **Breaking:** `OpenOrder.size` is removed. `OpenOrder` now carries `originalSize` (the quantity the order was submitted for) and `remainingSize` (the quantity still resting on the book), matching the names `Order` already uses. The old `size` field held the remaining quantity on Hyperliquid and the original quantity on Lighter, so `filledSize / size` returned a wrong fill fraction on one of the two. Replace a read of `size` with `remainingSize` for the resting quantity, or with `originalSize` for the submitted quantity. `expectedRealizedPnlForOpenOrder` now projects `remainingSize`, which corrects its result for a partially filled Lighter order. `expectedRealizedPnlForOpenOrder` returns `null` when `remainingSize` is zero, because nothing is left to fill; the zero-means-close-the-whole-position convention stays on the trigger-order path. The Ondo provider normalizes `originalSize` through `big.js`, so an unfilled Ondo order reports the same string on both sizes.

- [#362](https://github.com/lifinance/perps-sdk/pull/362) [`20acc5e`](https://github.com/lifinance/perps-sdk/commit/20acc5ef95f2343ffb13369444134c4325a80f8d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Normalize ledger and liquidation activity across providers.

  Breaking changes to the public activity contract:

  - `DepositActivity` and `WithdrawalActivity` gain a required `asset` field, so a
    consumer no longer hard-codes USDC. The Lighter Robinhood deployment reports
    USDG.
  - `WithdrawalActivity.fee` is optional. Lighter no longer reports a fabricated
    `'0'` fee.
  - `LiquidationActivity.liquidatedNotionalPosition`, `accountValue`, and
    `LiquidatedPosition.size` are optional. A provider omits a metric the venue
    does not report instead of sending `'0'`, which reads as a real zero.
  - `LiquidationActivity.liquidatedPositions` is never empty. A provider drops a
    liquidation record whose positions it cannot identify.

  Behaviour changes:

  - `TransferActivity` covers movements between two distinct accounts only. Every
    adapter excludes a same-account route or margin-location move.
  - `getActivity` fetches only the reference data a requested activity type needs,
    so a ledger-only request no longer pulls the market list.
  - A composite activity cursor applies the request type filter to its replayed
    rows, so paging two type filters independently never leaks or duplicates rows.

- [#365](https://github.com/lifinance/perps-sdk/pull/365) [`cbbc415`](https://github.com/lifinance/perps-sdk/commit/cbbc415c35863f5ce9cd407236b1c743b9d54ac1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LiquidationActivity.leverageType` is now optional, and the Lighter provider no longer sets it. Lighter reports a venue liquidation type on a liquidation row and no margin mode, so the previous mapping put a value from the wrong domain into the field. Hyperliquid and Ondo keep reporting their own `cross` / `isolated` values; a consumer that reads `leverageType` must now handle `undefined`.

- [#381](https://github.com/lifinance/perps-sdk/pull/381) [`8b92692`](https://github.com/lifinance/perps-sdk/commit/8b92692193c1907313b12f4921954133711a4880) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Express a withdrawal fee in the asset the venue charged it in.

  Breaking change to the public activity contract:

  - `WithdrawalActivity.fee` changes from a decimal string to the new
    `WithdrawalFee` shape, `{ amount, asset }`. A consumer that read `fee` as a
    string reads `fee.amount` instead, and must format it against `fee.asset`
    rather than against the withdrawal's own `asset`. A venue does not always
    charge the fee in the withdrawn asset.
  - Hyperliquid reports `fee.asset` as `USDC`, which stays the withdrawn asset,
    so the reported amount does not change.

  Behaviour change:

  - Ondo now reports the withdrawal fee it charges. `getActivity` maps `usdFee`
    from `/v1/wallet/withdrawals` onto `fee` with `asset: 'USD'`, so a BTC or ETH
    withdrawal reports its real fee instead of dropping it.

- [#383](https://github.com/lifinance/perps-sdk/pull/383) [`c1f0c63`](https://github.com/lifinance/perps-sdk/commit/c1f0c6380879909094f8e05067c90005534a46b3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Express a fill fee and a transfer fee in the asset the venue charged it in.

  Breaking changes to the public account and activity contract:

  - `Fill.fee` changes from a decimal string to `{ amount, asset }`. A consumer
    that read `fee` as a string reads `fee.amount` instead, and must format it
    against `fee.asset` rather than against the market's quote asset. Hyperliquid
    charges a fill fee in a token that is not always the quote asset.
  - `TransferActivity` gains `fees`, a list of `{ amount, asset }` entries. A
    venue can charge more than one fee for one transfer, each in a different
    asset. The Hyperliquid `spotTransfer` and `sendAsset` mapper no longer puts
    `fee`, `nativeTokenFee`, or `feeToken` in the opaque `meta` record. A consumer
    that read `meta.fee` reads `fees` instead.
  - The fee shape is now named `Fee` and covers a fill fee, a transfer fee, and a
    withdrawal fee. It carries the same two members as before under the new name.
    `WithdrawalActivity.fee` is now typed as `Fee`. The `WithdrawalFee` name is
    gone: `import type { WithdrawalFee }` no longer compiles, so replace it with
    `Fee` at every import site.
  - `@lifi/perps-sdk` re-exports `@lifi/perps-types`, so it carries the same
    breaking type change to its own consumers.

  Provider behaviour:

  - Hyperliquid reads `feeToken` from a `userFills` row and reports it as
    `fee.asset`. A row without `feeToken` falls back to the market's quote asset.
  - Hyperliquid reports the `spotTransfer` fee in `USDC` and the accompanying
    `nativeTokenFee` in `HYPE`. It reports the `sendAsset` fee in the delta's own
    `feeToken` and the accompanying `nativeTokenFee` in `HYPE`.
  - Lighter and Ondo report the fill fee in the market's quote asset, which is
    what both venues charge. The reported amount does not change.

### Patch Changes

- [#364](https://github.com/lifinance/perps-sdk/pull/364) [`680a1c7`](https://github.com/lifinance/perps-sdk/commit/680a1c7cb652bf08a884dfcb74e4e0a3e4d7b422) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Document the sign and units of `FundingActivity.amount` in TSDoc, and of the
  `HlFundingDelta.usdc` and `LtPositionFunding.change` wire fields that feed it.

## 9.0.0

### Major Changes

- [#361](https://github.com/lifinance/perps-sdk/pull/361) [`54330e9`](https://github.com/lifinance/perps-sdk/commit/54330e9839acf9e805b13b14adc921c4b3287469) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Carry accrued funding on `Position`.

  `Position` gains a required `accruedFunding` string. It reports the funding the
  position accrued since it opened, in quote-currency units. A positive value means
  the account received funding. A negative value means the account paid it. Every
  venue resets the value when the position returns to flat.

  `HlPosition` gains a required `cumFunding` object, which the Hyperliquid
  `clearinghouseState` and `webData2` payloads always send. Hyperliquid signs
  `cumFunding` as funding paid, so the Hyperliquid mapper negates
  `cumFunding.sinceOpen`. Lighter `total_funding_paid_out` and Ondo
  `netFundingSinceNeutral` already use the account point of view, so those mappers
  pass the value through.

## 8.0.0

### Major Changes

- [#357](https://github.com/lifinance/perps-sdk/pull/357) [`02b7dfd`](https://github.com/lifinance/perps-sdk/commit/02b7dfdd689fcc598232ca4f28921e788234a230) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove the SDK's Lighter API-key slot opinion. `RegisterApiKeyParams` is now `{ knownPublicKey?: string }`, the `DEFAULT_API_KEY_INDEX` export is gone, and `LighterAccountConfig.apiKeyIndex` is optional: the SDK records the slot from the backend registration payload and reads that record for every signature, auth token, and setup check.

## 7.0.0

### Major Changes

- [#351](https://github.com/lifinance/perps-sdk/pull/351) [`074414b`](https://github.com/lifinance/perps-sdk/commit/074414b08e2ac9eff11105d2372ef2d67558fb93) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove the provider-voting surface: the `ActionType.META_VOTE` action, the vote types (`VoteDirection`, `VoteType`, `VoteParams`, `VoteMessage`, `voteTypeFields`, `VoteTypedData`), and the `Provider.upVotes` and `Provider.downVotes` fields. `META_PROVIDER` and `MetaProvider` move to a new `metaProvider` module and keep the same names, values, and root export. `@lifi/perps-sdk` re-exports `@lifi/perps-types` from its root, so the removed symbols leave its published surface too.

### Minor Changes

- [#344](https://github.com/lifinance/perps-sdk/pull/344) [`130c9bd`](https://github.com/lifinance/perps-sdk/commit/130c9bd18f522205273ab1a8ba2565391d75ff19) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add PerpsErrorCode.RateLimitExceeded (2090) for a spent request budget, so clients name the HTTP 429 refusal from the shared enum instead of comparing against a local literal.

## 6.0.0

### Major Changes

- [#329](https://github.com/lifinance/perps-sdk/pull/329) [`6b2d8f5`](https://github.com/lifinance/perps-sdk/commit/6b2d8f5eea6afab6adae20da836d2cb0d3d8e51e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `OhlcvResponse.interval` is now the `OhlcvInterval` union instead of a bare `string`, so a candle response's interval autocompletes and switches exhaustively; code that assigns an arbitrary string into the field no longer compiles and must narrow at its own boundary.

### Minor Changes

- [#331](https://github.com/lifinance/perps-sdk/pull/331) [`0a4b5eb`](https://github.com/lifinance/perps-sdk/commit/0a4b5eb0ef2cc01b1f4c30a0c6f7389227ed6c2d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add PerpsErrorCode.FeatureUnavailable (2080) for venue-side capability gates, letting clients distinguish a definitive "this venue cannot perform this action" refusal from the order-level ExchangeRejected and the recoverable SetupRequired.

## 5.3.0

### Minor Changes

- [#322](https://github.com/lifinance/perps-sdk/pull/322) [`62c2437`](https://github.com/lifinance/perps-sdk/commit/62c2437b7a65cdb6566a9aa01500f75e59e10852) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add TWAP action wrappers, preserve provider TWAP identifiers, sign Lighter TWAP actions, and read running TWAP parents directly from each venue.

- [#324](https://github.com/lifinance/perps-sdk/pull/324) [`2ffedda`](https://github.com/lifinance/perps-sdk/commit/2ffedda30f1ec78a29d3cd5e05454732912651ea) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add PerpsErrorCode.SetupRequired (2070) for accounts that exist but need a recoverable provider setup action completed before the requested operation can be retried. `executeProviderSetupAction` and `executeProviderOption` now throw under the failing result's `errorCode` when the backend classified the failure, falling back to `ExchangeRejected` when it did not.

## 5.2.0

### Minor Changes

- [#320](https://github.com/lifinance/perps-sdk/pull/320) [`2277d7e`](https://github.com/lifinance/perps-sdk/commit/2277d7effe2ea2492772f56cdf49aeed1eb2ea90) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add TWAP order action types and params model (ORD-1160)

  - `ActionType.PLACE_TWAP_ORDER` (`placeTwapOrder`) and `ActionType.CANCEL_TWAP_ORDER` (`cancelTwapOrder`) with `ActionParamsMap` entries, so `CreateActionRequest` / `ExecuteActionRequest` cover TWAP.
  - `PlaceTwapOrderParams` with a provider-independent core (`market`, `side`, `size`, `durationSeconds`, `reduceOnly?`) plus capability-declared extras: `randomize?` (Hyperliquid) and `frequencySeconds?` / `minPrice?` / `maxPrice?` (Ondo).
  - `CancelTwapOrderParams` with a stringified provider-native `twapId`.
  - Read-side: `OrderType.TWAP`, `TwapOrderStatus` (RUNNING / COMPLETED / CANCELLED), and the `TwapOrder` running-TWAP read model.
  - `OrderType.TWAP` is excluded from the `type` field of `PlaceOrderParams` in both `@lifi/perps-types` and `@lifi/perps-sdk`: TWAP placement goes through `ActionType.PLACE_TWAP_ORDER`. The set of values accepted by `placeOrder` is unchanged.
  - `Param.type` widened to `'string' | 'boolean' | 'number'` so provider action descriptors can express the TWAP extras (boolean toggle with default, numeric interval with allowed values).

## 5.1.1

### Patch Changes

- [#316](https://github.com/lifinance/perps-sdk/pull/316) [`bc3a171`](https://github.com/lifinance/perps-sdk/commit/bc3a17160902041001615e3e6eb6e1c97b32f79b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add optional runtime referral attribution metadata to provider responses.

## 5.1.0

### Minor Changes

- [#314](https://github.com/lifinance/perps-sdk/pull/314) [`ab7b307`](https://github.com/lifinance/perps-sdk/commit/ab7b307fcca34b443fcb305da6fa1b3ef916e1c1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter withdrawals now sign the caller's `(asset, route)` selection instead of a fixed USDC-out-of-perps default. `LtWithdrawWasmParams` requires `asset_index`, `route_type`, a decimal `amount` string, and the asset's `decimals`, `min_withdrawal_amount` and `symbol`; the signer rejects a route outside `{0, 1}` and any amount below the asset's minimum, and scales by that asset's own precision. `LtAccountAsset` now matches the live `/api/v1/account` payload (`margin_balance`, `multiplier`, and `margin_mode` as `'enabled' | 'disabled'`). New `PerpsClient.getWithdrawableBalances` lists the `(asset, route)` pairs an account can actually withdraw, and `Asset` carries the optional per-asset withdrawal metadata that read joins on.

## 5.0.0

### Major Changes

- [#304](https://github.com/lifinance/perps-sdk/pull/304) [`489cca0`](https://github.com/lifinance/perps-sdk/commit/489cca07a4bc5dc5f8eded7c43075e8bed596334) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove the dead `Provider.depositAssets` field and the `DepositAsset` interface. Nothing populated the field — the `/providers` projection that fed it was withdrawn — so any consumer reading it received `undefined`. Per-venue deposit facts are declared in `@lifi/perps-sdk` as `DeclaredDepositAsset` constants (`ETHEREUM_USDC`, `HYPERLIQUID_USDC`, `LIGHTER_USDC`, …) and resolved at runtime through `getDepositFlow`; read deposit targets from there instead.

## 4.2.0

### Minor Changes

- [#300](https://github.com/lifinance/perps-sdk/pull/300) [`2112c11`](https://github.com/lifinance/perps-sdk/commit/2112c1115e57324f2e1589472b72354217a891ea) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Surface the venue transaction behind a submitted action: a successful `ActionResult` now carries optional `txHash` and a fully-resolved `explorerLink`, so an integrator can link to the venue explorer straight after `executeAction` instead of waiting for the fill or activity row. The backend populates `txHash` only where the venue's canonical hash is known at submit time — Lighter, whose WASM signer computes it before the network call. Explorer resolution stays provider-owned through the new optional `PerpsProviderPlugin.resolveExplorerLink(txHash)` hook, which the Lighter plugin implements against its instance's `explorerTxBaseUrl`. Hyperliquid (hash assigned at block inclusion) and Ondo (offchain) implement no hook, so their results carry neither field — no placeholder links.

## 4.1.0

### Minor Changes

- [#299](https://github.com/lifinance/perps-sdk/pull/299) [`0f015d1`](https://github.com/lifinance/perps-sdk/commit/0f015d185ca2e785146383dbed63a5fff6796beb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose `positionSupportsMarginAdjustment(position)` and `positionSupportsMarginRemoval(position)` as the stack's owned answer to whether an open position takes a margin adjustment, and in which direction. Clients gating an edit-margin affordance read these instead of inspecting `Position.marginMode` and `Position.market.positionMarginAdjustment` themselves, or calling `positionMarginConstraints` just to test its `undefined` return. `removableIsolatedMargin` and the Hyperliquid and Lighter `positionMarginConstraints` implementations now gate on the same predicates, so a client's affordance cannot diverge from what the venue accepts.

## 4.0.1

### Patch Changes

- [#293](https://github.com/lifinance/perps-sdk/pull/293) [`e068db3`](https://github.com/lifinance/perps-sdk/commit/e068db3c1204e26bff7e1f6fb38436d9e7d07ec6) Thanks [@TristanNcl](https://github.com/TristanNcl)! - expose an optional size on TriggerOrderInput — omitted keeps today's entire-position semantics, set it places a fixed partial trigger

## 4.0.0

### Major Changes

- [#290](https://github.com/lifinance/perps-sdk/pull/290) [`99ebba1`](https://github.com/lifinance/perps-sdk/commit/99ebba1590e75863b511533f4272a5c49c56a1ca) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Model transfer-margin support and requirements as provider-owned contracts.

  `PerpsMarket` now declares whether position margin is unsupported, add-only, or add-and-remove. `Position` embeds that perpetual-market capability and the venue's exact current `initialMarginRequirement`, rather than forcing risk calculations through its display-oriented numeric `leverage`.

  Every provider plugin now implements `positionMarginConstraints(position)`. Hyperliquid supplies its documented `max(initial_margin_required, 0.1 * total_position_value)` retention rule and six-decimal amount increment; Lighter supplies its position's initial-margin requirement and six-decimal increment; Ondo returns `undefined` because it is cross-margined only.

  The shared `removableIsolatedMargin({ position, constraints })` helper validates the provider inputs, computes position equity in exact decimal arithmetic, retains the stricter initial-margin or notional-floor requirement, and rounds removable margin down to the venue amount increment.

  The previous `removableMargin(position)` exports are removed from the core SDK and provider packages. Callers must resolve the position's provider-owned constraints through `PerpsClient.positionMarginConstraints(position)` and pass them to `removableIsolatedMargin`.

### Minor Changes

- [#284](https://github.com/lifinance/perps-sdk/pull/284) [`42e1854`](https://github.com/lifinance/perps-sdk/commit/42e1854091c255ccd7fb501639b4c616a928adb1) Thanks [@TristanNcl](https://github.com/TristanNcl)! - add getMarketSettings: the user's venue-side margin mode and leverage per market (Hyperliquid via activeAssetData, Lighter via the account position row)

## 3.3.2

### Patch Changes

- [#287](https://github.com/lifinance/perps-sdk/pull/287) [`f6dc0f6`](https://github.com/lifinance/perps-sdk/commit/f6dc0f6a8ab46a7858a0114e1328d3cebb3834a2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Declare the deposit assets each venue is funded in and discover a venue's deposit flow from the SDK.

  `ETHEREUM_USDC`, `ETHEREUM_NATIVE_GAS`, `HYPERLIQUID_USDC`, `LIGHTER_USDC`, `ROBINHOOD_USDG`, and `ROBINHOOD_NATIVE_GAS` carry the chain, checksummed address, and decimals of every token a deposit can target, so clients no longer assemble them by hand.

  `PerpsClient.getDepositFlow({ provider, address })` resolves what a deposit into that provider requires for that address, as a discriminated union: `lifiSwap` (a single route into the venue's collateral, with `toAddress` when the venue credits a provisioned address), `firstDepositPipeline` (an account-opening deposit that also seeds native gas), or `setupRequired` (the setup actions to run first). It delegates to an optional `getDepositFlow` on the provider plugin and resolves `undefined` for a provider that does not implement it. Hyperliquid reports its venue-chain USDC swap, both Lighter instances resolve against whether the account exists, and Ondo reports its provisioned deposit address or the login / deposit-address gate.

  `getGasRecommendation(client, { chainId })` reads LI.FI's gas suggestion for a chain directly from the user's client, for seeding the gas leg of a first-deposit pipeline.

  BREAKING: removes `DepositProviderKey`, `LIFI_DEPOSIT_CHAIN_BY_PROVIDER`, and `lifiDepositChainForProvider`. Resolve a provider's deposit target with `getDepositFlow` instead.

## 3.3.1

### Patch Changes

- [#275](https://github.com/lifinance/perps-sdk/pull/275) [`882c3e3`](https://github.com/lifinance/perps-sdk/commit/882c3e335c053512892779b90dbc424dfeaf4f2d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Retain delisted Hyperliquid markets for historical account data while excluding them from live market and trading flows.

## 3.3.0

### Minor Changes

- [#271](https://github.com/lifinance/perps-sdk/pull/271) [`822bb5f`](https://github.com/lifinance/perps-sdk/commit/822bb5ff4ddb238b8b73c77ce65ffd7e498f449d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Ondo `CREATE_DEPOSIT_ADDRESS` session marker and client-side deposit-address provisioning flow. The shared `SessionActionStep` type now carries the fixed Ethereum USDC margin-wallet policy for this action, and the Ondo account config exposes the canonical provisioned address.

- [#273](https://github.com/lifinance/perps-sdk/pull/273) [`ac32417`](https://github.com/lifinance/perps-sdk/commit/ac324179de2843e8dc7521863c986de304db2fb2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose provider-level funding rate periods and payout cadence metadata.

## 3.2.0

### Minor Changes

- [#265](https://github.com/lifinance/perps-sdk/pull/265) [`73fcc51`](https://github.com/lifinance/perps-sdk/commit/73fcc51a843d9294d98c6e0228ea98ba28cf0a5f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `Provider.depositAssets` (`DepositAsset[]`) describing the external on-chain ERC-20 tokens a client routes into to fund an account at a venue — each carrying its canonical on-chain identity — `chainId` (the chain the ERC-20 lives on, a `@lifi/types` `ChainId`), `address`, `decimals` — plus `displaySymbol`/`logoURI` for display. Ordered, with the first entry as the client's default; a single-element list today, with room for multiple deposit currencies later. Distinct from a category's `quoteAsset` (the pricing unit); additive and optional, so existing `/providers` payloads and consumers are unaffected.

## 3.1.0

### Minor Changes

- [#266](https://github.com/lifinance/perps-sdk/pull/266) [`128ad0c`](https://github.com/lifinance/perps-sdk/commit/128ad0cf2ea7a862ad5626eb16b2b9aa8750ecc0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add optional `tags` and `aliases` fields to `Asset` for cross-venue search/grouping metadata.

- [#252](https://github.com/lifinance/perps-sdk/pull/252) [`df52f91`](https://github.com/lifinance/perps-sdk/commit/df52f9175081de8a51b94145a8a7c5337d8b21c6) Thanks [@TristanNcl](https://github.com/TristanNcl)! - count HYPE and BTC as portfolio-margin collateral at their loan-to-value weight when computing available margin

## 3.0.0

### Major Changes

- [#258](https://github.com/lifinance/perps-sdk/pull/258) [`5b463da`](https://github.com/lifinance/perps-sdk/commit/5b463da30aeea57d05bc7daa84610a088c9425c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsSigner` now has exactly two values: `USER` (the end-user's wallet must sign or consent — expect a wallet interaction) and `SDK` (the provider package completes signing with credentials it holds or creates, no user interaction). The previous `AGENT` and `API_KEY` values are removed; each provider package is the authority on what `SDK` means for its venue. The array shape of `signers` is unchanged.

## 2.0.1

### Patch Changes

- [#246](https://github.com/lifinance/perps-sdk/pull/246) [`92372e2`](https://github.com/lifinance/perps-sdk/commit/92372e20db4b30c7cb94466979dd56ff5fc73a2b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Polish package READMEs: consistent badge headers and structure, quick-start snippets, and a WebSocket section in the core README.

## 2.0.0

### Major Changes

- [#238](https://github.com/lifinance/perps-sdk/pull/238) [`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Replace Ondo venue-side REST execution with API-key HMAC signing.

  - **perps-types**: remove `RestCallActionStep`, `RestCallSignedActionStep`, and `SigningMethod.AUTH_TOKEN`; add `SigningMethod.HMAC`, `HmacActionStep`, and `HmacSignedActionStep`. The step names its signing mechanism (like `Eip712ActionStep`/`WasmBlobActionStep`), not its transport. The signed step carries a structured `hmac { keyId, timestampMs, signature }` field — there is no `headers` map on the wire, so no venue header names (nor a Bearer JWT / API secret) can ride it. `request.body` is a pre-serialized string that transits verbatim (the exact bytes the HMAC covers).
  - **perps-sdk**: drop the `AUTH_TOKEN` execution detour and the `executeRestCallActions` plugin hook; `HMAC` steps sign then ride the standard `executeAction` path like EIP-712.
  - **perps-sdk-provider-ondo**: remove the venue-side REST execution model; add per-request HMAC-SHA256 signing (`hmacSignRequest`) with a client-held API key minted silently on first trading use, an `OndoApiKeyStore`, and first-login venue-terms acceptance. The JWT and API secret stay userland — only the HMAC key id, timestamp, and signature leave the client, and the backend builds the venue's transport headers at relay time.

### Minor Changes

- [#238](https://github.com/lifinance/perps-sdk/pull/238) [`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Surface Ondo venue-terms acceptance and API-key creation as explicit setup steps.

  - **perps-types**: add `ActionType.ACCEPT_PROVIDER_TERMS` (provider-level venue terms, distinct from the app-level `META_ACCEPT_TERMS`), `SigningMethod.SESSION` (client-only venue REST authorized by a stored provider session token), and `SessionActionStep` — a marker step carrying no request material, so a backend-authored path or body can never be executed with the client's bearer token. `OndoAccountConfig` gains required `termsAccepted` and `apiKeyRegistered` flags. The `ActionResult` failure variant gains an optional structured `errorCode`.
  - **perps-sdk**: new optional plugin hook `onExecuteResults(address, results)`, invoked after every `executeAction` round-trip on both the execute and provider-setup paths, so plugins can react to structured failures.
  - **perps-sdk-provider-ondo**: venue-terms acceptance moves out of the SIWE login (no more implicit `POST /v1/agreement` on first login) and API-key creation out of lazy first-use minting into explicit `SESSION`-signed setup steps executed directly against the venue; the lazy mint remains as a headless fallback. `getAccount` reports `termsAccepted` (from the login token's `newAccount` flag) and `apiKeyRegistered` (local key presence). A stored API key is evicted when an execute result carries `errorCode: Unauthorized`, so the `REGISTER_API_KEY` setup step re-stages instead of every action failing.
  - **perps-sdk-provider-lighter / -hyperliquid**: exhaustive `ActionType` projections extended for the new member (rejected as unsupported).

## 1.15.1

### Patch Changes

- [#232](https://github.com/lifinance/perps-sdk/pull/232) [`0a2472d`](https://github.com/lifinance/perps-sdk/commit/0a2472df592899019d7a0597a15c1d4986e0633e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Document that `SendAssetParams.collateral` and `SendAssetActionParams.collateral` carry the canonical `Asset.id` of the asset being moved (for Hyperliquid spot assets, the token index as a string), never a display symbol.

## 1.15.0

### Minor Changes

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the auth-token signing taxonomy for venues authenticated by a client-held credential (Ondo first): `SigningMethod.AUTH_TOKEN` / `SigningMethod.SIWE`, `ActionType.SIWE_LOGIN`, the `RestCallActionStep`/`RestCallSignedActionStep` and `SiweActionStep`/`SiweSignedActionStep` pairs, and `OndoAccountConfig` in the `AccountConfig` union. `LIFI_DEPOSIT_CHAIN_BY_PROVIDER` is now `Partial` — providers without a LI.FI deposit chain (ondo) have no entry.

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Snap Ondo order prices and sizes onto the venue's exact tick/lot grid. `formatOrderPrice`/`formatOrderSize` now round against the market's raw increment (via new optional `Market.priceIncrement`/`Market.sizeIncrement` fields) instead of a flat decimal budget, so orders on non-power-of-ten grids (e.g. `0.25`) are no longer rejected on submission.

## 1.14.0

### Minor Changes

- [#224](https://github.com/lifinance/perps-sdk/pull/224) [`4d5424c`](https://github.com/lifinance/perps-sdk/commit/4d5424cf7ea7db1be7fdb4ca958ab649118e3234) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Surface `referralPresent` on `LighterAccountConfig`: `getAccount` reads the applied Lighter referral (SDK-direct, per-user) and `SET_REFERRAL` now projects `satisfied` from it — `true` only when LI.FI's code is the applied one. Lighter referral is mutable, so an account already on another integrator's code stays gateable. Configure LI.FI's code via the new `lighterProvider({ referralCode })` option.

## 1.13.0

### Minor Changes

- [#215](https://github.com/lifinance/perps-sdk/pull/215) [`2c5445d`](https://github.com/lifinance/perps-sdk/commit/2c5445ddb857713ae6cad3e91be671f9dd1f67f4) Thanks [@TristanNcl](https://github.com/TristanNcl)! - feat: add accountSummary WS channel and fix Lighter PnL double-counting (ORD-817)

## 1.12.0

### Minor Changes

- [#214](https://github.com/lifinance/perps-sdk/pull/214) [`b4fbb6a`](https://github.com/lifinance/perps-sdk/commit/b4fbb6a9f6ae7c51aa81bb87e5334b6505770714) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add Lighter per-asset unified-collateral opt-in: `UPDATE_ASSET_COLLATERAL` action with per-asset `{ assetId, enabled }` params, a `SignUpdateAccountAssetConfig` WASM signing arm, a read-side `assetCollateral` projection on the Lighter account config decoded from each held asset's `margin_mode`, and loud rejection of the action in the Hyperliquid mappers.

## 1.11.0

### Minor Changes

- [#212](https://github.com/lifinance/perps-sdk/pull/212) [`fecfa9b`](https://github.com/lifinance/perps-sdk/commit/fecfa9b3255b5f77a1b58b49d790500a61d56561) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Implement Lighter ACCOUNT_MODE switching (Unified vs Simple trading account) via `SignUpdateAccountConfig`: WASM signing arm, typed `accountTradingMode` account state, and descriptor projection.

## 1.10.0

### Minor Changes

- [#207](https://github.com/lifinance/perps-sdk/pull/207) [`b4b7adf`](https://github.com/lifinance/perps-sdk/commit/b4b7adf8ddeabfb4f2bdaf24ecca63f8111b8220) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Lighter `APPROVE_INTEGRATOR` action: a new `ActionType`, a `LighterSigner.dispatch` case that calls the vendored WASM `SignApproveIntegrator`, and pass-through of backend-supplied integrator account index and taker/maker fees on order create/modify signing (nil-sentinel fallback preserves the no-fee wire blob).

## 1.9.0

### Minor Changes

- [#195](https://github.com/lifinance/perps-sdk/pull/195) [`6635800`](https://github.com/lifinance/perps-sdk/commit/66358003ca10fa9afb12dd4ca0608208745f818c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add PerpsErrorCode.Unauthorized (2013) for rejected/invalid caller credentials (e.g. API key); maps to HTTP 401.

## 1.8.0

### Minor Changes

- [#196](https://github.com/lifinance/perps-sdk/pull/196) [`37ddd5b`](https://github.com/lifinance/perps-sdk/commit/37ddd5bc1320388ffebff03d8a47051376ea076b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add optional `chainId?: number` to the public `Provider` type (settlement chain id, aligned to `@lifi/types` `ChainId` values).

## 1.7.0

### Minor Changes

- [#191](https://github.com/lifinance/perps-sdk/pull/191) [`64a0f6f`](https://github.com/lifinance/perps-sdk/commit/64a0f6f8e81db2ccf34e68cc6775705dd9398542) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Type EVM_TX `txParams` as a new generic `EvmCall` interface in perps-types (unencoded viem-style contract call, viem-free) and remove the untyped `as { ... }` cast in the Lighter provider's EVM_TX signer, which now reads the typed `txParams` directly.

## 1.6.0

### Minor Changes

- [#164](https://github.com/lifinance/perps-sdk/pull/164) [`0390904`](https://github.com/lifinance/perps-sdk/commit/0390904489fdacee26af87dce33cbe960e8d8f4e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix Hyperliquid fill order-type detection: maker fills are now reported as `LIMIT` and taker fills leave `Fill.type` undefined, instead of every fill being reported as `MARKET`. `Fill.type` is now optional.

## 1.5.1

### Patch Changes

- [#156](https://github.com/lifinance/perps-sdk/pull/156) [`c4848fb`](https://github.com/lifinance/perps-sdk/commit/c4848fb38f13ae8e02ceccd29049b50af484cbae) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getAccount` now returns the `positions` array it already computes, so consumers no longer need a second `getPositions` call (and its duplicate `clearinghouseState` fan-out) to obtain positions.

## 1.5.0

### Minor Changes

- [#152](https://github.com/lifinance/perps-sdk/pull/152) [`14ee156`](https://github.com/lifinance/perps-sdk/commit/14ee156ce5529dd98148568ae6fcf3a1d86907c6) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Per-market_id streaming for Hyperliquid&Lighter

## 1.4.0

### Minor Changes

- [#150](https://github.com/lifinance/perps-sdk/pull/150) [`ff8eaa4`](https://github.com/lifinance/perps-sdk/commit/ff8eaa4209f9a123546b675e745490c6e4ad1cf3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add SET_REFERRAL action type for the Hyperliquid setReferrer setup gate; classify it as having no account-config projection in both provider mappers.

## 1.3.0

### Minor Changes

- [#141](https://github.com/lifinance/perps-sdk/pull/141) [`906cce8`](https://github.com/lifinance/perps-sdk/commit/906cce8d610f90ff155fc1e830c28689e3a70411) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Added compressed pac, sac channel on hl

## 1.2.0

### Minor Changes

- [#140](https://github.com/lifinance/perps-sdk/pull/140) [`a2b6f9e`](https://github.com/lifinance/perps-sdk/commit/a2b6f9eaa88aa02c10b63c9f11ef1cd3f128fea8) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Add public trades subscription channel for Hyperliquid and Lighter; migrate Hyperliquid orderbook to the compact l2 feed.

## 1.1.0

### Minor Changes

- [#135](https://github.com/lifinance/perps-sdk/pull/135) [`4e3977c`](https://github.com/lifinance/perps-sdk/commit/4e3977c33ac7f93a631899d1b270afb1499e7ea8) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Rename and extend the SDK's all-markets price surface into a market-context surface, and re-source it from the providers' all-markets context feeds so it carries oracle + mark + mid for every market.

## 1.0.1

### Patch Changes

- [#133](https://github.com/lifinance/perps-sdk/pull/133) [`32d357d`](https://github.com/lifinance/perps-sdk/commit/32d357d9965922c8179b83a309f4eab4df9aa627) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Standardize the package README

## 1.0.0

### Major Changes

- [`7810be5`](https://github.com/lifinance/perps-sdk/commit/7810be57709a875c0be520c66d0457cc8b551f4c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - First stable release of `@lifi/perps-types` — the shared, zero-dependency types underpinning the LI.FI Perps SDK and its provider plugins.
