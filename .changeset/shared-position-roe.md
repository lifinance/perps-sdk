---
"@lifi/perps-sdk": minor
"@lifi/perps-sdk-provider-hyperliquid": patch
"@lifi/perps-sdk-provider-ondo": patch
---

Add `calculatePositionRoe`, `remarkPositionRoe` and `isLeverageEqualToSetting` to `@lifi/perps-sdk`. The Hyperliquid, Ondo and TxFlow providers use them for `calculateRoe`, `remarkPosition` and `isLeverageEqual`, with the same results. Extended uses `isLeverageEqualToSetting` and keeps its own `calculateRoe` and `remarkPosition`.
