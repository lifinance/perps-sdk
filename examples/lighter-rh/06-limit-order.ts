import {
  isSubmittedOrAccepted,
  OrderSide,
  OrderType,
  PerpsClient,
  TimeInForce,
} from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import {
  lighterRhProvider,
  loadLighterWasm,
} from '@lifi/perps-sdk-provider-lighter'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = {
  provider: 'lighter-rh',
  market: { marketId: '1', categoryId: 'perps' },
  size: '0.0003',
  price: '50000',
  newPrice: '51000',
}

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

const request = { provider: settings.provider, address }
const { market, price, size, newPrice } = settings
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
const reference = placed.results.find(isSubmittedOrAccepted)?.orderId
if (!reference) {
  throw new Error('No order reference returned.', { cause: placed.results })
}

// Use the placement reference to read the order.
const order = await perps.getOrder({ ...request, id: reference })
console.log(order)

// Use the returned order ID and market ID to modify or cancel the order.
const modified = await perps.modifyOrders({
  ...request,
  assetId: market.marketId,
  modifications: [{ id: order.orderId, size, price: newPrice }],
})
if (!modified.results.some(isSubmittedOrAccepted)) {
  throw new Error('Order modification failed.', { cause: modified.results })
}

console.log(
  await perps.cancelOrders({
    ...request,
    assetId: market.marketId,
    ids: [order.orderId],
  })
)
