import { OrderSide } from '@lifi/perps-types'
import { TxflowSide } from '../types/wire.js'

/** The SDK side of a TxFlow order, fill or trade side. */
export const toOrderSide = (side: TxflowSide): OrderSide =>
  side === TxflowSide.BUY ? OrderSide.BUY : OrderSide.SELL
