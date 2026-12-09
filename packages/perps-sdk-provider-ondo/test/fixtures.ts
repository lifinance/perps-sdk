import { MarginMode, type ProviderRuleSet } from '@lifi/perps-types'

/** Backend `/providers` rules of Ondo. */
export const ONDO_RULES: ProviderRuleSet = {
  orders: {
    minOrderValueScope: 'all',
    reduceOnlyLimitIsIoc: false,
    trigger: { modifyChangesType: false, marketSlippagePct: null },
    twap: { childOrders: null },
  },
  margin: { modes: [MarginMode.CROSS], leveragePrecision: 0 },
  fees: {
    builderFeeRate: { perps: '0.0001', spot: null },
    schedule: {
      baseMaker: '0.0002',
      tiers: [
        {
          id: 'base',
          label: 'Base',
          threshold: null,
          note: null,
          endsAt: null,
          taker: { perps: '0.0005', spot: null },
        },
      ],
      footnote: null,
    },
  },
  transfers: {
    minDepositUsd: null,
    depositFeeUsd: null,
    minWithdrawalUsd: null,
    withdrawalFeeUsd: null,
    withdrawableAssetIds: null,
  },
  funding: { ratePeriodSeconds: 3600, payoutCadenceSeconds: 3600 },
  portfolio: { historyRanges: ['7d', '30d', 'all'] },
}
