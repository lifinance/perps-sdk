import { OrderSide } from '@lifi/perps-types'
import type { ExtendedOrder } from '../types/wire.js'

/** Map an Extended order or trade side to {@link OrderSide}. @public */
export const mapSide = (side: ExtendedOrder['side']): OrderSide =>
  side === 'BUY' ? OrderSide.BUY : OrderSide.SELL
