import { createMemoryStorage } from '@lifi/perps-sdk'
import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  feed,
  makeProvider,
  OTHER_ADDR,
  RAW_ORDER,
  RAW_POSITION,
  SESSION_KEY,
  seededBothStorage,
  seededStorage,
  stubConnectingSocket,
  stubSocket,
  TEST_ADDR,
  validToken,
} from '../../test/OndoWsProviderFixtures.js'

describe('OndoWsProvider', () => {
  describe('venue authentication rejection', () => {
    const rejection = {
      type: 'error',
      msg: 'error parsing jwt: token signature is invalid: signing method HS256 is invalid',
    }

    it('rejects the initial login without an error callback and preserves a newer session', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      send.mockImplementation(() => {})
      const onError = vi.fn()
      const opening = p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const result = expect(opening).rejects.toMatchObject({
        code: PerpsErrorCode.Unauthorized,
      })
      await vi.waitFor(() =>
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
        )
      )
      await storage.set(SESSION_KEY, JSON.stringify(validToken('jwt-new')))
      feed(p, rejection)
      await result
      expect(onError).not.toHaveBeenCalled()
      expect(JSON.parse((await storage.get(SESSION_KEY)) ?? '{}').token).toBe(
        'jwt-new'
      )
      p.close()
    })

    it('stops all registered private channels without changing public socket status', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      const errors = [vi.fn(), vi.fn(), vi.fn()]
      const data = vi.fn()
      const status = vi.fn()
      const release = await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        data,
        status,
        errors[0]
      )
      await p.subscribe(
        { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
        data,
        undefined,
        errors[1]
      )
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        data,
        undefined,
        errors[2]
      )
      const publicData = vi.fn()
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'orderbook', dex: 'ondo', marketId: 'AAPL-USD.P' },
        publicData,
        undefined,
        publicError
      )
      feed(p, rejection)
      feed(p, rejection)
      await vi.waitFor(() => expect(errors[0]).toHaveBeenCalledTimes(1))
      for (const listener of errors) {
        expect(listener).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
        )
      }
      await vi.waitFor(async () =>
        expect(await storage.get(SESSION_KEY)).toBeNull()
      )
      feed(p, { type: 'update', channel: 'ordersPerps', data: [RAW_ORDER] })
      expect(data).not.toHaveBeenCalled()
      feed(p, {
        type: 'update',
        channel: 'depthBooksPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            bids: [],
            asks: [],
            time: '2026-01-01T00:00:00Z',
          },
        ],
      })
      expect(publicData).toHaveBeenCalledTimes(1)
      expect(publicError).not.toHaveBeenCalled()
      expect(status.mock.calls).toEqual([['connected']])
      send.mockClear()
      const replay = Reflect.get(p, 'replaySubs').bind(p)
      await replay()
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw).channel)).toEqual([
        'depthBooksPerps',
      ])
      await storage.set(SESSION_KEY, JSON.stringify(validToken('jwt-new')))
      const restored = vi.fn()
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        restored
      )
      release()
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })
      expect(restored).toHaveBeenCalledTimes(1)
      expect(data).not.toHaveBeenCalled()
      p.close()
    })

    it.each([
      'account already has too many connections',
      'already logged in on this connection',
    ])('does not evict a session for the connection error "%s"', async (msg) => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      send.mockImplementation((raw: string) => {
        if (JSON.parse(raw).op === 'login') {
          queueMicrotask(() => feed(p, { type: 'error', msg }))
        }
      })
      const onError = vi.fn()
      await expect(
        p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn(),
          undefined,
          onError
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.ThirdPartyError })
      expect(await storage.get(SESSION_KEY)).not.toBeNull()
      expect(onError).not.toHaveBeenCalled()
      p.close()
    })

    it('rejects a login without an acknowledgement as a timeout and keeps the session', async () => {
      vi.useFakeTimers()
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      send.mockImplementation(() => {})
      const onError = vi.fn()
      const opening = p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      await vi.waitFor(() =>
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
        )
      )
      expect((p as any).loginAttempt).toBeDefined()
      const result = expect(opening).rejects.toMatchObject({
        code: PerpsErrorCode.TimeoutError,
      })
      await vi.advanceTimersByTimeAsync(10_000)
      await result
      expect(onError).not.toHaveBeenCalled()
      expect((p as any).rws.reconnect).toHaveBeenCalledTimes(1)
      expect((p as any).wireSubs.size).toBe(0)
      expect(await storage.get(SESSION_KEY)).not.toBeNull()
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      feed(p, { type: 'loggedIn', msg: 'Login successful' })
      feed(p, rejection)
      expect(log).toHaveBeenCalledTimes(1)
      expect(await storage.get(SESSION_KEY)).not.toBeNull()
      log.mockRestore()
      p.close()
    })

    it('stops the acknowledgement timer once the venue accepts the login', async () => {
      vi.useFakeTimers()
      const storage = seededStorage()
      const p = makeProvider(storage)
      stubSocket(p)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      await vi.advanceTimersByTimeAsync(10_000)
      expect(onError).not.toHaveBeenCalled()
      expect((p as any).rws.reconnect).not.toHaveBeenCalled()
      expect((p as any).wireSubs.has('positionsPerps')).toBe(true)
      p.close()
    })

    it('ignores a jwt rejection frame without a pending login', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      stubSocket(p)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderbook', dex: 'ondo', marketId: 'AAPL-USD.P' },
        vi.fn(),
        undefined,
        onError
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      feed(p, rejection)
      expect(log).toHaveBeenCalledTimes(1)
      expect(onError).not.toHaveBeenCalled()
      expect(await storage.get(SESSION_KEY)).not.toBeNull()
      log.mockRestore()
      p.close()
    })

    it('delivers a login rejection after registration on a connecting socket', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubConnectingSocket(p)
      send.mockImplementation(() => {})
      const onError = vi.fn()
      const release = await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const replay = Reflect.get(p, 'replaySubs').call(p)
      await vi.waitFor(() =>
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
        )
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      feed(p, rejection)
      await replay
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
      )
      release()
      feed(p, rejection)
      expect(onError).toHaveBeenCalledTimes(1)
      log.mockRestore()
      p.close()
    })

    it('keeps missing sessions on the initial SetupRequired route', async () => {
      const p = makeProvider(createMemoryStorage())
      stubSocket(p)
      const onError = vi.fn()
      await expect(
        p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn(),
          undefined,
          onError
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
      expect(onError).not.toHaveBeenCalled()
      p.close()
    })
  })

  describe('authenticated channels', () => {
    it('logs in with the stored session JWT before the first private subscribe', async () => {
      const p = makeProvider()
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      expect(send.mock.calls[0][0]).toBe(
        JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
      )
      expect(send.mock.calls[1][0]).toBe(
        JSON.stringify({ op: 'subscribe', channel: 'ordersPerps' })
      )
      p.close()
    })

    it('logs in only once per connection across private channels', async () => {
      const p = makeProvider()
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      const logins = send.mock.calls.filter((c) =>
        String(c[0]).includes('"op":"login"')
      )
      expect(logins).toHaveLength(1)
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ op: 'subscribe', channel: 'positionsPerps' })
      )
      p.close()
    })

    it('throws SetupRequired when no session token is stored', async () => {
      const p = makeProvider(createMemoryStorage())
      stubSocket(p)

      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SetupRequired,
        message: expect.stringMatching(/No Ondo session/),
      })
      p.close()
    })

    it('rejects a second authenticated address on the same connection', async () => {
      // Both addresses hold a session, so the one-address guard — not the
      // session guard ahead of it — is what rejects the second subscribe.
      const p = makeProvider(seededBothStorage())
      stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      await expect(
        p.subscribe(
          { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
          vi.fn()
        )
      ).rejects.toThrow(/address/i)
      p.close()
    })

    it('rebinds to a new address after the previous one unsubscribes to zero, logging in afresh', async () => {
      const p = makeProvider(seededBothStorage())
      const send = stubSocket(p)

      const unsubscribeA = await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      // Release all of A's authenticated channels (unsubscribe-to-zero).
      unsubscribeA()

      // B must reclaim the binding A released (still lingering in the base's
      // teardown window), cycle the connection, and log in cleanly — not throw
      // the one-address guard.
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
        vi.fn()
      )

      expect((p as any).rws.reconnect).toHaveBeenCalledTimes(1)
      const logins = send.mock.calls
        .map((c) => String(c[0]))
        .filter((c) => c.includes('"op":"login"'))
      expect(logins).toEqual([
        JSON.stringify({ op: 'login', args: { token: 'jwt-a' } }),
        JSON.stringify({ op: 'login', args: { token: 'jwt-b' } }),
      ])
      p.close()
    })

    it('rolls back the address binding when the login fails', async () => {
      // No stored session for TEST_ADDR → the login throws.
      const p = makeProvider(createMemoryStorage())
      stubSocket(p)

      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow(/session/i)

      // A failed login must not leave the connection bound to TEST_ADDR.
      expect((p as any).accountAddress).toBeUndefined()
      p.close()
    })
  })
})
