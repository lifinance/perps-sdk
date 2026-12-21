# @lifi/perps-sdk-provider-lighter

## 53.2.1

### Patch Changes

- [#887](https://github.com/lifinance/perps-sdk/pull/887) [`d2ad05c`](https://github.com/lifinance/perps-sdk/commit/d2ad05c329dd20077ea03acdf281cd06ce2acd42) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove unused token expiry checks from the Lighter provider. The public API stays the same.

## 53.2.0

### Minor Changes

- [#886](https://github.com/lifinance/perps-sdk/pull/886) [`91f3209`](https://github.com/lifinance/perps-sdk/commit/91f32092941fbff497eabd27f7981b1e5c9d7044) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter returns `MarketSettings.isDefault: true` when the account has no saved setting and `marginMode` and `leverage` hold the market defaults.

### Patch Changes

- Updated dependencies [[`91f3209`](https://github.com/lifinance/perps-sdk/commit/91f32092941fbff497eabd27f7981b1e5c9d7044)]:
  - @lifi/perps-types@33.4.0

## 53.1.1

### Patch Changes

- [#874](https://github.com/lifinance/perps-sdk/pull/874) [`1e60580`](https://github.com/lifinance/perps-sdk/commit/1e60580b0ef965f96f09fe5545c1736ac79c3611) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter and Lighter RH portfolio history includes the first partial bucket in PnL for `24h`, `7d`, and `30d` without `bounds`.
  When available, `points[0]` holds the baseline at or before the range start. `volume` spans that baseline through the last point.

## 53.1.0

### Minor Changes

- [#865](https://github.com/lifinance/perps-sdk/pull/865) [`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read venue fees for each market, use optional builder fee side rules, and show the Lighter builder fee separately from the total fee.

  Extended, Hyperliquid, and Ondo remove the public constants `EXTENDED_BASE_FEE_TIER`, `HYPERLIQUID_FEE_TIER_FALLBACK`, and `ONDO_BASE_FEE_TIER`, respectively. Use `getBaseFeeTier` for the public base tier or `PerpsClient.getFeeTierForMarket` for the market rate for an account.

### Patch Changes

- [#866](https://github.com/lifinance/perps-sdk/pull/866) [`92edba4`](https://github.com/lifinance/perps-sdk/commit/92edba4f0aefdc30e52fc2cb5ec944978b947f39) Thanks [@mmioana](https://github.com/mmioana)! - On an isolated-only market, `getMarketSettings` now reports isolated margin as the default when the account has no stored setting for the market. Before this change, it reported cross margin.

- [#869](https://github.com/lifinance/perps-sdk/pull/869) [`78a00ad`](https://github.com/lifinance/perps-sdk/commit/78a00ad84b10181ad1d35342716278869af16fc5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional validation hook for provider plugins. Lighter and Extended reject mismatched deposits. Hyperliquid rejects mismatched withdrawals and asset sends before the wallet signs.

- Updated dependencies [[`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716)]:
  - @lifi/perps-types@33.2.0

## 53.0.1

### Patch Changes

- [#853](https://github.com/lifinance/perps-sdk/pull/853) [`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007) Thanks [@philippzentner](https://github.com/philippzentner)! - Use TypeScript 7 through TSRS to build the CommonJS, ESM, and declaration files. The package entry points stay the same.

- Updated dependencies [[`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007), [`540d272`](https://github.com/lifinance/perps-sdk/commit/540d272c3a40197aa5d6259140cda57c74353888), [`1414282`](https://github.com/lifinance/perps-sdk/commit/141428228e944b0d73f1acd01fd1a48cce31f23c)]:
  - @lifi/perps-types@33.1.0

## 53.0.0

### Major Changes

- [#839](https://github.com/lifinance/perps-sdk/pull/839) [`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsProviderPlugin` has no `triggerOrders` member. The Hyperliquid, Lighter, Lighter RH, Ondo, and Extended providers do not declare it. Read the TP/SL rules of a provider from `Provider.rules.orders.trigger`, which `getProviders` gives. `LIGHTER_MARKET_SLIPPAGE_PERCENT` stays exported.

### Patch Changes

- [#840](https://github.com/lifinance/perps-sdk/pull/840) [`409c8aa`](https://github.com/lifinance/perps-sdk/commit/409c8aa7d28a33be8db66aa3ed5809217c319a40) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PlaceOrderParams` has no `leverage`, `marginMode`, or `initialMarginFractionBps`. An order does not change the leverage settings of a market. `UpdateLeverageParams` keeps the three fields, and `UPDATE_LEVERAGE` works as before.

  - `@lifi/perps-types`: the `PLACE_ORDER` params have no leverage settings.
  - `@lifi/perps-sdk`: the `placeOrder` params have no `leverage` or `marginMode`.
  - Lighter and Lighter RH add `initialMarginFractionBps` only to an `UPDATE_LEVERAGE` request.

  Action: send `UPDATE_LEVERAGE` through `execute` before `placeOrder` when the order needs a different leverage or margin mode.

- Updated dependencies [[`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9), [`056f465`](https://github.com/lifinance/perps-sdk/commit/056f46502c99461229c54fa7d1a944a55a6d82db), [`409c8aa`](https://github.com/lifinance/perps-sdk/commit/409c8aa7d28a33be8db66aa3ed5809217c319a40)]:
  - @lifi/perps-sdk@39.0.0
  - @lifi/perps-types@33.0.0

## 52.0.0

### Minor Changes

- [#818](https://github.com/lifinance/perps-sdk/pull/818) [`37e734c`](https://github.com/lifinance/perps-sdk/commit/37e734c6c86ea8768b640ef1b143bbb8bfa9da8f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The WebSocket account lookup uses the REST host and the request hold of the Lighter provider registered for the same provider key. When that provider has `getAccountIndex`, the account lookup ignores the `restUrl` option of `lighterWsProvider()`. `LighterPerpsProvider` adds the optional `getAccountIndex` method.

- [#806](https://github.com/lifinance/perps-sdk/pull/806) [`02f114e`](https://github.com/lifinance/perps-sdk/commit/02f114ef3ed4825afffb6331575edb284a0a8807) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `PerpsClient.planDeposit`. It resolves a provider, an address, and a source asset into a `DepositPlan`.

  - A `setupRequired` plan names the venue setup that must complete first.
  - A `ready` plan lists the ordered `refuel`, `fundingSwap`, `lifiSwap`, `rawTransfer`, and `venueDeposit` steps with the data that a runner needs.
  - A `ready` plan sets `createsAccount` when the provider reports no account for the address.
  - The planner uses the LI.FI route that the caller passes, or the recommended route.
  - The planner adds a `refuel` step when the wallet holds less native gas than the available estimate.
  - `planDeposit` throws `InsufficientBalance` when the wallet cannot pay the gas or the refuel beside `source.amount`.

  The Lighter provider declares the approve and deposit gas units of each chain.

  When a `venueDepositPipeline` flow does not declare `gasUnits`, the planner uses only the LI.FI gas suggestion.

  `@lifi/sdk` (`^4.12.1`) is an optional peer dependency of `@lifi/perps-sdk`. Action: install `@lifi/sdk` to call `planDeposit`. Other features do not need it.

- [#804](https://github.com/lifinance/perps-sdk/pull/804) [`8b9b313`](https://github.com/lifinance/perps-sdk/commit/8b9b3137580fd21280ca842a06050c381e34ab2e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter and Lighter RH deposit rows carry `txHash` and `status`. The new `getDepositStatus` read finds a deposit by its L1 transaction hash in the deposit history and gives its status.

- [#824](https://github.com/lifinance/perps-sdk/pull/824) [`79286d9`](https://github.com/lifinance/perps-sdk/commit/79286d9f84f5af1a699c58e29e3c63175956bf60) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each `AccountConfig` arm has a required `pooledCollateral: boolean`. The value is `true` when the account holds spot and perps collateral in one balance.

  - Hyperliquid sets `true` for the `unifiedAccount` and `portfolioMargin` abstraction modes, and `false` for all other modes.
  - Lighter and Lighter RH set `true` for the unified trading mode (`accountTradingMode` `1`), and `false` for all other modes.
  - Ondo and Extended always set `false`.

  Action: code that builds a `HyperliquidAccountConfig`, `LighterAccountConfig`, `OndoAccountConfig`, or `ExtendedAccountConfig` must set `pooledCollateral`.

### Patch Changes

- Updated dependencies [[`02f114e`](https://github.com/lifinance/perps-sdk/commit/02f114ef3ed4825afffb6331575edb284a0a8807), [`a39bf23`](https://github.com/lifinance/perps-sdk/commit/a39bf23b9d1a9ce7fbef237888cedf5a3e9b80a5), [`7e268dd`](https://github.com/lifinance/perps-sdk/commit/7e268dd1d89572896fbc7b7a9dcb521016c4c18a), [`c20bbc9`](https://github.com/lifinance/perps-sdk/commit/c20bbc9a4638b0d3fcf0b79ca0c7a25d12e4dce7), [`155402b`](https://github.com/lifinance/perps-sdk/commit/155402ba719dded18a2ff03d0637f059014b85d8), [`79286d9`](https://github.com/lifinance/perps-sdk/commit/79286d9f84f5af1a699c58e29e3c63175956bf60)]:
  - @lifi/perps-sdk@38.0.0
  - @lifi/perps-types@32.0.0

## 51.0.1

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

## 51.0.0

### Patch Changes

- Updated dependencies [[`f8bcdf3`](https://github.com/lifinance/perps-sdk/commit/f8bcdf39ac656a40ae9fc645c29128e5c21f3b00), [`998b33c`](https://github.com/lifinance/perps-sdk/commit/998b33cb446a304176db9c23e50962e59aacc65f)]:
  - @lifi/perps-types@31.0.0
  - @lifi/perps-sdk@37.0.0

## 50.2.2

### Patch Changes

- [#785](https://github.com/lifinance/perps-sdk/pull/785) [`81f373d`](https://github.com/lifinance/perps-sdk/commit/81f373d59975765283f7f7a0a25fbea11bc99e70) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Keep support for viem `2.57.11` and accept `^2.57.17`, which starts with the fix for Hyperliquid EIP-712 signing.

- Updated dependencies [[`7a1c3f3`](https://github.com/lifinance/perps-sdk/commit/7a1c3f39cc3cc2c7d35b794fcf55a9accf892369), [`a78be88`](https://github.com/lifinance/perps-sdk/commit/a78be8873904a3c1c1f4a222888bc467c0410c4a), [`159c5af`](https://github.com/lifinance/perps-sdk/commit/159c5af283bd31acd1f6586c32d95c776471b9cf)]:
  - @lifi/perps-types@30.6.0

## 50.2.1

### Patch Changes

- [#775](https://github.com/lifinance/perps-sdk/pull/775) [`57239a6`](https://github.com/lifinance/perps-sdk/commit/57239a64e86ad87916f14038fa97191657718bd8) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter WebSocket provider reports an expired or revoked read token (`invalid auth: invalid api token: <channel>`) as `Unauthorized` through `onError`.

- Updated dependencies [[`6c01f07`](https://github.com/lifinance/perps-sdk/commit/6c01f07b0142b6724b8cab5b85fc5c1fce269eb3)]:
  - @lifi/perps-types@30.5.0

## 50.2.0

### Minor Changes

- [#767](https://github.com/lifinance/perps-sdk/pull/767) [`7126499`](https://github.com/lifinance/perps-sdk/commit/7126499044def1ef0d822e05be77aee6f23a865a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `getMarginHealth` to the client and to the Hyperliquid, Lighter, Lighter RH, and Ondo providers. It gives the current cross-margin ratio and the venue liquidation threshold as a `MarginHealth`.

- [#768](https://github.com/lifinance/perps-sdk/pull/768) [`c1e1cf9`](https://github.com/lifinance/perps-sdk/commit/c1e1cf96f5d825c68f18dd8599e67a65a20ac1e7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the opt-in `bounds` to `getPortfolioHistory`: an inclusive `start` and `end` in Unix milliseconds. A bounded read returns the latest valid sample at or before `start` as `PortfolioHistoryResponse.opening`, when the venue has one, and only the samples after `start` through `end` as `points`. `pnl` and `netTransfers` are relative to the first returned sample, and an absent `opening` never means a zero balance. Lighter and Lighter RH read `/api/v1/pnl` from one bucket before `start` through `end`, at the earliest from 0, with `count_back` plus one for the finite ranges. Hyperliquid and Ondo take the opening from the native preset, or from the narrowest wider preset of the same scope that has one. A wider preset the SDK cannot join or read is skipped with a warning. `@lifi/perps-types` adds `PortfolioHistoryBounds`, and `@lifi/perps-sdk` exports `buildPortfolioHistoryWindow`. A request without `bounds` keeps its behavior.

- [#769](https://github.com/lifinance/perps-sdk/pull/769) [`913ecb5`](https://github.com/lifinance/perps-sdk/commit/913ecb509d78fa543b7c6d340a9e6d800f54acfe) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the optional `backend_symbol` field to the `LtToken` type.

### Patch Changes

- Updated dependencies [[`7126499`](https://github.com/lifinance/perps-sdk/commit/7126499044def1ef0d822e05be77aee6f23a865a), [`c1e1cf9`](https://github.com/lifinance/perps-sdk/commit/c1e1cf96f5d825c68f18dd8599e67a65a20ac1e7)]:
  - @lifi/perps-types@30.4.0

## 50.1.1

### Patch Changes

- [#756](https://github.com/lifinance/perps-sdk/pull/756) [`bd61377`](https://github.com/lifinance/perps-sdk/commit/bd613774c3d33f7982f4fafd7303c0b9ff627f69) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `isDecimalStringEqual` and `safeIsDecimalStringEqual` for exact decimal-string equality. The Hyperliquid, Lighter, and Ondo providers use them for their equality checks, and their results do not change.

- [#763](https://github.com/lifinance/perps-sdk/pull/763) [`ae0c64c`](https://github.com/lifinance/perps-sdk/commit/ae0c64cd9911b78a1db090e83366fdd5047496f0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Use `isDecimalStringInteger` for the integer initial margin fraction check in the Lighter ROE calculation. The ROE results do not change.

## 50.1.0

### Minor Changes

- [#747](https://github.com/lifinance/perps-sdk/pull/747) [`a113ae9`](https://github.com/lifinance/perps-sdk/commit/a113ae94d35627995a4d49211e81034cea56844c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Send the exact native Lighter IMF on leverage actions and use it for order margin. `UpdateLeverageParams` and `PlaceOrderParams` accept an optional `initialMarginFractionBps`, the Lighter provider attaches the IMF to each `createAction` leverage request (a present value unchanged, else the half-up encoding of the leverage), `isLeverageEqual` compares a requested native IMF, `calculateOrderAmounts` takes the IMF as its exact margin rate, and `resolveExactLeverage` gives the formula leverage of a `MarketSettings` or `Position`. `resolveActionRequest` receives the caller's params.

### Patch Changes

- Updated dependencies [[`a113ae9`](https://github.com/lifinance/perps-sdk/commit/a113ae94d35627995a4d49211e81034cea56844c)]:
  - @lifi/perps-types@30.2.0

## 50.0.0

### Major Changes

- [#745](https://github.com/lifinance/perps-sdk/pull/745) [`8d1402c`](https://github.com/lifinance/perps-sdk/commit/8d1402c941dd9ca39a890ea3be59594bd57fa05e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Require provider-owned `calculateRoe`, `remarkPosition`, and leverage comparison against complete market settings.

  Replace the removed core SDK exports `isLeverageEqual`, `safeIsLeverageEqual`, and `remarkPosition` with bound-provider methods. The new `remarkPositionValues` export performs provider-independent mark arithmetic and clears stale ROE. `buildPosition` retains explicit `returnOnEquity` but no longer calculates it when absent; use `provider.calculateRoe(position)`.

  Lighter `Position.leverage` changes from a two-decimal calculation/display value to a one-decimal display value. The exact IMF remains in `initialMarginFractionBps`, an integer `DecimalString` measured in basis points. Position ROE uses that IMF rather than rounded leverage. Market settings retain request-compatible `leverage` and add `displayLeverage` and `initialMarginFractionBps`. Hyperliquid and Ondo retain their existing financial results.

  Lighter leverage comparison encodes the requested leverage as an integer IMF and compares it with `initialMarginFractionBps`. It does not impose order-submission precision limits or use rounded order and display leverage. Order-submission validation remains unchanged.

### Patch Changes

- Updated dependencies [[`8d1402c`](https://github.com/lifinance/perps-sdk/commit/8d1402c941dd9ca39a890ea3be59594bd57fa05e)]:
  - @lifi/perps-sdk@36.0.0
  - @lifi/perps-types@30.1.0

## 49.0.0

### Minor Changes

- [#743](https://github.com/lifinance/perps-sdk/pull/743) [`7181eca`](https://github.com/lifinance/perps-sdk/commit/7181eca8a2ef22d3ccb6c7320ec175548ec2d8d3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Require `PerpsProviderPlugin.isLeverageEqual` on every custom provider plugin. Hyperliquid and Ondo compare decimal values exactly. Lighter compares the stored integer IMF and rejects unsupported requested precision and zero IMF values.

### Patch Changes

- Updated dependencies [[`7181eca`](https://github.com/lifinance/perps-sdk/commit/7181eca8a2ef22d3ccb6c7320ec175548ec2d8d3)]:
  - @lifi/perps-sdk@35.0.0

## 48.0.1

### Patch Changes

- [#738](https://github.com/lifinance/perps-sdk/pull/738) [`16284d7`](https://github.com/lifinance/perps-sdk/commit/16284d72daa9051ff34f8cc9cc005a8621654108) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter `positions` WebSocket subscription no longer requires a read token. A missing or rejected token stops only `orderUpdates` and other authenticated channels, and positions continue to update.

## 48.0.0

### Patch Changes

- Updated dependencies [[`44ec4bc`](https://github.com/lifinance/perps-sdk/commit/44ec4bc7846dccda7e21997cd602a40122c4ed1d)]:
  - @lifi/perps-types@30.0.0
  - @lifi/perps-sdk@34.0.0

## 47.3.0

### Minor Changes

- [#725](https://github.com/lifinance/perps-sdk/pull/725) [`d02fc2b`](https://github.com/lifinance/perps-sdk/commit/d02fc2b4a8df2fbdf5f430dec3b6e34fdb3dfcc7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Fill` has three optional fields for a closing fill: `closedSize`, `entryPrice` and `returnOnEquity`. Each provider sets them on `getFills` and on the `fills` stream. Lighter takes `realizedPnl` from the venue `ask_account_pnl` or `bid_account_pnl` when the trade row has it. On the `fills` stream, a frame waits for a maximum of `WS_FRAME_ENRICHMENT_TIMEOUT_MS` for its leverage read, and then emits without `returnOnEquity`. `@lifi/perps-sdk` exports `buildFill`, `calculateFillClosedSize` and `WS_FRAME_ENRICHMENT_TIMEOUT_MS`.

- [#724](https://github.com/lifinance/perps-sdk/pull/724) [`4c7a5b8`](https://github.com/lifinance/perps-sdk/commit/4c7a5b8c10f5b42dbda2243823b06528d45ddaea) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter signer signs a grouped `PLACE_ORDER` step (an entry order with an attached TP/SL) with `_signCreateGroupedOrders`. The package exports the grouped step contract: `LtCreateGroupedOrdersWasmParams`, the `LT_GROUPING_TYPE_*` and `LT_TX_TYPE_CREATE_GROUPED_ORDERS` constants, `isLtGroupedOrderStep`, and `resolveLtTxType`.

- [#731](https://github.com/lifinance/perps-sdk/pull/731) [`37da5c0`](https://github.com/lifinance/perps-sdk/commit/37da5c0b715c5efb538c8fe49af785b64fe56b9b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Accept an int64 decimal string for `base_amount`, `price`, and `trigger_price` in the `LtCreateOrderWasmParams` type.

### Patch Changes

- [#732](https://github.com/lifinance/perps-sdk/pull/732) [`23743d4`](https://github.com/lifinance/perps-sdk/commit/23743d41e3993fd81587290eb5bcbdbc515959d2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Use the decimal helpers in fill classification and rename the Lighter realized PnL helper. Fill results do not change.

- [#722](https://github.com/lifinance/perps-sdk/pull/722) [`52d27cc`](https://github.com/lifinance/perps-sdk/commit/52d27cc08474627bbb7d2b92cf277efed7a6e685) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Report a reconnect replay send that throws `SetupRequired` or `Unauthorized` through the subscription `onError` callback, remove that wire from replay, and keep other accounts and public channels active. `WsProviderBase` exposes the protected `resolveChannelKeys` hook, which the Lighter and Ondo providers override. The Ondo provider cycles the connection on the last private release only when it sent a login on that connection.

- [#730](https://github.com/lifinance/perps-sdk/pull/730) [`282f104`](https://github.com/lifinance/perps-sdk/commit/282f1042ed6b4b104d0d47f261e41b6fb73df7d2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Reject a `LighterApiClient` read with the body-read error when the response body stream fails, for example after an abort. A 2xx read no longer resolves `undefined`, and a non-2xx read no longer reports a non-JSON body.

- Updated dependencies [[`d02fc2b`](https://github.com/lifinance/perps-sdk/commit/d02fc2b4a8df2fbdf5f430dec3b6e34fdb3dfcc7), [`91fb97a`](https://github.com/lifinance/perps-sdk/commit/91fb97a30fddccb609385dd03ac42b55c4ee8f69)]:
  - @lifi/perps-types@29.1.0

## 47.2.0

### Minor Changes

- [#703](https://github.com/lifinance/perps-sdk/pull/703) [`09c13fc`](https://github.com/lifinance/perps-sdk/commit/09c13fcecd74cc9c8692a1129651f35afed0d30a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add optional cumulative net transfer amounts in USD to portfolio history, with account-specific scope and explicit unavailable coverage.

- [#705](https://github.com/lifinance/perps-sdk/pull/705) [`f9594b4`](https://github.com/lifinance/perps-sdk/commit/f9594b40b624442e76d112e33e00d707be108ca2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional subscription-error callback. Report venue authentication rejection without a change to socket status, stop rejected private feeds, and resolve current credentials for explicit subscriptions after recovery. `WsProviderBase` exposes `rejectChannel` and `wireSubs` to subclasses. The Ondo provider waits for the venue login acknowledgement and reports a missing acknowledgement as `TimeoutError`.

### Patch Changes

- Updated dependencies [[`08776f0`](https://github.com/lifinance/perps-sdk/commit/08776f00e6cb485bf7916205c25cd1729e377339), [`09c13fc`](https://github.com/lifinance/perps-sdk/commit/09c13fcecd74cc9c8692a1129651f35afed0d30a), [`0a124cd`](https://github.com/lifinance/perps-sdk/commit/0a124cdd1b3384c1aaf2170c8d8d8844fcfd0eaf), [`d7f06c6`](https://github.com/lifinance/perps-sdk/commit/d7f06c652528b9d5271e281d35780da66c9c583b)]:
  - @lifi/perps-types@29.0.0

## 47.1.0

### Minor Changes

- [#716](https://github.com/lifinance/perps-sdk/pull/716) [`2f41ef6`](https://github.com/lifinance/perps-sdk/commit/2f41ef6d28512c2ac75066bbd96b07e468bcf1db) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LtPerpsOrderBookDetail` declares the `mark_price` and `index_price` decimal strings that Lighter sends on each perps row of `/api/v1/orderBookDetails`.

## 47.0.0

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

## 46.0.0

### Patch Changes

- Updated dependencies [[`1230b65`](https://github.com/lifinance/perps-sdk/commit/1230b6517f9c27b6ce53a195a4d9107aa076f44a)]:
  - @lifi/perps-sdk@32.0.0

## 45.0.0

### Major Changes

- [#686](https://github.com/lifinance/perps-sdk/pull/686) [`13dcf3c`](https://github.com/lifinance/perps-sdk/commit/13dcf3c7cec2aa660d7545b2ae37d6942a417d47) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `MarketContext` has a required `provider` field, because a `marketId` is unique only within one provider. The Hyperliquid, Lighter, and Ondo WS providers set `provider` to the provider key of the instance on each `marketsContext` and `marketContext` emit. The `mapMarketContext` functions of the Hyperliquid and Lighter providers take the provider key as their first argument.

### Patch Changes

- Updated dependencies [[`13dcf3c`](https://github.com/lifinance/perps-sdk/commit/13dcf3c7cec2aa660d7545b2ae37d6942a417d47)]:
  - @lifi/perps-types@27.0.0
  - @lifi/perps-sdk@31.0.0

## 44.0.0

### Major Changes

- [#688](https://github.com/lifinance/perps-sdk/pull/688) [`71ba993`](https://github.com/lifinance/perps-sdk/commit/71ba993b7c25a6c36dacc3e08f92c5371ef288c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `viem` is now a required peer dependency, limited to `>=2.57.11 <2.57.12`. Install `viem@2.57.11` in your app. `viem` 2.57.12 and later reject the Hyperliquid `HyperliquidTransaction:*` EIP-712 type names, so user-signed Hyperliquid actions fail before the wallet signs.

### Patch Changes

- Updated dependencies [[`71ba993`](https://github.com/lifinance/perps-sdk/commit/71ba993b7c25a6c36dacc3e08f92c5371ef288c0)]:
  - @lifi/perps-sdk@30.0.0

## 43.0.0

### Major Changes

- [#684](https://github.com/lifinance/perps-sdk/pull/684) [`59ceada`](https://github.com/lifinance/perps-sdk/commit/59ceada74d3183dff6775838f5d0a4fd482e647e) Thanks [@mmioana](https://github.com/mmioana)! - Add a shared spot category id and an order direction label.

  - `@lifi/perps-types` exports `SPOT_CATEGORY_ID` and the type `OrderSideLabel`.
  - `@lifi/perps-sdk` exports `isSpotCategory(categoryId)` and `orderSideLabel(side, market)`. `orderSideLabel` returns an `OrderSideLabel`: `'Buy'` or `'Sell'` on a spot market, and `'Long'` or `'Short'` on a perp market.
  - The Hyperliquid and Lighter providers use `SPOT_CATEGORY_ID` and `isSpotCategory`.

  Migration: `@lifi/perps-sdk-provider-lighter` does not export `LIGHTER_SPOT_CATEGORY_ID`. Replace `LIGHTER_SPOT_CATEGORY_ID` with `SPOT_CATEGORY_ID` from `@lifi/perps-types`.

### Patch Changes

- Updated dependencies [[`59ceada`](https://github.com/lifinance/perps-sdk/commit/59ceada74d3183dff6775838f5d0a4fd482e647e)]:
  - @lifi/perps-types@26.1.0

## 42.0.1

### Patch Changes

- [#677](https://github.com/lifinance/perps-sdk/pull/677) [`f853207`](https://github.com/lifinance/perps-sdk/commit/f853207cdee772e8b2cc17a8503193d66b30f3d2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - A `deleverage` trade on the Lighter `trades` channel shows its execution price, `usd_amount` divided by `size`, in place of the zero `price` that Lighter sends. `LtWsTrade` declares the `type` and `usd_amount` fields of the venue frame.

## 42.0.0

### Major Changes

- [#672](https://github.com/lifinance/perps-sdk/pull/672) [`f9352a7`](https://github.com/lifinance/perps-sdk/commit/f9352a7ef957a894f732d7c39fee436146326424) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - BREAKING: the `DepositFlow` kind `firstDepositPipeline` is now `venueDepositPipeline`, and the type `DepositFlowFirstDepositPipeline` is now `DepositFlowVenueDepositPipeline`. The name covers a venue `DEPOSIT` pipeline for an address with or without an account. Compare `flow.kind` with `'venueDepositPipeline'`, and import `DepositFlowVenueDepositPipeline`.

### Minor Changes

- [#664](https://github.com/lifinance/perps-sdk/pull/664) [`c762ed9`](https://github.com/lifinance/perps-sdk/commit/c762ed9abbd33c97e24fc56b8c5d99a336d9e6bc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Orders and fills keep venue liquidation data: `RegularOrder.isLiquidation` marks a venue liquidation order, and `Fill.liquidation` gives the `LiquidationMethod` and mark price on the fill of the liquidated account only. Hyperliquid `mapFill` now takes the account address as its third argument.

### Patch Changes

- [#669](https://github.com/lifinance/perps-sdk/pull/669) [`caafb92`](https://github.com/lifinance/perps-sdk/commit/caafb924b3bcbe53bfd2aa92bd10ff5094790748) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - A Lighter `deleverage` fill shows its execution price, `usd_amount` divided by `size`, in place of the zero `price` that Lighter reports. The fill's realized PnL uses this price.

- [#670](https://github.com/lifinance/perps-sdk/pull/670) [`5fd0b78`](https://github.com/lifinance/perps-sdk/commit/5fd0b78228735eb18325fdd59790445dde14548d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - A Lighter `Fill` does not set `type`, because a Lighter trade row does not name the type of the originating order.

- [#666](https://github.com/lifinance/perps-sdk/pull/666) [`5969841`](https://github.com/lifinance/perps-sdk/commit/59698419801029ae242b96b8530cd1a474a2d35a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `lighterDepositFlow` returns `venueDepositPipeline` for an existing Lighter Robinhood account. The venue `DEPOSIT` action then credits the USDG on Robinhood Chain to the account, and a USDG source needs no swap. The `DepositFlowVenueDepositPipeline` TSDoc describes this case.

- [#673](https://github.com/lifinance/perps-sdk/pull/673) [`4b814fa`](https://github.com/lifinance/perps-sdk/commit/4b814fa0207bbdf51d27d04248d0d50027cb7d0b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position.liquidationPrice` is optional. An absent value means that the venue gives no liquidation price. The Lighter provider leaves it absent for a zero or empty `liquidation_price`, and does not give `'0'`.

- Updated dependencies [[`c762ed9`](https://github.com/lifinance/perps-sdk/commit/c762ed9abbd33c97e24fc56b8c5d99a336d9e6bc), [`5dd8643`](https://github.com/lifinance/perps-sdk/commit/5dd8643c3a2298eaa9e7836750b98459df3e633c), [`5969841`](https://github.com/lifinance/perps-sdk/commit/59698419801029ae242b96b8530cd1a474a2d35a), [`7e36201`](https://github.com/lifinance/perps-sdk/commit/7e362012ac6f95297d481cd9b256506bbf68478f), [`f9352a7`](https://github.com/lifinance/perps-sdk/commit/f9352a7ef957a894f732d7c39fee436146326424), [`4b814fa`](https://github.com/lifinance/perps-sdk/commit/4b814fa0207bbdf51d27d04248d0d50027cb7d0b), [`a2d775d`](https://github.com/lifinance/perps-sdk/commit/a2d775ddd25053b26cc8cbb4d9a4148b00d56f41)]:
  - @lifi/perps-types@26.0.0
  - @lifi/perps-sdk@29.0.0

## 41.0.2

### Patch Changes

- [#661](https://github.com/lifinance/perps-sdk/pull/661) [`e49316a`](https://github.com/lifinance/perps-sdk/commit/e49316a5f05ae6456459534c261c32cf5089269c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Update the upstream web-WASM signer with wide market-ID support, callback memory-leak fixes, and verified build provenance. Remove signer globals and version metadata after initialization. Derive cleanup names from the manifest and verify built-package signing and altered-artifact rejection during the package build.

## 41.0.1

### Patch Changes

- [#652](https://github.com/lifinance/perps-sdk/pull/652) [`beb8cb9`](https://github.com/lifinance/perps-sdk/commit/beb8cb977dd07d8ae968176e7d3166acbc82387c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Order.statusReason` gives a short display text for a cancelled or rejected order, not the raw venue code.

- Updated dependencies [[`beb8cb9`](https://github.com/lifinance/perps-sdk/commit/beb8cb977dd07d8ae968176e7d3166acbc82387c)]:
  - @lifi/perps-types@25.0.1

## 41.0.0

### Minor Changes

- [#650](https://github.com/lifinance/perps-sdk/pull/650) [`56d5805`](https://github.com/lifinance/perps-sdk/commit/56d5805658edbf666c941160b749a78f6d8d622e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter providers set `triggerOrders`: a modify cannot change the order type, and the market TP/SL slippage input goes from 1% to 10% in steps of 0.01%, with a default of 1%. `LIGHTER_MARKET_SLIPPAGE_PERCENT` holds these values. Order reads set `limitPrice` from the venue `price` on all four trigger types.

### Patch Changes

- Updated dependencies [[`56d5805`](https://github.com/lifinance/perps-sdk/commit/56d5805658edbf666c941160b749a78f6d8d622e)]:
  - @lifi/perps-types@25.0.0
  - @lifi/perps-sdk@28.0.0

## 40.2.0

### Minor Changes

- [#644](https://github.com/lifinance/perps-sdk/pull/644) [`67990dd`](https://github.com/lifinance/perps-sdk/commit/67990dd7b6e2cea22c3d9c3a3c8a66db02cfecb1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Export the Lighter tx-type constants (`LT_TX_TYPE_*`) and `LT_TX_TYPE_BY_ACTION`, the read-only map from `ActionType` to the tx type that the Lighter signer emits.

### Patch Changes

- [#645](https://github.com/lifinance/perps-sdk/pull/645) [`baf55f5`](https://github.com/lifinance/perps-sdk/commit/baf55f5814628294c6a132cf24bf773130b99378) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter account read and the pre-sign tier check retry `/api/v1/accountLimits` one time with the standard token when Lighter rejects the read-only token.

## 40.1.0

### Minor Changes

- [#636](https://github.com/lifinance/perps-sdk/pull/636) [`8224374`](https://github.com/lifinance/perps-sdk/commit/8224374313878a1daae4d1cc4040786d0d068975) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Stream Lighter and Lighter-rh candles over the WebSocket `candle` channel; `lighterWsProvider()` now reports `streamsCandles: true`.

## 40.0.0

### Major Changes

- [#627](https://github.com/lifinance/perps-sdk/pull/627) [`9c62621`](https://github.com/lifinance/perps-sdk/commit/9c6262198924c1f246ae4be9e0a530ea6713f458) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `ActionResult` is one flat type. Remove the `refused` field. A `Failed` result means the venue refused the action. Add `isSubmittedOrAccepted` and `CHECK_ACCOUNT_BEFORE_RETRY_TEXT`. Every `Indeterminate` error ends with that advice.

### Patch Changes

- Updated dependencies [[`9c62621`](https://github.com/lifinance/perps-sdk/commit/9c6262198924c1f246ae4be9e0a530ea6713f458)]:
  - @lifi/perps-types@24.0.0
  - @lifi/perps-sdk@27.0.0

## 39.0.0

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

- [#626](https://github.com/lifinance/perps-sdk/pull/626) [`54937c9`](https://github.com/lifinance/perps-sdk/commit/54937c9e819b5404e2b65d21280e4f9e178b0ad1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Preserve execution evidence across failures after actions have reached the venue.

  - Lighter token-auth mutations report HTTP 5xx and responses without a valid integer result code as indeterminate, without recording a refusal, settling referral state, or retrying the write.
  - EVM progress-callback failures retain the current transaction hash and submitted or accepted status alongside earlier confirmed legs.
  - SDK explorer-link and post-signing setup-resolution failures retain known execution results. `PerpsExecutionError` preserves the originating provider's `tool` attribution.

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

## 38.1.0

### Minor Changes

- [#621](https://github.com/lifinance/perps-sdk/pull/621) [`c795c0c`](https://github.com/lifinance/perps-sdk/commit/c795c0c658c0cdac6547112fd5650ec8c413db8a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `LT_ORDER_TYPE_TWAP_SUB` (`7`), the Lighter wire value of a TWAP slice order.

## 38.0.0

### Major Changes

- [#617](https://github.com/lifinance/perps-sdk/pull/617) [`47b7357`](https://github.com/lifinance/perps-sdk/commit/47b7357b3f963d72bbf87ef1c96660f9f1d071b9) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter signer now uses the lighter-go `web-wasm/` build. Cancel and modify orders sign an `order_index` above 2^53 exactly: `order_index` accepts an int64 decimal string or a safe-integer number.

  Breaking changes:

  - `LighterWasmExports` now types the `web-wasm/` exports. Each export returns a result or an `{ error }` object, or a Promise of one.
  - The `tokenLifetimeSeconds` option of `createLighterProvider` is removed. The WASM signer sets the standard token deadline to one hour.
  - A modify order no longer signs the integrator fee fields, because the `web-wasm/` modify export does not accept them.
  - The `wasm/lighter-signer.wasm` asset is approximately 7.5 MB. On start, the Go runtime writes one "Webassembly Started" line to the console.

## 37.0.1

### Patch Changes

- [#613](https://github.com/lifinance/perps-sdk/pull/613) [`f5576df`](https://github.com/lifinance/perps-sdk/commit/f5576df01db43bac2a8d774751e4a6cd888d225a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter and Lighter Robinhood funding rates are now decimal fractions, as the `FundingInfo.rate` and `FundingActivity.fundingRate` contracts say. Before, the provider passed the venue percent value through, so funding showed 100 times too high.

- [#616](https://github.com/lifinance/perps-sdk/pull/616) [`f336ff4`](https://github.com/lifinance/perps-sdk/commit/f336ff45ac67c4acac7847ec37f5e0c511478667) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read Lighter order, client order and trade ids from the exact string fields, so ids above 2^53 no longer round in `Order.orderId`, `Order.clientOrderId`, `Fill.id`, `Fill.orderId` and the `getOrder` lookup.

## 37.0.0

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

## 36.0.0

### Major Changes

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

- [#600](https://github.com/lifinance/perps-sdk/pull/600) [`dba4b08`](https://github.com/lifinance/perps-sdk/commit/dba4b0834f326ed23cb7333b8adc440bdd8c400c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `classifyFillFromPosition` takes `side` as an `OrderSide` in place of the Hyperliquid wire letter `'B'` / `'A'`. `classifyFillFromPosition` and `classifyFill` compare with exact decimal arithmetic. On a malformed decimal string they give the new `FillClassification.BUY` or `FillClassification.SELL` and do not throw, so one malformed venue fill still maps and the other fills are not lost.

- [#603](https://github.com/lifinance/perps-sdk/pull/603) [`4fa39e6`](https://github.com/lifinance/perps-sdk/commit/4fa39e6d0e419d046af83b2726c1b357738b1ab7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `isDecimalStringZero(value)`, an exact zero check on a venue decimal string that gives `false`, and never throws, when the value is malformed.

  The fill mappers fail open on a malformed venue decimal. Lighter `mapFill` leaves out `realizedPnl` or `fee` when one of their inputs is malformed. Ondo `mapFill` leaves out `fee` when `fee` or `feeRebate` is malformed, and gives `FillClassification.BUY` or `SELL` when the fill has no `direction`. One bad row no longer hides the whole fills list.

  The open-position checks use an exact zero check. Hyperliquid `isOpenAssetPosition`, and the new Lighter and Ondo `isOpenPosition`, drop a row only when its size is a decimal string equal to zero, in both the REST and the WebSocket paths.

- [#606](https://github.com/lifinance/perps-sdk/pull/606) [`7ace90d`](https://github.com/lifinance/perps-sdk/commit/7ace90dfc843a6215f0237e2308c750928f101fa) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter WebSocket order book keeps each side in price order across deltas, so it no longer sorts both full sides on every order-book update.

- Updated dependencies [[`6eac2b9`](https://github.com/lifinance/perps-sdk/commit/6eac2b966e0b8b46310a269c6c70171c175fdd9c), [`f9a708b`](https://github.com/lifinance/perps-sdk/commit/f9a708b66aca1e4de7871861a780589105a48a1e), [`dba4b08`](https://github.com/lifinance/perps-sdk/commit/dba4b0834f326ed23cb7333b8adc440bdd8c400c), [`bc9d3c9`](https://github.com/lifinance/perps-sdk/commit/bc9d3c90a3b18d504ddac0378f7e83af358bac5b), [`e1b82a0`](https://github.com/lifinance/perps-sdk/commit/e1b82a00bc325ff8e060b2c35d42f812e9dd759d), [`6f84de1`](https://github.com/lifinance/perps-sdk/commit/6f84de11669eebf6ed637cdfd7fbbc871e4d6c33), [`4fa39e6`](https://github.com/lifinance/perps-sdk/commit/4fa39e6d0e419d046af83b2726c1b357738b1ab7), [`3a2890c`](https://github.com/lifinance/perps-sdk/commit/3a2890cf5917e5817d3a6a21550260ca09237af8), [`5ffc225`](https://github.com/lifinance/perps-sdk/commit/5ffc225eb82896ed54b4cae49d4caa4b1175a1d4)]:
  - @lifi/perps-sdk@24.0.0
  - @lifi/perps-types@21.0.0

## 35.1.0

### Minor Changes

- [#589](https://github.com/lifinance/perps-sdk/pull/589) [`a950fd6`](https://github.com/lifinance/perps-sdk/commit/a950fd63c2ca8394160fed86a5ecc228435ef894) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `Provider.leveragePrecision` and the Lighter `LIGHTER_LEVERAGE_PRECISION` constant (2). Lighter `getMarketSettings`, `Position.leverage` and `Fill.leverage` now round the read-back leverage half-up to 2 decimal places, so a 3x setting reads back as `3`, not `3.0003`.

### Patch Changes

- [#585](https://github.com/lifinance/perps-sdk/pull/585) [`1e978ff`](https://github.com/lifinance/perps-sdk/commit/1e978ff2191b36ae1f1c6a6c056d032a7160dc20) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Export `validateDecimalString` from `@lifi/perps-sdk`. The Hyperliquid and Lighter `positionRemovableMargin` now reject exponent strings in `Position` decimal fields with a `ValidationError`.

- Updated dependencies [[`a950fd6`](https://github.com/lifinance/perps-sdk/commit/a950fd63c2ca8394160fed86a5ecc228435ef894)]:
  - @lifi/perps-types@20.2.0

## 35.0.0

### Major Changes

- [#580](https://github.com/lifinance/perps-sdk/pull/580) [`e41117d`](https://github.com/lifinance/perps-sdk/commit/e41117dd078c638e66f652abd689e80ac4f8a6d7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter unified accounts now report the settlement asset (USDC on mainnet, USDG on the Robinhood deployment) as one `spot` balance row. Its `units` is the spot-route `balance` plus the perps-route `margin_balance`, and its `transferable` is the free spot route plus the perps route up to `available_balance`, floored at 0 and capped at `units`. In unified mode, `collateralBalances` has no settlement-asset row. Simple accounts keep the two separate rows.

  `LighterAccountConfig` gains the required `collateralSpotBalance`, the spot-route `balance` of the collateral asset. The Lighter `getAccountSummary` adds it to `totalAssetValue` and skips every settlement row, so `portfolioValue` and `availableMargin` keep the same figures for both modes.

  A Lighter `SEND_ASSET` (perps↔spot transfer on the same account) for a unified account now fails before it signs with the new `PerpsErrorCode.PooledCategoryTransfer` (2027).

- [#590](https://github.com/lifinance/perps-sdk/pull/590) [`8f9ca62`](https://github.com/lifinance/perps-sdk/commit/8f9ca62b69d016a6eb636a2db0995872b39d2793) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsClient.getAccount`, `getMarketSettings`, `accountExists`, `getDepositFlow` and `getWithdrawFlow` accept an optional `SDKRequestOptions` argument and send it to the provider plugin read.

  BREAKING: `SDKRequestOptions.lighterAuthToken` is removed. `SDKRequestOptions` has only `signal`.

  BREAKING: the `authToken` option of `lighterProvider` and `lighterRhProvider` is removed. The Lighter provider resolves the auth token only from the API key and the read-only token in the storage adapter, and throws `SetupRequired` when the storage adapter gives no token.

### Patch Changes

- Updated dependencies [[`e41117d`](https://github.com/lifinance/perps-sdk/commit/e41117dd078c638e66f652abd689e80ac4f8a6d7), [`20090d7`](https://github.com/lifinance/perps-sdk/commit/20090d7da5be790606ecae83e3ed73f63b8deacb), [`8f9ca62`](https://github.com/lifinance/perps-sdk/commit/8f9ca62b69d016a6eb636a2db0995872b39d2793)]:
  - @lifi/perps-types@20.1.0
  - @lifi/perps-sdk@23.0.0

## 34.0.0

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

## 33.0.0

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

## 32.0.0

### Major Changes

- [#567](https://github.com/lifinance/perps-sdk/pull/567) [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Rename the plugin order-entry methods to match the `@lifi/perps-sdk` contract: `formatOrderSize` → `snapOrderSize(DecimalString)` and `formatOrderPrice` → `snapOrderPrice(DecimalString)`. Each one takes and gives a decimal string, so a 17-significant-digit size survives the call. The Hyperliquid package renames its exported `formatOrderSize(size, szDecimals)` and `formatOrderPrice(price, szDecimals, market)` helpers the same way. The grid rules are unchanged: sizes truncate toward zero onto the lot grid, prices round half-up onto the tick grid. The core SDK deletes `sizeFromMargin`, `marginFromSize`, `sizeFromNotional` and `marginFromNotional` in the same release.

### Minor Changes

- [#569](https://github.com/lifinance/perps-sdk/pull/569) [`6c60405`](https://github.com/lifinance/perps-sdk/commit/6c604057c0892d5b0d007b299e0692f25d3339a6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Set `max` on every `getWithdrawableBalances` row with the shared `calculateWithdrawMax`, and clamp every `Balance.transferable` with the shared `calculateTransferable` instead of a local `minOf(maxOf(...))` copy. The Hyperliquid `spotBalances` WebSocket frame now sets `transferable` on every row, so the live feed carries the figure the REST snapshot carries. Hyperliquid spot balances now spell their unit price and USD value in plain decimal notation, so a mark below `1e-6` no longer reaches a consumer as `5e-7`; Lighter market contexts do the same for `priceChange24h` and `volume24h`, and a Lighter market that publishes no daily figure now omits the field instead of dropping the whole all-markets frame.

### Patch Changes

- [#565](https://github.com/lifinance/perps-sdk/pull/565) [`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Import the renamed `@lifi/perps-sdk` helpers (`parseDecimal`, `decimalToBaseUnits`, `estimateLiquidationPrice`). Behaviour is unchanged.

- Updated dependencies [[`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a), [`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a), [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2), [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2), [`13d3ae4`](https://github.com/lifinance/perps-sdk/commit/13d3ae446d9e12897af1c9887c0cd8d700ddb628), [`6c60405`](https://github.com/lifinance/perps-sdk/commit/6c604057c0892d5b0d007b299e0692f25d3339a6), [`9e80782`](https://github.com/lifinance/perps-sdk/commit/9e807824275b2811c425f048fb348210cf0c4e17)]:
  - @lifi/perps-types@19.0.0
  - @lifi/perps-sdk@21.0.0

## 31.0.1

### Patch Changes

- [#554](https://github.com/lifinance/perps-sdk/pull/554) [`c1ca6d7`](https://github.com/lifinance/perps-sdk/commit/c1ca6d7412cd907bfa31f8239af9179b16b9205f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Include marked non-settlement margin-route holdings in Lighter account summaries, WebSocket balance and price updates, and the current portfolio-history anchor without counting settlement equity twice.

- [#552](https://github.com/lifinance/perps-sdk/pull/552) [`7a08b16`](https://github.com/lifinance/perps-sdk/commit/7a08b167ee40a7abc73b10bf2358f9e523248cc3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Preserve signed cross free collateral when calculating per-market trading capacity so undercollateralized accounts do not overstate capacity after closing a position. Account summary available margin remains nonnegative.

## 31.0.0

### Major Changes

- [#532](https://github.com/lifinance/perps-sdk/pull/532) [`51569ec`](https://github.com/lifinance/perps-sdk/commit/51569ec83540929242deb8e8dececa212fe21936) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `lighterWithdrawableBalances` now takes the account and the settlement asset index, and caps the settlement asset's `perps` row at the account `available_balance`, so the withdrawable amount no longer includes margin that open positions use.

- [#545](https://github.com/lifinance/perps-sdk/pull/545) [`35ca0b4`](https://github.com/lifinance/perps-sdk/commit/35ca0b43419eeb95d2a66c55598717027ead6cdc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getMarketSettings` is now a required provider method and `PerpsClient.getMarketSettings` returns `Promise<MarketSettings>`: it resolves the venue leverage and margin mode for a perps market (Lighter falls back to the market default initial margin fraction with cross margin, Ondo reads its leverage endpoint) and throws a `PerpsError` for a spot market, a failed read, or a response with no usable value.

  Migration: a custom `PerpsProviderPlugin` must implement `getMarketSettings` and resolve a `MarketSettings` or throw a `PerpsError`. A caller that branched on an `undefined` result must catch the `PerpsError` instead.

### Minor Changes

- [#534](https://github.com/lifinance/perps-sdk/pull/534) [`ace0308`](https://github.com/lifinance/perps-sdk/commit/ace030844871ab1c89cd228701852516278a8637) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `availableMargin` is now the cross free collateral (`cross_asset_value` minus `cross_initial_margin_requirement`, floored at 0) instead of the withdrawable `available_balance`, and `LighterAccountConfig` carries the new `crossAssetValue` and `crossInitialMarginRequirement` fields.

- [#546](https://github.com/lifinance/perps-sdk/pull/546) [`29c8698`](https://github.com/lifinance/perps-sdk/commit/29c8698b12e7d38e80cd8b1d8c97fab16cac5374) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Spot rows from `getAccount` now carry `transferable`: the part of `units` that the venue releases from that category. Hyperliquid sets it to `total` minus `hold`, and Lighter sets it to `balance` minus `locked_balance`, clamped to `[0, units]`. The `Balance.transferable` doc states that every collateral row and every spot row carries it.

### Patch Changes

- [#538](https://github.com/lifinance/perps-sdk/pull/538) [`45efeb5`](https://github.com/lifinance/perps-sdk/commit/45efeb5b397512fd7857684e0049779ead496239) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter WebSocket `accountSummary` stream now includes the spot-route holdings in `portfolioValue`, so the streamed value equals the REST `getAccountSummary` value. The stream also subscribes `account_all/{account_index}` and the spot-mark channels, and the first emit waits for the first `account_all` snapshot.

- [#539](https://github.com/lifinance/perps-sdk/pull/539) [`95a732d`](https://github.com/lifinance/perps-sdk/commit/95a732d69a1f9ca0d2f85bc9b6ae8f85abcae50b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The last Lighter `getPortfolioHistory` point now equals `getAccountSummary` `portfolioValue`, so spot-route balances count in the history anchor. Each `getPortfolioHistory` call now reads the account through `getAccount`, which adds the LI.FI markets context read and, when the SDK holds a registered API key, the Lighter `/api/v1/apikeys` and `/api/v1/accountLimits` reads; a failure of any of these reads rejects the history call.

- [#540](https://github.com/lifinance/perps-sdk/pull/540) [`63be278`](https://github.com/lifinance/perps-sdk/commit/63be278a49823adf16df2ba6aee5f15e6e1ff385) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `createPerpsClient` and `PerpsClient` no longer accept the `disableVersionCheck` option or the keyed `providers` config, because no code read them. The `ProviderConfigs`, `ProviderConfig` and `HyperliquidConfig` exports are removed, `PerpsConfig.providers` and `PerpsClientOptions.providers` accept only a `PerpsProviderPlugin[]`, and `PerpsBaseConfig` no longer carries `providers` or `disableVersionCheck`. `WsProviderFactoryParams.markets` is removed; a custom WebSocket factory receives only `provider`, `wsUrl` and `client`. Migrate by passing `providers: [hyperliquidProvider(), ...]`. Every provider package also releases a major, because this major takes `@lifi/perps-sdk` out of their `^19` peer range.

- [#525](https://github.com/lifinance/perps-sdk/pull/525) [`7ba28cb`](https://github.com/lifinance/perps-sdk/commit/7ba28cbaf0cea2afe5f55c14463f3f84ff46a189) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getPositions` and `getWithdrawableBalances` return an empty result for a wallet that has no Lighter account, instead of an `AccountNotFound` error.

- [#526](https://github.com/lifinance/perps-sdk/pull/526) [`1c977fc`](https://github.com/lifinance/perps-sdk/commit/1c977fc51327b55d34bdd9e4373cf37185f67168) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter account reads now reject with a `ThirdPartyError` `PerpsError` that holds the HTTP status when `/api/v1/account` returns a non-2xx response with a non-JSON body, and no longer throw a `TypeError`.

- [#527](https://github.com/lifinance/perps-sdk/pull/527) [`4882167`](https://github.com/lifinance/perps-sdk/commit/4882167d8632c48f995e419c4d0e0daecf93d9b8) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter checked REST reads now reject with a `ThirdPartyError` `PerpsError` that holds the HTTP status when a non-2xx response has a non-JSON body, and no longer throw a `TypeError`.

- [#542](https://github.com/lifinance/perps-sdk/pull/542) [`a4eeef7`](https://github.com/lifinance/perps-sdk/commit/a4eeef7643de02d35a27df74d7a2b336f5238ebf) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `@lifi/perps-sdk` now exports the `minOf` and `maxOf` Big helpers. The Lighter, Hyperliquid and Ondo providers now share them, with no change in behaviour.

- [#545](https://github.com/lifinance/perps-sdk/pull/545) [`08db4f7`](https://github.com/lifinance/perps-sdk/commit/08db4f71b6d9034f679f83a4003defd142dea33d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getMarketSettings` reads the Lighter default leverage from the backend market `defaultLeverage` and no longer calls `/api/v1/orderBookDetails`. This replaces the initial margin fraction fallback. The backend market list must carry a positive `defaultLeverage` for every Lighter perps market; otherwise `getMarketSettings` throws a `PerpsError` with code `SDKError`.

- [#547](https://github.com/lifinance/perps-sdk/pull/547) [`7f1e668`](https://github.com/lifinance/perps-sdk/commit/7f1e6680029881d0b3b80ea3e02ab63b6d708305) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter WS `accountSummary` subscription reads the spot balances from the `account_all_assets` channel when an auth token resolves for the address, and keeps the public `account_all` channel otherwise. A resolver that throws counts as no token.

- [#548](https://github.com/lifinance/perps-sdk/pull/548) [`91a6941`](https://github.com/lifinance/perps-sdk/commit/91a694130e9068e68cd87a4feef04fce7ea16b0a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `getAccount` labels and prices spot balances with `LIGHTER_SPOT_CATEGORY_ID`, the same spot category id that the WebSocket `accountSummary` and the other Lighter call sites use.

- [#549](https://github.com/lifinance/perps-sdk/pull/549) [`b2e1c10`](https://github.com/lifinance/perps-sdk/commit/b2e1c10c982e5731da203b290285ccbe75033b02) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `getPortfolioHistory` now unwinds spot-route transfers (`spot_inflow` / `spot_outflow`), so an internal perps-to-spot transfer no longer moves earlier account values.

- Updated dependencies [[`ace0308`](https://github.com/lifinance/perps-sdk/commit/ace030844871ab1c89cd228701852516278a8637), [`42dbc80`](https://github.com/lifinance/perps-sdk/commit/42dbc80292469bf453ca2b1dd24dc29ec8a8fe63), [`63be278`](https://github.com/lifinance/perps-sdk/commit/63be278a49823adf16df2ba6aee5f15e6e1ff385), [`35ca0b4`](https://github.com/lifinance/perps-sdk/commit/35ca0b43419eeb95d2a66c55598717027ead6cdc), [`22fa5b2`](https://github.com/lifinance/perps-sdk/commit/22fa5b2558329e8c725227babf6caf9ca43ed61a), [`a4eeef7`](https://github.com/lifinance/perps-sdk/commit/a4eeef7643de02d35a27df74d7a2b336f5238ebf), [`2f61644`](https://github.com/lifinance/perps-sdk/commit/2f6164454c36a8047411f5059b8a5f9ae7cdbce7), [`f3fb167`](https://github.com/lifinance/perps-sdk/commit/f3fb1676abc3afef26ace439c56a95064f927e21), [`29c8698`](https://github.com/lifinance/perps-sdk/commit/29c8698b12e7d38e80cd8b1d8c97fab16cac5374)]:
  - @lifi/perps-types@18.0.0
  - @lifi/perps-sdk@20.0.0

## 30.0.1

### Patch Changes

- [#522](https://github.com/lifinance/perps-sdk/pull/522) [`5145809`](https://github.com/lifinance/perps-sdk/commit/5145809dadb1d627201387d7e8411476ae155d12) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix Lighter portfolio history by deriving window changes from cumulative PnL snapshots, normalizing timestamps to milliseconds, and using a supported hourly resolution for the seven-day range.

## 30.0.0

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

- [#517](https://github.com/lifinance/perps-sdk/pull/517) [`7a2f9b1`](https://github.com/lifinance/perps-sdk/commit/7a2f9b1d1debafaaa9330eed23897dcf4d6ae6ac) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - - `@lifi/perps-sdk`: `SetupChecklistItem.currentValue: string | null` is new. For a choice step it is the account's current value as the venue names it, even when no option binds that value, for example `standard` or `dexAbstraction`. It is `null` when the venue reports no value, and always `null` for a non-choice step.
  - `@lifi/perps-sdk-provider-lighter`: the `ACCOUNT_TYPE` projection now carries the raw tier name that `/accountLimits` reports, even when no option binds it. A tier no option binds still reads unsatisfied.
- Updated dependencies [[`05d22e5`](https://github.com/lifinance/perps-sdk/commit/05d22e53ba60434b6bd8b3e0de9642db9b8ddf80), [`912e402`](https://github.com/lifinance/perps-sdk/commit/912e40278666a58c5652c20db7f4a56c876968af), [`25084e4`](https://github.com/lifinance/perps-sdk/commit/25084e400328e7b30a3a58db1b1267e74eb4d891), [`7a2f9b1`](https://github.com/lifinance/perps-sdk/commit/7a2f9b1d1debafaaa9330eed23897dcf4d6ae6ac), [`fd0eb69`](https://github.com/lifinance/perps-sdk/commit/fd0eb6994662b037a9cde06a7d8944c33201be29), [`126d85a`](https://github.com/lifinance/perps-sdk/commit/126d85a8f8a580607be61cfd6f3f65d1720b9f06)]:
  - @lifi/perps-types@17.0.0
  - @lifi/perps-sdk@19.0.0

## 29.1.1

### Patch Changes

- [#514](https://github.com/lifinance/perps-sdk/pull/514) [`c69c4cc`](https://github.com/lifinance/perps-sdk/commit/c69c4cc15a5fa3212b640a15c4a21aaf8a04e989) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Ondo withdrawal flow. `ActionType.ADD_WITHDRAWAL_ADDRESS` adds the login address to the Ondo address book. `PerpsClient.getWithdrawFlow` returns the withdrawal destination or the setup actions that must come first. `WithdrawalParams` gets an optional `accountId`, which the Ondo plugin supplies. The Ondo error classifier maps the address book error codes. The Hyperliquid and Lighter account-config mappers reject the new action type on setup and options. A consumer that reads `ActionType` exhaustively must handle the new member.

- Updated dependencies [[`c69c4cc`](https://github.com/lifinance/perps-sdk/commit/c69c4cc15a5fa3212b640a15c4a21aaf8a04e989)]:
  - @lifi/perps-types@16.2.0

## 29.1.0

### Minor Changes

- [#512](https://github.com/lifinance/perps-sdk/pull/512) [`af14546`](https://github.com/lifinance/perps-sdk/commit/af14546383ec13201db9c5899fcc1719a16ab75f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `transferable` field to `Balance`, set on each perps-category collateral row: the amount the venue releases from that category in a category transfer. Hyperliquid reads it per sub-dex from `clearinghouseState.withdrawable`, Lighter from `available_balance` on the settlement-asset row (`0` on every other asset's row, since a category transfer moves only the settlement asset), and Ondo from `withdrawableMargin`. The value is always from `0` to the row's `units`.

### Patch Changes

- [#511](https://github.com/lifinance/perps-sdk/pull/511) [`1293239`](https://github.com/lifinance/perps-sdk/commit/1293239e7d55eb6a5463002fc28a108c7403681a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter `getAccount` perps `collateralBalances` rows now report the perps-route holding: one row for each asset with a `margin_balance` above zero, priced like the spot rows. An account whose open positions use all the free margin now shows its collateral. Previously the single row carried `available_balance` (free margin). A row can now be larger than the free margin, and a non-settlement row carries the asset-registry descriptor (`id` is the venue `asset_id`). For buying power, or a transfer or withdraw maximum, read `AccountSummary.availableMargin`.

- Updated dependencies [[`1c0cd4a`](https://github.com/lifinance/perps-sdk/commit/1c0cd4abb7755c07a0e485ffa86eaafc551ea4c7), [`af14546`](https://github.com/lifinance/perps-sdk/commit/af14546383ec13201db9c5899fcc1719a16ab75f)]:
  - @lifi/perps-types@16.1.0

## 29.0.0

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

### Minor Changes

- [#508](https://github.com/lifinance/perps-sdk/pull/508) [`262232a`](https://github.com/lifinance/perps-sdk/commit/262232a2a1f040593ad024aa4af1e1de8829c279) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter provider now answers `getAvailableToTrade` for each perps market, so the client no longer falls back to the account summary for these markets. The side that adds to an open position gets `availableMargin`. The side that reduces or flips the position gets the initial margin requirement of the position, plus `availableMargin` and the margin that the close releases, floored at 0. Spot markets resolve `undefined`, and the client keeps its fallback for them. The figure is REST only: `LighterWsProvider` still rejects the `availableToTrade` channel.

  `getAccountSummary` now accepts an account from the Robinhood-chain deployment (`lighter-rh`), so `getAccountSummary` and `getAvailableToTrade` work on `lighterRhProvider()`.

### Patch Changes

- [#509](https://github.com/lifinance/perps-sdk/pull/509) [`528fea0`](https://github.com/lifinance/perps-sdk/commit/528fea0067e366bbae761d7ce7f63661ee0b91ed) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter `getAccount` now sums `marginUsed` and `unrealizedPnl` as exact decimals, so the account totals show no float drift. A position whose `marginUsed` or `unrealizedPnl` is not a decimal now makes `getAccount` reject with a `PerpsError` (`SDKError`) that names the field, in place of a `'NaN'` total. The WebSocket `accountSummary` channel now renders its four values as plain decimals, never in exponent notation.

- Updated dependencies [[`36a9b5e`](https://github.com/lifinance/perps-sdk/commit/36a9b5ecfadfea49e52728d001b84b2ae0fa4ba8)]:
  - @lifi/perps-sdk@18.0.0

## 28.0.0

### Major Changes

- [#502](https://github.com/lifinance/perps-sdk/pull/502) [`f6e392f`](https://github.com/lifinance/perps-sdk/commit/f6e392fd207ce3a9bc5e7f3f9410f7704dcbd7c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each provider now calculates its own removable isolated margin through `positionRemovableMargin(position)`, read through `PerpsClient.getPositionRemovableMargin(position)`. It returns `undefined` for a position with no individual margin adjustment and `'0'` for a position that accepts no margin removal. Hyperliquid returns `marginUsed − max(initialMarginRequirement, 0.1 × size × markPrice)` and no longer counts the unrealized PnL twice. Lighter returns `marginUsed + unrealizedPnl − initialMarginRequirement`. Ondo returns `undefined`. The shared `removableIsolatedMargin` helper, its `RemovableIsolatedMarginParams` type, the provider `positionMarginConstraints` exports, `PerpsClient.getPositionMarginConstraints`, and the `PositionMarginConstraints` type are removed. `Position.marginUsed` is the venue figure of each provider, and its unrealized-PnL treatment differs by venue.

### Patch Changes

- [#499](https://github.com/lifinance/perps-sdk/pull/499) [`5c7e2c5`](https://github.com/lifinance/perps-sdk/commit/5c7e2c501cd4a2cc58455cea6564afb8e1ae1b97) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map an Ondo `pending` order to `PENDING` instead of failing the order read, and map a resting Lighter `pending` trigger order to `OPEN`.

- [#504](https://github.com/lifinance/perps-sdk/pull/504) [`383e96c`](https://github.com/lifinance/perps-sdk/commit/383e96cc2038095160e2f1b6542c8655dff48ed7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `getAccount` spot balance rows now carry a `price` and a USD value from the spot market's mark price, and `getAccountSummary` adds every spot row, the settlement row included, to `portfolioValue`. `getAccount` now also reads the backend `/marketsContext` and rejects when that read fails. The `LighterAccountConfig.totalAssetValue` doc now states that the figure is perps-route equity and excludes the spot-route balances.

- Updated dependencies [[`f6e392f`](https://github.com/lifinance/perps-sdk/commit/f6e392fd207ce3a9bc5e7f3f9410f7704dcbd7c0), [`2138c36`](https://github.com/lifinance/perps-sdk/commit/2138c36df2d37b26f25d159da527dcb69c121a7a), [`383e96c`](https://github.com/lifinance/perps-sdk/commit/383e96cc2038095160e2f1b6542c8655dff48ed7)]:
  - @lifi/perps-types@16.0.0
  - @lifi/perps-sdk@17.0.0

## 27.0.0

### Major Changes

- [#495](https://github.com/lifinance/perps-sdk/pull/495) [`320fad6`](https://github.com/lifinance/perps-sdk/commit/320fad69a055123912aff324da08f87134035a39) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read the Ondo and Lighter account summaries from the venue figures, and delete the shared collateral calculator.

  `summarizeAccount` and `CollateralSemantics` are removed from `@lifi/perps-sdk`. Every provider now reports the figures its venue publishes, so no caller needs the shared derivation. `Balance.collateralWeight` is removed from `@lifi/perps-types` because no provider populates it.

  `OndoAccountConfig` gains an optional `balance` of the new `OndoAccountBalance` type, which carries the venue `walletBalance`, `unrealizedPnl`, `marginBalance`, `usedMargin`, `availableMargin` and `withdrawableMargin`. The Ondo `getAccountSummary` reads `portfolioValue` from `marginBalance`, `availableMargin` from `availableMargin`, `marginUsed` from `usedMargin` and `unrealizedPnl` from `unrealizedPnl`. A logged-out account carries no venue balance and summarizes as zero. The Ondo WebSocket `accountSummary` channel emits the same four figures and re-reads the venue balance on a fills or positions frame, instead of recomputing them from the positions.

  `LighterAccountConfig` gains the required `availableBalance` and `totalAssetValue`, copied from the venue `available_balance` and `total_asset_value`. The Lighter `getAccountSummary` reads `availableMargin` from `availableBalance` and `portfolioValue` from `totalAssetValue`; the positions supply only `marginUsed` and `unrealizedPnl`. The previous `cross_asset_value` minus `cross_initial_margin_requirement` derivation is removed, and the Lighter collateral row now carries `available_balance`.

  `@lifi/perps-sdk` exports the `DecodeChain` frame-ordering helper. The Ondo WebSocket provider pushes the account-summary balance re-read onto a `'latest'` chain, so a fills frame and a positions frame that arrive together coalesce to one read and cannot apply out of order.

### Patch Changes

- [#494](https://github.com/lifinance/perps-sdk/pull/494) [`b49efcc`](https://github.com/lifinance/perps-sdk/commit/b49efcc12365bd16cf7837232fbfb17b69b3db6e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add a per-market available-to-trade read. `PerpsClient.getAvailableToTrade` reports the amounts an account can still buy and sell on one market, in that market's margin asset. The Hyperliquid provider reads the figure from `activeAssetData` and streams it on the new `availableToTrade` WebSocket channel. Every other provider falls back to the account summary `availableMargin`. The Lighter and Ondo WebSocket providers reject the new channel, which they do not stream.

- Updated dependencies [[`bb1a973`](https://github.com/lifinance/perps-sdk/commit/bb1a97350f9e7c7111b701174b9dbd722914a276), [`320fad6`](https://github.com/lifinance/perps-sdk/commit/320fad69a055123912aff324da08f87134035a39), [`b49efcc`](https://github.com/lifinance/perps-sdk/commit/b49efcc12365bd16cf7837232fbfb17b69b3db6e), [`4e5744c`](https://github.com/lifinance/perps-sdk/commit/4e5744ce70d000ce568932823b27d1309bdd719c)]:
  - @lifi/perps-sdk@16.0.0
  - @lifi/perps-types@15.0.0

## 26.0.0

### Major Changes

- [#481](https://github.com/lifinance/perps-sdk/pull/481) [`7cf4aa1`](https://github.com/lifinance/perps-sdk/commit/7cf4aa11b500d76e42406696ed353b8833d5f711) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Resolve the Lighter `marketContext` stats channel from the market's category instead of its numeric market id, so a market in Lighter's new id range reaches the correct channel. The subscription now syncs the market registry first and throws `MarketNotFound` when the backend market list does not carry the market id, or when the provider was constructed without a `PerpsSDKClient`.

- [#484](https://github.com/lifinance/perps-sdk/pull/484) [`8ee8c42`](https://github.com/lifinance/perps-sdk/commit/8ee8c42bdcc37b23bb329e6a21174834290b8a9f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `OrderStatus.ACCEPTED` for an order that the venue accepted and has not yet placed on the book. `OrderStatus.PENDING` now covers only a placement TP/SL leg that waits for its parent order to fill. `ACTIVE_ORDER_STATUSES` includes `ACCEPTED`, so the order stays in the default order read. The Lighter mapper returns `ACCEPTED` for the `pending` and `in-progress` venue statuses. A consumer that reads `OrderStatus` exhaustively must handle the new member.

### Minor Changes

- [#485](https://github.com/lifinance/perps-sdk/pull/485) [`f04923f`](https://github.com/lifinance/perps-sdk/commit/f04923fd8241fcdb9fe241f4333aeb038c3f71fd) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Resolve a bridge row's block explorer from the chain that settled it. `LighterDeployment` gains `bridgeChainId`, so the `lighter-rh` deployment links its deposit and withdrawal rows to the Robinhood Chain explorer instead of Etherscan, and `ExplorerChainId` gains `ROBINHOOD`. An Ondo deposit or withdrawal row resolves its explorer from the wire `chainId` field, and a row that settled on a chain the SDK holds no explorer for carries no link.

### Patch Changes

- [#482](https://github.com/lifinance/perps-sdk/pull/482) [`e54fd64`](https://github.com/lifinance/perps-sdk/commit/e54fd64f639e477dddd59dd59a8a2289aa3b9193) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Point every activity row's explorer link at the chain that settled the row. Ondo and Lighter deposit and withdrawal rows now link to Etherscan, Hyperliquid deposit and withdrawal rows link to the Hyperliquid explorer, and a Lighter fill or transfer row whose `tx_hash` is the venue's placeholder carries no link.

- [#483](https://github.com/lifinance/perps-sdk/pull/483) [`29c2cad`](https://github.com/lifinance/perps-sdk/commit/29c2cad554695923b4abd6222b0437bcbcded17a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map the Lighter `pending` and `in-progress` order statuses to `PENDING`. The order mapper threw on both, which made the WebSocket handler discard every order in an `account_all_orders` message.

- Updated dependencies [[`f04923f`](https://github.com/lifinance/perps-sdk/commit/f04923fd8241fcdb9fe241f4333aeb038c3f71fd), [`8ee8c42`](https://github.com/lifinance/perps-sdk/commit/8ee8c42bdcc37b23bb329e6a21174834290b8a9f), [`0ad6849`](https://github.com/lifinance/perps-sdk/commit/0ad68496fbfc8a9d6b2e1d774e8fb1cdfb4abc02)]:
  - @lifi/perps-sdk@15.0.0
  - @lifi/perps-types@14.0.0

## 25.0.0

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

- [#467](https://github.com/lifinance/perps-sdk/pull/467) [`1d78d2b`](https://github.com/lifinance/perps-sdk/commit/1d78d2ba44c4339cb9cd18652eb87ee275ccb732) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Rebuild the vendored Lighter WASM signer from lighter-go `v1.0.10`.

  Lighter now assigns market IDs from a 64-bit sequence that starts at 4095. The previous signer rejected any market index above 254 for perps and outside `[2048, 4094]` for spot, so it refused to sign an order on a new market. The new signer accepts any index from 0 to 32767, except the reserved value 255. The signed `MarketIndex` field stays 16-bit.

  The signer no longer checks the market type of a transaction. A market ID no longer tells the signer whether the market is perps or spot, so the caller must apply the perps-only rules for reduce-only orders and for stop-loss and take-profit legs.

  `SignModifyOrder` takes an order-version argument. The SDK supplies the nil value, which keeps the wire attributes unchanged.

### Patch Changes

- [#468](https://github.com/lifinance/perps-sdk/pull/468) [`5a800cc`](https://github.com/lifinance/perps-sdk/commit/5a800cc50843ad0b49c44f50c3f190e601236b88) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `account_type` is the account's `SubAccountType`, not an account tier. The account-config projection no longer decodes that integer into a tier, so a sub-account no longer reports the `premium` tier. Without a `user_tier_name` from `/accountLimits` the projected tier is now `null`.

- [#467](https://github.com/lifinance/perps-sdk/pull/467) [`9a0b80e`](https://github.com/lifinance/perps-sdk/commit/9a0b80e65c86576b4de577b80ee16f1a43b8a5e4) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Drop a Lighter order row whose market the registry cannot resolve, instead of rejecting the whole order page. One delisted market that the backend market list omits no longer empties the order history. The registry warns once per unresolved id. A row whose market is delisted still resolves, so it stays in the response.

- [#478](https://github.com/lifinance/perps-sdk/pull/478) [`7dab6c7`](https://github.com/lifinance/perps-sdk/commit/7dab6c7c5c958e704daec3c94cc6feb9d3e3f8d7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Document `LtSendTxRequest` and `LtSendTxBatchRequest` against their Lighter spec schemas and name the generated form-parameter counterparts in the emitted declarations.

- Updated dependencies [[`a5dca06`](https://github.com/lifinance/perps-sdk/commit/a5dca069f97ee8d7818b33ea6f8f3acde3c7df03), [`ef23ec2`](https://github.com/lifinance/perps-sdk/commit/ef23ec23035d809a8e33e27a5158fbb862e11d8b), [`0c7f1b1`](https://github.com/lifinance/perps-sdk/commit/0c7f1b1381b7afd77808eb0558d8a09fed2bb6e1), [`a9853c6`](https://github.com/lifinance/perps-sdk/commit/a9853c622537e1f89690042b5e798b9dd72600e0), [`5a800cc`](https://github.com/lifinance/perps-sdk/commit/5a800cc50843ad0b49c44f50c3f190e601236b88), [`46fd6b5`](https://github.com/lifinance/perps-sdk/commit/46fd6b5dac0d0023185eb6a41db7dab9134eee24)]:
  - @lifi/perps-types@13.0.0
  - @lifi/perps-sdk@14.0.0

## 24.0.2

### Patch Changes

- [#462](https://github.com/lifinance/perps-sdk/pull/462) [`b447cab`](https://github.com/lifinance/perps-sdk/commit/b447cab294ce7728deabc4ace532326bd23a6359) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter public signing paths now reject with `PerpsError` and a classified `PerpsErrorCode` instead of a native `Error`, so consumers can inspect the error code.

## 24.0.1

### Patch Changes

- [#460](https://github.com/lifinance/perps-sdk/pull/460) [`f22b4c3`](https://github.com/lifinance/perps-sdk/commit/f22b4c3c85932531c23b9dc6971e33e315a1d7be) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Encode and decode the activity cursor with `btoa`/`atob` only.

  `encodeActivityCursor` and `decodeActivityCursor` took the Node `Buffer` path
  whenever a global `Buffer` existed. A wallet dependency installs the npm
  `buffer` polyfill as `window.Buffer` in the browser, and that polyfill has no
  `base64url` encoding, so `getActivity` threw `TypeError: Unknown encoding:
base64url` as soon as a venue returned a page cursor. The codec no longer
  consults `Buffer`.

## 24.0.0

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

## 23.0.0

### Major Changes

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

- Updated dependencies [[`dc8914a`](https://github.com/lifinance/perps-sdk/commit/dc8914aba03ab834d42f074291526aa58dc2d51b), [`7595dad`](https://github.com/lifinance/perps-sdk/commit/7595dade0a895dccc1e8ab2996892f02aeadc6af), [`79a5291`](https://github.com/lifinance/perps-sdk/commit/79a52915f0b6ce1db3d3bf7e12d0dd7d15a6f480)]:
  - @lifi/perps-types@12.2.0

## 22.1.1

### Patch Changes

- [#435](https://github.com/lifinance/perps-sdk/pull/435) [`be8f9da`](https://github.com/lifinance/perps-sdk/commit/be8f9da91ea6fd749931865db1590133675ee463) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Load the Lighter signer without JavaScript string evaluation. The browser CSP requires `'wasm-unsafe-eval'`, not `'unsafe-eval'`. Go's runtime initializes only when the signer loads, so backend imports preserve host globals and allow later polyfill installation. CommonJS, ESM, and declaration outputs remain available.

## 22.1.0

### Minor Changes

- [#450](https://github.com/lifinance/perps-sdk/pull/450) [`c6b3bd7`](https://github.com/lifinance/perps-sdk/commit/c6b3bd718585c8b5879094e03fb15cf2e4eb58ae) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter provider declares every account, position, and trade wire field that Lighter marks `omitempty` as an optional member. Each mapper supplies an explicit default for such a field. A position with no accrued funding, a Classic/Simple account, and a flat counterparty each produced `undefined` against a required contract field. The provider now emits the zero value instead.

  The package also exports `LT_ACCOUNT_TRADING_MODE_SIMPLE` and `LT_ACCOUNT_TRADING_MODE_UNIFIED`, the two Lighter account-trading-mode wire values, beside the existing `LT_MARGIN_MODE_*` pair.

### Patch Changes

- [#448](https://github.com/lifinance/perps-sdk/pull/448) [`2d389d4`](https://github.com/lifinance/perps-sdk/commit/2d389d4f4f62b01fbd29ed948ba07807efc4274e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Re-create the Lighter standard auth token after `REGISTER_API_KEY` rotates the account API key, including a rotation that lands while read-only token creation is in flight.

  Report the venue invalid-signature code `29500` on an auth-gated read as `PerpsErrorCode.Unauthorized`. A consumer that branches on `ThirdPartyError` for that code now receives an unauthorized error instead. A public read keeps the venue-error classification.

- [#449](https://github.com/lifinance/perps-sdk/pull/449) [`9f4666b`](https://github.com/lifinance/perps-sdk/commit/9f4666be9dabe1c10e0df31d75af8e135167a837) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Default `Position.accruedFunding` to `"0"` when Lighter omits `total_funding_paid_out`, so a position that has accrued no funding yet no longer emits `undefined` against the `accruedFunding: string` contract.

## 22.0.0

### Major Changes

- [#444](https://github.com/lifinance/perps-sdk/pull/444) [`76a9f3f`](https://github.com/lifinance/perps-sdk/commit/76a9f3f69bf24b1801492f64f560e24a05e72a3c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The Lighter authentication rejections now carry `Unauthorized` instead of `ThirdPartyError`, so a consumer can detect a rejected or revoked token from the error code.

  Both a rejected token and a revoked token report the same `Unauthorized` code. The error classes stay internal, so a consumer cannot tell the two apart. Treat every `Unauthorized` from a Lighter read as "re-provision the token".

- [#446](https://github.com/lifinance/perps-sdk/pull/446) [`050dcd3`](https://github.com/lifinance/perps-sdk/commit/050dcd3960c8e1bbd616a6ec3f8f5049023954ef) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Parse the venue error body at the Lighter and Ondo provider boundaries and map a recognised rejection to the matching `PerpsErrorCode`. A Lighter body `code` for a nonce, margin, or balance rejection now produces `InvalidNonce`, `InsufficientMargin`, or `InsufficientBalance`; an Ondo `error_code` of `insufficient_margin` or `clientOrderID_collision` now produces `InsufficientMargin` or `NonceAlreadyUsed`. A body that no rule recognises keeps the code the status resolves to. An HTTP 401 outranks every Ondo body code, so a rejected session still throws `OndoSessionExpiredError` and the caller still evicts the stored JWT. `OndoApiError` accepts an optional `PerpsErrorCode` as its third constructor argument.

- [#445](https://github.com/lifinance/perps-sdk/pull/445) [`00d7ae9`](https://github.com/lifinance/perps-sdk/commit/00d7ae9dbfe9bfdbb158e06d75c42a54d9d76d07) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Send the Lighter auth token in the `Authorization` header on the `changeAccountTier` and `referral/use` POSTs instead of the form body.

  **Breaking:** `LighterApiClient.postForm(path, params)` becomes `postForm(path, authToken, params)`. A caller that reaches the method directly must pass the token as the second argument.

  `LighterApiClient` also rejects a blank auth token with `PerpsError(ValidationError)` before it dispatches, on both `getAuthed` and `postForm`.

### Minor Changes

- [#441](https://github.com/lifinance/perps-sdk/pull/441) [`fa4ba25`](https://github.com/lifinance/perps-sdk/commit/fa4ba25135cd5fd1e54ee6d970fb9ee6d3ea060b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read Lighter orders through a single request and resolve an order by its client order index.

  `getOrders` with no `marketId` now issues one `accountActiveOrders` request with the venue's all-markets `market_id`, instead of one request per market that holds an order. `getOrders` with a `marketId` keeps its single filtered request.

  `getOrder` resolves an id prefixed with `LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX` through one `/api/v1/accountOrders` request, for an active and for a filled order. A bare id keeps its `order_index` meaning, so an `orderId` from the `orderUpdates` or `fills` stream resolves as before. When more than one row carries the same client order index, `getOrder` returns the active row.

  `WasmBlobSignedActionStep` gains an optional `clientOrderIndex`. The Lighter signer projects it from the params it signed, so a caller can resolve a placed order before the venue assigns an `order_index`.

### Patch Changes

- Updated dependencies [[`fa4ba25`](https://github.com/lifinance/perps-sdk/commit/fa4ba25135cd5fd1e54ee6d970fb9ee6d3ea060b)]:
  - @lifi/perps-types@12.1.0

## 21.0.0

### Major Changes

- [#439](https://github.com/lifinance/perps-sdk/pull/439) [`80791fb`](https://github.com/lifinance/perps-sdk/commit/80791fb4fcdbda4de757ad46eab5e2303d5529f6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Guard null wire lists in the Lighter provider, adopt the 2026-08-18 Lighter OpenAPI spec, and export a default market id per provider.

  Lighter serializes an empty REST list as JSON `null`. Every list the provider reads is now typed `T[] | null` and normalized to an array at the response boundary, so an account with no trades, deposits, withdrawals, funding rows, liquidations, transfers, orders, positions, or assets returns an empty result instead of throwing.

  The provider also sends the Lighter auth token in the `Authorization` header, drops the removed `market_id` wildcard from `/api/v1/positionFunding`, and no longer advertises the `1w` OHLCV interval that the spec removed.

  **Breaking:** `mapInterval('1w')` throws `PerpsError(ValidationError)` where it previously returned `'1w'`. Lighter's 2026-08-18 spec removed the weekly resolution, so a caller that charts weekly Lighter candles must pick `'1d'` or another supported interval.

  **Breaking:** `LtDetailedAccount.positions`, `LtDetailedAccount.assets`, and `LtDetailedAccountsResponse.accounts` are typed `T[] | null`, which is the shape Lighter puts on the wire. A consumer that reads those fields off the raw wire type must handle `null`, or read the new `LtAccount` type, whose `positions` and `assets` are always arrays.

  `@lifi/perps-sdk` exports `DEFAULT_MARKET_ID` and `getDefaultMarketId` for the market a caller lands on when it names none.

## 20.0.0

### Patch Changes

- Updated dependencies [[`f87ed41`](https://github.com/lifinance/perps-sdk/commit/f87ed417bac338be005a6cea31d0a528a49ecacb)]:
  - @lifi/perps-sdk@12.0.0
  - @lifi/perps-types@12.0.1

## 19.0.0

### Patch Changes

- Updated dependencies [[`28b4a84`](https://github.com/lifinance/perps-sdk/commit/28b4a841b4c54e7f35a313c8a1726391d3fafaa3)]:
  - @lifi/perps-types@12.0.0
  - @lifi/perps-sdk@11.0.0

## 18.2.0

### Minor Changes

- [#430](https://github.com/lifinance/perps-sdk/pull/430) [`f9b81ab`](https://github.com/lifinance/perps-sdk/commit/f9b81ab1dee6dea4a43f66ca1603e5d6a4ce229c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Reject an account WebSocket subscription with no auth token on the first call, before it registers a wire subscription that fails on every reconnect.

  `subscribe()` on an auth-gated account channel now returns a rejected promise when no token is available, where it previously resolved and failed silently on every replay. Lighter rejects with a `PerpsError` carrying `PerpsErrorCode.Unauthorized`; Ondo rejects with `OndoSessionExpiredError`. Await the call with a `catch`, or gate the call on the venue setup step that carries `gatesAccountReads`.

### Patch Changes

- Updated dependencies [[`3a40a77`](https://github.com/lifinance/perps-sdk/commit/3a40a7778b1cc721f6b531438dca657c3b5147b2), [`aad278e`](https://github.com/lifinance/perps-sdk/commit/aad278ebd3f8c69ead3bae5336aac703262ea4a3)]:
  - @lifi/perps-types@11.6.0

## 18.1.0

### Minor Changes

- [#428](https://github.com/lifinance/perps-sdk/pull/428) [`29cfb9e`](https://github.com/lifinance/perps-sdk/commit/29cfb9e93adc2fc897458fcdcfb188b1dfc3dab6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Settle the Lighter `SET_REFERRAL` setup step when the account already carries a referral code. Lighter applies a referral code permanently at sign-up, so the executor now skips the `referral/use` request for any applied code and treats venue code `41003` as settled, and `referralPresent` reports `true` for any stored referral marker.

### Patch Changes

- Updated dependencies [[`29cfb9e`](https://github.com/lifinance/perps-sdk/commit/29cfb9e93adc2fc897458fcdcfb188b1dfc3dab6)]:
  - @lifi/perps-types@11.5.1

## 18.0.1

### Patch Changes

- [#423](https://github.com/lifinance/perps-sdk/pull/423) [`3425819`](https://github.com/lifinance/perps-sdk/commit/34258197c7091ba4841f27bfbef59bbf4f480289) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map Lighter's numeric perp market-stats fields to the decimal strings that `MarketContext` declares. The `market_stats` channel sends `daily_price_change`, `daily_quote_token_volume`, and `daily_base_token_volume` as JSON numbers, and the perp branch of `mapMarketContext` passed the raw numbers into the string-typed `priceChange24h` and `volume24h` fields. The spot branch already converts the same fields. `LtWsMarketStats` now declares the three fields as `number`, which matches the live wire shape and the existing `LtWsSpotMarketStats` declaration.

## 18.0.0

### Major Changes

- [#421](https://github.com/lifinance/perps-sdk/pull/421) [`c0676a8`](https://github.com/lifinance/perps-sdk/commit/c0676a86876ba7ff2edc0a0a5b70de47026168a9) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - **Breaking:** `LighterAccountConfig.referralPresent` no longer comes from an authenticated `/api/v1/referral/userReferrals` read on every `getAccount`. The provider stores the referral code on the local API-key record when the `SET_REFERRAL` action confirms it, and `getAccount` compares that marker with the runtime provider `referralCode`. A key record written by an earlier version has no marker and reports `referralPresent: false` until the `SET_REFERRAL` action runs again; when Lighter already reports the code, that action stores the marker without a second `referral/use` POST. A `REGISTER_API_KEY` action keeps the marker on the new key record.

  `getAccount` no longer starts an authenticated read, creates a token, or revokes a token when the local API key is missing or differs from the registered Lighter public key. An HTTP `401`, HTTP `403`, or code `20013` response no longer removes or replaces the read-only token. Only Lighter code `61006` (token revoked) triggers one replacement and one retry.

  An HTTP `429` or HTTP `405` response now fails at once with `PerpsErrorCode.RateLimitExceeded` instead of a retried `ThirdPartyError`, and it holds every Lighter request from that provider instance until `Retry-After` expires (capped at five minutes) or for 60 seconds without a header. Consumers that matched on `ThirdPartyError` for rate limits must match on `RateLimitExceeded`.

## 17.3.0

### Minor Changes

- [#419](https://github.com/lifinance/perps-sdk/pull/419) [`1058573`](https://github.com/lifinance/perps-sdk/commit/1058573783b315c9a63482311c7692cb9c19cf77) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose canonical per-market order caps and provider adapter mappings.

### Patch Changes

- Updated dependencies [[`1058573`](https://github.com/lifinance/perps-sdk/commit/1058573783b315c9a63482311c7692cb9c19cf77)]:
  - @lifi/perps-types@11.5.0

## 17.2.2

### Patch Changes

- [#417](https://github.com/lifinance/perps-sdk/pull/417) [`3472180`](https://github.com/lifinance/perps-sdk/commit/34721809db51640a796a07908cbe10c96f912cd7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Sequence-gate the internal setup drain and return a renderable setup checklist.

  `checkSetup` now defers an internal (SDK-signed) setup step while a staged user-facing step with a lower `sequence` is outstanding, so Lighter `SET_REFERRAL` no longer fires before `REGISTER_API_KEY`. The Lighter `referral/use` flow now reads the account's applied code first and skips the POST when it already equals the target code; a foreign code is still overwritten. `ProviderSetup` gains `checklist`: every USER-signed setup descriptor with its satisfied state, ordered by `sequence`, with conditional steps (declared via the new `PerpsProviderPlugin.conditionalSetupActions`) omitted when the account does not need them — so a consumer renders the onboarding list from `checkSetup` output alone, and a never-needed Hyperliquid `REVOKE_AGENT` never shows as satisfied.

## 17.2.1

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

## 17.2.0

### Minor Changes

- [#408](https://github.com/lifinance/perps-sdk/pull/408) [`ff5f2bd`](https://github.com/lifinance/perps-sdk/commit/ff5f2bdb23d4ad92ea31c821baa3d6f585661b9b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `leverage` multiple to `Fill`, and populate it in the Lighter fill mapper from the venue's pre-trade initial margin fraction.

### Patch Changes

- [#405](https://github.com/lifinance/perps-sdk/pull/405) [`a29315c`](https://github.com/lifinance/perps-sdk/commit/a29315c27d7419246f9d7d7939314edb63cffef0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Resolve the Lighter account tier from the `/accountLimits` tier string, so a `plus` account reports its tier instead of `null`. `LighterAccountConfig` gains the optional `userTierName`.

- [#409](https://github.com/lifinance/perps-sdk/pull/409) [`b0c8225`](https://github.com/lifinance/perps-sdk/commit/b0c8225bed5a67297e210048a503fbc106ef522b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Scope stored Lighter API-key records to the instance that wrote them. Every
  record now names its provider instance, and a record any other instance reads
  is discarded and evicted, so the default `lighter` instance never signs with
  `lighter-rh` key material left in the un-namespaced storage slot. Records
  written before this change name no instance, so the affected browsers register
  a fresh API key on the next `prepareAccount` call. The registered-key freshness
  guard also rejects a signature when the venue reports no key in the stored
  slot.
- Updated dependencies [[`a29315c`](https://github.com/lifinance/perps-sdk/commit/a29315c27d7419246f9d7d7939314edb63cffef0), [`ff5f2bd`](https://github.com/lifinance/perps-sdk/commit/ff5f2bdb23d4ad92ea31c821baa3d6f585661b9b), [`ad734ee`](https://github.com/lifinance/perps-sdk/commit/ad734ee904a50c7c99abd489d25e819e7d9bc957)]:
  - @lifi/perps-types@11.3.0

## 17.1.0

### Minor Changes

- [#402](https://github.com/lifinance/perps-sdk/pull/402) [`03b0343`](https://github.com/lifinance/perps-sdk/commit/03b03436a319b9473354a0c96b748b7060f53ad2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter read-only token approval now revokes the SDK's own stale registry rows before it creates a replacement, and persists the `token_id` Lighter assigns to each new row.

## 17.0.1

### Patch Changes

- [#394](https://github.com/lifinance/perps-sdk/pull/394) [`41e447f`](https://github.com/lifinance/perps-sdk/commit/41e447f1acf0cd44ee03b6d92059dbfa2e8e4412) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Retain the Hyperliquid builder-fee amount and client order ID on `Fill`. `HlUserFill` now declares the optional `builderFee` and `cloid` fields `userFills` returns, and `mapFill` projects them into the new optional `Fill.builderFee` (a `Fee`, so the builder portion carries its own token — the same token Hyperliquid charges the total fee in) and `Fill.clientOrderId`. Each stays `undefined` when the wire payload omits it, so a consumer can separate the builder portion of a fill fee from the provider portion and join a fill back to the order that produced it. Adds `ActionType.SYNC_FEE_ATTRIBUTION` with wire value `syncFeeAttribution` and an empty params contract; it is never a `Provider.setup` or `Provider.options` descriptor, and each provider account-config mapper rejects it.

- Updated dependencies [[`41e447f`](https://github.com/lifinance/perps-sdk/commit/41e447f1acf0cd44ee03b6d92059dbfa2e8e4412)]:
  - @lifi/perps-types@11.1.0

## 17.0.0

### Major Changes

- [#379](https://github.com/lifinance/perps-sdk/pull/379) [`08a3b76`](https://github.com/lifinance/perps-sdk/commit/08a3b76df9726deefd8933888bcc6209f85dc9b5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LiquidationActivity.liquidatedPositions` is now a non-empty tuple type, so a producer that builds one from an empty array no longer compiles. A consumer that reads `liquidatedPositions[0]` receives a `LiquidatedPosition` without a null guard.

- [#384](https://github.com/lifinance/perps-sdk/pull/384) [`82308ad`](https://github.com/lifinance/perps-sdk/commit/82308ade3f766a94fb788bbc6593ce93797fbe2b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter transfer activity now reports its fee on `TransferActivity.fees`, named in the deployment's settlement asset, and no longer carries a `fee` key on `meta`.

  To migrate, replace the raw string read `activity.meta?.fee` with `activity.fees?.[0]?.amount`. The fee asset is a separate field: read `activity.fees?.[0]?.asset`. That asset is the deployment's settlement asset — `USDC` on Lighter mainnet and `USDG` on the Robinhood chain — and not the asset the transfer moves. `fees` is a `Fee[]` list, so a consumer indexes into it; it is not a drop-in rename of the old string.

### Patch Changes

- [#380](https://github.com/lifinance/perps-sdk/pull/380) [`ea6fb8e`](https://github.com/lifinance/perps-sdk/commit/ea6fb8ec221487773744c349e8b469cdba1f9498) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Move the shared activity-paging logic (merge, filter, sort, slice, cursor mint) out of the Lighter and Ondo providers into one helper in @lifi/perps-sdk.

- [#385](https://github.com/lifinance/perps-sdk/pull/385) [`3ea5caf`](https://github.com/lifinance/perps-sdk/commit/3ea5caf50aef31d3c30e1088b08f383718b9da14) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Report the Lighter fill fee as the amount the venue charged. A Lighter trade row publishes each side's fee as an integer tick on `LIGHTER_FEE_TICK_SCALE` (1e6), which is a rate and not an amount, and the fill mapper copied that tick straight onto `Fill.fee.amount`. `Fill.fee.amount` is now `usd_amount * tick / LIGHTER_FEE_TICK_SCALE`, so a 2000 USDC taker fill at the 280 tick reports `0.56` instead of `280`. The value drops by up to six orders of magnitude: a consumer that stored or compared the old number must re-read it. `Fill.fee.asset` is unchanged and still reports the market's quote asset. A row that carries no tick for the viewer's side still reports no fee.

- [#386](https://github.com/lifinance/perps-sdk/pull/386) [`4773c6d`](https://github.com/lifinance/perps-sdk/commit/4773c6de476be499215ccca30a49229d93f3ea9e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Correct the `LtTrade` doc comment: `transaction_time` is a Unix microsecond timestamp, not a millisecond one.

- [#387](https://github.com/lifinance/perps-sdk/pull/387) [`117abfb`](https://github.com/lifinance/perps-sdk/commit/117abfbcb3d0b29a6b54541829bd283a72fce579) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Report the total fee on a Lighter fill when the trade row carries more than one fee tick for the viewer's side. Consumers that show or add up `Fill.fee.amount` see a higher value on a trade row that carries an integrator fee tick. The higher value is the total fee that the venue charged.

- [#388](https://github.com/lifinance/perps-sdk/pull/388) [`0ce89b6`](https://github.com/lifinance/perps-sdk/commit/0ce89b6ce8f13666d0a8b6981e019c8eb65c95a1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Correct the `LtLiqTrade.transaction_time` doc comment: Lighter reports the member in microseconds, not milliseconds. Document the unit on `LtDetailedAccount.transaction_time` and `LtSubAccount.transaction_time` as well, because Lighter reports both members in microseconds and neither carried a unit.

- [#389](https://github.com/lifinance/perps-sdk/pull/389) [`87e7e81`](https://github.com/lifinance/perps-sdk/commit/87e7e815f176a36629533aeec2ae7eb0486b8370) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Correct the `LtOrder` doc comment: `transaction_time` is a Unix microsecond timestamp, not a second one. `created_at` and `updated_at` stay in seconds.

- [#390](https://github.com/lifinance/perps-sdk/pull/390) [`8835e9d`](https://github.com/lifinance/perps-sdk/commit/8835e9da214285e978c308f827880d32e2511e46) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Correct the Lighter order wire-type time-unit documentation: `LtOrderBookOrder.transaction_time` no longer claims Unix milliseconds, `LtOrder.timestamp` now states that its unit is unproven, and the `LtOrder` header now points to the member comments for `timestamp` and `transaction_time` and records that `trigger_time` has no documented unit.

- Updated dependencies [[`ea6fb8e`](https://github.com/lifinance/perps-sdk/commit/ea6fb8ec221487773744c349e8b469cdba1f9498), [`08a3b76`](https://github.com/lifinance/perps-sdk/commit/08a3b76df9726deefd8933888bcc6209f85dc9b5)]:
  - @lifi/perps-sdk@10.0.0
  - @lifi/perps-types@11.0.0

## 16.0.0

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

- [#382](https://github.com/lifinance/perps-sdk/pull/382) [`c72bc0b`](https://github.com/lifinance/perps-sdk/commit/c72bc0b6b315d5b5b15d4bd457cf64c6f6e70011) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LtLiquidation` now declares the `trade` and `info` payload that Lighter's `/api/v1/liquidations` returns, and types `type` as the documented `'partial' | 'deleverage'` union instead of `string`. The Lighter liquidation activity therefore reports `liquidatedNotionalPosition` (the forced trade's price times its size), `accountValue` (the pre-trade account value, present only when Lighter reports the cross risk snapshot), `leverageType` (`cross` or `isolated`, read from the row's own position margin mode; an unknown mode reports no `leverageType`), and the liquidated position `size`. A consumer that constructs an `LtLiquidation` must supply the two new members.

### Patch Changes

- [#364](https://github.com/lifinance/perps-sdk/pull/364) [`680a1c7`](https://github.com/lifinance/perps-sdk/commit/680a1c7cb652bf08a884dfcb74e4e0a3e4d7b422) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Document the sign and units of `FundingActivity.amount` in TSDoc, and of the
  `HlFundingDelta.usdc` and `LtPositionFunding.change` wire fields that feed it.

- [#373](https://github.com/lifinance/perps-sdk/pull/373) [`e0d34a1`](https://github.com/lifinance/perps-sdk/commit/e0d34a17de3db5b8b0c2d0b0bd5b0da0db6f9812) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `getActivity` now drops a funding or liquidation row whose market the backend market list does not hold, instead of rejecting the whole activity feed.

- [#375](https://github.com/lifinance/perps-sdk/pull/375) [`4d148cd`](https://github.com/lifinance/perps-sdk/commit/4d148cdcbd10a727cc7ef6926fff76fc233a8d65) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `getFills` now drops a trade row whose market the backend market list does not hold, instead of rejecting the whole fills page.

- Updated dependencies [[`16f46bd`](https://github.com/lifinance/perps-sdk/commit/16f46bdf0b18b3169563a34a39624c2cab15e5df), [`20acc5e`](https://github.com/lifinance/perps-sdk/commit/20acc5ef95f2343ffb13369444134c4325a80f8d), [`680a1c7`](https://github.com/lifinance/perps-sdk/commit/680a1c7cb652bf08a884dfcb74e4e0a3e4d7b422), [`cbbc415`](https://github.com/lifinance/perps-sdk/commit/cbbc415c35863f5ce9cd407236b1c743b9d54ac1), [`8b92692`](https://github.com/lifinance/perps-sdk/commit/8b92692193c1907313b12f4921954133711a4880), [`c1f0c63`](https://github.com/lifinance/perps-sdk/commit/c1f0c6380879909094f8e05067c90005534a46b3)]:
  - @lifi/perps-types@10.0.0
  - @lifi/perps-sdk@9.0.0

## 15.0.0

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

- Updated dependencies [[`54330e9`](https://github.com/lifinance/perps-sdk/commit/54330e9839acf9e805b13b14adc921c4b3287469)]:
  - @lifi/perps-types@9.0.0
  - @lifi/perps-sdk@8.0.0

## 14.0.0

### Major Changes

- [#357](https://github.com/lifinance/perps-sdk/pull/357) [`02b7dfd`](https://github.com/lifinance/perps-sdk/commit/02b7dfdd689fcc598232ca4f28921e788234a230) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove the SDK's Lighter API-key slot opinion. `RegisterApiKeyParams` is now `{ knownPublicKey?: string }`, the `DEFAULT_API_KEY_INDEX` export is gone, and `LighterAccountConfig.apiKeyIndex` is optional: the SDK records the slot from the backend registration payload and reads that record for every signature, auth token, and setup check.

### Patch Changes

- Updated dependencies [[`02b7dfd`](https://github.com/lifinance/perps-sdk/commit/02b7dfdd689fcc598232ca4f28921e788234a230)]:
  - @lifi/perps-types@8.0.0

## 13.0.2

### Patch Changes

- [#355](https://github.com/lifinance/perps-sdk/pull/355) [`7d3e56e`](https://github.com/lifinance/perps-sdk/commit/7d3e56e582f9f6b5c1b4fdd6679d6a6cce27f1f8) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Verify the stored Lighter API key still occupies its venue API-key slot before the first `WASM_BLOB` signature. A slot re-registered on another device now fails with the same error code as a missing registration, so the `REGISTER_API_KEY` gate renders instead of a venue rejection. A failed or inconclusive check never blocks the signature, a `REGISTER_API_KEY` batch skips the check, and a 30s freshness window keeps a burst of batches at one extra request.

## 13.0.1

### Patch Changes

- [#352](https://github.com/lifinance/perps-sdk/pull/352) [`b306dfe`](https://github.com/lifinance/perps-sdk/commit/b306dfe2a7c967885daaf66563f7e7f1757bf958) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lift the shared L1-countersign flow in the Lighter signActions module so APPROVE_INTEGRATOR and TRANSFER route through one helper instead of duplicated logic.

- [#353](https://github.com/lifinance/perps-sdk/pull/353) [`36f0730`](https://github.com/lifinance/perps-sdk/commit/36f0730824e75996fa66ac41a0ef35287e9df772) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove captured Lighter signer functions from the global scope after the SDK loads them.

  Drop the unused `CheckClient` entry from the exported `LighterWasmExports` type. The WASM binary still exports the function; the SDK no longer captures it, and no known consumer reads it.

## 13.0.0

### Major Changes

- [#348](https://github.com/lifinance/perps-sdk/pull/348) [`6bcfc26`](https://github.com/lifinance/perps-sdk/commit/6bcfc2674c1b922f59903732681af191068eb690) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `TRANSFER` now collects the user's L1 wallet signature and embeds it as `txInfo.L1Sig`, so the stored API key alone cannot move USDC to an L1 address the account owner never approved. **Breaking:** a `TRANSFER` step now requires `userWallet`, and `LighterSigner.sign()` throws for `TRANSFER` — callers must use the new `LighterSigner.signTransfer()`. `SEND_ASSET` is unchanged: the same-account route move stays on the bare signer call, prompts no wallet, and keeps `L1Sig` empty.

### Patch Changes

- [#343](https://github.com/lifinance/perps-sdk/pull/343) [`d0d7ac8`](https://github.com/lifinance/perps-sdk/commit/d0d7ac8133e3fb37a8ff7f340222f132fc39f1d2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Bump viem to 2.55.18 to resolve the vulnerable ws@8.18.3 transitive dependency.

- [#349](https://github.com/lifinance/perps-sdk/pull/349) [`3cff5fc`](https://github.com/lifinance/perps-sdk/commit/3cff5fccb593e7529de5e8e6423d01d9c28be9fc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The published `@example` blocks and READMEs no longer show the optional `integrator` field. The API key is the identity the backend resolves.

- [#351](https://github.com/lifinance/perps-sdk/pull/351) [`074414b`](https://github.com/lifinance/perps-sdk/commit/074414b08e2ac9eff11105d2372ef2d67558fb93) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove the provider-voting surface: the `ActionType.META_VOTE` action, the vote types (`VoteDirection`, `VoteType`, `VoteParams`, `VoteMessage`, `voteTypeFields`, `VoteTypedData`), and the `Provider.upVotes` and `Provider.downVotes` fields. `META_PROVIDER` and `MetaProvider` move to a new `metaProvider` module and keep the same names, values, and root export. `@lifi/perps-sdk` re-exports `@lifi/perps-types` from its root, so the removed symbols leave its published surface too.

- Updated dependencies [[`106b3cd`](https://github.com/lifinance/perps-sdk/commit/106b3cdf4523c02c4add4b1342377712b9359e38), [`d0d7ac8`](https://github.com/lifinance/perps-sdk/commit/d0d7ac8133e3fb37a8ff7f340222f132fc39f1d2), [`130c9bd`](https://github.com/lifinance/perps-sdk/commit/130c9bd18f522205273ab1a8ba2565391d75ff19), [`074414b`](https://github.com/lifinance/perps-sdk/commit/074414b08e2ac9eff11105d2372ef2d67558fb93)]:
  - @lifi/perps-sdk@7.0.0
  - @lifi/perps-types@7.0.0

## 12.1.1

### Patch Changes

- [#340](https://github.com/lifinance/perps-sdk/pull/340) [`2b59542`](https://github.com/lifinance/perps-sdk/commit/2b59542c930d886ea537f2d340801ffa0add78ae) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `getAccount` now resolves when the venue rejects the SDK-owned auth token (stale local API key after the slot was re-registered elsewhere): the `accountLimits` and `referral/userReferrals` reads degrade to `undefined` with a logged warning, so `apiKeyRegistered: false` can render the re-register setup step instead of the whole account read failing. Caller-supplied token rejections and all other errors still propagate.

## 12.1.0

### Minor Changes

- [#333](https://github.com/lifinance/perps-sdk/pull/333) [`5c21cab`](https://github.com/lifinance/perps-sdk/commit/5c21cabd26735536f9c1c708e4229038e143bab6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Load the Lighter signer binary without bundler configuration: the package now verifies the WASM preamble of the asset it resolved and re-resolves through the bundler's own asset pipeline when a dependency optimizer has relocated the module (Vite dev served its HTML fallback instead), and exports `loadLighterWasm()` for warming the signer up ahead of first use.

## 12.0.0

### Major Changes

- [#330](https://github.com/lifinance/perps-sdk/pull/330) [`e9328a6`](https://github.com/lifinance/perps-sdk/commit/e9328a6bc828ce26616ba9e718ee77ed534fed7c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `mapInterval` now takes `OhlcvInterval` instead of a bare `string` in both the Lighter and Ondo providers, so a value that is not an SDK interval is now a compile error rather than a runtime `ValidationError`. Every real caller already passed an `OhlcvInterval` (`CandleSubscription.interval`), so this only tightens the type; the runtime rejection behaviour for venue-unsupported intervals is unchanged.

### Patch Changes

- Updated dependencies [[`6b2d8f5`](https://github.com/lifinance/perps-sdk/commit/6b2d8f5eea6afab6adae20da836d2cb0d3d8e51e), [`0a4b5eb`](https://github.com/lifinance/perps-sdk/commit/0a4b5eb0ef2cc01b1f4c30a0c6f7389227ed6c2d)]:
  - @lifi/perps-types@6.0.0

## 11.1.0

### Minor Changes

- [#322](https://github.com/lifinance/perps-sdk/pull/322) [`62c2437`](https://github.com/lifinance/perps-sdk/commit/62c2437b7a65cdb6566a9aa01500f75e59e10852) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add TWAP action wrappers, preserve provider TWAP identifiers, sign Lighter TWAP actions, and read running TWAP parents directly from each venue.

### Patch Changes

- Updated dependencies [[`62c2437`](https://github.com/lifinance/perps-sdk/commit/62c2437b7a65cdb6566a9aa01500f75e59e10852), [`2ffedda`](https://github.com/lifinance/perps-sdk/commit/2ffedda30f1ec78a29d3cd5e05454732912651ea)]:
  - @lifi/perps-types@5.3.0

## 11.0.0

### Major Changes

- [#318](https://github.com/lifinance/perps-sdk/pull/318) [`394d1a7`](https://github.com/lifinance/perps-sdk/commit/394d1a723d26e328572b86547239509410791b40) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - **Breaking:** Remove the `referralCode` option from `LighterProviderOptions`. `getAccount` now resolves the expected Lighter referral code from the backend-owned `referralCode` on the current instance's `/providers` descriptor (selected by provider key, so Lighter RH never compares against mainnet attribution) instead of a compiled-in constructor option. The `/api/v1/referral/userReferrals` read stays SDK-direct and authenticated with the user's Lighter auth token — the token never transits the LI.FI backend — and `LighterAccountConfig.referralPresent` is `true` only when the authenticated `used_code` equals the runtime provider `referralCode`. When the runtime metadata carries no code or no auth token is available, the referral read is skipped and `referralPresent` is `false`.

## 10.0.0

### Major Changes

- [#314](https://github.com/lifinance/perps-sdk/pull/314) [`ab7b307`](https://github.com/lifinance/perps-sdk/commit/ab7b307fcca34b443fcb305da6fa1b3ef916e1c1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter withdrawals now sign the caller's `(asset, route)` selection instead of a fixed USDC-out-of-perps default. `LtWithdrawWasmParams` requires `asset_index`, `route_type`, a decimal `amount` string, and the asset's `decimals`, `min_withdrawal_amount` and `symbol`; the signer rejects a route outside `{0, 1}` and any amount below the asset's minimum, and scales by that asset's own precision. `LtAccountAsset` now matches the live `/api/v1/account` payload (`margin_balance`, `multiplier`, and `margin_mode` as `'enabled' | 'disabled'`). New `PerpsClient.getWithdrawableBalances` lists the `(asset, route)` pairs an account can actually withdraw, and `Asset` carries the optional per-asset withdrawal metadata that read joins on.

### Patch Changes

- Updated dependencies [[`ab7b307`](https://github.com/lifinance/perps-sdk/commit/ab7b307fcca34b443fcb305da6fa1b3ef916e1c1)]:
  - @lifi/perps-types@5.1.0

## 9.0.0

### Major Changes

- [#312](https://github.com/lifinance/perps-sdk/pull/312) [`9b42425`](https://github.com/lifinance/perps-sdk/commit/9b42425299f0af6ac006a59ce9cf4c2fca0d2547) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - **Breaking:** Lighter provider plugins now own signing, key storage and WASM loading. `lighterProvider()` and the new `lighterRhProvider()` each create their own `LighterSigner`, provider-namespaced `LighterKeyStore` and `LighterReadOnlyTokenManager` from an SDK-owned deployment descriptor, so the two deployments coexist on one client without sharing keys, tokens, endpoints, signing chain ids or collateral. `LighterProviderOptions` now exposes only consumer-level overrides (`storage`, `restUrl`, `authToken`, token lifetimes, `referralCode`); the `signer`, `keyStore`, `readOnlyTokenOptions`, `providerKey`, `explorerTxBaseUrl` and WASM URL/source options are removed, along with the `LighterSigner` / `LighterKeyStore` / `LighterReadOnlyTokenManager` / `loadLighterWasm` exports and the `./wasm/*` subpath export. `LIGHTER_MAINNET_INSTANCE` / `lighterRhInstance()` / `LighterInstanceConfig` are replaced by `LIGHTER_MAINNET_DEPLOYMENT` / `LIGHTER_RH_DEPLOYMENT` / `LighterDeployment`, and `DEFAULT_LIGHTER_SIGNER_CHAIN_ID` by `LIGHTER_MAINNET_SIGNER_CHAIN_ID`; `LIGHTER_RH_SIGNER_CHAIN_ID` is 466324 per Lighter's published Python SDK v1.1.2 endpoint profile. Go's `wasm_exec.js` is packaged as build-generated text verified against the vendored source, and `lighter-signer.wasm` stays a separate asset the package resolves itself — Vite and Next.js builds emit it with no consumer `?url`/`?raw` imports or `public/` copy step.

## 8.2.1

### Patch Changes

- [#310](https://github.com/lifinance/perps-sdk/pull/310) [`ec3510c`](https://github.com/lifinance/perps-sdk/commit/ec3510cf031924d28384ab8a45a968eada482dce) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter `EVM_TX` actions (deposits) now sign through the end-user wallet on a provider configured without a `signer` or `keyStore`; those dependencies are required only by the `WASM_BLOB` arm.

## 8.2.0

### Minor Changes

- [#303](https://github.com/lifinance/perps-sdk/pull/303) [`438e8e2`](https://github.com/lifinance/perps-sdk/commit/438e8e29b40c7d1af7d9972adaf2f18379985a30) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Sign Lighter withdrawals, transfers and spot/perp route moves against the collateral asset of the instance doing the signing instead of a module-pinned USDC index, and report collateral balances per instance. `LighterInstanceConfig` now carries a `collateral` field (L2 asset index plus display symbol — USDC on mainnet, USDG on the Robinhood chain deployment), `LighterSigner` accepts a `collateralAssetIndex`, and `lighterAsset` accepts the owning instance's provider key.

### Patch Changes

- Updated dependencies [[`489cca0`](https://github.com/lifinance/perps-sdk/commit/489cca07a4bc5dc5f8eded7c43075e8bed596334)]:
  - @lifi/perps-types@5.0.0

## 8.1.0

### Minor Changes

- [#300](https://github.com/lifinance/perps-sdk/pull/300) [`2112c11`](https://github.com/lifinance/perps-sdk/commit/2112c1115e57324f2e1589472b72354217a891ea) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Surface the venue transaction behind a submitted action: a successful `ActionResult` now carries optional `txHash` and a fully-resolved `explorerLink`, so an integrator can link to the venue explorer straight after `executeAction` instead of waiting for the fill or activity row. The backend populates `txHash` only where the venue's canonical hash is known at submit time — Lighter, whose WASM signer computes it before the network call. Explorer resolution stays provider-owned through the new optional `PerpsProviderPlugin.resolveExplorerLink(txHash)` hook, which the Lighter plugin implements against its instance's `explorerTxBaseUrl`. Hyperliquid (hash assigned at block inclusion) and Ondo (offchain) implement no hook, so their results carry neither field — no placeholder links.

### Patch Changes

- Updated dependencies [[`2112c11`](https://github.com/lifinance/perps-sdk/commit/2112c1115e57324f2e1589472b72354217a891ea)]:
  - @lifi/perps-types@4.2.0

## 8.0.1

### Patch Changes

- [#299](https://github.com/lifinance/perps-sdk/pull/299) [`0f015d1`](https://github.com/lifinance/perps-sdk/commit/0f015d185ca2e785146383dbed63a5fff6796beb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose `positionSupportsMarginAdjustment(position)` and `positionSupportsMarginRemoval(position)` as the stack's owned answer to whether an open position takes a margin adjustment, and in which direction. Clients gating an edit-margin affordance read these instead of inspecting `Position.marginMode` and `Position.market.positionMarginAdjustment` themselves, or calling `positionMarginConstraints` just to test its `undefined` return. `removableIsolatedMargin` and the Hyperliquid and Lighter `positionMarginConstraints` implementations now gate on the same predicates, so a client's affordance cannot diverge from what the venue accepts.

- Updated dependencies [[`0f015d1`](https://github.com/lifinance/perps-sdk/commit/0f015d185ca2e785146383dbed63a5fff6796beb)]:
  - @lifi/perps-types@4.1.0

## 8.0.0

### Major Changes

- [#290](https://github.com/lifinance/perps-sdk/pull/290) [`99ebba1`](https://github.com/lifinance/perps-sdk/commit/99ebba1590e75863b511533f4272a5c49c56a1ca) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Model transfer-margin support and requirements as provider-owned contracts.

  `PerpsMarket` now declares whether position margin is unsupported, add-only, or add-and-remove. `Position` embeds that perpetual-market capability and the venue's exact current `initialMarginRequirement`, rather than forcing risk calculations through its display-oriented numeric `leverage`.

  Every provider plugin now implements `positionMarginConstraints(position)`. Hyperliquid supplies its documented `max(initial_margin_required, 0.1 * total_position_value)` retention rule and six-decimal amount increment; Lighter supplies its position's initial-margin requirement and six-decimal increment; Ondo returns `undefined` because it is cross-margined only.

  The shared `removableIsolatedMargin({ position, constraints })` helper validates the provider inputs, computes position equity in exact decimal arithmetic, retains the stricter initial-margin or notional-floor requirement, and rounds removable margin down to the venue amount increment.

  The previous `removableMargin(position)` exports are removed from the core SDK and provider packages. Callers must resolve the position's provider-owned constraints through `PerpsClient.positionMarginConstraints(position)` and pass them to `removableIsolatedMargin`.

### Minor Changes

- [#284](https://github.com/lifinance/perps-sdk/pull/284) [`42e1854`](https://github.com/lifinance/perps-sdk/commit/42e1854091c255ccd7fb501639b4c616a928adb1) Thanks [@TristanNcl](https://github.com/TristanNcl)! - add getMarketSettings: the user's venue-side margin mode and leverage per market (Hyperliquid via activeAssetData, Lighter via the account position row)

### Patch Changes

- [#284](https://github.com/lifinance/perps-sdk/pull/284) [`4e9daa7`](https://github.com/lifinance/perps-sdk/commit/4e9daa7d3785a137a88160fc38d474011d5096d9) Thanks [@TristanNcl](https://github.com/TristanNcl)! - carry the venue's fractional position leverage as a display value instead of rounding it to a whole number

- [#283](https://github.com/lifinance/perps-sdk/pull/283) [`0828773`](https://github.com/lifinance/perps-sdk/commit/082877326116885966252a89a9b957364c4921a3) Thanks [@TristanNcl](https://github.com/TristanNcl)! - map available margin from free cross collateral instead of the withdrawable balance, which includes isolated positions' excess margin

- Updated dependencies [[`42e1854`](https://github.com/lifinance/perps-sdk/commit/42e1854091c255ccd7fb501639b4c616a928adb1), [`99ebba1`](https://github.com/lifinance/perps-sdk/commit/99ebba1590e75863b511533f4272a5c49c56a1ca), [`4e9daa7`](https://github.com/lifinance/perps-sdk/commit/4e9daa7d3785a137a88160fc38d474011d5096d9)]:
  - @lifi/perps-types@4.0.0
  - @lifi/perps-sdk@6.0.0

## 7.0.0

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

## 6.0.0

### Major Changes

- [#277](https://github.com/lifinance/perps-sdk/pull/277) [`448312a`](https://github.com/lifinance/perps-sdk/commit/448312a4a3521b30bdd97bef5068f5bd8ff33d71) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose exact-decimal `scaleToInteger` from the generic SDK and remove the Lighter-specific export.

## 5.1.1

### Patch Changes

- [#268](https://github.com/lifinance/perps-sdk/pull/268) [`25dc35c`](https://github.com/lifinance/perps-sdk/commit/25dc35cb08c337764a80f2fd6d5ff28fa2f6fced) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Scope `LighterKeyStore` persisted API-key storage by the resolved provider instance key so two Lighter instances sharing one adapter (e.g. `lighter` and `lighter-rh`) no longer clobber each other's key. The default `lighter` instance keeps its existing un-namespaced storage key, so current users are not orphaned; `LighterProvider` injects its resolved `providerKey` into the supplied keystore.

## 5.1.0

### Minor Changes

- [#260](https://github.com/lifinance/perps-sdk/pull/260) [`09cd2b6`](https://github.com/lifinance/perps-sdk/commit/09cd2b6bbe2061afc1903d3ac622722500f1fd92) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Provider packages can now declare setup actions they complete themselves via `PerpsProviderPlugin.internalSetupActions`. `PerpsClient.checkSetup` drains each such pending step in place — building, signing, and executing it with the provider's own credentials — and omits it from the returned setup list. A descriptor whose `signers` include `USER` is never treated as internal, and a failed internal step never blocks setup: it stays unsatisfied and is retried on a later `checkSetup`. The Ondo `SESSION` signing arm now executes backend-authored request-bearing steps with the stored session token.

## 5.0.0

### Minor Changes

- [#257](https://github.com/lifinance/perps-sdk/pull/257) [`e5df3a5`](https://github.com/lifinance/perps-sdk/commit/e5df3a5b712fa8c1f0ba55e7161318473de1c762) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Parametrize the Lighter provider by instance config so a single implementation can back multiple Lighter deployments. `lighterProvider()` and `lighterWsProvider()` now accept a `providerKey`, `restUrl`, `wsUrl`, and `explorerTxBaseUrl`, and `LighterSigner` accepts the signing chain id — each instance namespaces its own market/asset registries, retry policy, and auth-token caches. A bare `lighterProvider()` is unchanged (`type: 'lighter'`, mainnet URLs, chain id 304). Adds the `lighter-rh` (Robinhood chain) instance constants and the `lighterRhInstance()` factory, plus `explorerTxUrlFromBase` for resolving explorer links from a per-instance base URL.

### Patch Changes

- Updated dependencies [[`5b463da`](https://github.com/lifinance/perps-sdk/commit/5b463da30aeea57d05bc7daa84610a088c9425c0), [`e5df3a5`](https://github.com/lifinance/perps-sdk/commit/e5df3a5b712fa8c1f0ba55e7161318473de1c762)]:
  - @lifi/perps-types@3.0.0
  - @lifi/perps-sdk@4.0.0

## 4.0.1

### Patch Changes

- [#246](https://github.com/lifinance/perps-sdk/pull/246) [`92372e2`](https://github.com/lifinance/perps-sdk/commit/92372e20db4b30c7cb94466979dd56ff5fc73a2b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Polish package READMEs: consistent badge headers and structure, quick-start snippets, and a WebSocket section in the core README.

- [#256](https://github.com/lifinance/perps-sdk/pull/256) [`a0572ba`](https://github.com/lifinance/perps-sdk/commit/a0572bacfe2024f2bf165361e3ea1ea863cd5981) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LighterSigner.sign()` now throws for APPROVE_INTEGRATOR, which must go through `signApproveIntegrator()` — `sign()` cannot collect the required L1 user wallet signature, so blobs signed through it would reach the venue with an empty `L1Sig`.

- [#255](https://github.com/lifinance/perps-sdk/pull/255) [`85a9636`](https://github.com/lifinance/perps-sdk/commit/85a96365ba9f588df0b2921ccb02536cc222ba34) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter APPROVE_INTEGRATOR now collects the user's L1 wallet signature and embeds it as `txInfo.L1Sig` before submission, so the venue accepts the integrator approval.

- Updated dependencies [[`92372e2`](https://github.com/lifinance/perps-sdk/commit/92372e20db4b30c7cb94466979dd56ff5fc73a2b)]:
  - @lifi/perps-types@2.0.1

## 4.0.0

### Major Changes

- [#248](https://github.com/lifinance/perps-sdk/pull/248) [`de3b1ea`](https://github.com/lifinance/perps-sdk/commit/de3b1eaff1f3a58d3e4db6c8e59d4150a4d18639) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter WS account channels now resolve their auth token from the co-registered `lighterProvider()` plugin by default, so `lighterWsProvider()` authenticates positions/orders/fills with no manual wiring. **Breaking:** the `authProvider` option is renamed to `resolveAuthToken` and the `LighterAuthProvider` type to `LighterAuthTokenResolver`, with no back-compat alias; the option is now an override for standalone WS clients only.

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

## 2.4.0

### Minor Changes

- [#240](https://github.com/lifinance/perps-sdk/pull/240) [`7cb09a5`](https://github.com/lifinance/perps-sdk/commit/7cb09a53cf195089879b52eb7d84c0960da137b7) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Add an optional `onProgress` sink to `PerpsClient.execute()` (new public `SignActionProgress` type, carried on `SignActionsContext`). Lighter's `EVM_TX` signer emits `submitted`/`confirmed` per broadcast leg (approve, deposit), so consumers can render a live per-transaction deposit stepper.

## 2.3.0

### Minor Changes

- [#231](https://github.com/lifinance/perps-sdk/pull/231) [`2d0d493`](https://github.com/lifinance/perps-sdk/commit/2d0d493e2dace775b4fcdc52564ebcf588894236) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Adopt the `'perps'`/`'spot'` category vocabulary for `SEND_ASSET` (the legacy `'perp'` string is no longer accepted) and label account balances with category ids derived from the backend's `/providers` category metadata: collateral carries the fixed-quote category's id and asset, spot token holdings carry the null-quote category's id.

### Patch Changes

- Updated dependencies [[`0a2472d`](https://github.com/lifinance/perps-sdk/commit/0a2472df592899019d7a0597a15c1d4986e0633e)]:
  - @lifi/perps-types@1.15.1

## 2.2.1

### Patch Changes

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the auth-token signing taxonomy for venues authenticated by a client-held credential (Ondo first): `SigningMethod.AUTH_TOKEN` / `SigningMethod.SIWE`, `ActionType.SIWE_LOGIN`, the `RestCallActionStep`/`RestCallSignedActionStep` and `SiweActionStep`/`SiweSignedActionStep` pairs, and `OndoAccountConfig` in the `AccountConfig` union. `LIFI_DEPOSIT_CHAIN_BY_PROVIDER` is now `Partial` — providers without a LI.FI deposit chain (ondo) have no entry.

- Updated dependencies [[`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521), [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521)]:
  - @lifi/perps-types@1.15.0

## 2.2.0

### Minor Changes

- [#224](https://github.com/lifinance/perps-sdk/pull/224) [`4d5424c`](https://github.com/lifinance/perps-sdk/commit/4d5424cf7ea7db1be7fdb4ca958ab649118e3234) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Surface `referralPresent` on `LighterAccountConfig`: `getAccount` reads the applied Lighter referral (SDK-direct, per-user) and `SET_REFERRAL` now projects `satisfied` from it — `true` only when LI.FI's code is the applied one. Lighter referral is mutable, so an account already on another integrator's code stays gateable. Configure LI.FI's code via the new `lighterProvider({ referralCode })` option.

### Patch Changes

- [#225](https://github.com/lifinance/perps-sdk/pull/225) [`ebf7bd4`](https://github.com/lifinance/perps-sdk/commit/ebf7bd428e18aef2f2b6352e8156234ace4dba85) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Resolve Lighter getAccount balance asset identity (logoURI) through the backend market/asset registry instead of local synthesis (ORD-838)

- Updated dependencies [[`4d5424c`](https://github.com/lifinance/perps-sdk/commit/4d5424cf7ea7db1be7fdb4ca958ab649118e3234)]:
  - @lifi/perps-types@1.14.0

## 2.1.0

### Minor Changes

- [#215](https://github.com/lifinance/perps-sdk/pull/215) [`2c5445d`](https://github.com/lifinance/perps-sdk/commit/2c5445ddb857713ae6cad3e91be671f9dd1f67f4) Thanks [@TristanNcl](https://github.com/TristanNcl)! - feat: add accountSummary WS channel and fix Lighter PnL double-counting (ORD-817)

### Patch Changes

- Updated dependencies [[`2c5445d`](https://github.com/lifinance/perps-sdk/commit/2c5445ddb857713ae6cad3e91be671f9dd1f67f4)]:
  - @lifi/perps-types@1.13.0

## 2.0.0

### Minor Changes

- [#222](https://github.com/lifinance/perps-sdk/pull/222) [`13654ca`](https://github.com/lifinance/perps-sdk/commit/13654ca609282b8e5f97265ae5d4f8df98b70ff0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - SDK-owned per-leg wallet chain-switching now extends to `SigningMethod.EVM_TX` actions. `SignActionsContext` gains an optional bound `switchToChain(chainId)` that core populates from the consumer's `switchChain` hook, and Lighter's `EVM_TX` signer (deposit/approve/withdraw) switches the wallet to each leg's `txParams.chainId` before broadcasting. When no `switchChain` hook is configured (local/private-key signer) it retains the fail-loud wrong-chain guard rather than broadcasting on the wrong chain.

- [#221](https://github.com/lifinance/perps-sdk/pull/221) [`3499852`](https://github.com/lifinance/perps-sdk/commit/3499852a21fe072dbc64cc096fddb52e5507395d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Support the `SEND_ASSET` action in the Lighter signer as a same-account spot↔perp USDC self-transfer, mapping `sourceDex`/`destinationDex` onto Lighter's asset route types.

### Patch Changes

- Updated dependencies [[`a5e7e17`](https://github.com/lifinance/perps-sdk/commit/a5e7e170cdfbb494ea284c949d685738d29348d4), [`13654ca`](https://github.com/lifinance/perps-sdk/commit/13654ca609282b8e5f97265ae5d4f8df98b70ff0)]:
  - @lifi/perps-sdk@2.0.0

## 1.9.0

### Minor Changes

- [#217](https://github.com/lifinance/perps-sdk/pull/217) [`cbb85a6`](https://github.com/lifinance/perps-sdk/commit/cbb85a602d595a72efbe2c9542ff80dea20b8eea) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Export the per-asset margin-mode helpers `isAssetMarginEnabled` and `assetMarginModeInt` from the provider-lighter public barrel.

## 1.8.0

### Minor Changes

- [#214](https://github.com/lifinance/perps-sdk/pull/214) [`b4fbb6a`](https://github.com/lifinance/perps-sdk/commit/b4fbb6a9f6ae7c51aa81bb87e5334b6505770714) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add Lighter per-asset unified-collateral opt-in: `UPDATE_ASSET_COLLATERAL` action with per-asset `{ assetId, enabled }` params, a `SignUpdateAccountAssetConfig` WASM signing arm, a read-side `assetCollateral` projection on the Lighter account config decoded from each held asset's `margin_mode`, and loud rejection of the action in the Hyperliquid mappers.

### Patch Changes

- Updated dependencies [[`b4fbb6a`](https://github.com/lifinance/perps-sdk/commit/b4fbb6a9f6ae7c51aa81bb87e5334b6505770714)]:
  - @lifi/perps-types@1.12.0

## 1.7.0

### Minor Changes

- [#212](https://github.com/lifinance/perps-sdk/pull/212) [`fecfa9b`](https://github.com/lifinance/perps-sdk/commit/fecfa9b3255b5f77a1b58b49d790500a61d56561) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Implement Lighter ACCOUNT_MODE switching (Unified vs Simple trading account) via `SignUpdateAccountConfig`: WASM signing arm, typed `accountTradingMode` account state, and descriptor projection.

### Patch Changes

- [#210](https://github.com/lifinance/perps-sdk/pull/210) [`e6b0be6`](https://github.com/lifinance/perps-sdk/commit/e6b0be60e96839e28b91cf4bb592a5306dd38d91) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Project the SET_REFERRAL and APPROVE_INTEGRATOR setup gates in the Lighter account-config mapper instead of throwing, fixing getAccount rejecting once the backend serves those setup descriptors

- [#213](https://github.com/lifinance/perps-sdk/pull/213) [`f669156`](https://github.com/lifinance/perps-sdk/commit/f669156731d7da41fe9b467adfaea95d35cb0464) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Execute Lighter's token-authenticated venue mutations (ACCOUNT_TYPE → /changeAccountTier, SET_REFERRAL → /referral/use) client-side via a direct Lighter POST, so the per-call auth token never transits the LI.FI backend. Tokens are minted per-call with a short (minutes) deadline and never persisted, and venue rule violations surface verbatim as PerpsError(ExchangeRejected). Core now tolerates actions that produce no backend-bound step: `signProviderSetupAction` returns `Promise<SignedActionStep | undefined>` (`undefined` when the plugin executed the action client-side), so callers collecting results into `SignedActionStep[]` must skip `undefined`.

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

- [#204](https://github.com/lifinance/perps-sdk/pull/204) [`c0d0af1`](https://github.com/lifinance/perps-sdk/commit/c0d0af13c4c3a9d4bed998bb6d097363b9107825) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Update the vendored Lighter signer wasm to lighter-go main (`c26ac340`) and adapt `LighterSigner` to the new signing ABI. Signing behavior is preserved — integrator fees, self-trade modes, and skip-nonce are all passed as their unset sentinels. Seeded/deterministic `generateAPIKey` is no longer available (the upstream binary dropped seed support); the parameter has been removed.

## 1.5.5

### Patch Changes

- [#191](https://github.com/lifinance/perps-sdk/pull/191) [`64a0f6f`](https://github.com/lifinance/perps-sdk/commit/64a0f6f8e81db2ccf34e68cc6775705dd9398542) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Type EVM_TX `txParams` as a new generic `EvmCall` interface in perps-types (unencoded viem-style contract call, viem-free) and remove the untyped `as { ... }` cast in the Lighter provider's EVM_TX signer, which now reads the typed `txParams` directly.

- Updated dependencies [[`64a0f6f`](https://github.com/lifinance/perps-sdk/commit/64a0f6f8e81db2ccf34e68cc6775705dd9398542)]:
  - @lifi/perps-types@1.7.0

## 1.5.4

### Patch Changes

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - EVM_TX signing now asserts the wallet is on the backend-specified `txParams.chainId` and throws before broadcasting on a mismatched chain, instead of signing on whatever chain the wallet client is bound to.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix `LighterProvider.getOrders` returning self-contradictory pagination: it now reports `hasMore: false` with `limit` equal to the number of orders returned, reflecting that Lighter's `accountActiveOrders` endpoint returns the complete active-order set with no server-side paging.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Maintain the Lighter WS orderbook with a cached numeric price on each level so per-delta emits sort by that cached number instead of re-parsing every price on every comparison; size-only updates no longer re-parse the price.

## 1.5.3

### Patch Changes

- [#168](https://github.com/lifinance/perps-sdk/pull/168) [`573d4c9`](https://github.com/lifinance/perps-sdk/commit/573d4c9e18e6f42381468c0187b0dda9382e953c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Harden the Lighter auth-token lifecycle: a failed read-only token creation now retries with bounded backoff instead of downgrading reads to the write-capable standard token for the whole session, the requested read-only expiry keeps a clock-skew margin under Lighter's 10-year cap, and a server-side-revoked standard token is re-signed on retry instead of failing reads until it expires.

## 1.5.2

### Patch Changes

- [#158](https://github.com/lifinance/perps-sdk/pull/158) [`ac4f00d`](https://github.com/lifinance/perps-sdk/commit/ac4f00d874fcaeb6fa93ffd9645781593658f75f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix Hyperliquid account summaries double-counting locked margin and unrealized PnL: `accountValue` is total venue equity, so `availableMargin` now subtracts locked margin from it and `portfolioValue` no longer re-adds margin/PnL; `summarizeAccount` takes a `CollateralSemantics` (`'free' | 'gross' | 'equity'`) instead of the `collateralIsGross` boolean, and per-dex equity/margin now read `marginSummary` (whole account, isolated positions included) rather than the cross-only summary.

- [#160](https://github.com/lifinance/perps-sdk/pull/160) [`caec8e0`](https://github.com/lifinance/perps-sdk/commit/caec8e0da16de23d8cd4d2a0848568926975a980) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter authed reads now reject HTTP 200 responses carrying a non-success body `code`, surfacing a typed `PerpsError` instead of crashing downstream with a `TypeError`.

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

- [#147](https://github.com/lifinance/perps-sdk/pull/147) [`3a310ff`](https://github.com/lifinance/perps-sdk/commit/3a310ff1333123949e9ade7a520c93d8fb0c133e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Consolidate the default Lighter REST host through `DEFAULT_LIGHTER_REST_URL`.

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

- [`7810be5`](https://github.com/lifinance/perps-sdk/commit/7810be57709a875c0be520c66d0457cc8b551f4c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - First stable release of the Lighter provider plugin for the LI.FI Perps SDK. Register it on `PerpsClient` via the `PerpsProvider` plugin SPI to route Lighter calls.

  - Bundled Go WASM signer with a persisted API-key store, signed withdrawals and transfers, and an auth-token model: a standard token plus a long-lived read-only token created and persisted through your storage adapter.

### Minor Changes

- [#29](https://github.com/lifinance/perps-sdk/pull/29) [`c80a93b`](https://github.com/lifinance/perps-sdk/commit/c80a93b316dfc56072dc87617bf7a8b280cdcfd1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Unify the account-summary surface on a single `getAccountSummary` name. The provider-interface method, the `PerpsClient` method, and both providers' standalone exports (formerly `getPortfolioSummary`, `summarizeHyperliquidAccount`, and `summarizeLighterAccount`) are now all named `getAccountSummary`. The result type `AccountSummary` is unchanged. This is a rename only — no behavioural change.

### Patch Changes

- Updated dependencies [[`7810be5`](https://github.com/lifinance/perps-sdk/commit/7810be57709a875c0be520c66d0457cc8b551f4c), [`7810be5`](https://github.com/lifinance/perps-sdk/commit/7810be57709a875c0be520c66d0457cc8b551f4c), [`c80a93b`](https://github.com/lifinance/perps-sdk/commit/c80a93b316dfc56072dc87617bf7a8b280cdcfd1)]:
  - @lifi/perps-sdk@1.0.0
  - @lifi/perps-types@1.0.0
