---
'@lifi/perps-sdk-provider-extended': minor
---

Extended `TWAP` order rows map to a `TwapOrder` in `getOrders`, `getOrder` and the `orderUpdates` stream, with `durationSeconds` from the row's `twap.durationSeconds` and `startedAt` from its creation time. A `TWAP` row without a valid `twap.durationSeconds` fails mapping. The `TOB` (top of book) time in force maps to `TimeInForce.POST_ONLY`.

An Extended order row without `filledQty` reads as unfilled only when its status is `NEW` or `UNTRIGGERED`. For any other status the row fails mapping: `getOrders` drops it with a warning that names the order id and status, and `getOrder` throws, instead of reporting nothing filled.

`ExtendedOrder` types `status` and `timeInForce` as the documented literals (`ExtendedOrderStatus`, `ExtendedTimeInForce`) and adds the optional `twap` field (`ExtendedOrderTwap`).
