import {
  type ActionResult,
  ActionType,
  UserActionStatus,
} from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { PerpsErrorMessage } from '../errors/constants.js'
import {
  AgentKeyStore,
  getAgentToRevoke,
  removeAgentOnRevoke,
} from './AgentKeyStore.js'
import { createMemoryStorage } from './storage.js'

const USER = '0xF69d98DBa4B6A9312800e05A50e6b8ADb50054C3'
const OPTIONS = { prefix: 'test-agent', providerKey: 'venue', tool: 'tool-x' }

describe('AgentKeyStore', () => {
  it('stores the agent under the prefix, the user and the provider key', async () => {
    const storage = createMemoryStorage()
    const store = new AgentKeyStore(OPTIONS, storage)

    const agent = await store.getOrCreate(USER)

    await expect(
      storage.get(`test-agent:${USER.toLowerCase()}:venue`)
    ).resolves.toBe(JSON.stringify(agent))
  })

  it('tags a missing agent with the tool', async () => {
    const store = new AgentKeyStore(OPTIONS, createMemoryStorage())

    await expect(store.get(USER)).rejects.toMatchObject({
      message: PerpsErrorMessage.AgentNotFound,
      tool: 'tool-x',
    })
  })
})

describe('AgentKeyStore defaults', () => {
  it('stores under the lifi-perps-agent prefix when none is given', async () => {
    const storage = createMemoryStorage()
    const store = new AgentKeyStore(
      { providerKey: 'venue', tool: 'tool-x' },
      storage
    )

    const agent = await store.getOrCreate(USER)

    await expect(
      storage.get(`lifi-perps-agent:${USER.toLowerCase()}:venue`)
    ).resolves.toBe(JSON.stringify(agent))
  })
})

describe('getAgentToRevoke', () => {
  it('gives the stored agent', async () => {
    const store = new AgentKeyStore(OPTIONS, createMemoryStorage())
    const agent = await store.getOrCreate(USER)

    await expect(getAgentToRevoke(store, USER, 'venue')).resolves.toEqual(agent)
  })

  it('throws when no agent is stored, and creates none', async () => {
    const store = new AgentKeyStore(OPTIONS, createMemoryStorage())

    await expect(getAgentToRevoke(store, USER, 'venue')).rejects.toThrow(
      `Nothing to revoke for '${ActionType.REVOKE_SESSION_AGENT}' on 'venue': no session agent is stored for ${USER}.`
    )
    await expect(store.has(USER)).resolves.toBe(false)
  })
})

describe('removeAgentOnRevoke', () => {
  it.each<[ActionResult, boolean]>([
    [
      {
        action: ActionType.REVOKE_SESSION_AGENT,
        status: UserActionStatus.Accepted,
      },
      false,
    ],
    [
      {
        action: ActionType.REVOKE_SESSION_AGENT,
        status: UserActionStatus.Submitted,
      },
      false,
    ],
    [
      {
        action: ActionType.REVOKE_SESSION_AGENT,
        status: UserActionStatus.Indeterminate,
        error: 'timeout',
      },
      true,
    ],
    [
      { action: ActionType.APPROVE_AGENT, status: UserActionStatus.Accepted },
      true,
    ],
  ])('after %o, keeps the agent: %s', async (result, kept) => {
    const store = new AgentKeyStore(OPTIONS, createMemoryStorage())
    await store.getOrCreate(USER)

    await removeAgentOnRevoke(store, USER, [result])

    await expect(store.has(USER)).resolves.toBe(kept)
  })
})
