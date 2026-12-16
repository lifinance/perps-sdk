import { describe, expect, it } from 'vitest'
import {
  ExplorerChainId,
  explorerTxUrl,
  explorerTxUrlFromBase,
} from './explorer.js'

describe('explorerTxUrl', () => {
  it('builds an Etherscan URL for Ethereum L1', () => {
    expect(explorerTxUrl(ExplorerChainId.ETHEREUM, '0xabc')).toBe(
      'https://etherscan.io/tx/0xabc'
    )
  })

  it('returns undefined for an empty hash', () => {
    expect(explorerTxUrl(ExplorerChainId.ETHEREUM, '')).toBeUndefined()
  })

  it('returns undefined for an absent hash', () => {
    expect(explorerTxUrl(ExplorerChainId.ETHEREUM, undefined)).toBeUndefined()
  })
})

describe('explorerTxUrlFromBase', () => {
  it('concatenates an explicit base URL with the tx hash', () => {
    expect(explorerTxUrlFromBase('https://scan.example/tx/', '0xabc')).toBe(
      'https://scan.example/tx/0xabc'
    )
  })

  it('returns undefined when the base URL is absent', () => {
    expect(explorerTxUrlFromBase(undefined, '0xabc')).toBeUndefined()
  })

  it('returns undefined when the tx hash is absent', () => {
    expect(
      explorerTxUrlFromBase('https://scan.example/tx/', undefined)
    ).toBeUndefined()
  })
})
