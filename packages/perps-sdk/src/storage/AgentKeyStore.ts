import { PerpsErrorCode } from '@lifi/perps-types'
import { type Address, type Hex, isAddress, isHex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { PerpsErrorMessage } from '../errors/constants.js'
import { PerpsError } from '../errors/PerpsError.js'
import { localStorageAdapter } from './encryptedStorage.js'
import { parseStoredRecord } from './parseStoredRecord.js'
import type { StorageAdapter } from './types.js'

/**
 * Agent keypair: an EVM keypair the user approves (via `APPROVE_AGENT`) to
 * sign trading actions on their behalf, so each order does not require a
 * wallet prompt. `privateKey` is a 32-byte EVM hex key.
 * @public
 */
export interface AgentKey {
  address: Address
  privateKey: Hex
}

const isParsablePrivateKey = (value: unknown): value is Hex => {
  if (!isHex(value)) {
    return false
  }
  try {
    privateKeyToAccount(value)
    return true
  } catch {
    return false
  }
}

const isAgentKey = (value: unknown): value is AgentKey => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const { address, privateKey } = value as Record<string, unknown>
  return (
    typeof address === 'string' &&
    isAddress(address) &&
    isParsablePrivateKey(privateKey)
  )
}

/**
 * Where an {@link AgentKeyStore} keeps its records: the storage key is
 * `${prefix}:${user address}:${providerKey}`. `tool` tags its errors.
 * @public
 */
export interface AgentKeyStoreOptions {
  prefix: string
  providerKey: string
  tool: string
}

/**
 * Owns the agent keypair lifecycle of one provider: generate, persist, look
 * up and remove. Keyed per user address. Persisted via the injected
 * {@link StorageAdapter} (browser `localStorage` by default).
 *
 * @security The default adapter encrypts records at rest (AES-GCM-256 via
 * WebCrypto, keyed by a non-extractable key held in IndexedDB) before writing
 * ciphertext to `localStorage`, defeating generic storage/disk scanning and raw
 * key exfiltration. It does not defend against malware targeting this SDK or a
 * fully compromised page — a same-origin script can still drive this store to
 * decrypt. The agent key signs trading actions only: a withdrawal needs the
 * user's wallet signature.
 * @public
 */
export class AgentKeyStore {
  private storage: StorageAdapter
  private cache: Map<string, AgentKey> = new Map()

  constructor(
    private readonly options: AgentKeyStoreOptions,
    storage?: StorageAdapter
  ) {
    this.storage = storage ?? localStorageAdapter
  }

  private storageKey(address: Address): string {
    return `${this.options.prefix}:${address.toLowerCase()}:${this.options.providerKey}`
  }

  /**
   * Get the existing agent for a user address.
   *
   * @throws {PerpsError} `AgentNotFound` when no agent exists, or
   * `AgentStorageCorrupt` when a record is present but malformed (so callers
   * never act on a structurally-invalid keypair, and `getOrCreate` does not
   * silently overwrite a poisoned-but-recoverable entry).
   */
  async get(address: Address): Promise<AgentKey> {
    const key = this.storageKey(address)

    const cached = this.cache.get(key)
    if (cached) {
      return cached
    }

    const stored = await this.storage.get(key)
    const agent = parseStoredRecord(stored, isAgentKey)
    if (agent) {
      this.cache.set(key, agent)
      return agent
    }

    const corrupt = stored !== null
    const error = new PerpsError(
      PerpsErrorCode.SDKError,
      corrupt
        ? PerpsErrorMessage.AgentStorageCorrupt
        : PerpsErrorMessage.AgentNotFound
    )
    error.tool = this.options.tool
    throw error
  }

  /**
   * Get the existing agent for a user address, or create and persist one.
   * Regenerates only on genuine absence; a malformed stored record surfaces
   * as `AgentStorageCorrupt` rather than being overwritten with a fresh key.
   */
  async getOrCreate(address: Address): Promise<AgentKey> {
    try {
      return await this.get(address)
    } catch (error) {
      if (
        !(error instanceof PerpsError) ||
        error.message !== PerpsErrorMessage.AgentNotFound
      ) {
        throw error
      }
      const privateKey = generatePrivateKey()
      const account = privateKeyToAccount(privateKey)

      const agent: AgentKey = {
        address: account.address,
        privateKey,
      }

      const key = this.storageKey(address)
      await this.storage.set(key, JSON.stringify(agent))
      this.cache.set(key, agent)

      return agent
    }
  }

  /** Whether an agent exists for the user address. */
  async has(address: Address): Promise<boolean> {
    try {
      await this.get(address)
      return true
    } catch {
      return false
    }
  }

  /**
   * Remove the agent for a user address. Call when the user revokes agent
   * authorization.
   */
  async remove(address: Address): Promise<void> {
    const key = this.storageKey(address)
    this.cache.delete(key)
    await this.storage.remove(key)
  }

  /**
   * Import an existing agent keypair (e.g. restoring from backup or pinning a
   * specific key) and persist it.
   */
  async import(address: Address, privateKey: Hex): Promise<AgentKey> {
    const account = privateKeyToAccount(privateKey)

    const agent: AgentKey = {
      address: account.address,
      privateKey,
    }

    const key = this.storageKey(address)
    await this.storage.set(key, JSON.stringify(agent))
    this.cache.set(key, agent)

    return agent
  }

  /** Clear the in-memory cache. Does not remove persisted agents. */
  clearCache(): void {
    this.cache.clear()
  }
}
