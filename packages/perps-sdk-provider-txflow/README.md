<h1 align="center"><code>@lifi/perps-sdk-provider-txflow</code></h1>

TxFlow provider plugin for the [LI.FI Perps SDK](https://public-perps-docs.mintlify.app/). Register it on a `PerpsClient` to trade TxFlow perpetuals through the unified interface of the SDK.

TxFlow is a perps exchange on its own chain. Its API is close to the Hyperliquid API. Every action is EIP-712 typed data.

## Installation

```bash
pnpm add @lifi/perps-sdk @lifi/perps-sdk-provider-txflow viem@2.57.11
```

## Quick start

```ts
import { createPerpsClient } from '@lifi/perps-sdk'
import { txflowProvider } from '@lifi/perps-sdk-provider-txflow'

const client = createPerpsClient({
  apiKey: 'your-api-key',
  providers: [txflowProvider()],
})
```

The provider reads the TxFlow host, the deposit chain, and the deposit token from the backend `/providers` metadata. Thus the SDK always uses the same TxFlow network as the backend.

## Requests

The SDK reads the account directly from TxFlow's `/info`. The LI.FI backend builds each action, with the builder fee in it. The SDK signs the action, and the backend sends it to TxFlow.

## Account setup

TxFlow opens the account at its first deposit. Before that, the setup steps are not available.

1. `APPROVE_BUILDER_FEE`. The wallet approves the builder fee.
2. `APPROVE_AGENT`. The wallet approves the agent keypair that the SDK creates on this device. Each device gets its own agent label, so a second device does not replace the agent of the first device.
3. `SET_REFERRAL`, optional. A referral code binds permanently.

An account holds a maximum of 100 agent labels. When all labels are in use, the backend adds a `REVOKE_AGENT` step. `REVOKE_SESSION_AGENT` revokes the agent of this device, and the SDK then removes the stored keypair.

`AccountConfig.tradingAccess` is `false` when TxFlow does not let the account trade. TxFlow then refuses every order.

## Signing

| Action | Signer |
| --- | --- |
| Orders, cancels, leverage, margin | The agent keypair |
| Builder fee and agent approval, withdrawal | The user's wallet |
| Deposit | The user's wallet sends USDC to TxFlow's Bridge2 contract, on the deposit chain of the backend (`EVM_TX`) |

Bridge2 credits the address that sends the USDC. Do not let a contract send a deposit for the user.

## WebSocket

Register `txflowWsProvider()` with `PerpsWsClient`. The provider does not stream candles or fills, because TxFlow sends them only as snapshots. Order updates follow one address for each provider.

## Not supported

- Portfolio history.
- Spot and outcome markets, vaults, hedge mode.
