import { type DecimalString, PerpsErrorCode } from '@lifi/perps-types'
import {
  getRoutes,
  getToken,
  type Route,
  type RoutesRequest,
  type SDKClient,
} from '@lifi/sdk'
import {
  type Address,
  createPublicClient,
  erc20Abi,
  fallback,
  http,
  parseUnits,
  zeroAddress,
} from 'viem'
import {
  addDecimalString,
  divideDecimalString,
  multiplyDecimalString,
  subtractDecimalString,
} from '../decimal/arithmetic.js'
import {
  isDecimalStringGreaterThan,
  isDecimalStringZero,
} from '../decimal/compare.js'
import {
  BASE_UNITS_PATTERN,
  scaledIntegerToDecimalString,
} from '../decimal/convert.js'
import { PerpsError } from '../errors/PerpsError.js'
import { getGasRecommendation } from '../services/getGasRecommendation.js'
import type { PlanDepositParams } from '../types/api.js'
import type { SDKRequestOptions } from '../types/config.js'
import type {
  DepositFlowLifiSwap,
  DepositFlowVenueDepositPipeline,
  DepositPlan,
  DepositSource,
  DepositStep,
  DepositStepRefuel,
  VenueDepositGasUnits,
} from '../types/deposit.js'
import type { PerpsProvider, PerpsSDKClient } from '../types/provider.js'
import {
  DEPOSIT_DENIED_BRIDGES,
  findDeniedBridge,
} from '../utils/depositBridges.js'
import { calculateRefuelAmount } from '../wire/refuel.js'

/** Lowest priority fee the gas requirement prices in, in wei (2 gwei). */
const PRIORITY_FEE_FLOOR_WEI = '2000000000'

/** The clients a deposit plan reads from. */
export interface DepositPlanContext {
  sdk: PerpsSDKClient
  lifi: SDKClient
  plugin: PerpsProvider
}

interface GasChainFees {
  baseFeePerGas: DecimalString
  maxPriorityFeePerGas: DecimalString
}

interface GasRequirement {
  /** Native amount in base units. */
  amount: DecimalString
  amountUsd: DecimalString
}

interface AssetRef {
  chainId: number
  address: string
}

const sameAsset = (source: DepositSource, asset: AssetRef): boolean =>
  source.chainId === asset.chainId &&
  source.tokenAddress.toLowerCase() === asset.address.toLowerCase()

/**
 * `2 × baseFee + max(maxPriorityFee, 2 gwei)`: at or above the max fee a
 * wallet's default "Market" level sets.
 */
function calculateDepositFeePerGas(fees: GasChainFees): DecimalString {
  const priority = isDecimalStringGreaterThan(
    fees.maxPriorityFeePerGas,
    PRIORITY_FEE_FLOOR_WEI
  )
    ? fees.maxPriorityFeePerGas
    : PRIORITY_FEE_FLOOR_WEI
  return addDecimalString(
    multiplyDecimalString('2', fees.baseFeePerGas),
    priority
  )
}

async function buildPublicClient(context: DepositPlanContext, chainId: number) {
  const rpcUrls = await context.lifi.getRpcUrlsByChainId(chainId)
  return createPublicClient({
    transport: fallback(rpcUrls.map((url) => http(url))),
  })
}

/** @throws {PerpsError} `SDKError` when the chain reports no base fee. */
async function getGasFees(
  context: DepositPlanContext,
  chainId: number
): Promise<GasChainFees> {
  const client = await buildPublicClient(context, chainId)
  const [block, maxPriorityFeePerGas] = await Promise.all([
    client.getBlock(),
    client.estimateMaxPriorityFeePerGas(),
  ])
  if (block.baseFeePerGas === null) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `Chain ${chainId} reports no base fee, so the venue deposit gas cannot be priced.`
    )
  }
  return {
    baseFeePerGas: block.baseFeePerGas.toString(),
    maxPriorityFeePerGas: maxPriorityFeePerGas.toString(),
  }
}

async function getNativeBalance(
  context: DepositPlanContext,
  chainId: number,
  address: Address
): Promise<DecimalString> {
  const client = await buildPublicClient(context, chainId)
  return (await client.getBalance({ address })).toString()
}

async function getSourceBalance(
  context: DepositPlanContext,
  source: DepositSource,
  address: Address
): Promise<DecimalString> {
  if (source.tokenAddress.toLowerCase() === zeroAddress) {
    return getNativeBalance(context, source.chainId, address)
  }
  const client = await buildPublicClient(context, source.chainId)
  const balance = await client.readContract({
    address: source.tokenAddress as Address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [address],
  })
  return balance.toString()
}

/**
 * The larger of the LI.FI gas suggestion and the declared venue-deposit gas
 * at the live fees, valued at the suggestion's native price or at the LI.FI
 * native token price. `undefined` when neither source names an amount.
 */
async function resolveGasRequirement(
  context: DepositPlanContext,
  chainId: number,
  units: VenueDepositGasUnits | undefined,
  options?: SDKRequestOptions
): Promise<GasRequirement | undefined> {
  const [recommendation, fees] = await Promise.all([
    getGasRecommendation(context.sdk, { chainId }, options),
    units ? getGasFees(context, chainId) : undefined,
  ])
  const suggestion = recommendation.available
    ? recommendation.recommended
    : undefined
  if (units === undefined || fees === undefined) {
    return suggestion
  }
  const requiredWei = multiplyDecimalString(
    String(units.approve + units.deposit),
    calculateDepositFeePerGas(fees)
  )
  if (
    suggestion &&
    !isDecimalStringGreaterThan(requiredWei, suggestion.amount)
  ) {
    return suggestion
  }
  if (suggestion) {
    return {
      amount: requiredWei,
      amountUsd: divideDecimalString(
        multiplyDecimalString(suggestion.amountUsd, requiredWei),
        suggestion.amount
      ),
    }
  }
  const native = await getToken(context.lifi, chainId, zeroAddress, options)
  return {
    amount: requiredWei,
    amountUsd: multiplyDecimalString(
      scaledIntegerToDecimalString(requiredWei, native.decimals),
      native.priceUSD
    ),
  }
}

/**
 * The first route that LI.FI recommends and that uses no bridge in
 * {@link DEPOSIT_DENIED_BRIDGES}. The request already denies those bridges;
 * this check does not trust the reply.
 *
 * @throws {PerpsError} `RouteNotFound` when LI.FI offers no route, or only
 *   routes that use a denied bridge.
 */
async function getRecommendedRoute(
  context: DepositPlanContext,
  request: RoutesRequest,
  options?: SDKRequestOptions
): Promise<Route> {
  const { routes } = await getRoutes(context.lifi, request, options)
  const route = routes.find((candidate) => !findDeniedBridge(candidate))
  if (route === undefined) {
    throw new PerpsError(
      PerpsErrorCode.RouteNotFound,
      `LI.FI found no route from ${request.fromTokenAddress} on chain ` +
        `${request.fromChainId} to ${request.toTokenAddress} on chain ${request.toChainId}.`
    )
  }
  return route
}

const buildRouteRequest = (
  source: DepositSource,
  target: AssetRef,
  fromAddress: Address,
  toAddress: Address
): RoutesRequest => ({
  fromChainId: source.chainId,
  fromTokenAddress: source.tokenAddress,
  fromAmount: source.amount,
  fromAddress,
  toChainId: target.chainId,
  toTokenAddress: target.address,
  toAddress,
  options: { bridges: { deny: [...DEPOSIT_DENIED_BRIDGES] } },
})

/**
 * The caller's route when it moves the request's source to its target, else
 * the recommended route.
 *
 * @throws {PerpsError} `ValidationError` when the caller's route moves another
 *   asset or amount, names another sender or recipient, or uses a bridge in
 *   {@link DEPOSIT_DENIED_BRIDGES}.
 */
async function resolveDepositRoute(
  context: DepositPlanContext,
  request: RoutesRequest,
  route: Route | undefined,
  options?: SDKRequestOptions
): Promise<Route> {
  if (route === undefined) {
    return getRecommendedRoute(context, request, options)
  }
  const matches =
    route.fromChainId === request.fromChainId &&
    route.fromToken.address.toLowerCase() ===
      request.fromTokenAddress.toLowerCase() &&
    route.fromAmount === request.fromAmount &&
    route.toChainId === request.toChainId &&
    route.toToken.address.toLowerCase() ===
      request.toTokenAddress.toLowerCase() &&
    (route.toAddress ?? route.fromAddress)?.toLowerCase() ===
      request.toAddress?.toLowerCase() &&
    (route.fromAddress === undefined ||
      route.fromAddress.toLowerCase() === request.fromAddress?.toLowerCase())
  if (!matches) {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      `Route '${route.id}' does not move the deposit source to its destination.`
    )
  }
  const denied = findDeniedBridge(route)
  if (denied !== undefined) {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      `Route '${route.id}' uses the denied bridge '${denied}'.`
    )
  }
  return route
}

/**
 * A refuel step when the wallet holds less native gas on `gas.chainId` than
 * the requirement, sized to the deficit in the source token. A source that is
 * the gas token itself spends `source.amount` out of that native balance.
 *
 * @throws {PerpsError} `InsufficientBalance` when a gas-token source leaves too
 *   little gas, or when the wallet cannot pay the refuel beside
 *   `source.amount`. `SDKError` when the deficit cannot be valued.
 */
async function resolveRefuelStep(
  context: DepositPlanContext,
  params: PlanDepositParams,
  gas: AssetRef,
  units: VenueDepositGasUnits | undefined,
  options?: SDKRequestOptions
): Promise<DepositStepRefuel | undefined> {
  const requirement = await resolveGasRequirement(
    context,
    gas.chainId,
    units,
    options
  )
  if (requirement === undefined) {
    return undefined
  }
  const { source } = params
  const sourceIsGas = sameAsset(source, gas)
  const nativeBalance = await getNativeBalance(
    context,
    gas.chainId,
    params.address
  )
  const balance = sourceIsGas
    ? subtractDecimalString(nativeBalance, source.amount)
    : nativeBalance
  if (!isDecimalStringGreaterThan(requirement.amount, balance)) {
    return undefined
  }
  if (sourceIsGas) {
    throw new PerpsError(
      PerpsErrorCode.InsufficientBalance,
      `Depositing ${source.amount} of the native token on chain ${gas.chainId} ` +
        `leaves less than the ${requirement.amount} the deposit needs for gas. ` +
        'Deposit a smaller amount.'
    )
  }
  const token = await getToken(
    context.lifi,
    source.chainId,
    source.tokenAddress,
    options
  )
  const amount = calculateRefuelAmount({
    recommendedAmount: requirement.amount,
    recommendedUsd: requirement.amountUsd,
    nativeBalance: balance,
    priceUsd: token.priceUSD,
    decimals: token.decimals,
  })
  if (amount === undefined) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `The gas deficit on chain ${gas.chainId} cannot be valued in ${token.symbol}.`
    )
  }
  const refuelAmount = parseUnits(amount, token.decimals).toString()
  const sourceBalance = await getSourceBalance(context, source, params.address)
  if (
    isDecimalStringGreaterThan(
      addDecimalString(source.amount, refuelAmount),
      sourceBalance
    )
  ) {
    throw new PerpsError(
      PerpsErrorCode.InsufficientBalance,
      `The refuel needs ${refuelAmount} of ${token.symbol} beside the ` +
        `${source.amount} deposited, and the wallet holds ${sourceBalance}.`
    )
  }
  const route = await getRecommendedRoute(
    context,
    buildRouteRequest(
      { ...source, amount: refuelAmount },
      gas,
      params.address,
      params.address
    ),
    options
  )
  return { kind: 'refuel', route }
}

async function buildLifiSwapSteps(
  context: DepositPlanContext,
  params: PlanDepositParams,
  flow: DepositFlowLifiSwap,
  options?: SDKRequestOptions
): Promise<DepositStep[]> {
  const { source, address } = params
  if (flow.toAddress === undefined && sameAsset(source, flow.destination)) {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      'The source is the venue collateral itself, so there is nothing to deposit.'
    )
  }
  if (flow.toAddress === undefined || !sameAsset(source, flow.destination)) {
    const route = await resolveDepositRoute(
      context,
      buildRouteRequest(
        source,
        flow.destination,
        address,
        flow.toAddress ?? address
      ),
      params.route,
      options
    )
    return [{ kind: 'lifiSwap', route }]
  }
  const refuel = await resolveRefuelStep(
    context,
    params,
    { chainId: flow.destination.chainId, address: zeroAddress },
    undefined,
    options
  )
  return [
    ...(refuel ? [refuel] : []),
    {
      kind: 'rawTransfer',
      chainId: flow.destination.chainId,
      tokenAddress: flow.destination.address,
      amount: source.amount,
      toAddress: flow.toAddress,
    },
  ]
}

async function buildVenueDepositSteps(
  context: DepositPlanContext,
  params: PlanDepositParams,
  flow: DepositFlowVenueDepositPipeline,
  options?: SDKRequestOptions
): Promise<DepositStep[]> {
  const { source, address } = params
  const refuel = await resolveRefuelStep(
    context,
    params,
    flow.gasAsset,
    flow.gasUnits,
    options
  )
  const funding = sameAsset(source, flow.collateral)
    ? undefined
    : await resolveDepositRoute(
        context,
        buildRouteRequest(source, flow.collateral, address, address),
        params.route,
        options
      )
  return [
    ...(refuel ? [refuel] : []),
    ...(funding ? [{ kind: 'fundingSwap' as const, route: funding }] : []),
    {
      kind: 'venueDeposit',
      chainId: flow.chainId,
      tokenAddress: flow.collateral.address,
      amount: funding?.toAmountMin ?? source.amount,
    },
  ]
}

/**
 * The ordered steps that fund `params.address` at the plugin's venue from
 * `params.source`, from the venue's deposit flow, its account state, the
 * wallet's native gas, and LI.FI.
 *
 * @throws {PerpsError} `ValidationError` when `source.amount` is not a positive
 *   base-unit integer. `SDKError` when the plugin declares no deposit flow.
 */
export async function buildDepositPlan(
  context: DepositPlanContext,
  params: PlanDepositParams,
  options?: SDKRequestOptions
): Promise<DepositPlan> {
  const { amount } = params.source
  if (
    !BASE_UNITS_PATTERN.test(amount) ||
    amount.startsWith('-') ||
    isDecimalStringZero(amount)
  ) {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      `Invalid \`source.amount\`: '${amount}' is not a positive base-unit integer.`
    )
  }
  const { plugin } = context
  const flow = await plugin.getDepositFlow?.(
    { address: params.address },
    options
  )
  if (flow === undefined) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `Provider '${plugin.type}' declares no deposit flow.`
    )
  }
  if (flow.kind === 'setupRequired') {
    return { kind: 'setupRequired', setup: flow.setup }
  }
  const [accountExists, steps] = await Promise.all([
    plugin.accountExists({ address: params.address }, options),
    flow.kind === 'lifiSwap'
      ? buildLifiSwapSteps(context, params, flow, options)
      : buildVenueDepositSteps(context, params, flow, options),
  ])
  return {
    kind: 'ready',
    provider: params.provider,
    address: params.address,
    flow,
    createsAccount: !accountExists,
    steps,
  }
}
