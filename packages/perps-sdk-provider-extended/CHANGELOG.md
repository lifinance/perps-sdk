# @lifi/perps-sdk-provider-extended

## 3.1.1

### Patch Changes

- [#892](https://github.com/lifinance/perps-sdk/pull/892) [`b1e609a`](https://github.com/lifinance/perps-sdk/commit/b1e609a2e8c8cc82aa1540ef33b0d669618a4d5d) Thanks [@Kayanski](https://github.com/Kayanski)! - The Extended `positions` stream drops a position when Extended reports it `CLOSED`. Extended keeps the last size on a closed position, so closed positions stayed in the streamed list until the next snapshot.

- Updated dependencies [[`377f6aa`](https://github.com/lifinance/perps-sdk/commit/377f6aac52bb0bb88d71825c0dff2a7e892730ae)]:
  - @lifi/perps-types@33.5.0

## 3.1.0

### Minor Changes

- [#878](https://github.com/lifinance/perps-sdk/pull/878) [`5f26449`](https://github.com/lifinance/perps-sdk/commit/5f26449772fb95d3794c077ce199ff44595d5fa0) Thanks [@Kayanski](https://github.com/Kayanski)! - Add `getPortfolioHistory` to the Extended provider. The 7-day, 30-day and all-time ranges read Extended's daily equity and total PnL charts. Extended has no intraday samples, so a 24-hour read throws `ValidationError`. A bounded read without an opening sample takes it from the next wider preset.

### Patch Changes

- [#879](https://github.com/lifinance/perps-sdk/pull/879) [`9f6443f`](https://github.com/lifinance/perps-sdk/commit/9f6443fba5aa2f484357a71bb586f13188f4908c) Thanks [@Kayanski](https://github.com/Kayanski)! - The Extended order book applies a delta to the snapshot level at the same price, even when the two frames spell the price differently (`46664.000000` and `46664`). Stale levels no longer stay in the book and cross the spread.

- [#883](https://github.com/lifinance/perps-sdk/pull/883) [`043191b`](https://github.com/lifinance/perps-sdk/commit/043191b44dd5820deba701d21b689c651bc18b70) Thanks [@Kayanski](https://github.com/Kayanski)! - An Extended refusal (a 4xx whose body names an Extended error code) now throws an `ExtendedApiError` with a plain message, without the API path or the code: `Invalid price value.` (1141) reads `The limit price is too far from the mark price for Extended. Move it closer to the mark price.` Known order, market and leverage codes also get a matching `PerpsErrorCode`, for example `InsufficientBalance` for 1140 and `ValidationError` for 1141. The path and code stay on `venueCode` and `httpStatus`. A 5xx, or a body without an error code, keeps the diagnostic message.

- [#882](https://github.com/lifinance/perps-sdk/pull/882) [`a2aa12d`](https://github.com/lifinance/perps-sdk/commit/a2aa12d04b32208425d44f6975d74ba343e86787) Thanks [@Kayanski](https://github.com/Kayanski)! - Extended decimals arrive without trailing zeros. Extended pads every decimal to 16 places (`"0.0066100000000000"`); fills, orders, fees, positions, balances and WebSocket frames now carry the canonical spelling (`"0.00661"`).

- Updated dependencies [[`eabda53`](https://github.com/lifinance/perps-sdk/commit/eabda5329339a48fb9d4640a6b43c62d49be7a02), [`6c60f34`](https://github.com/lifinance/perps-sdk/commit/6c60f3459e531fee94b4bb406f1bf1b5bdc3f994)]:
  - @lifi/perps-types@33.3.0

## 3.0.0

### Major Changes

- [#865](https://github.com/lifinance/perps-sdk/pull/865) [`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Read venue fees for each market, use optional builder fee side rules, and show the Lighter builder fee separately from the total fee.

  Extended, Hyperliquid, and Ondo remove the public constants `EXTENDED_BASE_FEE_TIER`, `HYPERLIQUID_FEE_TIER_FALLBACK`, and `ONDO_BASE_FEE_TIER`, respectively. Use `getBaseFeeTier` for the public base tier or `PerpsClient.getFeeTierForMarket` for the market rate for an account.

### Patch Changes

- [#869](https://github.com/lifinance/perps-sdk/pull/869) [`78a00ad`](https://github.com/lifinance/perps-sdk/commit/78a00ad84b10181ad1d35342716278869af16fc5) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Add an optional validation hook for provider plugins. Lighter and Extended reject mismatched deposits. Hyperliquid rejects mismatched withdrawals and asset sends before the wallet signs.

- Updated dependencies [[`408d545`](https://github.com/lifinance/perps-sdk/commit/408d545c00e06fd807dec398c54db03c257cb716)]:
  - @lifi/perps-types@33.2.0

## 2.1.0

### Minor Changes

- [#831](https://github.com/lifinance/perps-sdk/pull/831) [`59c0bbf`](https://github.com/lifinance/perps-sdk/commit/59c0bbf8d5929787760e638140a3e5522117476e) Thanks [@Kayanski](https://github.com/Kayanski)! - Extended `TWAP` order rows map to a `TwapOrder` in `getOrders`, `getOrder` and the `orderUpdates` stream, with `durationSeconds` from the row's `twap.durationSeconds` and `startedAt` from its creation time. A `TWAP` row without a valid `twap.durationSeconds` fails mapping. The `TOB` (top of book) time in force maps to `TimeInForce.POST_ONLY`.

  An Extended order row without `filledQty` reads as unfilled only when its status is `NEW` or `UNTRIGGERED`. For any other status the row fails mapping: `getOrders` drops it with a warning that names the order id and status, and `getOrder` throws, instead of reporting nothing filled.

  `ExtendedOrder` types `status` and `timeInForce` as the documented literals (`ExtendedOrderStatus`, `ExtendedTimeInForce`) and adds the optional `twap` field (`ExtendedOrderTwap`).

### Patch Changes

- [#848](https://github.com/lifinance/perps-sdk/pull/848) [`21d8818`](https://github.com/lifinance/perps-sdk/commit/21d8818b49a2c96ed9c3452f636285e89405bb1a) Thanks [@Kayanski](https://github.com/Kayanski)! - The SDK deletes the stored Extended credentials only when Extended refuses the stored API key.

  - Through the LI.FI API proxy, a 401 with a body comes from the LI.FI API (for example an incorrect `x-lifi-api-key`), not from Extended. It now throws a `ThirdPartyError` whose message names the LI.FI API, and the credentials stay. A signed step, a withdrawal or a deposit that the LI.FI API refuses reports `Failed` with `ThirdPartyError`, because the request did not reach Extended. A proxied 401 with an empty body, and every 401 straight from Extended, still throw `Unauthorized` and remove the credentials.
  - `ExtendedCredentialStore.remove(address, rejectedApiKey?)` removes the record only while it still holds the refused API key, and resolves `false` when it kept a record for that reason. A late refusal of an earlier key does not delete a newer one: a read runs once more with the newer key, and the WebSocket account subscription subscribes again with it.
  - A 401 that the API-key setup step ignores, such as on the referral request, no longer causes a later `Unauthorized` result to delete the new credentials.

- [#833](https://github.com/lifinance/perps-sdk/pull/833) [`b3e2c44`](https://github.com/lifinance/perps-sdk/commit/b3e2c441e5c0a65be3299842b4cccf759994b4be) Thanks [@Kayanski](https://github.com/Kayanski)! - Extended fills and orders pages now agree with their `pagination`:

  - `getFills` sends `endTime` to Extended and stops at the first row older than `startTime`, so a window no longer returns an empty page with `hasMore: true`.
  - `getOrders` with `statuses` pages past rows that do not match.
  - `getOrders` returns at most `limit` orders per page, also when a history TP/SL row maps to two orders. Open orders come first, then history; a cursor walk returns each order once.
  - A page shorter than `limit` no longer ends the data, because Extended caps some routes. The data ends at a page without a cursor or an empty page.
  - A cursor that is not a string or a number throws `SDKError`.

  One read sends at most 5 venue requests and returns the cursor where it stopped.

- [#834](https://github.com/lifinance/perps-sdk/pull/834) [`491a9d4`](https://github.com/lifinance/perps-sdk/commit/491a9d47bd393d4ba648060629757eb4889d1806) Thanks [@Kayanski](https://github.com/Kayanski)! - `getActivity` returns every requested type Extended serves: deposits and withdrawals, funding payments, and liquidation and deleverage trades (as `LIQUIDATION` activities). A request with no type filter returns all of them. The sources are merged newest first under one cursor, in the same format as the Ondo provider. Before, a request with no filter returned no funding and no liquidations.

  - A page holds no row older than a row that a source with more rows has not returned yet, so the merged order holds across pages also when the sources page at different sizes.
  - `startTime` and `endTime` go to Extended's asset operations, `endTime` to the trades, and `startTime` to the funding history, so an old `endTime` no longer gives empty pages with `hasMore: true`.
  - A trade whose `tradeType` is not `LIQUIDATION` or `DELEVERAGE` is skipped, and a liquidation without a readable `value` has no `liquidatedNotionalPosition`.

- [#830](https://github.com/lifinance/perps-sdk/pull/830) [`3a72f30`](https://github.com/lifinance/perps-sdk/commit/3a72f30a31439e1ad3e76c90fbbd40c53882bc3c) Thanks [@Kayanski](https://github.com/Kayanski)! - Mark Extended liquidation and deleverage fills: `Fill.liquidation` is set on the taker side of a `LIQUIDATION` or `DELEVERAGE` trade, with `method: DELEVERAGE` for a deleverage. The maker side is the counterparty (the Extended Vault, or the deleveraged trader) and does not carry it. REST and the WebSocket fills stream both carry it.

  `getActivity` follows the same rule: only the taker side of a forced trade is a liquidation activity.

- [#832](https://github.com/lifinance/perps-sdk/pull/832) [`90591d2`](https://github.com/lifinance/perps-sdk/commit/90591d2c36baa489249b5d877da70a874975edfd) Thanks [@Kayanski](https://github.com/Kayanski)! - When Extended refuses a WebSocket subscription (other than a refused API key), the SDK drops that wire and rejects every channel on it with an `ExchangeRejected` error that carries Extended's code and message. A reconnect does not send the refused subscribe again. Before, the channel looked healthy but never received data.

- [#836](https://github.com/lifinance/perps-sdk/pull/836) [`70dfa5f`](https://github.com/lifinance/perps-sdk/commit/70dfa5f2f57edd7a7dadef5baa0bdc686d605c7a) Thanks [@Kayanski](https://github.com/Kayanski)! - An Extended deposit continues when the `onProgress` callback throws on a `submitted` or a `confirmed` leg. The SDK waits for each receipt and returns every confirmed leg in `signed`, so the backend records the deposit. The SDK logs the callback error as a warning, and the error does not change the result.

- [#838](https://github.com/lifinance/perps-sdk/pull/838) [`ace0ed7`](https://github.com/lifinance/perps-sdk/commit/ace0ed71627f1498e578cb257472ca8d87c9a630) Thanks [@Kayanski](https://github.com/Kayanski)! - `mapOrder` and `mapFill` map the Extended `BUY` / `SELL` side through one shared `mapSide` function. No behavior change.

- [#853](https://github.com/lifinance/perps-sdk/pull/853) [`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007) Thanks [@philippzentner](https://github.com/philippzentner)! - Use TypeScript 7 through TSRS to build the CommonJS, ESM, and declaration files. The package entry points stay the same.

- Updated dependencies [[`7c805ea`](https://github.com/lifinance/perps-sdk/commit/7c805eafc5b86fd68019dae842971ff459b7a007), [`540d272`](https://github.com/lifinance/perps-sdk/commit/540d272c3a40197aa5d6259140cda57c74353888), [`1414282`](https://github.com/lifinance/perps-sdk/commit/141428228e944b0d73f1acd01fd1a48cce31f23c)]:
  - @lifi/perps-types@33.1.0

## 2.0.0

### Major Changes

- [#839](https://github.com/lifinance/perps-sdk/pull/839) [`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - `PerpsProviderPlugin` has no `triggerOrders` member. The Hyperliquid, Lighter, Lighter RH, Ondo, and Extended providers do not declare it. Read the TP/SL rules of a provider from `Provider.rules.orders.trigger`, which `getProviders` gives. `LIGHTER_MARKET_SLIPPAGE_PERCENT` stays exported.

### Patch Changes

- Updated dependencies [[`d247770`](https://github.com/lifinance/perps-sdk/commit/d2477708725dafe3554f178feb5cec77744b97d9), [`056f465`](https://github.com/lifinance/perps-sdk/commit/056f46502c99461229c54fa7d1a944a55a6d82db), [`409c8aa`](https://github.com/lifinance/perps-sdk/commit/409c8aa7d28a33be8db66aa3ed5809217c319a40)]:
  - @lifi/perps-sdk@39.0.0
  - @lifi/perps-types@33.0.0

## 1.0.0

### Minor Changes

- [#824](https://github.com/lifinance/perps-sdk/pull/824) [`79286d9`](https://github.com/lifinance/perps-sdk/commit/79286d9f84f5af1a699c58e29e3c63175956bf60) Thanks [@aaronmboyd](https://github.com/aaronmboyd)! - Each `AccountConfig` arm has a required `pooledCollateral: boolean`. The value is `true` when the account holds spot and perps collateral in one balance.

  - Hyperliquid sets `true` for the `unifiedAccount` and `portfolioMargin` abstraction modes, and `false` for all other modes.
  - Lighter and Lighter RH set `true` for the unified trading mode (`accountTradingMode` `1`), and `false` for all other modes.
  - Ondo and Extended always set `false`.

  Action: code that builds a `HyperliquidAccountConfig`, `LighterAccountConfig`, `OndoAccountConfig`, or `ExtendedAccountConfig` must set `pooledCollateral`.

### Patch Changes

- Updated dependencies [[`02f114e`](https://github.com/lifinance/perps-sdk/commit/02f114ef3ed4825afffb6331575edb284a0a8807), [`a39bf23`](https://github.com/lifinance/perps-sdk/commit/a39bf23b9d1a9ce7fbef237888cedf5a3e9b80a5), [`7e268dd`](https://github.com/lifinance/perps-sdk/commit/7e268dd1d89572896fbc7b7a9dcb521016c4c18a), [`c20bbc9`](https://github.com/lifinance/perps-sdk/commit/c20bbc9a4638b0d3fcf0b79ca0c7a25d12e4dce7), [`155402b`](https://github.com/lifinance/perps-sdk/commit/155402ba719dded18a2ff03d0637f059014b85d8), [`79286d9`](https://github.com/lifinance/perps-sdk/commit/79286d9f84f5af1a699c58e29e3c63175956bf60)]:
  - @lifi/perps-sdk@38.0.0
  - @lifi/perps-types@32.0.0

## 0.1.0

### Minor Changes

- [#797](https://github.com/lifinance/perps-sdk/pull/797) [`bc3b24e`](https://github.com/lifinance/perps-sdk/commit/bc3b24ebacc5d7abcbea8c8d9e200e8677c3b07d) Thanks [@Kayanski](https://github.com/Kayanski)! - Publish the Extended provider plugin. It signs orders, transfers and withdrawals with the account's Stark key, keeps the Extended API key in the client, and reads the account through the Extended API. `ExtendedStarkMessage` and its field types give the exact Stark message shapes that the provider signs.

### Patch Changes

- Updated dependencies [[`774aafb`](https://github.com/lifinance/perps-sdk/commit/774aafbb6efe9d1ceaee105457fb982fe6c66f56), [`fdfa5da`](https://github.com/lifinance/perps-sdk/commit/fdfa5da8941d5d08e502f1fe3e967931994822a5), [`e8cc8b1`](https://github.com/lifinance/perps-sdk/commit/e8cc8b183d5c414d8fa5b625b0355832c6b70c57)]:
  - @lifi/perps-types@31.1.0
