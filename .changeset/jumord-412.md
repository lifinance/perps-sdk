---
"@lifi/perps-sdk": minor
"@lifi/perps-sdk-provider-extended": major
"@lifi/perps-sdk-provider-hyperliquid": major
"@lifi/perps-sdk-provider-lighter": minor
"@lifi/perps-sdk-provider-ondo": major
"@lifi/perps-types": minor
---

Read venue fees for each market, use optional builder fee side rules, and show the Lighter builder fee separately from the total fee.

Extended, Hyperliquid, and Ondo remove the public constants `EXTENDED_BASE_FEE_TIER`, `HYPERLIQUID_FEE_TIER_FALLBACK`, and `ONDO_BASE_FEE_TIER`, respectively. Use `getBaseFeeTier` for the public base tier or `PerpsClient.getFeeTierForMarket` for the market rate for an account.
