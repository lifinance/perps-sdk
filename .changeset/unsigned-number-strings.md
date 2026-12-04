---
'@lifi/perps-sdk': minor
'@lifi/perps-sdk-provider-extended': patch
---

Add `isUnsignedIntegerString` and `isUnsignedDecimalString`, named checks for digit-only ids and unsigned amounts that providers used to write as inline regexes. The Extended provider uses them, with no change in what it accepts.
