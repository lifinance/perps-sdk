---
"@lifi/perps-sdk-provider-extended": patch
---

Extended decimals arrive without trailing zeros. Extended pads every decimal to 16 places (`"0.0066100000000000"`); fills, orders, fees, positions, balances and WebSocket frames now carry the canonical spelling (`"0.00661"`).
