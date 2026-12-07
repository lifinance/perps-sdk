---
'@lifi/perps-sdk-provider-ondo': patch
---

The Ondo provider treats an empty `pageInfo.nextCursor` as the last page. Ondo sends this empty cursor on the last page of a list. The provider gave an empty page with `hasMore: true` and the same cursor on each call. Now these reads end correctly:

- `getOrders` for open orders returns the running TWAPs.
- `getOrders` for the order history ends on the last page.
- `getFills` for the trade history ends on the last page.
