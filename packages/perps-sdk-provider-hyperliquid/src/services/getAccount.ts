import {
  type AssetRegistry,
  calculateTransferable,
  getAssetRegistry,
  getMarketRegistry,
  getMarketsContext,
  isDecimalStringGreaterThan,
  isSpotCategory,
  multiplyDecimalString,
  type ProviderGetAccountParams,
  type ProviderGetFeeTierForMarketParams,
  type SDKRequestOptions,
  safeAddDecimalStrings,
  subtractDecimalString,
  toPerpsMarketDisplay,
  unknownToDecimalString,
} from '@lifi/perps-sdk'
import type {
  AccountResponse,
  Asset,
  Balance,
  DecimalString,
  FeeTier,
  HyperliquidAccountConfig,
  HyperliquidDexAccountState,
  Position,
} from '@lifi/perps-types'
import { PROVIDER_KEY } from '../constants.js'
import type { HyperliquidContext } from '../context.js'
import type {
  HlAbstractionMode,
  HlClearinghouseState,
  HlExtraAgents,
  HlSpotClearinghouseState,
  HlUserFees,
} from '../types/index.js'
import { isUnifiedAbstraction } from '../utils/abstractionMode.js'
import { calculateSpotAvailableMargin } from '../utils/calculateSpotAvailableMargin.js'
import {
  assetIsOutcome,
  partitionSpotBalances,
  perpsDexNames,
  spotAssetFromToken,
  spotBalance,
  spotPriceById,
} from '../utils/index.js'
import {
  hlInfoOptions,
  type InfoRequestOptions,
  infoRequest,
} from '../utils/infoClient.js'
import { isOpenAssetPosition, mapPosition } from '../utils/mapPosition.js'
import { requireAccountExists } from './getAccountExists.js'

const getUserFees = (
  apiUrl: string,
  address: GetAccountParams['address'],
  options: InfoRequestOptions
) =>
  infoRequest<HlUserFees>(apiUrl, { type: 'userFees', user: address }, options)

export async function getFeeTierForMarket(
  { client, apiUrl }: HyperliquidContext,
  { address, market }: ProviderGetFeeTierForMarketParams,
  options?: SDKRequestOptions
): Promise<FeeTier> {
  const fees = await getUserFees(
    apiUrl,
    address,
    hlInfoOptions(client, options)
  )
  const multiplier = subtractDecimalString('1', fees.activeReferralDiscount)
  const spot = isSpotCategory(market.categoryId)
  const maker = spot ? fees.userSpotAddRate : fees.userAddRate
  return {
    maker: isDecimalStringGreaterThan(maker, '0')
      ? multiplyDecimalString(maker, multiplier)
      : maker,
    taker: multiplyDecimalString(
      spot ? fees.userSpotCrossRate : fees.userCrossRate,
      multiplier
    ),
  }
}

/**
 * Parameters for {@link getAccount}.
 *
 * @public
 */
export type GetAccountParams = ProviderGetAccountParams

/** Venue buying power for the quote asset the perps dex settles in. */
const getAvailableAfterMaintenance = (
  spotState: HlSpotClearinghouseState,
  quoteAssetId: string | undefined
): string | undefined =>
  spotState.tokenToAvailableAfterMaintenance?.find(
    ([token]) => String(token) === quoteAssetId
  )?.[1]

interface BalancePartition {
  balances: Balance[]
  collateralBalances: Balance[]
}

const buildBalances = (
  abstraction: HlAbstractionMode | null,
  spotState: HlSpotClearinghouseState,
  stateByDex: Map<string, HlClearinghouseState>,
  quoteAssetIds: ReadonlySet<string>,
  priceById: ReadonlyMap<string, DecimalString>,
  quoteAssetByCategory: Map<string, Asset>,
  assetRegistry: AssetRegistry
): BalancePartition => {
  const { balances, collateralBalances } = partitionSpotBalances(
    spotState.balances
      .filter((b) => !assetIsOutcome(b.coin))
      .map((b) => {
        const total = unknownToDecimalString(
          b.total,
          'spotClearinghouseState.total',
          PROVIDER_KEY
        )
        const hold = unknownToDecimalString(
          b.hold,
          'spotClearinghouseState.hold',
          PROVIDER_KEY
        )
        return {
          ...spotBalance(
            spotAssetFromToken(b, assetRegistry.get(String(b.token))),
            total,
            priceById,
            b.entryNtl
          ),
          transferable: calculateTransferable(
            subtractDecimalString(total, hold),
            total
          ),
        }
      }),
    quoteAssetIds
  )

  // Unified/portfolio modes hold everything in spot — per-dex equity would
  // double-count. Only disabled/dexAbstraction carry separate venue collateral.
  // `accountValue` is the dex's TOTAL equity: locked margin and unrealized
  // PnL are already included, so summaries must not add them on top.
  if (!isUnifiedAbstraction(abstraction)) {
    for (const [dex, state] of stateByDex) {
      const categoryId = dex || PROVIDER_KEY
      // `marginSummary` covers the whole account (cross AND isolated positions);
      // `crossMarginSummary` is the cross-only subset and would drop isolated
      // equity/margin.
      const value = unknownToDecimalString(
        state.marginSummary.accountValue,
        'marginSummary.accountValue',
        PROVIDER_KEY
      )
      if (!isDecimalStringGreaterThan(value, '0')) {
        continue
      }
      collateralBalances.push({
        categoryId,
        // Always present: every dex in `stateByDex` derives from `markets`,
        // which is what populates `quoteAssetByCategory`.
        asset: quoteAssetByCategory.get(categoryId)!,
        units: value,
        valueUsd: value,
        price: '1',
        transferable: calculateTransferable(
          unknownToDecimalString(
            state.withdrawable,
            'clearinghouseState.withdrawable',
            PROVIDER_KEY
          ),
          value
        ),
      })
    }
  }

  return { balances, collateralBalances }
}

/**
 * Fetch the Hyperliquid account snapshot for `address`: balances per
 * sub-dex (and spot), aggregate margin used, unrealised PnL, fee tier, and
 * the typed `HyperliquidAccountConfig`.
 *
 * Issues `userFees`, `userAbstraction`, `extraAgents`,
 * `spotClearinghouseState` and one `clearinghouseState` per perps sub-dex that
 * still has a live market, all concurrently. USDC parked manually on a
 * sub-dex whose every market is delisted is therefore not reported.
 *
 * `config.builderFeeApproval` is intentionally omitted — that field
 * compares the venue's `maxBuilderFee` against the integrator-specific
 * builder address LI.FI publishes, which is not data the venue itself
 * owns. Surfacing it belongs at a higher layer (the LI.FI backend or a
 * thin client-side helper that has the integrator's builder config).
 * @throws {PerpsError} On Hyperliquid REST error, network, or parsing failures.
 * @public
 */
export const getAccount = async (
  { client, apiUrl }: HyperliquidContext,
  params: GetAccountParams,
  options?: SDKRequestOptions
): Promise<AccountResponse> => {
  const infoOpts = hlInfoOptions(client, options)
  await requireAccountExists(apiUrl, params.address, infoOpts)
  const registry = getMarketRegistry(client, PROVIDER_KEY)
  const markets = await registry.sync()
  const dexNames = perpsDexNames(markets)
  const quoteAssetIds = new Set(markets.map((m) => m.quoteAsset.id))
  const quoteAssetByCategory = new Map(
    markets.map((m) => [m.categoryId, m.quoteAsset])
  )
  const assetRegistry = getAssetRegistry(client, PROVIDER_KEY)

  const [
    feesResult,
    abstractionResult,
    agentsResult,
    spotState,
    stateResults,
    { prices },
  ] = await Promise.all([
    getUserFees(apiUrl, params.address, infoOpts),
    // "Never set abstraction" is a successful 200 `null` body, not an error —
    // so a fetch failure must propagate, never be coerced to `null` (which
    // would silently route margin/balance down the wrong, non-unified branch).
    infoRequest<HlAbstractionMode | null>(
      apiUrl,
      { type: 'userAbstraction', user: params.address },
      infoOpts
    ),
    infoRequest<HlExtraAgents>(
      apiUrl,
      { type: 'extraAgents', user: params.address },
      infoOpts
    ),
    infoRequest<HlSpotClearinghouseState>(
      apiUrl,
      { type: 'spotClearinghouseState', user: params.address },
      infoOpts
    ),
    Promise.all(
      dexNames.map((name) =>
        infoRequest<HlClearinghouseState>(
          apiUrl,
          {
            type: 'clearinghouseState',
            user: params.address,
            ...(name ? { dex: name } : {}),
          },
          infoOpts
        )
      )
    ),
    getMarketsContext(client, { provider: PROVIDER_KEY }, options),
    assetRegistry.sync(),
  ])

  const priceById = spotPriceById(
    markets,
    new Map(prices.map((p) => [p.marketId, p.markPrice]))
  )

  const positions: Position[] = stateResults.flatMap((state) =>
    state.assetPositions
      .filter(
        (ap) => !assetIsOutcome(ap.position.coin) && isOpenAssetPosition(ap)
      )
      .flatMap((ap) => {
        const position = mapPosition(
          ap,
          toPerpsMarketDisplay(registry.require(ap.position.coin))
        )
        return position === undefined ? [] : [position]
      })
  )

  const stateByDex = new Map<string, HlClearinghouseState>()
  stateResults.forEach((state, i) => {
    stateByDex.set(dexNames[i], state)
  })

  const dexStates: HyperliquidDexAccountState[] = stateResults.map(
    (state, i) => ({
      dex: dexNames[i],
      marginSummary: state.marginSummary,
      crossMarginSummary: state.crossMarginSummary,
      crossMaintenanceMarginUsed: state.crossMaintenanceMarginUsed,
      withdrawable: state.withdrawable,
    })
  )

  const config: HyperliquidAccountConfig = {
    provider: PROVIDER_KEY,
    abstractionMode: abstractionResult,
    agents: agentsResult,
    dexStates,
    pooledCollateral: isUnifiedAbstraction(abstractionResult),
    ...(isUnifiedAbstraction(abstractionResult)
      ? {
          availableAfterMaintenance: getAvailableAfterMaintenance(
            spotState,
            quoteAssetByCategory.get(PROVIDER_KEY)?.id
          ),
          spotAvailableMargin: calculateSpotAvailableMargin(
            spotState.balances,
            quoteAssetIds
          ),
        }
      : {}),
  }

  const { balances, collateralBalances } = buildBalances(
    abstractionResult,
    spotState,
    stateByDex,
    quoteAssetIds,
    priceById,
    quoteAssetByCategory,
    assetRegistry
  )

  const marginUsed = safeAddDecimalStrings(
    dexStates.flatMap(({ marginSummary }) =>
      marginSummary === undefined ? [] : [marginSummary.totalMarginUsed]
    )
  )
  const unrealizedPnl = safeAddDecimalStrings(
    positions.map((position) => position.unrealizedPnl)
  )

  return {
    provider: PROVIDER_KEY,
    address: params.address,
    balances,
    collateralBalances,
    positions,
    ...(marginUsed === undefined ? {} : { marginUsed }),
    ...(unrealizedPnl === undefined ? {} : { unrealizedPnl }),
    feeTier: {
      maker: feesResult.userAddRate ?? '0',
      taker: feesResult.userCrossRate ?? '0',
    },
    config,
  }
}
