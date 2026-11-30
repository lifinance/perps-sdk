import {
  ETHEREUM_NATIVE_GAS,
  ETHEREUM_USDC,
  LIGHTER_USDC,
  ROBINHOOD_NATIVE_GAS,
  ROBINHOOD_USDG,
} from '@lifi/perps-sdk'
import { ActionType } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { LIGHTER_PROVIDER_KEY, LIGHTER_RH_PROVIDER_KEY } from './constants.js'
import { lighterDepositFlow } from './depositFlow.js'

describe('lighterDepositFlow', () => {
  it('swaps into venue USDC when the mainnet account exists', () => {
    expect(lighterDepositFlow(LIGHTER_PROVIDER_KEY, true)).toEqual({
      kind: 'lifiSwap',
      destination: LIGHTER_USDC,
    })
  })

  it('opens a mainnet account with an Ethereum USDC pipeline', () => {
    expect(lighterDepositFlow(LIGHTER_PROVIDER_KEY, false)).toEqual({
      kind: 'venueDepositPipeline',
      chainId: ETHEREUM_USDC.chainId,
      gasAsset: ETHEREUM_NATIVE_GAS,
      collateral: ETHEREUM_USDC,
      bridgeAction: ActionType.DEPOSIT,
      gasUnits: { approve: 55_546, deposit: 288_649 },
    })
  })

  it.each([
    ['exists', true],
    ['does not exist', false],
  ])('deposits Robinhood USDG through the venue when the account %s', (_, accountExists) => {
    expect(lighterDepositFlow(LIGHTER_RH_PROVIDER_KEY, accountExists)).toEqual({
      kind: 'venueDepositPipeline',
      chainId: ROBINHOOD_USDG.chainId,
      gasAsset: ROBINHOOD_NATIVE_GAS,
      collateral: ROBINHOOD_USDG,
      bridgeAction: ActionType.DEPOSIT,
      gasUnits: { approve: 58_356, deposit: 294_026 },
    })
  })
})
