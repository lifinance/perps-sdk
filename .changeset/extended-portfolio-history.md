---
'@lifi/perps-sdk-provider-extended': minor
---

Add `getPortfolioHistory` to the Extended provider. The 7-day, 30-day and all-time ranges read Extended's daily equity and total PnL charts. Extended has no intraday samples, so a 24-hour read throws `ValidationError`. A bounded read without an opening sample takes it from the next wider preset.
