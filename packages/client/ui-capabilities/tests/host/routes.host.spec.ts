import { HarnessError } from '@deepseek-ai/dsh-error'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { mountCapabilitiesRoutes } from '../../src/routes.ts'
import type { CapabilitiesHost, WebServerService } from '../../src/types.ts'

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
      registerInvocationBlocker: () => () => {},
      registerSourceFilter: () => ({ refresh() {}, dispose() {} }),
      observeLoads: () => () => {},
      registerDisabledFiles: () => () => {},
      list: () => Promise.resolve([]),
      get: () => Promise.resolve(undefined),
      catalogDescription: () => '',
    },
  }
  const dispose = mountCapabilitiesRoutes(host, { profileDirPath: home, dshHomePath: home, remountProvider: async () => {} })
  async function call(path: string, method: string, origin: string) {
    const socket = new Socket()
    Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1' })
    const request = new IncomingMessage(socket)
    request.method = method
    request.headers = { origin, host: 'localhost:3080' }
    request.push(Buffer.from('invalid JSON'))
    request.push(null)
    const response = new ServerResponse(request)
    const writeHead = vi.spyOn(response, 'writeHead').mockReturnValue(response)
    const end = vi.spyOn(response, 'end').mockReturnValue(response)
    const route = routes.get('/dsh-plugin-capabilities/' + path)
    if (!route) throw new HarnessError('Missing route: ' + path, 'TEST_ROUTE_MISSING')
    await route.handler(request, response)
    socket.destroy()
    return { writeHead, end }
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
