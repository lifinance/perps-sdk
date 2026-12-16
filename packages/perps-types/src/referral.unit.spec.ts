import { describe, expect, it } from 'vitest'
import { acceptTermsTypeFields } from './acceptTerms.js'
import type {
  CreateReferralCodeParams,
  CreateReferralCodeTypedData,
  OnboardTypedData,
} from './referral.js'
import { createReferralCodeTypeFields, onboardTypeFields } from './referral.js'

const ADDRESS = '0x1111111111111111111111111111111111111111' as const

describe('onboardTypeFields', () => {
  it('binds the account and every mutable field in the signed order', () => {
    expect(onboardTypeFields).toEqual([
      { name: 'action', type: 'string' },
      { name: 'account', type: 'address' },
      { name: 'termsVersion', type: 'string' },
      { name: 'referralCode', type: 'string' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
    ])
  })

  it('names one field per OnboardMessage member', () => {
    const message: OnboardTypedData['message'] = {
      action: 'Accept LI.FI Perps Terms of Service v3',
      account: ADDRESS,
      termsVersion: 'v3',
      referralCode: 'ABC123',
      nonce: '1',
      deadline: 1_800_000_000_000,
    }

    expect(onboardTypeFields.map((field) => field.name)).toEqual(
      Object.keys(message)
    )
  })

  it('stays distinct from the AcceptTerms field list', () => {
    expect(acceptTermsTypeFields).toEqual([
      { name: 'action', type: 'string' },
      { name: 'acceptor', type: 'address' },
      { name: 'termsVersion', type: 'string' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
    ])
  })
})

describe('OnboardTypedData', () => {
  it('preserves the Onboard field order for a Terms-only signature', () => {
    const typedData: OnboardTypedData = {
      domain: { name: 'LIFI Perps', version: '1', chainId: 1 },
      primaryType: 'Onboard',
      types: { Onboard: onboardTypeFields },
      message: {
        action: 'Accept LI.FI Perps Terms of Service v3',
        account: ADDRESS,
        termsVersion: 'v3',
        referralCode: '',
        nonce: '7',
        deadline: 1_800_000_000_000,
      },
    }

    expect(Object.keys(typedData.message)).toEqual(
      onboardTypeFields.map((field) => field.name)
    )
  })
})

describe('createReferralCodeTypeFields', () => {
  it('binds the account and the reserved code in the signed order', () => {
    expect(createReferralCodeTypeFields).toEqual([
      { name: 'action', type: 'string' },
      { name: 'account', type: 'address' },
      { name: 'code', type: 'string' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
    ])
  })

  it('names one field per CreateReferralCodeMessage member', () => {
    const typedData: CreateReferralCodeTypedData = {
      domain: { name: 'LIFI Perps', version: '1', chainId: 1 },
      primaryType: 'CreateReferralCode',
      types: { CreateReferralCode: createReferralCodeTypeFields },
      message: {
        action: 'Create LI.FI Perps referral code ABC123',
        account: ADDRESS,
        code: 'ABC123',
        nonce: '3',
        deadline: 1_800_000_000_000,
      },
    }

    expect(createReferralCodeTypeFields.map((field) => field.name)).toEqual(
      Object.keys(typedData.message)
    )
  })
})

describe('CreateReferralCodeParams', () => {
  it('requires the code', () => {
    // @ts-expect-error — the backend does not generate a code
    const _params: CreateReferralCodeParams = {}
  })
})
