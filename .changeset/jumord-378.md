---
'@lifi/perps-sdk-provider-extended': patch
---

An Extended deposit continues when the `onProgress` callback throws on a `submitted` or a `confirmed` leg. The SDK waits for each receipt and returns every confirmed leg in `signed`, so the backend records the deposit. The SDK logs the callback error as a warning, and the error does not change the result.
