import { getAddress, zeroAddress } from 'viem'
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

  const ethereumUsdc = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
  it.each([
    ['ETHEREUM_USDC', 1, ethereumUsdc, 6],
    ['LIGHTER_USDC', 3586256, ethereumUsdc, 6],
    // Hyperliquid spot USDC has a different address and eight decimals.
    ['HYPERLIQUID_USDC', 1337, '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 6],
    ['ROBINHOOD_USDG', 4663, '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168', 6],
    ['ETHEREUM_NATIVE_GAS', 1, zeroAddress, 18],
    ['ROBINHOOD_NATIVE_GAS', 4663, zeroAddress, 18],
  ] as const)('%s uses the deposit chain, address and precision', (name, chainId, address, decimals) => {
    expect(depositAssets).toHaveProperty(name, { chainId, address, decimals })
  })
})
