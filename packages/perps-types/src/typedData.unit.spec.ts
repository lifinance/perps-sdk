import { describe, expect, it } from 'vitest'
import {
  type AcceptTermsParams,
  type AcceptTermsTypedData,
  acceptTermsTypeFields,
} from './acceptTerms.js'
import type { ActionParamsMap, CreateActionRequest } from './action.js'
import { ActionType } from './enums.js'
import { META_PROVIDER } from './metaProvider.js'
import type { Address } from './primitives.js'
import {
  type CreateReferralCodeParams,
  type CreateReferralCodeTypedData,
  createReferralCodeTypeFields,
  type OnboardTypedData,
  onboardTypeFields,
} from './referral.js'

const ACCEPTOR: Address = '0x0000000000000000000000000000000000000007'

const acceptTermsParams: AcceptTermsParams = {
  termsVersion: '3',
}

const acceptTermsTypedData: AcceptTermsTypedData = {
  domain: { name: 'LIFI Perps', version: '1', chainId: 1 },
  types: { AcceptTerms: acceptTermsTypeFields },
  primaryType: 'AcceptTerms',
  message: {
    action: 'Accept LI.FI Perps Terms of Service v3',
    acceptor: ACCEPTOR,
    termsVersion: '3',
    nonce: '9',
    deadline: 1_900_000_000_000,
  },
}

// Terms acceptance rides the generic create path with the `meta` sentinel in
// `provider`; the accepted version lives in `params.termsVersion`.
const acceptTermsCreate: CreateActionRequest = {
  provider: META_PROVIDER,
  address: ACCEPTOR,
  action: ActionType.META_ACCEPT_TERMS,
  params: acceptTermsParams,
}

type Expect<T extends true> = T

type Equals<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2
    ? true
    : false

// META_ACCEPT_TERMS resolves to AcceptTermsParams on the params map.
type _MetaAcceptTermsParams = Expect<
  Equals<ActionParamsMap[ActionType.META_ACCEPT_TERMS], AcceptTermsParams>
>

// Narrowing the create request on META_ACCEPT_TERMS yields AcceptTermsParams.
type _CreateMetaAcceptTermsParams = Expect<
  Equals<
    Extract<
      CreateActionRequest,
      { action: ActionType.META_ACCEPT_TERMS }
    >['params'],
    AcceptTermsParams
  >
>

export const _fixtures = {
  acceptTermsParams,
  acceptTermsTypedData,
  acceptTermsCreate,
}

export type _TypeAssertions = [
  _MetaAcceptTermsParams,
  _CreateMetaAcceptTermsParams,
]

describe('AcceptTerms EIP-712 typed data', () => {
  it('declares the AcceptTerms field list in signing order', () => {
    expect(acceptTermsTypedData.types.AcceptTerms).toEqual([
      { name: 'action', type: 'string' },
      { name: 'acceptor', type: 'address' },
      { name: 'termsVersion', type: 'string' },
      { name: 'nonce', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
    ])
  })

  // The encoded type string is the type-hash preimage. Any rename, reorder, or
  // Solidity-type change alters the digest and invalidates issued signatures.
  it('pins the EIP-712 encoded type string', () => {
    const members = acceptTermsTypeFields
      .map((field) => `${field.type} ${field.name}`)
      .join(',')

    expect(`AcceptTerms(${members})`).toBe(
      'AcceptTerms(string action,address acceptor,string termsVersion,uint256 nonce,uint256 deadline)'
    )
  })

  it('names one field per AcceptTermsMessage member, in declaration order', () => {
    expect(acceptTermsTypeFields.map((field) => field.name)).toEqual(
      Object.keys(acceptTermsTypedData.message)
    )
  })
})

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
