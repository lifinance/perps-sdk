import { createMemoryStorage, ETHEREUM_USDC } from '@lifi/perps-sdk'
import { ActionType, DepositStatus, PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_INFO_RESULT,
  ACCOUNT_PROVIDER_METADATA,
  ADDRESS,
  API_URL,
  AUTH_TOKEN,
  authHeaderOf,
  BALANCE_RESULT,
  DEPOSIT_ADDRESS,
  DEPOSIT_RESULT,
  fetchMock,
  loggedInProvider,
  loggedOutProvider,
  MARKETS_RESPONSE,
  ONDO_COLLATERAL_ASSET,
  recorded,
  respond,
  STUB_CLIENT,
  venueMock,
} from '../test/OndoProviderFixtures.js'
import { OndoTokenStore } from './auth/OndoTokenStore.js'
import { ondoProvider } from './OndoProvider.js'
import type { OndoWalletDeposit } from './types/wire.js'

describe('OndoProvider — getWithdrawableBalances (logged in)', () => {
  it('returns one perps row of withdrawableMargin on the collateral asset', async () => {
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([
      {
        assetId: ONDO_COLLATERAL_ASSET.id,
        categoryId: 'ondo',
        available: BALANCE_RESULT.withdrawableMargin,
        max: BALANCE_RESULT.withdrawableMargin,
        withdrawalFee: ACCOUNT_INFO_RESULT.withdrawalFeeUSD,
        isFeeDeducted: false,
      },
    ])
  })

  it('sets the account withdrawalFeeUSD as the row fee in collateral units', async () => {
    venueMock.accountInfoResult = {
      ...ACCOUNT_INFO_RESULT,
      withdrawalFeeUSD: '1.50',
    }
    const { provider } = await loggedInProvider()

    const rows = await provider.getWithdrawableBalances!({ address: ADDRESS })
    expect(rows.map((row) => row.withdrawalFee)).toEqual(['1.50'])
    expect(recorded.some((r) => r.url === `${API_URL}/v1/account`)).toBe(true)
  })

  it('rejects when the account withdrawalFeeUSD is not a decimal', async () => {
    venueMock.accountInfoResult = {
      ...ACCOUNT_INFO_RESULT,
      withdrawalFeeUSD: 'n/a',
    }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message:
        "ondo field `account.withdrawalFeeUSD` is not a valid decimal: 'n/a'",
      tool: 'ondo',
    })
  })

  it('rejects when the /v1/account read fails', async () => {
    const { provider } = await loggedInProvider()
    const venue = fetchMock.getMockImplementation()
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) =>
        String(url).endsWith('/v1/account')
          ? respond({ success: false, error: 'venue exploded' }, 500)
          : venue!(url, init)
    )

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toThrowError(/Ondo API request failed/)
  })

  it('omits the row when the withdrawable margin is zero', async () => {
    venueMock.balanceResult = { ...BALANCE_RESULT, withdrawableMargin: '0' }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([])
  })

  it('rejects when the provider metadata carries no collateral asset', async () => {
    venueMock.providersResult = [
      {
        ...ACCOUNT_PROVIDER_METADATA,
        categories: [{ id: 'ondo', quoteAsset: null }],
      },
    ]
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: 'Ondo provider metadata is missing its collateral asset',
      tool: 'ondo',
    })
  })

  it('rejects when the withdrawable margin is not a decimal', async () => {
    venueMock.balanceResult = { ...BALANCE_RESULT, withdrawableMargin: 'n/a' }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message:
        "ondo field `balance.withdrawableMargin` is not a valid decimal: 'n/a'",
      tool: 'ondo',
    })
  })
})

describe('OndoProvider — getDepositFlow', () => {
  it('swaps into Ethereum USDC addressed to the provisioned deposit address', async () => {
    venueMock.depositAddressResult = [
      { address: DEPOSIT_ADDRESS, coin: 'USDC', network: 'ethereum' },
    ]
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'lifiSwap',
      destination: ETHEREUM_USDC,
      toAddress: DEPOSIT_ADDRESS,
    })
  })

  it('reports the deposit-address setup gate when the venue has provisioned none', async () => {
    venueMock.depositAddressResult = []
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.CREATE_DEPOSIT_ADDRESS],
    })
  })

  it('reports the deposit-address setup gate on a null deposit-address result', async () => {
    venueMock.depositAddressResult = null
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.CREATE_DEPOSIT_ADDRESS],
    })
  })

  it('reports the login gate without a session', async () => {
    await expect(
      loggedOutProvider().getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.SIWE_LOGIN, ActionType.CREATE_DEPOSIT_ADDRESS],
    })
  })

  it('reports the login gate and evicts the token when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      return respond({ success: false, error: 'token expired' }, 401)
    })

    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.SIWE_LOGIN, ActionType.CREATE_DEPOSIT_ADDRESS],
    })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})

describe('OndoProvider — getDepositStatus', () => {
  const PENDING_DEPOSIT: OndoWalletDeposit = {
    ...DEPOSIT_RESULT,
    status: 'pending',
    txid: '0xdef789',
    currentConfirmations: 3,
    requiredConfirmations: 64,
  }

  it('reports a pending deposit as PENDING', async () => {
    venueMock.depositsResult = [DEPOSIT_RESULT, PENDING_DEPOSIT]
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xDEF789',
      })
    ).resolves.toBe(DepositStatus.PENDING)
    expect(recorded.map((r) => r.url)).toEqual([
      `${API_URL}/v1/wallet/deposits`,
    ])
    expect(authHeaderOf(recorded[0]!)).toBe(`Bearer ${AUTH_TOKEN.token}`)
  })

  it('reports a confirmed deposit as CREDITED', async () => {
    venueMock.depositsResult = [DEPOSIT_RESULT, PENDING_DEPOSIT]
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xabc123',
      })
    ).resolves.toBe(DepositStatus.CREDITED)
  })

  it('resolves undefined when no deposit matches the transaction', async () => {
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0x999',
      })
    ).resolves.toBeUndefined()
  })

  it('resolves undefined on a null deposit list', async () => {
    venueMock.depositsResult = null
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xabc123',
      })
    ).resolves.toBeUndefined()
  })

  it('resolves undefined without a session and calls no venue endpoint', async () => {
    await expect(
      loggedOutProvider().getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xabc123',
      })
    ).resolves.toBeUndefined()
    expect(recorded).toHaveLength(0)
  })

  it('resolves undefined and evicts the token when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async () =>
      respond({ success: false, error: 'token expired' }, 401)
    )

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xabc123',
      })
    ).resolves.toBeUndefined()
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})

describe('OndoProvider — getWithdrawFlow', () => {
  const MIXED_CASE_ADDRESS = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'

  const addressBookEntry = (withdrawalAddress: string) => ({
    withdrawalAddress,
    label: 'LI.FI',
    lastUpdated: '2026-09-20T10:00:00Z',
  })

  it('is ready to the login address when the address book lists it', async () => {
    venueMock.addressBookResult = {
      addressBook: [
        addressBookEntry('0x2222222222222222222222222222222222222222'),
        addressBookEntry(ADDRESS),
      ],
    }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({ kind: 'ready', destination: ADDRESS })
    const addressBookCall = recorded.find((r) =>
      r.url.includes('/v1/wallet/address_book')
    )
    expect(addressBookCall?.url).toBe(`${API_URL}/v1/wallet/address_book`)
    expect(authHeaderOf(addressBookCall!)).toBe('Bearer ondo-jwt-token')
  })

  it('matches the address book entry to the login address without regard to case', async () => {
    const storage = createMemoryStorage()
    await new OndoTokenStore(storage, API_URL).set(MIXED_CASE_ADDRESS, {
      ...AUTH_TOKEN,
      identifier: MIXED_CASE_ADDRESS.toLowerCase(),
    })
    const provider = ondoProvider({ apiUrl: API_URL, storage })
    provider.bind(STUB_CLIENT)
    venueMock.addressBookResult = {
      addressBook: [addressBookEntry(MIXED_CASE_ADDRESS)],
    }

    await expect(
      provider.getWithdrawFlow!({
        address: `0x${MIXED_CASE_ADDRESS.slice(2).toLowerCase()}`,
      })
    ).resolves.toEqual({ kind: 'ready', destination: MIXED_CASE_ADDRESS })
  })

  it('reports the withdrawal-address setup gate when the address book lists only other addresses', async () => {
    venueMock.addressBookResult = {
      addressBook: [
        addressBookEntry('0x2222222222222222222222222222222222222222'),
      ],
    }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.ADD_WITHDRAWAL_ADDRESS],
    })
  })

  it.each([
    ['an empty', { addressBook: [] }],
    ['a null', { addressBook: null }],
  ])('reports the withdrawal-address setup gate on %s address book', async (_label, result) => {
    venueMock.addressBookResult = result
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.ADD_WITHDRAWAL_ADDRESS],
    })
  })

  it('reports the login gate without a session', async () => {
    await expect(
      loggedOutProvider().getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.SIWE_LOGIN, ActionType.ADD_WITHDRAWAL_ADDRESS],
    })
  })

  it('reports the login gate and evicts the token when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      return respond({ success: false, error: 'token expired' }, 401)
    })

    await expect(
      provider.getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.SIWE_LOGIN, ActionType.ADD_WITHDRAWAL_ADDRESS],
    })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})
