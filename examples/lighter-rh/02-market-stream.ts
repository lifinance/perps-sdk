import { setTimeout as sleep } from 'node:timers/promises'
import { createPerpsClient, PerpsWsClient } from '@lifi/perps-sdk'
import {
  LIGHTER_RH_REST_URL,
  lighterRhProvider,
  lighterWsProvider,
} from '@lifi/perps-sdk-provider-lighter'

const settings = {
  marketId: '1',
  durationSeconds: 15,
  candleInterval: '1m',
} as const

const market = { dex: 'lighter-rh', marketId: settings.marketId }

const client = createPerpsClient({
  providers: [lighterRhProvider()],
})
const ws = new PerpsWsClient(client, {
  wsProviders: {
    // Use the Lighter RH endpoint to match the provider in the client.
    'lighter-rh': lighterWsProvider({ restUrl: LIGHTER_RH_REST_URL }),
  },
})

try {
  await Promise.all([
    ws.subscribe({ ...market, channel: 'marketContext' }, ({ data }) =>
      console.log('Mark price:', data.markPrice)
    ),
    ws.subscribe({ ...market, channel: 'orderbook' }, ({ data }) =>
      console.log('Best bid and ask:', data.bids[0], data.asks[0])
    ),
    ws.subscribe({ ...market, channel: 'trades' }, ({ data }) =>
      console.log('Trades:', data)
    ),
    ws.subscribe(
      { ...market, channel: 'candle', interval: settings.candleInterval },
      ({ data }) => console.log('Candle close:', data.c)
    ),
  ])
  // Keep the connection open so the callbacks can receive updates.
  await sleep(settings.durationSeconds * 1_000)
} finally {
  // Close the connection even if a subscription fails.
  ws.close()
}
