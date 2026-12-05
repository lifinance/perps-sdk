---
'@lifi/perps-sdk-provider-extended': patch
---

An Extended deposit returns every confirmed leg in `signed` even when the `onProgress` callback throws on it, so the backend records the deposit. The callback error is logged as a warning and does not change the result.
