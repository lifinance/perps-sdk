import {
  isSubmittedOrAccepted,
  OrderSide,
  OrderType,
  PerpsClient,
  TimeInForce,
} from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import { ondoProvider } from '@lifi/perps-sdk-provider-ondo'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = {
  provider: 'ondo',
  market: { marketId: 'BTC-USD.P', categoryId: 'ondo' },
  size: '0.0005',
  price: '55000',
}

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const { address } = privateKeyToAccount(privateKey)
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const perps = new PerpsClient({ providers: [ondoProvider({ storage })] })

const request = { provider: settings.provider, address }
const { market, price, size } = settings
// Set the buy price below the best ask.
// A post-only order must not trade immediately.
const placed = await perps.placeOrder({
  ...request,
  market,
  size,
  price,
  side: OrderSide.BUY,
  type: OrderType.LIMIT,
  timeInForce: TimeInForce.POST_ONLY,
})
const orderId = placed.results.find(isSubmittedOrAccepted)?.orderId
if (!orderId) {
  throw new Error('No order ID returned.', { cause: placed.results })
}

// Attempt to cancel the order even if the read fails.
// Ondo does not modify open orders.
try {
  console.log(await perps.getOrder({ ...request, id: orderId }))
} finally {
  console.log(await perps.cancelOrders({ ...request, ids: [orderId] }))
}
