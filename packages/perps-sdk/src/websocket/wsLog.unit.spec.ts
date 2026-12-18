import { afterEach, describe, expect, it, vi } from 'vitest'
import { wsLog } from './wsLog.js'

describe('wsLog', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('truncates an oversized malformed frame and reports its original length', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const raw = 'x'.repeat(1000)

    wsLog.parseFailure('lighter', raw)

    const payload = warn.mock.calls[0][1]
    expect(payload.length).toBeLessThan(raw.length)
    expect(payload).toContain(raw.slice(0, 512))
    expect(payload).toContain('1000 chars')
  })

  describe('skippedRow', () => {
    it('warns once for each provider, row, field and market, whatever the value', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      wsLog.skippedRow('lighter', 'order book level', 'size', 'bad-1', '0')
      wsLog.skippedRow('lighter', 'order book level', 'size', 'bad-2', '0')
      wsLog.skippedRow('lighter', 'order book level', 'price', 'bad-1', '0')
      wsLog.skippedRow('lighter', 'order book level', 'size', 'bad-3', '1')

      expect(warn.mock.calls.map(([message]) => message)).toEqual([
        "[lighter:ws] skipping order book level row on market '0': `size` is not a valid decimal: 'bad-1'",
        "[lighter:ws] skipping order book level row on market '0': `price` is not a valid decimal: 'bad-1'",
        "[lighter:ws] skipping order book level row on market '1': `size` is not a valid decimal: 'bad-3'",
      ])
    })
  })

  describe('droppedRow', () => {
    it('warns once for each provider, row and reason', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      wsLog.droppedRow('ondo', 'order', 'bad status: expired')
      wsLog.droppedRow('ondo', 'order', 'bad status: expired')
      wsLog.droppedRow('ondo', 'order', 'bad status: unknown')
      wsLog.droppedRow('ondo', 'fill', 'bad status: expired')

      expect(warn.mock.calls.map(([message]) => message)).toEqual([
        '[ondo:ws] skipping order row: bad status: expired',
        '[ondo:ws] skipping order row: bad status: unknown',
        '[ondo:ws] skipping fill row: bad status: expired',
      ])
    })

    it('cuts a long reason in the key and the message', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      wsLog.droppedRow('ondo', 'order', `${'x'.repeat(64)}-first`)
      wsLog.droppedRow('ondo', 'order', `${'x'.repeat(64)}-second`)

      expect(warn.mock.calls.map(([message]) => message)).toEqual([
        `[ondo:ws] skipping order row: ${'x'.repeat(64)}…`,
      ])
    })
  })
})
