import { AssetRegistry, createPerpsClient } from '@lifi/perps-sdk'
import type { Asset, MarketDisplay } from '@lifi/perps-types'
import { afterEach, beforeEach, vi } from 'vitest'

const PROVIDER = 'hyperliquid'

const QUERIED = '0x1111111111111111111111111111111111111111'

const COUNTERPARTY = '0x2222222222222222222222222222222222222222'

const USDC: Asset = {
  providerId: PROVIDER,
  id: '0',
  displaySymbol: 'USDC',
  logoURI: '',
}

const PURR: Asset = {
  providerId: PROVIDER,
  id: '1',
  displaySymbol: 'PURR',
  logoURI: 'purr.svg',
}

const HYPE: Asset = {
  providerId: PROVIDER,
  id: '150',
  displaySymbol: 'HYPE',
  logoURI: 'hype.svg',
}

let assetRegistry: AssetRegistry

beforeEach(async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ assets: [USDC, PURR, HYPE] }), {
      status: 200,
    })
  )
  assetRegistry = new AssetRegistry(
    createPerpsClient({ integrator: 'test', apiKey: 'test' }),
    PROVIDER
  )
  await assetRegistry.sync()
})

afterEach(() => vi.restoreAllMocks())

const resolveMarket = (coin: string): MarketDisplay => ({
  providerId: PROVIDER,
  id: coin,
  categoryId: PROVIDER,
  baseAsset: {
    providerId: PROVIDER,
    id: coin,
    displaySymbol: coin,
    logoURI: '',
  },
  quoteAsset: {
    providerId: PROVIDER,
    id: 'USDC',
    displaySymbol: 'USDC',
    logoURI: '',
  },
})

const ZERO_HASH = `0x${'0'.repeat(64)}`

export {
  assetRegistry,
  COUNTERPARTY,
  HYPE,
  PROVIDER,
  PURR,
  QUERIED,
  resolveMarket,
  USDC,
  ZERO_HASH,
}
