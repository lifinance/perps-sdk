# @lifi/perps-sdk

## 39.5.0

### Minor Changes

- [#885](https://github.com/lifinance/perps-sdk/pull/885) [`6dc67c5`](https://github.com/lifinance/perps-sdk/commit/6dc67c544e768b84928da2c240b416689e963625) Thanks [@Kayanski](https://github.com/Kayanski)! - The new method `PerpsClient.updatePositionTpSl` moves the take profit and stop loss of an open position to a desired state. The SDK selects the modify, place, and cancel actions from the provider rules, so a client does not need venue-specific rules. The result tells a client about no change, success, partial completion, failure, and an indeterminate result.

## 39.4.0

### Minor Changes

- [#886](https://github.com/lifinance/perps-sdk/pull/886) [`91f3209`](https://github.com/lifinance/perps-sdk/commit/91f32092941fbff497eabd27f7981b1e5c9d7044) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter returns `MarketSettings.isDefault: true` when the account has no saved setting and `marginMode` and `leverage` hold the market defaults.

### Patch Changes

- Updated dependencies [[`91f3209`](https://github.com/lifinance/perps-sdk/commit/91f32092941fbff497eabd27f7981b1e5c9d7044)]:
  - @lifi/perps-types@33.4.0

## 39.3.0

### Minor Changes

- [#865](https://github.com/lifinance/perps-sdk/pull/865) [`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read venue fees for each market, use optional builder fee side rules, and show the Lighter builder fee separately from the total fee.

  Extended, Hyperliquid, and Ondo remove the public constants `EXTENDED_BASE_FEE_TIER`, `HYPERLIQUID_FEE_TIER_FALLBACK`, and `ONDO_BASE_FEE_TIER`, respectively. Use `getBaseFeeTier` for the public base tier or `PerpsClient.getFeeTierForMarket` for the market rate for an account.

- [#869](https://github.com/lifinance/perps-sdk/pull/869) [`78a00ad`](https://github.com/lifinance/perps-sdk/commit/78a00ad84b10181ad1d35342716278869af16fc5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional validation hook for provider plugins. Lighter and Extended reject mismatched deposits. Hyperliquid rejects mismatched withdrawals and asset sends before the wallet signs.

### Patch Changes

- [#868](https://github.com/lifinance/perps-sdk/pull/868) [`910ea62`](https://github.com/lifinance/perps-sdk/commit/910ea6256216f964f492a51f39ebf3a7092eda49) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Validate LI.FI meta action responses before the wallet switches chains or signs.

- [#871](https://github.com/lifinance/perps-sdk/pull/871) [`570670e`](https://github.com/lifinance/perps-sdk/commit/570670ec001e83d37df8838ba0eb5b1e3ccc442d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Reject automatic provider setup responses that contain a different action before any step runs.

- [#872](https://github.com/lifinance/perps-sdk/pull/872) [`daa8d66`](https://github.com/lifinance/perps-sdk/commit/daa8d6666d986def53f3f75691437029507bd88d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - For a confirmed `rawTransfer` or `venueDeposit` to an existing account without a provider status read, return `sent` with the transaction hash, not `credited`.

- Updated dependencies [[`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716)]:
  - @lifi/perps-types@33.2.0

## 39.2.0

### Minor Changes

- [#857](https://github.com/lifinance/perps-sdk/pull/857) [`b8b6c7e`](https://github.com/lifinance/perps-sdk/commit/b8b6c7e77683186634fd15b6686907fe48db842f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose `userRejected: true` on the deposit run and its failed step, even when the SDK keeps the run for a resume.

- [#858](https://github.com/lifinance/perps-sdk/pull/858) [`540d272`](https://github.com/lifinance/perps-sdk/commit/540d272c3a40197aa5d6259140cda57c74353888) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional `portfolio.historyRanges` rule and use the full SDK range list when the backend omits it.

### Patch Changes

- [#853](https://github.com/lifinance/perps-sdk/pull/853) [`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007) Thanks [@philippzentner](https://github.com/philippzentner)! - Use TypeScript 7 through TSRS to build the CommonJS, ESM, and declaration files. The package entry points stay the same.

- [#851](https://github.com/lifinance/perps-sdk/pull/851) [`baea5f4`](https://github.com/lifinance/perps-sdk/commit/baea5f4ab9bdfe826566d635b47041317101bc5a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The `format*` functions now write all digits and the minus and plus signs of the `locale` option. Before, they wrote the fraction digits and the signs as ASCII text. For example, `formatNumber('-1234.5', { locale: 'sv-SE' })` gives `−1 234,50` with U+2212 MINUS SIGN.

- Updated dependencies [[`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007), [`540d272`](https://github.com/lifinance/perps-sdk/commit/540d272c3a40197aa5d6259140cda57c74353888), [`1414282`](https://github.com/lifinance/perps-sdk/commit/141428228e944b0d73f1acd01fd1a48cce31f23c)]:
  - @lifi/perps-types@33.1.0

## 39.1.0

### Minor Changes

- [#844](https://github.com/lifinance/perps-sdk/pull/844) [`9eae772`](https://github.com/lifinance/perps-sdk/commit/9eae772a983c04f338d140523b9e78d1413bc5f0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `planDeposit` denies the `polymerStandard` bridge in each LI.FI route request: the refuel, the funding swap, and the LI.FI swap. This bridge settles in about 18 minutes, and that time is too long for a perps deposit.

  - The new `DEPOSIT_DENIED_BRIDGES` constant holds the deny list.
  - `planDeposit` rejects a caller route in `params.route` with `ValidationError` when a step or an included step of the route uses a denied bridge.
  - `planDeposit` takes the first recommended route that uses no denied bridge. When every recommended route uses one, it throws `RouteNotFound`.
  - The check reads the `tool` and the `toolDetails.key` of each step, with no case difference. `DEPOSIT_DENIED_BRIDGES` is frozen.

- [#845](https://github.com/lifinance/perps-sdk/pull/845) [`6f7f014`](https://github.com/lifinance/perps-sdk/commit/6f7f014f01836a42a4ce4475eb8de5e72cb39625) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `bpsToFraction` and `fractionToBps` with their `safe` forms. The two helpers change a `DecimalString` between basis points and a fraction with exact decimal arithmetic.

## 39.0.0

### Major Changes

- [#839](https://github.com/lifinance/perps-sdk/pull/839) [`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsProviderPlugin` has no `triggerOrders` member. The Hyperliquid, Lighter, Lighter RH, Ondo, and Extended providers do not declare it. Read the TP/SL rules of a provider from `Provider.rules.orders.trigger`, which `getProviders` gives. `LIGHTER_MARKET_SLIPPAGE_PERCENT` stays exported.

- [#840](https://github.com/lifinance/perps-sdk/pull/840) [`409c8aa`](https://github.com/lifinance/perps-sdk/commit/409c8aa7d28a33be8db66aa3ed5809217c319a40) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PlaceOrderParams` has no `leverage`, `marginMode`, or `initialMarginFractionBps`. An order does not change the leverage settings of a market. `UpdateLeverageParams` keeps the three fields, and `UPDATE_LEVERAGE` works as before.

  - `@lifi/perps-types`: the `PLACE_ORDER` params have no leverage settings.
  - `@lifi/perps-sdk`: the `placeOrder` params have no `leverage` or `marginMode`.
  - Lighter and Lighter RH add `initialMarginFractionBps` only to an `UPDATE_LEVERAGE` request.

  Action: send `UPDATE_LEVERAGE` through `execute` before `placeOrder` when the order needs a different leverage or margin mode.

### Patch Changes

- Updated dependencies [[`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9), [`056f465`](https://github.com/lifinance/perps-sdk/commit/056f46502c99461229c54fa7d1a944a55a6d82db), [`409c8aa`](https://github.com/lifinance/perps-sdk/commit/409c8aa7d28a33be8db66aa3ed5809217c319a40)]:
  - @lifi/perps-types@33.0.0

## 38.0.0

### Major Changes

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

- [#820](https://github.com/lifinance/perps-sdk/pull/820) [`155402b`](https://github.com/lifinance/perps-sdk/commit/155402ba719dded18a2ff03d0637f059014b85d8) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `Provider.rules`, a `ProviderRuleSet` that holds the static venue rules from `/providers`. `Provider` no longer has `minDepositUsd`, `minOrderValueUsd`, `minReduceOrderValueUsd`, `minWithdrawalUsd`, `depositFeeUsd`, `withdrawalFeeUsd`, `leveragePrecision`, or `funding`. Read the transfer values from `rules.transfers`, the leverage precision from `rules.margin.leveragePrecision`, and the funding cadence from `rules.funding`. `Market` now holds `minOrderValueUsd` and `minReduceOrderValueUsd` for perps and spot markets, and `rules.orders.minOrderValueScope` names the orders that the minimum applies to. Hyperliquid `getWithdrawableBalances` reads the withdrawal fee from `rules.transfers.withdrawalFeeUsd`.

### Minor Changes

- [#815](https://github.com/lifinance/perps-sdk/pull/815) [`7e268dd`](https://github.com/lifinance/perps-sdk/commit/7e268dd1d89572896fbc7b7a9dcb521016c4c18a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `PerpsClient.executeDeposit`, `PerpsClient.resumeDeposit`, and `PerpsClient.getPendingDeposit`. They run the steps of a `ready` `DepositPlan` with the configured `userWallet` and `switchChain` hook, and report each change as a serializable `DepositRunState`.

  - A `lifiSwap`, `refuel`, or `fundingSwap` step runs through `@lifi/sdk` `executeRoute` and completes when LI.FI `/status` is `DONE`.
  - A `rawTransfer` step sends an ERC-20 `transfer` and completes at its receipt.
  - A `venueDeposit` step runs the venue `DEPOSIT` action and completes at its receipt. Its `legs` hold the `SignActionProgress` of each transaction.
  - After the last step the phase is `sent`. The runner then polls `getDepositStatus` and sets `credited` or `failed`. A `lifiSwap` final step is `credited` when LI.FI reports `DONE`. A plan that creates the account is `credited` when the venue reports the account.
  - When `plan.createsAccount` is `true`, the runner also waits until `accountExists` is `true` and sets `accountCreated: true`.
  - The new `PerpsClientOptions.storage` (default: `localStorageAdapter`) holds a run that is not `credited` or `failed`. `getPendingDeposit` reads it, and `resumeDeposit` continues it without a second broadcast of a sent transaction. A record older than `DEPOSIT_RUN_MAX_AGE_MS` is dropped only when no step completed or broadcast a transaction.
  - An aborted `signal` stops the polling and keeps the saved state.
  - Each step checks that the user wallet holds `plan.address` before a broadcast. One client runs one deposit per provider and address at a time.

  A `ready` `DepositPlan` now carries its `provider` and `address`.

  `@lifi/sdk-provider-ethereum` (`^4.2.12`) is a new optional peer dependency of `@lifi/perps-sdk`. Action: install it with `@lifi/sdk` to call `executeDeposit` or `resumeDeposit`. It depends on one exact `@lifi/sdk` version, for example `4.2.12` on `4.12.1`. Install that same `@lifi/sdk` version, so that one copy of `@lifi/sdk` runs. Other features do not need it.

- [#809](https://github.com/lifinance/perps-sdk/pull/809) [`c20bbc9`](https://github.com/lifinance/perps-sdk/commit/c20bbc9a4638b0d3fcf0b79ca0c7a25d12e4dce7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `PerpsClient.onSetupStale(listener)`. The client calls the listener when a venue refuses a write with a code in `SETUP_STALE_ERROR_CODES`, so a consumer can mark the cached setup result as stale. The client logs listener failures without interrupting the write. Concurrent `checkSetup()` calls for the same provider and address share one result.

### Patch Changes

- [#805](https://github.com/lifinance/perps-sdk/pull/805) [`a39bf23`](https://github.com/lifinance/perps-sdk/commit/a39bf23b9d1a9ce7fbef237888cedf5a3e9b80a5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo now implements `getDepositStatus`. The read finds the wallet deposits whose `txid` equals `txHash` on the same chain. It gives `PENDING` while any of them is pending, and `CREDITED` when all of them are confirmed. It gives `undefined` for an empty `txHash`, when no deposit matches, or when no session exists. The Ondo wire `chainId` resolves in its slug form and in its numeric form. Each Ondo `DepositActivity` row now carries `txHash` and `status`: `pending` maps to `PENDING`, and `confirmed` maps to `CREDITED`.

- Updated dependencies [[`155402b`](https://github.com/lifinance/perps-sdk/commit/155402ba719dded18a2ff03d0637f059014b85d8), [`79286d9`](https://github.com/lifinance/perps-sdk/commit/79286d9f84f5af1a699c58e29e3c63175956bf60)]:
  - @lifi/perps-types@32.0.0

## 37.1.0

### Minor Changes

- [#764](https://github.com/lifinance/perps-sdk/pull/764) [`2cf13e4`](https://github.com/lifinance/perps-sdk/commit/2cf13e47eeb76c1ce9983a4f5bfa709fc065ecdf) Thanks [@Kayanski](https://github.com/Kayanski)! - A WebSocket channel open that fails no longer leaves a wire subscription that each reconnect sends again.

  - **perps-sdk**: add `WsProviderBase.openWires`. It registers the wire subscriptions of a channel and waits for the socket. If one of these steps fails, it runs the release of the channel and rethrows the error.
  - **perps-sdk-provider-hyperliquid**: the `positions` and `accountSummary` channels, and the channels with one wire subscription, use `openWires`. Before this change, a failed `rws.ready()` kept the subscription and the `clearinghouseRefs` count, so the SDK never sent the unsubscribe frame.

### Patch Changes

- [#752](https://github.com/lifinance/perps-sdk/pull/752) [`104abef`](https://github.com/lifinance/perps-sdk/commit/104abefd5adcc911c6ddc6109846908763c9d870) Thanks [@Kayanski](https://github.com/Kayanski)! - `checkSetup` stages the setup of a provider that declares a `CREATE_ACCOUNT` step even when `accountExists` reports `false`, as it does for SIWE providers. Such a provider (Extended) opens the account during setup, before any deposit, so the deposit-first gate would leave a new user with no way to create the account.

- Updated dependencies [[`774aafb`](https://github.com/lifinance/perps-sdk/commit/774aafbb6efe9d1ceaee105457fb982fe6c66f56), [`fdfa5da`](https://github.com/lifinance/perps-sdk/commit/fdfa5da8941d5d08e502f1fe3e967931994822a5), [`e8cc8b1`](https://github.com/lifinance/perps-sdk/commit/e8cc8b183d5c414d8fa5b625b0355832c6b70c57)]:
  - @lifi/perps-types@31.1.0

## 37.0.0

### Major Changes

- [#788](https://github.com/lifinance/perps-sdk/pull/788) [`f8bcdf3`](https://github.com/lifinance/perps-sdk/commit/f8bcdf39ac656a40ae9fc645c29128e5c21f3b00) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Order consumers must handle `null` in `filledSize`. Hyperliquid reports `null` for a reduce-only order when its size can reflect a reduction rather than a trade. A size reduction alone no longer gives a partial fill.

### Minor Changes

- [#794](https://github.com/lifinance/perps-sdk/pull/794) [`998b33c`](https://github.com/lifinance/perps-sdk/commit/998b33cb446a304176db9c23e50962e59aacc65f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `LocalJSONFileAdapter` for Node.js scripts that store SDK credentials in a local JSON file.

### Patch Changes

- Updated dependencies [[`f8bcdf3`](https://github.com/lifinance/perps-sdk/commit/f8bcdf39ac656a40ae9fc645c29128e5c21f3b00)]:
  - @lifi/perps-types@31.0.0

## 36.5.0

### Minor Changes

- [#786](https://github.com/lifinance/perps-sdk/pull/786) [`159c5af`](https://github.com/lifinance/perps-sdk/commit/159c5af283bd31acd1f6586c32d95c776471b9cf) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the `DepositStatus` enum, optional `txHash` and `status` fields on `DepositActivity`, an optional `getDepositStatus` provider method, and `PerpsClient.getDepositStatus`.

### Patch Changes

- [#785](https://github.com/lifinance/perps-sdk/pull/785) [`81f373d`](https://github.com/lifinance/perps-sdk/commit/81f373d59975765283f7f7a0a25fbea11bc99e70) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Keep support for viem `2.57.11` and accept `^2.57.17`, which starts with the fix for Hyperliquid EIP-712 signing.

- Updated dependencies [[`7a1c3f3`](https://github.com/lifinance/perps-sdk/commit/7a1c3f39cc3cc2c7d35b794fcf55a9accf892369), [`a78be88`](https://github.com/lifinance/perps-sdk/commit/a78be8873904a3c1c1f4a222888bc467c0410c4a), [`159c5af`](https://github.com/lifinance/perps-sdk/commit/159c5af283bd31acd1f6586c32d95c776471b9cf)]:
  - @lifi/perps-types@30.6.0

## 36.4.0

### Minor Changes

- [#782](https://github.com/lifinance/perps-sdk/pull/782) [`dd62b4d`](https://github.com/lifinance/perps-sdk/commit/dd62b4d83deb68216cad72dc68de560ba8b92315) Thanks [@mmioana](https://github.com/mmioana)! - Add `formatCompactNumber`, a compact `K`/`M`/`B` formatter with no currency symbol, and a `trimZeros` option that drops trailing fraction zeros from `formatNumber` and `formatCompactNumber`.

## 36.3.1

### Patch Changes

- [#772](https://github.com/lifinance/perps-sdk/pull/772) [`e3cd6d9`](https://github.com/lifinance/perps-sdk/commit/e3cd6d92714b05740117016991640e5ddee0cd73) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `calculateOrderAmounts` rounds a derived margin up at 40 decimal places, so a caller that holds this margin gets the same order size.

## 36.3.0

### Minor Changes

- [#767](https://github.com/lifinance/perps-sdk/pull/767) [`7126499`](https://github.com/lifinance/perps-sdk/commit/7126499044def1ef0d822e05be77aee6f23a865a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `getMarginHealth` to the client and to the Hyperliquid, Lighter, Lighter RH, and Ondo providers. It gives the current cross-margin ratio and the venue liquidation threshold as a `MarginHealth`.

- [#768](https://github.com/lifinance/perps-sdk/pull/768) [`c1e1cf9`](https://github.com/lifinance/perps-sdk/commit/c1e1cf96f5d825c68f18dd8599e67a65a20ac1e7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the opt-in `bounds` to `getPortfolioHistory`: an inclusive `start` and `end` in Unix milliseconds. A bounded read returns the latest valid sample at or before `start` as `PortfolioHistoryResponse.opening`, when the venue has one, and only the samples after `start` through `end` as `points`. `pnl` and `netTransfers` are relative to the first returned sample, and an absent `opening` never means a zero balance. Lighter and Lighter RH read `/api/v1/pnl` from one bucket before `start` through `end`, at the earliest from 0, with `count_back` plus one for the finite ranges. Hyperliquid and Ondo take the opening from the native preset, or from the narrowest wider preset of the same scope that has one. A wider preset the SDK cannot join or read is skipped with a warning. `@lifi/perps-types` adds `PortfolioHistoryBounds`, and `@lifi/perps-sdk` exports `buildPortfolioHistoryWindow`. A request without `bounds` keeps its behavior.

### Patch Changes

- Updated dependencies [[`7126499`](https://github.com/lifinance/perps-sdk/commit/7126499044def1ef0d822e05be77aee6f23a865a), [`c1e1cf9`](https://github.com/lifinance/perps-sdk/commit/c1e1cf96f5d825c68f18dd8599e67a65a20ac1e7)]:
  - @lifi/perps-types@30.4.0

## 36.2.0

### Minor Changes

- [#756](https://github.com/lifinance/perps-sdk/pull/756) [`bd61377`](https://github.com/lifinance/perps-sdk/commit/bd613774c3d33f7982f4fafd7303c0b9ff627f69) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `isDecimalStringEqual` and `safeIsDecimalStringEqual` for exact decimal-string equality. The Hyperliquid, Lighter, and Ondo providers use them for their equality checks, and their results do not change.

## 36.1.0

### Minor Changes

- [#747](https://github.com/lifinance/perps-sdk/pull/747) [`a113ae9`](https://github.com/lifinance/perps-sdk/commit/a113ae94d35627995a4d49211e81034cea56844c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Send the exact native Lighter IMF on leverage actions and use it for order margin. `UpdateLeverageParams` and `PlaceOrderParams` accept an optional `initialMarginFractionBps`, the Lighter provider attaches the IMF to each `createAction` leverage request (a present value unchanged, else the half-up encoding of the leverage), `isLeverageEqual` compares a requested native IMF, `calculateOrderAmounts` takes the IMF as its exact margin rate, and `resolveExactLeverage` gives the formula leverage of a `MarketSettings` or `Position`. `resolveActionRequest` receives the caller's params.

### Patch Changes

- Updated dependencies [[`a113ae9`](https://github.com/lifinance/perps-sdk/commit/a113ae94d35627995a4d49211e81034cea56844c)]:
  - @lifi/perps-types@30.2.0

## 36.0.0

### Major Changes

- [#745](https://github.com/lifinance/perps-sdk/pull/745) [`8d1402c`](https://github.com/lifinance/perps-sdk/commit/8d1402c941dd9ca39a890ea3be59594bd57fa05e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Require provider-owned `calculateRoe`, `remarkPosition`, and leverage comparison against complete market settings.

  Replace the removed core SDK exports `isLeverageEqual`, `safeIsLeverageEqual`, and `remarkPosition` with bound-provider methods. The new `remarkPositionValues` export performs provider-independent mark arithmetic and clears stale ROE. `buildPosition` retains explicit `returnOnEquity` but no longer calculates it when absent; use `provider.calculateRoe(position)`.

  Lighter `Position.leverage` changes from a two-decimal calculation/display value to a one-decimal display value. The exact IMF remains in `initialMarginFractionBps`, an integer `DecimalString` measured in basis points. Position ROE uses that IMF rather than rounded leverage. Market settings retain request-compatible `leverage` and add `displayLeverage` and `initialMarginFractionBps`. Hyperliquid and Ondo retain their existing financial results.

  Lighter leverage comparison encodes the requested leverage as an integer IMF and compares it with `initialMarginFractionBps`. It does not impose order-submission precision limits or use rounded order and display leverage. Order-submission validation remains unchanged.

### Patch Changes

- Updated dependencies [[`8d1402c`](https://github.com/lifinance/perps-sdk/commit/8d1402c941dd9ca39a890ea3be59594bd57fa05e)]:
  - @lifi/perps-types@30.1.0

## 35.0.0

### Major Changes

- [#743](https://github.com/lifinance/perps-sdk/pull/743) [`7181eca`](https://github.com/lifinance/perps-sdk/commit/7181eca8a2ef22d3ccb6c7320ec175548ec2d8d3) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Require `PerpsProviderPlugin.isLeverageEqual` on every custom provider plugin. Hyperliquid and Ondo compare decimal values exactly. Lighter compares the stored integer IMF and rejects unsupported requested precision and zero IMF values.

## 34.0.1

### Patch Changes

- [#739](https://github.com/lifinance/perps-sdk/pull/739) [`47975b7`](https://github.com/lifinance/perps-sdk/commit/47975b791d571e7469d1c04fe6c0dfa04f6263e0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getMarkets`, `getMarketsContext`, and `getFundingAverages` with an empty `marketIds` list now return an empty result and send no request. Before this fix, the backend rejected the empty `marketIds=` parameter with an HTTP 400 error.

## 34.0.0

### Major Changes

- [#734](https://github.com/lifinance/perps-sdk/pull/734) [`44ec4bc`](https://github.com/lifinance/perps-sdk/commit/44ec4bc7846dccda7e21997cd602a40122c4ed1d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `MarketFundingAverages.rate` is a `Partial<Record<FundingWindow, DecimalString>>`. A window with no settled rate has no key, and the rate is not `null` or zero. A measured zero rate stays a decimal string, for example `'0'`. Code that reads a window rate must handle `undefined`. `getFundingAverages` returns the backend rates and the absent windows unchanged.

### Patch Changes

- Updated dependencies [[`44ec4bc`](https://github.com/lifinance/perps-sdk/commit/44ec4bc7846dccda7e21997cd602a40122c4ed1d)]:
  - @lifi/perps-types@30.0.0

## 33.2.0

### Minor Changes

- [#725](https://github.com/lifinance/perps-sdk/pull/725) [`d02fc2b`](https://github.com/lifinance/perps-sdk/commit/d02fc2b4a8df2fbdf5f430dec3b6e34fdb3dfcc7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Fill` has three optional fields for a closing fill: `closedSize`, `entryPrice` and `returnOnEquity`. Each provider sets them on `getFills` and on the `fills` stream. Lighter takes `realizedPnl` from the venue `ask_account_pnl` or `bid_account_pnl` when the trade row has it. On the `fills` stream, a frame waits for a maximum of `WS_FRAME_ENRICHMENT_TIMEOUT_MS` for its leverage read, and then emits without `returnOnEquity`. `@lifi/perps-sdk` exports `buildFill`, `calculateFillClosedSize` and `WS_FRAME_ENRICHMENT_TIMEOUT_MS`.

- [#722](https://github.com/lifinance/perps-sdk/pull/722) [`52d27cc`](https://github.com/lifinance/perps-sdk/commit/52d27cc08474627bbb7d2b92cf277efed7a6e685) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Report a reconnect replay send that throws `SetupRequired` or `Unauthorized` through the subscription `onError` callback, remove that wire from replay, and keep other accounts and public channels active. `WsProviderBase` exposes the protected `resolveChannelKeys` hook, which the Lighter and Ondo providers override. The Ondo provider cycles the connection on the last private release only when it sent a login on that connection.

- [#729](https://github.com/lifinance/perps-sdk/pull/729) [`91fb97a`](https://github.com/lifinance/perps-sdk/commit/91fb97a30fddccb609385dd03ac42b55c4ee8f69) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the funding types, the required `Provider.fundingHistoryRanges` field, the `getFundingAverages` and `getFundingHistory` reads of the settled funding rates, and the `annualizeFundingRate` utility.

### Patch Changes

- [#732](https://github.com/lifinance/perps-sdk/pull/732) [`23743d4`](https://github.com/lifinance/perps-sdk/commit/23743d41e3993fd81587290eb5bcbdbc515959d2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Use the decimal helpers in fill classification and rename the Lighter realized PnL helper. Fill results do not change.

- [#723](https://github.com/lifinance/perps-sdk/pull/723) [`90d810b`](https://github.com/lifinance/perps-sdk/commit/90d810bf5614c80291154d3f4c7ec9b8e6b947c6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - If a caller aborts a request with a custom reason or with `AbortSignal.timeout()`, the request rejects with `signal.reason`, not with `PerpsError(ServerError)`. For this cancel, `fetchWithRetry` does not call `shouldRetry` and does not wait for a retry delay. The new `isAbortRejection(error, signal)` export identifies a cancel. To tell a cancel from a failure, call `isAbortRejection`, not `error instanceof PerpsError`. The Hyperliquid order reads use the same check: if the explorer read fails, the orders return without explorer links, also when the signal aborts later.

- [#733](https://github.com/lifinance/perps-sdk/pull/733) [`163fec2`](https://github.com/lifinance/perps-sdk/commit/163fec287596e62e44219c45cc9d4a952a86a8db) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - A failed body read of a non-2xx response now rejects the request with the read error itself. An abort during the read rejects with the abort reason, also for a custom reason or a `TimeoutError`. A reset stream rejects with the stream error. Before this fix, the request rejected with a `PerpsError` from the HTTP status.

- Updated dependencies [[`d02fc2b`](https://github.com/lifinance/perps-sdk/commit/d02fc2b4a8df2fbdf5f430dec3b6e34fdb3dfcc7), [`91fb97a`](https://github.com/lifinance/perps-sdk/commit/91fb97a30fddccb609385dd03ac42b55c4ee8f69)]:
  - @lifi/perps-types@29.1.0

## 33.1.0

### Minor Changes

- [#705](https://github.com/lifinance/perps-sdk/pull/705) [`f9594b4`](https://github.com/lifinance/perps-sdk/commit/f9594b40b624442e76d112e33e00d707be108ca2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional subscription-error callback. Report venue authentication rejection without a change to socket status, stop rejected private feeds, and resolve current credentials for explicit subscriptions after recovery. `WsProviderBase` exposes `rejectChannel` and `wireSubs` to subclasses. The Ondo provider waits for the venue login acknowledgement and reports a missing acknowledgement as `TimeoutError`.

- [#709](https://github.com/lifinance/perps-sdk/pull/709) [`de22371`](https://github.com/lifinance/perps-sdk/commit/de22371eec3b6ddc25a71134f6dec1ba89f3d347) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Declare the optional `assetId` market context on `ModifyOrdersParams`. Use the order's opaque `market.id`, not a display symbol.

### Patch Changes

- Updated dependencies [[`08776f0`](https://github.com/lifinance/perps-sdk/commit/08776f00e6cb485bf7916205c25cd1729e377339), [`09c13fc`](https://github.com/lifinance/perps-sdk/commit/09c13fcecd74cc9c8692a1129651f35afed0d30a), [`0a124cd`](https://github.com/lifinance/perps-sdk/commit/0a124cdd1b3384c1aaf2170c8d8d8844fcfd0eaf), [`d7f06c6`](https://github.com/lifinance/perps-sdk/commit/d7f06c652528b9d5271e281d35780da66c9c583b)]:
  - @lifi/perps-types@29.0.0

## 33.0.1

### Patch Changes

- [#718](https://github.com/lifinance/perps-sdk/pull/718) [`d959e5a`](https://github.com/lifinance/perps-sdk/commit/d959e5a50443ca86d8ef69db85b41a5a94abe0de) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position.returnOnEquity` uses the entry notional ÷ the current leverage: `unrealizedPnl ÷ (|size| × entryPrice ÷ leverage) × 100`. `buildPosition` and `remarkPosition` calculate it with `calculateInitialMarginRoe`, so margin that the user adds to an isolated position does not change it. The Hyperliquid mapper passes the venue `returnOnEquity` as a percent, and `HlPosition` declares it. Hyperliquid and Ondo use the same formula for their venue figure.

  `buildPosition` omits calculated ROE when PnL is not decimal, or size, entry price, or leverage is not positive.
  `remarkPosition` applies the same rule.

  Hyperliquid warns once per market when a present venue ROE is not decimal, then uses the calculated fallback when inputs permit.

- Updated dependencies [[`d959e5a`](https://github.com/lifinance/perps-sdk/commit/d959e5a50443ca86d8ef69db85b41a5a94abe0de)]:
  - @lifi/perps-types@28.0.1

## 33.0.0

### Major Changes

- [#711](https://github.com/lifinance/perps-sdk/pull/711) [`8342127`](https://github.com/lifinance/perps-sdk/commit/834212751d932dfe81f8502d714316da08cf396a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `MarketContext.midPrice` is optional. An absent `midPrice` means that the source gives no order-book midpoint in that message. Code that reads `midPrice` must handle `undefined`. The Hyperliquid and Lighter providers set `midPrice` as before.

### Minor Changes

- [#712](https://github.com/lifinance/perps-sdk/pull/712) [`c2a413a`](https://github.com/lifinance/perps-sdk/commit/c2a413abce7635c1b2148767654c2e31f7efd8ac) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The `marketsContext` channel delivers a maximum of one event each `WS_MARKETS_CONTEXT_INTERVAL_MS` (1,000 ms) for each provider. The first event after the channel opens is immediate. Wire frames inside the gap coalesce, and the newest context map is delivered when the gap ends. `WsProviderBase.emitMarketsContext` holds the one implementation. The `marketContext` channel and all other channels have no limit.

- [#713](https://github.com/lifinance/perps-sdk/pull/713) [`be3da03`](https://github.com/lifinance/perps-sdk/commit/be3da034991fa396ada33b4e963880d609cd3c20) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position` has four optional fields: `positionValue`, `returnOnEquity`, `effectiveLeverage` and `liquidationDistance`.
  Each provider sets them on REST reads and on the `positions` stream.
  `effectiveLeverage` and `liquidationDistance` use half-up rounding to two decimal places.
  `buildPosition` removes stale calculated leverage and distance, and omits distance for nonpositive liquidation prices.

  `remarkPosition` recalculates fields for a live mark with the input snapshot's margin.
  It preserves snapshot PnL when the entry price or size cannot support recalculation.

### Patch Changes

- Updated dependencies [[`8342127`](https://github.com/lifinance/perps-sdk/commit/834212751d932dfe81f8502d714316da08cf396a), [`be3da03`](https://github.com/lifinance/perps-sdk/commit/be3da034991fa396ada33b4e963880d609cd3c20)]:
  - @lifi/perps-types@28.0.0

## 32.0.0

### Major Changes

- [#707](https://github.com/lifinance/perps-sdk/pull/707) [`1230b65`](https://github.com/lifinance/perps-sdk/commit/1230b6517f9c27b6ce53a195a4d9107aa076f44a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `PerpsWsClient.subscribeStatus` for passive, provider-specific socket observation. Custom `WsProvider` implementations must supply the required `subscribeStatus` method. `WsProviderBase` supplies it for all built-in providers.

## 31.1.1

### Patch Changes

- [#695](https://github.com/lifinance/perps-sdk/pull/695) [`e0a0e16`](https://github.com/lifinance/perps-sdk/commit/e0a0e165d94d3f756dee4a19e1dd2c5e54a62f37) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Document global and provider-scoped notices on `getMeta`. `getMeta` returns the extended `Notice` contract through the existing entry point.

- Updated dependencies [[`e0a0e16`](https://github.com/lifinance/perps-sdk/commit/e0a0e165d94d3f756dee4a19e1dd2c5e54a62f37)]:
  - @lifi/perps-types@27.2.0

## 31.1.0

### Minor Changes

- [#667](https://github.com/lifinance/perps-sdk/pull/667) [`48c302f`](https://github.com/lifinance/perps-sdk/commit/48c302f5813d4c2b7166f5f976548c42e9134618) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsProviderPlugin.onExecuteResults` can resolve to `'retry'`. When every result is `Failed`, `PerpsClient` then creates, signs and executes the action one more time. It retries at most one time for each `execute` call.

  Ondo HMAC signing stamps `Date.now() + driftMs`. After Ondo refuses a timestamp with `NonceExpired`, the Ondo provider reads `serverTime` from `GET /status`, stores the signed drift in the provider storage, and asks for one retry. If the read fails, the original refusal is the result. Thus Ondo accepts orders from a device clock that runs ahead of or behind the Ondo clock.

## 31.0.0

### Major Changes

- [#686](https://github.com/lifinance/perps-sdk/pull/686) [`13dcf3c`](https://github.com/lifinance/perps-sdk/commit/13dcf3c7cec2aa660d7545b2ae37d6942a417d47) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `MarketContext` has a required `provider` field, because a `marketId` is unique only within one provider. The Hyperliquid, Lighter, and Ondo WS providers set `provider` to the provider key of the instance on each `marketsContext` and `marketContext` emit. The `mapMarketContext` functions of the Hyperliquid and Lighter providers take the provider key as their first argument.

### Patch Changes

- Updated dependencies [[`13dcf3c`](https://github.com/lifinance/perps-sdk/commit/13dcf3c7cec2aa660d7545b2ae37d6942a417d47)]:
  - @lifi/perps-types@27.0.0

## 30.0.0

### Major Changes

- [#688](https://github.com/lifinance/perps-sdk/pull/688) [`71ba993`](https://github.com/lifinance/perps-sdk/commit/71ba993b7c25a6c36dacc3e08f92c5371ef288c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `viem` is now a required peer dependency, limited to `>=2.57.11 <2.57.12`. Install `viem@2.57.11` in your app. `viem` 2.57.12 and later reject the Hyperliquid `HyperliquidTransaction:*` EIP-712 type names, so user-signed Hyperliquid actions fail before the wallet signs.

## 29.3.0

### Minor Changes

- [#684](https://github.com/lifinance/perps-sdk/pull/684) [`59ceada`](https://github.com/lifinance/perps-sdk/commit/59ceada74d3183dff6775838f5d0a4fd482e647e) Thanks [@mmioana](https://github.com/mmioana)! - Add a shared spot category id and an order direction label.

  - `@lifi/perps-types` exports `SPOT_CATEGORY_ID` and the type `OrderSideLabel`.
  - `@lifi/perps-sdk` exports `isSpotCategory(categoryId)` and `orderSideLabel(side, market)`. `orderSideLabel` returns an `OrderSideLabel`: `'Buy'` or `'Sell'` on a spot market, and `'Long'` or `'Short'` on a perp market.
  - The Hyperliquid and Lighter providers use `SPOT_CATEGORY_ID` and `isSpotCategory`.

  Migration: `@lifi/perps-sdk-provider-lighter` does not export `LIGHTER_SPOT_CATEGORY_ID`. Replace `LIGHTER_SPOT_CATEGORY_ID` with `SPOT_CATEGORY_ID` from `@lifi/perps-types`.

### Patch Changes

- Updated dependencies [[`59ceada`](https://github.com/lifinance/perps-sdk/commit/59ceada74d3183dff6775838f5d0a4fd482e647e)]:
  - @lifi/perps-types@26.1.0

## 29.2.0

### Minor Changes

- [#662](https://github.com/lifinance/perps-sdk/pull/662) [`13800b6`](https://github.com/lifinance/perps-sdk/commit/13800b61e697250792e2b4b68d472661086644ff) Thanks [@laurentsenta](https://github.com/laurentsenta)! - Add a helper to calculate ROE from initial margin at entry.

## 29.1.0

### Minor Changes

- [#678](https://github.com/lifinance/perps-sdk/pull/678) [`aa44edb`](https://github.com/lifinance/perps-sdk/commit/aa44edb79828f257e9fc7f8ef3057d6ae05cf250) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `estimateOrderLiquidationPrice` and `safeEstimateOrderLiquidationPrice`. They hold the margin mode check, the side check, and the mapping from `LiquidationEstimateParams.position` to the open position. A `position` without a `size` now throws a `ValidationError` that names `size` and `position`.

## 29.0.0

### Major Changes

- [#668](https://github.com/lifinance/perps-sdk/pull/668) [`7e36201`](https://github.com/lifinance/perps-sdk/commit/7e362012ac6f95297d481cd9b256506bbf68478f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position.liquidationPrice` is optional. An absent value means that the venue gives no liquidation price. The Hyperliquid provider leaves it absent for a `null` or empty `liquidationPx`, and does not give `'0'`.

  `LiquidationEstimateParams` has a required `marginMode`, an optional `size`, and an optional `position`. `estimateLiquidationPrice` takes an optional `size` and `current` position, and blends the order into that position. The Hyperliquid `calculateLiquidationPrice` takes `(params, maxLeverage)`. It gives `undefined` for a cross order or a cross position, and for an order against the side of the position. For an isolated add, it blends the order into the open position.

- [#672](https://github.com/lifinance/perps-sdk/pull/672) [`f9352a7`](https://github.com/lifinance/perps-sdk/commit/f9352a7ef957a894f732d7c39fee436146326424) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - BREAKING: the `DepositFlow` kind `firstDepositPipeline` is now `venueDepositPipeline`, and the type `DepositFlowFirstDepositPipeline` is now `DepositFlowVenueDepositPipeline`. The name covers a venue `DEPOSIT` pipeline for an address with or without an account. Compare `flow.kind` with `'venueDepositPipeline'`, and import `DepositFlowVenueDepositPipeline`.

- [#673](https://github.com/lifinance/perps-sdk/pull/673) [`4b814fa`](https://github.com/lifinance/perps-sdk/commit/4b814fa0207bbdf51d27d04248d0d50027cb7d0b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `Position.liquidationPrice` is optional. An absent value means that the venue gives no liquidation price. The Lighter provider leaves it absent for a zero or empty `liquidation_price`, and does not give `'0'`.

- [#674](https://github.com/lifinance/perps-sdk/pull/674) [`a2d775d`](https://github.com/lifinance/perps-sdk/commit/a2d775ddd25053b26cc8cbb4d9a4148b00d56f41) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LiquidationEstimateParams` has a required `marginMode`, an optional `size`, and an optional `position`. `estimateLiquidationPrice` takes an optional `size` and `current` position, and blends the order into that position. `estimateLiquidationPriceAtMarketRate`, which is the Lighter and Ondo `estimateLiquidationPrice`, gives `undefined` for a cross order or a cross position, and for an order against the side of the position. For an isolated add, it blends the order into the open position, with `position.marginUsed` as the collateral.

### Patch Changes

- [#666](https://github.com/lifinance/perps-sdk/pull/666) [`5969841`](https://github.com/lifinance/perps-sdk/commit/59698419801029ae242b96b8530cd1a474a2d35a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `lighterDepositFlow` returns `venueDepositPipeline` for an existing Lighter Robinhood account. The venue `DEPOSIT` action then credits the USDG on Robinhood Chain to the account, and a USDG source needs no swap. The `DepositFlowVenueDepositPipeline` TSDoc describes this case.

- Updated dependencies [[`c762ed9`](https://github.com/lifinance/perps-sdk/commit/c762ed9abbd33c97e24fc56b8c5d99a336d9e6bc), [`5dd8643`](https://github.com/lifinance/perps-sdk/commit/5dd8643c3a2298eaa9e7836750b98459df3e633c), [`7e36201`](https://github.com/lifinance/perps-sdk/commit/7e362012ac6f95297d481cd9b256506bbf68478f), [`4b814fa`](https://github.com/lifinance/perps-sdk/commit/4b814fa0207bbdf51d27d04248d0d50027cb7d0b)]:
  - @lifi/perps-types@26.0.0

## 28.1.0

### Minor Changes

- [#656](https://github.com/lifinance/perps-sdk/pull/656) [`171959c`](https://github.com/lifinance/perps-sdk/commit/171959c8be22e2bfe788389e0c1dbd1963811c14) Thanks [@mmioana](https://github.com/mmioana)! - `formatCompactUsd` accepts two new options, `significantDigits` and `compactFrom`. For example, `formatCompactUsd(84559.55, { rounding: 'floor', significantDigits: 3, compactFrom: '10000' })` gives `$84.5K`, and a value below `compactFrom` shows in full. `significantDigits` applies to the full compact number, so one digit with `rounding: 'floor'` changes 84,559 to `$80K`.

  Changes to the current output:

  - `formatCompactUsd` now uses the `rounding` option. With `rounding: 'floor'`, 84,559.55 gives `$84.55K`, not `$84.56K`.
  - A value below 1000 renders the same as with `formatUsd`. It uses the locale decimal separator, and a value that rounds to zero shows no `-` sign.
  - The compact number also uses the locale. With `de-DE`, 84,559.55 gives `$84,56K`. A compact number of 1000 or more in the billions tier has grouping, for example `$1,234.00B`.
  - The suffix is chosen after the rounding. 999,999.999 gives `$1.00M`, not `$1000.00K`.

## 28.0.0

### Major Changes

- [#650](https://github.com/lifinance/perps-sdk/pull/650) [`56d5805`](https://github.com/lifinance/perps-sdk/commit/56d5805658edbf666c941160b749a78f6d8d622e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `TriggerOrderInput` has a required `type` (`MARKET` or `LIMIT`), and `ModifyOrderInput` has an optional `type`. `limitPrice` is the price limit of the execution for both types. `slippagePercent` is removed from both inputs. `PerpsProviderPlugin` has an optional `triggerOrders` member with the TP/SL settings of the provider. Calculate the slippage-adjusted limit price of a market trigger leg with `calculateSlippagePrice` and `snapOrderPrice`.

### Patch Changes

- Updated dependencies [[`56d5805`](https://github.com/lifinance/perps-sdk/commit/56d5805658edbf666c941160b749a78f6d8d622e)]:
  - @lifi/perps-types@25.0.0

## 27.2.0

### Minor Changes

- [#647](https://github.com/lifinance/perps-sdk/pull/647) [`9978c9e`](https://github.com/lifinance/perps-sdk/commit/9978c9e2acaf47e43c47d9e09e9c06ecb3c462fc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Send `x-perps-provider: <provider>` on each perps API request that is scoped to a provider, so the LI.FI edge can route the request to a cluster that the provider accepts. A request with no provider sends no header. A browser preflights this header. Do not release this version to a consumer before the `lifi-perps-backend` change that adds `x-perps-provider` to the CORS `allowedHeaders` is live in production.

## 27.1.0

### Minor Changes

- [#632](https://github.com/lifinance/perps-sdk/pull/632) [`e4cf58a`](https://github.com/lifinance/perps-sdk/commit/e4cf58a0f1a9c48adf40e38262bbc1ae9eec3c5e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `safeSnapOrderPrice`, which gives `undefined` with one warning per market where `snapOrderPrice` throws, and `calculateAverageFillPrice`, which gives the exact size-weighted average price of a list of fills.

## 27.0.0

### Major Changes

- [#627](https://github.com/lifinance/perps-sdk/pull/627) [`9c62621`](https://github.com/lifinance/perps-sdk/commit/9c6262198924c1f246ae4be9e0a530ea6713f458) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `ActionResult` is one flat type. Remove the `refused` field. A `Failed` result means the venue refused the action. Add `isSubmittedOrAccepted` and `CHECK_ACCOUNT_BEFORE_RETRY_TEXT`. Every `Indeterminate` error ends with that advice.

### Patch Changes

- Updated dependencies [[`9c62621`](https://github.com/lifinance/perps-sdk/commit/9c6262198924c1f246ae4be9e0a530ea6713f458)]:
  - @lifi/perps-types@24.0.0

## 26.0.0

### Major Changes

- [#626](https://github.com/lifinance/perps-sdk/pull/626) [`a34db4b`](https://github.com/lifinance/perps-sdk/commit/a34db4bbe4e866c4b00a97cf94323847058d5033) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the `UserActionStatus` lifecycle status to every `ActionResult` and keep complete execution reports.

  - `@lifi/perps-types` exports `UserActionStatus` (`Created`, `Indeterminate`, `Submitted`, `Accepted`, `Failed`). `ActionResult` is a union of `AcknowledgedActionResult`, `IndeterminateActionResult` and `FailedActionResult`. The `success` field is removed. A `FailedActionResult` has `refused: true` when the venue refused the action.
  - `executeProviderSetupAction`, `executeProviderOption` and `executeProviderRevoke` return `ExecuteActionResponse` and not `void`. These methods and `submitOnboarding` do not throw for a refused or uncertain step. The report holds that step.
  - `PerpsProviderPlugin.signActions` returns `SignActionsResult` (`{ signed, executed }`). The client-executed results (Lighter token-auth, confirmed EVM legs) go into the report before the backend results.
  - When a later stage or the `onExecuteResults` callback throws after results are known, the SDK throws `PerpsExecutionError`. Its `response` holds the known results. An error with no known result stays the original error.
  - `rethrowWithKnownResults(known, error)` is exported for provider implementations. It preserves the original error when no results are known and combines nested reports in execution order otherwise.
  - Hyperliquid removes the local session-agent key after a `Submitted` or `Accepted` revoke; a refused or indeterminate revoke keeps it. Ondo evicts a rejected API key only for `Failed` with `refused: true`.
  - An indeterminate result does not change to `ExchangeRejected`. `executeAction` is not retried.

- [#624](https://github.com/lifinance/perps-sdk/pull/624) [`74d3473`](https://github.com/lifinance/perps-sdk/commit/74d3473a6f89574442d3182124f9e123f0348382) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Rename five `math/` exports to the approved naming vocabulary, and remove the deprecated `classifyFill`. The SDK keeps no alias for an old name.

  - `positionSupportsMarginAdjustment` is now `isPositionMarginAdjustable`.
  - `positionSupportsMarginRemoval` is now `isPositionMarginRemovable`.
  - `applySlippageToPrice` is now `calculateSlippagePrice`, and `safeApplySlippageToPrice` is now `safeCalculateSlippagePrice`.
  - `walkOrderbook` is now `calculateOrderbookWalk`, and `safeWalkOrderbook` is now `safeCalculateOrderbookWalk`.
  - `findMatchingPosition` is now `resolveMatchingPosition`.
  - `classifyFill` is removed. Read `Fill.classification`, or call `classifyFillFromPosition`.

  The behaviour of each function does not change. The Hyperliquid and Lighter providers call the new margin predicate names.

### Patch Changes

- [#626](https://github.com/lifinance/perps-sdk/pull/626) [`54937c9`](https://github.com/lifinance/perps-sdk/commit/54937c9e819b5404e2b65d21280e4f9e178b0ad1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Preserve execution evidence across failures after actions have reached the venue.

  - Lighter token-auth mutations report HTTP 5xx and responses without a valid integer result code as indeterminate, without recording a refusal, settling referral state, or retrying the write.
  - EVM progress-callback failures retain the current transaction hash and submitted or accepted status alongside earlier confirmed legs.
  - SDK explorer-link and post-signing setup-resolution failures retain known execution results. `PerpsExecutionError` preserves the originating provider's `tool` attribution.

- Updated dependencies [[`a34db4b`](https://github.com/lifinance/perps-sdk/commit/a34db4bbe4e866c4b00a97cf94323847058d5033)]:
  - @lifi/perps-types@23.0.0

## 25.0.2

### Patch Changes

- [#619](https://github.com/lifinance/perps-sdk/pull/619) [`3530448`](https://github.com/lifinance/perps-sdk/commit/35304489534aa84fdd1e15074b845a27f1a030cb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getWithdrawalTypes` removes every withdrawal type option whose `max` is below the source asset's `minWithdrawalAmount`, so Lighter no longer offers a Fast withdrawal that no amount can satisfy.

## 25.0.1

### Patch Changes

- [#612](https://github.com/lifinance/perps-sdk/pull/612) [`a125469`](https://github.com/lifinance/perps-sdk/commit/a1254692437375ec805c80b19708e68e7bfbf07b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `estimateLiquidationPrice`, `estimateLiquidationPriceAtMarketRate` and the Hyperliquid `calculateLiquidationPrice` return `undefined` when `1 / leverage` is at or below the maintenance margin rate, instead of a liquidation price on the wrong side of entry.

## 25.0.0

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

## 24.0.0

### Major Changes

- [#600](https://github.com/lifinance/perps-sdk/pull/600) [`dba4b08`](https://github.com/lifinance/perps-sdk/commit/dba4b0834f326ed23cb7333b8adc440bdd8c400c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `classifyFillFromPosition` takes `side` as an `OrderSide` in place of the Hyperliquid wire letter `'B'` / `'A'`. `classifyFillFromPosition` and `classifyFill` compare with exact decimal arithmetic. On a malformed decimal string they give the new `FillClassification.BUY` or `FillClassification.SELL` and do not throw, so one malformed venue fill still maps and the other fills are not lost.

- [#596](https://github.com/lifinance/perps-sdk/pull/596) [`e1b82a0`](https://github.com/lifinance/perps-sdk/commit/e1b82a00bc325ff8e060b2c35d42f812e9dd759d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Withdrawals now name their source holding and withdrawal type.

  - `@lifi/perps-types` adds `WithdrawalAssetRef` (`categoryId` and `asset.id`, so a `Balance` is assignable to it) and the `WithdrawalType` enum (`FAST`, `STANDARD`, `NATIVE`, `BRIDGE`). `WithdrawalParams` takes `source?: WithdrawalAssetRef` and `withdrawalOptions?: Record<string, unknown>`. Breaking: `WithdrawalParams.assetId`, `WithdrawalParams.route` and the `WithdrawalRoute` type are removed.
  - `@lifi/perps-sdk`: breaking: `ProviderWithdrawableBalance` and `WithdrawableBalance` carry `categoryId` (the provider category id, the same value as `Balance.categoryId`) in place of `route`. New `PerpsClient.getWithdrawalTypes({ provider, address })` returns one row per withdrawable holding with its `WithdrawalType` options, each with its own `max` and the `withdrawalOptions` to pass unchanged in `WithdrawalParams`. It resolves `undefined` when the provider plugin does not implement the optional `getWithdrawalTypes`.
  - `@lifi/perps-sdk-provider-lighter` implements `getWithdrawalTypes` on `lighterProvider()` and `lighterRhProvider()`. Every row offers `STANDARD`. The collateral asset's perps row also offers `FAST` when `/api/v1/fastwithdraw/info` names an operator account, capped at the lower of the row `max`, `withdraw_limit` and `max_withdrawal_amount`, with the fee from `/api/v1/transferFeeInfo`. No API key, a failed read or a code other than 200 gives `STANDARD` only. New exports: `LighterWithdrawalOptions`, `LighterFastWithdrawal`, `lighterFastWithdrawal`, `lighterWithdrawalTypes` and `LtTransferFeeInfoResponse`. Breaking: `lighterWithdrawableBalances` takes the perps category id as a third argument, and its rows carry `categoryId`.
  - `@lifi/perps-sdk-provider-hyperliquid` and `@lifi/perps-sdk-provider-ondo`: breaking: withdrawable rows carry `categoryId` (`spot` or the provider key) in place of `route`.

- [#605](https://github.com/lifinance/perps-sdk/pull/605) [`6f84de1`](https://github.com/lifinance/perps-sdk/commit/6f84de11669eebf6ed637cdfd7fbbc871e4d6c33) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `calculateRefuelAmount` now sizes the refuel from the native gas deficit. `RefuelAmountInput` replaces `gasUsd` with `recommendedAmount` and `recommendedUsd` (the LI.FI gas suggestion), and adds `nativeBalance` (the wallet's native balance in base units). The result covers the recommendation minus the held balance, plus the new exported `REFUEL_FEE_MARGIN_PERCENT` (20%) for route fees, and is `undefined` when the wallet already holds the recommendation. `getGasRecommendation` no longer sends the `x-lifi-perps-sdk` header, which the LI.FI API CORS preflight rejects, so a browser call no longer fails with "Failed to fetch". Requests to the perps backend still send the header.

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

- [#601](https://github.com/lifinance/perps-sdk/pull/601) [`bc9d3c9`](https://github.com/lifinance/perps-sdk/commit/bc9d3c90a3b18d504ddac0378f7e83af358bac5b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `estimateLiquidationPriceAtMarketRate` to `@lifi/perps-sdk`, which estimates the liquidation price from `market.maintenanceMarginRate`. Remove the `estimateLiquidationPrice` export from the Lighter and Ondo provider roots; use the SDK helper or the provider plugin method instead.

- [#603](https://github.com/lifinance/perps-sdk/pull/603) [`4fa39e6`](https://github.com/lifinance/perps-sdk/commit/4fa39e6d0e419d046af83b2726c1b357738b1ab7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `isDecimalStringZero(value)`, an exact zero check on a venue decimal string that gives `false`, and never throws, when the value is malformed.

  The fill mappers fail open on a malformed venue decimal. Lighter `mapFill` leaves out `realizedPnl` or `fee` when one of their inputs is malformed. Ondo `mapFill` leaves out `fee` when `fee` or `feeRebate` is malformed, and gives `FillClassification.BUY` or `SELL` when the fill has no `direction`. One bad row no longer hides the whole fills list.

  The open-position checks use an exact zero check. Hyperliquid `isOpenAssetPosition`, and the new Lighter and Ondo `isOpenPosition`, drop a row only when its size is a decimal string equal to zero, in both the REST and the WebSocket paths.

### Patch Changes

- [#604](https://github.com/lifinance/perps-sdk/pull/604) [`6eac2b9`](https://github.com/lifinance/perps-sdk/commit/6eac2b966e0b8b46310a269c6c70171c175fdd9c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsWsClient` now sends one `/providers` request when it initializes several venues at the same time.

- [#607](https://github.com/lifinance/perps-sdk/pull/607) [`5ffc225`](https://github.com/lifinance/perps-sdk/commit/5ffc225eb82896ed54b4cae49d4caa4b1175a1d4) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `warnSkippedVenueRow`, `wsLog.skippedRow` and `wsLog.droppedRow` remember only the provider, row and field of a skipped row, not the venue value. Each warns once per provider, row and field, so a second bad value for the same field does not warn again.

- Updated dependencies [[`f9a708b`](https://github.com/lifinance/perps-sdk/commit/f9a708b66aca1e4de7871861a780589105a48a1e), [`dba4b08`](https://github.com/lifinance/perps-sdk/commit/dba4b0834f326ed23cb7333b8adc440bdd8c400c), [`e1b82a0`](https://github.com/lifinance/perps-sdk/commit/e1b82a00bc325ff8e060b2c35d42f812e9dd759d), [`3a2890c`](https://github.com/lifinance/perps-sdk/commit/3a2890cf5917e5817d3a6a21550260ca09237af8)]:
  - @lifi/perps-types@21.0.0

## 23.1.0

### Minor Changes

- [#585](https://github.com/lifinance/perps-sdk/pull/585) [`1e978ff`](https://github.com/lifinance/perps-sdk/commit/1e978ff2191b36ae1f1c6a6c056d032a7160dc20) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Export `validateDecimalString` from `@lifi/perps-sdk`. The Hyperliquid and Lighter `positionRemovableMargin` now reject exponent strings in `Position` decimal fields with a `ValidationError`.

- [#588](https://github.com/lifinance/perps-sdk/pull/588) [`8ac0453`](https://github.com/lifinance/perps-sdk/commit/8ac04530068680da62b5ad85107f6f6b6bf57904) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `isDecimalStringGreaterThan(a, b)`, an exact comparison of two `DecimalString`s for funds gates that throws `ValidationError` on a malformed operand.

### Patch Changes

- [#586](https://github.com/lifinance/perps-sdk/pull/586) [`ed74aa7`](https://github.com/lifinance/perps-sdk/commit/ed74aa728539a9a0677e0ced6a87ca406f38f974) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Format functions with `rounding: 'floor'` now render the correct value at a magnitude of 1e21 or more, in place of `NaN` or a wrong number.

- Updated dependencies [[`a950fd6`](https://github.com/lifinance/perps-sdk/commit/a950fd63c2ca8394160fed86a5ecc228435ef894)]:
  - @lifi/perps-types@20.2.0

## 23.0.0

### Major Changes

- [#590](https://github.com/lifinance/perps-sdk/pull/590) [`8f9ca62`](https://github.com/lifinance/perps-sdk/commit/8f9ca62b69d016a6eb636a2db0995872b39d2793) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsClient.getAccount`, `getMarketSettings`, `accountExists`, `getDepositFlow` and `getWithdrawFlow` accept an optional `SDKRequestOptions` argument and send it to the provider plugin read.

  BREAKING: `SDKRequestOptions.lighterAuthToken` is removed. `SDKRequestOptions` has only `signal`.

  BREAKING: the `authToken` option of `lighterProvider` and `lighterRhProvider` is removed. The Lighter provider resolves the auth token only from the API key and the read-only token in the storage adapter, and throws `SetupRequired` when the storage adapter gives no token.

### Minor Changes

- [#581](https://github.com/lifinance/perps-sdk/pull/581) [`20090d7`](https://github.com/lifinance/perps-sdk/commit/20090d7da5be790606ecae83e3ed73f63b8deacb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsClient.getWithdrawableBalances` accepts an optional second argument `options?: SDKRequestOptions` and sends it to the provider plugin read. A caller can now give an abort `signal` to this read, as to the other account reads.

### Patch Changes

- Updated dependencies [[`e41117d`](https://github.com/lifinance/perps-sdk/commit/e41117dd078c638e66f652abd689e80ac4f8a6d7)]:
  - @lifi/perps-types@20.1.0

## 22.0.0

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

- Updated dependencies [[`823307e`](https://github.com/lifinance/perps-sdk/commit/823307ea8a46a0bf51c125e2262ff33cacbeee37)]:
  - @lifi/perps-types@20.0.0

## 21.1.0

### Minor Changes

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

- [#567](https://github.com/lifinance/perps-sdk/pull/567) [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Move the order-entry surface to `DecimalString`, in and out. The `PerpsProvider` interface renames `formatOrderPrice` → `snapOrderPrice(market, price: DecimalString): DecimalString` and `formatOrderSize` → `snapOrderSize(market, size: DecimalString): DecimalString`, so an order amount never passes through a `number` and never loses digits above 15 significant figures. New `snapOrderSize(sdk, market, size)` and `snapOrderPrice(sdk, market, price)` resolve the market's own provider and delegate. New `calculateOrderAmounts({ sdk, market, held, amount, leverage, price, quoteDecimals })` gives the margin, size and notional as decimal strings. Its rounding is directional, so the result funds itself — `size × price ≤ margin × leverage`: a derived size truncates onto the venue lot grid, a derived notional truncates onto the `quoteDecimals` grid, a derived margin rounds up onto the `quoteDecimals` grid, and a held field keeps its own normalised value. It gives `null` on a non-positive amount, price or leverage, and on a result the grids snap to a non-positive size or quote amount; it throws `ValidationError` when `quoteDecimals` is not a non-negative integer. New `truncateDecimal(value, decimals)` rounds down and pads to a fixed decimal place count, and new `numberToDecimalString(value)` spells a `number` in plain notation. The `Big`-typed `sizeFromMargin`, `marginFromSize`, `sizeFromNotional` and `marginFromNotional` are deleted with no alias; call `calculateOrderAmounts` instead. `estimateLiquidationPrice` keeps its name and its `number` types.

### Minor Changes

- [#565](https://github.com/lifinance/perps-sdk/pull/565) [`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Reorganise the numeric helpers into `decimal/`, `math/` and `wire/`, and rename each export to the boundary vocabulary: `decimalToBaseUnits`, `baseUnitsToDecimal`, `calculateSize`, `calculateEffectiveLeverage`, `calculateLiquidationDistance`, `calculateRealizedPnl`, `calculateTriggerPrice`, `calculateTriggerPercent`, `estimateUnrealizedPnl`, `estimateAverageEntryPrice`, `estimateNewLeverage`, `estimateLiquidationPrice` and `estimateRealizedPnl`. Every previous name stays exported as a deprecated alias, so no consumer breaks. `validateMargin` is removed.

- [#569](https://github.com/lifinance/perps-sdk/pull/569) [`6c60405`](https://github.com/lifinance/perps-sdk/commit/6c604057c0892d5b0d007b299e0692f25d3339a6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add three account-side wire helpers and drop the last `Big` exports. `calculateTransferable(venueFigure, units)` clamps a venue free figure to `[0, units]` and is now the single cap behind `Balance.transferable` on every provider. `calculateWithdrawMax(row)` gives the largest amount a withdrawable row can fund: `available` when the venue deducts the fee or publishes none, and `available − withdrawalFee` floored at zero when the venue charges the fee on top. `calculateRefuelAmount({ gasUsd, priceUsd, decimals })` divides the recommended gas value by the source-token price, rounds up onto the token grid and keeps trailing zeros to `decimals`, so an 18-decimal refuel never lands short; it gives `undefined` when either input is not greater than zero. `ProviderWithdrawableBalance` and `WithdrawableBalance` gain the required `max: DecimalString` that `calculateWithdrawMax` fills. The `Big`-typed `maxOf` and `minOf` exports are removed: `Big` no longer appears anywhere on the published declaration surface.

### Patch Changes

- Updated dependencies [[`f0eff17`](https://github.com/lifinance/perps-sdk/commit/f0eff1733a86e87c0c573c5dd1d4266cd693b00a), [`61f44fb`](https://github.com/lifinance/perps-sdk/commit/61f44fb6247eb3d5f7252252cea3de0ff5a8cdb2), [`13d3ae4`](https://github.com/lifinance/perps-sdk/commit/13d3ae446d9e12897af1c9887c0cd8d700ddb628), [`9e80782`](https://github.com/lifinance/perps-sdk/commit/9e807824275b2811c425f048fb348210cf0c4e17)]:
  - @lifi/perps-types@19.0.0

## 20.1.1

### Patch Changes

- [#563](https://github.com/lifinance/perps-sdk/pull/563) [`66e23f1`](https://github.com/lifinance/perps-sdk/commit/66e23f199607a9cfb19c0b5cb9b7b10482e14c80) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the `DecimalString` boundary type, its `DECIMAL_PATTERN` regex and the `isDecimalString` guard, and apply the alias to every monetary and quantity field in the shared types.

- Updated dependencies [[`66e23f1`](https://github.com/lifinance/perps-sdk/commit/66e23f199607a9cfb19c0b5cb9b7b10482e14c80)]:
  - @lifi/perps-types@18.1.0

## 20.1.0

### Minor Changes

- [#559](https://github.com/lifinance/perps-sdk/pull/559) [`8349d0c`](https://github.com/lifinance/perps-sdk/commit/8349d0c8b7861a870080872aa8f46b16e893f8bb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `Big`-typed order-entry helpers `sizeFromMargin`, `marginFromSize`, `sizeFromNotional` and `marginFromNotional`. Each one divides at 40 decimal places and truncates, so a derived amount never exceeds the amount the user holds.

### Patch Changes

- [#553](https://github.com/lifinance/perps-sdk/pull/553) [`6d91fce`](https://github.com/lifinance/perps-sdk/commit/6d91fce5958385a8e02ee014326a610df5a18429) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Reuse fresh asset and market registry snapshots in Node according to HTTP max-age, Age, and Date headers. Keep reference caches isolated by client, provider, backend URL, and SDK credentials, and bypass reuse for dynamic request hooks. Preserve browser HTTP caching and reject failed expired refreshes rather than serving stale data.

- [#557](https://github.com/lifinance/perps-sdk/pull/557) [`0113117`](https://github.com/lifinance/perps-sdk/commit/0113117e34488b3bca3bd2c566ed4e529c4a00d0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Discard pending Ondo account-summary seeds and refreshes after subscription teardown or provider close, preventing stale balances from reaching a replacement wallet subscription, including same-wallet resubscriptions. Keep delayed authentication and wire acquisition from sending frames or changing shared references after their connection ownership ends. Preserve replacement WebSocket channel and wire registrations when an earlier open or send completes or fails after close.

  Retain Ondo wallet bindings for pending and active authenticated channels, not just acquired wires. Keep delayed opens alive across another channel's linger expiry, and preserve sibling streams when a concurrent opening fails.

## 20.0.0

### Major Changes

- [#531](https://github.com/lifinance/perps-sdk/pull/531) [`42dbc80`](https://github.com/lifinance/perps-sdk/commit/42dbc80292469bf453ca2b1dd24dc29ec8a8fe63) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `CreateReferralCodeParams.code` is now required, `RevokeAgentParams` is now an empty params type (the backend ignores `address` and `name`), and `WithdrawalParams` accepts the Lighter `assetId` and `route` fields. The TSDoc for deposit `amount` (base-unit integer string), `marginMode` and TWAP `randomize` now matches the backend.

- [#540](https://github.com/lifinance/perps-sdk/pull/540) [`63be278`](https://github.com/lifinance/perps-sdk/commit/63be278a49823adf16df2ba6aee5f15e6e1ff385) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `createPerpsClient` and `PerpsClient` no longer accept the `disableVersionCheck` option or the keyed `providers` config, because no code read them. The `ProviderConfigs`, `ProviderConfig` and `HyperliquidConfig` exports are removed, `PerpsConfig.providers` and `PerpsClientOptions.providers` accept only a `PerpsProviderPlugin[]`, and `PerpsBaseConfig` no longer carries `providers` or `disableVersionCheck`. `WsProviderFactoryParams.markets` is removed; a custom WebSocket factory receives only `provider`, `wsUrl` and `client`. Migrate by passing `providers: [hyperliquidProvider(), ...]`. Every provider package also releases a major, because this major takes `@lifi/perps-sdk` out of their `^19` peer range.

- [#545](https://github.com/lifinance/perps-sdk/pull/545) [`35ca0b4`](https://github.com/lifinance/perps-sdk/commit/35ca0b43419eeb95d2a66c55598717027ead6cdc) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getMarketSettings` is now a required provider method and `PerpsClient.getMarketSettings` returns `Promise<MarketSettings>`: it resolves the venue leverage and margin mode for a perps market (Lighter falls back to the market default initial margin fraction with cross margin, Ondo reads its leverage endpoint) and throws a `PerpsError` for a spot market, a failed read, or a response with no usable value.

  Migration: a custom `PerpsProviderPlugin` must implement `getMarketSettings` and resolve a `MarketSettings` or throw a `PerpsError`. A caller that branched on an `undefined` result must catch the `PerpsError` instead.

### Minor Changes

- [#541](https://github.com/lifinance/perps-sdk/pull/541) [`22fa5b2`](https://github.com/lifinance/perps-sdk/commit/22fa5b2558329e8c725227babf6caf9ca43ed61a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getWithdrawableBalances` rows with a `withdrawalFee` can carry `isFeeDeducted`: `true` when the venue takes the fee out of the requested amount (Hyperliquid), `false` when the venue charges it in addition to the requested amount (Ondo). An absent `isFeeDeducted` means unknown. The client drops it from a row without a fee.

- [#542](https://github.com/lifinance/perps-sdk/pull/542) [`a4eeef7`](https://github.com/lifinance/perps-sdk/commit/a4eeef7643de02d35a27df74d7a2b336f5238ebf) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `@lifi/perps-sdk` now exports the `minOf` and `maxOf` Big helpers. The Lighter, Hyperliquid and Ondo providers now share them, with no change in behaviour.

- [#544](https://github.com/lifinance/perps-sdk/pull/544) [`f3fb167`](https://github.com/lifinance/perps-sdk/commit/f3fb1676abc3afef26ace439c56a95064f927e21) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The calculation and position-math helpers now compute with big.js and give exact decimal results (for example `calculatePositionSize(7, 2, 0.07)` is `200`), and the SDK now exports `wouldImmediatelyLiquidate`, `parseDecimal` and `requireProvider`. A non-finite input (`NaN` or `Infinity`) now gives `NaN` instead of a float result. `walkOrderbook` with a non-finite `sizeUsd` gives `NaN` fill fields and sets `insufficientLiquidity`, so a caller that checks only that flag does not use the fill.

### Patch Changes

- Updated dependencies [[`ace0308`](https://github.com/lifinance/perps-sdk/commit/ace030844871ab1c89cd228701852516278a8637), [`42dbc80`](https://github.com/lifinance/perps-sdk/commit/42dbc80292469bf453ca2b1dd24dc29ec8a8fe63), [`35ca0b4`](https://github.com/lifinance/perps-sdk/commit/35ca0b43419eeb95d2a66c55598717027ead6cdc), [`2f61644`](https://github.com/lifinance/perps-sdk/commit/2f6164454c36a8047411f5059b8a5f9ae7cdbce7), [`29c8698`](https://github.com/lifinance/perps-sdk/commit/29c8698b12e7d38e80cd8b1d8c97fab16cac5374)]:
  - @lifi/perps-types@18.0.0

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

### Minor Changes

- [#517](https://github.com/lifinance/perps-sdk/pull/517) [`7a2f9b1`](https://github.com/lifinance/perps-sdk/commit/7a2f9b1d1debafaaa9330eed23897dcf4d6ae6ac) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - - `@lifi/perps-sdk`: `SetupChecklistItem.currentValue: string | null` is new. For a choice step it is the account's current value as the venue names it, even when no option binds that value, for example `standard` or `dexAbstraction`. It is `null` when the venue reports no value, and always `null` for a non-choice step.

  - `@lifi/perps-sdk-provider-lighter`: the `ACCOUNT_TYPE` projection now carries the raw tier name that `/accountLimits` reports, even when no option binds it. A tier no option binds still reads unsatisfied.

- [#517](https://github.com/lifinance/perps-sdk/pull/517) [`126d85a`](https://github.com/lifinance/perps-sdk/commit/126d85a8f8a580607be61cfd6f3f65d1720b9f06) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - - `@lifi/perps-types`: `SetupOption.description?: string` is new. It carries option-specific prose that a UI shows beside the option in its selector. `SetupAction.description` stays the general prose for the whole choice.
  - `@lifi/perps-sdk`: `PerpsClient.executeProviderRevoke` now rejects with `PerpsErrorCode.SDKError` when `createAction` stages nothing to revoke, where it used to resolve silently.

### Patch Changes

- Updated dependencies [[`05d22e5`](https://github.com/lifinance/perps-sdk/commit/05d22e53ba60434b6bd8b3e0de9642db9b8ddf80), [`912e402`](https://github.com/lifinance/perps-sdk/commit/912e40278666a58c5652c20db7f4a56c876968af), [`25084e4`](https://github.com/lifinance/perps-sdk/commit/25084e400328e7b30a3a58db1b1267e74eb4d891), [`fd0eb69`](https://github.com/lifinance/perps-sdk/commit/fd0eb6994662b037a9cde06a7d8944c33201be29), [`126d85a`](https://github.com/lifinance/perps-sdk/commit/126d85a8f8a580607be61cfd6f3f65d1720b9f06)]:
  - @lifi/perps-types@17.0.0

## 18.1.0

### Minor Changes

- [#514](https://github.com/lifinance/perps-sdk/pull/514) [`c69c4cc`](https://github.com/lifinance/perps-sdk/commit/c69c4cc15a5fa3212b640a15c4a21aaf8a04e989) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the Ondo withdrawal flow. `ActionType.ADD_WITHDRAWAL_ADDRESS` adds the login address to the Ondo address book. `PerpsClient.getWithdrawFlow` returns the withdrawal destination or the setup actions that must come first. `WithdrawalParams` gets an optional `accountId`, which the Ondo plugin supplies. The Ondo error classifier maps the address book error codes. The Hyperliquid and Lighter account-config mappers reject the new action type on setup and options. A consumer that reads `ActionType` exhaustively must handle the new member.

### Patch Changes

- Updated dependencies [[`c69c4cc`](https://github.com/lifinance/perps-sdk/commit/c69c4cc15a5fa3212b640a15c4a21aaf8a04e989)]:
  - @lifi/perps-types@16.2.0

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

## 17.0.1

### Patch Changes

- [#505](https://github.com/lifinance/perps-sdk/pull/505) [`0c2936b`](https://github.com/lifinance/perps-sdk/commit/0c2936b7b73aa75679bafad9ce747f204d7fc400) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Ondo answers `getAvailableToTrade` with per-market buy and sell margin from `/v1/perps/max_order_size`, so the client no longer falls back to the account-scoped `availableMargin` for Ondo.

## 17.0.0

### Major Changes

- [#502](https://github.com/lifinance/perps-sdk/pull/502) [`f6e392f`](https://github.com/lifinance/perps-sdk/commit/f6e392fd207ce3a9bc5e7f3f9410f7704dcbd7c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each provider now calculates its own removable isolated margin through `positionRemovableMargin(position)`, read through `PerpsClient.getPositionRemovableMargin(position)`. It returns `undefined` for a position with no individual margin adjustment and `'0'` for a position that accepts no margin removal. Hyperliquid returns `marginUsed − max(initialMarginRequirement, 0.1 × size × markPrice)` and no longer counts the unrealized PnL twice. Lighter returns `marginUsed + unrealizedPnl − initialMarginRequirement`. Ondo returns `undefined`. The shared `removableIsolatedMargin` helper, its `RemovableIsolatedMarginParams` type, the provider `positionMarginConstraints` exports, `PerpsClient.getPositionMarginConstraints`, and the `PositionMarginConstraints` type are removed. `Position.marginUsed` is the venue figure of each provider, and its unrealized-PnL treatment differs by venue.

### Minor Changes

- [#503](https://github.com/lifinance/perps-sdk/pull/503) [`2138c36`](https://github.com/lifinance/perps-sdk/commit/2138c36df2d37b26f25d159da527dcb69c121a7a) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getWithdrawableBalances` rows now carry an optional `withdrawalFee` in the asset's own units: Hyperliquid sets it on USDC rows from the provider `withdrawalFeeUsd`, Ondo from the account `withdrawalFeeUSD`, and Lighter leaves it absent. The client rejects a row fee that is not a non-negative decimal.

### Patch Changes

- Updated dependencies [[`f6e392f`](https://github.com/lifinance/perps-sdk/commit/f6e392fd207ce3a9bc5e7f3f9410f7704dcbd7c0), [`383e96c`](https://github.com/lifinance/perps-sdk/commit/383e96cc2038095160e2f1b6542c8655dff48ed7)]:
  - @lifi/perps-types@16.0.0

## 16.0.0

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

### Patch Changes

- [#498](https://github.com/lifinance/perps-sdk/pull/498) [`4e5744c`](https://github.com/lifinance/perps-sdk/commit/4e5744ce70d000ce568932823b27d1309bdd719c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Sign each step of a createAction batch with the signer its own action descriptor declares, so a mixed batch (for example a user-signed builder-fee approval ahead of an SDK-signed order) no longer signs every step with the requested action's signer.

- Updated dependencies [[`bb1a973`](https://github.com/lifinance/perps-sdk/commit/bb1a97350f9e7c7111b701174b9dbd722914a276), [`320fad6`](https://github.com/lifinance/perps-sdk/commit/320fad69a055123912aff324da08f87134035a39), [`b49efcc`](https://github.com/lifinance/perps-sdk/commit/b49efcc12365bd16cf7837232fbfb17b69b3db6e)]:
  - @lifi/perps-types@15.0.0

## 15.0.0

### Major Changes

- [#484](https://github.com/lifinance/perps-sdk/pull/484) [`8ee8c42`](https://github.com/lifinance/perps-sdk/commit/8ee8c42bdcc37b23bb329e6a21174834290b8a9f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `OrderStatus.ACCEPTED` for an order that the venue accepted and has not yet placed on the book. `OrderStatus.PENDING` now covers only a placement TP/SL leg that waits for its parent order to fill. `ACTIVE_ORDER_STATUSES` includes `ACCEPTED`, so the order stays in the default order read. The Lighter mapper returns `ACCEPTED` for the `pending` and `in-progress` venue statuses. A consumer that reads `OrderStatus` exhaustively must handle the new member.

### Minor Changes

- [#485](https://github.com/lifinance/perps-sdk/pull/485) [`f04923f`](https://github.com/lifinance/perps-sdk/commit/f04923fd8241fcdb9fe241f4333aeb038c3f71fd) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Resolve a bridge row's block explorer from the chain that settled it. `LighterDeployment` gains `bridgeChainId`, so the `lighter-rh` deployment links its deposit and withdrawal rows to the Robinhood Chain explorer instead of Etherscan, and `ExplorerChainId` gains `ROBINHOOD`. An Ondo deposit or withdrawal row resolves its explorer from the wire `chainId` field, and a row that settled on a chain the SDK holds no explorer for carries no link.

- [#486](https://github.com/lifinance/perps-sdk/pull/486) [`0ad6849`](https://github.com/lifinance/perps-sdk/commit/0ad68496fbfc8a9d6b2e1d774e8fb1cdfb4abc02) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Link Ondo deposit and withdrawal rows that settle on Avalanche C-Chain or BNB Smart Chain to their block explorer.

### Patch Changes

- Updated dependencies [[`8ee8c42`](https://github.com/lifinance/perps-sdk/commit/8ee8c42bdcc37b23bb329e6a21174834290b8a9f)]:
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

- [#469](https://github.com/lifinance/perps-sdk/pull/469) [`a9853c6`](https://github.com/lifinance/perps-sdk/commit/a9853c622537e1f89690042b5e798b9dd72600e0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Export `isAbortError` so a provider transport can tell a caller abort from a network failure. The core `request` already rethrows an abort untouched instead of wrapping it as a `ServerError`; the predicate that decides it is now public, so a provider transport honours the same contract without re-implementing it.

### Patch Changes

- [#467](https://github.com/lifinance/perps-sdk/pull/467) [`46fd6b5`](https://github.com/lifinance/perps-sdk/commit/46fd6b5dac0d0023185eb6a41db7dab9134eee24) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Bound the key memory that suppresses repeat warnings. The market registry and the Hyperliquid order reads each held every unresolved id they had ever seen, and venue wire data supplies those ids, so the memory grew for as long as the process ran. Each warner now remembers 256 keys and forgets the oldest one first.

  The `createWarnOnce` helper is exported from `@lifi/perps-sdk`.

- Updated dependencies [[`a5dca06`](https://github.com/lifinance/perps-sdk/commit/a5dca069f97ee8d7818b33ea6f8f3acde3c7df03), [`ef23ec2`](https://github.com/lifinance/perps-sdk/commit/ef23ec23035d809a8e33e27a5158fbb862e11d8b), [`0c7f1b1`](https://github.com/lifinance/perps-sdk/commit/0c7f1b1381b7afd77808eb0558d8a09fed2bb6e1), [`5a800cc`](https://github.com/lifinance/perps-sdk/commit/5a800cc50843ad0b49c44f50c3f190e601236b88)]:
  - @lifi/perps-types@13.0.0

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

- Updated dependencies [[`c5be9cb`](https://github.com/lifinance/perps-sdk/commit/c5be9cb98e697a4ec1d67c2b7cb710dfd12bad81)]:
  - @lifi/perps-types@12.3.0

## 12.1.0

### Minor Changes

- [#439](https://github.com/lifinance/perps-sdk/pull/439) [`80791fb`](https://github.com/lifinance/perps-sdk/commit/80791fb4fcdbda4de757ad46eab5e2303d5529f6) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Guard null wire lists in the Lighter provider, adopt the 2026-08-18 Lighter OpenAPI spec, and export a default market id per provider.

  Lighter serializes an empty REST list as JSON `null`. Every list the provider reads is now typed `T[] | null` and normalized to an array at the response boundary, so an account with no trades, deposits, withdrawals, funding rows, liquidations, transfers, orders, positions, or assets returns an empty result instead of throwing.

  The provider also sends the Lighter auth token in the `Authorization` header, drops the removed `market_id` wildcard from `/api/v1/positionFunding`, and no longer advertises the `1w` OHLCV interval that the spec removed.

  **Breaking:** `mapInterval('1w')` throws `PerpsError(ValidationError)` where it previously returned `'1w'`. Lighter's 2026-08-18 spec removed the weekly resolution, so a caller that charts weekly Lighter candles must pick `'1d'` or another supported interval.

  **Breaking:** `LtDetailedAccount.positions`, `LtDetailedAccount.assets`, and `LtDetailedAccountsResponse.accounts` are typed `T[] | null`, which is the shape Lighter puts on the wire. A consumer that reads those fields off the raw wire type must handle `null`, or read the new `LtAccount` type, whose `positions` and `assets` are always arrays.

  `@lifi/perps-sdk` exports `DEFAULT_MARKET_ID` and `getDefaultMarketId` for the market a caller lands on when it names none.

## 12.0.0

### Major Changes

- [#436](https://github.com/lifinance/perps-sdk/pull/436) [`f87ed41`](https://github.com/lifinance/perps-sdk/commit/f87ed417bac338be005a6cea31d0a528a49ecacb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - The provider error boundaries now derive `PerpsErrorCode` from the HTTP status. A Hyperliquid `/info` failure carries `RateLimitExceeded` for a 429, `Unauthorized` for a 401 and `AgentUnauthorized` for a 403, and keeps `ThirdPartyError` for every other status. A LI.FI request with an unparseable body carries `RateLimitExceeded` for a 429 and keeps `DefaultError` for every other status. `resolveQuotePrice` throws `MarketNotFound` in place of `ServerError` when the provider returns no price. Consumers that branch on the code, or that match the status inside the message string, must update. `@lifi/perps-sdk` also exports `errorCodeFromStatus`, the helper each boundary shares, and `@lifi/perps-types` documents the contract of `ServerError` and `ThirdPartyError`.

### Patch Changes

- Updated dependencies [[`f87ed41`](https://github.com/lifinance/perps-sdk/commit/f87ed417bac338be005a6cea31d0a528a49ecacb)]:
  - @lifi/perps-types@12.0.1

## 11.0.0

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

### Patch Changes

- Updated dependencies [[`28b4a84`](https://github.com/lifinance/perps-sdk/commit/28b4a841b4c54e7f35a313c8a1726391d3fafaa3)]:
  - @lifi/perps-types@12.0.0

## 10.3.0

### Minor Changes

- [#426](https://github.com/lifinance/perps-sdk/pull/426) [`d0c0a79`](https://github.com/lifinance/perps-sdk/commit/d0c0a798e57ec43e613925a10551d7e6c7cf1154) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `apiKey` is now optional on `PerpsConfig` and `PerpsClientOptions`, and `DEFAULT_API_URL` points at the production host `https://li.quest/v1/perps`, which accepts anonymous requests.

  If your integration relied on `DEFAULT_API_URL` resolving to the development host, pass `apiUrl: 'https://develop.li.quest/v1/perps'` explicitly. Without it, requests that previously reached `develop.li.quest` now reach production.

### Patch Changes

- Updated dependencies [[`29cfb9e`](https://github.com/lifinance/perps-sdk/commit/29cfb9e93adc2fc897458fcdcfb188b1dfc3dab6)]:
  - @lifi/perps-types@11.5.1

## 10.2.0

### Minor Changes

- [#417](https://github.com/lifinance/perps-sdk/pull/417) [`3472180`](https://github.com/lifinance/perps-sdk/commit/34721809db51640a796a07908cbe10c96f912cd7) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Sequence-gate the internal setup drain and return a renderable setup checklist.

  `checkSetup` now defers an internal (SDK-signed) setup step while a staged user-facing step with a lower `sequence` is outstanding, so Lighter `SET_REFERRAL` no longer fires before `REGISTER_API_KEY`. The Lighter `referral/use` flow now reads the account's applied code first and skips the POST when it already equals the target code; a foreign code is still overwritten. `ProviderSetup` gains `checklist`: every USER-signed setup descriptor with its satisfied state, ordered by `sequence`, with conditional steps (declared via the new `PerpsProviderPlugin.conditionalSetupActions`) omitted when the account does not need them — so a consumer renders the onboarding list from `checkSetup` output alone, and a never-needed Hyperliquid `REVOKE_AGENT` never shows as satisfied.

## 10.1.0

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

### Patch Changes

- Updated dependencies [[`e6f120b`](https://github.com/lifinance/perps-sdk/commit/e6f120b3aabb0dc1814b125f1fd5ee882c6f0945)]:
  - @lifi/perps-types@11.4.0

## 10.0.2

### Patch Changes

- [#405](https://github.com/lifinance/perps-sdk/pull/405) [`a29315c`](https://github.com/lifinance/perps-sdk/commit/a29315c27d7419246f9d7d7939314edb63cffef0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Resolve the Lighter account tier from the `/accountLimits` tier string, so a `plus` account reports its tier instead of `null`. `LighterAccountConfig` gains the optional `userTierName`.

- Updated dependencies [[`a29315c`](https://github.com/lifinance/perps-sdk/commit/a29315c27d7419246f9d7d7939314edb63cffef0), [`ff5f2bd`](https://github.com/lifinance/perps-sdk/commit/ff5f2bdb23d4ad92ea31c821baa3d6f585661b9b), [`ad734ee`](https://github.com/lifinance/perps-sdk/commit/ad734ee904a50c7c99abd489d25e819e7d9bc957)]:
  - @lifi/perps-types@11.3.0

## 10.0.1

### Patch Changes

- [#392](https://github.com/lifinance/perps-sdk/pull/392) [`eec96d1`](https://github.com/lifinance/perps-sdk/commit/eec96d125500b68356c30bf74ba2c7df0707a957) Thanks [@chybisov](https://github.com/chybisov)! - Bump `@lifi/types` from `17.86.0` to `^18.3.0`.

  The dependency also moves from an exact pin to a caret range. The exact pin was the
  reason downstream consumers installed a duplicate copy of `@lifi/types`: `@lifi/sdk`
  declares its own exact pin, so two exact pins on different versions can never
  deduplicate. A caret range on both sides lets the package manager resolve a single
  shared `18.x` copy, and it removes the requirement that `@lifi/perps-sdk` and
  `@lifi/sdk` bump `@lifi/types` in lockstep forever. The duplicate disappears once
  `@lifi/sdk` also moves to a caret range; until then consumers of both packages still
  resolve two copies.

  `18.3.0` adds two optional request fields (`gasless?: boolean`) and changes nothing
  else in the type surface. `ChainId` and `GasRecommendationResponse`, the only parts
  of `@lifi/types` this package uses, are unchanged.

## 10.0.0

### Major Changes

- [#379](https://github.com/lifinance/perps-sdk/pull/379) [`08a3b76`](https://github.com/lifinance/perps-sdk/commit/08a3b76df9726deefd8933888bcc6209f85dc9b5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `LiquidationActivity.liquidatedPositions` is now a non-empty tuple type, so a producer that builds one from an empty array no longer compiles. A consumer that reads `liquidatedPositions[0]` receives a `LiquidatedPosition` without a null guard.

### Patch Changes

- [#380](https://github.com/lifinance/perps-sdk/pull/380) [`ea6fb8e`](https://github.com/lifinance/perps-sdk/commit/ea6fb8ec221487773744c349e8b469cdba1f9498) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Move the shared activity-paging logic (merge, filter, sort, slice, cursor mint) out of the Lighter and Ondo providers into one helper in @lifi/perps-sdk.

- Updated dependencies [[`08a3b76`](https://github.com/lifinance/perps-sdk/commit/08a3b76df9726deefd8933888bcc6209f85dc9b5)]:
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

### Patch Changes

- Updated dependencies [[`16f46bd`](https://github.com/lifinance/perps-sdk/commit/16f46bdf0b18b3169563a34a39624c2cab15e5df), [`20acc5e`](https://github.com/lifinance/perps-sdk/commit/20acc5ef95f2343ffb13369444134c4325a80f8d), [`680a1c7`](https://github.com/lifinance/perps-sdk/commit/680a1c7cb652bf08a884dfcb74e4e0a3e4d7b422), [`cbbc415`](https://github.com/lifinance/perps-sdk/commit/cbbc415c35863f5ce9cd407236b1c743b9d54ac1), [`8b92692`](https://github.com/lifinance/perps-sdk/commit/8b92692193c1907313b12f4921954133711a4880), [`c1f0c63`](https://github.com/lifinance/perps-sdk/commit/c1f0c6380879909094f8e05067c90005534a46b3)]:
  - @lifi/perps-types@10.0.0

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

## 7.0.1

### Patch Changes

- Updated dependencies [[`02b7dfd`](https://github.com/lifinance/perps-sdk/commit/02b7dfdd689fcc598232ca4f28921e788234a230)]:
  - @lifi/perps-types@8.0.0

## 7.0.0

### Major Changes

- [#351](https://github.com/lifinance/perps-sdk/pull/351) [`074414b`](https://github.com/lifinance/perps-sdk/commit/074414b08e2ac9eff11105d2372ef2d67558fb93) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove the provider-voting surface: the `ActionType.META_VOTE` action, the vote types (`VoteDirection`, `VoteType`, `VoteParams`, `VoteMessage`, `voteTypeFields`, `VoteTypedData`), and the `Provider.upVotes` and `Provider.downVotes` fields. `META_PROVIDER` and `MetaProvider` move to a new `metaProvider` module and keep the same names, values, and root export. `@lifi/perps-sdk` re-exports `@lifi/perps-types` from its root, so the removed symbols leave its published surface too.

### Minor Changes

- [#345](https://github.com/lifinance/perps-sdk/pull/345) [`106b3cd`](https://github.com/lifinance/perps-sdk/commit/106b3cdf4523c02c4add4b1342377712b9359e38) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `integrator` is now optional in the perps client configuration. The SDK sends `x-lifi-integrator` only when you set both `apiKey` and `integrator`, and a client without an API key sends neither identity header and receives the backend's default fee identity.

  `PerpsBaseConfig.integrator`, which `client.config` exposes, is now `string | undefined`. Read it with an optional type. A strict TypeScript consumer that assigns `client.config.integrator` to a `string` must narrow the value first.

  `apiKey` and `integrator` are trimmed at construction. A whitespace-only value becomes absent, so the SDK never sends a placeholder identity header.

### Patch Changes

- [#343](https://github.com/lifinance/perps-sdk/pull/343) [`d0d7ac8`](https://github.com/lifinance/perps-sdk/commit/d0d7ac8133e3fb37a8ff7f340222f132fc39f1d2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Bump viem to 2.55.18 to resolve the vulnerable ws@8.18.3 transitive dependency.

- Updated dependencies [[`130c9bd`](https://github.com/lifinance/perps-sdk/commit/130c9bd18f522205273ab1a8ba2565391d75ff19), [`074414b`](https://github.com/lifinance/perps-sdk/commit/074414b08e2ac9eff11105d2372ef2d67558fb93)]:
  - @lifi/perps-types@7.0.0

## 6.6.0

### Minor Changes

- [#338](https://github.com/lifinance/perps-sdk/pull/338) [`356835f`](https://github.com/lifinance/perps-sdk/commit/356835ff302f4700952404ccffa714b065ce95da) Thanks [@TristanNcl](https://github.com/TristanNcl)! - `getOrderbook` accepts an optional `priceStep` — the desired price-bucket size in quote units, forwarded to the backend so venues that cap their raw book at a few levels (Hyperliquid) can aggregate server-side.

## 6.5.1

### Patch Changes

- Updated dependencies [[`6b2d8f5`](https://github.com/lifinance/perps-sdk/commit/6b2d8f5eea6afab6adae20da836d2cb0d3d8e51e), [`0a4b5eb`](https://github.com/lifinance/perps-sdk/commit/0a4b5eb0ef2cc01b1f4c30a0c6f7389227ed6c2d)]:
  - @lifi/perps-types@6.0.0

## 6.5.0

### Minor Changes

- [#322](https://github.com/lifinance/perps-sdk/pull/322) [`62c2437`](https://github.com/lifinance/perps-sdk/commit/62c2437b7a65cdb6566a9aa01500f75e59e10852) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add TWAP action wrappers, preserve provider TWAP identifiers, sign Lighter TWAP actions, and read running TWAP parents directly from each venue.

### Patch Changes

- [#324](https://github.com/lifinance/perps-sdk/pull/324) [`2ffedda`](https://github.com/lifinance/perps-sdk/commit/2ffedda30f1ec78a29d3cd5e05454732912651ea) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add PerpsErrorCode.SetupRequired (2070) for accounts that exist but need a recoverable provider setup action completed before the requested operation can be retried. `executeProviderSetupAction` and `executeProviderOption` now throw under the failing result's `errorCode` when the backend classified the failure, falling back to `ExchangeRejected` when it did not.

- Updated dependencies [[`62c2437`](https://github.com/lifinance/perps-sdk/commit/62c2437b7a65cdb6566a9aa01500f75e59e10852), [`2ffedda`](https://github.com/lifinance/perps-sdk/commit/2ffedda30f1ec78a29d3cd5e05454732912651ea)]:
  - @lifi/perps-types@5.3.0

## 6.4.0

### Minor Changes

- [#320](https://github.com/lifinance/perps-sdk/pull/320) [`2277d7e`](https://github.com/lifinance/perps-sdk/commit/2277d7effe2ea2492772f56cdf49aeed1eb2ea90) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add TWAP order action types and params model (ORD-1160)

  - `ActionType.PLACE_TWAP_ORDER` (`placeTwapOrder`) and `ActionType.CANCEL_TWAP_ORDER` (`cancelTwapOrder`) with `ActionParamsMap` entries, so `CreateActionRequest` / `ExecuteActionRequest` cover TWAP.
  - `PlaceTwapOrderParams` with a provider-independent core (`market`, `side`, `size`, `durationSeconds`, `reduceOnly?`) plus capability-declared extras: `randomize?` (Hyperliquid) and `frequencySeconds?` / `minPrice?` / `maxPrice?` (Ondo).
  - `CancelTwapOrderParams` with a stringified provider-native `twapId`.
  - Read-side: `OrderType.TWAP`, `TwapOrderStatus` (RUNNING / COMPLETED / CANCELLED), and the `TwapOrder` running-TWAP read model.
  - `OrderType.TWAP` is excluded from the `type` field of `PlaceOrderParams` in both `@lifi/perps-types` and `@lifi/perps-sdk`: TWAP placement goes through `ActionType.PLACE_TWAP_ORDER`. The set of values accepted by `placeOrder` is unchanged.
  - `Param.type` widened to `'string' | 'boolean' | 'number'` so provider action descriptors can express the TWAP extras (boolean toggle with default, numeric interval with allowed values).

### Patch Changes

- Updated dependencies [[`2277d7e`](https://github.com/lifinance/perps-sdk/commit/2277d7effe2ea2492772f56cdf49aeed1eb2ea90)]:
  - @lifi/perps-types@5.2.0

## 6.3.0

### Minor Changes

- [#314](https://github.com/lifinance/perps-sdk/pull/314) [`ab7b307`](https://github.com/lifinance/perps-sdk/commit/ab7b307fcca34b443fcb305da6fa1b3ef916e1c1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Lighter withdrawals now sign the caller's `(asset, route)` selection instead of a fixed USDC-out-of-perps default. `LtWithdrawWasmParams` requires `asset_index`, `route_type`, a decimal `amount` string, and the asset's `decimals`, `min_withdrawal_amount` and `symbol`; the signer rejects a route outside `{0, 1}` and any amount below the asset's minimum, and scales by that asset's own precision. `LtAccountAsset` now matches the live `/api/v1/account` payload (`margin_balance`, `multiplier`, and `margin_mode` as `'enabled' | 'disabled'`). New `PerpsClient.getWithdrawableBalances` lists the `(asset, route)` pairs an account can actually withdraw, and `Asset` carries the optional per-asset withdrawal metadata that read joins on.

### Patch Changes

- Updated dependencies [[`ab7b307`](https://github.com/lifinance/perps-sdk/commit/ab7b307fcca34b443fcb305da6fa1b3ef916e1c1)]:
  - @lifi/perps-types@5.1.0

## 6.2.1

### Patch Changes

- [#306](https://github.com/lifinance/perps-sdk/pull/306) [`2475f77`](https://github.com/lifinance/perps-sdk/commit/2475f77a005b04e19da5c91c19e39e859da9bf73) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix `src/version.ts` reporting a stale, hand-committed version (three majors behind `package.json`) instead of the package's real version. The generator (`scripts/version.js`) now also preserves the `name`/`version` `@public` doc comments it previously stripped, and `changeset:version` regenerates the file in lockstep with every version bump so the committed source, the shipped `src/**/*.ts` files, and the built `dist` output never drift again. The `x-lifi-perps-sdk` request header and any source-consumed build now report the correct SDK version.

- Updated dependencies [[`489cca0`](https://github.com/lifinance/perps-sdk/commit/489cca07a4bc5dc5f8eded7c43075e8bed596334)]:
  - @lifi/perps-types@5.0.0

## 6.2.0

### Minor Changes

- [#300](https://github.com/lifinance/perps-sdk/pull/300) [`2112c11`](https://github.com/lifinance/perps-sdk/commit/2112c1115e57324f2e1589472b72354217a891ea) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Surface the venue transaction behind a submitted action: a successful `ActionResult` now carries optional `txHash` and a fully-resolved `explorerLink`, so an integrator can link to the venue explorer straight after `executeAction` instead of waiting for the fill or activity row. The backend populates `txHash` only where the venue's canonical hash is known at submit time — Lighter, whose WASM signer computes it before the network call. Explorer resolution stays provider-owned through the new optional `PerpsProviderPlugin.resolveExplorerLink(txHash)` hook, which the Lighter plugin implements against its instance's `explorerTxBaseUrl`. Hyperliquid (hash assigned at block inclusion) and Ondo (offchain) implement no hook, so their results carry neither field — no placeholder links.

### Patch Changes

- Updated dependencies [[`2112c11`](https://github.com/lifinance/perps-sdk/commit/2112c1115e57324f2e1589472b72354217a891ea)]:
  - @lifi/perps-types@4.2.0

## 6.1.0

### Minor Changes

- [#299](https://github.com/lifinance/perps-sdk/pull/299) [`0f015d1`](https://github.com/lifinance/perps-sdk/commit/0f015d185ca2e785146383dbed63a5fff6796beb) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose `positionSupportsMarginAdjustment(position)` and `positionSupportsMarginRemoval(position)` as the stack's owned answer to whether an open position takes a margin adjustment, and in which direction. Clients gating an edit-margin affordance read these instead of inspecting `Position.marginMode` and `Position.market.positionMarginAdjustment` themselves, or calling `positionMarginConstraints` just to test its `undefined` return. `removableIsolatedMargin` and the Hyperliquid and Lighter `positionMarginConstraints` implementations now gate on the same predicates, so a client's affordance cannot diverge from what the venue accepts.

### Patch Changes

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

- [#284](https://github.com/lifinance/perps-sdk/pull/284) [`4e9daa7`](https://github.com/lifinance/perps-sdk/commit/4e9daa7d3785a137a88160fc38d474011d5096d9) Thanks [@TristanNcl](https://github.com/TristanNcl)! - expose marginMode on PlaceOrderParams — the backends already apply it (Lighter on the order tx, Hyperliquid via the prepended leverage update), but the client type never carried it, so orders silently fell to the cross default

- Updated dependencies [[`42e1854`](https://github.com/lifinance/perps-sdk/commit/42e1854091c255ccd7fb501639b4c616a928adb1), [`99ebba1`](https://github.com/lifinance/perps-sdk/commit/99ebba1590e75863b511533f4272a5c49c56a1ca)]:
  - @lifi/perps-types@4.0.0

## 5.0.0

### Major Changes

- [#287](https://github.com/lifinance/perps-sdk/pull/287) [`f6dc0f6`](https://github.com/lifinance/perps-sdk/commit/f6dc0f6a8ab46a7858a0114e1328d3cebb3834a2) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Declare the deposit assets each venue is funded in and discover a venue's deposit flow from the SDK.

  `ETHEREUM_USDC`, `ETHEREUM_NATIVE_GAS`, `HYPERLIQUID_USDC`, `LIGHTER_USDC`, `ROBINHOOD_USDG`, and `ROBINHOOD_NATIVE_GAS` carry the chain, checksummed address, and decimals of every token a deposit can target, so clients no longer assemble them by hand.

  `PerpsClient.getDepositFlow({ provider, address })` resolves what a deposit into that provider requires for that address, as a discriminated union: `lifiSwap` (a single route into the venue's collateral, with `toAddress` when the venue credits a provisioned address), `firstDepositPipeline` (an account-opening deposit that also seeds native gas), or `setupRequired` (the setup actions to run first). It delegates to an optional `getDepositFlow` on the provider plugin and resolves `undefined` for a provider that does not implement it. Hyperliquid reports its venue-chain USDC swap, both Lighter instances resolve against whether the account exists, and Ondo reports its provisioned deposit address or the login / deposit-address gate.

  `getGasRecommendation(client, { chainId })` reads LI.FI's gas suggestion for a chain directly from the user's client, for seeding the gas leg of a first-deposit pipeline.

  BREAKING: removes `DepositProviderKey`, `LIFI_DEPOSIT_CHAIN_BY_PROVIDER`, and `lifiDepositChainForProvider`. Resolve a provider's deposit target with `getDepositFlow` instead.

### Patch Changes

- Updated dependencies [[`f6dc0f6`](https://github.com/lifinance/perps-sdk/commit/f6dc0f6a8ab46a7858a0114e1328d3cebb3834a2)]:
  - @lifi/perps-types@3.3.2

## 4.4.2

### Patch Changes

- [#285](https://github.com/lifinance/perps-sdk/pull/285) [`2ffa07e`](https://github.com/lifinance/perps-sdk/commit/2ffa07e50db81625c1d9a0fa85e1fcbae8bde149) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Map the Lighter Robinhood instance to LI.FI's Robinhood Chain deposit target.

## 4.4.1

### Patch Changes

- [#280](https://github.com/lifinance/perps-sdk/pull/280) [`8151264`](https://github.com/lifinance/perps-sdk/commit/81512644e330921504192b149faf77a3f21a8610) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Keep unknown reference-data warnings deduplicated across registry syncs so repeated account refreshes do not replay persistent unsupported IDs.

## 4.4.0

### Minor Changes

- [#277](https://github.com/lifinance/perps-sdk/pull/277) [`448312a`](https://github.com/lifinance/perps-sdk/commit/448312a4a3521b30bdd97bef5068f5bd8ff33d71) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Expose exact-decimal `scaleToInteger` from the generic SDK and remove the Lighter-specific export.

## 4.3.1

### Patch Changes

- [#275](https://github.com/lifinance/perps-sdk/pull/275) [`882c3e3`](https://github.com/lifinance/perps-sdk/commit/882c3e335c053512892779b90dbc424dfeaf4f2d) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Retain delisted Hyperliquid markets for historical account data while excluding them from live market and trading flows.

- Updated dependencies [[`882c3e3`](https://github.com/lifinance/perps-sdk/commit/882c3e335c053512892779b90dbc424dfeaf4f2d)]:
  - @lifi/perps-types@3.3.1

## 4.3.0

### Minor Changes

- [#263](https://github.com/lifinance/perps-sdk/pull/263) [`b988876`](https://github.com/lifinance/perps-sdk/commit/b9888768be56fc84f6f2e0c8fc32118a11cbfa59) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `selectUserSetupActions`, which filters a provider's `setup` descriptors to those a user must satisfy (their `signers` include `USER`). Steps the SDK signs on its own are held back so onboarding lists render one card per user action instead of inert placeholders for steps `checkSetup` completes inline.

### Patch Changes

- Updated dependencies [[`73fcc51`](https://github.com/lifinance/perps-sdk/commit/73fcc51a843d9294d98c6e0228ea98ba28cf0a5f)]:
  - @lifi/perps-types@3.2.0

## 4.2.0

### Minor Changes

- [#252](https://github.com/lifinance/perps-sdk/pull/252) [`df52f91`](https://github.com/lifinance/perps-sdk/commit/df52f9175081de8a51b94145a8a7c5337d8b21c6) Thanks [@TristanNcl](https://github.com/TristanNcl)! - count HYPE and BTC as portfolio-margin collateral at their loan-to-value weight when computing available margin

### Patch Changes

- Updated dependencies [[`128ad0c`](https://github.com/lifinance/perps-sdk/commit/128ad0cf2ea7a862ad5626eb16b2b9aa8750ecc0), [`df52f91`](https://github.com/lifinance/perps-sdk/commit/df52f9175081de8a51b94145a8a7c5337d8b21c6)]:
  - @lifi/perps-types@3.1.0

## 4.1.0

### Minor Changes

- [#260](https://github.com/lifinance/perps-sdk/pull/260) [`09cd2b6`](https://github.com/lifinance/perps-sdk/commit/09cd2b6bbe2061afc1903d3ac622722500f1fd92) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Provider packages can now declare setup actions they complete themselves via `PerpsProviderPlugin.internalSetupActions`. `PerpsClient.checkSetup` drains each such pending step in place — building, signing, and executing it with the provider's own credentials — and omits it from the returned setup list. A descriptor whose `signers` include `USER` is never treated as internal, and a failed internal step never blocks setup: it stays unsatisfied and is retried on a later `checkSetup`. The Ondo `SESSION` signing arm now executes backend-authored request-bearing steps with the stored session token.

## 4.0.0

### Major Changes

- [#258](https://github.com/lifinance/perps-sdk/pull/258) [`5b463da`](https://github.com/lifinance/perps-sdk/commit/5b463da30aeea57d05bc7daa84610a088c9425c0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsSigner` now has exactly two values: `USER` (the end-user's wallet must sign or consent — expect a wallet interaction) and `SDK` (the provider package completes signing with credentials it holds or creates, no user interaction). The previous `AGENT` and `API_KEY` values are removed; each provider package is the authority on what `SDK` means for its venue. The array shape of `signers` is unchanged.

### Minor Changes

- [#257](https://github.com/lifinance/perps-sdk/pull/257) [`e5df3a5`](https://github.com/lifinance/perps-sdk/commit/e5df3a5b712fa8c1f0ba55e7161318473de1c762) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Parametrize the Lighter provider by instance config so a single implementation can back multiple Lighter deployments. `lighterProvider()` and `lighterWsProvider()` now accept a `providerKey`, `restUrl`, `wsUrl`, and `explorerTxBaseUrl`, and `LighterSigner` accepts the signing chain id — each instance namespaces its own market/asset registries, retry policy, and auth-token caches. A bare `lighterProvider()` is unchanged (`type: 'lighter'`, mainnet URLs, chain id 304). Adds the `lighter-rh` (Robinhood chain) instance constants and the `lighterRhInstance()` factory, plus `explorerTxUrlFromBase` for resolving explorer links from a per-instance base URL.

### Patch Changes

- Updated dependencies [[`5b463da`](https://github.com/lifinance/perps-sdk/commit/5b463da30aeea57d05bc7daa84610a088c9425c0)]:
  - @lifi/perps-types@3.0.0

## 3.1.1

### Patch Changes

- [#246](https://github.com/lifinance/perps-sdk/pull/246) [`92372e2`](https://github.com/lifinance/perps-sdk/commit/92372e20db4b30c7cb94466979dd56ff5fc73a2b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Polish package READMEs: consistent badge headers and structure, quick-start snippets, and a WebSocket section in the core README.

- Updated dependencies [[`92372e2`](https://github.com/lifinance/perps-sdk/commit/92372e20db4b30c7cb94466979dd56ff5fc73a2b)]:
  - @lifi/perps-types@2.0.1

## 3.1.0

### Minor Changes

- [#250](https://github.com/lifinance/perps-sdk/pull/250) [`195d3b4`](https://github.com/lifinance/perps-sdk/commit/195d3b492943dab672dcb2f2d692e29287208e80) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add `formatNumber`, a currency-symbol-free display formatter, and a `rounding: 'halfUp' | 'floor'` option on `FormatOptions` so ceiling-validated readouts (available balance, removable margin) can truncate toward zero.

## 3.0.0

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

### Patch Changes

- Updated dependencies [[`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307), [`5ba65da`](https://github.com/lifinance/perps-sdk/commit/5ba65daa6c3c2664d78d57ce4149784d79eba307)]:
  - @lifi/perps-types@2.0.0

## 2.4.0

### Minor Changes

- [#240](https://github.com/lifinance/perps-sdk/pull/240) [`7cb09a5`](https://github.com/lifinance/perps-sdk/commit/7cb09a53cf195089879b52eb7d84c0960da137b7) Thanks [@TristanNcl](https://github.com/TristanNcl)! - Add an optional `onProgress` sink to `PerpsClient.execute()` (new public `SignActionProgress` type, carried on `SignActionsContext`). Lighter's `EVM_TX` signer emits `submitted`/`confirmed` per broadcast leg (approve, deposit), so consumers can render a live per-transaction deposit stepper.

## 2.3.2

### Patch Changes

- [#236](https://github.com/lifinance/perps-sdk/pull/236) [`f56c36e`](https://github.com/lifinance/perps-sdk/commit/f56c36e6e80edf305d05b7e09540d9a329af9b88) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add a release changeset so the Ondo provider cache-sync fix branch triggers versioning and publish workflows.

## 2.3.1

### Patch Changes

- [#232](https://github.com/lifinance/perps-sdk/pull/232) [`0a2472d`](https://github.com/lifinance/perps-sdk/commit/0a2472df592899019d7a0597a15c1d4986e0633e) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Document that `SendAssetParams.collateral` and `SendAssetActionParams.collateral` carry the canonical `Asset.id` of the asset being moved (for Hyperliquid spot assets, the token index as a string), never a display symbol.

- Updated dependencies [[`0a2472d`](https://github.com/lifinance/perps-sdk/commit/0a2472df592899019d7a0597a15c1d4986e0633e)]:
  - @lifi/perps-types@1.15.1

## 2.3.0

### Minor Changes

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Execute rest-call action steps client-side for `authToken` providers: new optional `PerpsProviderPlugin.executeRestCallActions` hook owns the venue call and result mapping, and `PerpsClient.execute` routes `SigningMethod.AUTH_TOKEN` descriptors through it. Credential headers never transit the LI.FI backend — the follow-up `executeAction` submission is bookkeeping-only with `headers` stripped, and a bookkeeping failure does not mask a venue success.

### Patch Changes

- [#227](https://github.com/lifinance/perps-sdk/pull/227) [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add the auth-token signing taxonomy for venues authenticated by a client-held credential (Ondo first): `SigningMethod.AUTH_TOKEN` / `SigningMethod.SIWE`, `ActionType.SIWE_LOGIN`, the `RestCallActionStep`/`RestCallSignedActionStep` and `SiweActionStep`/`SiweSignedActionStep` pairs, and `OndoAccountConfig` in the `AccountConfig` union. `LIFI_DEPOSIT_CHAIN_BY_PROVIDER` is now `Partial` — providers without a LI.FI deposit chain (ondo) have no entry.

- Updated dependencies [[`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521), [`9b930d4`](https://github.com/lifinance/perps-sdk/commit/9b930d4af3b5671fe97589c73e0bc88db850f521)]:
  - @lifi/perps-types@1.15.0

## 2.2.0

### Minor Changes

- [#229](https://github.com/lifinance/perps-sdk/pull/229) [`59d359f`](https://github.com/lifinance/perps-sdk/commit/59d359f7e633ad7fbaa76194eb15017de3122954) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Encrypt the default `localStorageAdapter` at rest: session secrets are now stored as AES-GCM-256 ciphertext in `localStorage`, keyed by a non-extractable WebCrypto key held in IndexedDB, degrading to no-op writes / null reads when browser crypto storage is unavailable.

## 2.1.0

### Minor Changes

- [#215](https://github.com/lifinance/perps-sdk/pull/215) [`2c5445d`](https://github.com/lifinance/perps-sdk/commit/2c5445ddb857713ae6cad3e91be671f9dd1f67f4) Thanks [@TristanNcl](https://github.com/TristanNcl)! - feat: add accountSummary WS channel and fix Lighter PnL double-counting (ORD-817)

### Patch Changes

- Updated dependencies [[`2c5445d`](https://github.com/lifinance/perps-sdk/commit/2c5445ddb857713ae6cad3e91be671f9dd1f67f4)]:
  - @lifi/perps-types@1.13.0

## 2.0.0

### Major Changes

- [#219](https://github.com/lifinance/perps-sdk/pull/219) [`a5e7e17`](https://github.com/lifinance/perps-sdk/commit/a5e7e170cdfbb494ea284c949d685738d29348d4) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - SDK now owns wallet chain-switching for USER-signed EIP-712 actions via a consumer-supplied `switchChain` hook (`PerpsClientOptions.switchChain` / `setSwitchChain`), invoked at the single signing choke point. Adds a `sendAsset()` convenience wrapper. BREAKING: `signProviderSetupAction` and `executeProviderSetup` are now private (`executeProviderSetupAction` is the sole public setup entry), and `ExecuteProviderSetupParams` / `ExecuteProviderSetupResult` are no longer exported.

### Minor Changes

- [#222](https://github.com/lifinance/perps-sdk/pull/222) [`13654ca`](https://github.com/lifinance/perps-sdk/commit/13654ca609282b8e5f97265ae5d4f8df98b70ff0) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - SDK-owned per-leg wallet chain-switching now extends to `SigningMethod.EVM_TX` actions. `SignActionsContext` gains an optional bound `switchToChain(chainId)` that core populates from the consumer's `switchChain` hook, and Lighter's `EVM_TX` signer (deposit/approve/withdraw) switches the wallet to each leg's `txParams.chainId` before broadcasting. When no `switchChain` hook is configured (local/private-key signer) it retains the fail-loud wrong-chain guard rather than broadcasting on the wrong chain.

## 1.6.0

### Minor Changes

- [#213](https://github.com/lifinance/perps-sdk/pull/213) [`f669156`](https://github.com/lifinance/perps-sdk/commit/f669156731d7da41fe9b467adfaea95d35cb0464) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Execute Lighter's token-authenticated venue mutations (ACCOUNT_TYPE → /changeAccountTier, SET_REFERRAL → /referral/use) client-side via a direct Lighter POST, so the per-call auth token never transits the LI.FI backend. Tokens are minted per-call with a short (minutes) deadline and never persisted, and venue rule violations surface verbatim as PerpsError(ExchangeRejected). Core now tolerates actions that produce no backend-bound step: `signProviderSetupAction` returns `Promise<SignedActionStep | undefined>` (`undefined` when the plugin executed the action client-side), so callers collecting results into `SignedActionStep[]` must skip `undefined`.

### Patch Changes

- Updated dependencies [[`fecfa9b`](https://github.com/lifinance/perps-sdk/commit/fecfa9b3255b5f77a1b58b49d790500a61d56561)]:
  - @lifi/perps-types@1.11.0

## 1.5.6

### Patch Changes

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix WS resubscribe replay racing a concurrent subscribe: a channel subscribed while the reconnect replay loop is suspended is no longer sent twice. Replay now iterates a snapshot taken at replay start and re-checks the live registry before each send.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `getMarket` now throws a `MarketNotFound` `PerpsError` when the backend returns an empty markets list, instead of silently resolving `undefined` under a `Promise<Market>` type.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix `ReconnectingWebSocket.close()` never transitioning connection status to `disconnected`, which left `reconnect()` a no-op, `registerSub` sending into a dead socket, and new status listeners told `connected` after an explicit close.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix WS unsubscribe closures so double-invoking one (e.g. React StrictMode effect cleanup) no longer tears down a sibling subscription sharing the same channel.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Remove the reference-data registry's lookup-miss refetch. A registry miss now warns once and returns `undefined`; the index is reconciled solely by `sync()` through the HTTP layer, which every REST call and each WS (re)connect already performs. The backend owns reference-data freshness (Valkey-cached, kept warm), so the client-side cache-bypassing refetch — and the cooldown and load-generation guards it required — added no freshness and are gone.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `walkOrderbook` (and `buildQuote`) now throw a `ValidationError` `PerpsError` when an orderbook level's price or size does not parse to a finite number, instead of silently propagating NaN into the quote and reporting `insufficientLiquidity: false`.

- [#190](https://github.com/lifinance/perps-sdk/pull/190) [`d6c15bb`](https://github.com/lifinance/perps-sdk/commit/d6c15bbbf9239a20586ecf3bb6470261750e5395) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Count unrealized PnL toward available margin for `'gross'` collateral (Hyperliquid unified/portfolioMargin), matching the venue's buying-power accounting.

## 1.5.5

### Patch Changes

- [#167](https://github.com/lifinance/perps-sdk/pull/167) [`f7c77aa`](https://github.com/lifinance/perps-sdk/commit/f7c77aad84d81fbb2b9e9ac540298704f373af4b) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Stop misclassifying aborted requests as retryable server errors: `fetchWithRetry` now rethrows `AbortError` immediately (no retry, no backoff sleep), backoff sleeps are signal-aware, and `request` no longer wraps a cancellation as a `ServerError`.

## 1.5.4

### Patch Changes

- [#161](https://github.com/lifinance/perps-sdk/pull/161) [`bfdfd6c`](https://github.com/lifinance/perps-sdk/commit/bfdfd6cf53b7e79ed035378ad2430a9ffdf03ab5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Streamed quotes from `subscribeQuote` now track the live market context (mark price and funding) instead of the snapshot taken at subscribe time, so price impact no longer drifts as the market moves.

## 1.5.3

### Patch Changes

- [#165](https://github.com/lifinance/perps-sdk/pull/165) [`e2da3cf`](https://github.com/lifinance/perps-sdk/commit/e2da3cf245ebe2f8b6adab24fa269cbef2f49f4f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Make `PerpsWsClient.close()` terminal: a subscription whose provider init is suspended mid-flight when `close()` runs now aborts instead of resurrecting a live auto-reconnecting socket, and `subscribe`/`subscribeQuote` calls after `close()` reject with a typed error.

- Updated dependencies [[`0390904`](https://github.com/lifinance/perps-sdk/commit/0390904489fdacee26af87dce33cbe960e8d8f4e)]:
  - @lifi/perps-types@1.6.0

## 1.5.2

### Patch Changes

- [#158](https://github.com/lifinance/perps-sdk/pull/158) [`ac4f00d`](https://github.com/lifinance/perps-sdk/commit/ac4f00d874fcaeb6fa93ffd9645781593658f75f) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Fix Hyperliquid account summaries double-counting locked margin and unrealized PnL: `accountValue` is total venue equity, so `availableMargin` now subtracts locked margin from it and `portfolioValue` no longer re-adds margin/PnL; `summarizeAccount` takes a `CollateralSemantics` (`'free' | 'gross' | 'equity'`) instead of the `collateralIsGross` boolean, and per-dex equity/margin now read `marginSummary` (whole account, isolated positions included) rather than the cross-only summary.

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

- [#133](https://github.com/lifinance/perps-sdk/pull/133) [`32d357d`](https://github.com/lifinance/perps-sdk/commit/32d357d9965922c8179b83a309f4eab4df9aa627) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Standardize the package README

- Updated dependencies [[`32d357d`](https://github.com/lifinance/perps-sdk/commit/32d357d9965922c8179b83a309f4eab4df9aa627)]:
  - @lifi/perps-types@1.0.1

## 1.0.0

### Major Changes

- [`7810be5`](https://github.com/lifinance/perps-sdk/commit/7810be57709a875c0be520c66d0457cc8b551f4c) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - First stable release of the LI.FI Perps SDK — a unified TypeScript interface for trading perpetuals across multiple DEXes. This release reshapes the SDK into a focused set of packages and finalizes the public API.

  **Packages**

  - `@lifi/perps-sdk` — core client (`PerpsClient`), service functions, and the realtime `PerpsWsClient`.
  - `@lifi/perps-sdk-provider-hyperliquid` and `@lifi/perps-sdk-provider-lighter` — per-DEX provider plugins registered on the client.
  - `@lifi/perps-types` — shared, zero-dependency types underpinning the whole stack.

  **Unified market model**

  - Markets, assets, and categories are modeled with an explicit collateral partition. A market is referenced by an opaque `marketId` / `MarketRef` rather than a display symbol, so the same code addresses any venue.
  - Market-structure reads (markets, assets, prices, OHLCV, orderbook) resolve through the LI.FI backend; per-user reads (account, positions, orders, fills, activity) go directly to the venue.

  **Provider plugin architecture**

  - A single `PerpsProvider` plugin SPI: register provider plugins on the client and route every call by provider key.
  - Descriptor-driven signing — each action declares its signing method (agent key, wallet EIP-712, or EVM transaction) and is dispatched automatically. One-time setup (`checkSetup` → `executeSetup`) provisions a per-user signing agent, after which orders need no wallet prompt.

  **Realtime**

  - `PerpsWsClient` with ref-counted subscription fan-out, automatic reconnect and replay, and schema-validated frames. Channels for prices, orderbook, candles, fills, order updates, positions, and spot balances, plus streaming quotes over the orderbook.

  **Quotes, order math, and formatting**

  - One-shot `getQuote` with a VWAP book-walk, position/order math helpers (liquidation distance, effective leverage, removable margin), and provider-correct price/size formatting and liquidation-price estimation.
  - Exact decimal handling of order-submission values via big.js, with canonical financial display formatters.

  **Resilience**

  - Retry transport with per-provider rate-limit policies and automatic nonce-refresh retries on execution.

  Additional client surfaces: `getMeta`, terms acceptance, governance vote counts, and token metadata.

### Minor Changes

- [#29](https://github.com/lifinance/perps-sdk/pull/29) [`c80a93b`](https://github.com/lifinance/perps-sdk/commit/c80a93b316dfc56072dc87617bf7a8b280cdcfd1) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Unify the account-summary surface on a single `getAccountSummary` name. The provider-interface method, the `PerpsClient` method, and both providers' standalone exports (formerly `getPortfolioSummary`, `summarizeHyperliquidAccount`, and `summarizeLighterAccount`) are now all named `getAccountSummary`. The result type `AccountSummary` is unchanged. This is a rename only — no behavioural change.

### Patch Changes

- Updated dependencies [[`7810be5`](https://github.com/lifinance/perps-sdk/commit/7810be57709a875c0be520c66d0457cc8b551f4c)]:
  - @lifi/perps-types@1.0.0
