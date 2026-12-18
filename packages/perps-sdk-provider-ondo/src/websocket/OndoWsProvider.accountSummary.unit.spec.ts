import { createMemoryStorage, type StorageAdapter } from '@lifi/perps-sdk'
import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  feed,
  makeProvider,
  ONDO_MARKETS,
  OTHER_ADDR,
  OTHER_SESSION_KEY,
  RAW_FILL,
  RAW_POSITION,
  SESSION_KEY,
  seededBothStorage,
  seededStorage,
  stubSocket,
  TEST_ADDR,
} from '../../test/OndoWsProviderFixtures.js'
import { ONDO_PROVIDER_KEY } from '../constants.js'
import { OndoApiError, OndoSessionExpiredError } from '../utils/index.js'
import type { OndoWsProvider } from './OndoWsProvider.js'

describe('OndoWsProvider', () => {
  describe('accountSummary (venue balance, re-read on positions and fills)', () => {
    const BALANCE = {
      walletBalance: '1000',
      realizedPnl: '0',
      unrealizedPnl: '50',
      marginBalance: '1050',
      usedMargin: '200',
      availableMargin: '850',
      withdrawableMargin: '850',
      maintenanceMarginRequirement: '0',
      totalMaintenanceMargin: '0',
      marginRatio: '0',
      leverage: '1',
      underLiquidation: false,
      totalFundingPayments: '0',
      totalTradingFees: '0',
      totalPnL: '0',
    }

    // Serve `/markets` (registry) and `/v1/perps/balance` (summary seed); the
    // balance result is mutable so a fills-driven refresh can observe a change.
    const stubFetch = (balance: () => unknown) => {
      vi.stubGlobal(
        'fetch',
        async (input: RequestInfo | URL): Promise<Response> => {
          const url = input.toString()
          const body = url.includes('/markets')
            ? { markets: ONDO_MARKETS }
            : url.includes('/v1/perps/balance')
              ? { success: true, result: balance() }
              : undefined
          if (body === undefined) {
            throw new Error(`Unexpected fetch: ${url}`)
          }
          return new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
      )
    }

    const subscribeSummary = async (p: OndoWsProvider, listener: () => void) =>
      p.subscribe(
        { channel: 'accountSummary', dex: 'ondo', address: TEST_ADDR },
        listener
      )

    it('removes both summary wires after a venue login rejection', async () => {
      stubFetch(() => BALANCE)
      const p = makeProvider()
      const send = stubSocket(p)
      const listener = vi.fn()
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'accountSummary', dex: 'ondo', address: TEST_ADDR },
        listener,
        undefined,
        onError
      )
      listener.mockClear()
      feed(p, {
        type: 'error',
        msg: 'error parsing jwt: token signature is invalid: signing method HS256 is invalid',
      })
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })
      feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
      )
      expect(listener).not.toHaveBeenCalled()
      send.mockClear()
      await Reflect.get(p, 'replaySubs').call(p)
      expect(send).not.toHaveBeenCalled()
      p.close()
    })

    it('reports a session lost before the open replay to the summary and positions listeners', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      stubFetch(() => BALANCE)
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      const rws = Reflect.get(p, 'rws')
      const wireSubs: Map<string, unknown> = Reflect.get(p, 'wireSubs')
      const summaryError = vi.fn()
      const positionsError = vi.fn()
      await p.subscribe(
        { channel: 'accountSummary', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        summaryError
      )
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        positionsError
      )
      expect([...wireSubs.keys()]).toEqual(['positionsPerps', 'fillsPerps'])

      await storage.remove(SESSION_KEY)
      for (const fn of rws.listeners.close) {
        fn(1006, 'dropped')
      }
      send.mockClear()
      await Reflect.get(p, 'replaySubs').call(p)

      expect(summaryError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.SetupRequired })
      )
      expect(positionsError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.SetupRequired })
      )
      expect(errSpy).not.toHaveBeenCalled()
      expect(wireSubs.size).toBe(0)
      expect(rws.reconnect).not.toHaveBeenCalled()
      send.mockClear()
      await Reflect.get(p, 'replaySubs').call(p)
      expect(send).not.toHaveBeenCalled()
      errSpy.mockRestore()
      p.close()
    })

    it('seeds from the REST balance and emits an initial summary', async () => {
      stubFetch(() => BALANCE)
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)

      expect(listener).toHaveBeenCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '1050',
          availableMargin: '850',
          marginUsed: '200',
          unrealizedPnl: '50',
        },
      })
      p.close()
    })

    it('re-reads the venue balance on a positionsPerps frame', async () => {
      let balance = BALANCE
      stubFetch(() => balance)
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)
      balance = {
        ...BALANCE,
        unrealizedPnl: '25',
        marginBalance: '1025',
        usedMargin: '1125',
        availableMargin: '-100',
      }
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })

      await vi.waitFor(() =>
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1025',
            availableMargin: '-100',
            marginUsed: '1125',
            unrealizedPnl: '25',
          },
        })
      )
      p.close()
    })

    it('re-reads the venue balance on a fillsPerps frame', async () => {
      let balance = BALANCE
      stubFetch(() => balance)
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)
      balance = {
        ...BALANCE,
        walletBalance: '1500',
        marginBalance: '1550',
        availableMargin: '1350',
      }
      feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })

      await vi.waitFor(() =>
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1550',
            availableMargin: '1350',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })
      )
      p.close()
    })

    /**
     * As {@link stubFetch}, but each `/v1/perps/balance` read takes the next
     * scripted result and resolves after its own delay, so a later read can
     * overtake an earlier one. The last entry serves every further read.
     */
    const stubBalanceQueue = (
      reads: { delayMs: number; balance: unknown; authToken?: string }[]
    ) => {
      let calls = 0
      vi.stubGlobal(
        'fetch',
        async (
          input: RequestInfo | URL,
          init?: RequestInit
        ): Promise<Response> => {
          const url = input.toString()
          const json = (body: unknown) =>
            new Response(JSON.stringify(body), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          if (url.includes('/markets')) {
            return json({ markets: ONDO_MARKETS })
          }
          if (!url.includes('/v1/perps/balance')) {
            throw new Error(`Unexpected fetch: ${url}`)
          }
          const read = reads[Math.min(calls, reads.length - 1)]
          calls += 1
          if (
            read.authToken !== undefined &&
            new Headers(init?.headers).get('Authorization') !==
              `Bearer ${read.authToken}`
          ) {
            throw new Error('Balance request used the wrong wallet session')
          }
          await new Promise((resolve) => setTimeout(resolve, read.delayMs))
          return json({ success: true, result: read.balance })
        }
      )
      return () => calls
    }

    it.each([
      'registry',
      'balance',
    ])('keeps a pending summary bound when the last wire expires during %s', async (stage) => {
      vi.useFakeTimers()
      stubFetch(() => BALANCE)
      const immediateFetch = fetch
      let finishRead!: (response: Response) => void
      const pending = new Promise<Response>((resolve) => {
        finishRead = resolve
      })
      let marketReads = 0
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString()
        if (
          (url.includes('/markets') &&
            ++marketReads === 2 &&
            stage === 'registry') ||
          (url.includes('/v1/perps/balance') && stage === 'balance')
        ) {
          return pending
        }
        return immediateFetch(input, init)
      })
      const p = makeProvider(seededBothStorage())
      const send = stubSocket(p)
      try {
        const releasePositions = await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
        releasePositions()
        const listener = vi.fn()
        const opening = subscribeSummary(p, listener)
        await vi.advanceTimersByTimeAsync(300)
        finishRead(
          Response.json(
            stage === 'registry'
              ? { markets: ONDO_MARKETS }
              : { success: true, result: BALANCE }
          )
        )
        const releaseSummary = await opening
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'subscribe', channel: 'fillsPerps' })
        )
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1050',
            availableMargin: '850',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })
        releaseSummary()
        await vi.advanceTimersByTimeAsync(300)
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'unsubscribe', channel: 'fillsPerps' })
        )
        const replacement = vi.fn()
        await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
          replacement
        )
        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        expect(replacement).toHaveBeenCalledWith({
          channel: 'positions',
          data: [expect.objectContaining({ size: '10', entryPrice: '225.00' })],
        })
      } finally {
        p.close()
      }
    })

    it('preserves a live sibling when the opening that first bound the wallet fails', async () => {
      stubFetch(() => BALANCE)
      vi.useFakeTimers()
      const immediateFetch = fetch
      let failBalance!: (response: Response) => void
      const pending = new Promise<Response>((resolve) => {
        failBalance = resolve
      })
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
        input.toString().includes('/v1/perps/balance')
          ? pending
          : immediateFetch(input, init)
      )
      const p = makeProvider(seededBothStorage())
      stubSocket(p)
      try {
        const opening = subscribeSummary(p, vi.fn())
        const rejected = expect(opening).rejects.toThrow()
        const fills = vi.fn()
        const releaseFills = await p.subscribe(
          { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
          fills
        )
        failBalance(
          Response.json(
            { success: false, message: 'balance unavailable' },
            { status: 500 }
          )
        )
        await rejected
        feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
        await vi.waitFor(() =>
          expect(fills).toHaveBeenCalledWith({
            channel: 'fills',
            data: [expect.objectContaining({ id: 'fill-1', size: '5.00' })],
          })
        )
        releaseFills()
        await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
          vi.fn()
        )
      } finally {
        p.close()
      }
    })

    it.each([
      'registry',
      'balance',
      'second wire',
    ])('releases a failed summary acquisition at %s and lets another wallet stream', async (stage) => {
      vi.useFakeTimers()
      stubFetch(() => BALANCE)
      const immediateFetch = fetch
      let fail = true
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString()
        if (fail && stage === 'registry' && url.includes('/markets')) {
          return Promise.resolve(
            Response.json(
              { code: 1, message: 'markets unavailable' },
              { status: 400 }
            )
          )
        }
        if (fail && stage === 'balance' && url.includes('/v1/perps/balance')) {
          return Promise.resolve(
            Response.json(
              { success: false, message: 'balance unavailable' },
              { status: 500 }
            )
          )
        }
        return immediateFetch(input, init)
      })
      const p = makeProvider(seededBothStorage())
      const send = stubSocket(p)
      send.mockImplementation((raw: string) => {
        const frame = JSON.parse(raw)
        if (frame.op === 'login') {
          queueMicrotask(() =>
            feed(p, { type: 'loggedIn', msg: 'Login successful' })
          )
        }
        if (
          fail &&
          stage === 'second wire' &&
          frame.op === 'subscribe' &&
          frame.channel === 'fillsPerps'
        ) {
          throw new Error('wire send failed')
        }
      })
      try {
        await expect(subscribeSummary(p, vi.fn())).rejects.toThrow()
        if (stage === 'second wire') {
          expect(send).toHaveBeenCalledWith(
            JSON.stringify({ op: 'unsubscribe', channel: 'positionsPerps' })
          )
        }
        fail = false
        send.mockClear()
        const listener = vi.fn()
        const release = await p.subscribe(
          { channel: 'accountSummary', dex: 'ondo', address: OTHER_ADDR },
          listener
        )
        expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
          { op: 'login', args: { token: 'jwt-b' } },
          { op: 'subscribe', channel: 'positionsPerps' },
          { op: 'subscribe', channel: 'fillsPerps' },
        ])
        expect(listener).toHaveBeenCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1050',
            availableMargin: '850',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })
        release()
        await vi.advanceTimersByTimeAsync(300)
        expect(
          send.mock.calls.slice(-2).map(([raw]) => JSON.parse(raw))
        ).toEqual([
          { op: 'unsubscribe', channel: 'positionsPerps' },
          { op: 'unsubscribe', channel: 'fillsPerps' },
        ])
      } finally {
        p.close()
      }
    })

    it('coalesces same-tick fills and positions frames into one balance read', async () => {
      const MOVED = {
        ...BALANCE,
        walletBalance: '1500',
        marginBalance: '1550',
        usedMargin: '300',
        availableMargin: '1250',
      }
      const reads = stubBalanceQueue([
        { delayMs: 0, balance: BALANCE },
        { delayMs: 0, balance: MOVED },
      ])
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)
      feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })

      await vi.waitFor(() =>
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1550',
            availableMargin: '1250',
            marginUsed: '300',
            unrealizedPnl: '50',
          },
        })
      )
      expect(reads()).toBe(2)
      p.close()
    })

    it('keeps the newest balance when an earlier read resolves last', async () => {
      const STALE = {
        ...BALANCE,
        marginBalance: '1025',
        availableMargin: '825',
      }
      const FRESH = {
        ...BALANCE,
        marginBalance: '1200',
        availableMargin: '1000',
      }
      const reads = stubBalanceQueue([
        { delayMs: 0, balance: BALANCE },
        { delayMs: 100, balance: STALE },
        { delayMs: 0, balance: FRESH },
      ])
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)
      feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
      // Let the slow fills-driven read start — but not finish — before the
      // positions frame lands, so the two reads genuinely overlap.
      await vi.waitFor(() => expect(reads()).toBe(2), { interval: 1 })
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })
      await new Promise((resolve) => setTimeout(resolve, 400))

      expect(reads()).toBe(3)
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '1200',
          availableMargin: '1000',
          marginUsed: '200',
          unrealizedPnl: '50',
        },
      })
      p.close()
    })

    it.each([
      { address: OTHER_ADDR, authToken: 'jwt-b', teardownMs: 0 },
      { address: TEST_ADDR, authToken: 'jwt-a', teardownMs: 300 },
    ])('discards an old refresh after resubscribing for $address', async ({
      address,
      authToken,
      teardownMs,
    }) => {
      vi.useFakeTimers()
      stubBalanceQueue([
        { delayMs: 0, balance: BALANCE, authToken: 'jwt-a' },
        {
          delayMs: 1000,
          balance: {
            ...BALANCE,
            marginBalance: '1025',
            availableMargin: '825',
          },
          authToken: 'jwt-a',
        },
        {
          delayMs: 0,
          balance: {
            ...BALANCE,
            marginBalance: '2200',
            availableMargin: '2000',
          },
          authToken,
        },
        {
          delayMs: 0,
          balance: {
            ...BALANCE,
            marginBalance: '2300',
            availableMargin: '2100',
          },
          authToken,
        },
      ])
      const p = makeProvider(seededBothStorage())
      p.close()
      stubSocket(p)
      const oldListener = vi.fn()
      const listener = vi.fn()

      try {
        const opening = subscribeSummary(p, oldListener)
        await vi.advanceTimersByTimeAsync(0)
        const unsubscribe = await opening
        feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
        await vi.advanceTimersByTimeAsync(0)
        unsubscribe()
        await vi.advanceTimersByTimeAsync(teardownMs)

        const reopening = p.subscribe(
          { channel: 'accountSummary', dex: 'ondo', address },
          listener
        )
        await vi.advanceTimersByTimeAsync(0)
        await reopening
        await vi.advanceTimersByTimeAsync(1000)

        expect(listener.mock.calls).toEqual([
          [
            {
              channel: 'accountSummary',
              data: {
                portfolioValue: '2200',
                availableMargin: '2000',
                marginUsed: '200',
                unrealizedPnl: '50',
              },
            },
          ],
        ])
        expect(oldListener).toHaveBeenCalledTimes(1)

        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        await vi.advanceTimersByTimeAsync(0)
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '2300',
            availableMargin: '2100',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })
      } finally {
        p.close()
      }
    })

    it.each([
      { address: OTHER_ADDR, authToken: 'jwt-b' },
      { address: TEST_ADDR, authToken: 'jwt-a' },
    ])('discards an old seed after close and resubscribe for $address', async ({
      address,
      authToken,
    }) => {
      vi.useFakeTimers()
      stubBalanceQueue([
        { delayMs: 1000, balance: BALANCE, authToken: 'jwt-a' },
        {
          delayMs: 0,
          balance: {
            ...BALANCE,
            marginBalance: '2200',
            availableMargin: '2000',
          },
          authToken,
        },
        {
          delayMs: 0,
          balance: {
            ...BALANCE,
            marginBalance: '2300',
            availableMargin: '2100',
          },
          authToken,
        },
      ])
      const p = makeProvider(seededBothStorage())
      p.close()
      const send = stubSocket(p)
      const oldListener = vi.fn()
      const listener = vi.fn()

      try {
        const opening = subscribeSummary(p, oldListener)
        await vi.advanceTimersByTimeAsync(0)
        p.close()

        const reopening = p.subscribe(
          { channel: 'accountSummary', dex: 'ondo', address },
          listener
        )
        await vi.advanceTimersByTimeAsync(0)
        const unsubscribe = await reopening
        await vi.advanceTimersByTimeAsync(1000)
        await opening

        expect(listener.mock.calls).toEqual([
          [
            {
              channel: 'accountSummary',
              data: {
                portfolioValue: '2200',
                availableMargin: '2000',
                marginUsed: '200',
                unrealizedPnl: '50',
              },
            },
          ],
        ])
        expect(oldListener).not.toHaveBeenCalled()

        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        await vi.advanceTimersByTimeAsync(0)
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '2300',
            availableMargin: '2100',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })

        unsubscribe()
        await vi.advanceTimersByTimeAsync(300)
        send.mockClear()
        await p.subscribe(
          {
            channel: 'positions',
            dex: 'ondo',
            address: address === TEST_ADDR ? OTHER_ADDR : TEST_ADDR,
          },
          vi.fn()
        )
        expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
          {
            op: 'login',
            args: { token: address === TEST_ADDR ? 'jwt-b' : 'jwt-a' },
          },
          { op: 'subscribe', channel: 'positionsPerps' },
        ])
      } finally {
        p.close()
      }
    })

    it.each([
      'success',
      'rejection',
    ] as const)('keeps replacement wires owned when an old login settles with %s', async (outcome) => {
      vi.useFakeTimers()
      const stored = seededBothStorage()
      let reads = 0
      let resolveLogin!: (token: string | null) => void
      let rejectLogin!: (error: Error) => void
      const loginRead = new Promise<string | null>((resolve, reject) => {
        resolveLogin = resolve
        rejectLogin = reject
      })
      const storage: StorageAdapter = {
        ...stored,
        get: (key) => {
          if (key === SESSION_KEY && ++reads === 3) {
            return loginRead
          }
          return stored.get(key)
        },
      }
      let balance = BALANCE
      stubFetch(() => balance)
      const p = makeProvider(storage)
      p.close()
      const send = stubSocket(p)
      const listener = vi.fn()

      try {
        const opening = subscribeSummary(p, vi.fn())
        const settled = opening.then(
          () => 'success',
          () => 'rejection'
        )
        await vi.advanceTimersByTimeAsync(0)
        expect(reads).toBe(3)
        p.close()

        balance = {
          ...BALANCE,
          marginBalance: '2200',
          availableMargin: '2000',
        }
        const unsubscribe = await p.subscribe(
          { channel: 'accountSummary', dex: 'ondo', address: OTHER_ADDR },
          listener
        )
        send.mockClear()
        if (outcome === 'success') {
          resolveLogin(await stored.get(SESSION_KEY))
        } else {
          rejectLogin(new Error('Old login storage read failed'))
        }
        expect(await settled).toBe(outcome)

        const releasePositions = await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
          vi.fn()
        )
        expect(send).not.toHaveBeenCalled()

        balance = {
          ...BALANCE,
          marginBalance: '2300',
          availableMargin: '2100',
        }
        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        await vi.advanceTimersByTimeAsync(0)
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '2300',
            availableMargin: '2100',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })

        releasePositions()
        unsubscribe()
        await vi.advanceTimersByTimeAsync(300)
        send.mockClear()
        await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
        expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
          { op: 'login', args: { token: 'jwt-a' } },
          { op: 'subscribe', channel: 'positionsPerps' },
        ])
      } finally {
        p.close()
      }
    })

    it.each([
      'fills',
      'accountSummary',
    ] as const)('opens concurrent positions and %s when switching a lingering wallet', async (channel) => {
      vi.useFakeTimers()
      stubFetch(() => BALANCE)
      const p = makeProvider(seededBothStorage())
      p.close()
      const send = stubSocket(p)
      const positions = vi.fn()
      const second = vi.fn()

      try {
        const releaseOld = await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
        releaseOld()
        send.mockClear()

        const [releasePositions, releaseSecond] = await Promise.all([
          p.subscribe(
            { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
            positions
          ),
          p.subscribe({ channel, dex: 'ondo', address: OTHER_ADDR }, second),
        ])
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'subscribe', channel: 'positionsPerps' })
        )
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'subscribe', channel: 'fillsPerps' })
        )

        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
        await vi.advanceTimersByTimeAsync(0)
        expect(positions.mock.calls[0][0]).toMatchObject({
          channel: 'positions',
          data: [{ market: { id: 'AAPL-USD.P' } }],
        })
        if (channel === 'accountSummary') {
          expect(second).toHaveBeenLastCalledWith({
            channel: 'accountSummary',
            data: {
              portfolioValue: '1050',
              availableMargin: '850',
              marginUsed: '200',
              unrealizedPnl: '50',
            },
          })
        } else {
          expect(second.mock.calls[0][0]).toMatchObject({
            channel: 'fills',
            data: [{ id: 'fill-1' }],
          })
        }

        send.mockClear()
        releasePositions()
        releaseSecond()
        await vi.advanceTimersByTimeAsync(300)
        expect(send.mock.calls).toEqual([
          [JSON.stringify({ op: 'unsubscribe', channel: 'positionsPerps' })],
          [JSON.stringify({ op: 'unsubscribe', channel: 'fillsPerps' })],
        ])
        send.mockClear()
        await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
        expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
          { op: 'login', args: { token: 'jwt-a' } },
          { op: 'subscribe', channel: 'positionsPerps' },
        ])
      } finally {
        p.close()
      }
    })

    it('discards an open closed during the initial session read for the same wallet', async () => {
      vi.useFakeTimers()
      const stored = seededStorage()
      let resolveSession!: (token: string | null) => void
      const sessionRead = new Promise<string | null>((resolve) => {
        resolveSession = resolve
      })
      let firstRead = true
      const storage: StorageAdapter = {
        ...stored,
        get: (key) => {
          if (firstRead) {
            firstRead = false
            return sessionRead
          }
          return stored.get(key)
        },
      }
      stubFetch(() => BALANCE)
      const p = makeProvider(storage)
      p.close()
      const send = stubSocket(p)
      const listener = vi.fn()

      try {
        const opening = subscribeSummary(p, vi.fn())
        p.close()
        const release = await subscribeSummary(p, listener)
        send.mockClear()
        resolveSession(await stored.get(SESSION_KEY))
        await opening

        expect(listener.mock.calls).toEqual([
          [
            {
              channel: 'accountSummary',
              data: {
                portfolioValue: '1050',
                availableMargin: '850',
                marginUsed: '200',
                unrealizedPnl: '50',
              },
            },
          ],
        ])
        expect(send).not.toHaveBeenCalled()
        release()
        await vi.advanceTimersByTimeAsync(300)
      } finally {
        p.close()
      }
    })

    it('shares one positionsPerps wire sub with a positions subscription', async () => {
      stubFetch(() => BALANCE)
      const p = makeProvider()
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      await subscribeSummary(p, vi.fn())

      const positionsSubs = send.mock.calls.filter(
        (c) =>
          c[0] ===
          JSON.stringify({ op: 'subscribe', channel: 'positionsPerps' })
      )
      expect(positionsSubs).toHaveLength(1)
      p.close()
    })

    describe('venue session rejection', () => {
      /**
       * Each `/v1/perps/balance` read takes the next scripted HTTP status and
       * waits for its gate; the last entry serves every further read. Returns
       * the Authorization header of every read and every fetched URL.
       */
      const stubBalanceStatuses = (
        reads: { status: number; gate?: Promise<void> }[]
      ) => {
        const authHeaders: string[] = []
        const urls: string[] = []
        vi.stubGlobal(
          'fetch',
          async (
            input: RequestInfo | URL,
            init?: RequestInit
          ): Promise<Response> => {
            const url = input.toString()
            urls.push(url)
            if (url.includes('/markets')) {
              return Response.json({ markets: ONDO_MARKETS })
            }
            if (!url.includes('/v1/perps/balance')) {
              throw new Error(`Unexpected fetch: ${url}`)
            }
            const read = reads[Math.min(authHeaders.length, reads.length - 1)]
            authHeaders.push(
              new Headers(init?.headers).get('Authorization') ?? ''
            )
            await read.gate
            return read.status === 200
              ? Response.json({ success: true, result: BALANCE })
              : Response.json(
                  { success: false, message: 'balance unavailable' },
                  { status: read.status }
                )
          }
        )
        return { authHeaders, urls }
      }

      const gate = () => {
        let open!: () => void
        const promise = new Promise<void>((resolve) => {
          open = resolve
        })
        return { promise, open }
      }

      it('evicts the stored session and rejects with Unauthorized on a seed 401', async () => {
        stubBalanceStatuses([{ status: 401 }])
        const storage = seededStorage()
        const p = makeProvider(storage)
        stubSocket(p)
        const listener = vi.fn()

        try {
          const error = await subscribeSummary(p, listener).catch(
            (err: unknown) => err
          )

          expect(error).toMatchObject({
            code: PerpsErrorCode.Unauthorized,
            tool: ONDO_PROVIDER_KEY,
            cause: expect.any(OndoSessionExpiredError),
          })
          expect(await storage.get(SESSION_KEY)).toBeNull()
          expect(listener).not.toHaveBeenCalled()
        } finally {
          p.close()
        }
      })

      it.each([
        'accountSummary',
        'orderUpdates',
        'fills',
        'positions',
      ] as const)('throws SetupRequired for a later %s subscribe without a venue request', async (channel) => {
        const { urls } = stubBalanceStatuses([{ status: 401 }])
        const p = makeProvider()
        const send = stubSocket(p)

        try {
          await expect(subscribeSummary(p, vi.fn())).rejects.toMatchObject({
            code: PerpsErrorCode.Unauthorized,
          })
          send.mockClear()
          urls.length = 0

          await expect(
            p.subscribe({ channel, dex: 'ondo', address: TEST_ADDR }, vi.fn())
          ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
          expect(urls).toEqual([])
          expect(send).not.toHaveBeenCalled()
        } finally {
          p.close()
        }
      })

      it('evicts the stored session on a refresh 401 and emits nothing more', async () => {
        const { authHeaders } = stubBalanceStatuses([
          { status: 200 },
          { status: 401 },
        ])
        const storage = seededStorage()
        const p = makeProvider(storage)
        stubSocket(p)
        const listener = vi.fn()

        try {
          await subscribeSummary(p, listener)
          feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })

          await vi.waitFor(async () =>
            expect(await storage.get(SESSION_KEY)).toBeNull()
          )
          expect(authHeaders).toEqual(['Bearer jwt-abc', 'Bearer jwt-abc'])
          expect(listener).toHaveBeenCalledTimes(1)
        } finally {
          p.close()
        }
      })

      it('keeps the session and propagates a non-401 seed error unchanged', async () => {
        stubBalanceStatuses([{ status: 500 }])
        const storage = seededStorage()
        const p = makeProvider(storage)
        stubSocket(p)

        try {
          await expect(subscribeSummary(p, vi.fn())).rejects.toBeInstanceOf(
            OndoApiError
          )
          expect(await storage.get(SESSION_KEY)).not.toBeNull()
        } finally {
          p.close()
        }
      })

      it('keeps the session on a non-401 refresh error', async () => {
        const { authHeaders } = stubBalanceStatuses([
          { status: 200 },
          { status: 500 },
        ])
        const storage = seededStorage()
        const p = makeProvider(storage)
        stubSocket(p)

        try {
          await subscribeSummary(p, vi.fn())
          feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })

          await vi.waitFor(() => expect(authHeaders).toHaveLength(2))
          await new Promise((resolve) => setTimeout(resolve, 0))
          expect(await storage.get(SESSION_KEY)).not.toBeNull()
        } finally {
          p.close()
        }
      })

      it('evicts only the read wallet when a seed superseded by a close is rejected', async () => {
        vi.useFakeTimers()
        const held = gate()
        stubBalanceStatuses([
          { status: 401, gate: held.promise },
          { status: 200 },
        ])
        const storage = seededBothStorage()
        const p = makeProvider(storage)
        p.close()
        stubSocket(p)
        const oldListener = vi.fn()
        const listener = vi.fn()

        try {
          const opening = subscribeSummary(p, oldListener)
          const rejected = expect(opening).rejects.toMatchObject({
            code: PerpsErrorCode.Unauthorized,
          })
          await vi.advanceTimersByTimeAsync(0)
          p.close()
          await p.subscribe(
            { channel: 'accountSummary', dex: 'ondo', address: OTHER_ADDR },
            listener
          )
          held.open()
          await rejected

          expect(await storage.get(SESSION_KEY)).toBeNull()
          expect(await storage.get(OTHER_SESSION_KEY)).not.toBeNull()
          expect(oldListener).not.toHaveBeenCalled()
          expect(listener).toHaveBeenCalledTimes(1)
        } finally {
          p.close()
        }
      })

      it('evicts only the read wallet when a refresh superseded by a wallet switch is rejected', async () => {
        vi.useFakeTimers()
        const held = gate()
        const { authHeaders } = stubBalanceStatuses([
          { status: 200 },
          { status: 401, gate: held.promise },
          { status: 200 },
        ])
        const storage = seededBothStorage()
        const p = makeProvider(storage)
        p.close()
        stubSocket(p)
        const oldListener = vi.fn()
        const listener = vi.fn()

        try {
          const opening = subscribeSummary(p, oldListener)
          await vi.advanceTimersByTimeAsync(0)
          const unsubscribe = await opening
          feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
          await vi.advanceTimersByTimeAsync(0)
          unsubscribe()
          await vi.advanceTimersByTimeAsync(300)

          const reopening = p.subscribe(
            { channel: 'accountSummary', dex: 'ondo', address: OTHER_ADDR },
            listener
          )
          await vi.advanceTimersByTimeAsync(0)
          await reopening
          held.open()
          await vi.advanceTimersByTimeAsync(0)

          expect(authHeaders).toEqual([
            'Bearer jwt-a',
            'Bearer jwt-a',
            'Bearer jwt-b',
          ])
          expect(await storage.get(SESSION_KEY)).toBeNull()
          expect(await storage.get(OTHER_SESSION_KEY)).not.toBeNull()
          expect(oldListener).toHaveBeenCalledTimes(1)
          expect(listener).toHaveBeenCalledTimes(1)
        } finally {
          p.close()
        }
      })
    })

    it('throws SetupRequired when no session token is stored', async () => {
      stubFetch(() => BALANCE)
      const p = makeProvider(createMemoryStorage())
      stubSocket(p)

      await expect(subscribeSummary(p, vi.fn())).rejects.toMatchObject({
        code: PerpsErrorCode.SetupRequired,
      })
      p.close()
    })
  })
})
