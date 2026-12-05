---
"@lifi/perps-sdk": minor
"@lifi/perps-sdk-provider-hyperliquid": patch
---

Add `signEip712ActionSteps` to `@lifi/perps-sdk`. It signs EIP-712 action steps with the stored agent key, or with the user's wallet for a `USER` batch. `hyperliquidSignActions` uses it and keeps the same behavior.
