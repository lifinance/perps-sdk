# @lifi/perps-sdk-provider-extended

## 0.1.0

### Minor Changes

- [#797](https://github.com/lifinance/perps-sdk/pull/797) [`bc3b24e`](https://github.com/lifinance/perps-sdk/commit/bc3b24ebacc5d7abcbea8c8d9e200e8677c3b07d) Thanks [@Kayanski](https://github.com/Kayanski)! - Publish the Extended provider plugin. It signs orders, transfers and withdrawals with the account's Stark key, keeps the Extended API key in the client, and reads the account through the Extended API. `ExtendedStarkMessage` and its field types give the exact Stark message shapes that the provider signs.

### Patch Changes

- Updated dependencies [[`774aafb`](https://github.com/lifinance/perps-sdk/commit/774aafbb6efe9d1ceaee105457fb982fe6c66f56), [`fdfa5da`](https://github.com/lifinance/perps-sdk/commit/fdfa5da8941d5d08e502f1fe3e967931994822a5), [`e8cc8b1`](https://github.com/lifinance/perps-sdk/commit/e8cc8b183d5c414d8fa5b625b0355832c6b70c57)]:
  - @lifi/perps-types@31.1.0
