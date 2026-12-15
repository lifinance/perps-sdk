---
"@lifi/perps-types": minor
---

The new required rule `ProviderRuleSet.orders.trigger.positionTpSlIsOneOrder` tells a client that the venue keeps a position's take profit and stop loss as one order, and that a new position TP/SL order replaces both legs. Send every leg to keep in each new position TP/SL order.
