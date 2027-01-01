/** Host plugin lifecycle mounts the Settings routes and its filesystem provider under the active profile. */
import { Context } from '@deepseek-ai/cordis'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { apply, name, inject } from '../../src/index.ts'
import type { WebServerService } from '../../src/types.ts'

type Route = Parameters<WebServerService['register']>[0]

it('requires the branded resource root and real host service faces', () => {
  const home = mkdtempSync(join(tmpdir(), 'cap-entry-invalid-'))
  vi.stubEnv('DSH_ZJH_BRAND_ROOT', join(home, 'missing'))
  const injectServices = vi.fn()
  try {
    expect(() => { apply(new Context().extend({ inject: injectServices }), { product: true }) }).toThrow(/brand root/)
    expect(injectServices).not.toHaveBeenCalled()
    const invalid = new Context().extend({ inject: (_keys: string[], callback: (ctx: Context) => void) => { callback(new Context()) } })
    expect(() => { apply(invalid) }).toThrow(/host services/)
  } finally {
    vi.unstubAllEnvs()
    rmSync(home, { recursive: true, force: true })
  }
})

it('mounts the provider and routes on the fake host and releases route registrations on disposal', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cap-entry-lifecycle-'))
  vi.stubEnv('DSH_HOME', home)
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  mkdirSync(join(home, 'profiles', 'test'), { recursive: true })
  const routes = new Map<string, Route>()
  const disposers: Array<() => void> = []
  const disposeFiber = vi.fn(async () => {})
  const plugin = vi.fn(() => ({ dispose: disposeFiber }))
  const host: Context = new Context().extend({
    bail: () => undefined,
    get: () => undefined,
    plugin,
    webServer: {
      register(route: Route) {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    },
    skills: {
      registerInvocationBlocker: () => () => {},
      registerSourceFilter: () => ({ refresh() {}, dispose() {} }),
      observeLoads: () => () => {},
      registerDisabledFiles: () => () => {},
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(undefined),
      catalogDescription: () => '',
    },
    inject: (keys: string[], callback: (ctx: Context) => void) => {
      expect(keys).toEqual(['webServer', 'skills'])
      callback(host)
    },
    effect(callback: () => () => void) {
      disposers.push(callback())
    },
  })
  try {
    expect(name).toBe('@deepseek-ai/dsh-client-ui-capabilities')
    expect(inject).toEqual(['webServer', 'skills'])
    apply(host, { profile: 'test' })
    await vi.waitFor(() => { expect(plugin).toHaveBeenCalledOnce() })
    expect(routes.has('/dsh-plugin-capabilities/skills')).toBe(true)
    expect(routes.has('/dsh-plugin-capabilities/mcp')).toBe(true)
    expect(routes.has('/dsh-plugin-capabilities/workspaces')).toBe(true)
  } finally {
    for (const dispose of disposers.reverse()) dispose()
    expect(routes.size).toBe(0)
    vi.unstubAllEnvs()
    rmSync(home, { recursive: true, force: true })
  }
})
