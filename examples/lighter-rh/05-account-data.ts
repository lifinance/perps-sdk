import {
  getActivity,
  getFills,
  getMarkets,
  getPositions,
  PerpsClient,
} from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import { lighterRhProvider } from '@lifi/perps-sdk-provider-lighter'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = {
  provider: 'lighter-rh',
  marketId: '1',
  historyRange: '7d',
  limit: 10,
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

const { provider, marketId } = settings
const request = { provider, address }
// Read the account and its positions. The summary uses both.
const account = await perps.getAccount(request)
const { positions } = await getPositions(perps.client, request)
console.log('Account:', account)
console.log('Positions:', positions)
console.log('Summary:', perps.getAccountSummary(account, positions))
console.log('Orders:', (await perps.getOrders(request)).orders)
console.log(
  'Fills:',
  (await getFills(perps.client, { ...request, limit: settings.limit })).items
)
console.log(
  'Activity:',
  (await getActivity(perps.client, { ...request, limit: settings.limit })).items
)
console.log(
  'Portfolio:',
  await perps.getPortfolioHistory({ ...request, range: settings.historyRange })
)
console.log(
  'Available to trade:',
  await perps.getAvailableToTrade({ ...request, marketId })
)

const {
  markets: [market],
} = await getMarkets(perps.client, { provider, marketIds: [marketId] })
if (!market) {
  throw new Error(`Unknown market: ${marketId}`)
}
console.log(
  'Market settings:',
  await perps.getMarketSettings({
    ...request,
    market: { marketId, categoryId: market.categoryId },
  })
)
