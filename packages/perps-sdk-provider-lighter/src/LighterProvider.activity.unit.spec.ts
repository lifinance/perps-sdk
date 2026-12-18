import { PerpsError, type PerpsSDKClient } from '@lifi/perps-sdk'
import {
  ActivityType,
  DepositStatus,
  type LiquidationActivity,
  PerpsErrorCode,
} from '@lifi/perps-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_PAYLOAD,
  ADDRESS,
  ASSETS_RESPONSE,
  fetchMock,
  MARKETS_CONTEXT_RESPONSE,
  MARKETS_RESPONSE,
  overrideFetch,
  PROVIDERS_RESPONSE,
  RH_STORED_API_KEY,
  recorded,
  respond,
  STORED_API_KEY,
  STUB_CLIENT,
  storageWithReadOnlyToken,
} from '../test/LighterProviderFixtures.js'
import { lighterProvider, lighterRhProvider } from './LighterProvider.js'
import {
  LT_MARGIN_MODE_CROSS,
  LT_MARGIN_MODE_ISOLATED,
  type LtLiqTrade,
  type LtLiquidationInfo,
} from './types/index.js'

const PLACEHOLDER_TX_HASH =
  '0000001d6266414e000001a0c3361302000000000000000000000000000000000000000000000000'

const SETTLED_TX_HASH =
  '3981a9639035409777f73feb18bb96c6c07fa55127863e58f2319691924a59b0e448ab560c1b135d'

describe('LighterProvider — getActivity liquidation mapping', () => {
  /** One `/api/v1/liquidations` row, shaped as Lighter's OpenAPI declares it. */
  const liquidationRow = (overrides: {
    type?: string
    trade?: Partial<LtLiqTrade>
    positions?: Record<string, unknown>[]
    totalAccountValue?: string
    riskInfoBefore?: LtLiquidationInfo['risk_info_before']
  }) => ({
    id: 5,
    market_id: 0,
    type: overrides.type ?? 'partial',
    trade: overrides.trade ?? {
      price: '30000.5',
      size: '0.25',
      taker_fee: '1.5',
      maker_fee: '0',
      transaction_time: 1700000000000000,
    },
    info: {
      positions: overrides.positions ?? [
        { market_id: 0, margin_mode: LT_MARGIN_MODE_CROSS },
      ],
      risk_info_before: overrides.riskInfoBefore ?? {
        cross_risk_parameters: {
          total_account_value: overrides.totalAccountValue ?? '4821.75',
        },
      },
    },
    executed_at: 1700000000000,
  })

  const fetchLiquidation = async (
    row: ReturnType<typeof liquidationRow>
  ): Promise<LiquidationActivity> => {
    overrideFetch((u) =>
      u.includes('/api/v1/liquidations')
        ? respond({ code: 0, liquidations: [row] })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const result = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })
    expect(result.items).toHaveLength(1)
    const [item] = result.items
    if (item.type !== ActivityType.LIQUIDATION) {
      throw new Error('expected a liquidation activity')
    }
    return item
  }

  it('never reports the venue liquidation type as a leverage type', async () => {
    const item = await fetchLiquidation(liquidationRow({ type: 'deleverage' }))

    expect(item.leverageType).toBe('cross')
    expect(JSON.stringify(item)).not.toContain('deleverage')
    expect(item.liquidatedPositions).toHaveLength(1)
    expect(item.liquidatedPositions[0].market.id).toBe('0')
  })

  it('reads notional, account value, leverage type and size off the row', async () => {
    const item = await fetchLiquidation(liquidationRow({}))

    expect(item.liquidatedNotionalPosition).toBe('7500.125')
    expect(item.accountValue).toBe('4821.75')
    expect(item.leverageType).toBe('cross')
    expect(item.liquidatedPositions[0].size).toBe('0.25')
  })

  it('reads an isolated leverage type off the row position margin mode', async () => {
    const item = await fetchLiquidation(
      liquidationRow({
        positions: [{ market_id: 0, margin_mode: LT_MARGIN_MODE_ISOLATED }],
      })
    )

    expect(item.leverageType).toBe('isolated')
  })

  it('omits the leverage type when the row carries no position for its market', async () => {
    const item = await fetchLiquidation(
      liquidationRow({
        positions: [{ market_id: 1, margin_mode: LT_MARGIN_MODE_ISOLATED }],
      })
    )

    expect(item).not.toHaveProperty('leverageType')
    expect(item.accountValue).toBe('4821.75')
  })

  it('omits the account value when the snapshot carries no cross risk parameters', async () => {
    const item = await fetchLiquidation(liquidationRow({ riskInfoBefore: {} }))

    expect(item).not.toHaveProperty('accountValue')
    expect(item.leverageType).toBe('cross')
  })

  it('omits the leverage type when the row position carries an unknown margin mode', async () => {
    const item = await fetchLiquidation(
      liquidationRow({ positions: [{ market_id: 0, margin_mode: 7 }] })
    )

    expect(item).not.toHaveProperty('leverageType')
    expect(item.accountValue).toBe('4821.75')
  })

  it('omits the notional when the forced trade carries an unparsable decimal', async () => {
    const item = await fetchLiquidation(
      liquidationRow({
        trade: {
          price: '',
          size: '0.25',
          taker_fee: '0',
          maker_fee: '0',
          transaction_time: 1700000000000000,
        },
      })
    )

    expect(item).not.toHaveProperty('liquidatedNotionalPosition')
    expect(item.liquidatedPositions[0].size).toBe('0.25')
  })

  it('reports the notional as a magnitude for a liquidated short', async () => {
    const item = await fetchLiquidation(
      liquidationRow({
        trade: {
          price: '30000.5',
          size: '-0.25',
          taker_fee: '0',
          maker_fee: '0',
          transaction_time: 1700000000000000,
        },
      })
    )

    expect(item.liquidatedNotionalPosition).toBe('7500.125')
    expect(item.liquidatedPositions[0].size).toBe('-0.25')
  })
})

describe('LighterProvider — getActivity paging never drops rows', () => {
  const depositRow = (id: string, timestampMs: number) => ({
    id,
    asset_id: 3,
    amount: '100',
    timestamp: timestampMs,
    status: 'completed',
    l1_tx_hash: `0x${id}`,
  })

  const withdrawRow = (id: string, timestampMs: number) => ({
    id,
    asset_id: 3,
    amount: '50',
    timestamp: timestampMs,
    status: 'completed',
    l1_tx_hash: `0x${id}`,
  })

  // Deposits paginate over two upstream pages; withdrawals are single-page.
  // A page-1 `limit` below the merged count forces a sliced-off overflow tail
  // whose upstream cursor has already advanced past it.
  const stubPagedHistory = () =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/deposit/history')) {
        if (u.includes('cursor=dep-next')) {
          return respond({
            code: 0,
            deposits: [depositRow('d3', 1700000001000)],
          })
        }
        return respond({
          code: 0,
          deposits: [
            depositRow('d1', 1700000005000),
            depositRow('d2', 1700000004000),
          ],
          cursor: 'dep-next',
        })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({
          code: 0,
          withdraws: [
            withdrawRow('w1', 1700000003000),
            withdrawRow('w2', 1700000002000),
          ],
        })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: [] })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: [] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('returns every row exactly once across paged calls (limit < merged count)', async () => {
    stubPagedHistory()
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const seen: string[] = []
    let cursor: string | undefined
    let pages = 0
    do {
      const page = await provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
        limit: 3,
        ...(cursor === undefined ? {} : { cursor }),
      })
      expect(page.items.length).toBeLessThanOrEqual(3)
      for (const it of page.items) {
        seen.push(it.id)
      }
      cursor = page.pagination.hasMore ? page.pagination.cursor : undefined
      pages += 1
      expect(pages).toBeLessThan(10)
    } while (cursor !== undefined)

    // d1..d3 (3 deposits across two upstream pages) + w1, w2 = 5 rows, each once.
    expect(seen.slice().sort()).toEqual(['d1', 'd2', 'd3', 'w1', 'w2'])
    expect(new Set(seen).size).toBe(seen.length)
  })

  it('keeps hasMore true while a sliced overflow tail remains', async () => {
    stubPagedHistory()
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const page1 = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
      limit: 3,
    })
    expect(page1.items).toHaveLength(3)
    expect(
      (
        page1.items.find((item) => item.id === 'd1') as
          | { explorerLink?: string }
          | undefined
      )?.explorerLink
    ).toBe('https://etherscan.io/tx/0xd1')
    expect(
      (
        page1.items.find((item) => item.id === 'w1') as
          | { explorerLink?: string }
          | undefined
      )?.explorerLink
    ).toBe('https://etherscan.io/tx/0xw1')
    expect(page1.pagination.hasMore).toBe(true)
    expect(page1.pagination.cursor).toBeTypeOf('string')
  })
})

describe('LighterProvider — getActivity transfer token registry', () => {
  const transferRow = (assetId: number, txHash = '0xfeed') => ({
    id: `tr-${assetId}`,
    from_account_index: 42,
    to_account_index: 99,
    asset_id: assetId,
    amount: '25',
    timestamp: 1700000000000,
    type: 'standard',
    tx_hash: txHash,
    from_route: 'r1',
    to_route: 'r2',
    fee: '0',
  })

  const stubWithTransfer = (assetId: number, txHash?: string) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: [transferRow(assetId, txHash)] })
      }
      if (
        u.includes('/api/v1/deposit/history') ||
        u.includes('/api/v1/withdraw/history')
      ) {
        return respond({ code: 0, deposits: [], withdraws: [] })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: [] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('maps a transfer asset_id to its backend registry entry', async () => {
    stubWithTransfer(3)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    const transfer = items.find((i) => i.type === ActivityType.TRANSFER)
    expect(transfer?.asset).toEqual(
      ASSETS_RESPONSE.assets.find((asset) => asset.id === '3')
    )
    expect(transfer?.fees).toEqual([{ amount: '0', asset: 'USDC' }])
    expect(transfer?.meta).not.toHaveProperty('fee')
  })

  it('rejects an unresolved transfer asset_id', async () => {
    stubWithTransfer(777)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.TRANSFER],
      })
    ).rejects.toThrow(/stale or mis-keyed/)
  })

  it('links a settled transfer tx hash to the Lighter explorer', async () => {
    stubWithTransfer(3, SETTLED_TX_HASH)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    const transfer = items.find((i) => i.type === ActivityType.TRANSFER)
    expect(transfer?.explorerLink).toBe(
      `https://app.lighter.xyz/explorer/logs/${SETTLED_TX_HASH}`
    )
  })

  it('omits the explorer link when Lighter reports a placeholder transfer tx hash', async () => {
    stubWithTransfer(3, PLACEHOLDER_TX_HASH)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    const transfer = items.find((i) => i.type === ActivityType.TRANSFER)
    expect(transfer?.explorerLink).toBeUndefined()
  })

  it('fetches /perps/assets per getActivity call (no client-side memo; backend caches)', async () => {
    stubWithTransfer(3)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    const tokenCalls = recorded.filter((r) =>
      r.url.includes('backend.test/v1/perps/assets')
    )
    expect(tokenCalls).toHaveLength(2)
  })
})

describe('LighterProvider — getActivity ledger and liquidation surfaces', () => {
  const RH_ASSETS_RESPONSE = {
    assets: [
      {
        providerId: 'lighter-rh',
        id: '4',
        displaySymbol: 'USDG',
        logoURI: 'https://cdn.test/usdg.png',
      },
    ],
  }

  const depositRow = (assetId: number) => ({
    id: 'dep-1',
    asset_id: assetId,
    amount: '100',
    timestamp: 1700000005000,
    status: 'completed',
    l1_tx_hash: '0xdep',
  })

  const withdrawRow = (assetId: number) => ({
    id: 'wdr-1',
    asset_id: assetId,
    amount: '50',
    timestamp: 1700000004000,
    status: 'completed',
    type: 'standard',
    l1_tx_hash: '0xwdr',
  })

  const transferRow = (
    id: string,
    fromAccountIndex: number,
    toAccountIndex: number,
    overrides: { asset_id?: number; fee?: string } = {}
  ) => ({
    id,
    from_account_index: fromAccountIndex,
    to_account_index: toAccountIndex,
    asset_id: overrides.asset_id ?? 3,
    amount: '25',
    timestamp: 1700000003000,
    type: 'standard',
    tx_hash: '0xtr',
    from_route: 'spot',
    to_route: 'perps',
    fee: overrides.fee ?? '0',
  })

  const liquidationRow = (id: number, executedAtMs: number) => ({
    id,
    market_id: 0,
    type: 'partial',
    trade: {
      price: '30000.5',
      size: '0.25',
      taker_fee: '1.5',
      maker_fee: '0',
      transaction_time: executedAtMs * 1000,
    },
    info: {
      positions: [{ market_id: 0, margin_mode: LT_MARGIN_MODE_CROSS }],
      risk_info_before: {
        cross_risk_parameters: { total_account_value: '4821.75' },
      },
    },
    executed_at: executedAtMs,
  })

  interface HistoryStub {
    deposits?: unknown[]
    withdraws?: unknown[]
    liquidations?: unknown[]
    transfers?: unknown[]
    assets?: unknown
  }

  const stubHistory = (history: HistoryStub) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(history.assets ?? ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/deposit/history')) {
        return respond({ code: 0, deposits: history.deposits ?? [] })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({ code: 0, withdraws: history.withdraws ?? [] })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: history.liquidations ?? [] })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: history.transfers ?? [] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('names the deposit and withdrawal asset from the token registry', async () => {
    stubHistory({ deposits: [depositRow(3)], withdraws: [withdrawRow(3)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    const deposit = items.find((i) => i.type === ActivityType.DEPOSIT)
    const withdrawal = items.find((i) => i.type === ActivityType.WITHDRAWAL)
    expect(deposit).toMatchObject({
      asset: ASSETS_RESPONSE.assets[0],
      amount: '100',
    })
    expect(withdrawal).toMatchObject({
      asset: ASSETS_RESPONSE.assets[0],
      amount: '50',
    })
    // `/withdraw/history` reports no fee, so the field stays absent.
    expect(withdrawal).not.toHaveProperty('fee')
  })

  it.each([
    ActivityType.DEPOSIT,
    ActivityType.WITHDRAWAL,
  ])('rejects an unresolved %s asset without dropping its row', async (type) => {
    stubHistory({ deposits: [depositRow(777)], withdraws: [withdrawRow(777)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getActivity({ address: ADDRESS, type: [type] })
    ).rejects.toThrow(/stale or mis-keyed/)
  })

  it.each([
    ActivityType.DEPOSIT,
    ActivityType.WITHDRAWAL,
    ActivityType.TRANSFER,
  ])('rejects a legacy %s overflow row instead of returning its display string', async (type) => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const cursor = Buffer.from(
      JSON.stringify({
        overflow: [
          {
            id: 'legacy',
            provider: 'lighter',
            timestamp: '2026-01-01T00:00:00Z',
            type,
            asset: 'USDC',
            amount: '1',
            direction: 'IN',
            counterpartyAccountIndex: 7,
          },
        ],
      })
    ).toString('base64url')
    await expect(
      provider.getActivity({ address: ADDRESS, cursor, type: [type] })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('names USDG as the deposit asset on the Robinhood deployment', async () => {
    stubHistory({ deposits: [depositRow(4)], assets: RH_ASSETS_RESPONSE })
    const provider = lighterRhProvider({
      storage: await storageWithReadOnlyToken('tok', RH_STORED_API_KEY),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT],
    })

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      asset: RH_ASSETS_RESPONSE.assets[0],
      amount: '100',
    })
  })

  it('links the mainnet bridge rows to the Ethereum explorer', async () => {
    stubHistory({ deposits: [depositRow(3)], withdraws: [withdrawRow(3)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(items.find((i) => i.type === ActivityType.DEPOSIT)).toMatchObject({
      explorerLink: 'https://etherscan.io/tx/0xdep',
    })
    expect(items.find((i) => i.type === ActivityType.WITHDRAWAL)).toMatchObject(
      { explorerLink: 'https://etherscan.io/tx/0xwdr' }
    )
  })

  it('links the Robinhood bridge rows to the Robinhood Chain explorer', async () => {
    stubHistory({
      deposits: [depositRow(4)],
      withdraws: [withdrawRow(4)],
      assets: RH_ASSETS_RESPONSE,
    })
    const provider = lighterRhProvider({
      storage: await storageWithReadOnlyToken('tok', RH_STORED_API_KEY),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(items.find((i) => i.type === ActivityType.DEPOSIT)).toMatchObject({
      explorerLink: 'https://robin.etherscan.io/tx/0xdep',
    })
    expect(items.find((i) => i.type === ActivityType.WITHDRAWAL)).toMatchObject(
      { explorerLink: 'https://robin.etherscan.io/tx/0xwdr' }
    )
  })

  it.each([
    ['lighter', lighterProvider, 3, STORED_API_KEY, ASSETS_RESPONSE],
    ['lighter-rh', lighterRhProvider, 4, RH_STORED_API_KEY, RH_ASSETS_RESPONSE],
  ] as const)('%s deposit rows carry the L1 hash and the venue status', async (_key, create, assetId, apiKey, assets) => {
    const row = (id: string, status: string, l1TxHash: string) => ({
      ...depositRow(assetId),
      id,
      status,
      l1_tx_hash: l1TxHash,
    })
    stubHistory({
      deposits: [
        row('pending', 'pending', '0xd1'),
        row('completed', 'completed', '0xd2'),
        row('failed', 'failed', '0xd3'),
        row('claimable', 'claimable', '0xd4'),
        row('undocumented', 'refunded', '0xd5'),
        row('no-hash', 'completed', ''),
      ],
      assets,
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT],
    })
    const byId = new Map(items.map((i) => [i.id, i]))

    expect(byId.get('pending')).toMatchObject({
      txHash: '0xd1',
      status: DepositStatus.PENDING,
    })
    expect(byId.get('completed')).toMatchObject({
      txHash: '0xd2',
      status: DepositStatus.CREDITED,
    })
    expect(byId.get('failed')).toMatchObject({
      txHash: '0xd3',
      status: DepositStatus.FAILED,
    })
    expect(byId.get('claimable')).toMatchObject({
      txHash: '0xd4',
      status: DepositStatus.FAILED,
    })
    expect(byId.get('undocumented')).toMatchObject({ txHash: '0xd5' })
    expect(byId.get('undocumented')).not.toHaveProperty('status')
    expect(byId.get('no-hash')).toMatchObject({
      status: DepositStatus.CREDITED,
    })
    expect(byId.get('no-hash')).not.toHaveProperty('txHash')
  })

  it('excludes a same-account route move from the transfer feed', async () => {
    stubHistory({
      transfers: [
        transferRow('own-route-move', 42, 42),
        transferRow('t1', 42, 99),
      ],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    expect(items.map((i) => i.id)).toEqual(['t1'])
  })

  it('reports the transfer fee on fees and no longer on meta', async () => {
    stubHistory({ transfers: [transferRow('t1', 42, 99, { fee: '0.25' })] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    const [transfer] = items
    if (transfer.type !== ActivityType.TRANSFER) {
      throw new Error('expected a transfer activity')
    }
    expect(transfer.fees).toEqual([{ amount: '0.25', asset: 'USDC' }])
    expect(transfer.meta).not.toHaveProperty('fee')
  })

  it('keeps a reported zero transfer fee', async () => {
    stubHistory({ transfers: [transferRow('t1', 42, 99, { fee: '0' })] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    const [transfer] = items
    if (transfer.type !== ActivityType.TRANSFER) {
      throw new Error('expected a transfer activity')
    }
    expect(transfer.fees).toEqual([{ amount: '0', asset: 'USDC' }])
    expect(transfer.meta).not.toHaveProperty('fee')
  })

  it('names the settlement asset as the fee asset when the row moves a spot token', async () => {
    stubHistory({
      transfers: [transferRow('t1', 42, 99, { asset_id: 0, fee: '0.4' })],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    const [transfer] = items
    if (transfer.type !== ActivityType.TRANSFER) {
      throw new Error('expected a transfer activity')
    }
    expect(transfer.asset).toEqual(ASSETS_RESPONSE.assets[1])
    expect(transfer.fees).toEqual([{ amount: '0.4', asset: 'USDC' }])
    expect(transfer.meta).not.toHaveProperty('fee')
  })

  it('names USDG as the transfer fee asset on the Robinhood deployment', async () => {
    stubHistory({
      transfers: [transferRow('t1', 42, 99, { asset_id: 4, fee: '0.5' })],
      assets: RH_ASSETS_RESPONSE,
    })
    const provider = lighterRhProvider({
      storage: await storageWithReadOnlyToken('tok', RH_STORED_API_KEY),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    const [transfer] = items
    if (transfer.type !== ActivityType.TRANSFER) {
      throw new Error('expected a transfer activity')
    }
    expect(transfer.fees).toEqual([{ amount: '0.5', asset: 'USDG' }])
    expect(transfer.meta).not.toHaveProperty('fee')
  })

  it('reports the liquidation metrics Lighter carries on the row', async () => {
    stubHistory({ liquidations: [liquidationRow(7, 1700000002000)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(items).toHaveLength(1)
    const [liquidation] = items
    if (liquidation.type !== ActivityType.LIQUIDATION) {
      throw new Error('expected a liquidation activity')
    }
    expect(liquidation.liquidatedNotionalPosition).toBe('7500.125')
    expect(liquidation.accountValue).toBe('4821.75')
    expect(liquidation.leverageType).toBe('cross')
    expect(liquidation.liquidatedPositions).toHaveLength(1)
    expect(liquidation.liquidatedPositions[0].market.id).toBe('0')
    expect(liquidation.liquidatedPositions[0].size).toBe('0.25')
  })

  it('keeps liquidation rows that share a timestamp separate', async () => {
    stubHistory({
      liquidations: [
        liquidationRow(7, 1700000002000),
        liquidationRow(8, 1700000002000),
      ],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(items.map((i) => i.id)).toEqual(['liquidation-7', 'liquidation-8'])
  })

  it('skips the market list for a ledger-only request', async () => {
    stubHistory({ deposits: [depositRow(3)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(
      recorded.some((r) => r.url.includes('backend.test/v1/perps/markets'))
    ).toBe(false)
    expect(
      recorded.some((r) => r.url.includes('backend.test/v1/perps/assets'))
    ).toBe(true)
    expect(recorded.some((r) => r.url.includes('/api/v1/liquidations'))).toBe(
      false
    )
  })

  it('skips the asset list for a liquidation-only request', async () => {
    stubHistory({ liquidations: [liquidationRow(7, 1700000002000)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(
      recorded.some((r) => r.url.includes('backend.test/v1/perps/assets'))
    ).toBe(false)
    expect(
      recorded.some((r) => r.url.includes('backend.test/v1/perps/markets'))
    ).toBe(true)
    expect(
      recorded.some((r) => r.url.includes('/api/v1/deposit/history'))
    ).toBe(false)
  })

  it('pages the ledger and liquidation filters independently without leaking rows', async () => {
    stubHistory({
      deposits: [depositRow(3)],
      withdraws: [withdrawRow(3)],
      liquidations: [
        liquidationRow(7, 1700000002000),
        liquidationRow(8, 1700000001000),
      ],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const drain = async (type: ActivityType[]): Promise<string[]> => {
      const seen: string[] = []
      let cursor: string | undefined
      let pages = 0
      do {
        const page = await provider.getActivity({
          address: ADDRESS,
          type,
          limit: 1,
          ...(cursor === undefined ? {} : { cursor }),
        })
        for (const item of page.items) {
          seen.push(item.id)
        }
        cursor = page.pagination.hasMore ? page.pagination.cursor : undefined
        pages += 1
        expect(pages).toBeLessThan(10)
      } while (cursor !== undefined)
      return seen
    }

    const ledger = await drain([ActivityType.DEPOSIT, ActivityType.WITHDRAWAL])
    const liquidations = await drain([ActivityType.LIQUIDATION])

    expect(ledger).toEqual(['dep-1', 'wdr-1'])
    expect(liquidations).toEqual(['liquidation-7', 'liquidation-8'])
  })
})

describe('LighterProvider — getActivity unresolvable market rows', () => {
  // The market registry is cached per client and warns once per unresolved id,
  // so every test needs its own client to see its own warning.
  let client: PerpsSDKClient
  beforeEach(() => {
    client = {
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient
  })

  const DELISTED_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: '1',
    isDelisted: true,
    baseAsset: {
      ...MARKETS_RESPONSE.markets[0].baseAsset,
      id: '1',
      displaySymbol: 'OLD',
    },
  }

  const fundingRow = (fundingId: number, marketId: number) => ({
    timestamp: 1700000006,
    market_id: marketId,
    funding_id: fundingId,
    change: '-1.25',
    rate: '0.0001',
    position_size: '0.5',
    position_side: 'long',
  })

  const liquidationRow = (id: number, marketId: number) => ({
    id,
    market_id: marketId,
    type: 'partial',
    trade: {
      price: '30000.5',
      size: '0.25',
      taker_fee: '1.5',
      maker_fee: '0',
      transaction_time: 1700000002000000,
    },
    info: {
      positions: [{ market_id: marketId, margin_mode: LT_MARGIN_MODE_CROSS }],
      risk_info_before: {
        cross_risk_parameters: { total_account_value: '4821.75' },
      },
    },
    executed_at: 1700000002000,
  })

  const depositRow = {
    id: 'dep-1',
    asset_id: 3,
    amount: '100',
    timestamp: 1700000005000,
    status: 'completed',
    l1_tx_hash: '0xdep',
  }

  const withdrawRow = {
    id: 'wdr-1',
    asset_id: 3,
    amount: '50',
    timestamp: 1700000004000,
    status: 'completed',
    type: 'standard',
    l1_tx_hash: '0xwdr',
  }

  const transferRow = {
    id: 'tr-1',
    from_account_index: 42,
    to_account_index: 99,
    asset_id: 3,
    amount: '25',
    timestamp: 1700000003000,
    type: 'standard',
    tx_hash: '0xtr',
    from_route: 'spot',
    to_route: 'perps',
    fee: '0',
  }

  interface HistoryStub {
    fundings?: unknown[]
    liquidations?: unknown[]
    markets?: unknown
    fundingStatus?: number
    liquidationStatus?: number
  }

  const stubHistory = (history: HistoryStub) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(history.markets ?? MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/deposit/history')) {
        return respond({ code: 0, deposits: [depositRow] })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({ code: 0, withdraws: [withdrawRow] })
      }
      if (u.includes('/api/v1/positionFunding')) {
        if (history.fundingStatus !== undefined) {
          return respond(
            { code: 500, message: 'upstream down' },
            history.fundingStatus
          )
        }
        return respond({ code: 0, position_fundings: history.fundings ?? [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        if (history.liquidationStatus !== undefined) {
          return respond(
            { code: 500, message: 'upstream down' },
            history.liquidationStatus
          )
        }
        return respond({ code: 0, liquidations: history.liquidations ?? [] })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: [transferRow] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('drops a funding row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({ fundings: [fundingRow(1, 999)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      limit: 50,
    })

    expect(items.map((i) => i.id)).toEqual(['dep-1', 'wdr-1', 'tr-1'])
    expect(warn).toHaveBeenCalledWith("[lighter] unknown market id '999'")
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('drops a funding row whose rate does not match the decimal pattern', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({ fundings: [{ ...fundingRow(3, 0), rate: '' }] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      limit: 50,
    })

    expect(items.map((i) => i.id)).toEqual(['dep-1', 'wdr-1', 'tr-1'])
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('drops a liquidation row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({ liquidations: [liquidationRow(7, 998)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      limit: 50,
    })

    expect(items.map((i) => i.id)).toEqual(['dep-1', 'wdr-1', 'tr-1'])
    expect(warn).toHaveBeenCalledWith("[lighter] unknown market id '998'")
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('keeps a funding row and a liquidation row on a delisted market', async () => {
    stubHistory({
      markets: { markets: [...MARKETS_RESPONSE.markets, DELISTED_MARKET] },
      fundings: [fundingRow(2, 1)],
      liquidations: [liquidationRow(8, 1)],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      limit: 50,
    })

    expect(items.map((i) => i.id)).toContain('funding-2')
    expect(items.map((i) => i.id)).toContain('liquidation-8')

    const funding = items.find((i) => i.id === 'funding-2')
    expect(funding).toMatchObject({
      type: ActivityType.FUNDING,
      market: { id: '1', isDelisted: true },
      fundingRate: '0.000001',
    })
    const liquidation = items.find((i) => i.id === 'liquidation-8')
    expect(liquidation).toMatchObject({
      type: ActivityType.LIQUIDATION,
      liquidatedPositions: [{ market: { id: '1', isDelisted: true } }],
    })
  })

  it('propagates a failed funding fetch instead of returning an empty feed', async () => {
    stubHistory({ fundingStatus: 400 })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    await expect(
      provider.getActivity({ address: ADDRESS, limit: 50 })
    ).rejects.toThrow(PerpsError)
  })

  it('propagates a failed liquidation fetch instead of returning an empty feed', async () => {
    stubHistory({ liquidationStatus: 400 })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    await expect(
      provider.getActivity({ address: ADDRESS, limit: 50 })
    ).rejects.toThrow(PerpsError)
  })
})

describe('LighterProvider — transfer type variants', () => {
  it.each([
    'L2CreatePublicPool',
    'L2CreateStakingPool',
    'L1BurnShares',
    'L1UnstakeAssets',
    'ReferralProgramPayout',
  ])('maps a %s transfer row without dropping it', async (transferType) => {
    overrideFetch((u) =>
      u.includes('/api/v1/transfer/history')
        ? respond({
            code: 0,
            transfers: [
              {
                id: `tr-${transferType}`,
                from_account_index: 42,
                to_account_index: 99,
                asset_id: 3,
                amount: '25',
                timestamp: 1700000000000,
                type: transferType,
                tx_hash: '0xfeed',
                from_route: 'r1',
                to_route: 'r2',
                fee: '0',
              },
            ],
          })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      type: ActivityType.TRANSFER,
      meta: expect.objectContaining({ transferType }),
    })
  })
})
