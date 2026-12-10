import {
  type ActionValidationRequest,
  isDecimalString,
  isDecimalStringEqual,
  isDecimalStringGreaterThan,
  PerpsError,
} from '@lifi/perps-sdk'
import {
  type ActionStep,
  ActionType,
  PerpsErrorCode,
  SigningMethod,
} from '@lifi/perps-types'
import { type Address, isAddress, isAddressEqual } from 'viem'
import { MAIN_MARKET_ID } from '../constants.js'
import type { HyperliquidContext } from '../context.js'
import {
  HL_PRIMARY_TYPE_SEND_ASSET,
  HL_PRIMARY_TYPE_WITHDRAW,
} from '../types/action.js'
import type { HlSpotMeta } from '../types/asset.js'
import { hlInfoOptions, infoRequest } from '../utils/infoClient.js'

const WITHDRAW_USDC_ASSET_ID = '0'

/** Bind a staged Hyperliquid transfer to the caller's request before signing. */
export async function validateHyperliquidTransferSteps(
  steps: readonly ActionStep[],
  address: Address,
  request: ActionValidationRequest | undefined,
  resolveContext: () => HyperliquidContext
): Promise<void> {
  const action = request?.action
  if (
    request === undefined ||
    (action !== ActionType.WITHDRAWAL && action !== ActionType.SEND_ASSET)
  ) {
    if (
      steps.some(
        (step) =>
          step.action === ActionType.WITHDRAWAL ||
          step.action === ActionType.SEND_ASSET ||
          ('typedData' in step &&
            (step.typedData?.primaryType === HL_PRIMARY_TYPE_WITHDRAW ||
              step.typedData?.primaryType === HL_PRIMARY_TYPE_SEND_ASSET))
      )
    ) {
      throw new PerpsError(
        PerpsErrorCode.ValidationError,
        'Hyperliquid returned a transfer without a transfer request.'
      )
    }
    return
  }

  const reject = (): never => {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      'Hyperliquid transfer does not match the requested transfer.'
    )
  }
  const [step] = steps
  if (
    steps.length !== 1 ||
    request.signingMethod !== SigningMethod.EIP712 ||
    step.action !== action ||
    !('typedData' in step) ||
    step.typedData == null
  ) {
    return reject()
  }
  const { primaryType, types, message } = step.typedData
  const isAssetSend = primaryType === HL_PRIMARY_TYPE_SEND_ASSET
  if (!isAssetSend && primaryType !== HL_PRIMARY_TYPE_WITHDRAW) {
    return reject()
  }
  const fields = types?.[primaryType]
  if (!Array.isArray(fields) || message == null) {
    return reject()
  }
  const destination: unknown = message.destination
  const amount: unknown = message.amount
  const params = request?.params
  if (
    params === undefined ||
    !('amount' in params) ||
    !isDecimalString(params.amount) ||
    !isDecimalStringGreaterThan(params.amount, '0') ||
    !isDecimalString(amount) ||
    !isDecimalStringEqual(amount, params.amount) ||
    !fields.some(
      (field) => field?.name === 'amount' && field.type === 'string'
    ) ||
    typeof destination !== 'string' ||
    !isAddress(destination, { strict: false }) ||
    !fields.some(
      (field) => field?.name === 'destination' && field.type === 'string'
    )
  ) {
    return reject()
  }

  let assetId: string | undefined
  if (action === ActionType.WITHDRAWAL) {
    if (
      !('destination' in params) ||
      !isAddressEqual(destination, params.destination)
    ) {
      return reject()
    }
    assetId = params.source?.asset.id
  } else {
    if (
      !isAssetSend ||
      !('collateral' in params) ||
      !isAddressEqual(destination, address) ||
      message.sourceDex !==
        (params.sourceDex === MAIN_MARKET_ID ? '' : params.sourceDex) ||
      message.destinationDex !==
        (params.destinationDex === MAIN_MARKET_ID
          ? ''
          : params.destinationDex) ||
      message.fromSubAccount !== ''
    ) {
      return reject()
    }
    assetId = params.collateral
  }
  if (assetId === undefined) {
    return
  }
  if (!isAssetSend) {
    if (assetId !== WITHDRAW_USDC_ASSET_ID) {
      return reject()
    }
    return
  }
  if (
    typeof message.token !== 'string' ||
    !fields.some((field) => field?.name === 'token' && field.type === 'string')
  ) {
    return reject()
  }
  const { client, apiUrl } = resolveContext()
  const spotMeta = await infoRequest<HlSpotMeta>(
    apiUrl,
    { type: 'spotMeta' },
    hlInfoOptions(client)
  )
  const token = spotMeta.tokens.find((entry) => String(entry.index) === assetId)
  if (
    token === undefined ||
    message.token !== `${token.name}:${token.tokenId}`
  ) {
    return reject()
  }
}
