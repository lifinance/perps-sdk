---
"@lifi/perps-types": minor
---

Add `TxflowAccountConfig` (with `tradingAccess`, `agents`, `builderApprovals`, `builderApprovalLimit`, `referralCode` and `balance`), `TxflowAccountBalance` (with `unrealizedPnl`), `TxflowAgent` and `TxflowBuilderApproval`, and add `TxflowAccountConfig` to the `AccountConfig` union. A consumer with an exhaustive switch on `AccountConfig.provider` must handle `'txflow'`.
