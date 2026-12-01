---
"@lifi/perps-sdk": minor
"@lifi/perps-sdk-provider-hyperliquid": patch
---

Add `AgentKeyStore`, `AgentKey` and `AgentKeyStoreOptions` to `@lifi/perps-sdk`. The store keeps the agent keypair of one provider for each user address. `HyperliquidAgentStore` now extends it, with the same storage keys and the same behavior. `HyperliquidAgent` is now an alias of `AgentKey`.
