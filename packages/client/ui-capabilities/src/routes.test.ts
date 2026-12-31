import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { mountCapabilitiesRoutes } from './routes.ts'
import type { CapabilitiesHost, WebServerService } from './types.ts'

type Route = Parameters<WebServerService['register']>[0]

it('keeps POST method, origin and per-route JSON failure guards, including separate restart policy', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cap-routes-'))
  const routes = new Map<string, Route>()
  const host: CapabilitiesHost = {
    bail: () => undefined,
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    },
    skills: {
      registerDisabledFiles: () => () => {},
      list: async () => [],
      get: async () => undefined,
      catalogDescription: () => '',
    },
  }
  const dispose = mountCapabilitiesRoutes(host, { profileDirPath: home, dshHomePath: home, remountProvider: async () => {} })
  async function call(path: string, method: string, origin: string) {
    const request = Object.assign(Readable.from([Buffer.from('invalid JSON')]), {
      method, headers: { origin, host: 'localhost:3080' }, socket: { remoteAddress: '127.0.0.1' },
    }) as unknown as IncomingMessage
    const response = { writeHead: vi.fn(), end: vi.fn() }
    const route = routes.get('/dsh-plugin-capabilities/' + path)
    if (!route) throw new Error('Missing route: ' + path)
    await route.handler(request, response as unknown as ServerResponse)
    return response
  }
  try {
    const origin = 'http://localhost:3080'
    const reverse = await call('skill/delete', 'GET', origin)
    expect(reverse.writeHead).toHaveBeenCalledWith(405, { allow: 'POST' })
    for (const path of ['skill/delete', 'skills/import', 'roots/add', 'mcp/save', 'restart']) {
      const blocked = await call(path, 'POST', 'https://evil.example')
      expect(blocked.writeHead.mock.calls[0]?.[0]).toBe(403)
      expect(blocked.end).toHaveBeenCalledWith(JSON.stringify({ error: 'untrusted origin' }))
    }
    const skill = await call('skill/delete', 'POST', origin)
    expect(skill.writeHead.mock.calls[0]?.[0]).toBe(500)
    const root = await call('roots/add', 'POST', origin)
    expect(root.writeHead.mock.calls[0]?.[0]).toBe(400)
  } finally {
    dispose()
    rmSync(home, { recursive: true, force: true })
  }
  expect(routes.size).toBe(0)
})
