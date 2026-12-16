import { ActionType } from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { expect, it } from 'vitest'
import {
  mockCreateOrderResponse,
  mockFundingHistory,
  mockMarkets,
  mockOrderbook,
  mockSubmitOrderResponse,
  server,
} from '../../test/handlers.js'
import {
  createPerpsClient,
  DEFAULT_API_URL,
} from '../client/createPerpsClient.js'
import { createAction } from './createAction.js'
import { executeAction } from './executeAction.js'
import { getAssets } from './getAssets.js'
import { getFundingAverages } from './getFundingAverages.js'
import { getFundingHistory } from './getFundingHistory.js'
import { getMarket } from './getMarket.js'
import { getMarkets } from './getMarkets.js'
import { getMarketsContext } from './getMarketsContext.js'
import { getOhlcv } from './getOhlcv.js'
import { getOrderbook } from './getOrderbook.js'

const ADDRESS = '0x1234567890123456789012345678901234567890' as const
const client = createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })
const EMPTY_OHLCV = {
  provider: 'lighter',
  marketId: '',
  interval: '1h',
  candles: [],
}
it.each([
  {
    name: 'getMarkets',
    method: http.get,
    path: '/markets',
    response: mockMarkets,
    call: () => getMarkets(client, { provider: 'ondo' }),
  },
  {
    name: 'getAssets',
    method: http.get,
    path: '/assets',
    response: { assets: [] },
    call: () => getAssets(client, { provider: 'ondo' }),
  },
  {
    name: 'createAction',
    method: http.post,
    path: '/createAction',
    response: mockCreateOrderResponse,
    call: () =>
      createAction(client, {
        provider: 'ondo',
        address: ADDRESS,
        action: ActionType.ACCEPT_PROVIDER_TERMS,
        params: {},
      }),
  },
  {
    name: 'getOrderbook',
    method: http.get,
    path: '/orderbook',
    response: mockOrderbook,
    call: () => getOrderbook(client, { provider: 'ondo', marketId: 'BTC' }),
  },
  {
    name: 'getFundingHistory',
    method: http.get,
    path: '/fundingHistory',
    response: mockFundingHistory,
    call: () =>
      getFundingHistory(client, {
        provider: 'ondo',
        marketId: 'BTC',
        range: '7d',
      }),
  },
  {
    name: 'getMarketsContext',
    method: http.get,
    path: '/marketsContext',
    response: { prices: [] },
    call: () => getMarketsContext(client, { provider: 'ondo' }),
  },
  {
    name: 'executeAction',
    method: http.post,
    path: '/executeAction',
    response: mockSubmitOrderResponse,
    call: () =>
      executeAction(client, {
        provider: 'ondo',
        address: ADDRESS,
        action: ActionType.PLACE_ORDER,
        actions: [],
      }),
  },
  {
    name: 'getOhlcv',
    method: http.get,
    path: '/ohlcv',
    response: EMPTY_OHLCV,
    call: () =>
      getOhlcv(client, {
        provider: 'ondo',
        marketId: 'BTC',
        interval: '1h',
      }),
  },
  {
    name: 'getFundingAverages',
    method: http.get,
    path: '/fundingAverages',
    response: { averages: [] },
    call: () => getFundingAverages(client, { provider: 'ondo' }),
  },
  {
    name: 'getMarket',
    method: http.get,
    path: '/markets',
    response: { markets: [mockMarkets.markets[0]] },
    call: () => getMarket(client, { provider: 'ondo', marketId: 'BTC' }),
  },
])('$name sends the provider header', async ({
  method,
  path,
  response,
  call,
}) => {
  let header: string | null = null
  server.use(
    method(DEFAULT_API_URL + path, ({ request }) => {
      header = request.headers.get('x-perps-provider')
      return HttpResponse.json(response)
    })
  )
  await call()
  expect(header).toBe('ondo')
})
