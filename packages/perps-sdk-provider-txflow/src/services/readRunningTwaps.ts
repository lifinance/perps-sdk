import { PerpsError } from '@lifi/perps-sdk'
import { type Address, PerpsErrorCode } from '@lifi/perps-types'
import type { TxflowTwapStatesFrame } from '../types/wire.js'

const SNAPSHOT_TIMEOUT_MS = 5_000

/** `https://host` serves the node stream at `wss://host/ws`. @internal */
export const txflowWsUrl = (apiUrl: string): string =>
  `${apiUrl.replace(/^http(s?):\/\//, 'ws$1://')}/ws`

/**
 * Read the user's running TWAPs. TxFlow has no `/info` read for them, only the
 * `/ws` `twapStates` channel, which sends every running TWAP on subscribe. This
 * opens a socket, takes that first frame and closes.
 *
 * @throws {PerpsError} `ThirdPartyError` when the socket fails or sends no
 *   frame in time.
 * @internal
 */
export const readRunningTwaps = (
  apiUrl: string,
  user: Address,
  timeoutMs = SNAPSHOT_TIMEOUT_MS
): Promise<TxflowTwapStatesFrame['states']> =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(txflowWsUrl(apiUrl))
    const fail = (reason: string) => {
      clearTimeout(timer)
      ws.close()
      reject(
        new PerpsError(
          PerpsErrorCode.ThirdPartyError,
          `TxFlow twapStates read failed: ${reason}`
        )
      )
    }
    const timer = setTimeout(() => fail('no snapshot in time'), timeoutMs)
    ws.onerror = () => fail('socket error')
    ws.onopen = () => {
      const subscription = { type: 'twapStates', user: user.toLowerCase() }
      ws.send(
        JSON.stringify({
          method: 'subscribe',
          type: 'twapStates',
          subscription,
        })
      )
    }
    ws.onmessage = (event) => {
      let message: { channel?: string; data?: TxflowTwapStatesFrame }
      try {
        message = JSON.parse(String(event.data))
      } catch {
        fail('unreadable frame')
        return
      }
      if (
        message.channel !== 'twapStates' ||
        !Array.isArray(message.data?.states)
      ) {
        return
      }
      clearTimeout(timer)
      ws.onerror = null
      ws.close()
      resolve(message.data.states)
    }
  })
