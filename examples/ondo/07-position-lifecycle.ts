import {
  absDecimalString,
  getPositions,
  isSubmittedOrAccepted,
  MarginMode,
  OrderSide,
  OrderType,
  PerpsClient,
  resolveCloseSize,
} from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import { ondoProvider } from '@lifi/perps-sdk-provider-ondo'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = {
  provider: 'ondo',
  market: { marketId: 'BTC-USD.P', categoryId: 'ondo' },
  size: '0.0005',
  // Ondo fills a MARKET order at the book price and ignores this value.
  price: '60000',
  leverage: 2,
  takeProfit: { type: OrderType.MARKET, triggerPrice: '65000' },
  stopLoss: { type: OrderType.MARKET, triggerPrice: '55000' },
} as const

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const { address } = privateKeyToAccount(privateKey)
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const perps = new PerpsClient({ providers: [ondoProvider({ storage })] })

const { provider, market, size, price, leverage, takeProfit, stopLoss } =
  settings
const request = { provider, address }
const read = { ...request, marketId: market.marketId }
const { positions: existing } = await getPositions(perps.client, read)
if (existing.some((position) => position.market.id === market.marketId)) {
  throw new Error('Use a market with no open position.')
}

const order = { ...request, market, price, type: OrderType.MARKET } as const
const opened = await perps.placeOrder({
  ...order,
  side: OrderSide.BUY,
  size,
  leverage,
  marginMode: MarginMode.CROSS,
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

console.log(
  await perps.placeOrder({
    ...order,
    side: OrderSide.SELL,
    size: resolveCloseSize('0', absDecimalString(position.size)),
    reduceOnly: true,
  })
)
