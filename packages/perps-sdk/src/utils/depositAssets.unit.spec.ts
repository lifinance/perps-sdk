import { getAddress } from 'viem'
import { describe, expect, it } from 'vitest'
import type { DeclaredDepositAsset } from '../types/deposit.js'
import * as depositAssets from './depositAssets.js'

const declared = Object.entries(depositAssets) as [
  string,
  DeclaredDepositAsset,
][]

describe('declared deposit assets', () => {
  it.each(declared)('%s carries an EIP-55 checksummed address', (_, asset) => {
    expect(asset.address).toBe(getAddress(asset.address))
  })

  it.each(declared)('%s declares a chain and decimals', (_, asset) => {
    expect(asset.chainId).toBeGreaterThan(0)
    expect(asset.decimals).toBeGreaterThan(0)
  })
})
