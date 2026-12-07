---
'@lifi/perps-sdk-provider-extended': patch
---

The SDK deletes the stored Extended credentials only when Extended refuses the stored API key.

- Through the LI.FI API proxy, a 401 with a body comes from the LI.FI API (for example an incorrect `x-lifi-api-key`), not from Extended. It now throws a `ThirdPartyError` whose message names the LI.FI API, and the credentials stay. A proxied 401 with an empty body, and every 401 straight from Extended, still throw `Unauthorized` and remove the credentials.
- `ExtendedCredentialStore.remove(address, rejectedApiKey?)` removes the record only while it still holds the refused API key, so a late refusal of an earlier key does not delete a newer one. Reads, signed steps and the WebSocket account subscription pass the key their request carried.
