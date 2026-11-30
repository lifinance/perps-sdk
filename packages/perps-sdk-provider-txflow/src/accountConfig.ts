import { PerpsError } from '@lifi/perps-sdk'
import type {
  AccountConfigSetting,
  SetupAction,
  TxflowAccountConfig,
} from '@lifi/perps-types'
import { ActionType, PerpsErrorCode } from '@lifi/perps-types'

function assertNever(value: never): never {
  throw new Error(
    `Unreachable: exhaustiveness check failed for value ${JSON.stringify(value)}`
  )
}

/**
 * Project one TxFlow setup descriptor. The setup steps have no parameters:
 * the backend decides which of them are still to do.
 */
function projectTxflowDescriptor(
  descriptor: SetupAction
): AccountConfigSetting {
  switch (descriptor.type) {
    case ActionType.APPROVE_AGENT:
    case ActionType.APPROVE_BUILDER_FEE:
    case ActionType.SET_REFERRAL:
      return { type: descriptor.type, values: [] }

    case ActionType.REVOKE_AGENT:
    case ActionType.ACCOUNT_MODE:
    case ActionType.APPROVE_INTEGRATOR:
    case ActionType.ACCOUNT_TYPE:
    case ActionType.SEND_ASSET:
    case ActionType.WITHDRAWAL:
    case ActionType.TRANSFER:
    case ActionType.PLACE_ORDER:
    case ActionType.PLACE_TRIGGER_ORDER:
    case ActionType.PLACE_TWAP_ORDER:
    case ActionType.CANCEL_ORDER:
    case ActionType.CANCEL_ALL_ORDERS:
    case ActionType.CANCEL_TWAP_ORDER:
    case ActionType.MODIFY_ORDER:
    case ActionType.UPDATE_LEVERAGE:
    case ActionType.UPDATE_POSITION_MARGIN:
    case ActionType.UPDATE_ASSET_COLLATERAL:
    case ActionType.REGISTER_API_KEY:
    case ActionType.APPROVE_READ_ONLY_TOKEN:
    case ActionType.SIWE_LOGIN:
    case ActionType.CREATE_DEPOSIT_ADDRESS:
    case ActionType.ADD_WITHDRAWAL_ADDRESS:
    case ActionType.ACCEPT_PROVIDER_TERMS:
    case ActionType.DEPOSIT:
    case ActionType.META_ACCEPT_TERMS:
    case ActionType.META_ONBOARD:
    case ActionType.META_CREATE_REFERRAL_CODE:
    case ActionType.SYNC_FEE_ATTRIBUTION:
    case ActionType.CREATE_ACCOUNT:
    case ActionType.REVOKE_API_KEY:
    case ActionType.REVOKE_BUILDER_FEE:
    case ActionType.REVOKE_SESSION_AGENT:
    case ActionType.REVOKE_INTEGRATOR:
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `TxFlow account-config mapper has no projection for descriptor ` +
          `type '${descriptor.type}': this ActionType is not valid on ` +
          'Provider.setup for TxFlow.'
      )

    default:
      return assertNever(descriptor.type)
  }
}

/**
 * Project the TxFlow setup descriptors. Gives one `AccountConfigSetting` per
 * descriptor, in `Provider.setup` order.
 *
 * @public
 */
export function projectTxflowConfigSettings(
  _config: TxflowAccountConfig,
  setup: SetupAction[]
): AccountConfigSetting[] {
  return setup.map(projectTxflowDescriptor)
}
