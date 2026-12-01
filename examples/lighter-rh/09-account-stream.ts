import { setTimeout as sleep } from 'node:timers/promises'
import { createPerpsClient, PerpsWsClient } from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import {
  LIGHTER_RH_REST_URL,
  lighterRhProvider,
  lighterWsProvider,
} from '@lifi/perps-sdk-provider-lighter'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = { durationSeconds: 30 }

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const { address } = privateKeyToAccount(privateKey)
// Use the API key from Lighter RH onboarding, not the Lighter API key.
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const client = createPerpsClient({
  providers: [lighterRhProvider({ storage })],
})
// The `orderUpdates` channel reads its token from the stored Lighter API key.
const ws = new PerpsWsClient(client, {
  wsProviders: {
    // Use the Lighter RH endpoint to match the provider in the client.
    'lighter-rh': lighterWsProvider({ restUrl: LIGHTER_RH_REST_URL }),
  },
})

const account = { dex: 'lighter-rh', address }
try {
  await Promise.all([
    ws.subscribe({ ...account, channel: 'orderUpdates' }, ({ data }) =>
      console.log('Order updates:', data)
    ),
    ws.subscribe({ ...account, channel: 'fills' }, ({ data }) =>
      console.log('Fills:', data)
    ),
    ws.subscribe({ ...account, channel: 'positions' }, ({ data }) =>
      console.log('Positions:', data)
    ),
    ws.subscribe({ ...account, channel: 'accountSummary' }, ({ data }) =>
      console.log('Account summary:', data)
    ),
  ])
  // Keep the connection open so the callbacks can receive updates.
  await sleep(settings.durationSeconds * 1_000)
} finally {
  // Close the connection even if a subscription fails.
  ws.close()
}
