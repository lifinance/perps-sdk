---
'@lifi/perps-sdk-provider-extended': patch
---

`getActivity` returns every requested type Extended serves: deposits and withdrawals, funding payments, and liquidation and deleverage trades (as `LIQUIDATION` activities). A request with no type filter returns all of them. The sources are merged newest first under one cursor, in the same format as the Ondo provider. Before, a request with no filter returned no funding and no liquidations.
