import {
  ActivityType,
  type InternalTransferActivity,
  type TransferActivity,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  assetRegistry,
  COUNTERPARTY,
  HYPE,
  PROVIDER,
  PURR,
  QUERIED,
  resolveMarket,
  USDC,
} from '../../test/mapActivityFixtures.js'
import {
  type HlLedgerDelta,
  type HlLedgerUpdate,
  type HlSendAssetDelta,
  type HlSpotTransferDelta,
  isSendAssetDelta,
} from '../types/index.js'
import { mapLedgerEntry } from './mapActivity.js'

const spotTransferUpdate = (
  delta: Partial<HlSpotTransferDelta> & {
    user: HlSpotTransferDelta['user']
    destination: HlSpotTransferDelta['destination']
  },
  time = 1_700_000_000_000,
  hash = '0xhash-spot'
): HlLedgerUpdate => ({
  time,
  hash,
  delta: {
    type: 'spotTransfer',
    token: 'USDC',
    amount: '12.5',
    usdcValue: '12.5',
    fee: '0.01',
    nativeTokenFee: '0.0001',
    nonce: 42,
    ...delta,
  },
})

const sendAssetUpdate = (
  delta: Partial<HlSendAssetDelta> & {
    user: HlSendAssetDelta['user']
    destination: HlSendAssetDelta['destination']
  },
  time = 1_700_000_000_000,
  hash = '0xhash-send'
): HlLedgerUpdate => ({
  time,
  hash,
  delta: {
    type: 'send',
    token: 'USDC',
    amount: '20',
    usdcValue: '20',
    sourceDex: '',
    destinationDex: 'spot',
    fee: '0.02',
    nativeTokenFee: '0.0002',
    feeToken: 'USDC',
    nonce: 1_700_000_000_001,
    ...delta,
  },
})

describe('mapLedgerEntry — spotTransfer', () => {
  it('maps an OUT transfer (queried address is the sender)', () => {
    const entry = spotTransferUpdate({
      user: QUERIED as HlSpotTransferDelta['user'],
      destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    expect(result).not.toBeNull()
    const t = result as TransferActivity
    expect(t.type).toBe(ActivityType.TRANSFER)
    expect(t.direction).toBe('OUT')
    expect(t.counterpartyAddress).toBe(COUNTERPARTY.toLowerCase())
    expect(t.counterpartyAccountIndex).toBeUndefined()
    expect(t.asset).toEqual(USDC)
    expect(t.amount).toBe('12.5')
    expect(t.explorerLink).toBe(
      'https://app.hyperliquid.xyz/explorer/tx/0xhash-spot'
    )
    expect(t.provider).toBe(PROVIDER)
    expect(t.id).toBe('0xhash-spot')
    expect(t.timestamp).toBe(new Date(1_700_000_000_000).toISOString())
  })

  it('maps an IN transfer (queried address is the recipient)', () => {
    const entry = spotTransferUpdate({
      user: COUNTERPARTY as HlSpotTransferDelta['user'],
      destination: QUERIED as HlSpotTransferDelta['destination'],
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.direction).toBe('IN')
    expect(t.counterpartyAddress).toBe(COUNTERPARTY.toLowerCase())
  })

  it('lower-cases the counterparty address regardless of the input casing', () => {
    const upperCounterparty = `0x${'A'.repeat(40)}`
    const entry = spotTransferUpdate({
      user: QUERIED as HlSpotTransferDelta['user'],
      destination: upperCounterparty as HlSpotTransferDelta['destination'],
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.counterpartyAddress).toBe(upperCounterparty.toLowerCase())
    // Sanity: the original input was upper-case so the lower-casing actually did something.
    expect(t.counterpartyAddress).not.toBe(upperCounterparty)
  })

  it('matches the queried address case-insensitively when deriving direction', () => {
    // Queried passed as upper-case, delta `user` is lower-case — should still
    // resolve as OUT because the addresses are equivalent.
    const upperQueried = QUERIED.toUpperCase()
    const entry = spotTransferUpdate({
      user: QUERIED as HlSpotTransferDelta['user'],
      destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      upperQueried,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.direction).toBe('OUT')
  })

  it('resolves the spot token symbol to its registry asset', () => {
    const entry = spotTransferUpdate({
      token: 'HYPE',
      user: QUERIED as HlSpotTransferDelta['user'],
      destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.asset).toEqual(HYPE)
  })

  it('skips a spot token the registry does not list and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const provider = 'hyperliquid-unlisted-token'
    const received = (token: string) =>
      spotTransferUpdate({
        token,
        amount: '1',
        user: COUNTERPARTY as HlSpotTransferDelta['user'],
        destination: QUERIED as HlSpotTransferDelta['destination'],
      })

    expect(
      mapLedgerEntry(
        received('RED'),
        provider,
        QUERIED,
        assetRegistry,
        resolveMarket
      )
    ).toBeNull()
    expect(
      mapLedgerEntry(
        received('BLUE'),
        provider,
        QUERIED,
        assetRegistry,
        resolveMarket
      )
    ).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(
      `[${provider}] skipping ledger row: \`token\` is not a valid registered spot symbol: 'RED'`
    )
  })

  it('preserves spotTransfer metadata fields when present', () => {
    const entry = spotTransferUpdate({
      user: QUERIED as HlSpotTransferDelta['user'],
      destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
      usdcValue: '12.5',
      fee: '0.01',
      nativeTokenFee: '0.0001',
      nonce: 7,
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.meta).toEqual({
      transferType: 'spotTransfer',
      usdcValue: '12.5',
      nonce: 7,
    })
  })

  it('keeps a null spotTransfer nonce as null in meta', () => {
    const entry = spotTransferUpdate({
      user: QUERIED as HlSpotTransferDelta['user'],
      destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
      nonce: null,
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    expect((result as TransferActivity).meta).toStrictEqual({
      transferType: 'spotTransfer',
      usdcValue: '12.5',
      nonce: null,
    })
  })

  it('reports the spotTransfer fee in USDC and the native-token fee in HYPE', () => {
    const entry = spotTransferUpdate({
      token: 'PURR',
      user: QUERIED as HlSpotTransferDelta['user'],
      destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
      fee: '1.0',
      nativeTokenFee: '0.25',
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.asset).toEqual(PURR)
    expect(t.fees).toEqual([
      { amount: '1.0', asset: 'USDC' },
      { amount: '0.25', asset: 'HYPE' },
    ])
    expect(t.meta).not.toHaveProperty('fee')
    expect(t.meta).not.toHaveProperty('nativeTokenFee')
  })

  it('reports only the fees the spotTransfer delta carries', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xhash-native-only',
      delta: {
        type: 'spotTransfer',
        token: 'USDC',
        amount: '1',
        usdcValue: '1',
        nativeTokenFee: '0.0001',
        user: QUERIED as HlSpotTransferDelta['user'],
        destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
      },
    }

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    expect((result as TransferActivity).fees).toEqual([
      { amount: '0.0001', asset: 'HYPE' },
    ])
  })

  it('reports only the USDC fee when the spotTransfer delta carries no native-token fee', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xhash-usdc-only',
      delta: {
        type: 'spotTransfer',
        token: 'USDC',
        amount: '1',
        usdcValue: '1',
        fee: '0.01',
        user: QUERIED as HlSpotTransferDelta['user'],
        destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
      },
    }

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    expect((result as TransferActivity).fees).toEqual([
      { amount: '0.01', asset: 'USDC' },
    ])
  })

  it('omits fees when the spotTransfer delta reports none', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xhash-no-fee',
      delta: {
        type: 'spotTransfer',
        token: 'USDC',
        amount: '1',
        usdcValue: '1',
        user: QUERIED as HlSpotTransferDelta['user'],
        destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
      },
    }

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    expect(result).not.toHaveProperty('fees')
  })

  it('omits optional meta fields when not present on the delta', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xhash-minimal',
      delta: {
        type: 'spotTransfer',
        token: 'USDC',
        amount: '1',
        usdcValue: '1',
        user: QUERIED as HlSpotTransferDelta['user'],
        destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
      },
    }

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.meta).toStrictEqual({
      transferType: 'spotTransfer',
      usdcValue: '1',
    })
  })
})

describe('mapLedgerEntry — sendAsset', () => {
  it('maps an OUT sendAsset (queried address is the sender)', () => {
    const entry = sendAssetUpdate({
      user: QUERIED as HlSendAssetDelta['user'],
      destination: COUNTERPARTY as HlSendAssetDelta['destination'],
      sourceDex: '',
      destinationDex: 'spot',
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    expect(result).not.toBeNull()
    const t = result as TransferActivity
    expect(t.type).toBe(ActivityType.TRANSFER)
    expect(t.direction).toBe('OUT')
    expect(t.counterpartyAddress).toBe(COUNTERPARTY.toLowerCase())
    expect(t.counterpartyAccountIndex).toBeUndefined()
    expect(t.asset).toEqual(USDC)
    expect(t.amount).toBe('20')
    expect(t.explorerLink).toBe(
      'https://app.hyperliquid.xyz/explorer/tx/0xhash-send'
    )
    expect(t.provider).toBe(PROVIDER)
    expect(t.id).toBe('0xhash-send')
    expect(t.timestamp).toBe(new Date(1_700_000_000_000).toISOString())
  })

  it('maps an IN sendAsset (queried address is the recipient)', () => {
    const entry = sendAssetUpdate({
      user: COUNTERPARTY as HlSendAssetDelta['user'],
      destination: QUERIED as HlSendAssetDelta['destination'],
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.direction).toBe('IN')
    expect(t.counterpartyAddress).toBe(COUNTERPARTY.toLowerCase())
  })

  it('lower-cases the counterparty address regardless of the input casing', () => {
    const upperCounterparty = `0x${'B'.repeat(40)}`
    const entry = sendAssetUpdate({
      user: QUERIED as HlSendAssetDelta['user'],
      destination: upperCounterparty as HlSendAssetDelta['destination'],
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.counterpartyAddress).toBe(upperCounterparty.toLowerCase())
    expect(t.counterpartyAddress).not.toBe(upperCounterparty)
  })

  it('matches the queried address case-insensitively when deriving direction', () => {
    const upperQueried = QUERIED.toUpperCase()
    const entry = sendAssetUpdate({
      user: QUERIED as HlSendAssetDelta['user'],
      destination: COUNTERPARTY as HlSendAssetDelta['destination'],
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      upperQueried,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.direction).toBe('OUT')
  })

  it('resolves the sendAsset token symbol to its registry asset', () => {
    const entry = sendAssetUpdate({
      token: 'HYPE',
      user: QUERIED as HlSendAssetDelta['user'],
      destination: COUNTERPARTY as HlSendAssetDelta['destination'],
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.asset).toEqual(HYPE)
  })

  it('projects sourceDex / destinationDex / nonce into meta and fees onto the typed shape', () => {
    const entry = sendAssetUpdate({
      user: QUERIED as HlSendAssetDelta['user'],
      destination: COUNTERPARTY as HlSendAssetDelta['destination'],
      sourceDex: 'xyz',
      destinationDex: '',
      usdcValue: '99.5',
      fee: '0.03',
      nativeTokenFee: '0.0003',
      feeToken: 'USDC',
      nonce: 1_700_000_000_999,
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    const t = result as TransferActivity
    expect(t.meta).toEqual({
      transferType: 'sendAsset',
      sourceDex: 'xyz',
      destinationDex: '',
      usdcValue: '99.5',
      nonce: 1_700_000_000_999,
    })
    expect(t.fees).toEqual([
      { amount: '0.03', asset: 'USDC' },
      { amount: '0.0003', asset: 'HYPE' },
    ])
  })

  it('names the sendAsset feeToken as the fee asset', () => {
    const entry = sendAssetUpdate({
      user: QUERIED as HlSendAssetDelta['user'],
      destination: COUNTERPARTY as HlSendAssetDelta['destination'],
      fee: '0.04',
      nativeTokenFee: '0.0004',
      feeToken: 'PURR',
    })

    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    expect((result as TransferActivity).fees).toEqual([
      { amount: '0.04', asset: 'PURR' },
      { amount: '0.0004', asset: 'HYPE' },
    ])
  })

  it('isSendAssetDelta narrows on the literal "send" wire-level type', () => {
    // The delta `type` literal Hyperliquid emits on sendAsset action outcomes
    // is `'send'`, not `'sendAsset'`. Guard test confirms the guard checks the
    // wire-level literal and not a hopeful alias.
    const sendDelta: HlLedgerDelta = {
      type: 'send',
      user: QUERIED as HlSendAssetDelta['user'],
      destination: COUNTERPARTY as HlSendAssetDelta['destination'],
      sourceDex: '',
      destinationDex: 'spot',
      token: 'USDC',
      amount: '1',
      usdcValue: '1',
      fee: '0',
      nativeTokenFee: '0',
      feeToken: 'USDC',
      nonce: 1,
    }
    expect(isSendAssetDelta(sendDelta)).toBe(true)

    const notSendDelta: HlLedgerDelta = { type: 'sendAsset', usdc: '1' }
    expect(isSendAssetDelta(notSendDelta)).toBe(false)

    const spotDelta: HlLedgerDelta = {
      type: 'spotTransfer',
      token: 'USDC',
      amount: '1',
      usdcValue: '1',
      user: QUERIED as HlSpotTransferDelta['user'],
      destination: COUNTERPARTY as HlSpotTransferDelta['destination'],
    }
    expect(isSendAssetDelta(spotDelta)).toBe(false)
  })
})

describe('mapLedgerEntry — same-account moves', () => {
  it('returns null for a spotTransfer whose sender and recipient are the queried account', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xself',
      delta: {
        type: 'spotTransfer',
        token: 'USDC',
        amount: '10',
        usdcValue: '10',
        user: QUERIED,
        destination: QUERIED,
      },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toBeNull()
  })
})

describe('mapLedgerEntry — same-account sends', () => {
  // Recorded `userNonFundingLedgerUpdates` row of a QA account.
  const ACCOUNT = '0x9507FCFC98B213066a3044b1770996BE8c102166'
  const recorded: HlLedgerUpdate & { delta: HlSendAssetDelta } = {
    time: 1784811583983,
    hash: '0x86b4d4a266215768882e044090e4990201cd00880124763a2a7d7ff525253153',
    delta: {
      type: 'send',
      user: '0x9507fcfc98b213066a3044b1770996be8c102166',
      destination: '0x9507fcfc98b213066a3044b1770996be8c102166',
      sourceDex: 'spot',
      destinationDex: '',
      token: 'USDC',
      amount: '3.0',
      usdcValue: '3.0',
      fee: '0.0',
      nativeTokenFee: '0.0',
      nonce: 1784811579875,
      feeToken: '',
    },
  }

  // Only the spot-to-main-dex case is recorded; the others change its dex pair.
  it.each([
    ['spot', '', 'spot', 'perps'],
    ['', 'spot', 'perps', 'spot'],
    ['spot', 'xyz', 'spot', 'perps'],
    ['xyz', 'spot', 'perps', 'spot'],
  ] as const)('maps %j to %j as %s to %s', (sourceDex, destinationDex, sourceBalance, destinationBalance) => {
    expect(
      mapLedgerEntry(
        {
          ...recorded,
          delta: { ...recorded.delta, sourceDex, destinationDex },
        },
        PROVIDER,
        ACCOUNT,
        assetRegistry,
        resolveMarket
      )
    ).toEqual({
      id: recorded.hash,
      provider: PROVIDER,
      timestamp: '2026-07-23T12:59:43.983Z',
      type: ActivityType.INTERNAL_TRANSFER,
      sourceBalance,
      destinationBalance,
      asset: USDC,
      amount: '3.0',
      meta: { transferType: 'sendAsset', sourceDex, destinationDex },
      explorerLink: `https://app.hyperliquid.xyz/explorer/tx/${recorded.hash}`,
    } satisfies InternalTransferActivity)
  })

  it.each([
    { sourceDex: '', destinationDex: '' },
    { sourceDex: 'spot', destinationDex: 'spot' },
    { sourceDex: 'xyz', destinationDex: '' },
    { destinationDex: '' },
    { sourceDex: 'spot' },
    { sourceDex: null, destinationDex: '' },
  ])('skips a same-account send without a spot and perps change: %j', (dexes) => {
    const { sourceDex: _, destinationDex: __, ...delta } = recorded.delta
    expect(
      mapLedgerEntry(
        { ...recorded, delta: { ...delta, ...dexes } },
        PROVIDER,
        ACCOUNT,
        assetRegistry,
        resolveMarket
      )
    ).toBeNull()
  })

  it('skips a same-account send of a token the registry does not list', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(
      mapLedgerEntry(
        { ...recorded, delta: { ...recorded.delta, token: 'USDC:0xunknown' } },
        PROVIDER,
        ACCOUNT,
        assetRegistry,
        resolveMarket
      )
    ).toBeNull()
  })

  it('keeps a recorded send to another account as a transfer', () => {
    const counterparty = '0x66cf0aace1b4e562593bec10ec7868fba9932224'
    expect(
      mapLedgerEntry(
        {
          ...recorded,
          delta: {
            ...recorded.delta,
            destination: counterparty,
            amount: '5.0',
          },
        },
        PROVIDER,
        ACCOUNT,
        assetRegistry,
        resolveMarket
      )
    ).toMatchObject({
      type: ActivityType.TRANSFER,
      direction: 'OUT',
      counterpartyAddress: counterparty,
      asset: USDC,
      amount: '5.0',
    })
  })
})

describe('mapLedgerEntry — registry failures', () => {
  it.each([
    'spotTransfer',
    'send',
  ] as const)('skips an unresolved %s asset instead of trusting its symbol', (type) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const builder = type === 'send' ? sendAssetUpdate : spotTransferUpdate
    const entry = builder({
      user: QUERIED,
      destination: COUNTERPARTY,
      token: 'USDC:0xunknown',
    })
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toBeNull()
  })
})
