# @lifi/perps-sdk-provider-hyperliquid

## 43.1.0

### Minor Changes

- [#873](https://github.com/lifinance/perps-sdk/pull/873) [`377f6aa`](https://github.com/lifinance/perps-sdk/commit/377f6aac52bb0bb88d71825c0dff2a7e892730ae) Thanks [@mmioana](https://github.com/mmioana)! - Add the optional `unrealizedPnl` and `returnOnEquity` fields to `Balance`. Hyperliquid fills them on priced spot balances from the `entryNtl` cost basis, in the account read and in the `spotBalances` stream. A balance without a positive cost basis has neither field.

### Patch Changes

- Updated dependencies [[`377f6aa`](https://github.com/lifinance/perps-sdk/commit/377f6aac52bb0bb88d71825c0dff2a7e892730ae)]:
  - @lifi/perps-types@33.5.0

## 43.0.0

### Major Changes

- [#865](https://github.com/lifinance/perps-sdk/pull/865) [`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read venue fees for each market, use optional builder fee side rules, and show the Lighter builder fee separately from the total fee.

  Extended, Hyperliquid, and Ondo remove the public constants `EXTENDED_BASE_FEE_TIER`, `HYPERLIQUID_FEE_TIER_FALLBACK`, and `ONDO_BASE_FEE_TIER`, respectively. Use `getBaseFeeTier` for the public base tier or `PerpsClient.getFeeTierForMarket` for the market rate for an account.

### Patch Changes

- [#869](https://github.com/lifinance/perps-sdk/pull/869) [`78a00ad`](https://github.com/lifinance/perps-sdk/commit/78a00ad84b10181ad1d35342716278869af16fc5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional validation hook for provider plugins. Lighter and Extended reject mismatched deposits. Hyperliquid rejects mismatched withdrawals and asset sends before the wallet signs.

- Updated dependencies [[`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716)]:
  - @lifi/perps-types@33.2.0

## 42.0.1

### Patch Changes

- [#853](https://github.com/lifinance/perps-sdk/pull/853) [`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007) Thanks [@philippzentner](https://github.com/philippzentner)! - Use TypeScript 7 through TSRS to build the CommonJS, ESM, and declaration files. The package entry points stay the same.

- [#859](https://github.com/lifinance/perps-sdk/pull/859) [`1414282`](https://github.com/lifinance/perps-sdk/commit/141428228e944b0d73f1acd01fd1a48cce31f23c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid account summaries use `config.spotAvailableMargin` for unified and portfolio-margin accounts. This field sums spot margin-token totals minus holds instead of using `config.availableAfterMaintenance`. The WebSocket summary retains the last valid margin when a spot frame contains an invalid margin amount.

- Updated dependencies [[`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007), [`540d272`](https://github.com/lifinance/perps-sdk/commit/540d272c3a40197aa5d6259140cda57c74353888), [`1414282`](https://github.com/lifinance/perps-sdk/commit/141428228e944b0d73f1acd01fd1a48cce31f23c)]:
  - @lifi/perps-types@33.1.0

## 42.0.0

### Major Changes

- [#839](https://github.com/lifinance/perps-sdk/pull/839) [`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsProviderPlugin` has no `triggerOrders` member. The Hyperliquid, Lighter, Lighter RH, Ondo, and Extended providers do not declare it. Read the TP/SL rules of a provider from `Provider.rules.orders.trigger`, which `getProviders` gives. `LIGHTER_MARKET_SLIPPAGE_PERCENT` stays exported.

### Patch Changes

- [#842](https://github.com/lifinance/perps-sdk/pull/842) [`056f465`](https://github.com/lifinance/perps-sdk/commit/056f46502c99461229c54fa7d1a944a55a6d82db) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Hyperliquid `accountSummary` stream adds the spot balances to `portfolioValue` in every account mode. A Manual-mode account now streams the same `portfolioValue` as the REST `getAccountSummary`. The streamed `availableMargin` of a Manual-mode account does not include the spot balances. The stream now opens a spot state subscription in every account mode, and the first `accountSummary` waits for the spot state. A provider without an SDK client still streams the perps equity only.

- Updated dependencies [[`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9), [`056f465`](https://github.com/lifinance/perps-sdk/commit/056f46502c99461229c54fa7d1a944a55a6d82db), [`409c8aa`](https://github.com/lifinance/perps-sdk/commit/409c8aa7d28a33be8db66aa3ed5809217c319a40)]:
  - @lifi/perps-sdk@39.0.0
  - @lifi/perps-types@33.0.0

## 41.0.0

### Minor Changes

- [#824](https://github.com/lifinance/perps-sdk/pull/824) [`79286d9`](https://github.com/lifinance/perps-sdk/commit/79286d9f84f5af1a699c58e29e3c63175956bf60) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each `AccountConfig` arm has a required `pooledCollateral: boolean`. The value is `true` when the account holds spot and perps collateral in one balance.

  - Hyperliquid sets `true` for the `unifiedAccount` and `portfolioMargin` abstraction modes, and `false` for all other modes.
  - Lighter and Lighter RH set `true` for the unified trading mode (`accountTradingMode` `1`), and `false` for all other modes.
  - Ondo and Extended always set `false`.

  Action: code that builds a `HyperliquidAccountConfig`, `LighterAccountConfig`, `OndoAccountConfig`, or `ExtendedAccountConfig` must set `pooledCollateral`.

### Patch Changes

- [#816](https://github.com/lifinance/perps-sdk/pull/816) [`f14d934`](https://github.com/lifinance/perps-sdk/commit/f14d9349001d43504be801307662a47a44cd443b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid `getOrders` returns regular, trigger, and TWAP orders newest `createdAt` first. It applies `limit` and `cursor`, and `pagination.hasMore` and `pagination.cursor` give the next page. Thus, a new TWAP is the first row of the order history, not the last row.

- [#820](https://github.com/lifinance/perps-sdk/pull/820) [`155402b`](https://github.com/lifinance/perps-sdk/commit/155402ba719dded18a2ff03d0637f059014b85d8) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `Provider.rules`, a `ProviderRuleSet` that holds the static venue rules from `/providers`. `Provider` no longer has `minDepositUsd`, `minOrderValueUsd`, `minReduceOrderValueUsd`, `minWithdrawalUsd`, `depositFeeUsd`, `withdrawalFeeUsd`, `leveragePrecision`, or `funding`. Read the transfer values from `rules.transfers`, the leverage precision from `rules.margin.leveragePrecision`, and the funding cadence from `rules.funding`. `Market` now holds `minOrderValueUsd` and `minReduceOrderValueUsd` for perps and spot markets, and `rules.orders.minOrderValueScope` names the orders that the minimum applies to. Hyperliquid `getWithdrawableBalances` reads the withdrawal fee from `rules.transfers.withdrawalFeeUsd`.

- [#821](https://github.com/lifinance/perps-sdk/pull/821) [`e1bce5a`](https://github.com/lifinance/perps-sdk/commit/e1bce5a2a97ffe7a0cad9468068dbb4866430b1c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The `orderUpdates` stream gives a TP/SL leg of a resting limit order the PENDING status and its `parentOrderId`, as `getOrders` does.

- [#822](https://github.com/lifinance/perps-sdk/pull/822) [`eaf7918`](https://github.com/lifinance/perps-sdk/commit/eaf7918a4393fb9119b2fa1636bd1a4fb0ccee7b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - A filled Hyperliquid reduce-only order reports `filledSize` as `origSz` minus `sz` again. An open or cancelled reduce-only order with `sz` below `origSz` still reports `filledSize: null`.

- [#826](https://github.com/lifinance/perps-sdk/pull/826) [`d0b38e2`](https://github.com/lifinance/perps-sdk/commit/d0b38e21ed8637340ea903aa57d0d13770c174c7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map a perps category to its wire dex name in one helper. Behavior does not change.

- Updated dependencies [[`02f114e`](https://github.com/lifinance/perps-sdk/commit/02f114ef3ed4825afffb6331575edb284a0a8807), [`a39bf23`](https://github.com/lifinance/perps-sdk/commit/a39bf23b9d1a9ce7fbef237888cedf5a3e9b80a5), [`7e268dd`](https://github.com/lifinance/perps-sdk/commit/7e268dd1d89572896fbc7b7a9dcb521016c4c18a), [`c20bbc9`](https://github.com/lifinance/perps-sdk/commit/c20bbc9a4638b0d3fcf0b79ca0c7a25d12e4dce7), [`155402b`](https://github.com/lifinance/perps-sdk/commit/155402ba719dded18a2ff03d0637f059014b85d8), [`79286d9`](https://github.com/lifinance/perps-sdk/commit/79286d9f84f5af1a699c58e29e3c63175956bf60)]:
  - @lifi/perps-sdk@38.0.0
  - @lifi/perps-types@32.0.0

## 40.0.1

### Patch Changes

- [#749](https://github.com/lifinance/perps-sdk/pull/749) [`fdfa5da`](https://github.com/lifinance/perps-sdk/commit/fdfa5da8941d5d08e502f1fe3e967931994822a5) Thanks [@Kayanski](https://github.com/Kayanski)! - Add the API key revoke action.

  - **perps-types**: add `ActionType.REVOKE_API_KEY`, which takes no params. It deletes the venue API keys that the SDK created (Extended first).
  - **perps-sdk-provider-ondo**, **perps-sdk-provider-lighter**, **perps-sdk-provider-hyperliquid**: the account-config projection refuses `REVOKE_API_KEY` as a setup descriptor, like other actions that the venue does not use.

- [#748](https://github.com/lifinance/perps-sdk/pull/748) [`e8cc8b1`](https://github.com/lifinance/perps-sdk/commit/e8cc8b183d5c414d8fa5b625b0355832c6b70c57) Thanks [@Kayanski](https://github.com/Kayanski)! - Add the Stark signing step for venues that settle on Starknet (Extended first).

  - **perps-types**: add `SigningMethod.STARK`, `StarkActionStep` and `StarkSignedActionStep`.
    - `StarkActionStep`: the `stark` key holds a backend-built venue request and a list of `StarkMessage` items. Each venue defines its message `type` and `fields`, and its provider package exports the exact shapes. The provider signs each message with the account's Stark key and writes the signature into the request body at `signaturePath`. An empty message list marks a request that the API key alone authorizes, for example a cancel.
    - `StarkSignedActionStep`: the signed request for `executeAction`. When the provider already sent the request to the venue with its client-held API key, `clientSent` carries the venue order id, and the backend only records the request. Without `clientSent`, the backend sends the request.
  - **perps-types**: add `ActionType.CREATE_ACCOUNT`, for a venue that opens the account in a separate step (Extended onboarding).
  - **perps-sdk-provider-ondo**, **perps-sdk-provider-lighter**, **perps-sdk-provider-hyperliquid**: the account-config projection refuses `CREATE_ACCOUNT` as a setup descriptor, like other actions that the venue does not use.

- [#764](https://github.com/lifinance/perps-sdk/pull/764) [`2cf13e4`](https://github.com/lifinance/perps-sdk/commit/2cf13e47eeb76c1ce9983a4f5bfa709fc065ecdf) Thanks [@Kayanski](https://github.com/Kayanski)! - A WebSocket channel open that fails no longer leaves a wire subscription that each reconnect sends again.

  - **perps-sdk**: add `WsProviderBase.openWires`. It registers the wire subscriptions of a channel and waits for the socket. If one of these steps fails, it runs the release of the channel and rethrows the error.
  - **perps-sdk-provider-hyperliquid**: the `positions` and `accountSummary` channels, and the channels with one wire subscription, use `openWires`. Before this change, a failed `rws.ready()` kept the subscription and the `clearinghouseRefs` count, so the SDK never sent the unsubscribe frame.

- Updated dependencies [[`774aafb`](https://github.com/lifinance/perps-sdk/commit/774aafbb6efe9d1ceaee105457fb982fe6c66f56), [`fdfa5da`](https://github.com/lifinance/perps-sdk/commit/fdfa5da8941d5d08e502f1fe3e967931994822a5), [`e8cc8b1`](https://github.com/lifinance/perps-sdk/commit/e8cc8b183d5c414d8fa5b625b0355832c6b70c57)]:
  - @lifi/perps-types@31.1.0

## 40.0.0

### Major Changes

- [#788](https://github.com/lifinance/perps-sdk/pull/788) [`f8bcdf3`](https://github.com/lifinance/perps-sdk/commit/f8bcdf39ac656a40ae9fc645c29128e5c21f3b00) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Order consumers must handle `null` in `filledSize`. Hyperliquid reports `null` for a reduce-only order when its size can reflect a reduction rather than a trade. A size reduction alone no longer gives a partial fill.

### Patch Changes

- Updated dependencies [[`f8bcdf3`](https://github.com/lifinance/perps-sdk/commit/f8bcdf39ac656a40ae9fc645c29128e5c21f3b00), [`998b33c`](https://github.com/lifinance/perps-sdk/commit/998b33cb446a304176db9c23e50962e59aacc65f)]:
  - @lifi/perps-types@31.0.0
  - @lifi/perps-sdk@37.0.0

## 39.1.1

### Patch Changes

- [#787](https://github.com/lifinance/perps-sdk/pull/787) [`d4ecff5`](https://github.com/lifinance/perps-sdk/commit/d4ecff50a8893982c2836ce497d1fb601aad8094) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The activity reads map a Hyperliquid `send` between the spot and perps balances of the queried account to `INTERNAL_TRANSFER`.

- [#790](https://github.com/lifinance/perps-sdk/pull/790) [`a07a384`](https://github.com/lifinance/perps-sdk/commit/a07a384f2e9a274dad663df777e3b039d493cfdb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Use the `FILL_ROWS_CAP` constant for the fill page size in the Hyperliquid liquidation history fetch.

- [#795](https://github.com/lifinance/perps-sdk/pull/795) [`9cee119`](https://github.com/lifinance/perps-sdk/commit/9cee119991afdb6981d59ce977649616d8ee8e42) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid `getActivity` for a vault account skips a `vaultDeposit` row without a depositor address and returns the other rows. The warning identifies the missing depositor.

- [#785](https://github.com/lifinance/perps-sdk/pull/785) [`81f373d`](https://github.com/lifinance/perps-sdk/commit/81f373d59975765283f7f7a0a25fbea11bc99e70) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Keep support for viem `2.57.11` and accept `^2.57.17`, which starts with the fix for Hyperliquid EIP-712 signing.

- Updated dependencies [[`7a1c3f3`](https://github.com/lifinance/perps-sdk/commit/7a1c3f39cc3cc2c7d35b794fcf55a9accf892369), [`a78be88`](https://github.com/lifinance/perps-sdk/commit/a78be8873904a3c1c1f4a222888bc467c0410c4a), [`159c5af`](https://github.com/lifinance/perps-sdk/commit/159c5af283bd31acd1f6586c32d95c776471b9cf)]:
  - @lifi/perps-types@30.6.0

## 39.1.0

### Minor Changes

- [#767](https://github.com/lifinance/perps-sdk/pull/767) [`7126499`](https://github.com/lifinance/perps-sdk/commit/7126499044def1ef0d822e05be77aee6f23a865a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `getMarginHealth` to the client and to the Hyperliquid, Lighter, Lighter RH, and Ondo providers. It gives the current cross-margin ratio and the venue liquidation threshold as a `MarginHealth`.

- [#768](https://github.com/lifinance/perps-sdk/pull/768) [`c1e1cf9`](https://github.com/lifinance/perps-sdk/commit/c1e1cf96f5d825c68f18dd8599e67a65a20ac1e7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the opt-in `bounds` to `getPortfolioHistory`: an inclusive `start` and `end` in Unix milliseconds. A bounded read returns the latest valid sample at or before `start` as `PortfolioHistoryResponse.opening`, when the venue has one, and only the samples after `start` through `end` as `points`. `pnl` and `netTransfers` are relative to the first returned sample, and an absent `opening` never means a zero balance. Lighter and Lighter RH read `/api/v1/pnl` from one bucket before `start` through `end`, at the earliest from 0, with `count_back` plus one for the finite ranges. Hyperliquid and Ondo take the opening from the native preset, or from the narrowest wider preset of the same scope that has one. A wider preset the SDK cannot join or read is skipped with a warning. `@lifi/perps-types` adds `PortfolioHistoryBounds`, and `@lifi/perps-sdk` exports `buildPortfolioHistoryWindow`. A request without `bounds` keeps its behavior.

### Patch Changes

- Updated dependencies [[`7126499`](https://github.com/lifinance/perps-sdk/commit/7126499044def1ef0d822e05be77aee6f23a865a), [`c1e1cf9`](https://github.com/lifinance/perps-sdk/commit/c1e1cf96f5d825c68f18dd8599e67a65a20ac1e7)]:
  - @lifi/perps-types@30.4.0

## 39.0.2

### Patch Changes

- [#756](https://github.com/lifinance/perps-sdk/pull/756) [`bd61377`](https://github.com/lifinance/perps-sdk/commit/bd613774c3d33f7982f4fafd7303c0b9ff627f69) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `isDecimalStringEqual` and `safeIsDecimalStringEqual` for exact decimal-string equality. The Hyperliquid, Lighter, and Ondo providers use them for their equality checks, and their results do not change.

- [#761](https://github.com/lifinance/perps-sdk/pull/761) [`02b11de`](https://github.com/lifinance/perps-sdk/commit/02b11decea0969e3bbb413927040f8d187d5f530) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid spot balance assets keep the non-empty `displayName` of the registry asset with the same token ID in account snapshots and `spotBalances` frames.

## 39.0.1

### Patch Changes

- [#747](https://github.com/lifinance/perps-sdk/pull/747) [`c7fd241`](https://github.com/lifinance/perps-sdk/commit/c7fd2414397243aee857e1b6b4f9266df145d867) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Publish the Hyperliquid and Ondo providers against the `@lifi/perps-sdk` plugin contract that forwards caller params to `resolveActionRequest` and accepts a requested native IMF in `isLeverageEqual`. Both providers ignore the new arguments, so their behavior does not change.

- Updated dependencies [[`a113ae9`](https://github.com/lifinance/perps-sdk/commit/a113ae94d35627995a4d49211e81034cea56844c)]:
  - @lifi/perps-types@30.2.0

## 39.0.0

### Major Changes

- [#745](https://github.com/lifinance/perps-sdk/pull/745) [`8d1402c`](https://github.com/lifinance/perps-sdk/commit/8d1402c941dd9ca39a890ea3be59594bd57fa05e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Require provider-owned `calculateRoe`, `remarkPosition`, and leverage comparison against complete market settings.

  Replace the removed core SDK exports `isLeverageEqual`, `safeIsLeverageEqual`, and `remarkPosition` with bound-provider methods. The new `remarkPositionValues` export performs provider-independent mark arithmetic and clears stale ROE. `buildPosition` retains explicit `returnOnEquity` but no longer calculates it when absent; use `provider.calculateRoe(position)`.

  Lighter `Position.leverage` changes from a two-decimal calculation/display value to a one-decimal display value. The exact IMF remains in `initialMarginFractionBps`, an integer `DecimalString` measured in basis points. Position ROE uses that IMF rather than rounded leverage. Market settings retain request-compatible `leverage` and add `displayLeverage` and `initialMarginFractionBps`. Hyperliquid and Ondo retain their existing financial results.

  Lighter leverage comparison encodes the requested leverage as an integer IMF and compares it with `initialMarginFractionBps`. It does not impose order-submission precision limits or use rounded order and display leverage. Order-submission validation remains unchanged.

### Patch Changes

- Updated dependencies [[`8d1402c`](https://github.com/lifinance/perps-sdk/commit/8d1402c941dd9ca39a890ea3be59594bd57fa05e)]:
  - @lifi/perps-sdk@36.0.0
  - @lifi/perps-types@30.1.0

## 38.0.0

### Minor Changes

- [#743](https://github.com/lifinance/perps-sdk/pull/743) [`7181eca`](https://github.com/lifinance/perps-sdk/commit/7181eca8a2ef22d3ccb6c7320ec175548ec2d8d3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Require `PerpsProviderPlugin.isLeverageEqual` on every custom provider plugin. Hyperliquid and Ondo compare decimal values exactly. Lighter compares the stored integer IMF and rejects unsupported requested precision and zero IMF values.

### Patch Changes

- Updated dependencies [[`7181eca`](https://github.com/lifinance/perps-sdk/commit/7181eca8a2ef22d3ccb6c7320ec175548ec2d8d3)]:
  - @lifi/perps-sdk@35.0.0

## 37.0.0

### Patch Changes

- Updated dependencies [[`44ec4bc`](https://github.com/lifinance/perps-sdk/commit/44ec4bc7846dccda7e21997cd602a40122c4ed1d)]:
  - @lifi/perps-types@30.0.0
  - @lifi/perps-sdk@34.0.0

## 36.1.0

### Minor Changes

- [#725](https://github.com/lifinance/perps-sdk/pull/725) [`d02fc2b`](https://github.com/lifinance/perps-sdk/commit/d02fc2b4a8df2fbdf5f430dec3b6e34fdb3dfcc7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Fill` has three optional fields for a closing fill: `closedSize`, `entryPrice` and `returnOnEquity`. Each provider sets them on `getFills` and on the `fills` stream. Lighter takes `realizedPnl` from the venue `ask_account_pnl` or `bid_account_pnl` when the trade row has it. On the `fills` stream, a frame waits for a maximum of `WS_FRAME_ENRICHMENT_TIMEOUT_MS` for its leverage read, and then emits without `returnOnEquity`. `@lifi/perps-sdk` exports `buildFill`, `calculateFillClosedSize` and `WS_FRAME_ENRICHMENT_TIMEOUT_MS`.

### Patch Changes

- [#723](https://github.com/lifinance/perps-sdk/pull/723) [`90d810b`](https://github.com/lifinance/perps-sdk/commit/90d810bf5614c80291154d3f4c7ec9b8e6b947c6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - If a caller aborts a request with a custom reason or with `AbortSignal.timeout()`, the request rejects with `signal.reason`, not with `PerpsError(ServerError)`. For this cancel, `fetchWithRetry` does not call `shouldRetry` and does not wait for a retry delay. The new `isAbortRejection(error, signal)` export identifies a cancel. To tell a cancel from a failure, call `isAbortRejection`, not `error instanceof PerpsError`. The Hyperliquid order reads use the same check: if the explorer read fails, the orders return without explorer links, also when the signal aborts later.

- Updated dependencies [[`d02fc2b`](https://github.com/lifinance/perps-sdk/commit/d02fc2b4a8df2fbdf5f430dec3b6e34fdb3dfcc7), [`91fb97a`](https://github.com/lifinance/perps-sdk/commit/91fb97a30fddccb609385dd03ac42b55c4ee8f69)]:
  - @lifi/perps-types@29.1.0

## 36.0.0

### Major Changes

- [#704](https://github.com/lifinance/perps-sdk/pull/704) [`d7f06c6`](https://github.com/lifinance/perps-sdk/commit/d7f06c652528b9d5271e281d35780da66c9c583b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `InternalTransferActivity` and `InternalTransferBalance` to the shared activity contract. Hyperliquid staking, borrow-lend, and spot/perps movements return `INTERNAL_TRANSFER` with source and destination balances, not a counterparty. Include `INTERNAL_TRANSFER` in activity filters and handle the new union member. `TRANSFER` retains its counterparty requirement and returns genuine transfers only. Venue amounts and borrow-lend metadata remain unchanged. A repeated Hyperliquid ledger row id gets an occurrence suffix (`:1`, `:2`), so identical zero-hash rows stay distinct across pages.

### Minor Changes

- [#703](https://github.com/lifinance/perps-sdk/pull/703) [`09c13fc`](https://github.com/lifinance/perps-sdk/commit/09c13fcecd74cc9c8692a1129651f35afed0d30a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add optional cumulative net transfer amounts in USD to portfolio history, with account-specific scope and explicit unavailable coverage.

- [#702](https://github.com/lifinance/perps-sdk/pull/702) [`0a124cd`](https://github.com/lifinance/perps-sdk/commit/0a124cdd1b3384c1aaf2170c8d8d8844fcfd0eaf) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add standalone fee and reward activities for Hyperliquid priority gas, activation gas, and reward claims, with resolved assets and unchanged decimal amounts.

- [#705](https://github.com/lifinance/perps-sdk/pull/705) [`f9594b4`](https://github.com/lifinance/perps-sdk/commit/f9594b40b624442e76d112e33e00d707be108ca2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional subscription-error callback. Report venue authentication rejection without a change to socket status, stop rejected private feeds, and resolve current credentials for explicit subscriptions after recovery. `WsProviderBase` exposes `rejectChannel` and `wireSubs` to subclasses. The Ondo provider waits for the venue login acknowledgement and reports a missing acknowledgement as `TimeoutError`.

### Patch Changes

- Updated dependencies [[`08776f0`](https://github.com/lifinance/perps-sdk/commit/08776f00e6cb485bf7916205c25cd1729e377339), [`09c13fc`](https://github.com/lifinance/perps-sdk/commit/09c13fcecd74cc9c8692a1129651f35afed0d30a), [`0a124cd`](https://github.com/lifinance/perps-sdk/commit/0a124cdd1b3384c1aaf2170c8d8d8844fcfd0eaf), [`d7f06c6`](https://github.com/lifinance/perps-sdk/commit/d7f06c652528b9d5271e281d35780da66c9c583b)]:
  - @lifi/perps-types@29.0.0

## 35.1.0

### Minor Changes

- [#718](https://github.com/lifinance/perps-sdk/pull/718) [`d959e5a`](https://github.com/lifinance/perps-sdk/commit/d959e5a50443ca86d8ef69db85b41a5a94abe0de) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position.returnOnEquity` uses the entry notional ÷ the current leverage: `unrealizedPnl ÷ (|size| × entryPrice ÷ leverage) × 100`. `buildPosition` and `remarkPosition` calculate it with `calculateInitialMarginRoe`, so margin that the user adds to an isolated position does not change it. The Hyperliquid mapper passes the venue `returnOnEquity` as a percent, and `HlPosition` declares it. Hyperliquid and Ondo use the same formula for their venue figure.

  `buildPosition` omits calculated ROE when PnL is not decimal, or size, entry price, or leverage is not positive.
  `remarkPosition` applies the same rule.

  Hyperliquid warns once per market when a present venue ROE is not decimal, then uses the calculated fallback when inputs permit.

### Patch Changes

- Updated dependencies [[`d959e5a`](https://github.com/lifinance/perps-sdk/commit/d959e5a50443ca86d8ef69db85b41a5a94abe0de)]:
  - @lifi/perps-types@28.0.1

## 35.0.0

### Minor Changes

- [#712](https://github.com/lifinance/perps-sdk/pull/712) [`c2a413a`](https://github.com/lifinance/perps-sdk/commit/c2a413abce7635c1b2148767654c2e31f7efd8ac) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The `marketsContext` channel delivers a maximum of one event each `WS_MARKETS_CONTEXT_INTERVAL_MS` (1,000 ms) for each provider. The first event after the channel opens is immediate. Wire frames inside the gap coalesce, and the newest context map is delivered when the gap ends. `WsProviderBase.emitMarketsContext` holds the one implementation. The `marketContext` channel and all other channels have no limit.

- [#713](https://github.com/lifinance/perps-sdk/pull/713) [`be3da03`](https://github.com/lifinance/perps-sdk/commit/be3da034991fa396ada33b4e963880d609cd3c20) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position` has four optional fields: `positionValue`, `returnOnEquity`, `effectiveLeverage` and `liquidationDistance`.
  Each provider sets them on REST reads and on the `positions` stream.
  `effectiveLeverage` and `liquidationDistance` use half-up rounding to two decimal places.
  `buildPosition` removes stale calculated leverage and distance, and omits distance for nonpositive liquidation prices.

  `remarkPosition` recalculates fields for a live mark with the input snapshot's margin.
  It preserves snapshot PnL when the entry price or size cannot support recalculation.

### Patch Changes

- Updated dependencies [[`8342127`](https://github.com/lifinance/perps-sdk/commit/834212751d932dfe81f8502d714316da08cf396a), [`c2a413a`](https://github.com/lifinance/perps-sdk/commit/c2a413abce7635c1b2148767654c2e31f7efd8ac), [`be3da03`](https://github.com/lifinance/perps-sdk/commit/be3da034991fa396ada33b4e963880d609cd3c20)]:
  - @lifi/perps-types@28.0.0
  - @lifi/perps-sdk@33.0.0

## 34.0.0

### Patch Changes

- Updated dependencies [[`1230b65`](https://github.com/lifinance/perps-sdk/commit/1230b6517f9c27b6ce53a195a4d9107aa076f44a)]:
  - @lifi/perps-sdk@32.0.0

## 33.0.0

### Major Changes

- [#686](https://github.com/lifinance/perps-sdk/pull/686) [`13dcf3c`](https://github.com/lifinance/perps-sdk/commit/13dcf3c7cec2aa660d7545b2ae37d6942a417d47) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `MarketContext` has a required `provider` field, because a `marketId` is unique only within one provider. The Hyperliquid, Lighter, and Ondo WS providers set `provider` to the provider key of the instance on each `marketsContext` and `marketContext` emit. The `mapMarketContext` functions of the Hyperliquid and Lighter providers take the provider key as their first argument.

### Patch Changes

- Updated dependencies [[`13dcf3c`](https://github.com/lifinance/perps-sdk/commit/13dcf3c7cec2aa660d7545b2ae37d6942a417d47)]:
  - @lifi/perps-types@27.0.0
  - @lifi/perps-sdk@31.0.0

## 32.0.0

### Major Changes

- [#688](https://github.com/lifinance/perps-sdk/pull/688) [`71ba993`](https://github.com/lifinance/perps-sdk/commit/71ba993b7c25a6c36dacc3e08f92c5371ef288c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `viem` is now a required peer dependency, limited to `>=2.57.11 <2.57.12`. Install `viem@2.57.11` in your app. `viem` 2.57.12 and later reject the Hyperliquid `HyperliquidTransaction:*` EIP-712 type names, so user-signed Hyperliquid actions fail before the wallet signs.

### Patch Changes

- Updated dependencies [[`71ba993`](https://github.com/lifinance/perps-sdk/commit/71ba993b7c25a6c36dacc3e08f92c5371ef288c0)]:
  - @lifi/perps-sdk@30.0.0

## 31.0.3

### Patch Changes

- [#683](https://github.com/lifinance/perps-sdk/pull/683) [`7a942aa`](https://github.com/lifinance/perps-sdk/commit/7a942aa3fa0c480e91505a01e649e74c28b40b79) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Reuse the shared liquidated-account check in the Hyperliquid fill mapper. This is an internal change with no change to the mapped fills.

- [#684](https://github.com/lifinance/perps-sdk/pull/684) [`59ceada`](https://github.com/lifinance/perps-sdk/commit/59ceada74d3183dff6775838f5d0a4fd482e647e) Thanks [@mmioana](https://github.com/mmioana)! - Add a shared spot category id and an order direction label.

  - `@lifi/perps-types` exports `SPOT_CATEGORY_ID` and the type `OrderSideLabel`.
  - `@lifi/perps-sdk` exports `isSpotCategory(categoryId)` and `orderSideLabel(side, market)`. `orderSideLabel` returns an `OrderSideLabel`: `'Buy'` or `'Sell'` on a spot market, and `'Long'` or `'Short'` on a perp market.
  - The Hyperliquid and Lighter providers use `SPOT_CATEGORY_ID` and `isSpotCategory`.

  Migration: `@lifi/perps-sdk-provider-lighter` does not export `LIGHTER_SPOT_CATEGORY_ID`. Replace `LIGHTER_SPOT_CATEGORY_ID` with `SPOT_CATEGORY_ID` from `@lifi/perps-types`.

- Updated dependencies [[`59ceada`](https://github.com/lifinance/perps-sdk/commit/59ceada74d3183dff6775838f5d0a4fd482e647e)]:
  - @lifi/perps-types@26.1.0

## 31.0.2

### Patch Changes

- [#681](https://github.com/lifinance/perps-sdk/pull/681) [`1e136ed`](https://github.com/lifinance/perps-sdk/commit/1e136edd957b24589e57869ef13259bf9b46ff32) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Include Hyperliquid TWAP slice executions in `getFills` history and in the `fills` WebSocket channel.

## 31.0.1

### Patch Changes

- [#678](https://github.com/lifinance/perps-sdk/pull/678) [`aa44edb`](https://github.com/lifinance/perps-sdk/commit/aa44edb79828f257e9fc7f8ef3057d6ae05cf250) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `estimateOrderLiquidationPrice` and `safeEstimateOrderLiquidationPrice`. They hold the margin mode check, the side check, and the mapping from `LiquidationEstimateParams.position` to the open position. A `position` without a `size` now throws a `ValidationError` that names `size` and `position`.

## 31.0.0

### Major Changes

- [#664](https://github.com/lifinance/perps-sdk/pull/664) [`c762ed9`](https://github.com/lifinance/perps-sdk/commit/c762ed9abbd33c97e24fc56b8c5d99a336d9e6bc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Orders and fills keep venue liquidation data: `RegularOrder.isLiquidation` marks a venue liquidation order, and `Fill.liquidation` gives the `LiquidationMethod` and mark price on the fill of the liquidated account only. Hyperliquid `mapFill` now takes the account address as its third argument.

- [#668](https://github.com/lifinance/perps-sdk/pull/668) [`7e36201`](https://github.com/lifinance/perps-sdk/commit/7e362012ac6f95297d481cd9b256506bbf68478f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position.liquidationPrice` is optional. An absent value means that the venue gives no liquidation price. The Hyperliquid provider leaves it absent for a `null` or empty `liquidationPx`, and does not give `'0'`.

  `LiquidationEstimateParams` has a required `marginMode`, an optional `size`, and an optional `position`. `estimateLiquidationPrice` takes an optional `size` and `current` position, and blends the order into that position. The Hyperliquid `calculateLiquidationPrice` takes `(params, maxLeverage)`. It gives `undefined` for a cross order or a cross position, and for an order against the side of the position. For an isolated add, it blends the order into the open position.

### Patch Changes

- [#671](https://github.com/lifinance/perps-sdk/pull/671) [`df4bc37`](https://github.com/lifinance/perps-sdk/commit/df4bc37cfa0cc856872e22bdc7423740e7255846) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Share one check for the liquidated account across the Hyperliquid liquidation activity and history code.

- [#675](https://github.com/lifinance/perps-sdk/pull/675) [`5dd8643`](https://github.com/lifinance/perps-sdk/commit/5dd8643c3a2298eaa9e7836750b98459df3e633c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - A Hyperliquid `Fill` does not set `type`, because a Hyperliquid fill row does not name the type of the originating order. A maker fill can come from a limit order or from a triggered limit order.

- [#663](https://github.com/lifinance/perps-sdk/pull/663) [`bfadc85`](https://github.com/lifinance/perps-sdk/commit/bfadc85848dda4908b6fa16789451ce5b6dae89f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - A running TWAP shows the correct filled size, remaining size, and average price when the account has more than 2,000 TWAP slice fills. If `userTwapSliceFills` is full and its oldest row is not newer than a running TWAP start, `getOrders` and `getOrder` also read `userTwapSliceFillsByTime`.

- Updated dependencies [[`c762ed9`](https://github.com/lifinance/perps-sdk/commit/c762ed9abbd33c97e24fc56b8c5d99a336d9e6bc), [`5dd8643`](https://github.com/lifinance/perps-sdk/commit/5dd8643c3a2298eaa9e7836750b98459df3e633c), [`5969841`](https://github.com/lifinance/perps-sdk/commit/59698419801029ae242b96b8530cd1a474a2d35a), [`7e36201`](https://github.com/lifinance/perps-sdk/commit/7e362012ac6f95297d481cd9b256506bbf68478f), [`f9352a7`](https://github.com/lifinance/perps-sdk/commit/f9352a7ef957a894f732d7c39fee436146326424), [`4b814fa`](https://github.com/lifinance/perps-sdk/commit/4b814fa0207bbdf51d27d04248d0d50027cb7d0b), [`a2d775d`](https://github.com/lifinance/perps-sdk/commit/a2d775ddd25053b26cc8cbb4d9a4148b00d56f41)]:
  - @lifi/perps-types@26.0.0
  - @lifi/perps-sdk@29.0.0

## 30.0.2

### Patch Changes

- [#658](https://github.com/lifinance/perps-sdk/pull/658) [`499c686`](https://github.com/lifinance/perps-sdk/commit/499c686253d282fdd04611f71b01504b28e4cb2a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read running Hyperliquid TWAP progress from slice fills in `getOrders` and `getOrder`.
  Request `userTwapSliceFills` only for running TWAPs, and preserve required-feed failures.
  Map completed execution to `FILLED` and keep the remaining size nonnegative.
  Export `HlTwapSliceFill` for the venue response.

- [#659](https://github.com/lifinance/perps-sdk/pull/659) [`302546e`](https://github.com/lifinance/perps-sdk/commit/302546e3eed2c6c0e8004a25ec7715351090ff09) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `HlSpotTransferDelta.nonce` accepts `null`, because Hyperliquid sends `nonce: null` on some `spotTransfer` ledger rows.

## 30.0.1

### Patch Changes

- [#654](https://github.com/lifinance/perps-sdk/pull/654) [`7cbf713`](https://github.com/lifinance/perps-sdk/commit/7cbf7135e8cc81569eb5ac5aab7bd350d9913688) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getOrders` and `getOrder` map each Hyperliquid TWAP from its newest `twapHistory` row, so a finished TWAP does not show as open.

- [#652](https://github.com/lifinance/perps-sdk/pull/652) [`edc4cf5`](https://github.com/lifinance/perps-sdk/commit/edc4cf5f6c587569d9117aa13aa955a51d3ed0f5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - An unknown Hyperliquid order status that ends with `Canceled` or `Rejected` maps to `CANCELLED` or `REJECTED` with a generic `statusReason`. The provider keeps the order row and does not drop it.

- [#652](https://github.com/lifinance/perps-sdk/pull/652) [`beb8cb9`](https://github.com/lifinance/perps-sdk/commit/beb8cb977dd07d8ae968176e7d3166acbc82387c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Order.statusReason` gives a short display text for a cancelled or rejected order, not the raw venue code.

- Updated dependencies [[`beb8cb9`](https://github.com/lifinance/perps-sdk/commit/beb8cb977dd07d8ae968176e7d3166acbc82387c)]:
  - @lifi/perps-types@25.0.1

## 30.0.0

### Minor Changes

- [#650](https://github.com/lifinance/perps-sdk/pull/650) [`56d5805`](https://github.com/lifinance/perps-sdk/commit/56d5805658edbf666c941160b749a78f6d8d622e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Hyperliquid and Ondo providers set `triggerOrders`. A Hyperliquid modify can change the type of a trigger order. An Ondo modify cannot.

### Patch Changes

- Updated dependencies [[`56d5805`](https://github.com/lifinance/perps-sdk/commit/56d5805658edbf666c941160b749a78f6d8d622e)]:
  - @lifi/perps-types@25.0.0
  - @lifi/perps-sdk@28.0.0

## 29.0.1

### Patch Changes

- [#638](https://github.com/lifinance/perps-sdk/pull/638) [`2aeae20`](https://github.com/lifinance/perps-sdk/commit/2aeae208eb1982883dc63fb7aee7b06b9e89ddfe) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getActivity` now skips a ledger row whose spot token is not in the asset registry and warns once, so the other rows of the page are returned.

## 29.0.0

### Major Changes

- [#627](https://github.com/lifinance/perps-sdk/pull/627) [`9c62621`](https://github.com/lifinance/perps-sdk/commit/9c6262198924c1f246ae4be9e0a530ea6713f458) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `ActionResult` is one flat type. Remove the `refused` field. A `Failed` result means the venue refused the action. Add `isSubmittedOrAccepted` and `CHECK_ACCOUNT_BEFORE_RETRY_TEXT`. Every `Indeterminate` error ends with that advice.

### Patch Changes

- Updated dependencies [[`9c62621`](https://github.com/lifinance/perps-sdk/commit/9c6262198924c1f246ae4be9e0a530ea6713f458)]:
  - @lifi/perps-types@24.0.0
  - @lifi/perps-sdk@27.0.0

## 28.0.0

### Major Changes

- [#626](https://github.com/lifinance/perps-sdk/pull/626) [`a34db4b`](https://github.com/lifinance/perps-sdk/commit/a34db4bbe4e866c4b00a97cf94323847058d5033) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the `UserActionStatus` lifecycle status to every `ActionResult` and keep complete execution reports.

  - `@lifi/perps-types` exports `UserActionStatus` (`Created`, `Indeterminate`, `Submitted`, `Accepted`, `Failed`). `ActionResult` is a union of `AcknowledgedActionResult`, `IndeterminateActionResult` and `FailedActionResult`. The `success` field is removed. A `FailedActionResult` has `refused: true` when the venue refused the action.
  - `executeProviderSetupAction`, `executeProviderOption` and `executeProviderRevoke` return `ExecuteActionResponse` and not `void`. These methods and `submitOnboarding` do not throw for a refused or uncertain step. The report holds that step.
  - `PerpsProviderPlugin.signActions` returns `SignActionsResult` (`{ signed, executed }`). The client-executed results (Lighter token-auth, confirmed EVM legs) go into the report before the backend results.
  - When a later stage or the `onExecuteResults` callback throws after results are known, the SDK throws `PerpsExecutionError`. Its `response` holds the known results. An error with no known result stays the original error.
  - `rethrowWithKnownResults(known, error)` is exported for provider implementations. It preserves the original error when no results are known and combines nested reports in execution order otherwise.
  - Hyperliquid removes the local session-agent key after a `Submitted` or `Accepted` revoke; a refused or indeterminate revoke keeps it. Ondo evicts a rejected API key only for `Failed` with `refused: true`.
  - An indeterminate result does not change to `ExchangeRejected`. `executeAction` is not retried.

### Patch Changes

- [#624](https://github.com/lifinance/perps-sdk/pull/624) [`74d3473`](https://github.com/lifinance/perps-sdk/commit/74d3473a6f89574442d3182124f9e123f0348382) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Rename five `math/` exports to the approved naming vocabulary, and remove the deprecated `classifyFill`. The SDK keeps no alias for an old name.

  - `positionSupportsMarginAdjustment` is now `isPositionMarginAdjustable`.
  - `positionSupportsMarginRemoval` is now `isPositionMarginRemovable`.
  - `applySlippageToPrice` is now `calculateSlippagePrice`, and `safeApplySlippageToPrice` is now `safeCalculateSlippagePrice`.
  - `walkOrderbook` is now `calculateOrderbookWalk`, and `safeWalkOrderbook` is now `safeCalculateOrderbookWalk`.
  - `findMatchingPosition` is now `resolveMatchingPosition`.
  - `classifyFill` is removed. Read `Fill.classification`, or call `classifyFillFromPosition`.

  The behaviour of each function does not change. The Hyperliquid and Lighter providers call the new margin predicate names.

- Updated dependencies [[`54937c9`](https://github.com/lifinance/perps-sdk/commit/54937c9e819b5404e2b65d21280e4f9e178b0ad1), [`a34db4b`](https://github.com/lifinance/perps-sdk/commit/a34db4bbe4e866c4b00a97cf94323847058d5033), [`74d3473`](https://github.com/lifinance/perps-sdk/commit/74d3473a6f89574442d3182124f9e123f0348382)]:
  - @lifi/perps-sdk@26.0.0
  - @lifi/perps-types@23.0.0

## 27.0.1

### Patch Changes

- [#612](https://github.com/lifinance/perps-sdk/pull/612) [`a125469`](https://github.com/lifinance/perps-sdk/commit/a1254692437375ec805c80b19708e68e7bfbf07b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `estimateLiquidationPrice`, `estimateLiquidationPriceAtMarketRate` and the Hyperliquid `calculateLiquidationPrice` return `undefined` when `1 / leverage` is at or below the maintenance margin rate, instead of a liquidation price on the wrong side of entry.

- [#615](https://github.com/lifinance/perps-sdk/pull/615) [`f9361dc`](https://github.com/lifinance/perps-sdk/commit/f9361dc8167a01714f5ca9f9f9c4e8646ea192c9) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid spot balances from `getAccount` and the `spotBalances` WebSocket channel now carry the `decimals` of the registry asset with the same `id`.

## 27.0.0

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

### Patch Changes

- Updated dependencies [[`3d584a3`](https://github.com/lifinance/perps-sdk/commit/3d584a37cf56f6e79712505be785a4dcd4088088)]:
  - @lifi/perps-types@22.0.0
  - @lifi/perps-sdk@25.0.0

## 26.0.0

### Major Changes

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

### Patch Changes

- [#587](https://github.com/lifinance/perps-sdk/pull/587) [`414653a`](https://github.com/lifinance/perps-sdk/commit/414653abde162c6f5930a63b2cb3d7d2b7a60cfb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `HlWsFastAssetCtx.markPx` and `HlWsFastAssetCtx.midPx` are typed as `DecimalString`.

- [#600](https://github.com/lifinance/perps-sdk/pull/600) [`dba4b08`](https://github.com/lifinance/perps-sdk/commit/dba4b0834f326ed23cb7333b8adc440bdd8c400c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `classifyFillFromPosition` takes `side` as an `OrderSide` in place of the Hyperliquid wire letter `'B'` / `'A'`. `classifyFillFromPosition` and `classifyFill` compare with exact decimal arithmetic. On a malformed decimal string they give the new `FillClassification.BUY` or `FillClassification.SELL` and do not throw, so one malformed venue fill still maps and the other fills are not lost.

- [#603](https://github.com/lifinance/perps-sdk/pull/603) [`4fa39e6`](https://github.com/lifinance/perps-sdk/commit/4fa39e6d0e419d046af83b2726c1b357738b1ab7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `isDecimalStringZero(value)`, an exact zero check on a venue decimal string that gives `false`, and never throws, when the value is malformed.

  The fill mappers fail open on a malformed venue decimal. Lighter `mapFill` leaves out `realizedPnl` or `fee` when one of their inputs is malformed. Ondo `mapFill` leaves out `fee` when `fee` or `feeRebate` is malformed, and gives `FillClassification.BUY` or `SELL` when the fill has no `direction`. One bad row no longer hides the whole fills list.

  The open-position checks use an exact zero check. Hyperliquid `isOpenAssetPosition`, and the new Lighter and Ondo `isOpenPosition`, drop a row only when its size is a decimal string equal to zero, in both the REST and the WebSocket paths.

- Updated dependencies [[`6eac2b9`](https://github.com/lifinance/perps-sdk/commit/6eac2b966e0b8b46310a269c6c70171c175fdd9c), [`f9a708b`](https://github.com/lifinance/perps-sdk/commit/f9a708b66aca1e4de7871861a780589105a48a1e), [`dba4b08`](https://github.com/lifinance/perps-sdk/commit/dba4b0834f326ed23cb7333b8adc440bdd8c400c), [`bc9d3c9`](https://github.com/lifinance/perps-sdk/commit/bc9d3c90a3b18d504ddac0378f7e83af358bac5b), [`e1b82a0`](https://github.com/lifinance/perps-sdk/commit/e1b82a00bc325ff8e060b2c35d42f812e9dd759d), [`6f84de1`](https://github.com/lifinance/perps-sdk/commit/6f84de11669eebf6ed637cdfd7fbbc871e4d6c33), [`4fa39e6`](https://github.com/lifinance/perps-sdk/commit/4fa39e6d0e419d046af83b2726c1b357738b1ab7), [`3a2890c`](https://github.com/lifinance/perps-sdk/commit/3a2890cf5917e5817d3a6a21550260ca09237af8), [`5ffc225`](https://github.com/lifinance/perps-sdk/commit/5ffc225eb82896ed54b4cae49d4caa4b1175a1d4)]:
  - @lifi/perps-sdk@24.0.0
  - @lifi/perps-types@21.0.0

## 25.0.0

### Major Changes

- [#583](https://github.com/lifinance/perps-sdk/pull/583) [`68b3a02`](https://github.com/lifinance/perps-sdk/commit/68b3a0293d5bf52433cd69353eff5d6075e6cbb7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `snapOrderPrice` now rounds the true price half-up once, to the tighter of 5 significant figures and the market decimal budget. Some prices change by one tick: `'12.34449'` at `szDecimals: 2` now gives `'12.344'` (was `'12.345'`), and a non-integer price above 5 significant figures now snaps to the nearest integer (`'123456.7'` gives `'123457'`, was `'123460'`).

### Patch Changes

- [#585](https://github.com/lifinance/perps-sdk/pull/585) [`1e978ff`](https://github.com/lifinance/perps-sdk/commit/1e978ff2191b36ae1f1c6a6c056d032a7160dc20) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Export `validateDecimalString` from `@lifi/perps-sdk`. The Hyperliquid and Lighter `positionRemovableMargin` now reject exponent strings in `Position` decimal fields with a `ValidationError`.

- Updated dependencies [[`a950fd6`](https://github.com/lifinance/perps-sdk/commit/a950fd63c2ca8394160fed86a5ecc228435ef894)]:
  - @lifi/perps-types@20.2.0

## 24.0.0

### Patch Changes

- Updated dependencies [[`e41117d`](https://github.com/lifinance/perps-sdk/commit/e41117dd078c638e66f652abd689e80ac4f8a6d7), [`20090d7`](https://github.com/lifinance/perps-sdk/commit/20090d7da5be790606ecae83e3ed73f63b8deacb), [`8f9ca62`](https://github.com/lifinance/perps-sdk/commit/8f9ca62b69d016a6eb636a2db0995872b39d2793)]:
  - @lifi/perps-types@20.1.0
  - @lifi/perps-sdk@23.0.0

## 23.0.0

### Major Changes

- [#577](https://github.com/lifinance/perps-sdk/pull/577) [`f935176`](https://github.com/lifinance/perps-sdk/commit/f9351768ad510760beea23ab2e8d84f04799f4ba) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `@lifi/perps-sdk` removes every deprecated numeric alias. Each removed name has one replacement:

  - `stringToFloat` → `parseDecimal`. `parseDecimal` gives `undefined` for a malformed string, where `stringToFloat` gave `NaN` or a partial parse.
  - `fromBaseUnitsNumber(amount, decimals)` → `(parseDecimal(baseUnitsToDecimal(amount, decimals)) ?? 0)`. `baseUnitsToDecimal` now throws on a non-integer base-unit string, where `fromBaseUnitsNumber` gave `0`.
  - `scaleToInteger` → `decimalToBaseUnits`.
  - `ScaleToIntegerPolicy` → `BaseUnitsRounding`.
  - `fromBaseUnits` → `baseUnitsToDecimal`.
  - `calculatePositionSize` → `calculateSize`.
  - `effectiveLeverage` → `calculateEffectiveLeverage`.
  - `liquidationDistancePercent` → `calculateLiquidationDistance`.
  - `realizedPnlOnClose` → `calculateRealizedPnl`.
  - `predictUnrealizedPnl` → `estimateUnrealizedPnl`.
  - `predictAverageEntryPrice` → `estimateAverageEntryPrice`.
  - `predictNewLeverage` → `estimateNewLeverage`.
  - `estimateIsolatedLiquidationPrice` → `estimateLiquidationPrice`.
  - `directionSign(isLong)` → `isLong ? 1 : -1`.
  - `priceFromPercent` → `calculateTriggerPrice`.
  - `percentFromPrice` → `calculateTriggerPercent`.
  - `expectedRealizedPnlForOpenOrder` and `expectedRealizedPnlForTriggerOrder` → `estimateRealizedPnl(order, position)`.

  The monetary signatures that still said `string` now say `DecimalString`: `PlaceOrderParams.size` and `.price`, `SendAssetActionParams.amount`, `PerpsClient.updatePositionMargin`'s `amount`, `PerpsClient.getPositionRemovableMargin` and `PerpsProvider.positionRemovableMargin`, `baseUnitsToDecimal`'s `amount`, `classifyFillFromPosition`'s `startPosition` and `sz`, and `classifyFill`'s `realizedPnl`. `DecimalString` is an alias of `string`, so no call site needs a change for these.

  `baseUnitsToDecimal(amount, decimals)` now throws `PerpsError(ValidationError)` when `amount` is not an integer string (`'1.5'`, `'1e3'`, `''`, `'abc'`) or `decimals` is not a non-negative integer. It gave `'0'` for an invalid `amount` before. A caller that passes venue text must handle the error at that boundary.

  - Provider packages: major, because each pins an exact peer range on `@lifi/perps-sdk` and that package is major here. `positionRemovableMargin` on Hyperliquid and Lighter declares a `DecimalString` result. Lighter and Ondo no longer import a removed name. Behaviour does not change.

- [#574](https://github.com/lifinance/perps-sdk/pull/574) [`823307e`](https://github.com/lifinance/perps-sdk/commit/823307ea8a46a0bf51c125e2262ff33cacbeee37) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `calculateOrderAmounts` applies no quote grid. Only `size` snaps, onto the venue lot grid. A held margin comes back byte-identical, `notional` is always the snapped size times the price, and a derived margin is `notional ÷ leverage` at 40 decimal places, rounded half-up. The call gives `null` only for an invalid `amount`, `price` or `leverage`, or for a size below one lot, so a sub-cent margin is now a valid order.

  - `@lifi/perps-sdk`: `OrderAmountsInput.quoteDecimals` is removed. `truncateDecimal` and `decimalToBaseUnits` throw `PerpsError(ValidationError)` for a string that is not a `DecimalString`, such as `'1e-8'`, instead of parsing it. `isDecimalString`, `positionSupportsMarginAdjustment` and `positionSupportsMarginRemoval` are now exported from `@lifi/perps-sdk`.
  - `@lifi/perps-types`: `isDecimalString`, `positionSupportsMarginAdjustment` and `positionSupportsMarginRemoval` are removed. Import them from `@lifi/perps-sdk`. `DecimalString` and `DECIMAL_PATTERN` stay in `@lifi/perps-types`, which now exports no function.
  - Provider packages: import the moved functions from `@lifi/perps-sdk`, and need the `@lifi/perps-sdk` and `@lifi/perps-types` majors of this release.

### Patch Changes

- [#575](https://github.com/lifinance/perps-sdk/pull/575) [`8c6a69e`](https://github.com/lifinance/perps-sdk/commit/8c6a69ef88ca86e0c4e7998edf1d4c078a2c4038) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Producers that build a `DecimalString` from a number now write it in plain notation. They do not write exponent notation such as `'3.5e-7'` or `'1e+21'`.

  - `@lifi/perps-sdk`: `buildQuote` writes `sizeUsd`, `baseSize`, `expectedFillPrice`, `priceImpactBps` and `feeUsd` with `numberToDecimalString`. When one of these figures is not finite, for example from a `NaN` `sizeUsd` or taker fee, `buildQuote` throws `PerpsError(ValidationError)`. The quote does not carry `'NaN'`.
  - `@lifi/perps-sdk`: `subscribeQuote` rejects a non-finite `size` with `PerpsError(ValidationError)` before it subscribes. When a streamed quote cannot be built, or `onQuote` throws, the SDK logs the error and skips that emission. The error does not escape from the throttle timer.
  - `@lifi/perps-sdk-provider-hyperliquid`: a numeric `activeAssetCtx` or `activeSpotAssetCtx` field becomes a plain-notation market-context value.
  - `@lifi/perps-sdk-provider-lighter`: the account `feeTier`, a fill `realizedPnl` and an order `averagePrice` are in plain notation. When `accountLimits` returns an absent or non-numeric fee tick, `getAccount` rejects with `PerpsError(ValidationError)`. The `feeTier` does not carry `'NaN'`.
  - `@lifi/perps-sdk-provider-ondo`: the candle `o`, `h`, `l`, `c` and `v` values from the `kLinePerps` stream are in plain notation. The provider logs and drops a kline frame with a missing or non-numeric figure. The candle does not carry `'undefined'`.

- Updated dependencies [[`f935176`](https://github.com/lifinance/perps-sdk/commit/f9351768ad510760beea23ab2e8d84f04799f4ba), [`8c6a69e`](https://github.com/lifinance/perps-sdk/commit/8c6a69ef88ca86e0c4e7998edf1d4c078a2c4038), [`823307e`](https://github.com/lifinance/perps-sdk/commit/823307ea8a46a0bf51c125e2262ff33cacbeee37)]:
  - @lifi/perps-sdk@22.0.0
  - @lifi/perps-types@20.0.0

## 22.0.0

### Major Changes

- [#562](https://github.com/lifinance/perps-sdk/pull/562) [`b4dca87`](https://github.com/lifinance/perps-sdk/commit/b4dca87fab6987b0cb66eaaaa5f2d40e5edfebe2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter, Ondo, and Hyperliquid data reads now throw a typed `PerpsError` for the account's access state, instead of returning an empty result. Each code names one fact: `SetupRequired` (no credential is stored, and the SDK sends no venue request), `Unauthorized` (the venue rejected the credential the SDK sent), and `AccountNotFound` (the wallet has no account at the venue). An account with no rows still returns an empty list. Status reads keep returning the state as a value.

  - Lighter `getOrders`, `getOrder`, `getFills`, `getActivity` and `getPortfolioHistory`: `SetupRequired` when no auth token resolves, `Unauthorized` when Lighter rejects the token, `AccountNotFound` when the wallet has no Lighter account. These reads previously returned an empty result, and `getOrder` threw `SDKError`, when no token resolved.
  - Lighter `getPositions` and `getWithdrawableBalances`: `AccountNotFound` when the wallet has no Lighter account. They previously returned `[]`. They need no auth token.
  - Lighter `getAvailableToTrade`: needs no auth token, and throws `AccountNotFound` when the wallet has no Lighter account (unchanged). It reads the fee tier through `getAccount`, so when the wallet's locally stored API key matches the registered key and Lighter rejects the resolved token, it throws `Unauthorized` (unchanged). Lighter `getMarketSettings` returns the venue default for a wallet with no account (unchanged).
  - Lighter WebSocket account channels: `SetupRequired` at subscribe time when no auth token resolves, before the account lookup, so a wallet with no token and no account gets `SetupRequired` from `subscribe()` as from `getOrders`. They previously threw `Unauthorized`.
  - Lighter WebSocket account channels with no auth-token resolver wired (no `lighterProvider()` on the client and no `resolveAuthToken` option): `SDKError`, because no account setup can satisfy an integrator wiring fault. They previously threw `Unauthorized`.
  - Ondo `getWithdrawableBalances`, `getAvailableToTrade`, `getMarketSettings`, `getPositions`, `getOrders`, `getOrder`, `getFills`, `getActivity` and `getPortfolioHistory`: `SetupRequired` when no session token is stored, `Unauthorized` when Ondo rejects the stored session token. The provider removes a rejected token, so the next read throws `SetupRequired`. These reads previously returned an empty result, `getOrder` threw `SDKError`, and `getMarketSettings` threw `OndoSessionExpiredError` (`Unauthorized`) when no session was stored.
  - Ondo WebSocket account channels: `SetupRequired` at subscribe time when no session is stored. They previously threw `OndoSessionExpiredError` (`Unauthorized`).
  - Hyperliquid `getAccount`, `getWithdrawableBalances`, `getAvailableToTrade`, `getMarketSettings`, `getPositions`, `getOrders`, `getOrder`, `getFills`, `getActivity` and `getPortfolioHistory`: `AccountNotFound` when `preTransferCheck` reports that the wallet has no Hyperliquid account. Hyperliquid requires no read credential.
  - Hyperliquid `orderUpdates`, `fills`, `positions`, `spotBalances`, `accountSummary` and `availableToTrade` WebSocket subscriptions: `AccountNotFound` at subscribe time when the wallet has no Hyperliquid account, before opening a venue channel.
  - Unchanged status reads: Lighter `getAccount` (`apiKeyRegistered: false` and a zero fee tier when the wallet has no locally stored API key matching the registered key; otherwise it reads limits with the resolved token and throws `Unauthorized` if Lighter rejects it), `accountExists` and `getDepositFlow`; Ondo `getAccount`, `accountExists`, `getDepositFlow` and `getWithdrawFlow`; Hyperliquid `accountExists` and `getDepositFlow`.
  - `@lifi/perps-sdk`: `PerpsClient.getAvailableToTrade` falls back to the account summary only when the provider has no per-market figure for the market. A provider read that throws propagates. TSDoc on the affected `PerpsClient` reads and services lists `SetupRequired`, `Unauthorized` and `AccountNotFound`.

## 21.0.0

### Major Changes

- [#567](https://github.com/lifinance/perps-sdk/pull/567) [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Rename the plugin order-entry methods to match the `@lifi/perps-sdk` contract: `formatOrderSize` → `snapOrderSize(DecimalString)` and `formatOrderPrice` → `snapOrderPrice(DecimalString)`. Each one takes and gives a decimal string, so a 17-significant-digit size survives the call. The Hyperliquid package renames its exported `formatOrderSize(size, szDecimals)` and `formatOrderPrice(price, szDecimals, market)` helpers the same way. The grid rules are unchanged: sizes truncate toward zero onto the lot grid, prices round half-up onto the tick grid. The core SDK deletes `sizeFromMargin`, `marginFromSize`, `sizeFromNotional` and `marginFromNotional` in the same release.

- [#568](https://github.com/lifinance/perps-sdk/pull/568) [`9e80782`](https://github.com/lifinance/perps-sdk/commit/9e807824275b2811c425f048fb348210cf0c4e17) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Provider.minDepositUsd`, `minOrderValueUsd`, `minWithdrawalUsd`, `depositFeeUsd` and `withdrawalFeeUsd` are now `DecimalString` instead of `number`. The venue-wide `Provider.minOrderValueUsd` and the per-market `PerpsMarket.minOrderValueUsd` therefore carry one type, so a caller parses both the same way before it compares them. Hyperliquid `getWithdrawableBalances` reads the descriptor fee as a decimal string.

### Minor Changes

- [#569](https://github.com/lifinance/perps-sdk/pull/569) [`6c60405`](https://github.com/lifinance/perps-sdk/commit/6c604057c0892d5b0d007b299e0692f25d3339a6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Set `max` on every `getWithdrawableBalances` row with the shared `calculateWithdrawMax`, and clamp every `Balance.transferable` with the shared `calculateTransferable` instead of a local `minOf(maxOf(...))` copy. The Hyperliquid `spotBalances` WebSocket frame now sets `transferable` on every row, so the live feed carries the figure the REST snapshot carries. Hyperliquid spot balances now spell their unit price and USD value in plain decimal notation, so a mark below `1e-6` no longer reaches a consumer as `5e-7`; Lighter market contexts do the same for `priceChange24h` and `volume24h`, and a Lighter market that publishes no daily figure now omits the field instead of dropping the whole all-markets frame.

### Patch Changes

- [#565](https://github.com/lifinance/perps-sdk/pull/565) [`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Import the renamed `@lifi/perps-sdk` helpers (`parseDecimal`, `decimalToBaseUnits`, `estimateLiquidationPrice`). Behaviour is unchanged.

- Updated dependencies [[`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a), [`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a), [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2), [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2), [`13d3ae4`](https://github.com/lifinance/perps-sdk/commit/13d3ae446d9e12897af1c9887c0cd8d700ddb628), [`6c60405`](https://github.com/lifinance/perps-sdk/commit/6c604057c0892d5b0d007b299e0692f25d3339a6), [`9e80782`](https://github.com/lifinance/perps-sdk/commit/9e807824275b2811c425f048fb348210cf0c4e17)]:
  - @lifi/perps-types@19.0.0
  - @lifi/perps-sdk@21.0.0

## 20.1.0

### Minor Changes

- [#556](https://github.com/lifinance/perps-sdk/pull/556) [`06888e4`](https://github.com/lifinance/perps-sdk/commit/06888e48707d05caaa1091b0116df744f69f6604) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Paginate retained Hyperliquid fills, funding, ledger events and liquidations beyond upstream response caps without losing equal-time activities. Return deterministic newest-first pages and opaque cursors, preserving liquidation order aggregation and inclusive time bounds. Venue retention still limits fills to the latest 10,000; unpageable saturated timestamps fail explicitly instead of silently truncating history.

  Migration: malformed cursors and older timestamp or `time:trade-id` cursors are rejected with `PerpsErrorCode.ValidationError`. Callers must discard stored older cursors and restart traversals without a cursor; the provider does not restart automatically.

  Reject page limits that are not positive safe integers with `PerpsErrorCode.ValidationError`, preventing non-advancing pages and uncapped history reads. Valid limits still default to 50 and cap at 200.

### Patch Changes

- [#555](https://github.com/lifinance/perps-sdk/pull/555) [`5198c9b`](https://github.com/lifinance/perps-sdk/commit/5198c9b52cc9b50f5eb38a818efd7253a4cbc9c2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Keep Hyperliquid spot balance and spot-funded account summary price feeds subscribed independently of market consumers. Revalue stored balances on price updates and wait for listed held assets to receive prices before emitting portfolio values.

  Roll back spot and price subscriptions when portfolio feed acquisition fails, and allow summary resubscriptions to recover without retaining ownerless wires.

## 20.0.0

### Major Changes

- [#545](https://github.com/lifinance/perps-sdk/pull/545) [`35ca0b4`](https://github.com/lifinance/perps-sdk/commit/35ca0b43419eeb95d2a66c55598717027ead6cdc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getMarketSettings` is now a required provider method and `PerpsClient.getMarketSettings` returns `Promise<MarketSettings>`: it resolves the venue leverage and margin mode for a perps market (Lighter falls back to the market default initial margin fraction with cross margin, Ondo reads its leverage endpoint) and throws a `PerpsError` for a spot market, a failed read, or a response with no usable value.

  Migration: a custom `PerpsProviderPlugin` must implement `getMarketSettings` and resolve a `MarketSettings` or throw a `PerpsError`. A caller that branched on an `undefined` result must catch the `PerpsError` instead.

### Minor Changes

- [#536](https://github.com/lifinance/perps-sdk/pull/536) [`688b7c4`](https://github.com/lifinance/perps-sdk/commit/688b7c4d6fa2ab96c08a60a397322bd7f1ee0dd5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid activity now includes HYPE staking moves (`cStakingTransfer`) and borrow-lend market moves (`borrowLend`) as transfer rows.
  A zero-hash row (for example, a completed unstake) gets the id `<type>:<token>:<direction or operation>:<amount>:<ISO time>`.

- [#541](https://github.com/lifinance/perps-sdk/pull/541) [`22fa5b2`](https://github.com/lifinance/perps-sdk/commit/22fa5b2558329e8c725227babf6caf9ca43ed61a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getWithdrawableBalances` rows with a `withdrawalFee` can carry `isFeeDeducted`: `true` when the venue takes the fee out of the requested amount (Hyperliquid), `false` when the venue charges it in addition to the requested amount (Ondo). An absent `isFeeDeducted` means unknown. The client drops it from a row without a fee.

- [#546](https://github.com/lifinance/perps-sdk/pull/546) [`29c8698`](https://github.com/lifinance/perps-sdk/commit/29c8698b12e7d38e80cd8b1d8c97fab16cac5374) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Spot rows from `getAccount` now carry `transferable`: the part of `units` that the venue releases from that category. Hyperliquid sets it to `total` minus `hold`, and Lighter sets it to `balance` minus `locked_balance`, clamped to `[0, units]`. The `Balance.transferable` doc states that every collateral row and every spot row carries it.

### Patch Changes

- [#542](https://github.com/lifinance/perps-sdk/pull/542) [`a4eeef7`](https://github.com/lifinance/perps-sdk/commit/a4eeef7643de02d35a27df74d7a2b336f5238ebf) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `@lifi/perps-sdk` now exports the `minOf` and `maxOf` Big helpers. The Lighter, Hyperliquid and Ondo providers now share them, with no change in behaviour.

- Updated dependencies [[`ace0308`](https://github.com/lifinance/perps-sdk/commit/ace030844871ab1c89cd228701852516278a8637), [`42dbc80`](https://github.com/lifinance/perps-sdk/commit/42dbc80292469bf453ca2b1dd24dc29ec8a8fe63), [`63be278`](https://github.com/lifinance/perps-sdk/commit/63be278a49823adf16df2ba6aee5f15e6e1ff385), [`35ca0b4`](https://github.com/lifinance/perps-sdk/commit/35ca0b43419eeb95d2a66c55598717027ead6cdc), [`22fa5b2`](https://github.com/lifinance/perps-sdk/commit/22fa5b2558329e8c725227babf6caf9ca43ed61a), [`a4eeef7`](https://github.com/lifinance/perps-sdk/commit/a4eeef7643de02d35a27df74d7a2b336f5238ebf), [`2f61644`](https://github.com/lifinance/perps-sdk/commit/2f6164454c36a8047411f5059b8a5f9ae7cdbce7), [`f3fb167`](https://github.com/lifinance/perps-sdk/commit/f3fb1676abc3afef26ace439c56a95064f927e21), [`29c8698`](https://github.com/lifinance/perps-sdk/commit/29c8698b12e7d38e80cd8b1d8c97fab16cac5374)]:
  - @lifi/perps-types@18.0.0
  - @lifi/perps-sdk@20.0.0

## 19.0.0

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

### Patch Changes

- [#517](https://github.com/lifinance/perps-sdk/pull/517) [`912e402`](https://github.com/lifinance/perps-sdk/commit/912e40278666a58c5652c20db7f4a56c876968af) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - - `@lifi/perps-types`: `ActionType.REVOKE_SESSION_AGENT` (`revokeSessionAgent`) and `ActionType.REVOKE_INTEGRATOR` (`revokeIntegrator`) are new. `REVOKE_INTEGRATOR` takes no params (`Record<string, never>`).

  - `@lifi/perps-sdk-provider-lighter`: `REVOKE_INTEGRATOR` is signed as Lighter's approve-integrator transaction (tx type 45) with the API key alone, using the step's `wasmSignParams` as given (every max fee and `approval_expiry` 0). No L1 signature is collected and the user wallet is never prompted.
  - `@lifi/perps-sdk-provider-hyperliquid`: `REVOKE_SESSION_AGENT` is signed with the user wallet, the same way as `REVOKE_AGENT`, and is not a setup step in the account-config projection.

- [#517](https://github.com/lifinance/perps-sdk/pull/517) [`25084e4`](https://github.com/lifinance/perps-sdk/commit/25084e400328e7b30a3a58db1b1267e74eb4d891) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - - `@lifi/perps-types`: `REVOKE_SESSION_AGENT` takes `RevokeSessionAgentParams` (`{ agentAddress: Address }`), so a revoke targets the session agent by address rather than by name.
  - `@lifi/perps-sdk-provider-hyperliquid`: `resolveActionRequest` fills `REVOKE_SESSION_AGENT`'s `agentAddress` from the stored session agent and never provisions a new one. With no stored agent it throws `PerpsErrorCode.SDKError` ("Nothing to revoke"). Once the venue confirms the revoke, the plugin clears the stored agent key.
- Updated dependencies [[`05d22e5`](https://github.com/lifinance/perps-sdk/commit/05d22e53ba60434b6bd8b3e0de9642db9b8ddf80), [`912e402`](https://github.com/lifinance/perps-sdk/commit/912e40278666a58c5652c20db7f4a56c876968af), [`25084e4`](https://github.com/lifinance/perps-sdk/commit/25084e400328e7b30a3a58db1b1267e74eb4d891), [`7a2f9b1`](https://github.com/lifinance/perps-sdk/commit/7a2f9b1d1debafaaa9330eed23897dcf4d6ae6ac), [`fd0eb69`](https://github.com/lifinance/perps-sdk/commit/fd0eb6994662b037a9cde06a7d8944c33201be29), [`126d85a`](https://github.com/lifinance/perps-sdk/commit/126d85a8f8a580607be61cfd6f3f65d1720b9f06)]:
  - @lifi/perps-types@17.0.0
  - @lifi/perps-sdk@19.0.0

## 18.1.1

### Patch Changes

- [#514](https://github.com/lifinance/perps-sdk/pull/514) [`c69c4cc`](https://github.com/lifinance/perps-sdk/commit/c69c4cc15a5fa3212b640a15c4a21aaf8a04e989) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Ondo withdrawal flow. `ActionType.ADD_WITHDRAWAL_ADDRESS` adds the login address to the Ondo address book. `PerpsClient.getWithdrawFlow` returns the withdrawal destination or the setup actions that must come first. `WithdrawalParams` gets an optional `accountId`, which the Ondo plugin supplies. The Ondo error classifier maps the address book error codes. The Hyperliquid and Lighter account-config mappers reject the new action type on setup and options. A consumer that reads `ActionType` exhaustively must handle the new member.

- Updated dependencies [[`c69c4cc`](https://github.com/lifinance/perps-sdk/commit/c69c4cc15a5fa3212b640a15c4a21aaf8a04e989)]:
  - @lifi/perps-types@16.2.0

## 18.1.0

### Minor Changes

- [#512](https://github.com/lifinance/perps-sdk/pull/512) [`af14546`](https://github.com/lifinance/perps-sdk/commit/af14546383ec13201db9c5899fcc1719a16ab75f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `transferable` field to `Balance`, set on each perps-category collateral row: the amount the venue releases from that category in a category transfer. Hyperliquid reads it per sub-dex from `clearinghouseState.withdrawable`, Lighter from `available_balance` on the settlement-asset row (`0` on every other asset's row, since a category transfer moves only the settlement asset), and Ondo from `withdrawableMargin`. The value is always from `0` to the row's `units`.

### Patch Changes

- Updated dependencies [[`1c0cd4a`](https://github.com/lifinance/perps-sdk/commit/1c0cd4abb7755c07a0e485ffa86eaafc551ea4c7), [`af14546`](https://github.com/lifinance/perps-sdk/commit/af14546383ec13201db9c5899fcc1719a16ab75f)]:
  - @lifi/perps-types@16.1.0

## 18.0.0

### Major Changes

- [#507](https://github.com/lifinance/perps-sdk/pull/507) [`36a9b5e`](https://github.com/lifinance/perps-sdk/commit/36a9b5ecfadfea49e52728d001b84b2ae0fa4ba8) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Report `availableToTrade` channel support on the WS provider factory.

  `WsProviderFactory` has a new required `readonly streamsAvailableToTrade: boolean`.
  `PerpsWsClient.streamsAvailableToTrade(provider)` returns that value
  synchronously and does not create the provider. It returns `false` for a
  provider with no registered factory. The Hyperliquid factory reports `true`.
  The Lighter and Ondo factories report `false`, because their sockets reject the
  `availableToTrade` channel.

  The Hyperliquid socket now rejects an `availableToTrade` subscription for a spot
  market with a `ValidationError` and sends no wire subscription. REST
  `getAvailableToTrade` already resolves `undefined` for a spot market.

  The bump is major for two reasons. The new required member breaks an external
  `WsProviderFactory` author. Each provider package moves its `@lifi/perps-sdk`
  peer range to the new major, so a host must upgrade the set together.

### Patch Changes

- Updated dependencies [[`36a9b5e`](https://github.com/lifinance/perps-sdk/commit/36a9b5ecfadfea49e52728d001b84b2ae0fa4ba8)]:
  - @lifi/perps-sdk@18.0.0

## 17.0.0

### Major Changes

- [#502](https://github.com/lifinance/perps-sdk/pull/502) [`f6e392f`](https://github.com/lifinance/perps-sdk/commit/f6e392fd207ce3a9bc5e7f3f9410f7704dcbd7c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each provider now calculates its own removable isolated margin through `positionRemovableMargin(position)`, read through `PerpsClient.getPositionRemovableMargin(position)`. It returns `undefined` for a position with no individual margin adjustment and `'0'` for a position that accepts no margin removal. Hyperliquid returns `marginUsed − max(initialMarginRequirement, 0.1 × size × markPrice)` and no longer counts the unrealized PnL twice. Lighter returns `marginUsed + unrealizedPnl − initialMarginRequirement`. Ondo returns `undefined`. The shared `removableIsolatedMargin` helper, its `RemovableIsolatedMarginParams` type, the provider `positionMarginConstraints` exports, `PerpsClient.getPositionMarginConstraints`, and the `PositionMarginConstraints` type are removed. `Position.marginUsed` is the venue figure of each provider, and its unrealized-PnL treatment differs by venue.

### Minor Changes

- [#503](https://github.com/lifinance/perps-sdk/pull/503) [`2138c36`](https://github.com/lifinance/perps-sdk/commit/2138c36df2d37b26f25d159da527dcb69c121a7a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getWithdrawableBalances` rows now carry an optional `withdrawalFee` in the asset's own units: Hyperliquid sets it on USDC rows from the provider `withdrawalFeeUsd`, Ondo from the account `withdrawalFeeUSD`, and Lighter leaves it absent. The client rejects a row fee that is not a non-negative decimal.

### Patch Changes

- [#501](https://github.com/lifinance/perps-sdk/pull/501) [`71d5f8b`](https://github.com/lifinance/perps-sdk/commit/71d5f8b941bb0e9f7072ba2dd691f887211131c6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getOrder` now sets `explorerLink` on a Hyperliquid order whose placement transaction the explorer still holds, the same as `getOrders`. On both reads, a caller signal that fires during the explorer read now rejects the read instead of returning the orders unlinked.

- Updated dependencies [[`f6e392f`](https://github.com/lifinance/perps-sdk/commit/f6e392fd207ce3a9bc5e7f3f9410f7704dcbd7c0), [`2138c36`](https://github.com/lifinance/perps-sdk/commit/2138c36df2d37b26f25d159da527dcb69c121a7a), [`383e96c`](https://github.com/lifinance/perps-sdk/commit/383e96cc2038095160e2f1b6542c8655dff48ed7)]:
  - @lifi/perps-types@16.0.0
  - @lifi/perps-sdk@17.0.0

## 16.0.0

### Major Changes

- [#493](https://github.com/lifinance/perps-sdk/pull/493) [`bb1a973`](https://github.com/lifinance/perps-sdk/commit/bb1a97350f9e7c7111b701174b9dbd722914a276) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read the Hyperliquid account summary from the venue figures instead of deriving it.

  `AccountSummary.marginUsed` is now `marginSummary.totalMarginUsed`, summed over every perps sub-dex. `availableMargin` is `accountValue` minus `totalMarginUsed` in standard, disabled and `dexAbstraction` modes, and the venue `tokenToAvailableAfterMaintenance` entry for the quote asset in `unifiedAccount` and `portfolioMargin` modes. A unified or portfolio-margin account that carries no such entry now throws `PerpsErrorCode.SDKError`.

  `Position.marginUsed` reports the venue value unchanged for an isolated position. The venue defines that value as position equity, so the previous subtraction of `unrealizedPnl` counted a loss twice.

  `HyperliquidAccountConfig` gains a required `dexStates` array of `HyperliquidDexAccountState`, which carries each sub-dex `marginSummary`, `crossMarginSummary`, `crossMaintenanceMarginUsed` and `withdrawable`. It also gains an optional `availableAfterMaintenance` for the two spot-held modes.

  `Balance.collateralWeight` is no longer populated. Hyperliquid reports borrow capacity directly, so the SDK no longer applies its own loan-to-value weight to portfolio-margin spot collateral. Non-quote spot tokens now appear in `AccountResponse.balances` instead of `collateralBalances`.

  `@lifi/perps-sdk` re-exports the whole `@lifi/perps-types` surface, so it carries the same breaking change.

### Minor Changes

- [#494](https://github.com/lifinance/perps-sdk/pull/494) [`b49efcc`](https://github.com/lifinance/perps-sdk/commit/b49efcc12365bd16cf7837232fbfb17b69b3db6e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add a per-market available-to-trade read. `PerpsClient.getAvailableToTrade` reports the amounts an account can still buy and sell on one market, in that market's margin asset. The Hyperliquid provider reads the figure from `activeAssetData` and streams it on the new `availableToTrade` WebSocket channel. Every other provider falls back to the account summary `availableMargin`. The Lighter and Ondo WebSocket providers reject the new channel, which they do not stream.

- [#496](https://github.com/lifinance/perps-sdk/pull/496) [`8f94973`](https://github.com/lifinance/perps-sdk/commit/8f949730e0278d7d5d822ad77c601627419de047) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `getWithdrawableBalances` to the Hyperliquid and Ondo providers. Hyperliquid reads `clearinghouseState.withdrawable` for the perps route, and each spot balance's `total` minus `hold` for the spot route on a unified or portfolio-margin account. Ondo reads `withdrawableMargin`. The Ondo provider also exports `requireOndoCollateralAsset`, which resolves the collateral asset the backend publishes for Ondo's single category.

### Patch Changes

- Updated dependencies [[`bb1a973`](https://github.com/lifinance/perps-sdk/commit/bb1a97350f9e7c7111b701174b9dbd722914a276), [`320fad6`](https://github.com/lifinance/perps-sdk/commit/320fad69a055123912aff324da08f87134035a39), [`b49efcc`](https://github.com/lifinance/perps-sdk/commit/b49efcc12365bd16cf7837232fbfb17b69b3db6e), [`4e5744c`](https://github.com/lifinance/perps-sdk/commit/4e5744ce70d000ce568932823b27d1309bdd719c)]:
  - @lifi/perps-sdk@16.0.0
  - @lifi/perps-types@15.0.0

## 15.0.0

### Major Changes

- [#484](https://github.com/lifinance/perps-sdk/pull/484) [`8ee8c42`](https://github.com/lifinance/perps-sdk/commit/8ee8c42bdcc37b23bb329e6a21174834290b8a9f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `OrderStatus.ACCEPTED` for an order that the venue accepted and has not yet placed on the book. `OrderStatus.PENDING` now covers only a placement TP/SL leg that waits for its parent order to fill. `ACTIVE_ORDER_STATUSES` includes `ACCEPTED`, so the order stays in the default order read. The Lighter mapper returns `ACCEPTED` for the `pending` and `in-progress` venue statuses. A consumer that reads `OrderStatus` exhaustively must handle the new member.

### Patch Changes

- [#482](https://github.com/lifinance/perps-sdk/pull/482) [`e54fd64`](https://github.com/lifinance/perps-sdk/commit/e54fd64f639e477dddd59dd59a8a2289aa3b9193) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Point every activity row's explorer link at the chain that settled the row. Ondo and Lighter deposit and withdrawal rows now link to Etherscan, Hyperliquid deposit and withdrawal rows link to the Hyperliquid explorer, and a Lighter fill or transfer row whose `tx_hash` is the venue's placeholder carries no link.

- Updated dependencies [[`f04923f`](https://github.com/lifinance/perps-sdk/commit/f04923fd8241fcdb9fe241f4333aeb038c3f71fd), [`8ee8c42`](https://github.com/lifinance/perps-sdk/commit/8ee8c42bdcc37b23bb329e6a21174834290b8a9f), [`0ad6849`](https://github.com/lifinance/perps-sdk/commit/0ad68496fbfc8a9d6b2e1d774e8fb1cdfb4abc02)]:
  - @lifi/perps-sdk@15.0.0
  - @lifi/perps-types@14.0.0

## 14.0.0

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

- [#469](https://github.com/lifinance/perps-sdk/pull/469) [`a7a3caf`](https://github.com/lifinance/perps-sdk/commit/a7a3cafe8b79c44311c47415fc4d5e2002628e3c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add a Hyperliquid explorer client and set `explorerLink` on order rows that have no fill yet. `fetchUserTransactions` reads the address's recent HyperCore transactions from the explorer RPC, `getClientOrderIds` returns every client order id an action names, and `matchOrderActionHash` returns the hash of the transaction that names a given client order id. `getOrders` makes one explorer read per call and links each row whose `clientOrderId` a transaction in that window names, so an open, pending, triggered, cancelled, or rejected order now carries an explorer URL. The read is skipped when no row carries a `clientOrderId`, and an explorer failure leaves the rows unlinked instead of failing the order read. Every Hyperliquid REST failure but a caller abort now reaches the caller as a `PerpsError`: a 2xx body that is not JSON raises `ServerError` instead of a `SyntaxError`, and an abort rejects with the abort reason untouched instead of a `ServerError`.

- [#471](https://github.com/lifinance/perps-sdk/pull/471) [`d8d9ba7`](https://github.com/lifinance/perps-sdk/commit/d8d9ba747952a60c299c62f9b3c7e28c5347112f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Skip Hyperliquid HIP-4 outcome market identities in the WebSocket and REST mappers. The provider no longer emits a market context, a position, an order, a fill, or a spot balance for a coin that starts with `#`, a token name that starts with `+`, or an asset ID at or above 100000000.

  The `./utils` subpath adds the `assetIsOutcome` predicate.

  A provider with an attached market registry no longer emits a `marketsContext` entry for a market id that the registry does not list. A provider with no registry keeps the previous fast-feed fallback.

### Patch Changes

- [#467](https://github.com/lifinance/perps-sdk/pull/467) [`46fd6b5`](https://github.com/lifinance/perps-sdk/commit/46fd6b5dac0d0023185eb6a41db7dab9134eee24) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Bound the key memory that suppresses repeat warnings. The market registry and the Hyperliquid order reads each held every unresolved id they had ever seen, and venue wire data supplies those ids, so the memory grew for as long as the process ran. Each warner now remembers 256 keys and forgets the oldest one first.

  The `createWarnOnce` helper is exported from `@lifi/perps-sdk`.

- [#467](https://github.com/lifinance/perps-sdk/pull/467) [`a7d852c`](https://github.com/lifinance/perps-sdk/commit/a7d852c635994e90689715fe7b2592199db82ffc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getOrders` keeps the newest row of each order id in the `historicalOrders` feed. The feed lists one row per lifecycle transition, newest first, so an older `open` row no longer overwrites the terminal status of the same order and hides it from order history.

- [#467](https://github.com/lifinance/perps-sdk/pull/467) [`fcd01f6`](https://github.com/lifinance/perps-sdk/commit/fcd01f63e68ded24348be57c4293769af57029bc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map the `LiquidationMarket` time-in-force to `TimeInForce.IOC`. `getOrders` now drops an order row it cannot map, warns once per message, and returns the rest of the page. `getActivity` reads `userFills` and emits a `LiquidationActivity` for each liquidation order of the queried account, and skips fills whose hash a ledger liquidation row already carries.

- Updated dependencies [[`a5dca06`](https://github.com/lifinance/perps-sdk/commit/a5dca069f97ee8d7818b33ea6f8f3acde3c7df03), [`ef23ec2`](https://github.com/lifinance/perps-sdk/commit/ef23ec23035d809a8e33e27a5158fbb862e11d8b), [`0c7f1b1`](https://github.com/lifinance/perps-sdk/commit/0c7f1b1381b7afd77808eb0558d8a09fed2bb6e1), [`a9853c6`](https://github.com/lifinance/perps-sdk/commit/a9853c622537e1f89690042b5e798b9dd72600e0), [`5a800cc`](https://github.com/lifinance/perps-sdk/commit/5a800cc50843ad0b49c44f50c3f190e601236b88), [`46fd6b5`](https://github.com/lifinance/perps-sdk/commit/46fd6b5dac0d0023185eb6a41db7dab9134eee24)]:
  - @lifi/perps-types@13.0.0
  - @lifi/perps-sdk@14.0.0

## 13.0.1

### Patch Changes

- [#464](https://github.com/lifinance/perps-sdk/pull/464) [`308e5b3`](https://github.com/lifinance/perps-sdk/commit/308e5b3d70bd67d00bc036afa4b2abe7e35e9516) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Use exact decimal arithmetic for Hyperliquid account margin totals.

## 13.0.0

### Major Changes

- [#458](https://github.com/lifinance/perps-sdk/pull/458) [`c71802b`](https://github.com/lifinance/perps-sdk/commit/c71802b8afb5a9db2536da3f72596edcebd12f23) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Report `candle` channel support on the WS provider factory.

  `WsProviderFactory` is now a callable interface with a required
  `readonly streamsCandles: boolean`. `PerpsWsClient.streamsCandles(provider)`
  returns that value synchronously. It returns `false` for a provider with no
  registered factory. The Hyperliquid and Ondo factories report `true`. The
  Lighter factory reports `false`.

  The bump is major for three reasons. The new required member breaks an external
  `WsProviderFactory` author. The Lighter provider no longer accepts a `candle`
  subscription as a no-op, so a `candle` subscription on Lighter now rejects with
  `Lighter WS does not support channel: candle.` Each provider package moves its
  `@lifi/perps-sdk` peer range to the new major, so a host must upgrade the set
  together.

  Release order: `perps-widget` subscribes to `candle` on every venue and depends
  on the removed Lighter no-op
  (`perps-widget/src/hooks/useMarketChart.ts:195-223`). A host that installs this
  version with a widget that predates the widget-side change gets an error status
  on the Lighter lightweight chart. Release this version with the widget release
  train.

### Minor Changes

- [#457](https://github.com/lifinance/perps-sdk/pull/457) [`c5be9cb`](https://github.com/lifinance/perps-sdk/commit/c5be9cb98e697a4ec1d67c2b7cb710dfd12bad81) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the optional `getPortfolioHistory` provider read and `PerpsClient.getPortfolioHistory`. The method returns the account value and the cumulative PnL over a `24h`, `7d`, `30d`, or `all` window. `@lifi/perps-types` exports `PortfolioHistoryRange`, `PortfolioHistoryPoint`, and `PortfolioHistoryResponse`. The Hyperliquid, Ondo, and Lighter providers implement the read.

### Patch Changes

- Updated dependencies [[`c71802b`](https://github.com/lifinance/perps-sdk/commit/c71802b8afb5a9db2536da3f72596edcebd12f23), [`c5be9cb`](https://github.com/lifinance/perps-sdk/commit/c5be9cb98e697a4ec1d67c2b7cb710dfd12bad81)]:
  - @lifi/perps-sdk@13.0.0
  - @lifi/perps-types@12.3.0

## 12.1.0

### Minor Changes

- [#454](https://github.com/lifinance/perps-sdk/pull/454) [`7595dad`](https://github.com/lifinance/perps-sdk/commit/7595dade0a895dccc1e8ab2996892f02aeadc6af) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Correct market open interest, funding times, and Ondo oracle prices.

  `MarketContext.openInterest` now states its unit: a quote-asset notional as a
  decimal string. The Hyperliquid provider converts the venue base-unit figure at
  the emitted mark price, and `mapMarketContext` takes the `fastAssetCtxs` context
  as a third argument so the notional and the mark come from the same feed. The
  Lighter provider points `funding.nextFundingTime` at the next payment. The Ondo
  provider declares `OndoMarkPrice.oraclePrice` and maps it to
  `MarketContext.oraclePrice`.

### Patch Changes

- [#453](https://github.com/lifinance/perps-sdk/pull/453) [`dc8914a`](https://github.com/lifinance/perps-sdk/commit/dc8914aba03ab834d42f074291526aa58dc2d51b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Omit zero-unit rows from `AccountResponse.balances` and `AccountResponse.collateralBalances`.

  Hyperliquid drops a sub-dex collateral row whose equity is not positive, drops a zero-unit spot row from both partitions, and drops a zero-total row from the WebSocket `spotBalances` event. Lighter drops the perps collateral row when available margin is not positive, and drops a zero-balance spot row. Ondo drops the collateral row when the wallet balance is not positive. Hyperliquid now parses every wire decimal on these paths with exact decimal arithmetic and throws a named `SDKError` that identifies the field, in place of a float comparison that let a non-numeric value through as `NaN`.

- Updated dependencies [[`dc8914a`](https://github.com/lifinance/perps-sdk/commit/dc8914aba03ab834d42f074291526aa58dc2d51b), [`7595dad`](https://github.com/lifinance/perps-sdk/commit/7595dade0a895dccc1e8ab2996892f02aeadc6af), [`79a5291`](https://github.com/lifinance/perps-sdk/commit/79a52915f0b6ce1db3d3bf7e12d0dd7d15a6f480)]:
  - @lifi/perps-types@12.2.0

## 12.0.0

### Major Changes

- [#436](https://github.com/lifinance/perps-sdk/pull/436) [`f87ed41`](https://github.com/lifinance/perps-sdk/commit/f87ed417bac338be005a6cea31d0a528a49ecacb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The provider error boundaries now derive `PerpsErrorCode` from the HTTP status. A Hyperliquid `/info` failure carries `RateLimitExceeded` for a 429, `Unauthorized` for a 401 and `AgentUnauthorized` for a 403, and keeps `ThirdPartyError` for every other status. A LI.FI request with an unparseable body carries `RateLimitExceeded` for a 429 and keeps `DefaultError` for every other status. `resolveQuotePrice` throws `MarketNotFound` in place of `ServerError` when the provider returns no price. Consumers that branch on the code, or that match the status inside the message string, must update. `@lifi/perps-sdk` also exports `errorCodeFromStatus`, the helper each boundary shares, and `@lifi/perps-types` documents the contract of `ServerError` and `ThirdPartyError`.

### Patch Changes

- Updated dependencies [[`f87ed41`](https://github.com/lifinance/perps-sdk/commit/f87ed417bac338be005a6cea31d0a528a49ecacb)]:
  - @lifi/perps-sdk@12.0.0
  - @lifi/perps-types@12.0.1

## 11.0.0

### Patch Changes

- Updated dependencies [[`28b4a84`](https://github.com/lifinance/perps-sdk/commit/28b4a841b4c54e7f35a313c8a1726391d3fafaa3)]:
  - @lifi/perps-types@12.0.0
  - @lifi/perps-sdk@11.0.0

## 10.2.0

### Minor Changes

- [#419](https://github.com/lifinance/perps-sdk/pull/419) [`1058573`](https://github.com/lifinance/perps-sdk/commit/1058573783b315c9a63482311c7692cb9c19cf77) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose canonical per-market order caps and provider adapter mappings.

### Patch Changes

- Updated dependencies [[`1058573`](https://github.com/lifinance/perps-sdk/commit/1058573783b315c9a63482311c7692cb9c19cf77)]:
  - @lifi/perps-types@11.5.0

## 10.1.4

### Patch Changes

- [#417](https://github.com/lifinance/perps-sdk/pull/417) [`3472180`](https://github.com/lifinance/perps-sdk/commit/34721809db51640a796a07908cbe10c96f912cd7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Sequence-gate the internal setup drain and return a renderable setup checklist.

  `checkSetup` now defers an internal (SDK-signed) setup step while a staged user-facing step with a lower `sequence` is outstanding, so Lighter `SET_REFERRAL` no longer fires before `REGISTER_API_KEY`. The Lighter `referral/use` flow now reads the account's applied code first and skips the POST when it already equals the target code; a foreign code is still overwritten. `ProviderSetup` gains `checklist`: every USER-signed setup descriptor with its satisfied state, ordered by `sequence`, with conditional steps (declared via the new `PerpsProviderPlugin.conditionalSetupActions`) omitted when the account does not need them — so a consumer renders the onboarding list from `checkSetup` output alone, and a never-needed Hyperliquid `REVOKE_AGENT` never shows as satisfied.

## 10.1.3

### Patch Changes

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

- Updated dependencies [[`e6f120b`](https://github.com/lifinance/perps-sdk/commit/e6f120b3aabb0dc1814b125f1fd5ee882c6f0945)]:
  - @lifi/perps-types@11.4.0

## 10.1.2

### Patch Changes

- [#411](https://github.com/lifinance/perps-sdk/pull/411) [`87328f4`](https://github.com/lifinance/perps-sdk/commit/87328f4a5acd6f4b035bd6a7d848eebc6b8deee0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Return complete Hyperliquid funding and ledger history when callers omit time bounds.

## 10.1.1

### Patch Changes

- [#406](https://github.com/lifinance/perps-sdk/pull/406) [`96cc05e`](https://github.com/lifinance/perps-sdk/commit/96cc05ef4ee6bceec72c5abb94ff79d896e45b07) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Project a `REVOKE_AGENT` setup descriptor to `values: []` instead of throwing.

- Updated dependencies [[`a29315c`](https://github.com/lifinance/perps-sdk/commit/a29315c27d7419246f9d7d7939314edb63cffef0), [`ff5f2bd`](https://github.com/lifinance/perps-sdk/commit/ff5f2bdb23d4ad92ea31c821baa3d6f585661b9b), [`ad734ee`](https://github.com/lifinance/perps-sdk/commit/ad734ee904a50c7c99abd489d25e819e7d9bc957)]:
  - @lifi/perps-types@11.3.0

## 10.1.0

### Minor Changes

- [#394](https://github.com/lifinance/perps-sdk/pull/394) [`41e447f`](https://github.com/lifinance/perps-sdk/commit/41e447f1acf0cd44ee03b6d92059dbfa2e8e4412) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Retain the Hyperliquid builder-fee amount and client order ID on `Fill`. `HlUserFill` now declares the optional `builderFee` and `cloid` fields `userFills` returns, and `mapFill` projects them into the new optional `Fill.builderFee` (a `Fee`, so the builder portion carries its own token — the same token Hyperliquid charges the total fee in) and `Fill.clientOrderId`. Each stays `undefined` when the wire payload omits it, so a consumer can separate the builder portion of a fill fee from the provider portion and join a fill back to the order that produced it. Adds `ActionType.SYNC_FEE_ATTRIBUTION` with wire value `syncFeeAttribution` and an empty params contract; it is never a `Provider.setup` or `Provider.options` descriptor, and each provider account-config mapper rejects it.

### Patch Changes

- Updated dependencies [[`41e447f`](https://github.com/lifinance/perps-sdk/commit/41e447f1acf0cd44ee03b6d92059dbfa2e8e4412)]:
  - @lifi/perps-types@11.1.0

## 10.0.0

### Major Changes

- [#379](https://github.com/lifinance/perps-sdk/pull/379) [`08a3b76`](https://github.com/lifinance/perps-sdk/commit/08a3b76df9726deefd8933888bcc6209f85dc9b5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LiquidationActivity.liquidatedPositions` is now a non-empty tuple type, so a producer that builds one from an empty array no longer compiles. A consumer that reads `liquidatedPositions[0]` receives a `LiquidatedPosition` without a null guard.

- [#377](https://github.com/lifinance/perps-sdk/pull/377) [`907e82f`](https://github.com/lifinance/perps-sdk/commit/907e82f0819a948258b932b74aa644d4f871b010) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid and Ondo `getActivity` now drop a funding or liquidation row whose market the backend market list does not hold, instead of rejecting the whole activity feed.

  Breaking for `@lifi/perps-sdk-provider-hyperliquid`: the exported `mapFundingActivity` now returns `FundingActivity | null` — it returns `null` for a row whose market the resolver cannot identify. A caller that assigns the result to a `FundingActivity` variable must handle `null`.

### Patch Changes

- [#378](https://github.com/lifinance/perps-sdk/pull/378) [`6b64fa5`](https://github.com/lifinance/perps-sdk/commit/6b64fa5492a81ce1a6e8aa91a3196bdce5f03406) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid and Ondo `getFills` now drop a fill row whose market the backend market list does not hold, instead of rejecting the whole fills page.

- Updated dependencies [[`ea6fb8e`](https://github.com/lifinance/perps-sdk/commit/ea6fb8ec221487773744c349e8b469cdba1f9498), [`08a3b76`](https://github.com/lifinance/perps-sdk/commit/08a3b76df9726deefd8933888bcc6209f85dc9b5)]:
  - @lifi/perps-sdk@10.0.0
  - @lifi/perps-types@11.0.0

## 9.0.0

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

### Minor Changes

- [#372](https://github.com/lifinance/perps-sdk/pull/372) [`3c20c5d`](https://github.com/lifinance/perps-sdk/commit/3c20c5d9a35f43c1986bd3c94852e3c4b2ae43cb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Route Hyperliquid WebSocket order updates and Ondo remaining-quantity derivation through the existing shared mappers instead of duplicated inline logic. Export the `HlOrderLike` order-payload union that the shared Hyperliquid mappers accept.

### Patch Changes

- [#376](https://github.com/lifinance/perps-sdk/pull/376) [`b42a141`](https://github.com/lifinance/perps-sdk/commit/b42a14197ad4394f8c166a8066f7bd945c95da3a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Drop the token id suffix from the asset symbol on Hyperliquid transfer activity

- [#364](https://github.com/lifinance/perps-sdk/pull/364) [`680a1c7`](https://github.com/lifinance/perps-sdk/commit/680a1c7cb652bf08a884dfcb74e4e0a3e4d7b422) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Document the sign and units of `FundingActivity.amount` in TSDoc, and of the
  `HlFundingDelta.usdc` and `LtPositionFunding.change` wire fields that feed it.
- Updated dependencies [[`16f46bd`](https://github.com/lifinance/perps-sdk/commit/16f46bdf0b18b3169563a34a39624c2cab15e5df), [`20acc5e`](https://github.com/lifinance/perps-sdk/commit/20acc5ef95f2343ffb13369444134c4325a80f8d), [`680a1c7`](https://github.com/lifinance/perps-sdk/commit/680a1c7cb652bf08a884dfcb74e4e0a3e4d7b422), [`cbbc415`](https://github.com/lifinance/perps-sdk/commit/cbbc415c35863f5ce9cd407236b1c743b9d54ac1), [`8b92692`](https://github.com/lifinance/perps-sdk/commit/8b92692193c1907313b12f4921954133711a4880), [`c1f0c63`](https://github.com/lifinance/perps-sdk/commit/c1f0c6380879909094f8e05067c90005534a46b3)]:
  - @lifi/perps-types@10.0.0
  - @lifi/perps-sdk@9.0.0

## 8.0.0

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

### Patch Changes

- Updated dependencies [[`54330e9`](https://github.com/lifinance/perps-sdk/commit/54330e9839acf9e805b13b14adc921c4b3287469)]:
  - @lifi/perps-types@9.0.0
  - @lifi/perps-sdk@8.0.0

## 7.0.1

### Patch Changes

- Updated dependencies [[`02b7dfd`](https://github.com/lifinance/perps-sdk/commit/02b7dfdd689fcc598232ca4f28921e788234a230)]:
  - @lifi/perps-types@8.0.0

## 7.0.0

### Patch Changes

- [#343](https://github.com/lifinance/perps-sdk/pull/343) [`d0d7ac8`](https://github.com/lifinance/perps-sdk/commit/d0d7ac8133e3fb37a8ff7f340222f132fc39f1d2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Bump viem to 2.55.18 to resolve the vulnerable ws@8.18.3 transitive dependency.

- [#349](https://github.com/lifinance/perps-sdk/pull/349) [`3cff5fc`](https://github.com/lifinance/perps-sdk/commit/3cff5fccb593e7529de5e8e6423d01d9c28be9fc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The published `@example` blocks and READMEs no longer show the optional `integrator` field. The API key is the identity the backend resolves.

- [#351](https://github.com/lifinance/perps-sdk/pull/351) [`074414b`](https://github.com/lifinance/perps-sdk/commit/074414b08e2ac9eff11105d2372ef2d67558fb93) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove the provider-voting surface: the `ActionType.META_VOTE` action, the vote types (`VoteDirection`, `VoteType`, `VoteParams`, `VoteMessage`, `voteTypeFields`, `VoteTypedData`), and the `Provider.upVotes` and `Provider.downVotes` fields. `META_PROVIDER` and `MetaProvider` move to a new `metaProvider` module and keep the same names, values, and root export. `@lifi/perps-sdk` re-exports `@lifi/perps-types` from its root, so the removed symbols leave its published surface too.

- Updated dependencies [[`106b3cd`](https://github.com/lifinance/perps-sdk/commit/106b3cdf4523c02c4add4b1342377712b9359e38), [`d0d7ac8`](https://github.com/lifinance/perps-sdk/commit/d0d7ac8133e3fb37a8ff7f340222f132fc39f1d2), [`130c9bd`](https://github.com/lifinance/perps-sdk/commit/130c9bd18f522205273ab1a8ba2565391d75ff19), [`074414b`](https://github.com/lifinance/perps-sdk/commit/074414b08e2ac9eff11105d2372ef2d67558fb93)]:
  - @lifi/perps-sdk@7.0.0
  - @lifi/perps-types@7.0.0

## 6.1.1

### Patch Changes

- Updated dependencies [[`6b2d8f5`](https://github.com/lifinance/perps-sdk/commit/6b2d8f5eea6afab6adae20da836d2cb0d3d8e51e), [`0a4b5eb`](https://github.com/lifinance/perps-sdk/commit/0a4b5eb0ef2cc01b1f4c30a0c6f7389227ed6c2d)]:
  - @lifi/perps-types@6.0.0

## 6.1.0

### Minor Changes

- [#322](https://github.com/lifinance/perps-sdk/pull/322) [`62c2437`](https://github.com/lifinance/perps-sdk/commit/62c2437b7a65cdb6566a9aa01500f75e59e10852) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add TWAP action wrappers, preserve provider TWAP identifiers, sign Lighter TWAP actions, and read running TWAP parents directly from each venue.

### Patch Changes

- Updated dependencies [[`62c2437`](https://github.com/lifinance/perps-sdk/commit/62c2437b7a65cdb6566a9aa01500f75e59e10852), [`2ffedda`](https://github.com/lifinance/perps-sdk/commit/2ffedda30f1ec78a29d3cd5e05454732912651ea)]:
  - @lifi/perps-types@5.3.0

## 6.0.2

### Patch Changes

- Updated dependencies [[`489cca0`](https://github.com/lifinance/perps-sdk/commit/489cca07a4bc5dc5f8eded7c43075e8bed596334)]:
  - @lifi/perps-types@5.0.0

## 6.0.1

### Patch Changes

- [#297](https://github.com/lifinance/perps-sdk/pull/297) [`97d2a65`](https://github.com/lifinance/perps-sdk/commit/97d2a65f04d259a0fc58aef54c67b8cc537db204) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Give Hyperliquid funding activity rows a deterministic `funding:<coin>:<ISO time>` id instead of the shared zero hash, so consumers can key on `id` without collisions.

- [#299](https://github.com/lifinance/perps-sdk/pull/299) [`0f015d1`](https://github.com/lifinance/perps-sdk/commit/0f015d185ca2e785146383dbed63a5fff6796beb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose `positionSupportsMarginAdjustment(position)` and `positionSupportsMarginRemoval(position)` as the stack's owned answer to whether an open position takes a margin adjustment, and in which direction. Clients gating an edit-margin affordance read these instead of inspecting `Position.marginMode` and `Position.market.positionMarginAdjustment` themselves, or calling `positionMarginConstraints` just to test its `undefined` return. `removableIsolatedMargin` and the Hyperliquid and Lighter `positionMarginConstraints` implementations now gate on the same predicates, so a client's affordance cannot diverge from what the venue accepts.

- Updated dependencies [[`0f015d1`](https://github.com/lifinance/perps-sdk/commit/0f015d185ca2e785146383dbed63a5fff6796beb)]:
  - @lifi/perps-types@4.1.0

## 6.0.0

### Major Changes

- [#290](https://github.com/lifinance/perps-sdk/pull/290) [`99ebba1`](https://github.com/lifinance/perps-sdk/commit/99ebba1590e75863b511533f4272a5c49c56a1ca) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Model transfer-margin support and requirements as provider-owned contracts.

  `PerpsMarket` now declares whether position margin is unsupported, add-only, or add-and-remove. `Position` embeds that perpetual-market capability and the venue's exact current `initialMarginRequirement`, rather than forcing risk calculations through its display-oriented numeric `leverage`.

  Every provider plugin now implements `positionMarginConstraints(position)`. Hyperliquid supplies its documented `max(initial_margin_required, 0.1 * total_position_value)` retention rule and six-decimal amount increment; Lighter supplies its position's initial-margin requirement and six-decimal increment; Ondo returns `undefined` because it is cross-margined only.

  The shared `removableIsolatedMargin({ position, constraints })` helper validates the provider inputs, computes position equity in exact decimal arithmetic, retains the stricter initial-margin or notional-floor requirement, and rounds removable margin down to the venue amount increment.

  The previous `removableMargin(position)` exports are removed from the core SDK and provider packages. Callers must resolve the position's provider-owned constraints through `PerpsClient.positionMarginConstraints(position)` and pass them to `removableIsolatedMargin`.

### Minor Changes

- [#284](https://github.com/lifinance/perps-sdk/pull/284) [`42e1854`](https://github.com/lifinance/perps-sdk/commit/42e1854091c255ccd7fb501639b4c616a928adb1) Thanks [@TristanNcl](https://github.com/TristanNcl)! - add getMarketSettings: the user's venue-side margin mode and leverage per market (Hyperliquid via activeAssetData, Lighter via the account position row)

### Patch Changes

- Updated dependencies [[`42e1854`](https://github.com/lifinance/perps-sdk/commit/42e1854091c255ccd7fb501639b4c616a928adb1), [`99ebba1`](https://github.com/lifinance/perps-sdk/commit/99ebba1590e75863b511533f4272a5c49c56a1ca), [`4e9daa7`](https://github.com/lifinance/perps-sdk/commit/4e9daa7d3785a137a88160fc38d474011d5096d9)]:
  - @lifi/perps-types@4.0.0
  - @lifi/perps-sdk@6.0.0

## 5.1.0

### Minor Changes

- [#289](https://github.com/lifinance/perps-sdk/pull/289) [`feed7fa`](https://github.com/lifinance/perps-sdk/commit/feed7fa7a0dece3788a095aa490f81ae8e6249e5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Skip Hyperliquid sub-dexes whose every market is delisted when fanning `clearinghouseState` / `frontendOpenOrders` reads out, cutting the per-call request weight `getAccount`, `getPositions` and `getOrders` spend against Hyperliquid's per-IP budget. A sub-dex keeps being read as long as it has one live market.

## 5.0.0

### Minor Changes

- [#287](https://github.com/lifinance/perps-sdk/pull/287) [`f6dc0f6`](https://github.com/lifinance/perps-sdk/commit/f6dc0f6a8ab46a7858a0114e1328d3cebb3834a2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Declare the deposit assets each venue is funded in and discover a venue's deposit flow from the SDK.

  `ETHEREUM_USDC`, `ETHEREUM_NATIVE_GAS`, `HYPERLIQUID_USDC`, `LIGHTER_USDC`, `ROBINHOOD_USDG`, and `ROBINHOOD_NATIVE_GAS` carry the chain, checksummed address, and decimals of every token a deposit can target, so clients no longer assemble them by hand.

  `PerpsClient.getDepositFlow({ provider, address })` resolves what a deposit into that provider requires for that address, as a discriminated union: `lifiSwap` (a single route into the venue's collateral, with `toAddress` when the venue credits a provisioned address), `firstDepositPipeline` (an account-opening deposit that also seeds native gas), or `setupRequired` (the setup actions to run first). It delegates to an optional `getDepositFlow` on the provider plugin and resolves `undefined` for a provider that does not implement it. Hyperliquid reports its venue-chain USDC swap, both Lighter instances resolve against whether the account exists, and Ondo reports its provisioned deposit address or the login / deposit-address gate.

  `getGasRecommendation(client, { chainId })` reads LI.FI's gas suggestion for a chain directly from the user's client, for seeding the gas leg of a first-deposit pipeline.

  BREAKING: removes `DepositProviderKey`, `LIFI_DEPOSIT_CHAIN_BY_PROVIDER`, and `lifiDepositChainForProvider`. Resolve a provider's deposit target with `getDepositFlow` instead.

### Patch Changes

- Updated dependencies [[`f6dc0f6`](https://github.com/lifinance/perps-sdk/commit/f6dc0f6a8ab46a7858a0114e1328d3cebb3834a2)]:
  - @lifi/perps-sdk@5.0.0
  - @lifi/perps-types@3.3.2

## 4.3.1

### Patch Changes

- [#272](https://github.com/lifinance/perps-sdk/pull/272) [`48820f8`](https://github.com/lifinance/perps-sdk/commit/48820f842b3911759d351e6538b659e98c0ba225) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Normalize valid Ethereum wallet addresses in Hyperliquid REST and WebSocket requests.

- [#275](https://github.com/lifinance/perps-sdk/pull/275) [`882c3e3`](https://github.com/lifinance/perps-sdk/commit/882c3e335c053512892779b90dbc424dfeaf4f2d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Retain delisted Hyperliquid markets for historical account data while excluding them from live market and trading flows.

- Updated dependencies [[`882c3e3`](https://github.com/lifinance/perps-sdk/commit/882c3e335c053512892779b90dbc424dfeaf4f2d)]:
  - @lifi/perps-types@3.3.1

## 4.3.0

### Minor Changes

- [#270](https://github.com/lifinance/perps-sdk/pull/270) [`e4f1c15`](https://github.com/lifinance/perps-sdk/commit/e4f1c1559c39c285c839e635f69b1c1dd5d61130) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Own the canonical Hyperliquid coin/token→Asset logo mapping: `coinAsset` and spot-balance synthesis now apply the curated logo override table (USDC, USDT0, HYPE) and the `_spot`/Unit-token base rules, and the derivation (`applyLogoOverride`, `spotLogoURI`, `UNIT_TOKEN_NAMES`) is exported for downstream consumers.

## 4.2.0

### Minor Changes

- [#252](https://github.com/lifinance/perps-sdk/pull/252) [`df52f91`](https://github.com/lifinance/perps-sdk/commit/df52f9175081de8a51b94145a8a7c5337d8b21c6) Thanks [@TristanNcl](https://github.com/TristanNcl)! - gate the HL ws accountSummary frame on the abstraction mode

- [#252](https://github.com/lifinance/perps-sdk/pull/252) [`df52f91`](https://github.com/lifinance/perps-sdk/commit/df52f9175081de8a51b94145a8a7c5337d8b21c6) Thanks [@TristanNcl](https://github.com/TristanNcl)! - feat: stream a spot-fed accountSummary for unified and portfolio-margin accounts

- [#252](https://github.com/lifinance/perps-sdk/pull/252) [`df52f91`](https://github.com/lifinance/perps-sdk/commit/df52f9175081de8a51b94145a8a7c5337d8b21c6) Thanks [@TristanNcl](https://github.com/TristanNcl)! - count HYPE and BTC as portfolio-margin collateral at their loan-to-value weight when computing available margin

### Patch Changes

- Updated dependencies [[`128ad0c`](https://github.com/lifinance/perps-sdk/commit/128ad0cf2ea7a862ad5626eb16b2b9aa8750ecc0), [`df52f91`](https://github.com/lifinance/perps-sdk/commit/df52f9175081de8a51b94145a8a7c5337d8b21c6)]:
  - @lifi/perps-types@3.1.0

## 4.1.0

### Minor Changes

- [#260](https://github.com/lifinance/perps-sdk/pull/260) [`09cd2b6`](https://github.com/lifinance/perps-sdk/commit/09cd2b6bbe2061afc1903d3ac622722500f1fd92) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Provider packages can now declare setup actions they complete themselves via `PerpsProviderPlugin.internalSetupActions`. `PerpsClient.checkSetup` drains each such pending step in place — building, signing, and executing it with the provider's own credentials — and omits it from the returned setup list. A descriptor whose `signers` include `USER` is never treated as internal, and a failed internal step never blocks setup: it stays unsatisfied and is retried on a later `checkSetup`. The Ondo `SESSION` signing arm now executes backend-authored request-bearing steps with the stored session token.

## 4.0.0

### Patch Changes

- [#258](https://github.com/lifinance/perps-sdk/pull/258) [`5b463da`](https://github.com/lifinance/perps-sdk/commit/5b463da30aeea57d05bc7daa84610a088c9425c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsSigner` now has exactly two values: `USER` (the end-user's wallet must sign or consent — expect a wallet interaction) and `SDK` (the provider package completes signing with credentials it holds or creates, no user interaction). The previous `AGENT` and `API_KEY` values are removed; each provider package is the authority on what `SDK` means for its venue. The array shape of `signers` is unchanged.

- Updated dependencies [[`5b463da`](https://github.com/lifinance/perps-sdk/commit/5b463da30aeea57d05bc7daa84610a088c9425c0), [`e5df3a5`](https://github.com/lifinance/perps-sdk/commit/e5df3a5b712fa8c1f0ba55e7161318473de1c762)]:
  - @lifi/perps-types@3.0.0
  - @lifi/perps-sdk@4.0.0

## 3.0.1

### Patch Changes

- [#246](https://github.com/lifinance/perps-sdk/pull/246) [`92372e2`](https://github.com/lifinance/perps-sdk/commit/92372e20db4b30c7cb94466979dd56ff5fc73a2b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Polish package READMEs: consistent badge headers and structure, quick-start snippets, and a WebSocket section in the core README.

- Updated dependencies [[`92372e2`](https://github.com/lifinance/perps-sdk/commit/92372e20db4b30c7cb94466979dd56ff5fc73a2b)]:
  - @lifi/perps-types@2.0.1

## 3.0.0

### Patch Changes

- [#238](https://github.com/lifinance/perps-sdk/pull/238) [`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Surface Ondo venue-terms acceptance and API-key creation as explicit setup steps.

  - **perps-types**: add `ActionType.ACCEPT_PROVIDER_TERMS` (provider-level venue terms, distinct from the app-level `META_ACCEPT_TERMS`), `SigningMethod.SESSION` (client-only venue REST authorized by a stored provider session token), and `SessionActionStep` — a marker step carrying no request material, so a backend-authored path or body can never be executed with the client's bearer token. `OndoAccountConfig` gains required `termsAccepted` and `apiKeyRegistered` flags. The `ActionResult` failure variant gains an optional structured `errorCode`.
  - **perps-sdk**: new optional plugin hook `onExecuteResults(address, results)`, invoked after every `executeAction` round-trip on both the execute and provider-setup paths, so plugins can react to structured failures.
  - **perps-sdk-provider-ondo**: venue-terms acceptance moves out of the SIWE login (no more implicit `POST /v1/agreement` on first login) and API-key creation out of lazy first-use minting into explicit `SESSION`-signed setup steps executed directly against the venue; the lazy mint remains as a headless fallback. `getAccount` reports `termsAccepted` (from the login token's `newAccount` flag) and `apiKeyRegistered` (local key presence). A stored API key is evicted when an execute result carries `errorCode: Unauthorized`, so the `REGISTER_API_KEY` setup step re-stages instead of every action failing.
  - **perps-sdk-provider-lighter / -hyperliquid**: exhaustive `ActionType` projections extended for the new member (rejected as unsupported).

- Updated dependencies [[`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307), [`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307)]:
  - @lifi/perps-types@2.0.0
  - @lifi/perps-sdk@3.0.0

## 2.1.1

### Patch Changes

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the auth-token signing taxonomy for venues authenticated by a client-held credential (Ondo first): `SigningMethod.AUTH_TOKEN` / `SigningMethod.SIWE`, `ActionType.SIWE_LOGIN`, the `RestCallActionStep`/`RestCallSignedActionStep` and `SiweActionStep`/`SiweSignedActionStep` pairs, and `OndoAccountConfig` in the `AccountConfig` union. `LIFI_DEPOSIT_CHAIN_BY_PROVIDER` is now `Partial` — providers without a LI.FI deposit chain (ondo) have no entry.

- Updated dependencies [[`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521), [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521)]:
  - @lifi/perps-types@1.15.0

## 2.1.0

### Minor Changes

- [#215](https://github.com/lifinance/perps-sdk/pull/215) [`2c5445d`](https://github.com/lifinance/perps-sdk/commit/2c5445ddb857713ae6cad3e91be671f9dd1f67f4) Thanks [@TristanNcl](https://github.com/TristanNcl)! - feat: add accountSummary WS channel and fix Lighter PnL double-counting (ORD-817)

### Patch Changes

- Updated dependencies [[`2c5445d`](https://github.com/lifinance/perps-sdk/commit/2c5445ddb857713ae6cad3e91be671f9dd1f67f4)]:
  - @lifi/perps-types@1.13.0

## 2.0.0

### Patch Changes

- Updated dependencies [[`a5e7e17`](https://github.com/lifinance/perps-sdk/commit/a5e7e170cdfbb494ea284c949d685738d29348d4), [`13654ca`](https://github.com/lifinance/perps-sdk/commit/13654ca609282b8e5f97265ae5d4f8df98b70ff0)]:
  - @lifi/perps-sdk@2.0.0

## 1.6.2

### Patch Changes

- [#214](https://github.com/lifinance/perps-sdk/pull/214) [`b4fbb6a`](https://github.com/lifinance/perps-sdk/commit/b4fbb6a9f6ae7c51aa81bb87e5334b6505770714) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add Lighter per-asset unified-collateral opt-in: `UPDATE_ASSET_COLLATERAL` action with per-asset `{ assetId, enabled }` params, a `SignUpdateAccountAssetConfig` WASM signing arm, a read-side `assetCollateral` projection on the Lighter account config decoded from each held asset's `margin_mode`, and loud rejection of the action in the Hyperliquid mappers.

- Updated dependencies [[`b4fbb6a`](https://github.com/lifinance/perps-sdk/commit/b4fbb6a9f6ae7c51aa81bb87e5334b6505770714)]:
  - @lifi/perps-types@1.12.0

## 1.6.1

### Patch Changes

- [#210](https://github.com/lifinance/perps-sdk/pull/210) [`e6b0be6`](https://github.com/lifinance/perps-sdk/commit/e6b0be60e96839e28b91cf4bb592a5306dd38d91) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Project the SET_REFERRAL setup descriptor in the Hyperliquid account-config mapper instead of throwing, fixing getAccount rejecting for every account once the backend serves the setReferrer setup gate

- Updated dependencies [[`fecfa9b`](https://github.com/lifinance/perps-sdk/commit/fecfa9b3255b5f77a1b58b49d790500a61d56561)]:
  - @lifi/perps-types@1.11.0

## 1.6.0

### Minor Changes

- [#207](https://github.com/lifinance/perps-sdk/pull/207) [`b4b7adf`](https://github.com/lifinance/perps-sdk/commit/b4b7adf8ddeabfb4f2bdaf24ecca63f8111b8220) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Lighter `APPROVE_INTEGRATOR` action: a new `ActionType`, a `LighterSigner.dispatch` case that calls the vendored WASM `SignApproveIntegrator`, and pass-through of backend-supplied integrator account index and taker/maker fees on order create/modify signing (nil-sentinel fallback preserves the no-fee wire blob).

### Patch Changes

- Updated dependencies [[`b4b7adf`](https://github.com/lifinance/perps-sdk/commit/b4b7adf8ddeabfb4f2bdaf24ecca63f8111b8220)]:
  - @lifi/perps-types@1.10.0

## 1.5.6

### Patch Changes

- [#194](https://github.com/lifinance/perps-sdk/pull/194) [`a67df34`](https://github.com/lifinance/perps-sdk/commit/a67df34c445629a3c1822156df521a159ee21216) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Speed up Hyperliquid WS compressed-frame decoding (no per-character base64 callback, leaner DecompressionStream plumbing) and coalesce a stalled fastAssetCtxs backlog to its newest frame; orderbook deltas still all apply in order.

- Updated dependencies [[`64a0f6f`](https://github.com/lifinance/perps-sdk/commit/64a0f6f8e81db2ccf34e68cc6775705dd9398542)]:
  - @lifi/perps-types@1.7.0

## 1.5.5

### Patch Changes

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Drop stale Hyperliquid compact l2 deltas: a delta whose timestamp is not newer than the maintained orderbook is discarded, so an async-decoded delta that resolves after a newer frame no longer corrupts the book.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix Hyperliquid `getFills` pagination to sort fills (time desc, `tid` tiebreaker) and use a composite `(time, tid)` cursor, so paging no longer skips or repeats fills when the upstream response is not newest-first or has non-monotonic `tid`s.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix getOrders throwing a TypeError and returning no orders when a Hyperliquid frontendOpenOrders response omits the children field on an order.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Maintain the Hyperliquid markets-context map incrementally per WebSocket frame instead of rebuilding it, keeping unchanged market entries referentially stable across emissions.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Count unrealized PnL toward available margin for `'gross'` collateral (Hyperliquid unified/portfolioMargin), matching the venue's buying-power accounting.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - mapStatusReason now returns a specific human-readable reason for every documented Hyperliquid terminal cancel/reject status (e.g. perpMarginRejected, oracleRejected, insufficientSpotBalanceRejected), instead of undefined for those that lacked an explicit case.

## 1.5.4

### Patch Changes

- [#169](https://github.com/lifinance/perps-sdk/pull/169) [`5e83cc6`](https://github.com/lifinance/perps-sdk/commit/5e83cc6b119d80c99e5413fd45903c76de7b99f2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix HyperliquidAgentStore silently regenerating the approved agent key when a custom StorageAdapter throws a non-PerpsError during lookup; the transient error now propagates and the stored key is left untouched.

- [#187](https://github.com/lifinance/perps-sdk/pull/187) [`62451af`](https://github.com/lifinance/perps-sdk/commit/62451af391daea9aaabd05c51a68f8433ca44068) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - mapStatusReason now returns a specific human-readable reason for every documented Hyperliquid terminal cancel/reject status (e.g. perpMarginRejected, oracleRejected, insufficientSpotBalanceRejected), instead of undefined for those that lacked an explicit case.

## 1.5.3

### Patch Changes

- [#163](https://github.com/lifinance/perps-sdk/pull/163) [`7c3bc71`](https://github.com/lifinance/perps-sdk/commit/7c3bc71b1c9f6100a19dbb9d11b89f44edb2db29) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Suppress the Hyperliquid `userFills` snapshot frame so historical fills are no longer emitted as live fill events on subscribe or reconnect.

- [#164](https://github.com/lifinance/perps-sdk/pull/164) [`0390904`](https://github.com/lifinance/perps-sdk/commit/0390904489fdacee26af87dce33cbe960e8d8f4e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix Hyperliquid fill order-type detection: maker fills are now reported as `LIMIT` and taker fills leave `Fill.type` undefined, instead of every fill being reported as `MARKET`. `Fill.type` is now optional.

- Updated dependencies [[`0390904`](https://github.com/lifinance/perps-sdk/commit/0390904489fdacee26af87dce33cbe960e8d8f4e)]:
  - @lifi/perps-types@1.6.0

## 1.5.2

### Patch Changes

- [#158](https://github.com/lifinance/perps-sdk/pull/158) [`ac4f00d`](https://github.com/lifinance/perps-sdk/commit/ac4f00d874fcaeb6fa93ffd9645781593658f75f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix Hyperliquid account summaries double-counting locked margin and unrealized PnL: `accountValue` is total venue equity, so `availableMargin` now subtracts locked margin from it and `portfolioValue` no longer re-adds margin/PnL; `summarizeAccount` takes a `CollateralSemantics` (`'free' | 'gross' | 'equity'`) instead of the `collateralIsGross` boolean, and per-dex equity/margin now read `marginSummary` (whole account, isolated positions included) rather than the cross-only summary.

- [#159](https://github.com/lifinance/perps-sdk/pull/159) [`7848c4b`](https://github.com/lifinance/perps-sdk/commit/7848c4b176b6d72f5cf98d3a1156c969d7254a1c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix `mapOrderStatus` misclassifying documented Hyperliquid terminal statuses (e.g. `siblingFilledCanceled`, `scheduledCancel`, `liquidatedCanceled`, and the `*Rejected` family) as PENDING, which kept cancelled/rejected orders in the live open-orders and trigger-orders lists instead of evicting them.

## 1.5.1

### Patch Changes

- [#156](https://github.com/lifinance/perps-sdk/pull/156) [`c4848fb`](https://github.com/lifinance/perps-sdk/commit/c4848fb38f13ae8e02ceccd29049b50af484cbae) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getAccount` now returns the `positions` array it already computes, so consumers no longer need a second `getPositions` call (and its duplicate `clearinghouseState` fan-out) to obtain positions.

- Updated dependencies [[`c4848fb`](https://github.com/lifinance/perps-sdk/commit/c4848fb38f13ae8e02ceccd29049b50af484cbae)]:
  - @lifi/perps-types@1.5.1

## 1.5.0

### Minor Changes

- [#152](https://github.com/lifinance/perps-sdk/pull/152) [`14ee156`](https://github.com/lifinance/perps-sdk/commit/14ee156ce5529dd98148568ae6fcf3a1d86907c6) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Per-market_id streaming for Hyperliquid&Lighter

### Patch Changes

- Updated dependencies [[`14ee156`](https://github.com/lifinance/perps-sdk/commit/14ee156ce5529dd98148568ae6fcf3a1d86907c6)]:
  - @lifi/perps-types@1.5.0

## 1.4.0

### Minor Changes

- [#153](https://github.com/lifinance/perps-sdk/pull/153) [`91e3e01`](https://github.com/lifinance/perps-sdk/commit/91e3e01d1d5c1e1fdd5e883b81747b8e4e73591f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add a per-plugin `accountExists` capability and surface it on `checkSetup`, which now short-circuits with `{ accountExists: false, setup: [], isReady: false }` for unfunded accounts so consumers can gate the deposit-first flow.

## 1.3.1

### Patch Changes

- [#150](https://github.com/lifinance/perps-sdk/pull/150) [`ff8eaa4`](https://github.com/lifinance/perps-sdk/commit/ff8eaa4209f9a123546b675e745490c6e4ad1cf3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add SET_REFERRAL action type for the Hyperliquid setReferrer setup gate; classify it as having no account-config projection in both provider mappers.

- Updated dependencies [[`ff8eaa4`](https://github.com/lifinance/perps-sdk/commit/ff8eaa4209f9a123546b675e745490c6e4ad1cf3)]:
  - @lifi/perps-types@1.4.0

## 1.3.0

### Minor Changes

- [#141](https://github.com/lifinance/perps-sdk/pull/141) [`906cce8`](https://github.com/lifinance/perps-sdk/commit/906cce8d610f90ff155fc1e830c28689e3a70411) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Added compressed pac, sac channel on hl

### Patch Changes

- Updated dependencies [[`906cce8`](https://github.com/lifinance/perps-sdk/commit/906cce8d610f90ff155fc1e830c28689e3a70411)]:
  - @lifi/perps-types@1.3.0

## 1.2.0

### Minor Changes

- [#140](https://github.com/lifinance/perps-sdk/pull/140) [`a2b6f9e`](https://github.com/lifinance/perps-sdk/commit/a2b6f9eaa88aa02c10b63c9f11ef1cd3f128fea8) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Add public trades subscription channel for Hyperliquid and Lighter; migrate Hyperliquid orderbook to the compact l2 feed.

### Patch Changes

- Updated dependencies [[`a2b6f9e`](https://github.com/lifinance/perps-sdk/commit/a2b6f9eaa88aa02c10b63c9f11ef1cd3f128fea8)]:
  - @lifi/perps-types@1.2.0

## 1.1.0

### Minor Changes

- [#135](https://github.com/lifinance/perps-sdk/pull/135) [`4e3977c`](https://github.com/lifinance/perps-sdk/commit/4e3977c33ac7f93a631899d1b270afb1499e7ea8) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Rename and extend the SDK's all-markets price surface into a market-context surface, and re-source it from the providers' all-markets context feeds so it carries oracle + mark + mid for every market.

### Patch Changes

- Updated dependencies [[`4e3977c`](https://github.com/lifinance/perps-sdk/commit/4e3977c33ac7f93a631899d1b270afb1499e7ea8)]:
  - @lifi/perps-types@1.1.0

## 1.0.1

### Patch Changes

- Updated dependencies [[`32d357d`](https://github.com/lifinance/perps-sdk/commit/32d357d9965922c8179b83a309f4eab4df9aa627)]:
  - @lifi/perps-sdk@1.0.1
  - @lifi/perps-types@1.0.1

## 1.0.0

### Major Changes

- [`7810be5`](https://github.com/lifinance/perps-sdk/commit/7810be57709a875c0be520c66d0457cc8b551f4c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - First stable release of the Hyperliquid provider plugin for the LI.FI Perps SDK. Register it on `PerpsClient` via the `PerpsProvider` plugin SPI to route Hyperliquid calls.

  - Agent-keypair signing with client-side key storage, typed account configuration, spot support, and ledger/activity enrichment.

### Minor Changes

- [#29](https://github.com/lifinance/perps-sdk/pull/29) [`c80a93b`](https://github.com/lifinance/perps-sdk/commit/c80a93b316dfc56072dc87617bf7a8b280cdcfd1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Unify the account-summary surface on a single `getAccountSummary` name. The provider-interface method, the `PerpsClient` method, and both providers' standalone exports (formerly `getPortfolioSummary`, `summarizeHyperliquidAccount`, and `summarizeLighterAccount`) are now all named `getAccountSummary`. The result type `AccountSummary` is unchanged. This is a rename only — no behavioural change.

### Patch Changes

- Updated dependencies [[`7810be5`](https://github.com/lifinance/perps-sdk/commit/7810be57709a875c0be520c66d0457cc8b551f4c), [`7810be5`](https://github.com/lifinance/perps-sdk/commit/7810be57709a875c0be520c66d0457cc8b551f4c), [`c80a93b`](https://github.com/lifinance/perps-sdk/commit/c80a93b316dfc56072dc87617bf7a8b280cdcfd1)]:
  - @lifi/perps-sdk@1.0.0
  - @lifi/perps-types@1.0.0
