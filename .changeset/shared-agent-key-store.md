---
"@lifi/perps-sdk": minor
"@lifi/perps-sdk-provider-hyperliquid": patch
---

Add `AgentKeyStore`, `AgentKey` and `AgentKeyStoreOptions` to `@lifi/perps-sdk`. The store keeps the agent keypair of one provider for each user address. `HyperliquidAgentStore` now extends it, with the same storage keys and the same behavior. `HyperliquidAgent` is now an alias of `AgentKey`. Add `agentKeyMethods`, `getAgentToRevoke` and `removeAgentOnRevoke` for the agent methods, the `REVOKE_SESSION_AGENT` request and the key removal after a revoke. The Hyperliquid provider uses them, with the same results and errors.
