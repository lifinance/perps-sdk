---
'@lifi/perps-sdk-provider-extended': patch
---

`getActivity` returns every requested type Extended serves: deposits and withdrawals, funding payments, and liquidation and deleverage trades (as `LIQUIDATION` activities). A request with no type filter returns all of them. The sources are merged newest first under one cursor, in the same format as the Ondo provider. Before, a request with no filter returned no funding and no liquidations.

- A page holds no row older than a row that a source with more rows has not returned yet, so the merged order holds across pages also when the sources page at different sizes.
- `startTime` and `endTime` go to Extended's asset operations, `endTime` to the trades, and `startTime` to the funding history, so an old `endTime` no longer gives empty pages with `hasMore: true`.
- A trade whose `tradeType` is not `LIQUIDATION` or `DELEVERAGE` is skipped, and a liquidation without a readable `value` has no `liquidatedNotionalPosition`.
