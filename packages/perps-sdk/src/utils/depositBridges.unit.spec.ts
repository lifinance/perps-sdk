import { describe, expect, it } from 'vitest'
import { DEPOSIT_DENIED_BRIDGES, findDeniedBridge } from './depositBridges.js'

describe('DEPOSIT_DENIED_BRIDGES', () => {
  it('cannot be changed at runtime', () => {
    expect(Object.isFrozen(DEPOSIT_DENIED_BRIDGES)).toBe(true)
    expect(() => (DEPOSIT_DENIED_BRIDGES as string[]).push('stargate')).toThrow(
      TypeError
    )
    expect(DEPOSIT_DENIED_BRIDGES).toEqual(['polymerStandard'])
  })
})

describe('findDeniedBridge', () => {
  it.each([
    [
      'a step tool',
      { steps: [{ tool: 'polymerStandard' }] },
      'polymerStandard',
    ],
    [
      'an included step tool',
      {
        steps: [{ tool: 'lifi', includedSteps: [{ tool: 'polymerStandard' }] }],
      },
      'polymerStandard',
    ],
    [
      'a toolDetails key',
      { steps: [{ tool: 'lifi', toolDetails: { key: 'polymerStandard' } }] },
      'polymerStandard',
    ],
    [
      'another case',
      { steps: [{ tool: 'POLYMERSTANDARD' }] },
      'POLYMERSTANDARD',
    ],
  ])('finds a denied bridge in %s', (_, route, expected) => {
    expect(findDeniedBridge(route)).toBe(expected)
  })

  it.each([
    ['no steps', { steps: [] }],
    ['allowed tools', { steps: [{ tool: 'stargate', includedSteps: [] }] }],
    ['a step without included steps', { steps: [{ tool: 'stargate' }] }],
  ])('finds no denied bridge with %s', (_, route) => {
    expect(findDeniedBridge(route)).toBeUndefined()
  })
})
