# Examples

These type-checked TypeScript examples show the smallest useful flow for each SDK capability. Each example stands alone.

Use the sample values in the `settings` block as a reference. Adapt the market IDs, prices, and amounts to your application. Wallet examples read only `PRIVATE_KEY` from the environment. Keep any local `.env` file out of version control.

The SDK supports mainnet only for all providers. Hyperliquid offers a testnet, but the SDK does not support it. The wallet examples submit real actions when you supply a key and execute them.

The agent, API key, and session examples use `LocalJSONFileAdapter` from `@lifi/perps-sdk/node`. It stores the credentials in an ignored plaintext JSON file. Use protected credential storage in production.

## Hyperliquid

| Example | What it shows |
| --- | --- |
| [Market data](./hyperliquid/01-market-data.ts) | Read providers, markets, an order book, candles, funding history, and a quote. |
| [Market stream](./hyperliquid/02-market-stream.ts) | Subscribe to market context, order books, trades, and candles. |
| [Onboarding](./hyperliquid/03-onboarding.ts) | Accept terms and complete provider setup. A new account needs its first deposit before setup can continue. |
| [Deposit](./hyperliquid/04-deposit.ts) | Use the destination from `getDepositFlow` to deposit Arbitrum USDC through LI.FI. The wallet needs ETH for gas. |
| [Account data](./hyperliquid/05-account-data.ts) | Read account state, positions, orders, fills, activity, portfolio history, and market settings. |
| [Limit order](./hyperliquid/06-limit-order.ts) | Place a post-only order, then read, modify, and cancel it. Use a buy price below the best ask. |
| [Position lifecycle](./hyperliquid/07-position-lifecycle.ts) | Set the leverage with `UPDATE_LEVERAGE`. Open a position with take-profit and stop-loss. Close it with a reduce-only order. Start with no position in that market. |
| [TWAP order](./hyperliquid/08-twap-order.ts) | Place and cancel a TWAP order. The venue can fill a slice before the cancel. |
| [Account stream](./hyperliquid/09-account-stream.ts) | Subscribe to orders, fills, positions, the account summary, and the amount available to trade. |
| [Withdrawal](./hyperliquid/10-withdraw.ts) | Read withdrawable balances and withdraw USDC to the wallet on Arbitrum. |
| [Isolated margin](./hyperliquid/11-isolated-margin.ts) | Add margin to an existing isolated position. |
| [Asset transfer](./hyperliquid/12-send-asset.ts) | Transfer USDC from perps to spot on an account with separate balances. |
| [Agent revoke](./hyperliquid/13-revoke-agent.ts) | Revoke the approved agent. |
| [Error management and troubleshooting](./hyperliquid/14-error-management-troubleshooting.ts) | Read a thrown `PerpsError` code. See the recovery table below for write results and stream failures. |

### Common failures

| Failure | What to do |
| --- | --- |
| `TermsNotAccepted` | Accept the current terms in the onboarding flow. |
| `AccountNotFound` | Check the wallet address. For a new account, check that Hyperliquid credited the first deposit before you continue setup. |
| `SetupRequired` or `AgentUnauthorized` | Check that the wallet and agent store match. Check the setup steps and complete any pending approval. |
| `InsufficientMargin` or `InsufficientBalance` | Check the amount available to trade or withdraw. Reduce the amount or add funds. |
| `ValidationError` or venue rejection for price or size | Check the market ID, the minimum notional, and the venue price and size increments. |
| `RateLimitExceeded` | Wait for the rate limit to reset before you repeat a read. |
| A write returns `Failed` | Read `result.errorCode` and `result.error`. Correct the cause before you send the action again. |
| A write returns `Indeterminate`, or throws after submission | Read the account state before you retry. If a `PerpsExecutionError` contains known results, check `error.response.results`. |
| A stream fails | Catch initial `subscribe` errors. Pass `onError` for errors after registration. Restore rejected credentials before you subscribe again. |

## Lighter

The account, trading, withdrawal, and transfer examples use the API key that the onboarding example stores. These examples read `PRIVATE_KEY` only for the wallet address. Each example with a signed action calls `loadLighterWasm()` first.

| Example | What it shows |
| --- | --- |
| [Market data](./lighter/01-market-data.ts) | Read providers, markets, an order book, candles, funding history, and a quote. |
| [Market stream](./lighter/02-market-stream.ts) | Subscribe to market context, order books, trades, and candles. |
| [Onboarding](./lighter/03-onboarding.ts) | Accept terms, make the first deposit from Ethereum, and complete provider setup. Setup registers the API key and selects the account mode and the account type. The wallet needs USDC and ETH on Ethereum. |
| [Deposit](./lighter/04-deposit.ts) | Use the destination from `getDepositFlow` to deposit Arbitrum USDC through LI.FI to an existing account. The wallet needs ETH for gas. |
| [Account data](./lighter/05-account-data.ts) | Read account state, positions, orders, fills, activity, portfolio history, and market settings. |
| [Limit order](./lighter/06-limit-order.ts) | Place a post-only order and read it by its placement reference. Modify and cancel it with its market ID. Use a buy price below the best ask. |
| [Position lifecycle](./lighter/07-position-lifecycle.ts) | Set an isolated leverage with `UPDATE_LEVERAGE`. Open a position with take-profit and stop-loss. Each market TP/SL leg gives a slippage-adjusted `limitPrice`. Close the position with a reduce-only order. Start with no position in that market. |
| [TWAP order](./lighter/08-twap-order.ts) | Place and cancel a TWAP order. The venue can fill a slice before the cancel. |
| [Account stream](./lighter/09-account-stream.ts) | Subscribe to orders, fills, positions, and the account summary. Lighter does not stream `availableToTrade` or `spotBalances`. |
| [Withdrawal](./lighter/10-withdraw.ts) | Read the withdrawal types and withdraw USDC to the wallet on Ethereum. Select `STANDARD` or `FAST` in `settings`. Lighter must offer the selected type. |
| [Isolated margin](./lighter/11-isolated-margin.ts) | Add margin to an existing isolated position. |
| [Asset transfer](./lighter/12-send-asset.ts) | Transfer USDC from perps to spot on a simple trading account. Swap `sourceDex` and `destinationDex` in `settings` for the reverse transfer. |
| [Error management and troubleshooting](./lighter/13-error-management-troubleshooting.ts) | Read a thrown `PerpsError` code from an account read. See the recovery table below for write results and stream failures. |

### Common Lighter failures

| Failure | What to do |
| --- | --- |
| `TermsNotAccepted` | Accept the current terms in the onboarding flow. |
| `AccountNotFound` | Check the wallet address. For a new account, wait until Lighter indexes the first deposit before you continue setup. |
| `SetupRequired` | Complete the setup steps in the onboarding example. Account reads need a registered API key. Orders need an account type. |
| `Unauthorized` | Check that the storage file belongs to the wallet. Run the onboarding example again to register a new API key. |
| `OrderNotFound` after a placement | Lighter can index the order after the placement result arrives. Read the order again. |
| `PooledCategoryTransfer` | A unified trading account pools USDC across perps and spot. Use a simple trading account for a transfer between them. |
| `InsufficientMargin` or `InsufficientBalance` | Check the amount available to trade or withdraw. Reduce the amount or add funds. |
| `ValidationError` or venue rejection for price or size | Check the market ID, the minimum order value, and the venue price and size decimals. |
| `RateLimitExceeded` | Lighter holds all requests from the provider for 60 seconds, or for the `Retry-After` time up to five minutes. Wait before you send another request. |
| A write returns `Failed` | Read `result.errorCode` and `result.error`. Correct the cause before you send the action again. |
| A write returns `Indeterminate`, or throws after submission | Read the account state before you retry. If a `PerpsExecutionError` contains known results, check `error.response.results`. |
| A stream fails | Catch initial `subscribe` errors. Pass `onError` for errors after registration. After an `Unauthorized` stream error, subscribe again to use a new read token. |

## Lighter RH

Use `lighterRhProvider()` for the `lighter-rh` deployment. The WebSocket examples use the Robinhood deployment's REST endpoint. The wallet needs USDG and ETH on Robinhood Chain for deposits, including the first deposit.

The account examples use the API key from Lighter RH onboarding. This folder has its own credential file. Do not reuse the Lighter credential file.

| Example | What it shows |
| --- | --- |
| [Market data](./lighter-rh/01-market-data.ts) | Read providers, markets, an order book, candles, funding history, and a quote. |
| [Market stream](./lighter-rh/02-market-stream.ts) | Subscribe to market context, order books, trades, and candles. |
| [Onboarding](./lighter-rh/03-onboarding.ts) | Accept terms, make the first USDG deposit, and complete provider setup. |
| [Deposit](./lighter-rh/04-deposit.ts) | Use `getDepositFlow` and `perps.execute` to deposit USDG on Robinhood Chain. |
| [Account data](./lighter-rh/05-account-data.ts) | Read account state, positions, orders, fills, activity, portfolio history, and market settings. |
| [Limit order](./lighter-rh/06-limit-order.ts) | Place a post-only order, read it by its placement reference, then modify and cancel it with its market ID. |
| [Position lifecycle](./lighter-rh/07-position-lifecycle.ts) | Set an isolated leverage with `UPDATE_LEVERAGE`. Open a position with take-profit and stop-loss orders. Close it with a reduce-only order. |
| [TWAP order](./lighter-rh/08-twap-order.ts) | Place and cancel a TWAP order. The venue can fill a slice before the cancel. |
| [Account stream](./lighter-rh/09-account-stream.ts) | Subscribe to orders, fills, positions, and the account summary. |
| [Withdrawal](./lighter-rh/10-withdraw.ts) | Read the available withdrawal types and withdraw USDG. Select a type the venue offers. |
| [Isolated margin](./lighter-rh/11-isolated-margin.ts) | Add margin to an existing isolated position. |
| [Asset transfer](./lighter-rh/12-send-asset.ts) | Transfer USDG between perps and spot on a simple trading account. |
| [Error management and troubleshooting](./lighter-rh/13-error-management-troubleshooting.ts) | Read a `PerpsError` code from an account read. Use the [Lighter recovery table](#common-lighter-failures) with the Lighter RH setup and USDG collateral. |

## Ondo

A SIWE login opens the Ondo account, so the onboarding example completes setup before the first deposit. The examples use the production Ondo API.

The Ondo provider keeps no session in memory. Each Ondo example that reads the account or sends an action reads the session and the trading key from the storage file. The trading key signs the orders. Thus, only the onboarding, deposit, and withdrawal examples sign with the wallet. The other Ondo account examples read `PRIVATE_KEY` only for the wallet address.

| Example | What it shows |
| --- | --- |
| [Market data](./ondo/01-market-data.ts) | Read providers, markets, an order book, candles, funding history, and a quote. |
| [Market stream](./ondo/02-market-stream.ts) | Subscribe to market context, order books, trades, and candles. |
| [Onboarding](./ondo/03-onboarding.ts) | Accept terms, sign in with SIWE, and complete provider setup. Then deposit Arbitrum USDC through LI.FI to the Ondo deposit address. |
| [Deposit](./ondo/04-deposit.ts) | Use the destination from `getDepositFlow` to deposit Arbitrum USDC to an existing account through LI.FI. The wallet needs ETH for gas. |
| [Account data](./ondo/05-account-data.ts) | Read account state, positions, orders, fills, activity, portfolio history, and market settings. The reads need the session from onboarding. |
| [Limit order](./ondo/06-limit-order.ts) | Place a post-only order, then read and cancel it. Ondo has no order modification. Use a buy price below the best ask. |
| [Position lifecycle](./ondo/07-position-lifecycle.ts) | Set a cross-margin leverage with `UPDATE_LEVERAGE`. Open a position with `MARKET` take-profit and stop-loss orders. Close it with a reduce-only order. Start with no position in that market. |
| [TWAP order](./ondo/08-twap-order.ts) | Place and cancel a TWAP order. The duration must be from 300 to 86400 seconds. The venue can fill a slice before the cancel. |
| [Account stream](./ondo/09-account-stream.ts) | Subscribe to orders, fills, positions, and the account summary. |
| [Withdrawal](./ondo/10-withdraw.ts) | Add the wallet to the Ondo withdrawal address book when `getWithdrawFlow` requires it. Then withdraw USDC to the wallet on Ethereum. |
| [Error management and troubleshooting](./ondo/14-error-management-troubleshooting.ts) | Read the `SetupRequired` and `Unauthorized` codes that a read throws without a valid session. |

Ondo has no `11-isolated-margin.ts` and no `12-send-asset.ts` example, because the venue has no isolated margin and no `sendAsset`. Ondo also has no `13-revoke-agent.ts` example, because no Ondo setup step has a revoke action.

### Common Ondo failures

| Failure | What to do |
| --- | --- |
| `TermsNotAccepted` | Accept the current terms in the onboarding flow. |
| `SetupRequired` from a read | The storage file has no session for the address. Complete the SIWE login in the onboarding flow. |
| `Unauthorized` from a read | Ondo rejected the stored session, and the SDK removed it. Complete the SIWE login again. |
| `getWithdrawFlow` returns `setupRequired` | Run each action in `flow.setup` with `perps.execute`. `ADD_WITHDRAWAL_ADDRESS` is not a setup step, so `executeProviderSetupAction` rejects it. |
| `ValidationError` for an order | Check the market ID and the venue price and size increments. Ondo accepts only cross margin and `MARKET` take-profit and stop-loss orders. |
| `InsufficientMargin` | Check the amount available to trade. Reduce the trade size or add funds. |
| Withdrawal amount exceeds the available balance | Ondo charges the fee in addition to the amount. Use the `max` from `getWithdrawableBalances`. |

For rate limits, write results, and stream failures, use the rows in the Hyperliquid table.
