import { isSubmittedOrAccepted, OrderSide, PerpsClient } from '@lifi/perps-sdk'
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
  size: '0.002',
  durationSeconds: 300,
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

const { provider, market, size, durationSeconds } = settings
const request = { provider, market, address }
const placed = await perps.placeTwapOrder({
  ...request,
  size,
  durationSeconds,
  side: OrderSide.BUY,
})
const twapId = placed.results.find(isSubmittedOrAccepted)?.twapId
if (!twapId) {
  throw new Error('No TWAP ID returned.', { cause: placed.results })
}

// Cancel the part of the order that remains.
// Check fills because cancellation does not undo trades.
console.log(await perps.cancelTwapOrder({ ...request, twapId }))
