---
"@lifi/perps-sdk-provider-extended": patch
---

An Extended refusal (a 4xx whose body names an Extended error code) now throws an `ExtendedApiError` with a plain message, without the API path or the code: `Invalid price value.` (1141) reads `The limit price is too far from the mark price for Extended. Move it closer to the mark price.` Known order, market and leverage codes also get a matching `PerpsErrorCode`, for example `InsufficientBalance` for 1140 and `ValidationError` for 1141. The path and code stay on `venueCode` and `httpStatus`. A 5xx, or a body without an error code, keeps the diagnostic message.
