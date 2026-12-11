---
"@lifi/perps-types": minor
"@lifi/perps-sdk-provider-hyperliquid": minor
---

Add the optional `unrealizedPnl` and `returnOnEquity` fields to `Balance`. Hyperliquid fills them on priced spot balances from the `entryNtl` cost basis, in the account read and in the `spotBalances` stream. A balance without a positive cost basis has neither field.
