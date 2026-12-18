---
"@lifi/perps-sdk-provider-extended": patch
---

The Extended `positions` stream drops a position when Extended reports it `CLOSED`. Extended keeps the last size on a closed position, so closed positions stayed in the streamed list until the next snapshot.
