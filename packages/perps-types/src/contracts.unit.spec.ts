import { describe, expectTypeOf, it } from 'vitest'
import type {
  AccountConfig,
  AccountConfigValue,
  AccountResponse,
  ActivityItem,
  DepositActivity,
  Fee,
  FeeActivity,
  Fill,
  FillLiquidation,
  HyperliquidAccountConfig,
  InternalTransferActivity,
  InternalTransferBalance,
  LighterAccountConfig,
  LighterProviderKey,
  LiquidationActivity,
  MarketSettings,
  OndoAccountConfig,
  Order,
  OrderBase,
  OrdersResponse,
  RegularOrder,
  RewardActivity,
  TransferActivity,
  TriggerOrder,
  TwapOrder,
  WithdrawalActivity,
} from './account.js'
import type {
  ActionParamsMap,
  ActionResult,
  CancelTwapOrderParams,
  CreateActionRequest,
  EvmCall,
  ExecuteActionRequest,
  HmacActionStep,
  HmacSignedActionStep,
  PlaceOrderParams,
  PlaceTwapOrderParams,
  RevokeAgentParams,
  SessionActionStep,
  SiweActionStep,
  SiweSignedActionStep,
  UpdateLeverageParams,
  WithdrawalParams,
} from './action.js'
import type { Asset } from './asset.js'
import type { DecimalString } from './decimal.js'
import {
  type ActionRelay,
  ActionType,
  ActivityType,
  type DepositStatus,
  FillClassification,
  type LiquidationMethod,
  LiquidityRole,
  MarginMode,
  OrderSide,
  type OrderStatus,
  type OrderType,
  PerpsErrorCode,
  type PerpsSigner,
  UserActionStatus,
} from './enums.js'
import type { PerpsErrorBody } from './errors.js'
import type {
  FundingHistoryRange,
  FundingWindow,
  MarketFundingAverages,
} from './funding.js'
import type {
  ProviderFunding as ExportedProviderFunding,
  ProviderRuleSet as ExportedProviderRuleSet,
  VenueFeeSchedule as ExportedVenueFeeSchedule,
} from './index.js'
import type {
  BaseMarket,
  Market,
  MarketContext,
  MarketDisplay,
  OhlcvInterval,
  OhlcvResponse,
  ProviderMarketRef,
} from './market.js'
import type { MetaProvider } from './metaProvider.js'
import type { PortfolioHistoryRange } from './portfolioHistory.js'
import type { Address, ProviderId } from './primitives.js'
import type {
  Param,
  Provider,
  ProviderAction,
  ProviderCategory,
  ProviderFunding,
  ProviderRuleSet,
  SetupAction,
  SetupOption,
  TradeNotice,
  VenueFeeSchedule,
  VenueFeeScheduleTier,
} from './providers.js'
import type { TradeType } from './quote.js'

type Expect<T extends true> = T

type Equals<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2
    ? true
    : false

type _PlaceOrderKeys = Expect<
  Equals<
    keyof PlaceOrderParams,
    | 'market'
    | 'side'
    | 'type'
    | 'size'
    | 'price'
    | 'reduceOnly'
    | 'timeInForce'
    | 'expiresAt'
    | 'takeProfit'
    | 'stopLoss'
  >
>

type _UpdateLeverageKeys = Expect<
  Equals<
    keyof UpdateLeverageParams,
    'market' | 'leverage' | 'initialMarginFractionBps' | 'marginMode'
  >
>

type _MetaProviderIsSentinelLiteral = Expect<Equals<MetaProvider, 'meta'>>

type _SetupFieldShape = Expect<Equals<Provider['setup'], SetupAction[]>>

type _ActionsFieldShape = Expect<Equals<Provider['actions'], ProviderAction[]>>

type _SetupOptionsShape = Expect<
  Equals<SetupAction['options'], SetupOption[] | null>
>

type _SetupRevokeShape = Expect<
  Equals<SetupAction['revoke'], ActionType | null>
>

type _SetupOptionsAreRequired = Expect<
  Equals<
    Extract<RequiredKeys<SetupAction>, 'options' | 'revoke'>,
    'options' | 'revoke'
  >
>

type _ActionsCarryNoOptions = Expect<
  Equals<
    Extract<keyof Provider['actions'][number], 'options' | 'revoke' | 'kind'>,
    never
  >
>

type _SetupOptionBindsParams = Expect<
  Equals<
    SetupOption<ActionType.ACCOUNT_TYPE>['params'],
    ActionParamsMap[ActionType.ACCOUNT_TYPE]
  >
>

type _SetupOptionDescriptionShape = Expect<
  Equals<SetupOption['description'], string | undefined>
>

type _SetupOptionDescriptionIsOptional = Expect<
  Equals<Extract<RequiredKeys<SetupOption>, 'description'>, never>
>

type _SignerIsSingle = Expect<Equals<ProviderAction['signer'], PerpsSigner>>

type _RelayShape = Expect<Equals<ProviderAction['relay'], ActionRelay>>

type _NoOptionsField = Expect<Equals<Extract<keyof Provider, 'options'>, never>>

type _ProviderFundingKeys = Expect<
  Equals<keyof ProviderFunding, 'ratePeriodSeconds' | 'payoutCadenceSeconds'>
>

type _ProviderFundingRatePeriod = Expect<
  Equals<ProviderFunding['ratePeriodSeconds'], number>
>

type _ProviderFundingPayoutCadence = Expect<
  Equals<ProviderFunding['payoutCadenceSeconds'], number>
>

type _ProviderFundingExport = Expect<
  Equals<ExportedProviderFunding, ProviderFunding>
>

type _RulesShape = Expect<Equals<Provider['rules'], ProviderRuleSet | null>>

type _RulesIsRequired = Expect<
  Equals<Extract<RequiredKeys<Provider>, 'rules'>, 'rules'>
>

type _RuleSetExport = Expect<Equals<ExportedProviderRuleSet, ProviderRuleSet>>

type _VenueFeeScheduleExport = Expect<
  Equals<ExportedVenueFeeSchedule, VenueFeeSchedule>
>

type AllKeysRequired<T> = Equals<RequiredKeys<T>, keyof T>

type _RuleSetKeysRequired = Expect<
  Equals<
    RequiredKeys<ProviderRuleSet>,
    Exclude<keyof ProviderRuleSet, 'portfolio'>
  >
>

type _OrderRulesKeysRequired = Expect<
  AllKeysRequired<ProviderRuleSet['orders']>
>

type _TriggerRulesKeysRequired = Expect<
  AllKeysRequired<ProviderRuleSet['orders']['trigger']>
>

type _TwapRulesKeysRequired = Expect<
  AllKeysRequired<ProviderRuleSet['orders']['twap']>
>

type _MarginRulesKeysRequired = Expect<
  AllKeysRequired<ProviderRuleSet['margin']>
>

type _TransferRulesKeysRequired = Expect<
  AllKeysRequired<ProviderRuleSet['transfers']>
>

type _VenueFeeScheduleKeysRequired = Expect<AllKeysRequired<VenueFeeSchedule>>

type _VenueFeeScheduleTierKeysRequired = Expect<
  AllKeysRequired<VenueFeeScheduleTier>
>

type _MinOrderValueScopeShape = Expect<
  Equals<ProviderRuleSet['orders']['minOrderValueScope'], 'all' | 'resting'>
>

type _TriggerMarketSlippageShape = Expect<
  Equals<
    ProviderRuleSet['orders']['trigger']['marketSlippagePct'],
    {
      min: DecimalString
      max: DecimalString
      step: DecimalString
      default: DecimalString
    } | null
  >
>

type _TwapChildOrdersShape = Expect<
  Equals<
    ProviderRuleSet['orders']['twap']['childOrders'],
    { min: number; max: number } | null
  >
>

type _MarginModesShape = Expect<
  Equals<ProviderRuleSet['margin']['modes'], MarginMode[]>
>

type _BuilderFeeRateShape = Expect<
  Equals<
    ProviderRuleSet['fees']['builderFeeRate'],
    Record<TradeType, DecimalString | null>
  >
>

type _BuilderFeeSidesShape = Expect<
  Equals<
    Pick<ProviderRuleSet['fees'], 'builderFeeSides'>,
    { builderFeeSides?: Record<TradeType, OrderSide[]> }
  >
>

type _VenueFeeScheduleTierTakerShape = Expect<
  Equals<VenueFeeScheduleTier['taker'], Record<TradeType, DecimalString | null>>
>

type _TransferUsdRulesShape = Expect<
  Equals<
    ProviderRuleSet['transfers'][
      | 'minDepositUsd'
      | 'depositFeeUsd'
      | 'minWithdrawalUsd'
      | 'withdrawalFeeUsd'],
    DecimalString | null
  >
>

type _WithdrawableAssetIdsShape = Expect<
  Equals<ProviderRuleSet['transfers']['withdrawableAssetIds'], string[] | null>
>

type _RuleSetFundingShape = Expect<
  Equals<ProviderRuleSet['funding'], ProviderFunding>
>

type _RuleSetPortfolioShape = Expect<
  Equals<
    ProviderRuleSet['portfolio'],
    { historyRanges: PortfolioHistoryRange[] } | undefined
  >
>

type _MarketContextHasNoFundingCadence = Expect<
  Equals<
    Extract<keyof MarketContext, 'ratePeriodSeconds' | 'payoutCadenceSeconds'>,
    never
  >
>

type _MarketContextProviderShape = Expect<
  Equals<MarketContext['provider'], ProviderId>
>

type _MarketContextProviderIsRequired = Expect<
  Equals<Extract<RequiredKeys<MarketContext>, 'provider'>, 'provider'>
>

type RequiredKeys<T> = {
  [K in keyof T]-?: object extends Pick<T, K> ? never : K
}[keyof T]

type _SetupIsRequired = Expect<
  Equals<Extract<RequiredKeys<Provider>, 'setup'>, 'setup'>
>

type _SupportedIntervalsShape = Expect<
  Equals<Provider['supportedIntervals'], OhlcvInterval[]>
>

type _SupportedIntervalsIsRequired = Expect<
  Equals<
    Extract<RequiredKeys<Provider>, 'supportedIntervals'>,
    'supportedIntervals'
  >
>

type _FundingHistoryRangesShape = Expect<
  Equals<Provider['fundingHistoryRanges'], FundingHistoryRange[]>
>

type _FundingHistoryRangesIsRequired = Expect<
  Equals<
    Extract<RequiredKeys<Provider>, 'fundingHistoryRanges'>,
    'fundingHistoryRanges'
  >
>

type _ChainIdShape = Expect<Equals<Provider['chainId'], number | undefined>>

type _ChainIdIsOptional = Expect<
  Equals<Extract<RequiredKeys<Provider>, 'chainId'>, never>
>

type _ReferralCodeShape = Expect<
  Equals<Provider['referralCode'], string | undefined>
>

type _ReferralCodeIsOptional = Expect<
  Equals<Extract<RequiredKeys<Provider>, 'referralCode'>, never>
>

type _ShortNameShape = Expect<Equals<Provider['shortName'], string | undefined>>

type _ShortNameIsOptional = Expect<
  Equals<Extract<RequiredKeys<Provider>, 'shortName'>, never>
>

type _ProviderActionKeys = Expect<
  Equals<
    keyof ProviderAction,
    | 'type'
    | 'signer'
    | 'signingMethod'
    | 'relay'
    | 'title'
    | 'description'
    | 'params'
    | 'sequence'
    | 'gatesAccountReads'
    | 'docsUrl'
  >
>

type _GatesAccountReadsShape = Expect<
  Equals<ProviderAction['gatesAccountReads'], boolean | undefined>
>

type _GatesAccountReadsIsOptional = Expect<
  Equals<Extract<RequiredKeys<ProviderAction>, 'gatesAccountReads'>, never>
>

type _DocsUrlShape = Expect<
  Equals<ProviderAction['docsUrl'], string | undefined>
>

type _DocsUrlIsOptional = Expect<
  Equals<Extract<RequiredKeys<ProviderAction>, 'docsUrl'>, never>
>

type _ParamTypeIsString = Expect<
  Equals<Param['type'], 'string' | 'boolean' | 'number'>
>

type _TradeNoticeLevel = Expect<Equals<TradeNotice['level'], 'info' | 'warn'>>

type _TradeNoticeOptional = Expect<
  Equals<Extract<RequiredKeys<ProviderCategory>, 'tradeNotice'>, never>
>

type _CollateralLedgerDecimalsShape = Expect<
  Equals<ProviderCategory['collateralLedgerDecimals'], number | undefined>
>

type _CollateralLedgerDecimalsIsOptional = Expect<
  Equals<
    Extract<RequiredKeys<ProviderCategory>, 'collateralLedgerDecimals'>,
    never
  >
>

type _AccountConfigProviders = Expect<
  Equals<
    AccountConfig['provider'],
    'hyperliquid' | 'lighter' | 'lighter-rh' | 'ondo' | 'extended'
  >
>

type _NarrowHl = Expect<
  Equals<
    Extract<AccountConfig, { provider: 'hyperliquid' }>,
    HyperliquidAccountConfig
  >
>

type _NarrowLighter = Expect<
  Equals<
    Extract<AccountConfig, { provider: LighterProviderKey }>,
    LighterAccountConfig
  >
>

type _AccountResponseConfig = Expect<
  Equals<AccountResponse['config'], AccountConfig>
>

type _AccountConfigValueShape = Expect<
  Equals<AccountConfigValue['value'], string | number | boolean | null>
>

type _OhlcvResponseIntervalShape = Expect<
  Equals<OhlcvResponse['interval'], OhlcvInterval>
>

type _CreatePlaceOrderParams = Expect<
  Equals<
    Extract<CreateActionRequest, { action: ActionType.PLACE_ORDER }>['params'],
    PlaceOrderParams
  >
>

type _CreateWithdrawalParams = Expect<
  Equals<
    Extract<CreateActionRequest, { action: ActionType.WITHDRAWAL }>['params'],
    WithdrawalParams
  >
>

type _CreateTransferParams = Expect<
  Equals<
    Extract<CreateActionRequest, { action: ActionType.TRANSFER }>['params'],
    Record<string, never>
  >
>

type _CreateApproveBuilderFeeParams = Expect<
  Equals<
    Extract<
      CreateActionRequest,
      { action: ActionType.APPROVE_BUILDER_FEE }
    >['params'],
    Record<string, never>
  >
>

type _CreateApproveIntegratorParams = Expect<
  Equals<
    Extract<
      CreateActionRequest,
      { action: ActionType.APPROVE_INTEGRATOR }
    >['params'],
    Record<string, never>
  >
>

type _CreateSetReferralParams = Expect<
  Equals<
    Extract<CreateActionRequest, { action: ActionType.SET_REFERRAL }>['params'],
    Record<string, never>
  >
>

type _CreateSiweLoginParams = Expect<
  Equals<
    Extract<CreateActionRequest, { action: ActionType.SIWE_LOGIN }>['params'],
    Record<string, never>
  >
>

type _SignerAddressOptional = Expect<
  Equals<
    Extract<
      CreateActionRequest,
      { action: ActionType.PLACE_ORDER }
    >['signerAddress'],
    Address | undefined
  >
>

type _CreateActionFieldNarrows = Expect<
  Equals<
    Extract<CreateActionRequest, { action: ActionType.PLACE_ORDER }>['action'],
    ActionType.PLACE_ORDER
  >
>

type _ExecuteActionFieldNarrows = Expect<
  Equals<
    Extract<ExecuteActionRequest, { action: ActionType.WITHDRAWAL }>['action'],
    ActionType.WITHDRAWAL
  >
>

type _PlaceTwapParams = Expect<
  Equals<ActionParamsMap[ActionType.PLACE_TWAP_ORDER], PlaceTwapOrderParams>
>

type _CancelTwapParams = Expect<
  Equals<ActionParamsMap[ActionType.CANCEL_TWAP_ORDER], CancelTwapOrderParams>
>

type _ActionTypeCoveredByParamsMap = Expect<
  ActionType extends keyof ActionParamsMap ? true : false
>

type _CreatePlaceTwapParams = Expect<
  Equals<
    Extract<
      CreateActionRequest,
      { action: ActionType.PLACE_TWAP_ORDER }
    >['params'],
    PlaceTwapOrderParams
  >
>

type _CreateCancelTwapParams = Expect<
  Equals<
    Extract<
      CreateActionRequest,
      { action: ActionType.CANCEL_TWAP_ORDER }
    >['params'],
    CancelTwapOrderParams
  >
>

type _CreateTwapActionFieldNarrows = Expect<
  Equals<
    Extract<
      CreateActionRequest,
      { action: ActionType.PLACE_TWAP_ORDER }
    >['action'],
    ActionType.PLACE_TWAP_ORDER
  >
>

type _ExecuteTwapActionFieldNarrows = Expect<
  Equals<
    Extract<
      ExecuteActionRequest,
      { action: ActionType.CANCEL_TWAP_ORDER }
    >['action'],
    ActionType.CANCEL_TWAP_ORDER
  >
>

type TwapRequiredKeys<T> = {
  [K in keyof T]-?: Record<string, never> extends Pick<T, K> ? never : K
}[keyof T]

type _PlaceTwapRequiredCore = Expect<
  Equals<
    TwapRequiredKeys<PlaceTwapOrderParams>,
    'market' | 'side' | 'size' | 'durationSeconds'
  >
>

type _PlaceTwapExtrasOptional = Expect<
  Equals<
    Extract<
      TwapRequiredKeys<PlaceTwapOrderParams>,
      'reduceOnly' | 'randomize' | 'frequencySeconds' | 'minPrice' | 'maxPrice'
    >,
    never
  >
>

type _CancelTwapKeys = Expect<
  Equals<keyof CancelTwapOrderParams, 'market' | 'twapId'>
>

type _CancelTwapIdIsString = Expect<
  Equals<CancelTwapOrderParams['twapId'], string>
>

type _OrderTypeReadsTwap = Expect<
  Equals<Extract<Order['type'], OrderType.TWAP>, OrderType.TWAP>
>

type _PlaceOrderTypeExcludesTwap = Expect<
  Equals<Extract<PlaceOrderParams['type'], OrderType.TWAP>, never>
>

type _TwapOrderKeys = Expect<
  Equals<
    keyof TwapOrder,
    keyof OrderBase | 'type' | 'startedAt' | 'durationSeconds'
  >
>

type _TwapOrderStatusField = Expect<Equals<TwapOrder['status'], OrderStatus>>

type _TwapOrderAveragePriceOptional = Expect<
  Equals<Extract<TwapRequiredKeys<TwapOrder>, 'averagePrice'>, never>
>

export type _TypeAssertions = [
  _PlaceOrderKeys,
  _UpdateLeverageKeys,
  _MetaProviderIsSentinelLiteral,
  _SetupFieldShape,
  _ActionsFieldShape,
  _SetupOptionsShape,
  _SetupRevokeShape,
  _SetupOptionsAreRequired,
  _ActionsCarryNoOptions,
  _SetupOptionBindsParams,
  _SetupOptionDescriptionShape,
  _SetupOptionDescriptionIsOptional,
  _SignerIsSingle,
  _RelayShape,
  _NoOptionsField,
  _ProviderFundingKeys,
  _ProviderFundingRatePeriod,
  _ProviderFundingPayoutCadence,
  _ProviderFundingExport,
  _RulesShape,
  _RulesIsRequired,
  _RuleSetExport,
  _VenueFeeScheduleExport,
  _RuleSetKeysRequired,
  _OrderRulesKeysRequired,
  _TriggerRulesKeysRequired,
  _TwapRulesKeysRequired,
  _MarginRulesKeysRequired,
  _TransferRulesKeysRequired,
  _VenueFeeScheduleKeysRequired,
  _VenueFeeScheduleTierKeysRequired,
  _MinOrderValueScopeShape,
  _TriggerMarketSlippageShape,
  _TwapChildOrdersShape,
  _MarginModesShape,
  _BuilderFeeRateShape,
  _BuilderFeeSidesShape,
  _VenueFeeScheduleTierTakerShape,
  _TransferUsdRulesShape,
  _WithdrawableAssetIdsShape,
  _RuleSetFundingShape,
  _RuleSetPortfolioShape,
  _MarketContextHasNoFundingCadence,
  _MarketContextProviderShape,
  _MarketContextProviderIsRequired,
  _SetupIsRequired,
  _SupportedIntervalsShape,
  _SupportedIntervalsIsRequired,
  _FundingHistoryRangesShape,
  _FundingHistoryRangesIsRequired,
  _ChainIdShape,
  _ChainIdIsOptional,
  _ReferralCodeShape,
  _ReferralCodeIsOptional,
  _ShortNameShape,
  _ShortNameIsOptional,
  _ProviderActionKeys,
  _GatesAccountReadsShape,
  _GatesAccountReadsIsOptional,
  _DocsUrlShape,
  _DocsUrlIsOptional,
  _ParamTypeIsString,
  _TradeNoticeLevel,
  _TradeNoticeOptional,
  _CollateralLedgerDecimalsShape,
  _CollateralLedgerDecimalsIsOptional,
  _AccountConfigProviders,
  _NarrowHl,
  _NarrowLighter,
  _AccountResponseConfig,
  _AccountConfigValueShape,
  _OhlcvResponseIntervalShape,
  _CreatePlaceOrderParams,
  _CreateWithdrawalParams,
  _CreateTransferParams,
  _CreateApproveBuilderFeeParams,
  _CreateApproveIntegratorParams,
  _CreateSetReferralParams,
  _CreateSiweLoginParams,
  _SignerAddressOptional,
  _CreateActionFieldNarrows,
  _ExecuteActionFieldNarrows,
  _PlaceTwapParams,
  _CancelTwapParams,
  _ActionTypeCoveredByParamsMap,
  _CreatePlaceTwapParams,
  _CreateCancelTwapParams,
  _CreateTwapActionFieldNarrows,
  _ExecuteTwapActionFieldNarrows,
  _PlaceTwapRequiredCore,
  _PlaceTwapExtrasOptional,
  _CancelTwapKeys,
  _CancelTwapIdIsString,
  _OrderTypeReadsTwap,
  _PlaceOrderTypeExcludesTwap,
  _TwapOrderKeys,
  _TwapOrderStatusField,
  _TwapOrderAveragePriceOptional,
]

it('rejects mismatched action parameters and unknown actions', () => {
  const SOME_ADDRESS: Address = '0x0000000000000000000000000000000000000001'
  const DESTINATION: Address = '0x0000000000000000000000000000000000000002'
  const placeOrderParams: PlaceOrderParams = {
    market: { marketId: 'BTC', categoryId: 'hyperliquid' },
    side: OrderSide.BUY,
    size: '0.1',
  }
  const withdrawalParams: WithdrawalParams = {
    destination: DESTINATION,
    amount: '100',
  }

  // @ts-expect-error params shape must match action literal
  const _badPlaceOrderWithWithdrawalParams: CreateActionRequest = {
    provider: 'hyperliquid',
    address: SOME_ADDRESS,
    action: ActionType.PLACE_ORDER,
    params: withdrawalParams,
  }

  // @ts-expect-error params shape must match action literal
  const _badWithdrawalWithPlaceOrderParams: CreateActionRequest = {
    provider: 'hyperliquid',
    address: SOME_ADDRESS,
    action: ActionType.WITHDRAWAL,
    params: placeOrderParams,
  }

  // @ts-expect-error TRANSFER params must be empty
  const _badTransferWithPlaceOrderParams: CreateActionRequest = {
    provider: 'hyperliquid',
    address: SOME_ADDRESS,
    action: ActionType.TRANSFER,
    params: placeOrderParams,
  }

  const _badExecuteActionLiteral: ExecuteActionRequest = {
    provider: 'hyperliquid',
    address: SOME_ADDRESS,
    // @ts-expect-error 'not-a-real-action' is not assignable to ActionType
    action: 'not-a-real-action',
    actions: [],
  }
})

describe('action', () => {
  const call: EvmCall = {
    chainId: 42161,
    to: '0x2222222222222222222222222222222222222222',
    functionName: 'approve',
    args: ['0x3333333333333333333333333333333333333333', 100n],
    abi: ['function approve(address spender, uint256 amount) returns (bool)'],
  }

  const placeOrder: HmacActionStep = {
    action: ActionType.PLACE_ORDER,
    request: {
      method: 'POST',
      path: '/v1/perps/orders',
      body: '{"symbol":"AAPL-USD.P","side":"buy","qty":"1"}',
    },
  }

  const challenge: SiweActionStep = {
    action: ActionType.SIWE_LOGIN,
    siwe: {
      challengeId: 'chal-1',
      message:
        'api.ondoperps.xyz wants you to sign in with your Ethereum account:',
    },
  }

  it('rejects the address and name the backend strips', () => {
    // @ts-expect-error — the backend revoke action accepts no params
    const _params: RevokeAgentParams = { name: 'third-party-terminal' }
  })

  it('rejects assetId and route fields', () => {
    const _params: WithdrawalParams = {
      destination: '0x1234567890123456789012345678901234567890',
      amount: '10',
      // @ts-expect-error — WithdrawalParams has no assetId
      assetId: '3',
    }
  })

  it('has no `refused` or `success` field', () => {
    const base = {
      action: ActionType.PLACE_ORDER,
      status: UserActionStatus.Failed,
      error: 'order rejected',
    }
    // @ts-expect-error — `status` replaces `success`
    const _withSuccess: ActionResult = { ...base, success: false }
    // @ts-expect-error — a failed result is always a refusal, so it has no `refused`
    const _withRefused: ActionResult = { ...base, refused: true }
  })

  it('does not carry a `step` field — the backend-emitted key is not part of the contract', () => {
    const withStep: EvmCall = {
      ...call,
      // @ts-expect-error — `step` is not part of EvmCall
      step: 1,
    }
    // @ts-expect-error — `step` is not a readable property of EvmCall
    withStep.step
  })

  it('restricts method to the four HTTP verbs', () => {
    const _bad: HmacActionStep = {
      action: ActionType.PLACE_ORDER,
      // @ts-expect-error method must be 'GET' | 'POST' | 'PUT' | 'DELETE'
      request: { method: 'PATCH', path: '/v1/perps/orders' },
    }
  })

  it('requires the hmac field on the signed variant', () => {
    // @ts-expect-error hmac is required on HmacSignedActionStep
    const _missingHmac: HmacSignedActionStep = {
      action: ActionType.PLACE_ORDER,
      request: placeOrder.request,
    }
  })

  it('carries no request material — the SDK authors the venue call itself', () => {
    const _withRequest: SessionActionStep = {
      action: ActionType.ACCEPT_PROVIDER_TERMS,
      // @ts-expect-error — session is an empty marker, never a request payload
      session: { path: '/v1/agreement' },
    }
  })

  it('requires the signature on the signed variant', () => {
    // @ts-expect-error signature is required on SiweSignedActionStep
    const _missingSignature: SiweSignedActionStep = {
      action: ActionType.SIWE_LOGIN,
      siwe: challenge.siwe,
    }
  })
})

describe('funding', () => {
  it('types rate as a decimal-string rate for each window that has one', () => {
    expectTypeOf<MarketFundingAverages['rate']>().toEqualTypeOf<
      Partial<Record<FundingWindow, DecimalString>>
    >()
  })
})

describe('market', () => {
  it('types midPrice as an optional decimal string', () => {
    expectTypeOf<Pick<MarketContext, 'midPrice'>>().toEqualTypeOf<{
      midPrice?: DecimalString
    }>()
  })

  it('types neverAliases as an optional list of provider market references', () => {
    expectTypeOf<Pick<BaseMarket, 'neverAliases'>>().toEqualTypeOf<{
      neverAliases?: ProviderMarketRef[]
    }>()
    expectTypeOf<ProviderMarketRef>().toEqualTypeOf<{
      providerId: string
      marketId: string
    }>()
  })

  it('types isRfq as an optional boolean on perps and spot markets', () => {
    expectTypeOf<Pick<Market, 'isRfq'>>().toEqualTypeOf<{ isRfq?: boolean }>()
  })

  it('carries the order-value minimums on perps and spot markets', () => {
    expectTypeOf<
      Pick<Market, 'minOrderValueUsd' | 'minReduceOrderValueUsd'>
    >().toEqualTypeOf<{
      minOrderValueUsd?: DecimalString
      minReduceOrderValueUsd?: DecimalString
    }>()
  })
})

describe('errors', () => {
  it('carries no setup payload beyond the classification code', () => {
    const _body: PerpsErrorBody = {
      code: PerpsErrorCode.SetupRequired,
      message: 'Complete the provider setup before trading.',
      // @ts-expect-error — setup details are not part of the error body
      setupSteps: ['registerApiKey'],
    }
  })
})

describe('account', () => {
  const USDC_ASSET: Asset = {
    providerId: 'hyperliquid',
    id: '0',
    displaySymbol: 'USDC',
    logoURI: 'usdc.svg',
  }

  const liquidatedMarket = (providerId: string): MarketDisplay => ({
    providerId,
    id: 'ETH',
    categoryId: 'perps',
    baseAsset: { providerId, id: 'ETH', displaySymbol: 'ETH', logoURI: '' },
    quoteAsset: { providerId, id: 'USDC', displaySymbol: 'USDC', logoURI: '' },
  })

  const BASE_FILL: Fill = {
    id: 'fill-1',
    orderId: 'order-1',
    market: liquidatedMarket('hyperliquid'),
    side: OrderSide.BUY,
    size: '1',
    price: '2000',
    liquidity: LiquidityRole.TAKER,
    classification: FillClassification.OPENED_LONG,
    createdAt: '2026-05-07T12:00:00.000Z',
  }

  it('requires registry identity on every ledger activity', () => {
    expectTypeOf<TransferActivity['asset']>().toEqualTypeOf<Asset>()
    expectTypeOf<DepositActivity['asset']>().toEqualTypeOf<Asset>()
    expectTypeOf<WithdrawalActivity['asset']>().toEqualTypeOf<Asset>()
  })

  it('rejects misshaped TRANSFER fixtures (compile-time check via @ts-expect-error)', () => {
    const _badDirection: TransferActivity = {
      id: 't',
      provider: 'lighter',
      timestamp: '2026-05-07T12:04:00.000Z',
      type: ActivityType.TRANSFER,
      // @ts-expect-error direction must be 'IN' | 'OUT'
      direction: 'INBOUND',
      counterpartyAccountIndex: 1,
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '1',
    }
    // @ts-expect-error at least one of counterpartyAccountIndex / counterpartyAddress is required
    const _missingCounterparty: TransferActivity = {
      id: 't',
      provider: 'lighter',
      timestamp: '2026-05-07T12:05:00.000Z',
      type: ActivityType.TRANSFER,
      direction: 'IN',
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '1',
    }
    const _wrongType: TransferActivity = {
      id: 't',
      provider: 'lighter',
      timestamp: '2026-05-07T12:06:00.000Z',
      // @ts-expect-error type must be ActivityType.TRANSFER
      type: ActivityType.DEPOSIT,
      direction: 'IN',
      counterpartyAccountIndex: 1,
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '1',
    }
    const _numericAmount: TransferActivity = {
      id: 't',
      provider: 'lighter',
      timestamp: '2026-05-07T12:07:00.000Z',
      type: ActivityType.TRANSFER,
      direction: 'IN',
      counterpartyAccountIndex: 1,
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      // @ts-expect-error amount must be a string
      amount: 1,
    }
  })

  it('accepts the funding transaction and the venue status', () => {
    expectTypeOf<DepositActivity['txHash']>().toEqualTypeOf<
      string | undefined
    >()
    expectTypeOf<DepositActivity['status']>().toEqualTypeOf<
      DepositStatus | undefined
    >()
  })

  it('requires termsAccepted and apiKeyRegistered on every fixture', () => {
    // @ts-expect-error termsAccepted and apiKeyRegistered are required
    const _missing: OndoAccountConfig = {
      provider: 'ondo',
      loggedIn: false,
      referralSet: false,
      depositAddress: null,
    }
  })

  it('types referralRebateRate as an optional number', () => {
    expectTypeOf<
      Pick<OndoAccountConfig, 'referralRebateRate'>
    >().toEqualTypeOf<{ referralRebateRate?: number }>()
  })

  it('rejects credential material on the config object', () => {
    const _withToken: OndoAccountConfig = {
      provider: 'ondo',
      loggedIn: true,
      termsAccepted: true,
      apiKeyRegistered: false,
      referralSet: false,
      depositAddress: null,
      pooledCollateral: false,
      // @ts-expect-error the JWT itself never appears in AccountConfig
      authToken: 'eyJhbGciOiJIUzI1NiJ9',
    }
  })

  it('rejects misshaped liquidation fixtures', () => {
    const _numericLeverageType: LiquidationActivity = {
      id: 'liquidation-3',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:02:00.000Z',
      type: ActivityType.LIQUIDATION,
      liquidatedNotionalPosition: '1000',
      accountValue: '500',
      // @ts-expect-error leverageType must be a string
      leverageType: 1,
      liquidatedPositions: [{ market: liquidatedMarket('hyperliquid') }],
    }
    // @ts-expect-error liquidatedPositions is required
    const _missingPositions: LiquidationActivity = {
      id: 'liquidation-4',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:03:00.000Z',
      type: ActivityType.LIQUIDATION,
      liquidatedNotionalPosition: '1000',
      accountValue: '500',
    }
  })

  it('rejects an empty liquidatedPositions array', () => {
    const _emptyPositions: LiquidationActivity = {
      id: 'liquidation-5',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:04:00.000Z',
      type: ActivityType.LIQUIDATION,
      // @ts-expect-error liquidatedPositions must hold at least one entry
      liquidatedPositions: [],
    }
  })

  it('rejects a numeric leverage', () => {
    const _fill: Fill = {
      ...BASE_FILL,
      // @ts-expect-error leverage is a decimal string, not a number
      leverage: 10,
    }
  })

  it('rejects a bare fee amount and a fee that names no asset', () => {
    const _bareAmount: WithdrawalActivity = {
      id: 'withdrawal-2',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:01:00.000Z',
      type: ActivityType.WITHDRAWAL,
      asset: USDC_ASSET,
      amount: '10',
      // @ts-expect-error a fee must name the asset it is denominated in
      fee: '0.1',
    }
    const _missingAsset: WithdrawalActivity = {
      id: 'withdrawal-3',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:02:00.000Z',
      type: ActivityType.WITHDRAWAL,
      asset: USDC_ASSET,
      amount: '10',
      // @ts-expect-error asset is required on a fee
      fee: { amount: '0.1' },
    }
  })

  it('rejects a bare fill fee amount', () => {
    const _fill: Fill = {
      ...BASE_FILL,
      // @ts-expect-error a fill fee must name the asset it is denominated in
      fee: '0.05',
    }
  })

  it('rejects a transfer fee list of bare amounts', () => {
    const _item: TransferActivity = {
      id: 'transfer-fee-2',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:04:00.000Z',
      type: ActivityType.TRANSFER,
      direction: 'OUT',
      counterpartyAddress: '0xabc',
      asset: {
        providerId: 'hyperliquid',
        id: '0',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '10',
      // @ts-expect-error every transfer fee must name its asset
      fees: ['1.0'],
    }
  })

  it('routes genuine and internal transfers with exhaustive narrowing', () => {
    const _route = (item: ActivityItem): string => {
      switch (item.type) {
        case ActivityType.DEPOSIT:
          return `deposit:${item.amount}`
        case ActivityType.WITHDRAWAL:
          return `withdrawal:${item.amount}:${item.fee?.amount}:${item.fee?.asset}`
        case ActivityType.LIQUIDATION:
          return `liquidation:${item.accountValue}`
        case ActivityType.FUNDING:
          return `funding:${item.fundingRate}`
        case ActivityType.TRANSFER:
          return `transfer:${item.direction}:${item.counterpartyAccountIndex}:${item.amount}`
        case ActivityType.FEE:
          return `fee:${item.asset.id}:${item.amount}`
        case ActivityType.REWARD:
          return `reward:${item.asset.id}:${item.amount}`
        case ActivityType.INTERNAL_TRANSFER:
          return `internal:${item.sourceBalance}:${item.destinationBalance}:${item.amount}`
        default: {
          const _exhaustive: never = item
          return _exhaustive
        }
      }
    }
    expectTypeOf<InternalTransferBalance>().toEqualTypeOf<
      'spot' | 'perps' | 'staking' | 'borrowLend'
    >()
    expectTypeOf<
      Extract<ActivityItem, { type: ActivityType.INTERNAL_TRANSFER }>
    >().toEqualTypeOf<InternalTransferActivity>()
    expectTypeOf<
      Extract<ActivityItem, { type: ActivityType.FEE }>
    >().toEqualTypeOf<FeeActivity>()
    expectTypeOf<
      Extract<ActivityItem, { type: ActivityType.REWARD }>
    >().toEqualTypeOf<RewardActivity>()
  })

  it('lets callers distinguish market defaults without requiring providers to report them', () => {
    expectTypeOf<Pick<MarketSettings, 'isDefault'>>().toEqualTypeOf<{
      isDefault?: boolean
    }>()
  })

  it('requires margin mode and leverage as a complete pair', () => {
    const _complete: MarketSettings = {
      marginMode: MarginMode.ISOLATED,
      leverage: '2.5',
    }
    // @ts-expect-error a mode without leverage is not a complete setting
    const _missingLeverage: MarketSettings = {
      marginMode: MarginMode.CROSS,
    }
    // @ts-expect-error leverage without a mode is not a complete setting
    const _missingMode: MarketSettings = { leverage: '3' }
  })

  it('narrows the sole type discriminator to the matching order family', () => {
    expectTypeOf<
      Extract<Order, { type: RegularOrder['type'] }>
    >().toEqualTypeOf<RegularOrder>()
    expectTypeOf<
      Extract<Order, { type: TriggerOrder['type'] }>
    >().toEqualTypeOf<TriggerOrder>()
    expectTypeOf<
      Extract<Order, { type: OrderType.TWAP }>
    >().toEqualTypeOf<TwapOrder>()
    expectTypeOf<Order['status']>().toEqualTypeOf<OrderStatus>()
    expectTypeOf<OrdersResponse['orders']>().toEqualTypeOf<Order[]>()
  })

  it('keeps the complete shared lifecycle and identity fields', () => {
    expectTypeOf<keyof OrderBase>().toEqualTypeOf<
      | 'orderId'
      | 'clientOrderId'
      | 'market'
      | 'side'
      | 'status'
      | 'statusReason'
      | 'originalSize'
      | 'remainingSize'
      | 'filledSize'
      | 'averagePrice'
      | 'reduceOnly'
      | 'parentOrderId'
      | 'explorerLink'
      | 'createdAt'
      | 'updatedAt'
    >()
  })

  it('allows the fee rebate to remain absent', () => {
    expectTypeOf<Fee['rebate']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<{ amount: string; asset: string }>().toExtend<Fee>()
  })

  it('marks only a regular order as a venue liquidation', () => {
    expectTypeOf<RegularOrder['isLiquidation']>().toEqualTypeOf<
      true | undefined
    >()
    expectTypeOf<TriggerOrder>().not.toHaveProperty('isLiquidation')
    expectTypeOf<TwapOrder>().not.toHaveProperty('isLiquidation')
  })

  it('types the method as LiquidationMethod and the mark price as a decimal string', () => {
    expectTypeOf<FillLiquidation['method']>().toEqualTypeOf<
      LiquidationMethod | undefined
    >()
    expectTypeOf<FillLiquidation['markPrice']>().toEqualTypeOf<
      string | undefined
    >()
  })
})
