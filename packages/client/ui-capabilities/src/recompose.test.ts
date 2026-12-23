/**
 * Recompose-contract tests: live MCP apply goes through the HMR service,
 * never through a Cordis `root` property, and degrades to false without
 * throwing when HMR is absent or reconciliation fails.
 */

import { describe, expect, it } from 'vitest'
import { recomposeProfile } from './recompose.ts'
import type { CapabilitiesHost } from './types.ts'

type HostLike = {
  webServer: unknown
  skills: unknown
  get?: (name: string) => unknown
}

function stubHost(over: Partial<HostLike> = {}): CapabilitiesHost {
  return {
    webServer: { register: () => () => undefined },
    skills: {},
    ...over,
  } as unknown as CapabilitiesHost
}

function hmrStub(reconcile: () => Promise<{
  warnings: readonly string[]
  pending: readonly unknown[]
  restartReason?: string
}>): {
  runExclusive: <T>(operation: () => Promise<T>) => Promise<T>
  reconcileProfile: () => Promise<{
    warnings: readonly string[]
    pending: readonly unknown[]
    restartReason?: string
  }>
} {
  let exclusive = false
  return {
    runExclusive: async <T>(operation: () => Promise<T>): Promise<T> => {
      exclusive = true
      try {
        return await operation()
      } finally {
        exclusive = false
      }
    },
    reconcileProfile: () => {
      if (!exclusive) return Promise.reject(new Error('HMR profile reconciliation must run inside runExclusive'))
      return reconcile()
    },
  }
}

describe('recomposeProfile（在线重组）', () => {
  it('is false without service access', async () => {
    await expect(recomposeProfile(stubHost())).resolves.toBe(false)
  })

  it('is false when HMR is absent', async () => {
    const host = stubHost({ get: () => undefined })
    await expect(recomposeProfile(host)).resolves.toBe(false)
  })

  it('does not read a Cordis root property', async () => {
    const host = stubHost({ get: () => undefined })
    Object.defineProperty(host, 'root', {
      get() {
        throw new Error('cannot get property "root" without inject')
      },
    })
    await expect(recomposeProfile(host)).resolves.toBe(false)
  })

  it('asks HMR to reconcile the profile and reports a live apply', async () => {
    let ran = false
    const hmr = hmrStub(() => {
      ran = true
      return Promise.resolve({ warnings: [], pending: [] })
    })
    const host = stubHost({ get: name => (name === 'hmr' ? hmr : undefined) })
    Object.defineProperty(host, 'root', {
      get() {
        throw new Error('cannot get property "root" without inject')
      },
    })
    await expect(recomposeProfile(host)).resolves.toBe(true)
    expect(ran).toBe(true)
  })

  it('is false when HMR reports that a restart is required', async () => {
    const hmr = hmrStub(() => Promise.resolve({ warnings: [], pending: [], restartReason: 'package-moved' }))
    const host = stubHost({ get: name => (name === 'hmr' ? hmr : undefined) })
    await expect(recomposeProfile(host)).resolves.toBe(false)
  })

  it('is false when HMR leaves modules pending a restart', async () => {
    const hmr = hmrStub(() => Promise.resolve({
      warnings: [],
      pending: [{ url: 'file:///tmp/x.js', reason: 'host-module' }],
    }))
    const host = stubHost({ get: name => (name === 'hmr' ? hmr : undefined) })
    await expect(recomposeProfile(host)).resolves.toBe(false)
  })

  it('is false when HMR reconciliation throws', async () => {
    const hmr = hmrStub(() => Promise.reject(new Error('candidate activation failed')))
    const host = stubHost({ get: name => (name === 'hmr' ? hmr : undefined) })
    await expect(recomposeProfile(host)).resolves.toBe(false)
  })
})
