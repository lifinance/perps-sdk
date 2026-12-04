// biome-ignore-all lint/performance/noBarrelFile: package public entry point.
// biome-ignore-all lint/performance/noReExportAll: package public entry point.

/**
 * `@lifi/perps-sdk` — the public entry point. Exports `createPerpsClient` and
 * `PerpsClient` (the primary API), the WebSocket `PerpsWsClient`, the pure
 * calculation/parsing/order helpers, and re-exports the shared `@lifi/perps-types`.
 *
 * @packageDocumentation
 * @public
 */

export * from '@lifi/perps-types'
export {
  createPerpsClient,
  DEFAULT_API_URL,
} from './client/createPerpsClient.js'
export { DEPOSIT_RUN_MAX_AGE_MS } from './client/depositRunRecord.js'
export {
  PerpsClient,
  SETUP_STALE_ERROR_CODES,
} from './client/PerpsClient.js'
export { requireProvider } from './client/requireProvider.js'
export {
  absDecimalString,
  addDecimalString,
  addDecimalStrings,
  divideDecimalString,
  divideDecimalStringRoundDown,
  multiplyDecimalString,
  safeAbsDecimalString,
  safeAddDecimalString,
  safeAddDecimalStrings,
  safeDivideDecimalString,
  safeDivideDecimalStringRoundDown,
  safeMultiplyDecimalString,
  safeSubtractDecimalString,
  subtractDecimalString,
} from './decimal/arithmetic.js'
export {
  compareDecimalStrings,
  isDecimalStringEqual,
  isDecimalStringGreaterThan,
  isDecimalStringInteger,
  isDecimalStringZero,
  safeCompareDecimalStrings,
  safeIsDecimalStringEqual,
  safeIsDecimalStringGreaterThan,
  safeIsDecimalStringInteger,
  safeIsDecimalStringZero,
} from './decimal/compare.js'
export type { DecimalRounding } from './decimal/convert.js'
export {
  decimalStringToScaledInteger,
  numberToDecimalString,
  roundDecimalString,
  roundDecimalStringToIncrement,
  safeDecimalStringToScaledInteger,
  safeNumberToDecimalString,
  safeRoundDecimalString,
  safeScaledIntegerToDecimalString,
  scaledIntegerToDecimalString,
} from './decimal/convert.js'
export type {
  CompactNumberOptions,
  CompactUsdOptions,
  FormatOptions,
  NumberFormatOptions,
  RoundingMode,
} from './decimal/format.js'
export {
  formatCompactNumber,
  formatCompactUsd,
  formatNumber,
  formatPrice,
  formatSignedPercent,
  formatSignedUsd,
  formatUsd,
} from './decimal/format.js'
export {
  decimalStringToNumber,
  isDecimalString,
  isUnsignedDecimalString,
  isUnsignedIntegerString,
  safeDecimalStringToNumber,
  safeUnknownToDecimalString,
  unknownToDecimalString,
} from './decimal/parse.js'
export { PerpsErrorMessage } from './errors/constants.js'
export { PerpsError } from './errors/PerpsError.js'
export {
  PerpsExecutionError,
  rethrowWithKnownResults,
} from './errors/PerpsExecutionError.js'
export {
  buildFill,
  calculateAverageFillPrice,
  calculateFillClosedSize,
  classifyFillFromPosition,
  FillClassification,
} from './math/fills.js'
export {
  annualizeFundingRate,
  safeAnnualizeFundingRate,
} from './math/funding.js'
export type { LeverageSource } from './math/leverage.js'
export {
  isLeverageEqualToSetting,
  resolveExactLeverage,
  safeResolveExactLeverage,
  validateInitialMarginFractionBps,
} from './math/leverage.js'
export type { ExpectedPnl } from './math/order.js'
export {
  buildQuote,
  calculateExpectedPnl,
  calculateOrderbookWalk,
  calculateRealizedPnlPercent,
  calculateSize,
  calculateSlippagePrice,
  calculateTriggerPercent,
  calculateTriggerPrice,
  estimateFees,
  estimateRealizedPnl,
  resolveCloseSize,
  resolveMatchingPosition,
  safeBuildQuote,
  safeCalculateExpectedPnl,
  safeCalculateOrderbookWalk,
  safeCalculateRealizedPnlPercent,
  safeCalculateSize,
  safeCalculateSlippagePrice,
  safeCalculateTriggerPercent,
  safeCalculateTriggerPrice,
  safeEstimateFees,
  safeEstimateRealizedPnl,
  safeResolveCloseSize,
} from './math/order.js'
export type { PortfolioHistoryWindow } from './math/portfolioHistory.js'
export { buildPortfolioHistoryWindow } from './math/portfolioHistory.js'
export {
  buildPosition,
  calculateEffectiveLeverage,
  calculateInitialMarginRoe,
  calculateLiquidationDistance,
  calculateNotionalValue,
  calculatePositionRoe,
  calculateRealizedPnl,
  calculateRequiredMargin,
  calculateRoe,
  calculateUnrealizedPnl,
  estimateAverageEntryPrice,
  estimateLiquidationPrice,
  estimateLiquidationPriceAtMarketRate,
  estimateNewLeverage,
  estimateOrderLiquidationPrice,
  estimateUnrealizedPnl,
  isPositionMarginAdjustable,
  isPositionMarginRemovable,
  remarkPositionRoe,
  remarkPositionValues,
  safeCalculateEffectiveLeverage,
  safeCalculateInitialMarginRoe,
  safeCalculateLiquidationDistance,
  safeCalculateNotionalValue,
  safeCalculateRealizedPnl,
  safeCalculateRequiredMargin,
  safeCalculateRoe,
  safeCalculateUnrealizedPnl,
  safeEstimateAverageEntryPrice,
  safeEstimateLiquidationPrice,
  safeEstimateLiquidationPriceAtMarketRate,
  safeEstimateNewLeverage,
  safeEstimateOrderLiquidationPrice,
  safeEstimateUnrealizedPnl,
  safeWouldImmediatelyLiquidate,
  wouldImmediatelyLiquidate,
} from './math/position.js'
// Registries
export {
  AssetRegistry,
  getAssetRegistry,
  toAssetDisplay,
} from './registry/assetRegistry.js'
export type { DefaultMarketProvider } from './registry/marketRegistry.js'
export {
  DEFAULT_MARKET_ID,
  getDefaultMarketId,
  getMarketRegistry,
  isActiveMarket,
  MarketRegistry,
  toMarketDisplay,
  toPerpsMarketDisplay,
} from './registry/marketRegistry.js'
// Services
export type { CreateActionParams } from './services/createAction.js'
export { createAction } from './services/createAction.js'
export type { ExecuteActionParams } from './services/executeAction.js'
export { executeAction } from './services/executeAction.js'
export type { GetAccountParams } from './services/getAccount.js'
export { getAccount } from './services/getAccount.js'
export type { GetActivityParams } from './services/getActivity.js'
export { getActivity } from './services/getActivity.js'
export type { GetAssetsParams } from './services/getAssets.js'
export { getAssets } from './services/getAssets.js'
export type { GetFillsParams } from './services/getFills.js'
export { getFills } from './services/getFills.js'
export type { GetFundingAveragesParams } from './services/getFundingAverages.js'
export { getFundingAverages } from './services/getFundingAverages.js'
export type { GetFundingHistoryParams } from './services/getFundingHistory.js'
export { getFundingHistory } from './services/getFundingHistory.js'
export type { GetGasRecommendationParams } from './services/getGasRecommendation.js'
export {
  getGasRecommendation,
  LIFI_API_URL,
} from './services/getGasRecommendation.js'
export type { GetMarketParams } from './services/getMarket.js'
export { getMarket } from './services/getMarket.js'
export type { GetMarketsParams } from './services/getMarkets.js'
export { getMarkets } from './services/getMarkets.js'
export type { GetMarketsContextParams } from './services/getMarketsContext.js'
export { getMarketsContext } from './services/getMarketsContext.js'
export { getMeta } from './services/getMeta.js'
export type { GetOhlcvParams } from './services/getOhlcv.js'
export { getOhlcv } from './services/getOhlcv.js'
export type { GetOrderParams } from './services/getOrder.js'
export { getOrder } from './services/getOrder.js'
export type { GetOrderbookParams } from './services/getOrderbook.js'
export { getOrderbook } from './services/getOrderbook.js'
export type { GetOrdersParams } from './services/getOrders.js'
export { getOrders } from './services/getOrders.js'
export type { GetPositionsParams } from './services/getPositions.js'
export { getPositions } from './services/getPositions.js'
export { getProviders } from './services/getProviders.js'
export type { GetQuoteParams } from './services/getQuote.js'
export { getQuote } from './services/getQuote.js'
export type { GetReferralActivityParams } from './services/getReferralActivity.js'
export { getReferralActivity } from './services/getReferralActivity.js'
export type { GetReferralStatusParams } from './services/getReferralStatus.js'
export { getReferralStatus } from './services/getReferralStatus.js'
export { getTermsAcceptance } from './services/getTermsAcceptance.js'
export { resolveQuote, resolveQuoteMarket } from './services/resolveQuote.js'
export {
  QUOTE_THROTTLE_MS,
  resolveSubscribeQuote,
} from './services/resolveSubscribeQuote.js'
export {
  type AgentKey,
  type AgentKeyMethods,
  AgentKeyStore,
  type AgentKeyStoreOptions,
  agentKeyMethods,
  getAgentToRevoke,
  removeAgentOnRevoke,
} from './storage/AgentKeyStore.js'
export { localStorageAdapter } from './storage/encryptedStorage.js'
export {
  parseStoredRecord,
  readValidatedRecord,
} from './storage/parseStoredRecord.js'
export { createMemoryStorage } from './storage/storage.js'
export type { StorageAdapter } from './storage/types.js'
export { errorCodeFromStatus } from './transport/errorCodeFromStatus.js'
export type { FetchWithRetryOptions } from './transport/fetchWithRetry.js'
export {
  fetchWithRetry,
  isAbortError,
  isAbortRejection,
} from './transport/fetchWithRetry.js'
export type {
  ProviderRetryConfig,
  ResolvedRetryPolicy,
  RetryAttemptContext,
  RetryClassification,
  RetryClassifyContext,
  RetryConfig,
  RetryPolicy,
} from './transport/retryPolicy.js'
export {
  DISABLED_RETRY,
  LIFI_REQUEST_KEY,
  LIFI_RETRY_DEFAULTS,
  resolveRetryPolicy,
  VENUE_RETRY_DEFAULTS,
} from './transport/retryPolicy.js'
export type {
  BuildProviderSetupParams,
  CancelOrdersParams,
  CancelTwapOrderParams as ClientCancelTwapOrderParams,
  CreateReferralCodeActionParams,
  ExecuteDepositOptions,
  ExecuteMetaActionParams,
  GetAccountResult,
  GetDepositFlowParams,
  GetDepositStatusParams,
  GetMarginHealthParams,
  GetPendingDepositParams,
  GetPortfolioHistoryParams,
  GetSetupParams,
  GetWithdrawableBalancesParams,
  GetWithdrawalTypesParams,
  GetWithdrawFlowParams,
  ModifyOrdersParams,
  PerpsClientOptions,
  PerpsConfig,
  PlaceOrderParams as ClientPlaceOrderParams,
  PlaceTriggerOrderParams as ClientPlaceTriggerOrderParams,
  PlaceTwapOrderParams as ClientPlaceTwapOrderParams,
  PlanDepositParams,
  ProviderSetup,
  SendAssetActionParams,
  SetupChecklistItem,
  SetupStaleEvent,
  SetupStaleListener,
  SubmitOnboardingParams,
  WithdrawParams,
} from './types/api.js'
export type {
  PerpsBaseConfig,
  PerpsClientSigner,
  RequestInterceptor,
  SDKRequestOptions,
  SwitchChainHook,
} from './types/config.js'
export type {
  DeclaredDepositAsset,
  DepositFlow,
  DepositFlowLifiSwap,
  DepositFlowSetupRequired,
  DepositFlowVenueDepositPipeline,
  DepositPlan,
  DepositPlanReady,
  DepositPlanSetupRequired,
  DepositSource,
  DepositStep,
  DepositStepFundingSwap,
  DepositStepLifiSwap,
  DepositStepRawTransfer,
  DepositStepRefuel,
  DepositStepVenueDeposit,
  VenueDepositGasUnits,
} from './types/deposit.js'
export type {
  DepositRunPhase,
  DepositRunState,
  DepositStepState,
  DepositStepStatus,
} from './types/depositRun.js'
export type {
  ActionSignerContribution,
  LiquidationEstimateParams,
  PerpsProvider,
  PerpsProviderPlugin,
  PerpsSDKClient,
  ProviderAccountExistsParams,
  ProviderGetAccountParams,
  ProviderGetActivityParams,
  ProviderGetAvailableToTradeParams,
  ProviderGetDepositFlowParams,
  ProviderGetDepositStatusParams,
  ProviderGetFillsParams,
  ProviderGetMarginHealthParams,
  ProviderGetMarketSettingsParams,
  ProviderGetOrderParams,
  ProviderGetOrdersParams,
  ProviderGetPortfolioHistoryParams,
  ProviderGetPositionsParams,
  ProviderGetQuoteParams,
  ProviderGetWithdrawableBalancesParams,
  ProviderGetWithdrawalTypesParams,
  ProviderGetWithdrawFlowParams,
  QuoteListener,
  SignActionProgress,
  SignActionsContext,
  SignActionsResult,
} from './types/provider.js'
export type {
  ProviderWithdrawableBalance,
  WithdrawableBalance,
  WithdrawalSourceTypes,
  WithdrawalTypeOption,
  WithdrawFlow,
  WithdrawFlowReady,
  WithdrawFlowSetupRequired,
} from './types/withdrawal.js'
export { isSubmittedOrAccepted } from './utils/actionResult.js'
export { paginateActivity } from './utils/activityPaging.js'
export { assertNever } from './utils/assertNever.js'
export { requireProviderCollateralAsset } from './utils/collateralAsset.js'
export { createSafeFunction } from './utils/createSafeFunction.js'
export {
  ARBITRUM_NATIVE_GAS,
  ARBITRUM_USDC,
  ETHEREUM_NATIVE_GAS,
  ETHEREUM_USDC,
  HYPERLIQUID_USDC,
  LIGHTER_USDC,
  ROBINHOOD_NATIVE_GAS,
  ROBINHOOD_USDG,
} from './utils/depositAssets.js'
export {
  ExplorerChainId,
  explorerTxUrl,
  explorerTxUrlFromBase,
} from './utils/explorer.js'
export { isSpotCategory } from './utils/marketCategory.js'
export {
  snapPriceToMarketGrid,
  snapSizeToMarketGrid,
} from './utils/marketGrid.js'
export {
  ACTIVE_ORDER_STATUSES,
  isActiveOrderStatus,
  isRegularOrder,
  isStopLossOrder,
  isTakeProfitOrder,
  isTpSlOrder,
  isTriggerOrder,
  isTwapOrder,
  orderSideLabel,
  triggerConditionFor,
} from './utils/orderClassification.js'
export {
  type ProviderContext,
  ProviderContextRef,
} from './utils/providerContext.js'
export {
  isSetupOptionFor,
  selectUserSetupActions,
} from './utils/setupActions.js'
export { signEip712ActionSteps } from './utils/signEip712ActionSteps.js'
export {
  signEvmTxActions,
  unconfirmedIndeterminateErrorText,
} from './utils/signEvmTxActions.js'
export {
  signTypedData,
  signTypedDataWithSigner,
} from './utils/signTypedData.js'
export {
  safeTimestampToIsoString,
  timestampToIsoString,
} from './utils/timestampToIsoString.js'
export { createWarnOnce, warnSkippedVenueRow } from './utils/warnOnce.js'
// Version
export { name, version } from './version.js'
export { cachePromise } from './websocket/cachePromise.js'
export type { DecodeChainMode } from './websocket/decodeChain.js'
export { DecodeChain } from './websocket/decodeChain.js'
export type {
  PerpsWsClientOptions,
  WsProviderFactory,
  WsProviderFactoryParams,
} from './websocket/PerpsWsClient.js'
export { PerpsWsClient } from './websocket/PerpsWsClient.js'
export type { ReconnectingWebSocketOptions } from './websocket/ReconnectingWebSocket.js'
export { ReconnectingWebSocket } from './websocket/ReconnectingWebSocket.js'
export type {
  EventForSubscription,
  SubscriptionErrorListener,
  SubscriptionListener,
  WsConnectionStatus,
  WsProvider,
  WsStatusListener,
} from './websocket/types.js'
export {
  WS_CHANNEL_TEARDOWN_LINGER_MS,
  WS_FRAME_ENRICHMENT_TIMEOUT_MS,
  WS_MARKETS_CONTEXT_INTERVAL_MS,
  WsProviderBase,
} from './websocket/WsProviderBase.js'
export { wsLog } from './websocket/wsLog.js'
export type {
  OrderAmounts,
  OrderAmountsInput,
} from './wire/orderAmounts.js'
export {
  calculateOrderAmounts,
  safeCalculateOrderAmounts,
} from './wire/orderAmounts.js'
export type { RefuelAmountInput } from './wire/refuel.js'
export {
  calculateRefuelAmount,
  REFUEL_FEE_MARGIN_PERCENT,
} from './wire/refuel.js'
export {
  safeSnapOrderPrice,
  snapOrderPrice,
  snapOrderSize,
} from './wire/snap.js'
export { calculateTransferable } from './wire/transferable.js'
export { calculateWithdrawMax } from './wire/withdraw.js'
