import type { Quote } from '@lifi/perps-types'
import { expect, it, vi } from 'vitest'
import { createTestAgentProvider } from '../../test/agentProvider.js'
import {
  mockAccount,
  mockActivity,
  mockFills,
  mockOrder,
  mockPositions,
} from '../../test/handlers.js'
import { createPerpsClient } from '../client/createPerpsClient.js'
import { getAccount } from './getAccount.js'
import { getActivity } from './getActivity.js'
import { getFills } from './getFills.js'
import { getOrder } from './getOrder.js'
import { getPositions } from './getPositions.js'
import { getQuote } from './getQuote.js'

const address = '0x1234567890123456789012345678901234567890' as const
const provider = 'hyperliquid'
const options = { signal: new AbortController().signal }
const mockQuote = {
  provider: 'hyperliquid',
  symbol: 'BTC',
  marketId: 'BTC',
  type: 'perps',
  side: 'buy',
  sizeUsd: '10000',
  baseSize: '0.1',
  markPrice: '100000',
  expectedFillPrice: '100050',
  priceImpactBps: '5',
  feeTier: { maker: '0.00015', taker: '0.00045' },
  isDefaultFeeTier: true,
  feeUsd: '4.5',
  funding: { rate: '0.0001', nextFundingTime: 1704067200000 },
  insufficientLiquidity: false,
  timestamp: 1700000000000,
} as const satisfies Quote
const plugin = createTestAgentProvider({
  type: provider,
  getAccount: vi.fn(async () => mockAccount),
  getActivity: vi.fn(async () => mockActivity),
  getFills: vi.fn(async () => mockFills),
  getOrder: vi.fn(async () => mockOrder),
  getPositions: vi.fn(async () => mockPositions),
  getQuote: vi.fn(async () => mockQuote),
})
const client = createPerpsClient({ providers: [plugin] })
const page = {
  address,
  limit: 10,
  startTime: 1700000000000,
  endTime: 1700100000000,
}
const activity = { ...page, cursor: '1700000000000' }
const fills = { ...page, cursor: 'abc123' }
const order = { address, id: 'order1' }
const positions = { address, marketId: 'BTC', limit: 25, cursor: 'next-page' }
const quote = {
  symbol: 'BTC',
  side: 'buy',
  size: '10000',
  type: 'perps',
} as const
it.each([
  {
    name: 'getAccount',
    call: () => getAccount(client, { provider, ...{ address } }, options),
    params: { address },
    result: mockAccount,
  },
  {
    name: 'getActivity',
    call: () => getActivity(client, { provider, ...activity }, options),
    params: { ...activity, type: undefined },
    result: mockActivity,
  },
  {
    name: 'getFills',
    call: () => getFills(client, { provider, ...fills }, options),
    params: fills,
    result: mockFills,
  },
  {
    name: 'getOrder',
    call: () => getOrder(client, { provider, ...order }, options),
    params: order,
    result: mockOrder,
  },
  {
    name: 'getPositions',
    call: () => getPositions(client, { provider, ...positions }, options),
    params: positions,
    result: mockPositions,
  },
  {
    name: 'getQuote',
    call: () => getQuote(client, { provider, ...quote }, options),
    params: quote,
    result: mockQuote,
  },
  {
    name: 'getPositions',
    call: () => getPositions(client, { provider, address }),
    params: {
      address,
      marketId: undefined,
      limit: undefined,
      cursor: undefined,
    },
    result: mockPositions,
    omitOptions: true,
  },
] as const)('forwards $name parameters and request options to the provider', async (row) => {
  expect(await row.call()).toEqual(row.result)
  expect(plugin[row.name]).toHaveBeenCalledWith(
    row.params,
    'omitOptions' in row ? undefined : options
  )
})
