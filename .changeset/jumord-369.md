---
'@lifi/perps-sdk-provider-extended': patch
---

The SDK deletes the stored Extended credentials only when Extended refuses the stored API key.

- Through the LI.FI API proxy, a 401 with a body comes from the LI.FI API (for example an incorrect `x-lifi-api-key`), not from Extended. It now throws a `ThirdPartyError` whose message names the LI.FI API, and the credentials stay. A signed step, a withdrawal or a deposit that the LI.FI API refuses reports `Failed` with `ThirdPartyError`, because the request did not reach Extended. A proxied 401 with an empty body, and every 401 straight from Extended, still throw `Unauthorized` and remove the credentials.
- `ExtendedCredentialStore.remove(address, rejectedApiKey?)` removes the record only while it still holds the refused API key, and resolves `false` when it kept a record for that reason. A late refusal of an earlier key does not delete a newer one: a read runs once more with the newer key, and the WebSocket account subscription subscribes again with it.
- A 401 that the API-key setup step ignores, such as on the referral request, no longer causes a later `Unauthorized` result to delete the new credentials.
