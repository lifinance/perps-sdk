---
"@lifi/perps-sdk": minor
"@lifi/perps-sdk-provider-ondo": patch
---

Add `roundDecimalStringToIncrement` to `@lifi/perps-sdk`. It rounds a decimal string to a multiple of an increment that need not be a power of ten. The Extended and Ondo providers use it to snap order prices and sizes, and no longer depend on `big.js`. An order price or size that does not match the decimal pattern now throws a `ValidationError`.
