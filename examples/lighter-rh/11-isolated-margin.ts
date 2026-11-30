import { PerpsClient } from '@lifi/perps-sdk'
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
  action: 'add',
  amount: '1',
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

// Use a market with an open isolated position.
// This action does not open a position.
console.log(await perps.updatePositionMargin({ ...settings, address }))
