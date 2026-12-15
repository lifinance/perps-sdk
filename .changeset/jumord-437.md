---
"@lifi/perps-sdk-provider-extended": patch
---

The Extended order book applies a delta to the snapshot level at the same price, even when the two frames spell the price differently (`46664.000000` and `46664`). Stale levels no longer stay in the book and cross the spread.
