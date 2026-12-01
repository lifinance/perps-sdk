---
"@lifi/perps-sdk": minor
"@lifi/perps-sdk-provider-extended": patch
"@lifi/perps-sdk-provider-hyperliquid": patch
"@lifi/perps-sdk-provider-lighter": patch
"@lifi/perps-sdk-provider-ondo": patch
---

Add `ProviderContextRef`, `ProviderContext`, `VENUE_RETRY_DEFAULTS` and `assertNever` to `@lifi/perps-sdk`. The Hyperliquid, Ondo and Extended providers use `VENUE_RETRY_DEFAULTS` for their venue retry policy, with the same values. The Hyperliquid provider uses `ProviderContextRef`. Every provider uses the shared `assertNever` in its account-config projection.
