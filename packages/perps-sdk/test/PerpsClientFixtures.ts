import { beforeEach } from 'vitest'
import { PerpsClient } from '../src/client/PerpsClient.js'
import {
  createTestAgentProvider,
  type TestAgentProvider,
} from './agentProvider.js'

let client: PerpsClient

let agentProvider: TestAgentProvider

const userAddress = '0x1234567890123456789012345678901234567890'

const provider = 'hyperliquid'

const MARKET = { marketId: 'BTC', categoryId: provider }

beforeEach(() => {
  agentProvider = createTestAgentProvider({ type: provider })
  client = new PerpsClient({
    integrator: 'test-app',
    apiKey: 'test-key',
    providers: [agentProvider],
  })
})

export { agentProvider, client, MARKET, provider, userAddress }
