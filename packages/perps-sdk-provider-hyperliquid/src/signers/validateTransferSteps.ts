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
  SPOT_CATEGORY_ID,
  type TypedDataParameter,
} from '@lifi/perps-types'
import {
  type Address,
  getTypesForEIP712Domain,
  isAddress,
  isAddressEqual,
  zeroAddress,
} from 'viem'
import { arbitrum } from 'viem/chains'
import type { HyperliquidContext } from '../context.js'
import {
  HL_PRIMARY_TYPE_SEND_ASSET,
  HL_PRIMARY_TYPE_WITHDRAW,
} from '../types/action.js'
import type { HlSpotMeta } from '../types/asset.js'
import { hlInfoOptions, infoRequest } from '../utils/infoClient.js'
import { resolvePerpsDexName } from '../utils/marketDisplay.js'

const WITHDRAW_USDC_ASSET_ID = '0'
const TRANSFER_DOMAIN = {
  name: 'HyperliquidSignTransaction',
  version: '1',
  chainId: arbitrum.id,
  verifyingContract: zeroAddress,
}
const TRANSFER_DOMAIN_FIELDS = getTypesForEIP712Domain({
  domain: TRANSFER_DOMAIN,
})
const TRANSFER_FIELDS = {
  [HL_PRIMARY_TYPE_WITHDRAW]: [
    { name: 'hyperliquidChain', type: 'string' },
    { name: 'destination', type: 'string' },
    { name: 'amount', type: 'string' },
    { name: 'time', type: 'uint64' },
  ],
  [HL_PRIMARY_TYPE_SEND_ASSET]: [
    { name: 'hyperliquidChain', type: 'string' },
    { name: 'destination', type: 'string' },
    { name: 'sourceDex', type: 'string' },
    { name: 'destinationDex', type: 'string' },
    { name: 'token', type: 'string' },
    { name: 'amount', type: 'string' },
    { name: 'fromSubAccount', type: 'string' },
    { name: 'nonce', type: 'uint64' },
  ],
}

const isMatchingFields = (
  fields: readonly TypedDataParameter[] | undefined,
  expected: readonly TypedDataParameter[]
): boolean =>
  Array.isArray(fields) &&
  fields.length === expected.length &&
  expected.every(
    ({ name, type }, index) =>
      fields[index]?.name === name && fields[index]?.type === type
  )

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
  const { domain, primaryType, types, message } = step.typedData
  const isAssetSend = primaryType === HL_PRIMARY_TYPE_SEND_ASSET
  if (!isAssetSend && primaryType !== HL_PRIMARY_TYPE_WITHDRAW) {
    return reject()
  }
  if (
    domain == null ||
    domain.name !== TRANSFER_DOMAIN.name ||
    domain.version !== TRANSFER_DOMAIN.version ||
    domain.chainId !== TRANSFER_DOMAIN.chainId ||
    domain.verifyingContract !== TRANSFER_DOMAIN.verifyingContract ||
    domain.salt !== undefined ||
    !isMatchingFields(types?.[primaryType], TRANSFER_FIELDS[primaryType]) ||
    (types?.EIP712Domain !== undefined &&
      !isMatchingFields(types.EIP712Domain, TRANSFER_DOMAIN_FIELDS)) ||
    message?.hyperliquidChain !== 'Mainnet'
  ) {
    return reject()
  }
  const destination: unknown = message.destination
  const amount: unknown = message.amount
  const params = request.params
  if (
    params === undefined ||
    !('amount' in params) ||
    !isDecimalString(params.amount) ||
    !isDecimalStringGreaterThan(params.amount, '0') ||
    !isDecimalString(amount) ||
    !isDecimalStringEqual(amount, params.amount) ||
    typeof destination !== 'string' ||
    !isAddress(destination, { strict: false })
  ) {
    return reject()
  }

  let assetId: string
  if (action === ActionType.WITHDRAWAL) {
    if (
      !('destination' in params) ||
      !isAddress(params.destination, { strict: false }) ||
      !isAddressEqual(destination, params.destination)
    ) {
      return reject()
    }
    const source = params.source
    // The default withdrawal is the native bridge operation, not a HyperCore send.
    if (!isAssetSend) {
      if (source !== undefined && source.asset.id !== WITHDRAW_USDC_ASSET_ID) {
        return reject()
      }
      return
    }
    if (
      source === undefined ||
      message.sourceDex !== resolvePerpsDexName(source.categoryId) ||
      message.destinationDex !== SPOT_CATEGORY_ID
    ) {
      return reject()
    }
    assetId = source.asset.id
  } else {
    if (
      !isAssetSend ||
      !('collateral' in params) ||
      !isAddress(address, { strict: false }) ||
      !isAddressEqual(destination, address) ||
      message.sourceDex !== resolvePerpsDexName(params.sourceDex) ||
      message.destinationDex !== resolvePerpsDexName(params.destinationDex)
    ) {
      return reject()
    }
    assetId = params.collateral
  }
  if (message.fromSubAccount !== '' || typeof message.token !== 'string') {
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
