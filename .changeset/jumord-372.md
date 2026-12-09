---
'@lifi/perps-sdk-provider-extended': patch
---

Extended fills and orders pages now agree with their `pagination`:

- `getFills` sends `endTime` to Extended and stops at the first row older than `startTime`, so a window no longer returns an empty page with `hasMore: true`.
- `getOrders` with `statuses` pages past rows that do not match.
- `getOrders` returns at most `limit` orders per page, also when a history TP/SL row maps to two orders. Open orders come first, then history; a cursor walk returns each order once.
- A page shorter than `limit` no longer ends the data, because Extended caps some routes. The data ends at a page without a cursor or an empty page.
- A cursor that is not a string or a number throws `SDKError`.

One read sends at most 5 venue requests and returns the cursor where it stopped.
