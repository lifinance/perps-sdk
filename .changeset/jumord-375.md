---
'@lifi/perps-sdk-provider-extended': patch
---

An Extended order row without `filledQty` reads as unfilled only when its status is `NEW` or `UNTRIGGERED`. For any other status the row fails mapping: `getOrders` drops it with a warning and `getOrder` throws, instead of reporting nothing filled.
