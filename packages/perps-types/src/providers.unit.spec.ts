import { describe, expect, it } from 'vitest'
import type {
  AccountConfig,
  AccountConfigSetting,
  AccountConfigValue,
  AccountResponse,
  HyperliquidAccountConfig,
  LighterAccountConfig,
  LighterProviderKey,
} from './account.js'
import type { ActionParamsMap } from './action.js'
import type { Asset } from './asset.js'
import { DECIMAL_PATTERN, type DecimalString } from './decimal.js'
import {
  ActionRelay,
  ActionType,
  MarginMode,
  type OrderSide,
  PerpsSigner,
  SigningMethod,
} from './enums.js'
import type { FundingHistoryRange } from './funding.js'
import type {
  ProviderFunding as ExportedProviderFunding,
  ProviderRuleSet as ExportedProviderRuleSet,
  VenueFeeSchedule as ExportedVenueFeeSchedule,
} from './index.js'
import type { MarketContext, OhlcvInterval } from './market.js'
import type { PortfolioHistoryRange } from './portfolioHistory.js'
import type { ProviderId } from './primitives.js'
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

const hourlyProviderFunding: ProviderFunding = {
  ratePeriodSeconds: 60 * 60,
  payoutCadenceSeconds: 60 * 60,
}

const hyperliquidRules: ProviderRuleSet = {
  orders: {
    minOrderValueScope: 'all',
    reduceOnlyLimitIsIoc: false,
    trigger: {
      modifyChangesType: true,
      positionTpSlIsOneOrder: false,
      marketSlippagePct: null,
    },
    twap: { childOrders: null },
  },
  margin: {
    modes: [MarginMode.CROSS, MarginMode.ISOLATED],
    leveragePrecision: 0,
  },
  fees: {
    builderFeeRate: { perps: '0.0002', spot: '0.0005' },
    schedule: {
      baseMaker: '0.00015',
      tiers: [
        {
          id: '0',
          label: 'Tier 0',
          threshold: '<$5M',
          note: null,
          endsAt: null,
          taker: { perps: '0.00045', spot: '0.0007' },
        },
        {
          id: '1',
          label: 'Tier 1',
          threshold: '>$5M',
          note: null,
          endsAt: null,
          taker: { perps: '0.0004', spot: '0.0006' },
        },
      ],
      footnote: 'Tier set by your 14-day weighted volume.',
    },
  },
  transfers: {
    minDepositUsd: '5',
    depositFeeUsd: null,
    minWithdrawalUsd: null,
    withdrawalFeeUsd: '1',
    withdrawableAssetIds: ['0'],
  },
  funding: hourlyProviderFunding,
  portfolio: { historyRanges: ['24h', '7d', '30d', 'all'] },
}

const lighterRules: ProviderRuleSet = {
  orders: {
    minOrderValueScope: 'resting',
    reduceOnlyLimitIsIoc: false,
    trigger: {
      modifyChangesType: false,
      positionTpSlIsOneOrder: false,
      marketSlippagePct: { min: '1', max: '10', step: '0.01', default: '1' },
    },
    twap: { childOrders: null },
  },
  margin: {
    modes: [MarginMode.CROSS, MarginMode.ISOLATED],
    leveragePrecision: 2,
  },
  fees: {
    builderFeeRate: { perps: '0.0001', spot: null },
    schedule: {
      baseMaker: '0',
      tiers: [
        {
          id: 'base',
          label: 'Base',
          threshold: null,
          note: null,
          endsAt: null,
          taker: { perps: '0', spot: '0' },
        },
        {
          id: 'premium',
          label: 'Premium',
          threshold: null,
          note: null,
          endsAt: null,
          taker: { perps: '0.00028', spot: null },
        },
      ],
      footnote: null,
    },
  },
  transfers: {
    minDepositUsd: '5',
    depositFeeUsd: '0',
    minWithdrawalUsd: '5',
    withdrawalFeeUsd: '1',
    withdrawableAssetIds: null,
  },
  funding: hourlyProviderFunding,
  portfolio: { historyRanges: ['24h', '7d', '30d', 'all'] },
}

// A venue with no optional rule: every nullable rule is `null`.
const ruleSetWithoutOptionalRules: ProviderRuleSet = {
  orders: {
    minOrderValueScope: 'all',
    reduceOnlyLimitIsIoc: false,
    trigger: {
      modifyChangesType: false,
      positionTpSlIsOneOrder: false,
      marketSlippagePct: null,
    },
    twap: { childOrders: null },
  },
  margin: { modes: [MarginMode.CROSS], leveragePrecision: 0 },
  fees: {
    builderFeeRate: { perps: null, spot: null },
    schedule: { baseMaker: '0', tiers: [], footnote: null },
  },
  transfers: {
    minDepositUsd: null,
    depositFeeUsd: null,
    minWithdrawalUsd: null,
    withdrawalFeeUsd: null,
    withdrawableAssetIds: null,
  },
  funding: hourlyProviderFunding,
}

const usdcAsset: Asset = {
  providerId: 'hyperliquid',
  id: 'USDC',
  displaySymbol: 'USDC',
  logoURI: 'https://example.invalid/usdc.svg',
}

// ---------------------------------------------------------------------------
// Provider setup fixtures
// ---------------------------------------------------------------------------

// Hyperliquid: APPROVE_AGENT is a mandatory setup descriptor with no params —
// the widget renders a single sign-and-submit button.
const approveAgentSetup: SetupAction = {
  type: ActionType.APPROVE_AGENT,
  title: 'Approve agent wallet',
  description:
    'Lets the LI.FI session signer place orders on your behalf without further wallet prompts.',
  signer: PerpsSigner.USER,
  signingMethod: SigningMethod.EIP712,
  relay: ActionRelay.API,
  params: [],
  options: null,
  revoke: null,
}

const approveBuilderFeeSetup: SetupAction = {
  type: ActionType.APPROVE_BUILDER_FEE,
  title: 'Approve builder fee',
  description: 'Authorises the builder fee for this provider.',
  signer: PerpsSigner.USER,
  signingMethod: SigningMethod.EIP712,
  relay: ActionRelay.API,
  params: [],
  options: null,
  revoke: ActionType.REVOKE_BUILDER_FEE,
}

// Lighter: REGISTER_API_KEY — once a session API key is registered, the WASM
// signer can produce signatures for the rest.
const registerApiKeySetup: SetupAction = {
  type: ActionType.REGISTER_API_KEY,
  title: 'Register session API key',
  description:
    'Registers a Lighter API key so the session signer can place orders.',
  signer: PerpsSigner.USER,
  signingMethod: SigningMethod.WASM_BLOB,
  relay: ActionRelay.API,
  params: [],
  options: null,
  revoke: null,
}

const manualModeOption: SetupOption<ActionType.ACCOUNT_MODE> = {
  title: 'Manual',
  type: ActionType.ACCOUNT_MODE,
  params: { mode: 'disabled' },
}

// Hyperliquid: ACCOUNT_MODE is a USER-signed choice with no default — the SDK
// never executes it on the user's behalf.
const hlAccountModeSetup: SetupAction = {
  type: ActionType.ACCOUNT_MODE,
  title: 'Account mode',
  description: 'Choose how this account interacts with Hyperliquid.',
  signer: PerpsSigner.USER,
  signingMethod: SigningMethod.EIP712,
  relay: ActionRelay.API,
  sequence: 12,
  options: [
    manualModeOption,
    {
      title: 'Unified account',
      type: ActionType.ACCOUNT_MODE,
      params: { mode: 'unifiedAccount' },
    },
  ],
  revoke: null,
}

// Lighter: ACCOUNT_TYPE is an SDK-signed choice the client relays itself, with
// one recommended default option.
const lighterAccountTypeSetup: SetupAction = {
  type: ActionType.ACCOUNT_TYPE,
  title: 'Account tier',
  description:
    'Premium tier reduces fees and improves matching priority on Lighter.',
  signer: PerpsSigner.SDK,
  signingMethod: SigningMethod.WASM_BLOB,
  relay: ActionRelay.CLIENT,
  sequence: 25,
  options: [
    {
      title: 'Plus',
      type: ActionType.ACCOUNT_TYPE,
      params: { tier: 'plus' },
      default: true,
    },
    {
      title: 'Premium',
      type: ActionType.ACCOUNT_TYPE,
      params: { tier: 'premium' },
    },
  ],
  revoke: null,
}

// Provider exercising the setup array with real-world entries: Hyperliquid has
// two approval gates and one choice.
const hyperliquidProvider: Provider = {
  key: 'hyperliquid',
  name: 'Hyperliquid',
  logoURI: 'https://example.invalid/hyperliquid.svg',
  signingMethod: SigningMethod.EIP712,
  active: true,
  setup: [approveAgentSetup, approveBuilderFeeSetup, hlAccountModeSetup],
  actions: [
    {
      type: ActionType.PLACE_ORDER,
      signer: PerpsSigner.SDK,
      signingMethod: SigningMethod.EIP712,
      relay: ActionRelay.API,
    },
    {
      type: ActionType.REVOKE_BUILDER_FEE,
      signer: PerpsSigner.USER,
      signingMethod: SigningMethod.EIP712,
      relay: ActionRelay.API,
    },
  ],
  categories: [{ id: 'hyperliquid', quoteAsset: usdcAsset }],
  rules: hyperliquidRules,
  chainId: 1337,
  supportedIntervals: ['1m', '5m', '15m', '1h', '4h', '1d'],
  fundingHistoryRanges: ['7d', '30d', '90d'],
}

// Provider exercising the Lighter mapping: one approval gate, one choice.
const lighterProvider: Provider = {
  key: 'lighter',
  name: 'Lighter',
  logoURI: 'https://example.invalid/lighter.svg',
  referralCode: 'lifi',
  signingMethod: SigningMethod.WASM_BLOB,
  active: true,
  setup: [registerApiKeySetup, lighterAccountTypeSetup],
  actions: [
    {
      type: ActionType.PLACE_ORDER,
      signer: PerpsSigner.SDK,
      signingMethod: SigningMethod.WASM_BLOB,
      relay: ActionRelay.API,
    },
  ],
  categories: [
    { id: 'lighter', quoteAsset: { ...usdcAsset, providerId: 'lighter' } },
  ],
  rules: lighterRules,
  chainId: 3586256,
  supportedIntervals: ['1m', '5m', '15m', '1h', '1d'],
  fundingHistoryRanges: ['7d', '30d'],
}

const lighterRobinhoodProvider: Provider = {
  ...lighterProvider,
  key: 'lighter-rh',
  name: 'Lighter Robinhood',
  shortName: 'Lighter RH',
}

// warn-level notice: the first producer is an HL HIP-3 sub-dex risk callout,
// but the type carries no provider-specific naming.
const warnNotice: TradeNotice = {
  level: 'warn',
  message:
    'This market is operated by a third-party deployer. See their docs at docs.example.invalid before trading.',
}

const infoNotice: TradeNotice = {
  level: 'info',
  message: 'Funding settles hourly on this market.',
}

// A category carrying a warn-level notice alongside the always-present fields.
const categoryWithWarnNotice: ProviderCategory = {
  id: 'kpepe',
  quoteAsset: usdcAsset,
  tradeNotice: warnNotice,
}

// tradeNotice is optional — a category may omit it entirely.
const categoryWithoutNotice: ProviderCategory = {
  id: 'hyperliquid',
  quoteAsset: usdcAsset,
}

// The "spot" category has no single fixed quote — quoteAsset is null.
const spotCategory: ProviderCategory = {
  id: 'spot',
  quoteAsset: null,
}

// The perps ledger holds the collateral at a lower precision than the spot
// token, so the category carries its own ledger precision.
const categoryWithCollateralLedgerDecimals: ProviderCategory = {
  id: 'hyperliquid',
  quoteAsset: { ...usdcAsset, decimals: 8 },
  collateralLedgerDecimals: 6,
}

// An older backend omits the field.
const categoryWithoutCollateralLedgerDecimals: ProviderCategory = {
  id: 'hyperliquid',
  quoteAsset: { ...usdcAsset, decimals: 8 },
}

// An empty setup array is valid (provider with no gates and no knobs).
const providerWithNoDescriptors: Provider = {
  key: 'noop',
  name: 'No-op',
  logoURI: 'https://example.invalid/noop.svg',
  signingMethod: SigningMethod.EVM_TX,
  active: true,
  setup: [],
  actions: [],
  rules: ruleSetWithoutOptionalRules,
  categories: [],
  supportedIntervals: [],
  fundingHistoryRanges: [],
}

// Announced-but-not-launched provider — `active: false` greys it out, and an
// inactive/no-candle provider declares an empty interval set (still required).
const announcedProvider: Provider = {
  key: 'announced',
  name: 'Announced',
  logoURI: 'https://example.invalid/announced.svg',
  signingMethod: SigningMethod.EIP712,
  active: false,
  setup: [],
  actions: [],
  rules: null,
  categories: [],
  supportedIntervals: [],
  fundingHistoryRanges: [],
}

// ---------------------------------------------------------------------------
// AccountConfig fixtures — discriminated union narrows on `provider`
// ---------------------------------------------------------------------------

const hyperliquidConfig: HyperliquidAccountConfig = {
  provider: 'hyperliquid',
  abstractionMode: 'dexAbstraction',
  agents: [],
  builderFeeApproval: {
    builderAddress: '0xbeefbeefbeefbeefbeefbeefbeefbeefbeefbeef',
    maxFeeRate: '50',
    approved: true,
  },
  dexStates: [
    {
      dex: '',
      marginSummary: {
        accountValue: '1000',
        totalNtlPos: '500',
        totalRawUsd: '500',
        totalMarginUsed: '50',
      },
      crossMarginSummary: {
        accountValue: '1000',
        totalNtlPos: '500',
        totalRawUsd: '500',
        totalMarginUsed: '50',
      },
      crossMaintenanceMarginUsed: '25',
      withdrawable: '950',
    },
  ],
  pooledCollateral: false,
}

// abstractionMode: null is valid (account has never had abstraction set).
const hyperliquidConfigUnset: HyperliquidAccountConfig = {
  provider: 'hyperliquid',
  abstractionMode: null,
  agents: [{ address: '0xabc', validUntil: 123 }],
  dexStates: [],
  pooledCollateral: false,
}

const lighterConfig: LighterAccountConfig = {
  provider: 'lighter',
  accountIndex: 42,
  apiKeyIndex: 1,
  apiKeyRegistered: true,
  accountType: 0,
  availableBalance: '100',
  crossAssetValue: '500',
  crossInitialMarginRequirement: '400',
  totalAssetValue: '500',
  collateralSpotBalance: '0',
  accountTradingMode: 0,
  pooledCollateral: false,
  assetCollateral: [],
  readOnlyTokenApproved: false,
  referralPresent: false,
}

// RO-token approved state: expiry + scope populated alongside the flag.
const lighterConfigRoApproved: LighterAccountConfig = {
  provider: 'lighter',
  accountIndex: 42,
  apiKeyIndex: 1,
  apiKeyRegistered: true,
  accountType: 0,
  availableBalance: '100',
  crossAssetValue: '500',
  crossInitialMarginRequirement: '400',
  totalAssetValue: '500',
  collateralSpotBalance: '0',
  accountTradingMode: 0,
  pooledCollateral: false,
  assetCollateral: [],
  readOnlyTokenApproved: true,
  readOnlyTokenExpiry: 1_999_999_999,
  readOnlyTokenScope: 'all',
  referralPresent: false,
}

const hyperliquidAccountResponse: AccountResponse = {
  provider: 'hyperliquid',
  address: '0x0000000000000000000000000000000000000001',
  balances: [],
  collateralBalances: [
    {
      categoryId: 'hyperliquid',
      asset: usdcAsset,
      units: '100',
      valueUsd: '100',
    },
  ],
  positions: [],
  marginUsed: '0',
  unrealizedPnl: '0',
  feeTier: { maker: '0.0002', taker: '0.0005' },
  config: hyperliquidConfig,
}

const lighterAccountResponse: AccountResponse = {
  provider: 'lighter',
  address: '0x0000000000000000000000000000000000000002',
  balances: [],
  collateralBalances: [
    {
      categoryId: 'lighter',
      asset: { ...usdcAsset, providerId: 'lighter' },
      units: '50',
      valueUsd: '50',
    },
  ],
  positions: [],
  marginUsed: '0',
  unrealizedPnl: '0',
  feeTier: { maker: '0', taker: '0' },
  config: lighterConfig,
}

// SDK projection: one setting per descriptor on the relevant provider array.
const hyperliquidModeSetting: AccountConfigSetting = {
  type: ActionType.ACCOUNT_MODE,
  values: [{ name: 'mode', value: 'dexAbstraction' }],
}

const lighterTypeSetting: AccountConfigSetting = {
  type: ActionType.ACCOUNT_TYPE,
  values: [{ name: 'tier', value: 'standard' }],
}

// AccountConfigValue covers the four primitive shapes the descriptor may emit.
const stringValue: AccountConfigValue = { name: 'mode', value: 'standard' }
const numberValue: AccountConfigValue = { name: 'tier', value: 1 }
const booleanValue: AccountConfigValue = { name: 'approved', value: true }
const nullValue: AccountConfigValue = { name: 'mode', value: null }

// ---------------------------------------------------------------------------
// Compile-time assertions
// ---------------------------------------------------------------------------

type Expect<T extends true> = T
type Equals<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2
    ? true
    : false

// `Provider.setup` carries `options` and `revoke`; `Provider.actions` stays a
// plain `ProviderAction[]` without them.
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
  Equals<
    RequiredKeys<VenueFeeScheduleTier>,
    Exclude<keyof VenueFeeScheduleTier, 'takerByFeeGroup'>
  >
>
type _VenueFeeScheduleTierGroups = Expect<
  Equals<
    Pick<VenueFeeScheduleTier, 'takerByFeeGroup'>,
    { takerByFeeGroup?: Record<string, DecimalString> }
  >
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

// `setup` is required on `Provider` — no implicit empty fallback.
type RequiredKeys<T> = {
  [K in keyof T]-?: object extends Pick<T, K> ? never : K
}[keyof T]
type _SetupIsRequired = Expect<
  Equals<Extract<RequiredKeys<Provider>, 'setup'>, 'setup'>
>
// `supportedIntervals` reuses `OhlcvInterval` (no new enum) and is required —
// every provider declares its set, empty for inactive / no-candle venues.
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

// `chainId` is an optional bare `number` — the numeric alignment to
// `@lifi/types` `ChainId` is documentation-level, not a type dependency.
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

// `ProviderAction` keys: the three core fields plus the optional
// presentation, ordering, and gating hints. Catches an accidental
// rename / addition.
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

// Param.type is the closed three-member primitive union.
type _ParamTypeIsString = Expect<
  Equals<Param['type'], 'string' | 'boolean' | 'number'>
>

// `TradeNotice.level` is the closed two-member literal union — catches an
// accidental widening to `string` or a stray third level.
type _TradeNoticeLevel = Expect<Equals<TradeNotice['level'], 'info' | 'warn'>>

// `tradeNotice` is optional on the market — an absent notice is the common case.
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

// `AccountConfig` narrows on `provider`. The widget never reads the union
// directly without narrowing — these assertions lock that contract.
type _NarrowHl = Expect<
  Equals<
    Extract<AccountConfig, { provider: 'hyperliquid' }>,
    HyperliquidAccountConfig
  >
>
// `Extract` matches on assignability, so the discriminant must cover every
// literal in `LighterProviderKey` — narrowing on just `'lighter'` would
// (incorrectly) extract `never`.
type _NarrowLighter = Expect<
  Equals<
    Extract<AccountConfig, { provider: LighterProviderKey }>,
    LighterAccountConfig
  >
>

// `AccountResponse.config` is the discriminated union — NOT
// `Record<string, unknown>`. There is no untyped escape hatch.
type _AccountResponseConfig = Expect<
  Equals<AccountResponse['config'], AccountConfig>
>

// `AccountConfigValue.value` admits the four documented primitive shapes.
type _AccountConfigValueShape = Expect<
  Equals<AccountConfigValue['value'], string | number | boolean | null>
>

// Re-export the fixtures so noUnusedLocals doesn't flag them. Consumers MUST
// NOT depend on these — the file is excluded from the published build.
export const _fixtures = {
  approveAgentSetup,
  approveBuilderFeeSetup,
  registerApiKeySetup,
  hlAccountModeSetup,
  lighterAccountTypeSetup,
  hyperliquidProvider,
  lighterProvider,
  lighterRobinhoodProvider,
  warnNotice,
  infoNotice,
  categoryWithWarnNotice,
  categoryWithoutNotice,
  spotCategory,
  providerWithNoDescriptors,
  announcedProvider,
  hyperliquidConfig,
  hyperliquidConfigUnset,
  lighterConfig,
  lighterConfigRoApproved,
  hyperliquidAccountResponse,
  lighterAccountResponse,
  hyperliquidModeSetting,
  lighterTypeSetting,
  stringValue,
  numberValue,
  booleanValue,
  nullValue,
}

export type _TypeAssertions = [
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
  _VenueFeeScheduleTierGroups,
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
  _ChainIdShape,
  _ChainIdIsOptional,
  _ReferralCodeShape,
  _ReferralCodeIsOptional,
  _ShortNameShape,
  _ShortNameIsOptional,
  _ProviderActionKeys,
  _DocsUrlShape,
  _DocsUrlIsOptional,
  _ParamTypeIsString,
  _TradeNoticeLevel,
  _TradeNoticeOptional,
  _NarrowHl,
  _NarrowLighter,
  _AccountResponseConfig,
  _AccountConfigValueShape,
]

// ---------------------------------------------------------------------------
// Runtime assertions — verify the fixtures are structurally consistent so the
// `.unit.spec.ts` glob's runtime pass catches regressions too (not just tsc).
// ---------------------------------------------------------------------------

describe('Provider setup descriptors', () => {
  it('hyperliquid setup gates trading on agent + builder fee approval', () => {
    expect(
      hyperliquidProvider.setup
        .filter((d) => d.options === null)
        .map((d) => d.type)
    ).toEqual([ActionType.APPROVE_AGENT, ActionType.APPROVE_BUILDER_FEE])
  })

  it('hyperliquid carries ACCOUNT_MODE as the only choice step', () => {
    expect(
      hyperliquidProvider.setup
        .filter((d) => d.options !== null)
        .map((d) => d.type)
    ).toEqual([ActionType.ACCOUNT_MODE])
  })

  it('hyperliquid builder fee revokes through a declared action', () => {
    const actionTypes = hyperliquidProvider.actions.map((d) => d.type)
    expect(approveBuilderFeeSetup.revoke).toBe(ActionType.REVOKE_BUILDER_FEE)
    expect(actionTypes).toContain(approveBuilderFeeSetup.revoke)
  })

  it('lighter setup gates trading on API key registration only', () => {
    expect(
      lighterProvider.setup.filter((d) => d.options === null).map((d) => d.type)
    ).toEqual([ActionType.REGISTER_API_KEY])
  })

  it('hl ACCOUNT_MODE options bind AccountModeParams.mode and declare no default', () => {
    expect(hlAccountModeSetup.params).toBeUndefined()
    expect(hlAccountModeSetup.options?.map((o) => o.params)).toEqual([
      { mode: 'disabled' },
      { mode: 'unifiedAccount' },
    ])
    expect(hlAccountModeSetup.options?.some((o) => o.default)).toBe(false)
  })

  it('lighter ACCOUNT_TYPE options bind AccountTypeParams.tier with one default', () => {
    expect(lighterAccountTypeSetup.relay).toBe(ActionRelay.CLIENT)
    expect(
      lighterAccountTypeSetup.options?.filter((o) => o.default === true)
    ).toEqual([
      {
        title: 'Plus',
        type: ActionType.ACCOUNT_TYPE,
        params: { tier: 'plus' },
        default: true,
      },
    ])
  })

  it('admits providers with an empty setup array', () => {
    expect(providerWithNoDescriptors.setup).toEqual([])
    expect(announcedProvider.setup).toEqual([])
  })
})

describe('ProviderCategory.tradeNotice', () => {
  it('attaches a warn-level notice to a category', () => {
    expect(categoryWithWarnNotice.tradeNotice).toEqual(warnNotice)
    expect(categoryWithWarnNotice.tradeNotice?.level).toBe('warn')
  })

  it('admits a category with no notice (the common case)', () => {
    expect(categoryWithoutNotice.tradeNotice).toBeUndefined()
  })

  it('carries a null quoteAsset for the spot category', () => {
    expect(spotCategory.quoteAsset).toBeNull()
    expect(categoryWithoutNotice.quoteAsset?.displaySymbol).toBe('USDC')
  })

  it('carries the two notice levels the widget styles', () => {
    expect(warnNotice.level).toBe('warn')
    expect(infoNotice.level).toBe('info')
  })

  it('keeps the message plaintext — a URL stays inline text', () => {
    expect(warnNotice.message).toContain('docs.example.invalid')
  })
})

describe('ProviderCategory.collateralLedgerDecimals', () => {
  it('keeps the ledger precision apart from the spot token precision', () => {
    expect(categoryWithCollateralLedgerDecimals.quoteAsset?.decimals).toBe(8)
    expect(categoryWithCollateralLedgerDecimals.collateralLedgerDecimals).toBe(
      6
    )
  })

  it('admits a category from an older backend without the field', () => {
    expect(
      categoryWithoutCollateralLedgerDecimals.collateralLedgerDecimals
    ).toBeUndefined()
    expect(spotCategory.collateralLedgerDecimals).toBeUndefined()
  })
})

describe('Provider.rules', () => {
  const descriptors: ReadonlyArray<Provider> = [
    hyperliquidProvider,
    lighterProvider,
    providerWithNoDescriptors,
    announcedProvider,
  ]

  it('is null only for an inactive provider', () => {
    expect(
      descriptors.map((provider) => [provider.active, provider.rules === null])
    ).toEqual([
      [true, false],
      [true, false],
      [true, false],
      [false, true],
    ])
  })

  it('keeps the funding rate period distinct from the payout cadence', () => {
    expect(hyperliquidProvider.rules?.funding).toEqual({
      ratePeriodSeconds: 60 * 60,
      payoutCadenceSeconds: 60 * 60,
    })
  })

  it('carries a trigger slippage range only for a venue that takes one', () => {
    expect(lighterProvider.rules?.orders.trigger.marketSlippagePct).toEqual({
      min: '1',
      max: '10',
      step: '0.01',
      default: '1',
    })
    expect(hyperliquidProvider.rules?.orders.trigger.marketSlippagePct).toBe(
      null
    )
  })

  it('names the orders that the market minimum order value applies to', () => {
    expect(hyperliquidProvider.rules?.orders.minOrderValueScope).toBe('all')
    expect(lighterProvider.rules?.orders.minOrderValueScope).toBe('resting')
  })

  it('keys each fee rate by trade type, with null for no rate', () => {
    expect(lighterProvider.rules?.fees.builderFeeRate).toEqual({
      perps: '0.0001',
      spot: null,
    })
    expect(
      lighterProvider.rules?.fees.schedule.tiers.map((tier) => tier.taker)
    ).toEqual([
      { perps: '0', spot: '0' },
      { perps: '0.00028', spot: null },
    ])
  })

  it('keeps every null rule through a JSON roundtrip', () => {
    const parsed: ProviderRuleSet = JSON.parse(
      JSON.stringify(ruleSetWithoutOptionalRules)
    )
    expect(parsed).toEqual(ruleSetWithoutOptionalRules)
    expect(parsed.transfers).toHaveProperty('withdrawalFeeUsd', null)
    expect(parsed.orders.twap).toHaveProperty('childOrders', null)
  })
})

describe('Provider.referralCode', () => {
  it('carries backend-owned attribution metadata when advertised', () => {
    expect(lighterProvider.referralCode).toBe('lifi')
  })

  it('is optional for providers without referral attribution', () => {
    expect(providerWithNoDescriptors.referralCode).toBeUndefined()
  })
})

describe('Provider.shortName', () => {
  it('carries a compact label next to the full name', () => {
    expect(lighterRobinhoodProvider.name).toBe('Lighter Robinhood')
    expect(lighterRobinhoodProvider.shortName).toBe('Lighter RH')
  })

  it('is optional for providers whose name is already compact', () => {
    expect(hyperliquidProvider.shortName).toBeUndefined()
    expect(lighterProvider.shortName).toBeUndefined()
  })
})

describe('Provider.supportedIntervals', () => {
  it('carries the venue candle intervals in ascending order', () => {
    expect(hyperliquidProvider.supportedIntervals).toEqual([
      '1m',
      '5m',
      '15m',
      '1h',
      '4h',
      '1d',
    ])
  })

  it('admits a per-provider interval set distinct from another venue', () => {
    expect(lighterProvider.supportedIntervals).toEqual([
      '1m',
      '5m',
      '15m',
      '1h',
      '1d',
    ])
  })

  it('declares an empty set for inactive / no-candle providers', () => {
    expect(announcedProvider.supportedIntervals).toEqual([])
    expect(providerWithNoDescriptors.supportedIntervals).toEqual([])
  })
})

describe('Provider.fundingHistoryRanges', () => {
  it('carries the funding history ranges of each provider', () => {
    expect(hyperliquidProvider.fundingHistoryRanges).toEqual([
      '7d',
      '30d',
      '90d',
    ])
    expect(lighterProvider.fundingHistoryRanges).toEqual(['7d', '30d'])
  })

  it('declares an empty set for a provider without funding history', () => {
    expect(announcedProvider.fundingHistoryRanges).toEqual([])
    expect(providerWithNoDescriptors.fundingHistoryRanges).toEqual([])
  })
})

describe('Provider.chainId', () => {
  it('carries the venue settlement chain id', () => {
    expect(hyperliquidProvider.chainId).toBe(1337)
    expect(lighterProvider.chainId).toBe(3586256)
  })

  it('admits a provider with no settlement chain', () => {
    expect(providerWithNoDescriptors.chainId).toBeUndefined()
    expect(announcedProvider.chainId).toBeUndefined()
  })
})

describe('ProviderRuleSet decimal values', () => {
  const ruleSets: ReadonlyArray<readonly [string, ProviderRuleSet]> = [
    ['hyperliquid', hyperliquidRules],
    ['lighter', lighterRules],
    ['noop', ruleSetWithoutOptionalRules],
  ]

  it.each(
    ruleSets.flatMap(([key, { orders, fees, transfers }]) => {
      const values: ReadonlyArray<readonly [string, unknown]> = [
        ['transfers.minDepositUsd', transfers.minDepositUsd],
        ['transfers.depositFeeUsd', transfers.depositFeeUsd],
        ['transfers.minWithdrawalUsd', transfers.minWithdrawalUsd],
        ['transfers.withdrawalFeeUsd', transfers.withdrawalFeeUsd],
        ...Object.entries(fees.builderFeeRate).map(
          ([tradeType, rate]) =>
            [`fees.builderFeeRate.${tradeType}`, rate] as const
        ),
        ['fees.schedule.baseMaker', fees.schedule.baseMaker],
        ...fees.schedule.tiers.flatMap((tier) =>
          Object.entries(tier.taker).map(
            ([tradeType, rate]) =>
              [
                `fees.schedule.tiers.${tier.id}.taker.${tradeType}`,
                rate,
              ] as const
          )
        ),
        ...Object.entries(orders.trigger.marketSlippagePct ?? {}).map(
          ([bound, value]) =>
            [`orders.trigger.marketSlippagePct.${bound}`, value] as const
        ),
      ]
      return values.map(([path, value]) => [key, path, value])
    })
  )('%s %s is null or a decimal string', (_key, _path, value) => {
    expect(
      value === null ||
        (typeof value === 'string' && DECIMAL_PATTERN.test(value))
    ).toBe(true)
  })
})

describe('ProviderRuleSet transfers', () => {
  it('carries the withdrawable assets, or null for every balance asset', () => {
    expect(hyperliquidRules.transfers.withdrawableAssetIds).toEqual(['0'])
    expect(lighterRules.transfers.withdrawableAssetIds).toBeNull()
  })
})

describe('AccountConfig discriminated union', () => {
  it('narrows to HyperliquidAccountConfig on provider === "hyperliquid"', () => {
    const config: AccountConfig = hyperliquidConfig
    if (config.provider === 'hyperliquid') {
      expect(config.abstractionMode).toBe('dexAbstraction')
      expect(config.builderFeeApproval?.approved).toBe(true)
    } else {
      throw new Error('expected hyperliquid variant')
    }
  })

  it('narrows to LighterAccountConfig on provider === "lighter"', () => {
    const config: AccountConfig = lighterConfig
    if (config.provider === 'lighter') {
      expect(config.accountIndex).toBe(42)
      expect(config.apiKeyRegistered).toBe(true)
    } else {
      throw new Error('expected lighter variant')
    }
  })

  it('admits abstractionMode: null (account never had abstraction set)', () => {
    expect(hyperliquidConfigUnset.abstractionMode).toBeNull()
  })

  it('defaults the RO token to unapproved with expiry/scope absent', () => {
    expect(lighterConfig.readOnlyTokenApproved).toBe(false)
    expect(lighterConfig.readOnlyTokenExpiry).toBeUndefined()
    expect(lighterConfig.readOnlyTokenScope).toBeUndefined()
  })

  it('carries RO token expiry and scope when approved', () => {
    expect(lighterConfigRoApproved.readOnlyTokenApproved).toBe(true)
    expect(lighterConfigRoApproved.readOnlyTokenExpiry).toBe(1_999_999_999)
    expect(lighterConfigRoApproved.readOnlyTokenScope).toBe('all')
  })

  it('admits builderFeeApproval being absent (no builder configured)', () => {
    expect(hyperliquidConfigUnset.builderFeeApproval).toBeUndefined()
  })

  it('exhaustively narrows in a switch — adding a variant breaks the build', () => {
    const summarise = (config: AccountConfig): string => {
      switch (config.provider) {
        case 'hyperliquid':
          return `hl:${config.abstractionMode}:${config.agents.length}`
        case 'lighter':
        case 'lighter-rh':
          return `lt:${config.accountIndex}:${config.accountType}`
        case 'ondo':
          return `ondo:${config.loggedIn}`
        case 'extended':
          return `extended:${config.apiKeyRegistered}`
        default: {
          const _exhaustive: never = config
          return _exhaustive
        }
      }
    }
    expect(summarise(hyperliquidConfig)).toBe('hl:dexAbstraction:0')
    expect(summarise(lighterConfig)).toBe('lt:42:0')
  })
})

describe('AccountResponse.config', () => {
  it('carries the discriminated HyperliquidAccountConfig', () => {
    expect(hyperliquidAccountResponse.config.provider).toBe('hyperliquid')
  })

  it('carries the discriminated LighterAccountConfig', () => {
    expect(lighterAccountResponse.config.provider).toBe('lighter')
  })
})

describe('AccountConfigSetting / AccountConfigValue', () => {
  it('binds a setting to its descriptor by ActionType + Param.name', () => {
    expect(hyperliquidModeSetting.type).toBe(ActionType.ACCOUNT_MODE)
    expect(hyperliquidModeSetting.values[0].name).toBe('mode')
    expect(hyperliquidModeSetting.values[0].value).toBe('dexAbstraction')
  })

  it('admits the four primitive value shapes the descriptor may emit', () => {
    expect(stringValue.value).toBe('standard')
    expect(numberValue.value).toBe(1)
    expect(booleanValue.value).toBe(true)
    expect(nullValue.value).toBeNull()
  })

  it('carries the Lighter accountType tier as the descriptor wire string', () => {
    expect(lighterTypeSetting.values[0].value).toBe('standard')
  })
})
