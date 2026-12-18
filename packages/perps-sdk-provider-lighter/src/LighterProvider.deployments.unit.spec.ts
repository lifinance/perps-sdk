import {
  createMemoryStorage,
  ETHEREUM_NATIVE_GAS,
  ETHEREUM_USDC,
  LIGHTER_USDC,
  type PerpsSDKClient,
  ROBINHOOD_NATIVE_GAS,
  ROBINHOOD_USDG,
} from '@lifi/perps-sdk'
import {
  ActionType,
  DepositStatus,
  type EvmTxActionStep,
  PerpsErrorCode,
  SigningMethod,
  type WasmBlobActionStep,
} from '@lifi/perps-types'
import { createWalletClient, custom } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arbitrum } from 'viem/chains'
import { describe, expect, it, vi } from 'vitest'
import {
  ADDRESS,
  apiKeyStorageKey,
  authHeader,
  type FetchOverride,
  MARKETS_CONTEXT_RESPONSE,
  overrideFetch,
  RH_STORED_API_KEY,
  readOnlyTokenResponse,
  recorded,
  respond,
  STORED_API_KEY,
  STUB_CLIENT,
  seedReadOnlyToken,
  sentToken,
  storageWithApiKey,
  storageWithReadOnlyToken,
  wasm,
} from '../test/LighterProviderFixtures.js'
import {
  DEFAULT_LIGHTER_EXPLORER_TX_BASE_URL,
  DEFAULT_LIGHTER_REST_URL,
  LIGHTER_CODE_ACCOUNT_NOT_FOUND,
  LIGHTER_MAINNET_DEPLOYMENT,
  LIGHTER_PROVIDER_KEY,
  LIGHTER_RH_DEPLOYMENT,
  LIGHTER_RH_PROVIDER_KEY,
  LIGHTER_RH_REST_URL,
} from './constants.js'
import { lighterProvider, lighterRhProvider } from './LighterProvider.js'

describe('LighterProvider — getDepositStatus', () => {
  const DEPOSIT_TX = `0x${'ab'.repeat(32)}`
  const OTHER_TX = `0x${'cd'.repeat(32)}`

  const depositRow = (id: string, status: string, l1TxHash: string) => ({
    id,
    asset_id: 3,
    amount: '100',
    timestamp: 1700000005000,
    status,
    l1_tx_hash: l1TxHash,
  })

  /** Serves `pages` in sequence, keyed by the `cursor` each page answers. */
  const stubDepositPages = (
    pages: Record<string, { deposits: unknown[]; cursor: string }>
  ) =>
    overrideFetch((url) => {
      if (!url.includes('/api/v1/deposit/history')) {
        return undefined
      }
      const cursor = new URL(url).searchParams.get('cursor') ?? ''
      const page = pages[cursor]
      if (page === undefined) {
        throw new Error(`Unexpected deposit history cursor: ${cursor}`)
      }
      return respond({ code: 200, ...page })
    })

  const depositHistoryRequests = (): URLSearchParams[] =>
    recorded
      .filter((r) => r.url.includes('/api/v1/deposit/history'))
      .map((r) => new URL(r.url).searchParams)

  const accountNotFound: FetchOverride = (url) =>
    url.includes('/api/v1/account?')
      ? respond({ code: 21100, message: 'account not found' }, 400)
      : undefined

  it.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('%s resolves the status of the row whose l1_tx_hash matches, in any case', async (_key, create, apiKey) => {
    stubDepositPages({
      '': {
        deposits: [
          depositRow('other', 'pending', OTHER_TX),
          depositRow('match', 'completed', DEPOSIT_TX.toUpperCase()),
        ],
        cursor: '',
      },
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBe(DepositStatus.CREDITED)
    const [request] = depositHistoryRequests()
    expect(request?.get('account_index')).toBe('42')
    expect(request?.get('l1_address')).toBe(ADDRESS)
    expect(request?.has('cursor')).toBe(false)
  })

  it.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('%s reads further pages with the cursor until a row matches', async (_key, create, apiKey) => {
    stubDepositPages({
      '': { deposits: [depositRow('a', 'completed', OTHER_TX)], cursor: 'c2' },
      c2: { deposits: [], cursor: 'c3' },
      c3: { deposits: [depositRow('b', 'pending', DEPOSIT_TX)], cursor: 'c4' },
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBe(DepositStatus.PENDING)
    expect(depositHistoryRequests().map((p) => p.get('cursor'))).toEqual([
      null,
      'c2',
      'c3',
    ])
  })

  it.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('%s resolves undefined when no row matches before the history ends', async (_key, create, apiKey) => {
    stubDepositPages({
      '': { deposits: [depositRow('a', 'completed', OTHER_TX)], cursor: 'c2' },
      c2: { deposits: [depositRow('b', 'failed', OTHER_TX)], cursor: '' },
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBeUndefined()
    expect(depositHistoryRequests()).toHaveLength(2)
  })

  it.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('%s maps a claimable deposit to FAILED', async (_key, create, apiKey) => {
    stubDepositPages({
      '': {
        deposits: [depositRow('a', 'claimable', DEPOSIT_TX)],
        cursor: '',
      },
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBe(DepositStatus.FAILED)
  })

  it.each([
    ['lighter', lighterProvider],
    ['lighter-rh', lighterRhProvider],
  ] as const)('%s resolves undefined without a credential when no Lighter account exists', async (_key, create) => {
    overrideFetch(accountNotFound)
    const provider = create()
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBeUndefined()
    expect(depositHistoryRequests()).toEqual([])
  })

  it.each([
    ['lighter', lighterProvider],
    ['lighter-rh', lighterRhProvider],
  ] as const)('%s throws SetupRequired for an existing account without a credential', async (_key, create) => {
    const provider = create()
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
    expect(depositHistoryRequests()).toEqual([])
  })
  it('resolves undefined for an empty txHash without a venue read', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({ address: ADDRESS, chainId: 1, txHash: '' })
    ).resolves.toBeUndefined()
    expect(recorded.filter((r) => r.url.includes('/api/v1/'))).toEqual([])
  })

  it('ends the scan when the venue repeats a cursor', async () => {
    stubDepositPages({
      '': { deposits: [depositRow('a', 'completed', OTHER_TX)], cursor: 'c2' },
      c2: { deposits: [depositRow('b', 'pending', OTHER_TX)], cursor: 'c2' },
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBeUndefined()
    expect(depositHistoryRequests().map((p) => p.get('cursor'))).toEqual([
      null,
      'c2',
    ])
  })

  it('ends the scan on a page with null deposits and no cursor', async () => {
    overrideFetch((url) =>
      url.includes('/api/v1/deposit/history')
        ? respond({ code: 200, deposits: null })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBeUndefined()
    expect(depositHistoryRequests()).toHaveLength(1)
  })

  it('restarts the scan from the first page with a fresh token after a 61006 revocation', async () => {
    const storage = await storageWithApiKey()
    let createCount = 0
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(
          readOnlyTokenResponse(createCount === 1 ? 'ro-stale' : 'ro-fresh')
        )
      }
      if (url.includes('/api/v1/tokens?')) {
        return respond({ code: 200, api_tokens: [] })
      }
      if (!url.includes('/api/v1/deposit/history')) {
        return undefined
      }
      if (new URL(url).searchParams.get('cursor') === null) {
        return respond({
          code: 200,
          deposits: [depositRow('a', 'completed', OTHER_TX)],
          cursor: 'c2',
        })
      }
      return sentToken(init) === 'ro-stale'
        ? respond(
            { code: 61006, message: 'api token has already been revoked' },
            400
          )
        : respond({
            code: 200,
            deposits: [depositRow('b', 'pending', DEPOSIT_TX)],
            cursor: '',
          })
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBe(DepositStatus.PENDING)
    expect(createCount).toBe(2)
    expect(depositHistoryRequests().map((p) => p.get('cursor'))).toEqual([
      null,
      'c2',
      null,
      'c2',
    ])
  })
})

describe('LighterProvider — getDepositFlow', () => {
  it('swaps into venue collateral when the account resolves', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({ kind: 'lifiSwap', destination: LIGHTER_USDC })
  })

  it('runs the account-opening pipeline when the account does not exist', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('/api/v1/account?')) {
          return respond({ code: LIGHTER_CODE_ACCOUNT_NOT_FOUND }, 400)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'venueDepositPipeline',
      chainId: ETHEREUM_USDC.chainId,
      gasAsset: ETHEREUM_NATIVE_GAS,
      collateral: ETHEREUM_USDC,
      bridgeAction: ActionType.DEPOSIT,
      gasUnits: { approve: 55_546, deposit: 288_649 },
    })
  })

  it('deposits through the venue when the Robinhood account resolves', async () => {
    const provider = lighterRhProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'venueDepositPipeline',
      chainId: ROBINHOOD_USDG.chainId,
      gasAsset: ROBINHOOD_NATIVE_GAS,
      collateral: ROBINHOOD_USDG,
      bridgeAction: ActionType.DEPOSIT,
      gasUnits: { approve: 58_356, deposit: 294_026 },
    })
  })

  it('propagates a non-account-not-found probe error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('/api/v1/account?')) {
          return new Response('boom', { status: 500 })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).rejects.toThrow()
  })
})

describe('LighterProvider — two deployments on one client', () => {
  it('reads each from its own REST base with its own auth token', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    await storage.set(
      apiKeyStorageKey(LIGHTER_RH_PROVIDER_KEY, ADDRESS),
      JSON.stringify(RH_STORED_API_KEY)
    )
    await seedReadOnlyToken(storage, 'main-tok')
    const main = lighterProvider({ storage })
    await seedReadOnlyToken(storage, 'rh-tok', RH_STORED_API_KEY)
    const rh = lighterRhProvider({ storage })
    main.bind(STUB_CLIENT)
    rh.bind(STUB_CLIENT)

    await main.getAccount({ address: ADDRESS })
    await rh.getAccount({ address: ADDRESS })

    const limitsCalls = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    const mainCall = limitsCalls.find((r) =>
      r.url.startsWith(DEFAULT_LIGHTER_REST_URL)
    )
    const rhCall = limitsCalls.find((r) =>
      r.url.startsWith(LIGHTER_RH_REST_URL)
    )

    expect(authHeader(mainCall)).toBe('main-tok')
    expect(authHeader(rhCall)).toBe('rh-tok')
    // No token leak: the RH host never sees the mainnet token and vice versa.
    expect(authHeader(mainCall)).not.toBe('rh-tok')
    expect(authHeader(rhCall)).not.toBe('main-tok')
  })

  it('signs each deployment with its own zkLighter chain id', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    await storage.set(
      apiKeyStorageKey(LIGHTER_RH_PROVIDER_KEY, ADDRESS),
      JSON.stringify(RH_STORED_API_KEY)
    )
    const main = lighterProvider({ storage })
    const rh = lighterRhProvider({ storage })
    main.bind(STUB_CLIENT)
    rh.bind(STUB_CLIENT)

    await main.getAccount({ address: ADDRESS })
    await rh.getAccount({ address: ADDRESS })

    expect(wasm.createClientCalls).toEqual([
      {
        chainId: LIGHTER_MAINNET_DEPLOYMENT.signerChainId,
        apiKeyIndex: STORED_API_KEY.apiKeyIndex,
        accountIndex: STORED_API_KEY.accountIndex,
      },
      {
        chainId: LIGHTER_RH_DEPLOYMENT.signerChainId,
        apiKeyIndex: STORED_API_KEY.apiKeyIndex,
        accountIndex: STORED_API_KEY.accountIndex,
      },
    ])
  })

  it('keeps read-only tokens in separate storage namespaces', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    await storage.set(
      apiKeyStorageKey(LIGHTER_RH_PROVIDER_KEY, ADDRESS),
      JSON.stringify(RH_STORED_API_KEY)
    )
    overrideFetch((url) =>
      url.includes('/api/v1/tokens/create')
        ? respond(
            readOnlyTokenResponse(
              url.startsWith(LIGHTER_RH_REST_URL) ? 'ro-rh' : 'ro-main'
            )
          )
        : undefined
    )
    const main = lighterProvider({ storage })
    const rh = lighterRhProvider({ storage })
    main.bind(STUB_CLIENT)
    rh.bind(STUB_CLIENT)

    await main.getAccount({ address: ADDRESS })
    await rh.getAccount({ address: ADDRESS })

    const tokenKey = (providerKey: string) =>
      `lifi:perps:${providerKey}:rotoken:${ADDRESS}:${STORED_API_KEY.accountIndex}`
    const mainStored = await storage.get(tokenKey(LIGHTER_PROVIDER_KEY))
    const rhStored = await storage.get(tokenKey(LIGHTER_RH_PROVIDER_KEY))
    expect(JSON.parse(mainStored as string).token).toBe('ro-main')
    expect(JSON.parse(rhStored as string).token).toBe('ro-rh')

    const limitsCalls = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(
      authHeader(
        limitsCalls.find((r) => r.url.startsWith(DEFAULT_LIGHTER_REST_URL))
      )
    ).toBe('ro-main')
    expect(
      authHeader(limitsCalls.find((r) => r.url.startsWith(LIGHTER_RH_REST_URL)))
    ).toBe('ro-rh')
  })

  it('namespaces the backend markets fetch by provider key per deployment', async () => {
    const backendUrls: string[] = []
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        backendUrls.push(url)
      }
      return undefined
    })

    // Fresh client so neither instance's market registry is cached from an
    // earlier test (the registry WeakMap is keyed by the client object).
    const client = {
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient
    const main = lighterProvider()
    const rh = lighterRhProvider()
    main.bind(client)
    rh.bind(client)

    await main.getAccount({ address: ADDRESS })
    await rh.getAccount({ address: ADDRESS })

    expect(backendUrls.some((u) => u.endsWith('provider=lighter'))).toBe(true)
    expect(backendUrls.some((u) => u.endsWith('provider=lighter-rh'))).toBe(
      true
    )
  })
})

describe('LighterProvider — resolveExplorerLink', () => {
  // A Lighter WASM-signed tx hash as the backend echoes it on an execute result.
  const TX_HASH = `0x${'8f2b1c4d'.repeat(8)}`

  it('resolves a submitted tx hash against the mainnet explorer', () => {
    expect(lighterProvider().resolveExplorerLink?.(TX_HASH)).toBe(
      `${DEFAULT_LIGHTER_EXPLORER_TX_BASE_URL}${TX_HASH}`
    )
  })

  it('emits no link for the RH deployment, whose explorer is unpublished', () => {
    expect(lighterRhProvider().resolveExplorerLink?.(TX_HASH)).toBeUndefined()
  })

  it('returns undefined for an empty hash', () => {
    expect(lighterProvider().resolveExplorerLink?.('')).toBeUndefined()
  })
})

describe('LighterProvider — signActions arms', () => {
  const WALLET_ACCOUNT = privateKeyToAccount(`0x${'11'.repeat(32)}`)
  const DEPOSIT_TO = `0x${'22'.repeat(20)}` as const
  const DEPOSIT_TX_HASH = `0x${'ab'.repeat(32)}` as const

  /**
   * Wallet client whose transport mines one successful leg and records every
   * broadcast, so a test can assert the leg actually reached the chain.
   */
  const recordingWallet = () => {
    const broadcasts: string[] = []
    const transport = custom({
      async request({ method }) {
        switch (method) {
          case 'eth_chainId':
            return `0x${arbitrum.id.toString(16)}`
          case 'eth_getTransactionCount':
            return '0x0'
          case 'eth_estimateGas':
            return '0x5208'
          case 'eth_maxPriorityFeePerGas':
            return '0x1'
          case 'eth_getBlockByNumber':
            return {
              baseFeePerGas: '0x1',
              number: '0x1',
              timestamp: '0x1',
              gasLimit: '0x1',
              hash: `0x${'00'.repeat(32)}`,
            }
          case 'eth_sendRawTransaction':
            broadcasts.push(DEPOSIT_TX_HASH)
            return DEPOSIT_TX_HASH
          case 'eth_getTransactionReceipt':
            return {
              transactionHash: DEPOSIT_TX_HASH,
              blockNumber: '0x10',
              blockHash: `0x${'bb'.repeat(32)}`,
              status: '0x1',
              from: WALLET_ACCOUNT.address,
              to: DEPOSIT_TO,
              cumulativeGasUsed: '0x1',
              gasUsed: '0x1',
              effectiveGasPrice: '0x1',
              logs: [],
              logsBloom: `0x${'00'.repeat(256)}`,
              contractAddress: null,
              transactionIndex: '0x0',
              type: '0x2',
            }
          default:
            return null
        }
      },
    })
    const wallet = createWalletClient({
      account: WALLET_ACCOUNT,
      chain: arbitrum,
      transport,
    })
    return { wallet, broadcasts }
  }

  const depositStep: EvmTxActionStep = {
    action: ActionType.DEPOSIT,
    txParams: {
      chainId: arbitrum.id,
      to: DEPOSIT_TO,
      functionName: 'deposit',
      args: [`0x${'33'.repeat(20)}`, 3, 0, 100n],
      abi: [
        'function deposit(address to, uint16 assetIndex, uint8 routeType, uint256 amount) payable',
      ],
    },
  }

  const orderStep: WasmBlobActionStep = {
    action: ActionType.PLACE_ORDER,
    wasmSignParams: { kind: 'createOrder' },
  }

  // The EVM_TX arm signs with `ctx.userWallet` alone — no WASM signer involved.
  it('broadcasts an EVM_TX leg through the user wallet', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)
    const { wallet, broadcasts } = recordingWallet()

    await expect(
      provider.signActions?.(SigningMethod.EVM_TX, [depositStep], ADDRESS, {
        userWallet: wallet,
      })
    ).resolves.toEqual({
      signed: [
        {
          action: ActionType.DEPOSIT,
          txParams: depositStep.txParams,
          txHash: DEPOSIT_TX_HASH,
        },
      ],
      executed: [],
    })
    expect(broadcasts).toEqual([DEPOSIT_TX_HASH])
  })

  it('rejects a WASM_BLOB batch when the user has no registered API key', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.signActions?.(SigningMethod.WASM_BLOB, [orderStep], ADDRESS)
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
    })
  })
})
