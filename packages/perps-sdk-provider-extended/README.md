<h1 align="center"><code>@lifi/perps-sdk-provider-extended</code></h1>

Extended provider plugin for the [LI.FI Perps SDK](https://public-perps-docs.mintlify.app/). Register it on a `PerpsClient` to trade Extended perpetuals through the unified interface of the SDK.

Extended settles on Starknet. The account signs each order and withdrawal with a Stark key, and Extended authorizes each account request, cancels and leverage changes included, with an API key. The SDK makes both credentials in the client, from three signatures of the user's wallet. The Stark private key stays on the device. By default, REST requests carry the API key through the LI.FI API proxy, which does not keep it (see [Requests](#requests)). The WebSocket sends it to Extended directly.

The LI.FI backend builds every request, with the builder fee in it. Because Extended needs the user's API key on each account request, the SDK signs the request, sends it with the API key, and then reports the sent request to the backend, which records it. By default, the SDK sends the request through the LI.FI API proxy. It calls Extended directly only when `apiUrl` or `requestUrl` selects Extended.

## Installation

```bash
pnpm add @lifi/perps-sdk @lifi/perps-sdk-provider-extended viem@2.57.11
```

## Quick start

```ts
import { createPerpsClient, PerpsWsClient } from '@lifi/perps-sdk'
import {
  extendedProvider,
  extendedWsProvider,
} from '@lifi/perps-sdk-provider-extended'

const client = createPerpsClient({
  apiKey: 'your-api-key',
  providers: [extendedProvider()],
})

const ws = new PerpsWsClient(client, {
  wsProviders: { extended: extendedWsProvider() },
})
```

## Requests

Extended answers no CORS preflight, so a browser cannot call its account routes. The SDK sends each account request to the Extended proxy of the LI.FI API (`<apiUrl>/extended`). The proxy forwards the API key and does not keep it. Through a proxy, the SDK sends `L1_SIGNATURE` and `L1_MESSAGE_TIME` as `X-L1-Signature` and `X-L1-Message-Time`, because proxies such as nginx drop header names with an underscore. The LI.FI proxy renames them back. The Stark private key stays on the device. The WebSocket connects to Extended directly.

To call Extended directly, for example from a server, set `apiUrl` or `requestUrl`.

## Account setup

The setup has two steps. The user's wallet signs three messages in total.

1. `CREATE_ACCOUNT`. The backend builds the onboarding request, with the LI.FI referral code. The wallet signs the `AccountCreation` typed data, whose signature is the seed of the Stark key, and the `AccountRegistration` typed data. The Stark key signs the wallet and its public key. The SDK returns the signed request, and the backend sends it to Extended, because onboarding needs no API key. Onboarding an existing account gives that account again.
2. `REGISTER_API_KEY`. The wallet signs a message for the API-key request. The SDK creates the API key for the wallet's main account, reads the account with the new key, and checks that Extended holds the same Stark key. On a new device, the wallet signs the key seed again; the same wallet always gives the same key.

The credentials go to the `StorageAdapter` (encrypted `localStorage` by default). If Extended refuses the stored API key, the SDK removes the credentials, and the setup steps appear again.

## Signing and execution

| Action | Signing method | What the SDK does |
| --- | --- | --- |
| Order placement | `stark` | Signs each Stark message of the step, writes the signatures into the request body, sends the request with the API key, and reports it to the backend with the venue order id. |
| Cancel, leverage change | `stark` | The step carries no Stark message. The SDK sends the request body unchanged with the API key, and reports it to the backend. |
| Withdrawal | `stark` | Also writes the account's bridge address as the recipient and commits a Rhino.fi bridge quote. |
| Deposit | `evmTx` | Sends `approve` and `depositWithId` to the Rhino.fi bridge on Arbitrum from the user's wallet, with a bridge quote committed right before the deposit transaction, and reports each confirmed transaction to the backend. |

A request that Extended refuses, or that it does not confirm, stays a local result and is not reported.

The SDK refuses a Stark message that spends from another position, every Stark transfer message, and a deposit transaction to an address that is not Extended's bridge contract.

Extended's own WebAssembly signer (`@x10xchange/stark-crypto-wrapper-wasm`) calculates the Stark keys, hashes, and signatures. The binary ships in `wasm/`, and the build checks that the ESM and CJS builds load it and sign.

## Activity

`getActivity` reads deposits and withdrawals, funding payments, and liquidation and deleverage trades. It merges them newest first under one cursor. The taker side of a liquidation or deleverage trade is a `LIQUIDATION` activity, and its fill carries `Fill.liquidation`. The maker side is the counterparty (the Extended Vault, or the deleveraged trader).

## WebSocket

`extendedWsProvider()` uses Extended's v2 stream: one connection for all subscriptions. It streams the market context, the order book, trades, candles, and the account channels (`orderUpdates`, `fills`, `positions`, `accountSummary`). The account subscription carries the API key in the subscribe message, so a browser can open it.

If Extended refuses a subscription for a reason other than the API key, the SDK rejects the channel with an `ExchangeRejected` error. The error carries Extended's message and code. The SDK does not send that subscription again on a reconnect.

## Not supported

- Spot markets.
- `spotBalances` and `availableToTrade` streams.
- Deposits from a chain other than Arbitrum One.
