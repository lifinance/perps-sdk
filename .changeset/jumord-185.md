---
"@lifi/perps-types": minor
"@lifi/perps-sdk": minor
---

A client can send product analytics with an action. `PerpsClient.execute` and `executeAction` accept an optional `analytics` object. The order, TWAP, `updatePositionTpSl`, and `sendAsset` methods accept it in an optional second argument. The SDK sends the object unchanged to `/executeAction` and never to `/createAction`.
