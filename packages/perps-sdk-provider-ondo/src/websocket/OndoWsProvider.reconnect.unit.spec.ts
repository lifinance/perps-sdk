import {
  createMemoryStorage,
  WS_CHANNEL_TEARDOWN_LINGER_MS,
} from '@lifi/perps-sdk'
import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  feed,
  inject,
  makeProvider,
  marketsFetchMock,
  ONDO_MARKETS,
  OTHER_ADDR,
  RAW_ORDER,
  SESSION_KEY,
  seededBothStorage,
  seededStorage,
  stubConnectingSocket,
  stubSocket,
  TEST_ADDR,
  validToken,
} from '../../test/OndoWsProviderFixtures.js'

describe('OndoWsProvider', () => {
  it('keeps the connection alive with Ondo-framed pings', () => {
    const p = makeProvider()
    expect((p as any).rws.pingPayload).toBe('{"op":"ping"}')
    p.close()
  })

  describe('authenticated channels', () => {
    it('logs in again after the socket drops and reconnects', async () => {
      const p = makeProvider()
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      // Simulate a socket drop: the venue forgets the login with the
      // connection, so the next subscribe send must re-authenticate.
      for (const fn of (p as any).rws.listeners.close) {
        fn(1006, 'dropped')
      }
      await p.subscribe(
        { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      const logins = send.mock.calls.filter((c) =>
        String(c[0]).includes('"op":"login"')
      )
      expect(logins).toHaveLength(2)
      p.close()
    })

    it('rejects an account subscribe with no session while the socket is still connecting, leaving nothing to replay', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const p = makeProvider(createMemoryStorage())
      const send = stubConnectingSocket(p)

      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow(/session/i)

      expect((p as any).wireSubs.size).toBe(0)
      expect((p as any).accountAddress).toBeUndefined()

      // The open replay has no entry to retry, so nothing fails forever.
      await (p as any).replaySubs()
      expect(send).not.toHaveBeenCalled()
      expect(errSpy).not.toHaveBeenCalled()
      errSpy.mockRestore()
      p.close()
    })

    it('registers the account wire sub while connecting when a session exists, and sends it on the open replay', async () => {
      const p = makeProvider()
      const send = stubConnectingSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      expect(send).not.toHaveBeenCalled()
      expect([...(p as any).wireSubs.keys()]).toEqual(['ordersPerps'])

      await (p as any).replaySubs()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ op: 'subscribe', channel: 'ordersPerps' })
      )
      p.close()
    })

    it('reports a session lost before the open replay through the error callback and keeps public channels', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      const rws = Reflect.get(p, 'rws')
      const wireSubs: Map<string, unknown> = Reflect.get(p, 'wireSubs')
      const replay = Reflect.get(p, 'replaySubs').bind(p)
      const data = vi.fn()
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        data,
        undefined,
        onError
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'orderbook', dex: 'ondo', marketId: 'BTC-PERP' },
        vi.fn(),
        undefined,
        publicError
      )
      expect([...wireSubs.keys()]).toEqual([
        'ordersPerps',
        'depthBooksPerps:BTC-PERP',
      ])

      // The session goes away while the sub is registered, and the drop that
      // triggers the replay clears the connection's login.
      await storage.remove(SESSION_KEY)
      for (const fn of rws.listeners.close) {
        fn(1006, 'dropped')
      }
      send.mockClear()

      await replay()

      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          code: PerpsErrorCode.SetupRequired,
          message: expect.stringMatching(/No Ondo session/),
        })
      )
      expect(publicError).not.toHaveBeenCalled()
      expect(errSpy).not.toHaveBeenCalled()
      const ops = send.mock.calls.map(([raw]) => JSON.parse(raw))
      expect(ops).not.toContainEqual(expect.objectContaining({ op: 'login' }))
      expect(ops).toContainEqual({
        op: 'subscribe',
        channel: 'depthBooksPerps',
        markets: ['BTC-PERP'],
      })
      expect(ops).not.toContainEqual({
        op: 'subscribe',
        channel: 'ordersPerps',
      })
      expect([...wireSubs.keys()]).toEqual(['depthBooksPerps:BTC-PERP'])
      expect(rws.reconnect).not.toHaveBeenCalled()
      feed(p, { type: 'update', channel: 'ordersPerps', data: [RAW_ORDER] })
      expect(data).not.toHaveBeenCalled()

      send.mockClear()
      await replay()
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        { op: 'subscribe', channel: 'depthBooksPerps', markets: ['BTC-PERP'] },
      ])
      expect(onError).toHaveBeenCalledTimes(1)

      await storage.set(SESSION_KEY, JSON.stringify(validToken('jwt-new')))
      send.mockClear()
      const restored = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        restored
      )
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        { op: 'login', args: { token: 'jwt-new' } },
        { op: 'subscribe', channel: 'ordersPerps' },
      ])
      feed(p, { type: 'update', channel: 'ordersPerps', data: [RAW_ORDER] })
      expect(restored).toHaveBeenCalledTimes(1)
      expect(data).not.toHaveBeenCalled()
      errSpy.mockRestore()
      p.close()
    })

    it('clears the address binding on a socket drop so a different address binds afterwards', async () => {
      const p = makeProvider(seededBothStorage())
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      expect((p as any).accountAddress).toBe(TEST_ADDR.toLowerCase())

      // The venue forgets the login with the connection, so the binding must
      // reset on close — not just loginPromise.
      for (const fn of (p as any).rws.listeners.close) {
        fn(1006, 'dropped')
      }
      expect((p as any).accountAddress).toBeUndefined()

      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
        vi.fn()
      )
      expect((p as any).accountAddress).toBe(OTHER_ADDR.toLowerCase())
      const lastLogin = send.mock.calls
        .map((c) => String(c[0]))
        .filter((c) => c.includes('"op":"login"'))
        .at(-1)
      expect(lastLogin).toBe(
        JSON.stringify({ op: 'login', args: { token: 'jwt-b' } })
      )
      p.close()
    })

    it('does not cycle the connection when the session is lost between the open guard and the login', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      const rws = Reflect.get(p, 'rws')
      const wireSubs: Map<string, unknown> = Reflect.get(p, 'wireSubs')
      // The registry sync runs between the session guard and the login op.
      marketsFetchMock.mockImplementationOnce(async () => {
        await storage.remove(SESSION_KEY)
        return { markets: ONDO_MARKETS }
      })

      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })

      expect(send).not.toHaveBeenCalled()
      expect(rws.reconnect).not.toHaveBeenCalled()
      expect(Reflect.get(p, 'accountAddress')).toBeUndefined()
      expect(Reflect.get(p, 'authBindingRefs')).toBe(0)
      expect(wireSubs.size).toBe(0)
      p.close()
    })

    it('cycles the connection when the last private channel releases while the replay login awaits its acknowledgement', async () => {
      vi.useFakeTimers()
      const p = makeProvider()
      const send = stubSocket(p)
      const rws = Reflect.get(p, 'rws')
      const unsubscribe = await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      for (const fn of rws.listeners.close) {
        fn(1006, 'dropped')
      }
      // The venue answers no login on this connection until the test feeds it.
      send.mockImplementation(() => {})
      send.mockClear()

      const replay = Reflect.get(p, 'replaySubs').call(p)
      await vi.waitFor(() =>
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
        )
      )
      unsubscribe()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS)

      expect(rws.reconnect).toHaveBeenCalledTimes(1)
      expect(Reflect.get(p, 'wireSubs').size).toBe(0)
      feed(p, { type: 'loggedIn', msg: 'Login successful' })
      await replay
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        { op: 'login', args: { token: 'jwt-abc' } },
        { op: 'unsubscribe', channel: 'ordersPerps' },
      ])
      p.close()
    })
  })

  describe('protocol frames', () => {
    it('ignores acks and error frames without crashing', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:AAPL-USD.P', listener)

      feed(p, { type: 'pong' })
      feed(p, { type: 'loggedIn', msg: 'Login successful' })
      feed(p, { type: 'subscribed', channel: 'tradesPerps' })
      feed(p, { type: 'unsubscribed', channel: 'tradesPerps' })
      feed(p, { type: 'error', msg: 'login required' })
      ;(p as any).handleMessage('not json')

      expect(listener).not.toHaveBeenCalled()
      p.close()
    })
  })
})
