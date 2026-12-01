import { OrderStatus, PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { mapOrderStatus, parseOrderId } from './mapOrder.js'

describe('parseOrderId', () => {
  it.each([
    [9007199254740991, '9007199254740991'],
    ['9007199254740991', '9007199254740991'],
    [0, '0'],
    ['263825110300', '263825110300'],
  ])('keeps the safe integer id %s', (oid, expected) => {
    expect(parseOrderId(oid)).toBe(expected)
  })

  it.each([
    9007199254740992,
    '9007199254740992',
    -1,
    '-1',
    1.5,
    '1e3',
    '',
  ])('refuses the id %s', (oid) => {
    expect(() => parseOrderId(oid)).toThrow(
      expect.objectContaining({ code: PerpsErrorCode.ThirdPartyError })
    )
  })
})

describe('mapOrderStatus', () => {
  it.each([
    ['Open', OrderStatus.OPEN],
    ['PartialFilled', OrderStatus.PARTIALLY_FILLED],
    ['filled', OrderStatus.FILLED],
    ['PartialCanceled', OrderStatus.CANCELLED],
  ])('maps %s', (status, expected) => {
    expect(mapOrderStatus(status).status).toBe(expected)
  })
})
