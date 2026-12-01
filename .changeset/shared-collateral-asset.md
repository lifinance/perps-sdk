---
"@lifi/perps-sdk": minor
"@lifi/perps-sdk-provider-ondo": patch
---

Add `requireProviderCollateralAsset` to `@lifi/perps-sdk`. It reads the collateral asset of a provider from the backend provider metadata. `requireOndoCollateralAsset` uses it and keeps the same result and error.
