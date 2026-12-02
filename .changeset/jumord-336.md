---
"@lifi/perps-sdk-provider-lighter": minor
---

The WebSocket account lookup uses the REST host and the request hold of the Lighter provider registered for the same provider key. When that provider has `getAccountIndex`, the account lookup ignores the `restUrl` option of `lighterWsProvider()`. `LighterPerpsProvider` adds the optional `getAccountIndex` method.
