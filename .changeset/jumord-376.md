---
'@lifi/perps-sdk-provider-extended': patch
---

When Extended refuses a WebSocket subscription (other than a refused API key), the SDK drops that wire and rejects every channel on it with an `ExchangeRejected` error that carries Extended's code and message. A reconnect does not send the refused subscribe again. Before, the channel looked healthy but never received data.
