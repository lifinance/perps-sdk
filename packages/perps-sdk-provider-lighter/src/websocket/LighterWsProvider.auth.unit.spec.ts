import {
  createPerpsClient,
  PerpsError,
  type PerpsSDKClient,
} from '@lifi/perps-sdk'
import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_IDX,
  connectedProvider,
  freshClient,
  type LighterWsProviderInternals,
  marketsFetchMock,
  RAW_ORDER,
  TEST_ADDR,
} from '../../test/LighterWsProviderFixtures.js'
import {
  DEFAULT_LIGHTER_REST_URL,
  LIGHTER_CODE_ACCOUNT_NOT_FOUND,
  LIGHTER_PROVIDER_KEY,
  LIGHTER_RH_PROVIDER_KEY,
  LIGHTER_RH_REST_URL,
} from '../constants.js'
import { lighterProvider, lighterRhProvider } from '../LighterProvider.js'
import {
  LighterWsProvider,
  type LighterWsProviderOptions,
  lighterWsProvider,
} from './LighterWsProvider.js'

describe('LighterWsProvider', () => {
  describe('venue authentication rejection', () => {
    const rejected = {
      error: { code: 20013, message: 'invalid auth: account_all_orders:42' },
    }

    it('stops private account channels but retains public fills, positions, and other accounts', async () => {
      let token = 'old-read-token'
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => token },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      const other = '0xcafecafecafecafecafecafecafecafecafecafe'
      internals.accountIndexCache.set(other, 43)
      const errors = [vi.fn(), vi.fn()]
      const data = vi.fn()
      const release = await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        data,
        undefined,
        errors[0]
      )
      await p.subscribe(
        { channel: 'accountSummary', dex: 'lighter', address: TEST_ADDR },
        data,
        undefined,
        errors[1]
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      await p.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      const otherError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: other },
        vi.fn(),
        undefined,
        otherError
      )
      data.mockClear()
      internals.handleMessage(JSON.stringify(rejected))
      internals.handleMessage(JSON.stringify(rejected))
      for (const listener of errors) {
        expect(listener).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
        )
      }
      expect(publicError).not.toHaveBeenCalled()
      expect(otherError).not.toHaveBeenCalled()
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:42',
          orders: { 0: [RAW_ORDER] },
        })
      )
      expect(data).not.toHaveBeenCalled()
      send.mockClear()
      await internals.replaySubs()
      const frames = send.mock.calls.map(([raw]) => JSON.parse(raw))
      expect(frames).not.toContainEqual(
        expect.objectContaining({
          channel: 'account_all_orders/42',
        })
      )
      expect(frames).toContainEqual(
        expect.objectContaining({
          channel: 'account_all_trades/42',
        })
      )
      expect(frames).toContainEqual({
        type: 'subscribe',
        channel: 'account_all_positions/42',
      })
      expect(frames).toContainEqual(
        expect.objectContaining({
          channel: 'account_all_orders/43',
        })
      )
      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.Unauthorized })
      token = 'replacement-read-token'
      const restored = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        restored
      )
      release()
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:42',
          orders: { 0: [RAW_ORDER] },
        })
      )
      expect(restored).toHaveBeenCalledTimes(1)
      expect(data).not.toHaveBeenCalled()
      p.close()
    })

    it('reports a credential lost before the open replay and stops only that account', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      let token: string | undefined = 'read-token'
      const other = '0xcafecafecafecafecafecafecafecafecafecafe'
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        {
          resolveAuthToken: async (address) =>
            address.toLowerCase() === other ? 'other-token' : token,
        },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      internals.accountIndexCache.set(other, 43)
      const data = vi.fn()
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        data,
        undefined,
        onError
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      const otherError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: other },
        vi.fn(),
        undefined,
        otherError
      )
      token = undefined
      send.mockClear()

      await internals.replaySubs()

      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          code: PerpsErrorCode.SetupRequired,
          message: expect.stringContaining('no token was available'),
        })
      )
      expect(publicError).not.toHaveBeenCalled()
      expect(otherError).not.toHaveBeenCalled()
      expect(errSpy).not.toHaveBeenCalled()
      const frames = send.mock.calls.map(([raw]) => JSON.parse(raw))
      expect(frames).not.toContainEqual(
        expect.objectContaining({ channel: 'account_all_orders/42' })
      )
      expect(frames).toContainEqual({
        type: 'subscribe',
        channel: 'account_all_trades/42',
      })
      expect(frames).toContainEqual({
        type: 'subscribe',
        channel: 'account_all_orders/43',
        auth: 'other-token',
      })
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:42',
          orders: { 0: [RAW_ORDER] },
        })
      )
      expect(data).not.toHaveBeenCalled()

      send.mockClear()
      await internals.replaySubs()
      await internals.replaySubs()
      expect(
        send.mock.calls.map(([raw]) => JSON.parse(raw))
      ).not.toContainEqual(
        expect.objectContaining({ channel: 'account_all_orders/42' })
      )
      expect(onError).toHaveBeenCalledTimes(1)

      token = 'fresh-token'
      const restored = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        restored
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: 'account_all_orders/42',
          auth: 'fresh-token',
        })
      )
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:42',
          orders: { 0: [RAW_ORDER] },
        })
      )
      expect(restored).toHaveBeenCalledTimes(1)
      expect(data).not.toHaveBeenCalled()
      errSpy.mockRestore()
      p.close()
    })

    it('logs a resolver failure at the open replay, keeps the wire registered, and sends it on the next open', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      let resolverError: Error | undefined
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        {
          resolveAuthToken: async () => {
            if (resolverError !== undefined) {
              throw resolverError
            }
            return 'read-token'
          },
        },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      resolverError = new Error('token endpoint unreachable')
      send.mockClear()

      await internals.replaySubs()

      expect(onError).not.toHaveBeenCalled()
      expect(send).not.toHaveBeenCalled()
      expect(errSpy).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("'account_all_orders/42'"),
        resolverError
      )
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)

      resolverError = undefined
      await internals.replaySubs()
      expect(send).toHaveBeenCalledExactlyOnceWith(
        JSON.stringify({
          type: 'subscribe',
          channel: 'account_all_orders/42',
          auth: 'read-token',
        })
      )
      errSpy.mockRestore()
      p.close()
    })

    it('keeps malformed requests and server failures distinct from authentication', async () => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'read-token' },
        freshClient()
      )
      const { p, internals } = connectedProvider(provider)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      internals.handleMessage(
        JSON.stringify({
          error: { code: 20001, message: 'invalid param' },
        })
      )
      internals.handleMessage(
        JSON.stringify({
          error: { code: 29500, message: 'internal server error' },
        })
      )
      expect(onError).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)
      log.mockRestore()
      p.close()
    })

    it('sends no unsubscribe frame for a rejected wire and keeps a replacement wire on a stale release', async () => {
      let token = 'old-read-token'
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => token },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      const release = await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        vi.fn()
      )
      send.mockClear()
      internals.handleMessage(JSON.stringify(rejected))
      expect(send).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(false)
      token = 'replacement-read-token'
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )
      send.mockClear()
      release()
      expect(send).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)
      p.close()
    })

    it('reports the invalid api token form once and keeps public channels and other accounts', async () => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'expired-read-token' },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      const other = '0xcafecafecafecafecafecafecafecafecafecafe'
      internals.accountIndexCache.set(other, 43)
      const errors = [vi.fn(), vi.fn()]
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        errors[0]
      )
      await p.subscribe(
        { channel: 'accountSummary', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        errors[1]
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      const otherError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: other },
        vi.fn(),
        undefined,
        otherError
      )
      const expired = {
        error: {
          code: 20013,
          message: 'invalid auth: invalid api token: account_all_orders:42',
        },
      }
      internals.handleMessage(JSON.stringify(expired))
      internals.handleMessage(JSON.stringify(expired))
      for (const listener of errors) {
        expect(listener).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
        )
      }
      expect(publicError).not.toHaveBeenCalled()
      expect(otherError).not.toHaveBeenCalled()
      send.mockClear()
      await internals.replaySubs()
      const frames = send.mock.calls.map(([raw]) => JSON.parse(raw))
      expect(frames).not.toContainEqual(
        expect.objectContaining({ channel: 'account_all_orders/42' })
      )
      expect(frames).toContainEqual({
        type: 'subscribe',
        channel: 'account_all_trades/42',
      })
      expect(frames).toContainEqual(
        expect.objectContaining({ channel: 'account_all_orders/43' })
      )
      p.close()
    })

    it.each([
      'invalid auth: invalid api token: account_all_orders:7',
      'invalid auth: invalid api token: account_all_trades:42',
      'invalid api token: account_all_orders:42',
      'invalid auth: invalid api token: xaccount_all_orders:42',
    ])('logs the 20013 message %j and keeps every subscription', async (message) => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'read-token' },
        freshClient()
      )
      const { p, internals } = connectedProvider(provider)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      internals.handleMessage(
        JSON.stringify({ error: { code: 20013, message } })
      )
      expect(log).toHaveBeenCalledExactlyOnceWith(
        '[lighter:ws] server error',
        'Venue error code: 20013'
      )
      expect(onError).not.toHaveBeenCalled()
      expect(publicError).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)
      expect(internals.wireSubs.has('account_all_trades/42')).toBe(true)
      log.mockRestore()
      p.close()
    })

    it('logs a 20013 that names no presented wire and keeps every subscription', async () => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'read-token' },
        freshClient()
      )
      const { p, internals } = connectedProvider(provider)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      internals.handleMessage(
        JSON.stringify({
          error: { code: 20013, message: 'invalid auth: account_all_orders:7' },
        })
      )
      expect(log).toHaveBeenCalledExactlyOnceWith(
        '[lighter:ws] server error',
        'Venue error code: 20013'
      )
      expect(onError).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)
      log.mockRestore()
      p.close()
    })
  })

  it('rejects a synchronous venue failure only through the initial promise', async () => {
    const provider = new LighterWsProvider(
      'ws://127.0.0.1:1',
      'lighter',
      { resolveAuthToken: async () => 'read-token' },
      freshClient()
    )
    const { p, internals, send } = connectedProvider(provider)
    send.mockImplementation((raw: string) => {
      if (JSON.parse(raw).type === 'subscribe') {
        internals.handleMessage(
          JSON.stringify({
            error: {
              code: 20013,
              message: 'invalid auth: account_all_orders:42',
            },
          })
        )
      }
    })
    const onError = vi.fn()
    await expect(
      p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
    ).rejects.toMatchObject({ code: PerpsErrorCode.Unauthorized })
    expect(onError).not.toHaveBeenCalled()
    expect(internals.wireSubs.size).toBe(0)
    p.close()
  })

  it('keeps missing credentials on the initial SetupRequired route', async () => {
    const provider = new LighterWsProvider(
      'ws://127.0.0.1:1',
      'lighter',
      { resolveAuthToken: async () => undefined },
      freshClient()
    )
    const { p } = connectedProvider(provider)
    const onError = vi.fn()
    await expect(
      p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
    ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
    expect(onError).not.toHaveBeenCalled()
    p.close()
  })

  describe('auth resolution via the co-registered Lighter plugin', () => {
    // Construct exactly as PerpsWsClient does — the bare factory with no
    // `resolveAuthToken` override — so the auth token must come from the
    // `lighterProvider()` plugin registered on the same client.
    const bareProviderFor = (client: ReturnType<typeof createPerpsClient>) => {
      const provider = lighterWsProvider()({
        provider: 'lighter',
        wsUrl: 'ws://127.0.0.1:1',
        client,
      }) as LighterWsProvider
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      vi.spyOn(provider as any, 'resolveAccountIndex').mockResolvedValue(
        ACCOUNT_IDX
      )
      return provider
    }

    /**
     * As {@link bareProviderFor}, but leaving the real `getStatus` — the
     * socket is still connecting, so `registerSub` records without sending
     * and the open replay is the sole sender.
     */
    const connectingProviderFor = (
      client: ReturnType<typeof createPerpsClient>
    ) => {
      const provider = bareProviderFor(client)
      ;(provider as any).rws.getStatus = () => 'reconnecting'
      return provider
    }

    it('authenticates a bare-constructed account subscribe and rotates the token on reconnect', async () => {
      // Rotation driven by the test, not by a per-call counter: the token in
      // flight is whatever the venue's credential is at resolve time.
      let issued = 'token-1'
      const plugin = lighterProvider()
      const authToken = vi
        .spyOn(plugin, 'resolveAuthToken')
        .mockImplementation(async () => issued)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [plugin],
      })
      const provider = bareProviderFor(client)
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: `account_all_orders/${ACCOUNT_IDX}`,
          auth: 'token-1',
        })
      )
      // The pre-registration guard and the send resolve the token separately,
      // so neither can be dropped in favour of a value the other cached.
      expect(authToken).toHaveBeenCalledTimes(2)

      // Simulated reconnect: the base replays every registered sub, and each
      // replay must re-resolve the token so a rotated credential is used.
      send.mockClear()
      issued = 'token-2'
      await (provider as any).replaySubs()

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: `account_all_orders/${ACCOUNT_IDX}`,
          auth: 'token-2',
        })
      )
      expect(authToken).toHaveBeenCalledTimes(3)
      provider.close()
    })

    it('throws SDKError when no Lighter plugin is registered on the client', async () => {
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      const provider = bareProviderFor(client)
      const internals = provider as unknown as LighterWsProviderInternals
      internals.rws.send = vi.fn()

      await expect(
        provider.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining(
          'no auth-token resolver was available'
        ),
      })
      provider.close()
    })

    it('rejects a gated subscribe with no token while the socket is still connecting, leaving nothing to replay', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighterProvider()],
      })
      const provider = connectingProviderFor(client)
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await expect(
        provider.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow(/no token was available for/)

      expect((provider as any).wireSubs.size).toBe(0)

      // The open replay has no entry to retry, so nothing fails forever.
      await (provider as any).replaySubs()
      expect(send).not.toHaveBeenCalled()
      expect(errSpy).not.toHaveBeenCalled()
      errSpy.mockRestore()
      provider.close()
    })

    it('registers the gated wire sub while connecting when a token resolves, and sends it on the open replay', async () => {
      const plugin = lighterProvider()
      vi.spyOn(plugin, 'resolveAuthToken').mockResolvedValue('token-1')
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [plugin],
      })
      const provider = connectingProviderFor(client)
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      expect(send).not.toHaveBeenCalled()
      expect([...(provider as any).wireSubs.keys()]).toEqual([
        `account_all_orders/${ACCOUNT_IDX}`,
      ])

      await (provider as any).replaySubs()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: `account_all_orders/${ACCOUNT_IDX}`,
          auth: 'token-1',
        })
      )
      provider.close()
    })

    it('subscribes fills with no resolver at all — the channel is publicly readable', async () => {
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      const provider = connectingProviderFor(client)
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      await (provider as any).replaySubs()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: `account_all_trades/${ACCOUNT_IDX}`,
        })
      )
      provider.close()
    })

    it('throws SetupRequired on an auth channel when the plugin resolves no token', async () => {
      // `lighterProvider()` with no stored API key resolves `undefined`.
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighterProvider()],
      })
      const provider = bareProviderFor(client)
      ;(provider as any).rws.send = vi.fn()

      await expect(
        provider.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SetupRequired,
        message: expect.stringMatching(/no token was available for/),
      })
      provider.close()
    })

    it('orderUpdates throws SetupRequired before the account lookup when the wallet has no token and no account', async () => {
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighterProvider()],
      })
      const provider = bareProviderFor(client)
      const internals = provider as unknown as LighterWsProviderInternals
      internals.rws.send = vi.fn()
      const lookup = vi
        .spyOn(internals, 'resolveAccountIndex')
        .mockRejectedValue(
          new PerpsError(PerpsErrorCode.AccountNotFound, 'account not found')
        )

      await expect(
        provider.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
      expect(lookup).not.toHaveBeenCalled()
      provider.close()
    })
  })

  describe('account lookup', () => {
    const accountResponse = () =>
      Response.json({ code: 200, accounts: [{ index: ACCOUNT_IDX }] })

    /** Venue `fetch` that answers the registry `/markets` read and records each `/api/v1/account` lookup. */
    const venueFetch = (account: () => Response) => {
      const accountUrls: URL[] = []
      const fetchImpl: typeof fetch = async (input) => {
        const url = new URL(String(input))
        if (url.pathname === '/api/v1/account') {
          accountUrls.push(url)
          return account()
        }
        if (url.pathname.endsWith('/markets')) {
          return Response.json(await marketsFetchMock())
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }
      return { accountUrls, fetchImpl }
    }

    /** A provider whose socket reports `connected` and records each sent frame. */
    class ConnectedLighterWsProvider extends LighterWsProvider {
      readonly sent = vi.fn<(data: string) => void>()

      constructor(
        providerKey: string,
        client: PerpsSDKClient,
        options?: LighterWsProviderOptions
      ) {
        super('ws://127.0.0.1:1', providerKey, options, client)
        vi.spyOn(this.rws, 'ready').mockResolvedValue(undefined)
        vi.spyOn(this.rws, 'getStatus').mockReturnValue('connected')
        vi.spyOn(this.rws, 'send').mockImplementation(this.sent)
      }

      sentFrames(): unknown[] {
        return this.sent.mock.calls.map(([raw]) => JSON.parse(raw))
      }
    }

    const fillsSub = (dex: string) =>
      ({ channel: 'fills', dex, address: TEST_ADDR }) as const

    it('sends no account lookup while the co-registered provider holds requests after a 429', async () => {
      const { accountUrls, fetchImpl } = venueFetch(
        () => new Response('{}', { status: 429 })
      )
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
        providers: [lighterProvider()],
      })
      const rest = client.getProvider(LIGHTER_PROVIDER_KEY)
      await expect(
        rest?.accountExists?.({ address: TEST_ADDR })
      ).rejects.toMatchObject({ code: PerpsErrorCode.RateLimitExceeded })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_PROVIDER_KEY,
        client
      )

      await expect(
        provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())
      ).rejects.toMatchObject({ code: PerpsErrorCode.RateLimitExceeded })

      expect(accountUrls).toHaveLength(1)
      expect(provider.sent).not.toHaveBeenCalled()
      provider.close()
    })

    it('looks up the account index on the REST host of the provider co-registered for the key', async () => {
      const { accountUrls, fetchImpl } = venueFetch(accountResponse)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
        providers: [lighterProvider(), lighterRhProvider()],
      })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_RH_PROVIDER_KEY,
        client
      )

      await provider.subscribe(fillsSub(LIGHTER_RH_PROVIDER_KEY), vi.fn())
      await provider.subscribe(fillsSub(LIGHTER_RH_PROVIDER_KEY), vi.fn())

      expect(accountUrls.map((url) => url.origin)).toEqual([
        LIGHTER_RH_REST_URL,
      ])
      expect(accountUrls[0].searchParams.get('by')).toBe('l1_address')
      expect(accountUrls[0].searchParams.get('value')).toBe(TEST_ADDR)
      expect(provider.sentFrames()).toEqual([
        { type: 'subscribe', channel: `account_all_trades/${ACCOUNT_IDX}` },
      ])
      provider.close()
    })

    it('rejects with AccountNotFound through the co-registered provider and looks up again on the next subscribe', async () => {
      const account = vi.fn(accountResponse).mockReturnValueOnce(
        Response.json(
          {
            code: LIGHTER_CODE_ACCOUNT_NOT_FOUND,
            message: 'account not found',
          },
          { status: 400 }
        )
      )
      const { accountUrls, fetchImpl } = venueFetch(account)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
        providers: [lighterProvider()],
      })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_PROVIDER_KEY,
        client,
        { restUrl: 'https://lighter.test' }
      )

      await expect(
        provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())
      ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
      await provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())

      expect(accountUrls.map((url) => url.origin)).toEqual([
        DEFAULT_LIGHTER_REST_URL,
        DEFAULT_LIGHTER_REST_URL,
      ])
      expect(provider.sentFrames()).toEqual([
        { type: 'subscribe', channel: `account_all_trades/${ACCOUNT_IDX}` },
      ])
      provider.close()
    })

    it('looks up the account index on the restUrl option when the co-registered provider has no getAccountIndex', async () => {
      const { getAccountIndex: _, ...withoutAccountIndexReader } =
        lighterProvider()
      const { accountUrls, fetchImpl } = venueFetch(accountResponse)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
        providers: [withoutAccountIndexReader],
      })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_PROVIDER_KEY,
        client,
        { restUrl: 'https://lighter.test' }
      )

      await provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())

      expect(accountUrls.map((url) => url.origin)).toEqual([
        'https://lighter.test',
      ])
      expect(provider.sentFrames()).toEqual([
        { type: 'subscribe', channel: `account_all_trades/${ACCOUNT_IDX}` },
      ])
      provider.close()
    })

    it.each([
      ['the restUrl option', 'https://lighter.test', 'https://lighter.test'],
      ['mainnet without a restUrl option', undefined, DEFAULT_LIGHTER_REST_URL],
    ])('looks up the account index of a standalone provider on %s', async (_, restUrl, origin) => {
      const { accountUrls, fetchImpl } = venueFetch(accountResponse)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
      })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_PROVIDER_KEY,
        client,
        { restUrl, resolveAuthToken: async () => 'read-token' }
      )

      await provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())

      expect(accountUrls.map((url) => url.origin)).toEqual([origin])
      expect(provider.sentFrames()).toEqual([
        { type: 'subscribe', channel: `account_all_trades/${ACCOUNT_IDX}` },
      ])
      provider.close()
    })
  })
})
