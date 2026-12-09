import {
  ActionType,
  absDecimalString,
  getPositions,
  isSubmittedOrAccepted,
  MarginMode,
  OrderSide,
  OrderType,
  PerpsClient,
} from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import {
  lighterRhProvider,
  loadLighterWasm,
} from '@lifi/perps-sdk-provider-lighter'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

// Set a price limit for each market take-profit and stop-loss order.
// The trigger price only tells Lighter when to act.
const settings = {
  provider: 'lighter-rh',
  market: { marketId: '1', categoryId: 'perps' },
  size: '0.0003',
  leverage: 2,
  maxEntryPrice: '61000',
  minClosePrice: '57000',
  takeProfit: {
    type: OrderType.MARKET,
    triggerPrice: '65000',
    limitPrice: '64356.4',
  },
  stopLoss: {
    type: OrderType.MARKET,
    triggerPrice: '55000',
    limitPrice: '54455.4',
  },
} as const

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const { address } = privateKeyToAccount(privateKey)
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const perps = new PerpsClient({ providers: [lighterRhProvider({ storage })] })
await loadLighterWasm()

const { provider, market, size, leverage, takeProfit, stopLoss } = settings
const request = { provider, address }
const read = { ...request, marketId: market.marketId }
// Start with no position in this market so the example does not close
// an existing position.
const { positions: existing } = await getPositions(perps.client, read)
if (existing.some((position) => position.market.id === market.marketId)) {
  throw new Error('Use a market with no open position.')
}

const updated = await perps.execute({
  ...request,
  action: ActionType.UPDATE_LEVERAGE,
  params: { market, leverage, marginMode: MarginMode.ISOLATED },
})
if (updated.results.some((result) => !isSubmittedOrAccepted(result))) {
  throw new Error('Check the leverage setting before you continue.', {
    cause: updated.results,
  })
}

const order = { ...request, market, type: OrderType.MARKET } as const
const opened = await perps.placeOrder({
  ...order,
  side: OrderSide.BUY,
  size,
  price: settings.maxEntryPrice,
  takeProfit,
  stopLoss,
})
if (opened.results.some((result) => !isSubmittedOrAccepted(result))) {
  throw new Error('Check the account before you continue.', {
    cause: opened.results,
  })
}

const { positions } = await getPositions(perps.client, read)
const position = positions.find((entry) => entry.market.id === market.marketId)
if (!position) {
  throw new Error('No position yet. Check fills before you retry.')
}

// Use the actual position size, not the order size.
// A reduce-only order cannot reverse the position.
console.log(
  await perps.placeOrder({
    ...order,
    side: OrderSide.SELL,
    size: absDecimalString(position.size),
    price: settings.minClosePrice,
    reduceOnly: true,
  })
)
