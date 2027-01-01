/** The Settings route boundary persists only selected local manager state. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { mountCapabilitiesRoutes } from '../../src/routes.ts'
import type { CapabilitiesHost, HostSkill, WebServerService } from '../../src/types.ts'

type Route = Parameters<WebServerService['register']>[0]

it('manages account skill and MCP records without crossing the selected workspace or patch scope', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cap-route-management-'))
  vi.stubEnv('DSH_HOME', home)
  const profile = join(home, 'profiles', 'test')
  const workspace = join(home, 'project')
  mkdirSync(profile, { recursive: true })
  mkdirSync(workspace, { recursive: true })
  const routes = new Map<string, Route>()
  const rows: HostSkill[] = []
  const disabled = new Set<string>()
  const remount = vi.fn(async () => {})
  const host: CapabilitiesHost = {
    bail: () => undefined,
    get: name => name === 'workspaceRegistry' ? { list: () => [{ id: 'project', path: workspace, title: 'Project' }] } : undefined,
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
      registerDisabledFiles(files) {
        for (const file of files) disabled.add(file)
        return () => { for (const file of files) disabled.delete(file) }
      },
      list: () => Promise.resolve(rows),
      get: name => Promise.resolve(rows.find(row => row.name === name) ? { name, description: 'description', content: 'Skill body' } : undefined),
      catalogDescription: () => 'preview',
    },
  }
  const dispose = mountCapabilitiesRoutes(host, { profileDirPath: profile, dshHomePath: home, remountProvider: remount })
  async function call(path: string, data?: unknown): Promise<{ status: number; body: unknown }> {
    const socket = new Socket()
    Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1' })
    const request = new IncomingMessage(socket)
    request.method = data === undefined ? 'GET' : 'POST'
    const base = '/dsh-plugin-capabilities/' + path
    request.url = base
    request.headers = { origin: 'http://localhost:3080', host: 'localhost:3080' }
    if (data !== undefined) request.push(Buffer.from(JSON.stringify(data)))
    request.push(null)
    const response = new ServerResponse(request)
    const writeHead = vi.spyOn(response, 'writeHead').mockReturnValue(response)
    const end = vi.spyOn(response, 'end').mockReturnValue(response)
    const route = routes.get(base.split('?')[0]!)
    if (!route) throw new HarnessError('Missing route: ' + path, 'TEST_ROUTE_MISSING')
    try {
      await route.handler(request, response)
      return { status: writeHead.mock.calls[0]![0], body: JSON.parse(String(end.mock.calls[0]?.[0])) }
    } finally {
      socket.destroy()
    }
  }
  try {
    expect(await call('workspaces')).toEqual({ status: 200, body: { supported: true, items: [{ id: 'project', title: 'Project', path: workspace, available: true }] } })
    expect(await call('skills?workspace=missing')).toMatchObject({ status: 422 })
    expect(await call('skill?name=missing')).toMatchObject({ status: 404 })
    const input = { name: 'example', description: 'test skill', content: 'First body' }
    expect(await call('skill/save', {})).toMatchObject({ status: 400 })
    expect(await call('skill/save', { ...input, workspace: 'project' })).toMatchObject({ status: 422 })
    expect(await call('skill/save', input)).toMatchObject({ status: 200 })
    const folder = join(home, 'skills', 'example')
    const file = join(folder, 'SKILL.md')
    expect(readFileSync(file, 'utf8')).toContain('First body')
    rows.push({ name: 'example', description: 'test skill', path: file, source: 'user-dsh', provider: 'local',
      invocation: { modelInvocable: true, userInvocable: true }, resourceBase: { kind: 'directory', path: folder } })
    expect(await call('skills?workspace=project')).toMatchObject({ status: 200, body: { skills: [{ name: 'example', editable: true, removable: true, policyEditable: true }] } })
    expect(await call('skill?name=example')).toMatchObject({ status: 200, body: { name: 'example', preview: 'preview' } })
    expect(await call('skill/save', { ...input, content: 'Edited body' })).toMatchObject({ status: 200 })
    expect(readFileSync(file, 'utf8')).toContain('Edited body')
    expect(await call('skill/copy', { name: 'example' })).toMatchObject({ status: 403 })
    expect(await call('skill/policy', { names: ['missing'], enabled: false })).toMatchObject({ status: 409 })
    expect(await call('skill/policy', { names: ['example'], enabled: false })).toMatchObject({ status: 200 })
    expect(disabled.has(file)).toBe(true)
    expect(await call('skill/policy', { names: ['example'], enabled: true })).toMatchObject({ status: 200 })
    expect(disabled.has(file)).toBe(false)
    expect(await call('skill/delete', { name: 'example' })).toMatchObject({ status: 200 })
    expect(existsSync(file)).toBe(false)
    expect(await call('skill/delete', { name: 'example' })).toMatchObject({ status: 404 })

    const repo = join(home, 'test-repository')
    mkdirSync(join(repo, 'local-skill'), { recursive: true })
    writeFileSync(join(repo, 'local-skill', 'SKILL.md'), '---\nname: local-skill\ndescription: Local\n---\nBody')
    expect(await call('roots/add', { kind: 'local' })).toMatchObject({ status: 400 })
    const added = await call('roots/add', { kind: 'local', path: repo })
    expect(added).toMatchObject({ status: 200, body: { root: { live: true } } })
    const id = (added.body as { root: { id: string } }).root.id
    expect(await call('roots')).toMatchObject({ status: 200, body: { roots: [{ id, live: true }] } })
    expect(await call('roots/remove', { id })).toMatchObject({ status: 200 })
    expect(await call('roots/remove', { id })).toMatchObject({ status: 404 })
    expect(existsSync(repo)).toBe(true)
    expect(remount).toHaveBeenCalledTimes(2)

    expect(await call('mcp/save', { id: '', serverName: 'sample', transport: 'stdio', command: '' })).toMatchObject({ status: 400 })
    const saved = await call('mcp/save', { id: '', serverName: 'sample', transport: 'stdio', command: 'unused', args: [], scope: 'profile' })
    expect(saved).toMatchObject({ status: 200, body: { ok: true, scope: 'profile', applied: false, restartNeeded: true } })
    const mcpId = (saved.body as { id: string }).id
    expect(await call('mcp')).toMatchObject({ status: 200, body: { servers: [{ id: mcpId, scope: 'profile', serverName: 'sample' }] } })
    expect(await call('mcp/check', { id: mcpId, scope: 'profile' })).toMatchObject({ status: 409 })
    expect(await call('mcp/toggle', { id: mcpId, disabled: true, scope: 'profile' })).toMatchObject({ status: 200 })
    expect(await call('mcp')).toMatchObject({ status: 200, body: { servers: [{ id: mcpId, disabled: true }] } })
    expect(await call('mcp/copy', { id: mcpId, scope: 'profile', toScope: 'global' })).toMatchObject({ status: 200, body: { scope: 'global' } })
    expect(await call('mcp/remove', { id: mcpId, scope: 'profile' })).toMatchObject({ status: 200 })
    expect(await call('mcp/remove', { id: mcpId, scope: 'profile' })).toMatchObject({ status: 404 })
    expect(await call('mcp')).toMatchObject({ status: 200, body: { servers: [{ scope: 'global', serverName: 'sample' }] } })
  } finally {
    dispose()
    vi.unstubAllEnvs()
    rmSync(home, { recursive: true, force: true })
  }
  expect(routes.size).toBe(0)
})
