# @lifi/perps-sdk-provider-extended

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
