---
'@lifi/perps-sdk-provider-extended': patch
---

An Extended deposit refuses, before any wallet call or quote commit, legs that are not exactly one `approve` followed by one `depositWithId` for the same amount. Each leg is encoded with the SDK's own ABI, not the ABI in the step.
