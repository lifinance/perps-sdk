import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  lighterWasmBinaryUrl,
  resolveEmittedBinaryUrl,
} from './wasmBinaryUrl.js'

/**
 * Go's `wasm_exec.js`, vendored verbatim from the toolchain that compiled
 * `lighter-signer.wasm`. It is the source the packaged runtime module is
 * generated from and must never be edited.
 */
const GO_WASM_EXEC_SOURCE = new URL('../../wasm/wasm_exec.js', import.meta.url)

const GENERATED_MODULE = new URL(
  './generated/wasmExecRuntime.ts',
  import.meta.url
)

describe('packaged Go wasm_exec runtime module', () => {
  it('carries the vendored Go source verbatim', () => {
    const source = readFileSync(GO_WASM_EXEC_SOURCE, 'utf8')
    expect(source).toContain('Copyright 2018 The Go Authors')
    expect(readFileSync(GENERATED_MODULE, 'utf8')).toContain(source)
  })
})

describe('packaged WASM binary asset', () => {
  it('resolves a package-relative asset URL, not a cwd-relative one', () => {
    expect(lighterWasmBinaryUrl.href).toMatch(/\/wasm\/lighter-signer\.wasm$/)
    expect(lighterWasmBinaryUrl.href).not.toContain('/src/signers/')
  })

  it('points at the installed binary on Node', () => {
    const bytes = readFileSync(lighterWasmBinaryUrl)
    // The Go signer binary is ~6.8 MB; a truncated or wrong file is not.
    expect(bytes.byteLength).toBeGreaterThan(5_000_000)
    expect(bytes.subarray(0, 4).toString('binary')).toBe('\0asm')
  })

  it('keeps the binary out of JavaScript — the runtime module carries no wasm bytes', () => {
    expect(readFileSync(GENERATED_MODULE).byteLength).toBeLessThan(100_000)
  })
})

const WASM_MAGIC = Buffer.from([0x00, 0x61, 0x73, 0x6d])

const packageRoot = join(import.meta.dirname, '..', '..')

describe('packaged signer binary resolvers', () => {
  it('points Node ESM at the packaged binary', () => {
    expect(lighterWasmBinaryUrl.protocol).toBe('file:')
    expect(lighterWasmBinaryUrl.pathname).toBe(
      join(packageRoot, 'wasm', 'lighter-signer.wasm')
    )
    expect(readFileSync(lighterWasmBinaryUrl).subarray(0, 4)).toEqual(
      WASM_MAGIC
    )
  })

  it('resolves the same binary from the CommonJS twin', () => {
    const { lighterWasmBinaryUrl: fromCjs } = createRequire(import.meta.url)(
      './wasmBinaryUrl.cjs'
    ) as { lighterWasmBinaryUrl: URL }

    expect(fromCjs.href).toBe(lighterWasmBinaryUrl.href)
  })

  it('offers no emitted-asset recovery under CommonJS', async () => {
    const { resolveEmittedBinaryUrl: fromCjs } = createRequire(import.meta.url)(
      './wasmBinaryUrl.cjs'
    ) as { resolveEmittedBinaryUrl: () => Promise<URL | undefined> }

    await expect(fromCjs()).resolves.toBeUndefined()
  })

  it('keeps the recovery import behind webpack and Turbopack ignore comments', () => {
    // Both bundlers rewrite the static URL correctly and cannot compile Vite's
    // `?url` query, so following this import would break their builds.
    const source = readFileSync(
      join(packageRoot, 'src', 'signers', 'wasmBinaryUrl.js'),
      'utf8'
    )

    expect(source).toContain(
      "import(\n    /* webpackIgnore: true */ /* turbopackIgnore: true */ './wasmBinaryUrl.vite.js'\n  )"
    )
  })

  it('recovers Vite emitted asset URLs when the bundler provides one', async () => {
    // Vitest resolves `?url` the same way Vite does, so the recovery twin loads
    // here and yields the packaged binary rather than the cache-relative path.
    const emitted = await resolveEmittedBinaryUrl()

    expect(emitted).toBeInstanceOf(URL)
    expect(emitted?.pathname).toContain('lighter-signer')
  })
})
