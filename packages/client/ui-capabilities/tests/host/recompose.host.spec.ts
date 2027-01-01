/**
 * Recompose-contract tests: live MCP apply goes through the HMR service,
 * never through a Cordis `root` property, and degrades to false without
 * throwing when HMR is absent or reconciliation fails.
 */

import { HarnessError } from '@deepseek-ai/dsh-error'
import { describe, expect, it } from 'vitest'
import { recomposeProfile } from '../../src/recompose.ts'
import type { CapabilitiesHost } from '../../src/types.ts'

type HostLike = Pick<CapabilitiesHost, 'get'>

function stubHost(over: Partial<HostLike> = {}): CapabilitiesHost {
  return {
    webServer: { register: () => () => undefined },
    skills: {
      registerInvocationBlocker: () => () => {},
      registerSourceFilter: () => ({ refresh() {}, dispose() {} }),
      observeLoads: () => () => {},
      catalogDescription: () => '',
      registerDisabledFiles: () => () => undefined,
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(undefined),
    },
    bail: () => undefined,
    ...over,
  }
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
      if (!exclusive) return Promise.reject(new HarnessError('HMR profile reconciliation must run inside runExclusive', 'TEST_HMR_RECONCILE_ORDER'))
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
        throw new HarnessError('cannot get property "root" without inject', 'TEST_ROOT_ACCESS')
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
        throw new HarnessError('cannot get property "root" without inject', 'TEST_ROOT_ACCESS')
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
    const hmr = hmrStub(() => Promise.reject(new HarnessError('candidate activation failed', 'TEST_HMR_ACTIVATION_FAILURE')))
    const host = stubHost({ get: name => (name === 'hmr' ? hmr : undefined) })
    await expect(recomposeProfile(host)).resolves.toBe(false)
  })
})


it('does not report live application for old or malformed HMR service contracts', async () => {
  for (const hmr of [{ reconcileProfile: () => ({}) }, { runExclusive: () => null, reconcileProfile: () => ({}) }]) {
    await expect(recomposeProfile(stubHost({ get: () => hmr }))).resolves.toBe(false)
  }
  const hmr = { runExclusive: (run: () => unknown) => run(), reconcileProfile: () => ({ pending: 'unknown' }) }
  await expect(recomposeProfile(stubHost({ get: () => hmr }))).resolves.toBe(false)
})
