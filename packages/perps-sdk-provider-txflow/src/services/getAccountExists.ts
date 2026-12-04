import type { SDKRequestOptions } from '@lifi/perps-sdk'
import type { Address } from '@lifi/perps-types'
import { readInfo, type TxflowContext } from '../context.js'
import type { TxflowLedgerUpdate, TxflowPage } from '../types/wire.js'

/** @public */
export interface GetAccountExistsParams {
  address: Address
}

/**
 * Whether a TxFlow account exists for `address`: TxFlow creates the account at
 * its first credit, and every credit (a Bridge2 deposit or a token send)
 * writes a ledger row. A fully withdrawn account keeps its rows. TxFlow refuses
 * the setup approvals of an address without an account.
 *
 * @public
 */
export const getAccountExists = async (
  context: TxflowContext,
  params: GetAccountExistsParams,
  opts?: SDKRequestOptions
): Promise<boolean> => {
  const page = await readInfo<TxflowPage<TxflowLedgerUpdate>>(
    context,
    'userNonFundingLedgerUpdates',
    params.address,
    { limit: 1 },
    opts
  )
  return page.data.length > 0
}
