---
'@lifi/perps-sdk-provider-extended': patch
---

Mark Extended liquidation and deleverage fills: `Fill.liquidation` is set on the taker side of a `LIQUIDATION` or `DELEVERAGE` trade, with `method: DELEVERAGE` for a deleverage. The maker side is the counterparty (the Extended Vault, or the deleveraged trader) and does not carry it. REST and the WebSocket fills stream both carry it.

`getActivity` follows the same rule: only the taker side of a forced trade is a liquidation activity.
