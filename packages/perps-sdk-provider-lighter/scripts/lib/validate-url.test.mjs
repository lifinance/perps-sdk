import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildValidatedUrl } from './validate-url.js'

describe('buildValidatedUrl - SSRF hostname validation', () => {
  it('allows 127.0.0.1 URLs', () => {
    assert.equal(
      buildValidatedUrl('http://127.0.0.1:3000/foo'),
      'http://127.0.0.1:3000/foo'
    )
  })

  it('allows localhost URLs', () => {
    assert.equal(
      buildValidatedUrl('http://localhost:3000/bar'),
      'http://localhost:3000/bar'
    )
  })

  it('rejects external hostnames', () => {
    assert.throws(() => buildValidatedUrl('http://evil.com/x'), /Invalid host/)
  })

  it('rejects file protocol', () => {
    assert.throws(
      () => buildValidatedUrl('file:///etc/passwd'),
      /Invalid protocol/
    )
  })

  it('rejects path traversal', () => {
    assert.throws(
      () => buildValidatedUrl('http://127.0.0.1/foo/../bar'),
      /Invalid path/
    )
  })

  it('rejects malformed URLs', () => {
    assert.throws(() => buildValidatedUrl('not-a-url'), /Invalid URL/)
  })
})
