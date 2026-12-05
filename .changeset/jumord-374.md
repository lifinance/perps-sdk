---
'@lifi/perps-sdk-provider-extended': patch
---

Mark Extended liquidation and deleverage fills: `Fill.liquidation` is set from the trade type, with `method: DELEVERAGE` for a deleverage. REST and the WebSocket fills stream both carry it.
