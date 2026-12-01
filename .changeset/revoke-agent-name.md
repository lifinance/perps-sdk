---
"@lifi/perps-types": minor
---

Add the optional `agentName` to `RevokeAgentParams`. The TxFlow provider sends the label of the device agent on `REVOKE_AGENT`, so the backend does not revoke the live agent of another device. Hyperliquid sends no parameters, as before.
