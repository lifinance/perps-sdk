import { describe, expect, it } from 'vitest'
import { PerpsErrorMessage } from '../errors/constants.js'
import { AgentKeyStore } from './AgentKeyStore.js'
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
