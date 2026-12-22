---
"@lifi/perps-types": minor
"@lifi/perps-sdk": minor
---

`BaseMarket` has an optional `isRfq` flag. The flag marks a market where market makers quote each order and the order book does not set the fill price. `MarketDisplay` and `PerpsMarketDisplay` carry it too, so positions, orders and fills say whether their market is RFQ.
