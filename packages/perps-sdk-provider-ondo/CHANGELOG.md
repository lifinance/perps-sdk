# @lifi/perps-sdk-provider-ondo

## 43.0.0

### Major Changes

- [#865](https://github.com/lifinance/perps-sdk/pull/865) [`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read venue fees for each market, use optional builder fee side rules, and show the Lighter builder fee separately from the total fee.

  Extended, Hyperliquid, and Ondo remove the public constants `EXTENDED_BASE_FEE_TIER`, `HYPERLIQUID_FEE_TIER_FALLBACK`, and `ONDO_BASE_FEE_TIER`, respectively. Use `getBaseFeeTier` for the public base tier or `PerpsClient.getFeeTierForMarket` for the market rate for an account.

### Patch Changes

- [#867](https://github.com/lifinance/perps-sdk/pull/867) [`1e1cd51`](https://github.com/lifinance/perps-sdk/commit/1e1cd51e3496d646da9b4fa5f50f4aded9b3874c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Restrict Ondo session actions to their approved endpoints on the configured origin and reject authenticated redirects without a retry.

- Updated dependencies [[`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716)]:
  - @lifi/perps-types@33.2.0

## 42.0.2

### Patch Changes

- [#853](https://github.com/lifinance/perps-sdk/pull/853) [`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007) Thanks [@philippzentner](https://github.com/philippzentner)! - Use TypeScript 7 through TSRS to build the CommonJS, ESM, and declaration files. The package entry points stay the same.

- [#855](https://github.com/lifinance/perps-sdk/pull/855) [`57f9ef3`](https://github.com/lifinance/perps-sdk/commit/57f9ef3ad2b1cbfa37e6748d6310c8d8e4a270fc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getOrders` maps an Ondo TWAP with the status `finished` to `FILLED`. Before this change, the provider dropped that TWAP from the order history.

- Updated dependencies [[`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007), [`540d272`](https://github.com/lifinance/perps-sdk/commit/540d272c3a40197aa5d6259140cda57c74353888), [`1414282`](https://github.com/lifinance/perps-sdk/commit/141428228e944b0d73f1acd01fd1a48cce31f23c)]:
  - @lifi/perps-types@33.1.0

## 42.0.1

### Patch Changes

- [#849](https://github.com/lifinance/perps-sdk/pull/849) [`6628bed`](https://github.com/lifinance/perps-sdk/commit/6628bed2ab0afc75239489c0be95c88dcadd41f1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Ondo provider treats an empty `pageInfo.nextCursor` as the last page. Ondo sends this empty cursor on the last page of a list. The provider gave an empty page with `hasMore: true` and the same cursor on each call. Now these reads end correctly:

  - `getOrders` for open orders returns the running TWAPs.
  - `getOrders` for the order history ends on the last page.
  - `getFills` for the trade history ends on the last page.

## 42.0.0

### Major Changes

- [#839](https://github.com/lifinance/perps-sdk/pull/839) [`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsProviderPlugin` has no `triggerOrders` member. The Hyperliquid, Lighter, Lighter RH, Ondo, and Extended providers do not declare it. Read the TP/SL rules of a provider from `Provider.rules.orders.trigger`, which `getProviders` gives. `LIGHTER_MARKET_SLIPPAGE_PERCENT` stays exported.

### Patch Changes

- [#841](https://github.com/lifinance/perps-sdk/pull/841) [`77921e1`](https://github.com/lifinance/perps-sdk/commit/77921e1570246e565566b4d8193166eb7e3ea11e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map the Ondo portfolio history `pnl` as the change from the earliest point, so that an unbounded read starts at 0. Points are sorted by time, and a point with an invalid `totalPnL` is skipped.

- Updated dependencies [[`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9), [`056f465`](https://github.com/lifinance/perps-sdk/commit/056f46502c99461229c54fa7d1a944a55a6d82db), [`409c8aa`](https://github.com/lifinance/perps-sdk/commit/409c8aa7d28a33be8db66aa3ed5809217c319a40)]:
  - @lifi/perps-sdk@39.0.0
  - @lifi/perps-types@33.0.0

## 41.0.0

### Minor Changes

- [#805](https://github.com/lifinance/perps-sdk/pull/805) [`a39bf23`](https://github.com/lifinance/perps-sdk/commit/a39bf23b9d1a9ce7fbef237888cedf5a3e9b80a5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo now implements `getDepositStatus`. The read finds the wallet deposits whose `txid` equals `txHash` on the same chain. It gives `PENDING` while any of them is pending, and `CREDITED` when all of them are confirmed. It gives `undefined` for an empty `txHash`, when no deposit matches, or when no session exists. The Ondo wire `chainId` resolves in its slug form and in its numeric form. Each Ondo `DepositActivity` row now carries `txHash` and `status`: `pending` maps to `PENDING`, and `confirmed` maps to `CREDITED`.

- [#824](https://github.com/lifinance/perps-sdk/pull/824) [`79286d9`](https://github.com/lifinance/perps-sdk/commit/79286d9f84f5af1a699c58e29e3c63175956bf60) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each `AccountConfig` arm has a required `pooledCollateral: boolean`. The value is `true` when the account holds spot and perps collateral in one balance.

  - Hyperliquid sets `true` for the `unifiedAccount` and `portfolioMargin` abstraction modes, and `false` for all other modes.
  - Lighter and Lighter RH set `true` for the unified trading mode (`accountTradingMode` `1`), and `false` for all other modes.
  - Ondo and Extended always set `false`.

  Action: code that builds a `HyperliquidAccountConfig`, `LighterAccountConfig`, `OndoAccountConfig`, or `ExtendedAccountConfig` must set `pooledCollateral`.

### Patch Changes

- [#819](https://github.com/lifinance/perps-sdk/pull/819) [`265bb13`](https://github.com/lifinance/perps-sdk/commit/265bb135b22967c81c91c17aa18e068db7bfbeff) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo `getAccount` reads the decimal-text referral `rebate` from Ondo, so `config.referralRebateRate` is present for a referred account.

- [#825](https://github.com/lifinance/perps-sdk/pull/825) [`029eb20`](https://github.com/lifinance/perps-sdk/commit/029eb2042a70d34ae4a12dbd7703ec0ccef0970b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo `getOrders` returns regular, trigger, and TWAP orders in one list, newest `createdAt` first, across `limit` and `cursor` pages. Thus, a new ended TWAP is on the first page of the order history. A page can hold fewer rows than `limit` when an endpoint needs its next venue page, and `pagination.hasMore` then is `true`. A `limit` that is not a positive integer throws a `ValidationError` before a request.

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

- Updated dependencies [[`774aafb`](https://github.com/lifinance/perps-sdk/commit/774aafbb6efe9d1ceaee105457fb982fe6c66f56), [`fdfa5da`](https://github.com/lifinance/perps-sdk/commit/fdfa5da8941d5d08e502f1fe3e967931994822a5), [`e8cc8b1`](https://github.com/lifinance/perps-sdk/commit/e8cc8b183d5c414d8fa5b625b0355832c6b70c57)]:
  - @lifi/perps-types@31.1.0

## 40.0.0

### Patch Changes

- Updated dependencies [[`f8bcdf3`](https://github.com/lifinance/perps-sdk/commit/f8bcdf39ac656a40ae9fc645c29128e5c21f3b00), [`998b33c`](https://github.com/lifinance/perps-sdk/commit/998b33cb446a304176db9c23e50962e59aacc65f)]:
  - @lifi/perps-types@31.0.0
  - @lifi/perps-sdk@37.0.0

## 39.2.1

### Patch Changes

- [#785](https://github.com/lifinance/perps-sdk/pull/785) [`81f373d`](https://github.com/lifinance/perps-sdk/commit/81f373d59975765283f7f7a0a25fbea11bc99e70) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Keep support for viem `2.57.11` and accept `^2.57.17`, which starts with the fix for Hyperliquid EIP-712 signing.

- Updated dependencies [[`7a1c3f3`](https://github.com/lifinance/perps-sdk/commit/7a1c3f39cc3cc2c7d35b794fcf55a9accf892369), [`a78be88`](https://github.com/lifinance/perps-sdk/commit/a78be8873904a3c1c1f4a222888bc467c0410c4a), [`159c5af`](https://github.com/lifinance/perps-sdk/commit/159c5af283bd31acd1f6586c32d95c776471b9cf)]:
  - @lifi/perps-types@30.6.0

## 39.2.0

### Minor Changes

- [#776](https://github.com/lifinance/perps-sdk/pull/776) [`6c01f07`](https://github.com/lifinance/perps-sdk/commit/6c01f07b0142b6724b8cab5b85fc5c1fce269eb3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo `getAccount` gives the current referral rebate rate as `OndoAccountConfig.referralRebateRate`, a fraction of eligible trading fees.

### Patch Changes

- Updated dependencies [[`6c01f07`](https://github.com/lifinance/perps-sdk/commit/6c01f07b0142b6724b8cab5b85fc5c1fce269eb3)]:
  - @lifi/perps-types@30.5.0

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

## 36.2.0

### Minor Changes

- [#725](https://github.com/lifinance/perps-sdk/pull/725) [`d02fc2b`](https://github.com/lifinance/perps-sdk/commit/d02fc2b4a8df2fbdf5f430dec3b6e34fdb3dfcc7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Fill` has three optional fields for a closing fill: `closedSize`, `entryPrice` and `returnOnEquity`. Each provider sets them on `getFills` and on the `fills` stream. Lighter takes `realizedPnl` from the venue `ask_account_pnl` or `bid_account_pnl` when the trade row has it. On the `fills` stream, a frame waits for a maximum of `WS_FRAME_ENRICHMENT_TIMEOUT_MS` for its leverage read, and then emits without `returnOnEquity`. `@lifi/perps-sdk` exports `buildFill`, `calculateFillClosedSize` and `WS_FRAME_ENRICHMENT_TIMEOUT_MS`.

### Patch Changes

- [#722](https://github.com/lifinance/perps-sdk/pull/722) [`52d27cc`](https://github.com/lifinance/perps-sdk/commit/52d27cc08474627bbb7d2b92cf277efed7a6e685) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Report a reconnect replay send that throws `SetupRequired` or `Unauthorized` through the subscription `onError` callback, remove that wire from replay, and keep other accounts and public channels active. `WsProviderBase` exposes the protected `resolveChannelKeys` hook, which the Lighter and Ondo providers override. The Ondo provider cycles the connection on the last private release only when it sent a login on that connection.

- Updated dependencies [[`d02fc2b`](https://github.com/lifinance/perps-sdk/commit/d02fc2b4a8df2fbdf5f430dec3b6e34fdb3dfcc7), [`91fb97a`](https://github.com/lifinance/perps-sdk/commit/91fb97a30fddccb609385dd03ac42b55c4ee8f69)]:
  - @lifi/perps-types@29.1.0

## 36.1.0

### Minor Changes

- [#706](https://github.com/lifinance/perps-sdk/pull/706) [`08776f0`](https://github.com/lifinance/perps-sdk/commit/08776f00e6cb485bf7916205c25cd1729e377339) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `rebate` to `Fee`, and expose the Ondo fill rebate as `fee.rebate`. `fee.amount` stays the net amount charged. Ondo leaves out `fee` when `feeRebate` is negative.

- [#703](https://github.com/lifinance/perps-sdk/pull/703) [`09c13fc`](https://github.com/lifinance/perps-sdk/commit/09c13fcecd74cc9c8692a1129651f35afed0d30a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add optional cumulative net transfer amounts in USD to portfolio history, with account-specific scope and explicit unavailable coverage.

- [#705](https://github.com/lifinance/perps-sdk/pull/705) [`f9594b4`](https://github.com/lifinance/perps-sdk/commit/f9594b40b624442e76d112e33e00d707be108ca2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional subscription-error callback. Report venue authentication rejection without a change to socket status, stop rejected private feeds, and resolve current credentials for explicit subscriptions after recovery. `WsProviderBase` exposes `rejectChannel` and `wireSubs` to subclasses. The Ondo provider waits for the venue login acknowledgement and reports a missing acknowledgement as `TimeoutError`.

### Patch Changes

- Updated dependencies [[`08776f0`](https://github.com/lifinance/perps-sdk/commit/08776f00e6cb485bf7916205c25cd1729e377339), [`09c13fc`](https://github.com/lifinance/perps-sdk/commit/09c13fcecd74cc9c8692a1129651f35afed0d30a), [`0a124cd`](https://github.com/lifinance/perps-sdk/commit/0a124cdd1b3384c1aaf2170c8d8d8844fcfd0eaf), [`d7f06c6`](https://github.com/lifinance/perps-sdk/commit/d7f06c652528b9d5271e281d35780da66c9c583b)]:
  - @lifi/perps-types@29.0.0

## 36.0.0

### Major Changes

- [#715](https://github.com/lifinance/perps-sdk/pull/715) [`5f7146b`](https://github.com/lifinance/perps-sdk/commit/5f7146b6adc3f262161df5c6d2d46fb169504146) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Ondo `marketsContext` and `marketContext` streams subscribe only to `markPricesPerps` and `fundingRatesPerps`. The Ondo contexts have no `midPrice` property. To get the best bid and the best ask, subscribe to the `orderbook` channel. The `OndoWsMessage` type has no `topOfBooksPerps` member.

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

## 35.0.0

### Patch Changes

- Updated dependencies [[`1230b65`](https://github.com/lifinance/perps-sdk/commit/1230b6517f9c27b6ce53a195a4d9107aa076f44a)]:
  - @lifi/perps-sdk@32.0.0

## 34.0.1

### Patch Changes

- [#667](https://github.com/lifinance/perps-sdk/pull/667) [`48c302f`](https://github.com/lifinance/perps-sdk/commit/48c302f5813d4c2b7166f5f976548c42e9134618) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsProviderPlugin.onExecuteResults` can resolve to `'retry'`. When every result is `Failed`, `PerpsClient` then creates, signs and executes the action one more time. It retries at most one time for each `execute` call.

  Ondo HMAC signing stamps `Date.now() + driftMs`. After Ondo refuses a timestamp with `NonceExpired`, the Ondo provider reads `serverTime` from `GET /status`, stores the signed drift in the provider storage, and asks for one retry. If the read fails, the original refusal is the result. Thus Ondo accepts orders from a device clock that runs ahead of or behind the Ondo clock.

## 34.0.0

### Minor Changes

- [#686](https://github.com/lifinance/perps-sdk/pull/686) [`13dcf3c`](https://github.com/lifinance/perps-sdk/commit/13dcf3c7cec2aa660d7545b2ae37d6942a417d47) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `MarketContext` has a required `provider` field, because a `marketId` is unique only within one provider. The Hyperliquid, Lighter, and Ondo WS providers set `provider` to the provider key of the instance on each `marketsContext` and `marketContext` emit. The `mapMarketContext` functions of the Hyperliquid and Lighter providers take the provider key as their first argument.

### Patch Changes

- Updated dependencies [[`13dcf3c`](https://github.com/lifinance/perps-sdk/commit/13dcf3c7cec2aa660d7545b2ae37d6942a417d47)]:
  - @lifi/perps-types@27.0.0
  - @lifi/perps-sdk@31.0.0

## 33.0.0

### Major Changes

- [#688](https://github.com/lifinance/perps-sdk/pull/688) [`71ba993`](https://github.com/lifinance/perps-sdk/commit/71ba993b7c25a6c36dacc3e08f92c5371ef288c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `viem` is now a required peer dependency, limited to `>=2.57.11 <2.57.12`. Install `viem@2.57.11` in your app. `viem` 2.57.12 and later reject the Hyperliquid `HyperliquidTransaction:*` EIP-712 type names, so user-signed Hyperliquid actions fail before the wallet signs.

### Patch Changes

- Updated dependencies [[`71ba993`](https://github.com/lifinance/perps-sdk/commit/71ba993b7c25a6c36dacc3e08f92c5371ef288c0)]:
  - @lifi/perps-sdk@30.0.0

## 32.0.0

### Minor Changes

- [#664](https://github.com/lifinance/perps-sdk/pull/664) [`c762ed9`](https://github.com/lifinance/perps-sdk/commit/c762ed9abbd33c97e24fc56b8c5d99a336d9e6bc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Orders and fills keep venue liquidation data: `RegularOrder.isLiquidation` marks a venue liquidation order, and `Fill.liquidation` gives the `LiquidationMethod` and mark price on the fill of the liquidated account only. Hyperliquid `mapFill` now takes the account address as its third argument.

### Patch Changes

- Updated dependencies [[`c762ed9`](https://github.com/lifinance/perps-sdk/commit/c762ed9abbd33c97e24fc56b8c5d99a336d9e6bc), [`5dd8643`](https://github.com/lifinance/perps-sdk/commit/5dd8643c3a2298eaa9e7836750b98459df3e633c), [`5969841`](https://github.com/lifinance/perps-sdk/commit/59698419801029ae242b96b8530cd1a474a2d35a), [`7e36201`](https://github.com/lifinance/perps-sdk/commit/7e362012ac6f95297d481cd9b256506bbf68478f), [`f9352a7`](https://github.com/lifinance/perps-sdk/commit/f9352a7ef957a894f732d7c39fee436146326424), [`4b814fa`](https://github.com/lifinance/perps-sdk/commit/4b814fa0207bbdf51d27d04248d0d50027cb7d0b), [`a2d775d`](https://github.com/lifinance/perps-sdk/commit/a2d775ddd25053b26cc8cbb4d9a4148b00d56f41)]:
  - @lifi/perps-types@26.0.0
  - @lifi/perps-sdk@29.0.0

## 31.0.1

### Patch Changes

- [#652](https://github.com/lifinance/perps-sdk/pull/652) [`beb8cb9`](https://github.com/lifinance/perps-sdk/commit/beb8cb977dd07d8ae968176e7d3166acbc82387c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Order.statusReason` gives a short display text for a cancelled or rejected order, not the raw venue code.

- Updated dependencies [[`beb8cb9`](https://github.com/lifinance/perps-sdk/commit/beb8cb977dd07d8ae968176e7d3166acbc82387c)]:
  - @lifi/perps-types@25.0.1

## 31.0.0

### Minor Changes

- [#650](https://github.com/lifinance/perps-sdk/pull/650) [`56d5805`](https://github.com/lifinance/perps-sdk/commit/56d5805658edbf666c941160b749a78f6d8d622e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Hyperliquid and Ondo providers set `triggerOrders`. A Hyperliquid modify can change the type of a trigger order. An Ondo modify cannot.

### Patch Changes

- Updated dependencies [[`56d5805`](https://github.com/lifinance/perps-sdk/commit/56d5805658edbf666c941160b749a78f6d8d622e)]:
  - @lifi/perps-types@25.0.0
  - @lifi/perps-sdk@28.0.0

## 30.0.2

### Patch Changes

- [#634](https://github.com/lifinance/perps-sdk/pull/634) [`8de9108`](https://github.com/lifinance/perps-sdk/commit/8de91089284fd61183e58f09dd800253202baa7c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map an Ondo take-profit or stop-loss row as reduce-only when the row omits `reduceOnly`, so a sized position stop stays linked to its position.

## 30.0.1

### Patch Changes

- [#629](https://github.com/lifinance/perps-sdk/pull/629) [`2f67a9f`](https://github.com/lifinance/perps-sdk/commit/2f67a9fd590372994d54e232bf15155cb283379d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map Ondo position-level TP/SL orders that omit `size`: the order has size `'0'` for the whole position and `reduceOnly: true`.

- [#630](https://github.com/lifinance/perps-sdk/pull/630) [`3470d13`](https://github.com/lifinance/perps-sdk/commit/3470d131c5badaa0f3c7199322fbe31f3372991f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Ondo API client now throws `OndoApiError` instead of a raw `TypeError` when Ondo answers with a body that is not JSON (for example an HTML error page from a proxy), and the error message shows a preview of the raw body.

## 30.0.0

### Major Changes

- [#627](https://github.com/lifinance/perps-sdk/pull/627) [`9c62621`](https://github.com/lifinance/perps-sdk/commit/9c6262198924c1f246ae4be9e0a530ea6713f458) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `ActionResult` is one flat type. Remove the `refused` field. A `Failed` result means the venue refused the action. Add `isSubmittedOrAccepted` and `CHECK_ACCOUNT_BEFORE_RETRY_TEXT`. Every `Indeterminate` error ends with that advice.

### Patch Changes

- Updated dependencies [[`9c62621`](https://github.com/lifinance/perps-sdk/commit/9c6262198924c1f246ae4be9e0a530ea6713f458)]:
  - @lifi/perps-types@24.0.0
  - @lifi/perps-sdk@27.0.0

## 29.0.0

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

- [#623](https://github.com/lifinance/perps-sdk/pull/623) [`f605440`](https://github.com/lifinance/perps-sdk/commit/f605440dfdaf40d575e2de961235181e2e7052f1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Ondo `marketContext` and `marketsContext` streams now subscribe to `topOfBooksPerps` and set `midPrice` to the midpoint of the best bid and the best ask. The mark price stays in `midPrice` until a two-sided book arrives for the market.

- Updated dependencies [[`54937c9`](https://github.com/lifinance/perps-sdk/commit/54937c9e819b5404e2b65d21280e4f9e178b0ad1), [`a34db4b`](https://github.com/lifinance/perps-sdk/commit/a34db4bbe4e866c4b00a97cf94323847058d5033), [`74d3473`](https://github.com/lifinance/perps-sdk/commit/74d3473a6f89574442d3182124f9e123f0348382)]:
  - @lifi/perps-sdk@26.0.0
  - @lifi/perps-types@23.0.0

## 28.0.0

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

## 27.0.0

### Major Changes

- [#598](https://github.com/lifinance/perps-sdk/pull/598) [`3a9cbd1`](https://github.com/lifinance/perps-sdk/commit/3a9cbd13e67fbf49ade017b65ee198e3f39d2b92) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo action paths (`signActions` and the withdrawal `resolveActionRequest`) now throw `PerpsErrorCode.SetupRequired` when no SIWE session is stored, in place of `OndoSessionExpiredError` (`Unauthorized`). A venue 401 still throws `OndoSessionExpiredError`.

- [#601](https://github.com/lifinance/perps-sdk/pull/601) [`bc9d3c9`](https://github.com/lifinance/perps-sdk/commit/bc9d3c90a3b18d504ddac0378f7e83af358bac5b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `estimateLiquidationPriceAtMarketRate` to `@lifi/perps-sdk`, which estimates the liquidation price from `market.maintenanceMarginRate`. Remove the `estimateLiquidationPrice` export from the Lighter and Ondo provider roots; use the SDK helper or the provider plugin method instead.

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

- [#599](https://github.com/lifinance/perps-sdk/pull/599) [`274dfff`](https://github.com/lifinance/perps-sdk/commit/274dfff0d9d186c1ab3be0946fd96cda62bb098a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Ondo WS `accountSummary` channel now removes a stored session token that the venue rejects (HTTP 401) on the balance read, and the subscribe rejects with `Unauthorized`. A later account-channel subscribe for that address then throws `SetupRequired`, which matches the REST data reads.

- [#602](https://github.com/lifinance/perps-sdk/pull/602) [`44572a8`](https://github.com/lifinance/perps-sdk/commit/44572a831970c4baa65062e87168139a24e563a6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Share one session-rejected `Unauthorized` error builder between the Ondo REST and WebSocket providers.

- [#603](https://github.com/lifinance/perps-sdk/pull/603) [`4fa39e6`](https://github.com/lifinance/perps-sdk/commit/4fa39e6d0e419d046af83b2726c1b357738b1ab7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `isDecimalStringZero(value)`, an exact zero check on a venue decimal string that gives `false`, and never throws, when the value is malformed.

  The fill mappers fail open on a malformed venue decimal. Lighter `mapFill` leaves out `realizedPnl` or `fee` when one of their inputs is malformed. Ondo `mapFill` leaves out `fee` when `fee` or `feeRebate` is malformed, and gives `FillClassification.BUY` or `SELL` when the fill has no `direction`. One bad row no longer hides the whole fills list.

  The open-position checks use an exact zero check. Hyperliquid `isOpenAssetPosition`, and the new Lighter and Ondo `isOpenPosition`, drop a row only when its size is a decimal string equal to zero, in both the REST and the WebSocket paths.

- Updated dependencies [[`6eac2b9`](https://github.com/lifinance/perps-sdk/commit/6eac2b966e0b8b46310a269c6c70171c175fdd9c), [`f9a708b`](https://github.com/lifinance/perps-sdk/commit/f9a708b66aca1e4de7871861a780589105a48a1e), [`dba4b08`](https://github.com/lifinance/perps-sdk/commit/dba4b0834f326ed23cb7333b8adc440bdd8c400c), [`bc9d3c9`](https://github.com/lifinance/perps-sdk/commit/bc9d3c90a3b18d504ddac0378f7e83af358bac5b), [`e1b82a0`](https://github.com/lifinance/perps-sdk/commit/e1b82a00bc325ff8e060b2c35d42f812e9dd759d), [`6f84de1`](https://github.com/lifinance/perps-sdk/commit/6f84de11669eebf6ed637cdfd7fbbc871e4d6c33), [`4fa39e6`](https://github.com/lifinance/perps-sdk/commit/4fa39e6d0e419d046af83b2726c1b357738b1ab7), [`3a2890c`](https://github.com/lifinance/perps-sdk/commit/3a2890cf5917e5817d3a6a21550260ca09237af8), [`5ffc225`](https://github.com/lifinance/perps-sdk/commit/5ffc225eb82896ed54b4cae49d4caa4b1175a1d4)]:
  - @lifi/perps-sdk@24.0.0
  - @lifi/perps-types@21.0.0

## 26.0.1

### Patch Changes

- [#582](https://github.com/lifinance/perps-sdk/pull/582) [`1826db4`](https://github.com/lifinance/perps-sdk/commit/1826db4727e7acdff773218249f2423d07b6c49b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo `snapOrderSize` and `snapOrderPrice` now round the exact `value ÷ increment` quotient once. A size with more than 20 decimal places no longer rounds up by one lot, and a price with more than 20 decimal places no longer rounds up across the half tick.

- Updated dependencies [[`a950fd6`](https://github.com/lifinance/perps-sdk/commit/a950fd63c2ca8394160fed86a5ecc228435ef894)]:
  - @lifi/perps-types@20.2.0

## 26.0.0

### Patch Changes

- Updated dependencies [[`e41117d`](https://github.com/lifinance/perps-sdk/commit/e41117dd078c638e66f652abd689e80ac4f8a6d7), [`20090d7`](https://github.com/lifinance/perps-sdk/commit/20090d7da5be790606ecae83e3ed73f63b8deacb), [`8f9ca62`](https://github.com/lifinance/perps-sdk/commit/8f9ca62b69d016a6eb636a2db0995872b39d2793)]:
  - @lifi/perps-types@20.1.0
  - @lifi/perps-sdk@23.0.0

## 25.0.0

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

## 24.0.0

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

## 23.0.0

### Major Changes

- [#567](https://github.com/lifinance/perps-sdk/pull/567) [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Rename the plugin order-entry methods to match the `@lifi/perps-sdk` contract: `formatOrderSize` → `snapOrderSize(DecimalString)` and `formatOrderPrice` → `snapOrderPrice(DecimalString)`. Each one takes and gives a decimal string, so a 17-significant-digit size survives the call. The Hyperliquid package renames its exported `formatOrderSize(size, szDecimals)` and `formatOrderPrice(price, szDecimals, market)` helpers the same way. The grid rules are unchanged: sizes truncate toward zero onto the lot grid, prices round half-up onto the tick grid. The core SDK deletes `sizeFromMargin`, `marginFromSize`, `sizeFromNotional` and `marginFromNotional` in the same release.

### Minor Changes

- [#569](https://github.com/lifinance/perps-sdk/pull/569) [`6c60405`](https://github.com/lifinance/perps-sdk/commit/6c604057c0892d5b0d007b299e0692f25d3339a6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Set `max` on every `getWithdrawableBalances` row with the shared `calculateWithdrawMax`, and clamp every `Balance.transferable` with the shared `calculateTransferable` instead of a local `minOf(maxOf(...))` copy. The Hyperliquid `spotBalances` WebSocket frame now sets `transferable` on every row, so the live feed carries the figure the REST snapshot carries. Hyperliquid spot balances now spell their unit price and USD value in plain decimal notation, so a mark below `1e-6` no longer reaches a consumer as `5e-7`; Lighter market contexts do the same for `priceChange24h` and `volume24h`, and a Lighter market that publishes no daily figure now omits the field instead of dropping the whole all-markets frame.

### Patch Changes

- [#565](https://github.com/lifinance/perps-sdk/pull/565) [`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Import the renamed `@lifi/perps-sdk` helpers (`parseDecimal`, `decimalToBaseUnits`, `estimateLiquidationPrice`). Behaviour is unchanged.

- Updated dependencies [[`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a), [`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a), [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2), [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2), [`13d3ae4`](https://github.com/lifinance/perps-sdk/commit/13d3ae446d9e12897af1c9887c0cd8d700ddb628), [`6c60405`](https://github.com/lifinance/perps-sdk/commit/6c604057c0892d5b0d007b299e0692f25d3339a6), [`9e80782`](https://github.com/lifinance/perps-sdk/commit/9e807824275b2811c425f048fb348210cf0c4e17)]:
  - @lifi/perps-types@19.0.0
  - @lifi/perps-sdk@21.0.0

## 22.0.1

### Patch Changes

- [#557](https://github.com/lifinance/perps-sdk/pull/557) [`0113117`](https://github.com/lifinance/perps-sdk/commit/0113117e34488b3bca3bd2c566ed4e529c4a00d0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Discard pending Ondo account-summary seeds and refreshes after subscription teardown or provider close, preventing stale balances from reaching a replacement wallet subscription, including same-wallet resubscriptions. Keep delayed authentication and wire acquisition from sending frames or changing shared references after their connection ownership ends. Preserve replacement WebSocket channel and wire registrations when an earlier open or send completes or fails after close.

  Retain Ondo wallet bindings for pending and active authenticated channels, not just acquired wires. Keep delayed opens alive across another channel's linger expiry, and preserve sibling streams when a concurrent opening fails.

## 22.0.0

### Major Changes

- [#545](https://github.com/lifinance/perps-sdk/pull/545) [`35ca0b4`](https://github.com/lifinance/perps-sdk/commit/35ca0b43419eeb95d2a66c55598717027ead6cdc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getMarketSettings` is now a required provider method and `PerpsClient.getMarketSettings` returns `Promise<MarketSettings>`: it resolves the venue leverage and margin mode for a perps market (Lighter falls back to the market default initial margin fraction with cross margin, Ondo reads its leverage endpoint) and throws a `PerpsError` for a spot market, a failed read, or a response with no usable value.

  Migration: a custom `PerpsProviderPlugin` must implement `getMarketSettings` and resolve a `MarketSettings` or throw a `PerpsError`. A caller that branched on an `undefined` result must catch the `PerpsError` instead.

### Minor Changes

- [#541](https://github.com/lifinance/perps-sdk/pull/541) [`22fa5b2`](https://github.com/lifinance/perps-sdk/commit/22fa5b2558329e8c725227babf6caf9ca43ed61a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getWithdrawableBalances` rows with a `withdrawalFee` can carry `isFeeDeducted`: `true` when the venue takes the fee out of the requested amount (Hyperliquid), `false` when the venue charges it in addition to the requested amount (Ondo). An absent `isFeeDeducted` means unknown. The client drops it from a row without a fee.

### Patch Changes

- [#533](https://github.com/lifinance/perps-sdk/pull/533) [`1a14b63`](https://github.com/lifinance/perps-sdk/commit/1a14b630d77672a0405084022460785199d73f6c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Ondo provider now throws a `PerpsError` with code `SDKError` and `tool: 'ondo'`, naming the field, when a venue payload holds a non-numeric fill, order, or position decimal.

- [#540](https://github.com/lifinance/perps-sdk/pull/540) [`63be278`](https://github.com/lifinance/perps-sdk/commit/63be278a49823adf16df2ba6aee5f15e6e1ff385) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `createPerpsClient` and `PerpsClient` no longer accept the `disableVersionCheck` option or the keyed `providers` config, because no code read them. The `ProviderConfigs`, `ProviderConfig` and `HyperliquidConfig` exports are removed, `PerpsConfig.providers` and `PerpsClientOptions.providers` accept only a `PerpsProviderPlugin[]`, and `PerpsBaseConfig` no longer carries `providers` or `disableVersionCheck`. `WsProviderFactoryParams.markets` is removed; a custom WebSocket factory receives only `provider`, `wsUrl` and `client`. Migrate by passing `providers: [hyperliquidProvider(), ...]`. Every provider package also releases a major, because this major takes `@lifi/perps-sdk` out of their `^19` peer range.

- [#542](https://github.com/lifinance/perps-sdk/pull/542) [`a4eeef7`](https://github.com/lifinance/perps-sdk/commit/a4eeef7643de02d35a27df74d7a2b336f5238ebf) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `@lifi/perps-sdk` now exports the `minOf` and `maxOf` Big helpers. The Lighter, Hyperliquid and Ondo providers now share them, with no change in behaviour.

- Updated dependencies [[`ace0308`](https://github.com/lifinance/perps-sdk/commit/ace030844871ab1c89cd228701852516278a8637), [`42dbc80`](https://github.com/lifinance/perps-sdk/commit/42dbc80292469bf453ca2b1dd24dc29ec8a8fe63), [`63be278`](https://github.com/lifinance/perps-sdk/commit/63be278a49823adf16df2ba6aee5f15e6e1ff385), [`35ca0b4`](https://github.com/lifinance/perps-sdk/commit/35ca0b43419eeb95d2a66c55598717027ead6cdc), [`22fa5b2`](https://github.com/lifinance/perps-sdk/commit/22fa5b2558329e8c725227babf6caf9ca43ed61a), [`a4eeef7`](https://github.com/lifinance/perps-sdk/commit/a4eeef7643de02d35a27df74d7a2b336f5238ebf), [`2f61644`](https://github.com/lifinance/perps-sdk/commit/2f6164454c36a8047411f5059b8a5f9ae7cdbce7), [`f3fb167`](https://github.com/lifinance/perps-sdk/commit/f3fb1676abc3afef26ace439c56a95064f927e21), [`29c8698`](https://github.com/lifinance/perps-sdk/commit/29c8698b12e7d38e80cd8b1d8c97fab16cac5374)]:
  - @lifi/perps-types@18.0.0
  - @lifi/perps-sdk@20.0.0

## 21.0.0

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

- Updated dependencies [[`05d22e5`](https://github.com/lifinance/perps-sdk/commit/05d22e53ba60434b6bd8b3e0de9642db9b8ddf80), [`912e402`](https://github.com/lifinance/perps-sdk/commit/912e40278666a58c5652c20db7f4a56c876968af), [`25084e4`](https://github.com/lifinance/perps-sdk/commit/25084e400328e7b30a3a58db1b1267e74eb4d891), [`7a2f9b1`](https://github.com/lifinance/perps-sdk/commit/7a2f9b1d1debafaaa9330eed23897dcf4d6ae6ac), [`fd0eb69`](https://github.com/lifinance/perps-sdk/commit/fd0eb6994662b037a9cde06a7d8944c33201be29), [`126d85a`](https://github.com/lifinance/perps-sdk/commit/126d85a8f8a580607be61cfd6f3f65d1720b9f06)]:
  - @lifi/perps-types@17.0.0
  - @lifi/perps-sdk@19.0.0

## 20.2.1

### Patch Changes

- [#518](https://github.com/lifinance/perps-sdk/pull/518) [`587de17`](https://github.com/lifinance/perps-sdk/commit/587de1701833c99d5c6e4d26a04e4a3e2ef82e29) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Ondo ledger now shows live withdrawals. The live `GET /v1/wallet/withdrawals` API sends the `WITHDRAWAL_PENDING` and `WITHDRAWAL_SUCCESS` statuses, which the REST spec does not list, and the activity mapper dropped each row with one of those statuses. `OndoWithdrawalStatus` now includes both values. Each row now reaches the ledger with its explorer link from `txid`.

- [#520](https://github.com/lifinance/perps-sdk/pull/520) [`cc747d0`](https://github.com/lifinance/perps-sdk/commit/cc747d00cdbdd7427aaf4983266a7ec8ea21601f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Request the `transfer` scope on the Ondo trading API key, so that `WITHDRAWAL` succeeds. On the next HMAC-signed action, the SDK revokes a stored key without the `transfer` scope and creates a replacement key. Concurrent signing calls for one address share one key creation.

## 20.2.0

### Minor Changes

- [#514](https://github.com/lifinance/perps-sdk/pull/514) [`c69c4cc`](https://github.com/lifinance/perps-sdk/commit/c69c4cc15a5fa3212b640a15c4a21aaf8a04e989) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Ondo withdrawal flow. `ActionType.ADD_WITHDRAWAL_ADDRESS` adds the login address to the Ondo address book. `PerpsClient.getWithdrawFlow` returns the withdrawal destination or the setup actions that must come first. `WithdrawalParams` gets an optional `accountId`, which the Ondo plugin supplies. The Ondo error classifier maps the address book error codes. The Hyperliquid and Lighter account-config mappers reject the new action type on setup and options. A consumer that reads `ActionType` exhaustively must handle the new member.

### Patch Changes

- Updated dependencies [[`c69c4cc`](https://github.com/lifinance/perps-sdk/commit/c69c4cc15a5fa3212b640a15c4a21aaf8a04e989)]:
  - @lifi/perps-types@16.2.0

## 20.1.0

### Minor Changes

- [#512](https://github.com/lifinance/perps-sdk/pull/512) [`af14546`](https://github.com/lifinance/perps-sdk/commit/af14546383ec13201db9c5899fcc1719a16ab75f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `transferable` field to `Balance`, set on each perps-category collateral row: the amount the venue releases from that category in a category transfer. Hyperliquid reads it per sub-dex from `clearinghouseState.withdrawable`, Lighter from `available_balance` on the settlement-asset row (`0` on every other asset's row, since a category transfer moves only the settlement asset), and Ondo from `withdrawableMargin`. The value is always from `0` to the row's `units`.

### Patch Changes

- Updated dependencies [[`1c0cd4a`](https://github.com/lifinance/perps-sdk/commit/1c0cd4abb7755c07a0e485ffa86eaafc551ea4c7), [`af14546`](https://github.com/lifinance/perps-sdk/commit/af14546383ec13201db9c5899fcc1719a16ab75f)]:
  - @lifi/perps-types@16.1.0

## 20.0.0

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

## 19.1.0

### Minor Changes

- [#505](https://github.com/lifinance/perps-sdk/pull/505) [`0c2936b`](https://github.com/lifinance/perps-sdk/commit/0c2936b7b73aa75679bafad9ce747f204d7fc400) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo answers `getAvailableToTrade` with per-market buy and sell margin from `/v1/perps/max_order_size`, so the client no longer falls back to the account-scoped `availableMargin` for Ondo.

## 19.0.0

### Major Changes

- [#502](https://github.com/lifinance/perps-sdk/pull/502) [`f6e392f`](https://github.com/lifinance/perps-sdk/commit/f6e392fd207ce3a9bc5e7f3f9410f7704dcbd7c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each provider now calculates its own removable isolated margin through `positionRemovableMargin(position)`, read through `PerpsClient.getPositionRemovableMargin(position)`. It returns `undefined` for a position with no individual margin adjustment and `'0'` for a position that accepts no margin removal. Hyperliquid returns `marginUsed − max(initialMarginRequirement, 0.1 × size × markPrice)` and no longer counts the unrealized PnL twice. Lighter returns `marginUsed + unrealizedPnl − initialMarginRequirement`. Ondo returns `undefined`. The shared `removableIsolatedMargin` helper, its `RemovableIsolatedMarginParams` type, the provider `positionMarginConstraints` exports, `PerpsClient.getPositionMarginConstraints`, and the `PositionMarginConstraints` type are removed. `Position.marginUsed` is the venue figure of each provider, and its unrealized-PnL treatment differs by venue.

### Minor Changes

- [#503](https://github.com/lifinance/perps-sdk/pull/503) [`2138c36`](https://github.com/lifinance/perps-sdk/commit/2138c36df2d37b26f25d159da527dcb69c121a7a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getWithdrawableBalances` rows now carry an optional `withdrawalFee` in the asset's own units: Hyperliquid sets it on USDC rows from the provider `withdrawalFeeUsd`, Ondo from the account `withdrawalFeeUSD`, and Lighter leaves it absent. The client rejects a row fee that is not a non-negative decimal.

### Patch Changes

- [#499](https://github.com/lifinance/perps-sdk/pull/499) [`5c7e2c5`](https://github.com/lifinance/perps-sdk/commit/5c7e2c501cd4a2cc58455cea6564afb8e1ae1b97) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map an Ondo `pending` order to `PENDING` instead of failing the order read, and map a resting Lighter `pending` trigger order to `OPEN`.

- Updated dependencies [[`f6e392f`](https://github.com/lifinance/perps-sdk/commit/f6e392fd207ce3a9bc5e7f3f9410f7704dcbd7c0), [`2138c36`](https://github.com/lifinance/perps-sdk/commit/2138c36df2d37b26f25d159da527dcb69c121a7a), [`383e96c`](https://github.com/lifinance/perps-sdk/commit/383e96cc2038095160e2f1b6542c8655dff48ed7)]:
  - @lifi/perps-types@16.0.0
  - @lifi/perps-sdk@17.0.0

## 18.0.0

### Major Changes

- [#495](https://github.com/lifinance/perps-sdk/pull/495) [`320fad6`](https://github.com/lifinance/perps-sdk/commit/320fad69a055123912aff324da08f87134035a39) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read the Ondo and Lighter account summaries from the venue figures, and delete the shared collateral calculator.

  `summarizeAccount` and `CollateralSemantics` are removed from `@lifi/perps-sdk`. Every provider now reports the figures its venue publishes, so no caller needs the shared derivation. `Balance.collateralWeight` is removed from `@lifi/perps-types` because no provider populates it.

  `OndoAccountConfig` gains an optional `balance` of the new `OndoAccountBalance` type, which carries the venue `walletBalance`, `unrealizedPnl`, `marginBalance`, `usedMargin`, `availableMargin` and `withdrawableMargin`. The Ondo `getAccountSummary` reads `portfolioValue` from `marginBalance`, `availableMargin` from `availableMargin`, `marginUsed` from `usedMargin` and `unrealizedPnl` from `unrealizedPnl`. A logged-out account carries no venue balance and summarizes as zero. The Ondo WebSocket `accountSummary` channel emits the same four figures and re-reads the venue balance on a fills or positions frame, instead of recomputing them from the positions.

  `LighterAccountConfig` gains the required `availableBalance` and `totalAssetValue`, copied from the venue `available_balance` and `total_asset_value`. The Lighter `getAccountSummary` reads `availableMargin` from `availableBalance` and `portfolioValue` from `totalAssetValue`; the positions supply only `marginUsed` and `unrealizedPnl`. The previous `cross_asset_value` minus `cross_initial_margin_requirement` derivation is removed, and the Lighter collateral row now carries `available_balance`.

  `@lifi/perps-sdk` exports the `DecodeChain` frame-ordering helper. The Ondo WebSocket provider pushes the account-summary balance re-read onto a `'latest'` chain, so a fills frame and a positions frame that arrive together coalesce to one read and cannot apply out of order.

### Minor Changes

- [#496](https://github.com/lifinance/perps-sdk/pull/496) [`8f94973`](https://github.com/lifinance/perps-sdk/commit/8f949730e0278d7d5d822ad77c601627419de047) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `getWithdrawableBalances` to the Hyperliquid and Ondo providers. Hyperliquid reads `clearinghouseState.withdrawable` for the perps route, and each spot balance's `total` minus `hold` for the spot route on a unified or portfolio-margin account. Ondo reads `withdrawableMargin`. The Ondo provider also exports `requireOndoCollateralAsset`, which resolves the collateral asset the backend publishes for Ondo's single category.

### Patch Changes

- [#494](https://github.com/lifinance/perps-sdk/pull/494) [`b49efcc`](https://github.com/lifinance/perps-sdk/commit/b49efcc12365bd16cf7837232fbfb17b69b3db6e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add a per-market available-to-trade read. `PerpsClient.getAvailableToTrade` reports the amounts an account can still buy and sell on one market, in that market's margin asset. The Hyperliquid provider reads the figure from `activeAssetData` and streams it on the new `availableToTrade` WebSocket channel. Every other provider falls back to the account summary `availableMargin`. The Lighter and Ondo WebSocket providers reject the new channel, which they do not stream.

- Updated dependencies [[`bb1a973`](https://github.com/lifinance/perps-sdk/commit/bb1a97350f9e7c7111b701174b9dbd722914a276), [`320fad6`](https://github.com/lifinance/perps-sdk/commit/320fad69a055123912aff324da08f87134035a39), [`b49efcc`](https://github.com/lifinance/perps-sdk/commit/b49efcc12365bd16cf7837232fbfb17b69b3db6e), [`4e5744c`](https://github.com/lifinance/perps-sdk/commit/4e5744ce70d000ce568932823b27d1309bdd719c)]:
  - @lifi/perps-sdk@16.0.0
  - @lifi/perps-types@15.0.0

## 17.0.0

### Major Changes

- [#484](https://github.com/lifinance/perps-sdk/pull/484) [`8ee8c42`](https://github.com/lifinance/perps-sdk/commit/8ee8c42bdcc37b23bb329e6a21174834290b8a9f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `OrderStatus.ACCEPTED` for an order that the venue accepted and has not yet placed on the book. `OrderStatus.PENDING` now covers only a placement TP/SL leg that waits for its parent order to fill. `ACTIVE_ORDER_STATUSES` includes `ACCEPTED`, so the order stays in the default order read. The Lighter mapper returns `ACCEPTED` for the `pending` and `in-progress` venue statuses. A consumer that reads `OrderStatus` exhaustively must handle the new member.

### Minor Changes

- [#486](https://github.com/lifinance/perps-sdk/pull/486) [`0ad6849`](https://github.com/lifinance/perps-sdk/commit/0ad68496fbfc8a9d6b2e1d774e8fb1cdfb4abc02) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Link Ondo deposit and withdrawal rows that settle on Avalanche C-Chain or BNB Smart Chain to their block explorer.

### Patch Changes

- [#482](https://github.com/lifinance/perps-sdk/pull/482) [`e54fd64`](https://github.com/lifinance/perps-sdk/commit/e54fd64f639e477dddd59dd59a8a2289aa3b9193) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Point every activity row's explorer link at the chain that settled the row. Ondo and Lighter deposit and withdrawal rows now link to Etherscan, Hyperliquid deposit and withdrawal rows link to the Hyperliquid explorer, and a Lighter fill or transfer row whose `tx_hash` is the venue's placeholder carries no link.

- [#485](https://github.com/lifinance/perps-sdk/pull/485) [`f04923f`](https://github.com/lifinance/perps-sdk/commit/f04923fd8241fcdb9fe241f4333aeb038c3f71fd) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Resolve a bridge row's block explorer from the chain that settled it. `LighterDeployment` gains `bridgeChainId`, so the `lighter-rh` deployment links its deposit and withdrawal rows to the Robinhood Chain explorer instead of Etherscan, and `ExplorerChainId` gains `ROBINHOOD`. An Ondo deposit or withdrawal row resolves its explorer from the wire `chainId` field, and a row that settled on a chain the SDK holds no explorer for carries no link.

- Updated dependencies [[`f04923f`](https://github.com/lifinance/perps-sdk/commit/f04923fd8241fcdb9fe241f4333aeb038c3f71fd), [`8ee8c42`](https://github.com/lifinance/perps-sdk/commit/8ee8c42bdcc37b23bb329e6a21174834290b8a9f), [`0ad6849`](https://github.com/lifinance/perps-sdk/commit/0ad68496fbfc8a9d6b2e1d774e8fb1cdfb4abc02)]:
  - @lifi/perps-sdk@15.0.0
  - @lifi/perps-types@14.0.0

## 16.0.0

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

- [#467](https://github.com/lifinance/perps-sdk/pull/467) [`fbbbadd`](https://github.com/lifinance/perps-sdk/commit/fbbbadd16986520e9152f701c312aa650458cc79) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - An order row the mapper rejects, such as a lifecycle state the SDK does not carry, is now dropped instead of failing the whole read. `getOrders` warns once per distinct message, and the WebSocket order handler drops the row from the frame. A WebSocket order update whose market the registry cannot resolve now retires its own active entry when the row is terminal.

- [#467](https://github.com/lifinance/perps-sdk/pull/467) [`fcd01f6`](https://github.com/lifinance/perps-sdk/commit/fcd01f63e68ded24348be57c4293769af57029bc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getOrders` sends `activeOnly=true` for active-only reads and no `status` query for reads that include a terminal status, because the server rejects a `status` query. The SDK still filters the rows by the requested statuses. The order cursor now names the regular order source `active` or `all`; a cursor from a previous version is rejected as malformed.

- Updated dependencies [[`a5dca06`](https://github.com/lifinance/perps-sdk/commit/a5dca069f97ee8d7818b33ea6f8f3acde3c7df03), [`ef23ec2`](https://github.com/lifinance/perps-sdk/commit/ef23ec23035d809a8e33e27a5158fbb862e11d8b), [`0c7f1b1`](https://github.com/lifinance/perps-sdk/commit/0c7f1b1381b7afd77808eb0558d8a09fed2bb6e1), [`a9853c6`](https://github.com/lifinance/perps-sdk/commit/a9853c622537e1f89690042b5e798b9dd72600e0), [`5a800cc`](https://github.com/lifinance/perps-sdk/commit/5a800cc50843ad0b49c44f50c3f190e601236b88), [`46fd6b5`](https://github.com/lifinance/perps-sdk/commit/46fd6b5dac0d0023185eb6a41db7dab9134eee24)]:
  - @lifi/perps-types@13.0.0
  - @lifi/perps-sdk@14.0.0

## 15.0.1

### Patch Changes

- [#460](https://github.com/lifinance/perps-sdk/pull/460) [`f22b4c3`](https://github.com/lifinance/perps-sdk/commit/f22b4c3c85932531c23b9dc6971e33e315a1d7be) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Encode and decode the activity cursor with `btoa`/`atob` only.

  `encodeActivityCursor` and `decodeActivityCursor` took the Node `Buffer` path
  whenever a global `Buffer` existed. A wallet dependency installs the npm
  `buffer` polyfill as `window.Buffer` in the browser, and that polyfill has no
  `base64url` encoding, so `getActivity` threw `TypeError: Unknown encoding:
base64url` as soon as a venue returned a page cursor. The codec no longer
  consults `Buffer`.

## 15.0.0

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

## 14.1.0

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

## 14.0.0

### Major Changes

- [#446](https://github.com/lifinance/perps-sdk/pull/446) [`050dcd3`](https://github.com/lifinance/perps-sdk/commit/050dcd3960c8e1bbd616a6ec3f8f5049023954ef) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Parse the venue error body at the Lighter and Ondo provider boundaries and map a recognised rejection to the matching `PerpsErrorCode`. A Lighter body `code` for a nonce, margin, or balance rejection now produces `InvalidNonce`, `InsufficientMargin`, or `InsufficientBalance`; an Ondo `error_code` of `insufficient_margin` or `clientOrderID_collision` now produces `InsufficientMargin` or `NonceAlreadyUsed`. A body that no rule recognises keeps the code the status resolves to. An HTTP 401 outranks every Ondo body code, so a rejected session still throws `OndoSessionExpiredError` and the caller still evicts the stored JWT. `OndoApiError` accepts an optional `PerpsErrorCode` as its third constructor argument.

### Minor Changes

- [#443](https://github.com/lifinance/perps-sdk/pull/443) [`340d079`](https://github.com/lifinance/perps-sdk/commit/340d0796fd9ec99f3edc409d5925994dbb173597) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - An Ondo HTTP 429 now raises `PerpsErrorCode.RateLimitExceeded` instead of `ThirdPartyError`. `OndoApiError` takes an optional trailing `code` parameter, defaulting to `ThirdPartyError`, so a caller that constructs the error itself keeps the code it had.

### Patch Changes

- Updated dependencies [[`fa4ba25`](https://github.com/lifinance/perps-sdk/commit/fa4ba25135cd5fd1e54ee6d970fb9ee6d3ea060b)]:
  - @lifi/perps-types@12.1.0

## 13.0.0

### Patch Changes

- Updated dependencies [[`f87ed41`](https://github.com/lifinance/perps-sdk/commit/f87ed417bac338be005a6cea31d0a528a49ecacb)]:
  - @lifi/perps-sdk@12.0.0
  - @lifi/perps-types@12.0.1

## 12.0.0

### Patch Changes

- Updated dependencies [[`28b4a84`](https://github.com/lifinance/perps-sdk/commit/28b4a841b4c54e7f35a313c8a1726391d3fafaa3)]:
  - @lifi/perps-types@12.0.0
  - @lifi/perps-sdk@11.0.0

## 11.3.0

### Minor Changes

- [#430](https://github.com/lifinance/perps-sdk/pull/430) [`f9b81ab`](https://github.com/lifinance/perps-sdk/commit/f9b81ab1dee6dea4a43f66ca1603e5d6a4ce229c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Reject an account WebSocket subscription with no auth token on the first call, before it registers a wire subscription that fails on every reconnect.

  `subscribe()` on an auth-gated account channel now returns a rejected promise when no token is available, where it previously resolved and failed silently on every replay. Lighter rejects with a `PerpsError` carrying `PerpsErrorCode.Unauthorized`; Ondo rejects with `OndoSessionExpiredError`. Await the call with a `catch`, or gate the call on the venue setup step that carries `gatesAccountReads`.

### Patch Changes

- Updated dependencies [[`3a40a77`](https://github.com/lifinance/perps-sdk/commit/3a40a7778b1cc721f6b531438dca657c3b5147b2), [`aad278e`](https://github.com/lifinance/perps-sdk/commit/aad278ebd3f8c69ead3bae5336aac703262ea4a3)]:
  - @lifi/perps-types@11.6.0

## 11.2.0

### Minor Changes

- [#414](https://github.com/lifinance/perps-sdk/pull/414) [`1de3304`](https://github.com/lifinance/perps-sdk/commit/1de3304ce4b8fadf807be480a354b12d3116d3a1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Reclaim a stale LI.FI-owned Ondo API key when an account reaches the key limit.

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

## 11.1.0

### Minor Changes

- [#407](https://github.com/lifinance/perps-sdk/pull/407) [`ad734ee`](https://github.com/lifinance/perps-sdk/commit/ad734ee904a50c7c99abd489d25e819e7d9bc957) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `counterpartyAddress` to `DepositActivity`. The Ondo activity mapper populates it from the deposit's `fromAddress`.

### Patch Changes

- Updated dependencies [[`a29315c`](https://github.com/lifinance/perps-sdk/commit/a29315c27d7419246f9d7d7939314edb63cffef0), [`ff5f2bd`](https://github.com/lifinance/perps-sdk/commit/ff5f2bdb23d4ad92ea31c821baa3d6f585661b9b), [`ad734ee`](https://github.com/lifinance/perps-sdk/commit/ad734ee904a50c7c99abd489d25e819e7d9bc957)]:
  - @lifi/perps-types@11.3.0

## 11.0.1

### Patch Changes

- [#394](https://github.com/lifinance/perps-sdk/pull/394) [`41e447f`](https://github.com/lifinance/perps-sdk/commit/41e447f1acf0cd44ee03b6d92059dbfa2e8e4412) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Retain the Hyperliquid builder-fee amount and client order ID on `Fill`. `HlUserFill` now declares the optional `builderFee` and `cloid` fields `userFills` returns, and `mapFill` projects them into the new optional `Fill.builderFee` (a `Fee`, so the builder portion carries its own token — the same token Hyperliquid charges the total fee in) and `Fill.clientOrderId`. Each stays `undefined` when the wire payload omits it, so a consumer can separate the builder portion of a fill fee from the provider portion and join a fill back to the order that produced it. Adds `ActionType.SYNC_FEE_ATTRIBUTION` with wire value `syncFeeAttribution` and an empty params contract; it is never a `Provider.setup` or `Provider.options` descriptor, and each provider account-config mapper rejects it.

- Updated dependencies [[`41e447f`](https://github.com/lifinance/perps-sdk/commit/41e447f1acf0cd44ee03b6d92059dbfa2e8e4412)]:
  - @lifi/perps-types@11.1.0

## 11.0.0

### Major Changes

- [#379](https://github.com/lifinance/perps-sdk/pull/379) [`08a3b76`](https://github.com/lifinance/perps-sdk/commit/08a3b76df9726deefd8933888bcc6209f85dc9b5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LiquidationActivity.liquidatedPositions` is now a non-empty tuple type, so a producer that builds one from an empty array no longer compiles. A consumer that reads `liquidatedPositions[0]` receives a `LiquidatedPosition` without a null guard.

### Patch Changes

- [#380](https://github.com/lifinance/perps-sdk/pull/380) [`ea6fb8e`](https://github.com/lifinance/perps-sdk/commit/ea6fb8ec221487773744c349e8b469cdba1f9498) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Move the shared activity-paging logic (merge, filter, sort, slice, cursor mint) out of the Lighter and Ondo providers into one helper in @lifi/perps-sdk.

- [#377](https://github.com/lifinance/perps-sdk/pull/377) [`907e82f`](https://github.com/lifinance/perps-sdk/commit/907e82f0819a948258b932b74aa644d4f871b010) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid and Ondo `getActivity` now drop a funding or liquidation row whose market the backend market list does not hold, instead of rejecting the whole activity feed.

  Breaking for `@lifi/perps-sdk-provider-hyperliquid`: the exported `mapFundingActivity` now returns `FundingActivity | null` — it returns `null` for a row whose market the resolver cannot identify. A caller that assigns the result to a `FundingActivity` variable must handle `null`.

- [#378](https://github.com/lifinance/perps-sdk/pull/378) [`6b64fa5`](https://github.com/lifinance/perps-sdk/commit/6b64fa5492a81ce1a6e8aa91a3196bdce5f03406) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Hyperliquid and Ondo `getFills` now drop a fill row whose market the backend market list does not hold, instead of rejecting the whole fills page.

- Updated dependencies [[`ea6fb8e`](https://github.com/lifinance/perps-sdk/commit/ea6fb8ec221487773744c349e8b469cdba1f9498), [`08a3b76`](https://github.com/lifinance/perps-sdk/commit/08a3b76df9726deefd8933888bcc6209f85dc9b5)]:
  - @lifi/perps-sdk@10.0.0
  - @lifi/perps-types@11.0.0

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

- [#374](https://github.com/lifinance/perps-sdk/pull/374) [`4b98111`](https://github.com/lifinance/perps-sdk/commit/4b981114be018914973983a104f775742f6fbe6f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Report Ondo deposit and withdrawal activity. `getActivity` now maps
  `/v1/wallet/deposits` and `/v1/wallet/withdrawals`, so a `DEPOSIT` or
  `WITHDRAWAL` request no longer returns an empty page. Both endpoints are
  unpaged, so each is fetched on the first page only and its tail rides the
  activity cursor. `asset` carries Ondo's `coin` symbol. A withdrawal Ondo
  reports as failed or cancelled is dropped. Ondo publishes no account-to-account
  transfer history, so `TRANSFER` stays unmapped.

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

### Patch Changes

- [#372](https://github.com/lifinance/perps-sdk/pull/372) [`3c20c5d`](https://github.com/lifinance/perps-sdk/commit/3c20c5d9a35f43c1986bd3c94852e3c4b2ae43cb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Route Hyperliquid WebSocket order updates and Ondo remaining-quantity derivation through the existing shared mappers instead of duplicated inline logic. Export the `HlOrderLike` order-payload union that the shared Hyperliquid mappers accept.

- [#366](https://github.com/lifinance/perps-sdk/pull/366) [`51b2ebc`](https://github.com/lifinance/perps-sdk/commit/51b2ebca94cb40daef7d0190cccd41d9b7f093b4) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read a `null` Ondo position-list result as no rows instead of throwing a `TypeError`.

- [#367](https://github.com/lifinance/perps-sdk/pull/367) [`e466cdc`](https://github.com/lifinance/perps-sdk/commit/e466cdc86a1aee30af49e445393d851ee0e58f0b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read a `null` Ondo deposit-address result as an empty list, so `getAccount` reports `config.depositAddress: null` instead of raising a malformed-response error.

- Updated dependencies [[`16f46bd`](https://github.com/lifinance/perps-sdk/commit/16f46bdf0b18b3169563a34a39624c2cab15e5df), [`20acc5e`](https://github.com/lifinance/perps-sdk/commit/20acc5ef95f2343ffb13369444134c4325a80f8d), [`680a1c7`](https://github.com/lifinance/perps-sdk/commit/680a1c7cb652bf08a884dfcb74e4e0a3e4d7b422), [`cbbc415`](https://github.com/lifinance/perps-sdk/commit/cbbc415c35863f5ce9cd407236b1c743b9d54ac1), [`8b92692`](https://github.com/lifinance/perps-sdk/commit/8b92692193c1907313b12f4921954133711a4880), [`c1f0c63`](https://github.com/lifinance/perps-sdk/commit/c1f0c6380879909094f8e05067c90005534a46b3)]:
  - @lifi/perps-types@10.0.0
  - @lifi/perps-sdk@9.0.0

## 9.0.0

### Minor Changes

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

- [#363](https://github.com/lifinance/perps-sdk/pull/363) [`6689272`](https://github.com/lifinance/perps-sdk/commit/668927269a8863398694dd4f2c1df59f0b42e5bd) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read Ondo running TWAPs from `GET /v1/perps/twap/orders/running` and map the venue's `TWAPOrderApiResp` fields. The read previously requested `GET /v1/perps/twap/orders`, a path Ondo does not serve, so every running-TWAP read failed with a 404. `OndoTwapOrder` now mirrors the documented schema (`startTime`, `totalSize`, `avgFilledPrice`, `orderStatus`, `frequency`, `totalFees`, `reduceOnly` and the optional members) in place of the `size` / `filledCost` / `createdAt` / `status` fields the venue never returned, and an empty feed marshalled as a `null` result reads as no rows.

- Updated dependencies [[`54330e9`](https://github.com/lifinance/perps-sdk/commit/54330e9839acf9e805b13b14adc921c4b3287469)]:
  - @lifi/perps-types@9.0.0
  - @lifi/perps-sdk@8.0.0

## 8.0.1

### Patch Changes

- Updated dependencies [[`02b7dfd`](https://github.com/lifinance/perps-sdk/commit/02b7dfdd689fcc598232ca4f28921e788234a230)]:
  - @lifi/perps-types@8.0.0

## 8.0.0

### Patch Changes

- [#343](https://github.com/lifinance/perps-sdk/pull/343) [`d0d7ac8`](https://github.com/lifinance/perps-sdk/commit/d0d7ac8133e3fb37a8ff7f340222f132fc39f1d2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Bump viem to 2.55.18 to resolve the vulnerable ws@8.18.3 transitive dependency.

- [#349](https://github.com/lifinance/perps-sdk/pull/349) [`3cff5fc`](https://github.com/lifinance/perps-sdk/commit/3cff5fccb593e7529de5e8e6423d01d9c28be9fc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The published `@example` blocks and READMEs no longer show the optional `integrator` field. The API key is the identity the backend resolves.

- [#351](https://github.com/lifinance/perps-sdk/pull/351) [`074414b`](https://github.com/lifinance/perps-sdk/commit/074414b08e2ac9eff11105d2372ef2d67558fb93) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove the provider-voting surface: the `ActionType.META_VOTE` action, the vote types (`VoteDirection`, `VoteType`, `VoteParams`, `VoteMessage`, `voteTypeFields`, `VoteTypedData`), and the `Provider.upVotes` and `Provider.downVotes` fields. `META_PROVIDER` and `MetaProvider` move to a new `metaProvider` module and keep the same names, values, and root export. `@lifi/perps-sdk` re-exports `@lifi/perps-types` from its root, so the removed symbols leave its published surface too.

- Updated dependencies [[`106b3cd`](https://github.com/lifinance/perps-sdk/commit/106b3cdf4523c02c4add4b1342377712b9359e38), [`d0d7ac8`](https://github.com/lifinance/perps-sdk/commit/d0d7ac8133e3fb37a8ff7f340222f132fc39f1d2), [`130c9bd`](https://github.com/lifinance/perps-sdk/commit/130c9bd18f522205273ab1a8ba2565391d75ff19), [`074414b`](https://github.com/lifinance/perps-sdk/commit/074414b08e2ac9eff11105d2372ef2d67558fb93)]:
  - @lifi/perps-sdk@7.0.0
  - @lifi/perps-types@7.0.0

## 7.0.0

### Major Changes

- [#335](https://github.com/lifinance/perps-sdk/pull/335) [`0038c89`](https://github.com/lifinance/perps-sdk/commit/0038c89d4bfc956fa8e57a40f7802cbc9a8f863d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Source Ondo account collateral metadata from the backend provider category.

  Breaking: `collateralBalances[0].asset` is now the backend-owned USDC asset, changing its `id` and `displaySymbol` from `USD` to `USDC` and adding the backend `displayName` and `logoURI`. `getAccount()` now reads `/providers` and throws `PerpsError(SDKError)` when the Ondo category has no quote asset.

## 6.0.0

### Major Changes

- [#330](https://github.com/lifinance/perps-sdk/pull/330) [`e9328a6`](https://github.com/lifinance/perps-sdk/commit/e9328a6bc828ce26616ba9e718ee77ed534fed7c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `mapInterval` now takes `OhlcvInterval` instead of a bare `string` in both the Lighter and Ondo providers, so a value that is not an SDK interval is now a compile error rather than a runtime `ValidationError`. Every real caller already passed an `OhlcvInterval` (`CandleSubscription.interval`), so this only tightens the type; the runtime rejection behaviour for venue-unsupported intervals is unchanged.

### Patch Changes

- Updated dependencies [[`6b2d8f5`](https://github.com/lifinance/perps-sdk/commit/6b2d8f5eea6afab6adae20da836d2cb0d3d8e51e), [`0a4b5eb`](https://github.com/lifinance/perps-sdk/commit/0a4b5eb0ef2cc01b1f4c30a0c6f7389227ed6c2d)]:
  - @lifi/perps-types@6.0.0

## 5.1.0

### Minor Changes

- [#322](https://github.com/lifinance/perps-sdk/pull/322) [`62c2437`](https://github.com/lifinance/perps-sdk/commit/62c2437b7a65cdb6566a9aa01500f75e59e10852) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add TWAP action wrappers, preserve provider TWAP identifiers, sign Lighter TWAP actions, and read running TWAP parents directly from each venue.

### Patch Changes

- Updated dependencies [[`62c2437`](https://github.com/lifinance/perps-sdk/commit/62c2437b7a65cdb6566a9aa01500f75e59e10852), [`2ffedda`](https://github.com/lifinance/perps-sdk/commit/2ffedda30f1ec78a29d3cd5e05454732912651ea)]:
  - @lifi/perps-types@5.3.0

## 5.0.0

### Major Changes

- [#302](https://github.com/lifinance/perps-sdk/pull/302) [`c75774d`](https://github.com/lifinance/perps-sdk/commit/c75774dcfaeba85e9becec2ce0e7216483d58ded) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - End the Ondo SIWE login at the client. The SIWE arm of `ondoSignActions` now persists the session JWT and returns no signed step, so the user's wallet signature over the ERC-4361 authentication message is never posted to the LI.FI backend and `SIWE_LOGIN` skips the `/executeAction` hop entirely — the same shape Lighter's client-executed `SET_REFERRAL` already had. Login behaviour is unchanged: the JWT is stored locally, `getAccount` reports `loggedIn: true`, and the `SIWE_LOGIN` setup descriptor reads satisfied.

  Breaking: `completeSiweLogin` resolves the `OndoAuthToken` directly instead of `{ token, signature }`. Callers that destructured `token` must use the returned token itself; the signature has no consumer outside the login exchange.

### Patch Changes

- Updated dependencies [[`489cca0`](https://github.com/lifinance/perps-sdk/commit/489cca07a4bc5dc5f8eded7c43075e8bed596334)]:
  - @lifi/perps-types@5.0.0

## 4.0.0

### Major Changes

- [#290](https://github.com/lifinance/perps-sdk/pull/290) [`99ebba1`](https://github.com/lifinance/perps-sdk/commit/99ebba1590e75863b511533f4272a5c49c56a1ca) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Model transfer-margin support and requirements as provider-owned contracts.

  `PerpsMarket` now declares whether position margin is unsupported, add-only, or add-and-remove. `Position` embeds that perpetual-market capability and the venue's exact current `initialMarginRequirement`, rather than forcing risk calculations through its display-oriented numeric `leverage`.

  Every provider plugin now implements `positionMarginConstraints(position)`. Hyperliquid supplies its documented `max(initial_margin_required, 0.1 * total_position_value)` retention rule and six-decimal amount increment; Lighter supplies its position's initial-margin requirement and six-decimal increment; Ondo returns `undefined` because it is cross-margined only.

  The shared `removableIsolatedMargin({ position, constraints })` helper validates the provider inputs, computes position equity in exact decimal arithmetic, retains the stricter initial-margin or notional-floor requirement, and rounds removable margin down to the venue amount increment.

  The previous `removableMargin(position)` exports are removed from the core SDK and provider packages. Callers must resolve the position's provider-owned constraints through `PerpsClient.positionMarginConstraints(position)` and pass them to `removableIsolatedMargin`.

### Patch Changes

- Updated dependencies [[`42e1854`](https://github.com/lifinance/perps-sdk/commit/42e1854091c255ccd7fb501639b4c616a928adb1), [`99ebba1`](https://github.com/lifinance/perps-sdk/commit/99ebba1590e75863b511533f4272a5c49c56a1ca), [`4e9daa7`](https://github.com/lifinance/perps-sdk/commit/4e9daa7d3785a137a88160fc38d474011d5096d9)]:
  - @lifi/perps-types@4.0.0
  - @lifi/perps-sdk@6.0.0

## 3.0.0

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

## 2.2.0

### Minor Changes

- [#271](https://github.com/lifinance/perps-sdk/pull/271) [`822bb5f`](https://github.com/lifinance/perps-sdk/commit/822bb5ff4ddb238b8b73c77ce65ffd7e498f449d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Ondo `CREATE_DEPOSIT_ADDRESS` session marker and client-side deposit-address provisioning flow. The shared `SessionActionStep` type now carries the fixed Ethereum USDC margin-wallet policy for this action, and the Ondo account config exposes the canonical provisioned address.

### Patch Changes

- Updated dependencies [[`822bb5f`](https://github.com/lifinance/perps-sdk/commit/822bb5ff4ddb238b8b73c77ce65ffd7e498f449d), [`ac32417`](https://github.com/lifinance/perps-sdk/commit/ac324179de2843e8dc7521863c986de304db2fb2)]:
  - @lifi/perps-types@3.3.0

## 2.1.1

### Patch Changes

- [#262](https://github.com/lifinance/perps-sdk/pull/262) [`bf8a97d`](https://github.com/lifinance/perps-sdk/commit/bf8a97dcc6937350da1f62ae8364f32ec96a3252) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix Ondo live candles appending a new bar per WebSocket tick: `OndoWsProvider.handleKline` now emits the bucket-open time (`kline.s`) as the candle time instead of the per-update timestamp (`kline.t`), so consecutive updates update the forming candle in place.

- Updated dependencies [[`128ad0c`](https://github.com/lifinance/perps-sdk/commit/128ad0cf2ea7a862ad5626eb16b2b9aa8750ecc0), [`df52f91`](https://github.com/lifinance/perps-sdk/commit/df52f9175081de8a51b94145a8a7c5337d8b21c6)]:
  - @lifi/perps-types@3.1.0

## 2.1.0

### Minor Changes

- [#260](https://github.com/lifinance/perps-sdk/pull/260) [`09cd2b6`](https://github.com/lifinance/perps-sdk/commit/09cd2b6bbe2061afc1903d3ac622722500f1fd92) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Provider packages can now declare setup actions they complete themselves via `PerpsProviderPlugin.internalSetupActions`. `PerpsClient.checkSetup` drains each such pending step in place — building, signing, and executing it with the provider's own credentials — and omits it from the returned setup list. A descriptor whose `signers` include `USER` is never treated as internal, and a failed internal step never blocks setup: it stays unsatisfied and is retried on a later `checkSetup`. The Ondo `SESSION` signing arm now executes backend-authored request-bearing steps with the stored session token.

## 2.0.0

### Patch Changes

- Updated dependencies [[`5b463da`](https://github.com/lifinance/perps-sdk/commit/5b463da30aeea57d05bc7daa84610a088c9425c0), [`e5df3a5`](https://github.com/lifinance/perps-sdk/commit/e5df3a5b712fa8c1f0ba55e7161318473de1c762)]:
  - @lifi/perps-types@3.0.0
  - @lifi/perps-sdk@4.0.0

## 1.0.2

### Patch Changes

- [#246](https://github.com/lifinance/perps-sdk/pull/246) [`92372e2`](https://github.com/lifinance/perps-sdk/commit/92372e20db4b30c7cb94466979dd56ff5fc73a2b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Polish package READMEs: consistent badge headers and structure, quick-start snippets, and a WebSocket section in the core README.

- [#253](https://github.com/lifinance/perps-sdk/pull/253) [`e43e046`](https://github.com/lifinance/perps-sdk/commit/e43e046b1dfaf0856a49994dcbb5857f187429c7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix the Ondo WS provider staying bound to a previous wallet address: releasing all authenticated channels (or a socket drop) now clears the binding and cycles the connection, so a subsequent subscribe for a different address logs in cleanly.

- Updated dependencies [[`92372e2`](https://github.com/lifinance/perps-sdk/commit/92372e20db4b30c7cb94466979dd56ff5fc73a2b)]:
  - @lifi/perps-types@2.0.1

## 1.0.1

### Patch Changes

- [#244](https://github.com/lifinance/perps-sdk/pull/244) [`b9777c5`](https://github.com/lifinance/perps-sdk/commit/b9777c5326699085a3eaf9227e93b123e059e6aa) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map the Ondo `POST /v1/api_keys` `secretKey` wire field to the stored `apiSecret` domain field at the boundary, and validate the record at write time. The mis-shaped record was previously evicted on read, so `REGISTER_API_KEY` never reported satisfied and HMAC signing used an empty secret.

- [#243](https://github.com/lifinance/perps-sdk/pull/243) [`dd0396e`](https://github.com/lifinance/perps-sdk/commit/dd0396e2b5e714314de9a24b2d477b2777d6c32f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Derive Ondo `termsAccepted` from the `GET /v1/account` terms/privacy versions instead of the SIWE token's `newAccount` flag, so a future venue terms/privacy bump re-stages `ACCEPT_PROVIDER_TERMS`. Removes the now-unused `newAccount` token field and its post-agreement rewrite.

## 1.0.0

### Minor Changes

- [#238](https://github.com/lifinance/perps-sdk/pull/238) [`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Surface Ondo venue-terms acceptance and API-key creation as explicit setup steps.

  - **perps-types**: add `ActionType.ACCEPT_PROVIDER_TERMS` (provider-level venue terms, distinct from the app-level `META_ACCEPT_TERMS`), `SigningMethod.SESSION` (client-only venue REST authorized by a stored provider session token), and `SessionActionStep` — a marker step carrying no request material, so a backend-authored path or body can never be executed with the client's bearer token. `OndoAccountConfig` gains required `termsAccepted` and `apiKeyRegistered` flags. The `ActionResult` failure variant gains an optional structured `errorCode`.
  - **perps-sdk**: new optional plugin hook `onExecuteResults(address, results)`, invoked after every `executeAction` round-trip on both the execute and provider-setup paths, so plugins can react to structured failures.
  - **perps-sdk-provider-ondo**: venue-terms acceptance moves out of the SIWE login (no more implicit `POST /v1/agreement` on first login) and API-key creation out of lazy first-use minting into explicit `SESSION`-signed setup steps executed directly against the venue; the lazy mint remains as a headless fallback. `getAccount` reports `termsAccepted` (from the login token's `newAccount` flag) and `apiKeyRegistered` (local key presence). A stored API key is evicted when an execute result carries `errorCode: Unauthorized`, so the `REGISTER_API_KEY` setup step re-stages instead of every action failing.
  - **perps-sdk-provider-lighter / -hyperliquid**: exhaustive `ActionType` projections extended for the new member (rejected as unsupported).

- [#238](https://github.com/lifinance/perps-sdk/pull/238) [`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Replace Ondo venue-side REST execution with API-key HMAC signing.

  - **perps-types**: remove `RestCallActionStep`, `RestCallSignedActionStep`, and `SigningMethod.AUTH_TOKEN`; add `SigningMethod.HMAC`, `HmacActionStep`, and `HmacSignedActionStep`. The step names its signing mechanism (like `Eip712ActionStep`/`WasmBlobActionStep`), not its transport. The signed step carries a structured `hmac { keyId, timestampMs, signature }` field — there is no `headers` map on the wire, so no venue header names (nor a Bearer JWT / API secret) can ride it. `request.body` is a pre-serialized string that transits verbatim (the exact bytes the HMAC covers).
  - **perps-sdk**: drop the `AUTH_TOKEN` execution detour and the `executeRestCallActions` plugin hook; `HMAC` steps sign then ride the standard `executeAction` path like EIP-712.
  - **perps-sdk-provider-ondo**: remove the venue-side REST execution model; add per-request HMAC-SHA256 signing (`hmacSignRequest`) with a client-held API key minted silently on first trading use, an `OndoApiKeyStore`, and first-login venue-terms acceptance. The JWT and API secret stay userland — only the HMAC key id, timestamp, and signature leave the client, and the backend builds the venue's transport headers at relay time.

### Patch Changes

- Updated dependencies [[`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307), [`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307)]:
  - @lifi/perps-types@2.0.0
  - @lifi/perps-sdk@3.0.0

## 0.1.0

### Minor Changes

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Implement the Ondo `PerpsProviderPlugin`: `ondoProvider()` wires SIWE session login (`signActions` signs the challenge, stores the venue JWT client-side, and attaches it as a `Bearer` header on REST-call steps) and direct-to-venue authenticated reads — account snapshot with gross collateral semantics, positions, orders, fills, and merged funding/liquidation activity with a composite cursor. Logged-out reads degrade to empty pages without touching the venue; a 401 evicts the stored session so `accountExists` reports false. Quotes and fee display use Ondo's public base fee schedule (2 bps maker / 5 bps taker).

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Scaffold the Ondo Perps provider package: `OndoApiClient` (venue HTTP boundary unwrapping Ondo's `GenericResponse` envelope, `Authorization: Bearer` session auth, typed `OndoApiError`/`OndoSessionExpiredError`, retrying GETs but never POSTs), `completeSiweLogin` (signs the SIWE challenge and exchanges it for an Ondo session JWT directly against the venue), and `OndoTokenStore` (persists the JWT per wallet address and environment via a `StorageAdapter`; expired tokens read back as absent).

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Ondo realtime WS provider: `ondoWsProvider()` subscribes to Ondo's WebSocket channels — orderbook (`depthBooksPerps`), trades, klines (with SDK-interval → Ondo-resolution mapping), and market context merged from `markPricesPerps` + `fundingRatesPerps` — plus the JWT-authenticated `ordersPerps`/`fillsPerps`/`positionsPerps` streams. The stored SIWE session JWT is sent as a single `login` op per connection before the first private subscribe (re-sent after reconnects); a missing or expired session surfaces as `OndoSessionExpiredError` instead of hanging. `spotBalances` is rejected — Ondo exposes no spot balances channel.

### Patch Changes

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Snap Ondo order prices and sizes onto the venue's exact tick/lot grid. `formatOrderPrice`/`formatOrderSize` now round against the market's raw increment (via new optional `Market.priceIncrement`/`Market.sizeIncrement` fields) instead of a flat decimal budget, so orders on non-power-of-ten grids (e.g. `0.25`) are no longer rejected on submission.

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Accept the `30m` and `1M` candle intervals in the Ondo WS provider so live subscriptions for the intervals the backend advertises no longer throw and their frames route to the chart.

- Updated dependencies [[`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521), [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521)]:
  - @lifi/perps-types@1.15.0
