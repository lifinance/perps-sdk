import { getMarkets, PerpsClient, SPOT_CATEGORY_ID } from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import {
  lighterRhProvider,
  loadLighterWasm,
} from '@lifi/perps-sdk-provider-lighter'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = {
  provider: 'lighter-rh',
  marketId: '1',
  amount: '1',
  sourceDex: 'perps',
  destinationDex: SPOT_CATEGORY_ID,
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

const { provider, marketId, amount, sourceDex, destinationDex } = settings
const {
  markets: [market],
} = await getMarkets(perps.client, { provider, marketIds: [marketId] })
if (!market) {
  throw new Error(`Unknown market: ${marketId}`)
}

// Use an account with separate perps and spot balances.
// This transfer does not send funds to a wallet.
console.log(
  await perps.sendAsset({
    provider,
    address,
    collateral: market.quoteAsset.id,
    sourceDex,
    destinationDex,
    amount,
  })
)
