import { describe, expect, it } from 'vitest'
import { createMemoryStorage } from './storage.js'

describe('createMemoryStorage', () => {
  it('overwrites and removes a value, after which get returns null', async () => {
    const store = createMemoryStorage()
    await store.set('k', 'first')
    await store.set('k', 'second')
    await expect(store.get('k')).resolves.toBe('second')
    await store.remove('k')
    await expect(store.get('k')).resolves.toBeNull()
  })

  it('isolates state between independent instances', async () => {
    const a = createMemoryStorage()
    const b = createMemoryStorage()
    await a.set('k', 'a-value')
    await expect(b.get('k')).resolves.toBeNull()
  })
})
