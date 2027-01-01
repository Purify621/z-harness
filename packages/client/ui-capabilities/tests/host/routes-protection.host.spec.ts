/** Product routes enforce read-only resources and report MCP transport outcomes truthfully. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { gzipSync } from 'node:zlib'
import { tarEntry } from './tar-fixture.host.ts'
import { mountSources } from '../../src/source-policy.ts'
import { mountCapabilitiesRoutes, type CapabilitiesRoutesConfig } from '../../src/routes.ts'
import { listMcpScoped, type McpListResult } from '../../src/mcp.ts'
import type { ProductCatalog, ProductServer } from '../../src/product.ts'
import type { CapabilitiesHost, HostSkill, WebServerService } from '../../src/types.ts'
import { openDirectory } from '../../src/opener.ts'
import { scheduleRestart } from '../../src/restart.ts'

vi.mock('../../src/opener.ts', () => ({ openDirectory: vi.fn() }))
vi.mock('../../src/restart.ts', async () => ({
  ...await vi.importActual<typeof import('../../src/restart.ts')>('../../src/restart.ts'),
  scheduleRestart: vi.fn(() => ({ pid: 100, replacementPid: 101, logOut: 'synthetic.out', logErr: 'synthetic.err' })),
}))

type Route = Parameters<WebServerService['register']>[0]

function managementFixture() {
  const home = mkdtempSync(join(tmpdir(), 'cap-route-protection-'))
  const profile = join(home, 'profiles', 'test')
  const workspace = join(home, 'project')
  mkdirSync(profile, { recursive: true })
  mkdirSync(workspace, { recursive: true })
  vi.stubEnv('DSH_HOME', home)
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  vi.stubEnv('DSH_DESKTOP', '')
  const routes = new Map<string, Route>()
  const skills: HostSkill[] = []
  const retry = vi.fn(() => true)
  const probe = vi.fn<NonNullable<ReturnType<CapabilitiesHost['bail']>>['probe']>(async () => ({
    ok: true, closeConfirmed: true, toolNames: ['search'], truncated: false, message: 'ready',
  }))
  const control = { status: { state: 'connected' }, probe, retry }
  const reconcile = vi.fn(async () => {})
  const server: ProductServer = {
    id: 'product:reports', serverName: 'reports', url: 'https://example.invalid/mcp', transport: 'streamable-http',
    toolLoading: 'on-demand', module: { id: 'reports', name: 'Reports', version: '1', servers: ['reports'] }, skillCount: 1,
  }
  const product: ProductCatalog = {
    roots: [], files: [], skills: new Map(), keys: new Map(),
    modules: new Map([[server.module.id, server.module]]),
    selections: [{ id: server.module.id, enabled: true }],
    endpoints: new Map(), servers: [server],
  }
  let disabled = false
  const listing = (): McpListResult => {
    const rows = listMcpScoped(profile, home)
    return { ...rows, servers: [{
      ...server, scope: 'global', product: true, disabled,
    }, ...rows.servers] }
  }
  const toggle = vi.fn(async (_id: string, off: boolean) => { disabled = off })
  const host: CapabilitiesHost = {
    bail: (_event, name) => name === server.serverName ? control : undefined,
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    },
    get: (name) => {
      if (name === 'workspaceRegistry') return { list: () => [{ id: 'project', path: workspace }] }
      if (name === 'hmr') return {
        runExclusive: (operation: () => Promise<unknown>) => operation(),
        reconcileProfile: async () => ({ warnings: [], pending: [] }),
      }
      return undefined
    },
    skills: {
      registerInvocationBlocker: () => () => {},
      registerSourceFilter: () => ({ refresh() {}, dispose() {} }),
      observeLoads: () => () => {},
      registerDisabledFiles: () => () => {},
      list: async () => skills,
      get: async (name) => {
        const row = skills.find(item => item.name === name)
        if (!row) return undefined
        return { name, description: row.description, content: 'test', ...(row.path ? { path: row.path } : {}) }
      },
      catalogDescription: () => 'preview',
    },
  }
  const sources = mountSources(host.skills, home, home, home)
  const remountProvider = vi.fn(async () => {})
  const config: CapabilitiesRoutesConfig = {
    sources,
    profileDirPath: profile, dshHomePath: home,
    remountProvider,
    product,
    servers: { list: listing, toggle, reconcile },
  }
  const dispose = mountCapabilitiesRoutes(host, config)
  async function call(path: string, data?: unknown, origin = 'http://localhost:3080'): Promise<{ status: number; body: unknown }> {
    const socket = new Socket()
    Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1' })
    const request = new IncomingMessage(socket)
    request.method = data === undefined ? 'GET' : 'POST'
    request.url = '/dsh-plugin-capabilities/' + path
    request.headers = { origin, host: 'localhost:3080' }
    if (data !== undefined) request.push(Buffer.from(JSON.stringify(data)))
    request.push(null)
    const response = new ServerResponse(request)
    const writeHead = vi.spyOn(response, 'writeHead').mockReturnValue(response)
    const end = vi.spyOn(response, 'end').mockReturnValue(response)
    const route = routes.get(request.url.split('?')[0]!)
    if (!route) throw new HarnessError('Missing route: ' + path, 'TEST_ROUTE_MISSING')
    try {
      await route.handler(request, response)
      response.emit('close')
      return { status: writeHead.mock.calls[0]![0], body: JSON.parse(String(end.mock.calls[0]?.[0])) }
    } finally {
      socket.destroy()
    }
  }
  return {
    home, workspace, profile, skills, product, server, call, probe, retry, toggle, reconcile,
    remountProvider,
    close() {
      dispose()
      sources.dispose()
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
      vi.resetAllMocks()
      rmSync(home, { recursive: true, force: true })
    },
  }
}

it('never edits, removes or opens a product skill in place; personal copy preserves the resource', async () => {
  const fixture = managementFixture()
  const { home, skills, product, call, server } = fixture
  try {
    const folder = join(home, 'product', 'reports')
    const path = join(folder, 'SKILL.md')
    mkdirSync(folder, { recursive: true })
    const original = '---\nname: reports\ndescription: Reports\n---\nOriginal'
    writeFileSync(path, original)
    product.skills.set(folder, { ...server.module, title: 'Reports' })
    product.keys.set(path, 'product/reports/reports')
    skills.push({
      path, name: 'reports', description: 'Reports', source: 'custom', provider: 'product',
      invocation: { modelInvocable: true, userInvocable: true }, resourceBase: { kind: 'directory', path: folder },
    })
    expect(await call('skills')).toMatchObject({ status: 200, body: { skills: [{
      name: 'reports', source: 'product', editable: false, removable: false, copyable: true,
      product: { services: [{ serverName: 'reports', state: 'connected' }] },
    }] } })
    expect(await call('skill/save', { name: 'reports', description: 'Changed', content: 'Changed' })).toMatchObject({ status: 403 })
    expect(await call('open', { target: 'skill', name: 'reports' })).toMatchObject({ status: 403 })
    expect(openDirectory).not.toHaveBeenCalled()
    expect(await call('skill/copy', { name: 'reports' })).toMatchObject({ status: 200, body: { ok: true } })
    expect(readFileSync(path, 'utf8')).toBe(original)
    expect(await call('skill/delete', { name: 'reports' })).toMatchObject({ status: 404 })
    expect(await call('skill/policy', { names: ['reports'], enabled: false })).toMatchObject({ status: 200 })
    expect(readFileSync(path, 'utf8')).toBe(original)
  } finally {
    fixture.close()
  }
})

it('imports explicitly supplied ZIP/folder fixtures to the selected workspace and rejects unknown destinations', async () => {
  const fixture = managementFixture()
  const { home, workspace, call } = fixture
  try {
    expect(await call('skills/import', { source: {}, dest: { kind: 'project', id: 'missing' } })).toMatchObject({ status: 422 })
    expect(await call('skills/import', { source: {} })).toMatchObject({ status: 400 })
    expect(await call('skills/import', { source: { kind: 'zip' } })).toMatchObject({ status: 400 })
    expect(await call('skills/import', { source: { kind: 'folder' } })).toMatchObject({ status: 400 })
    const zip = Buffer.from(zipSync({ 'demo/SKILL.md': strToU8('---\nname: demo\ndescription: Zip fixture\n---\nZip body') })).toString('base64')
    expect(await call('skills/import', { source: { kind: 'zip', data: zip }, dest: { kind: 'project', id: 'project' } })).toMatchObject({ status: 200, body: { ok: true } })
    expect(readFileSync(join(workspace, '.dsh', 'skills', 'demo', 'SKILL.md'), 'utf8')).toContain('Zip body')
    const folder = join(home, 'import-source', 'local-skill')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'SKILL.md'), '---\nname: local-skill\ndescription: Folder fixture\n---\nFolder body')
    expect(await call('skills/import', { source: { kind: 'folder', path: folder }, conflict: 'overwrite' })).toMatchObject({ status: 200, body: { ok: true } })
    expect(readFileSync(join(home, 'skills', 'local-skill', 'SKILL.md'), 'utf8')).toContain('Folder body')
    expect(await call('skill/copy', {})).toMatchObject({ status: 400 })
    expect(await call('skill/copy', { name: 'missing', workspace: 'missing' })).toMatchObject({ status: 422 })
    expect(await call('skill/copy', { name: 'missing' })).toMatchObject({ status: 404 })
  } finally {
    fixture.close()
  }
})

it('enforces reserved product MCP names, distinguishes probe cleanup failures, and leaves restart ownership with the desktop', async () => {
  const fixture = managementFixture()
  const { call, server, probe, retry, toggle, reconcile } = fixture
  try {
    expect(await call('mcp/save', { id: '', serverName: server.serverName, transport: 'stdio', command: 'unused' })).toMatchObject({ status: 409 })
    expect(await call('mcp/remove', { id: server.id, scope: 'global' })).toMatchObject({ status: 403 })
    expect(await call('mcp/copy', { id: server.id, scope: 'global', toScope: 'profile' })).toMatchObject({ status: 403 })
    expect(await call('mcp/check', { id: server.id, scope: 'global', retry: true })).toMatchObject({ status: 200, body: { ok: true } })
    expect(retry).toHaveBeenCalledOnce()
    expect(await call('mcp/check', { id: server.id, scope: 'global' })).toMatchObject({ status: 200, body: { ok: true, tools: ['search'], detail: 'ready' } })
    expect(probe.mock.calls[0]?.[0].aborted).toBe(true)
    probe.mockResolvedValueOnce({ ok: true, closeConfirmed: false, cleanupError: 'cleanup failed' })
    expect(await call('mcp/check', { id: server.id, scope: 'global' })).toMatchObject({ status: 200, body: { ok: false, detail: 'cleanup failed' } })
    probe.mockResolvedValueOnce({ ok: true, closeConfirmed: false })
    expect(await call('mcp/check', { id: server.id, scope: 'global' })).toMatchObject({ status: 200, body: { ok: false, detail: 'MCP probe cleanup incomplete' } })
    expect(await call('mcp/toggle', { id: server.id, scope: 'global', disabled: true })).toMatchObject({ status: 200, body: { applied: true } })
    expect(toggle).toHaveBeenCalledWith(server.id, true)
    expect(await call('mcp/check', { id: server.id, scope: 'global' })).toMatchObject({ status: 409 })
    expect(await call('mcp/toggle', { id: server.id, scope: 'global', disabled: false })).toMatchObject({ status: 200 })
    expect(await call('mcp/save', { id: '', serverName: 'personal', transport: 'stdio', command: 'unused' })).toMatchObject({ status: 200, body: { applied: true, restartNeeded: false } })
    expect(reconcile).toHaveBeenCalledOnce()
    for (const route of ['mcp/check', 'mcp/toggle', 'mcp/remove', 'mcp/copy', 'roots/remove', 'open', 'skill/policy']) {
      expect(await call(route, {})).toMatchObject({ status: 400 })
    }
    vi.stubEnv('DSH_DESKTOP', '1')
    expect(await call('restart', {})).toMatchObject({ status: 409 })
    expect(scheduleRestart).not.toHaveBeenCalled()
    vi.stubEnv('DSH_DESKTOP', '')
    expect(await call('restart', {})).toMatchObject({ status: 200, body: { ok: true, pid: 100, replacementPid: 101 } })
    expect(scheduleRestart).toHaveBeenCalledOnce()
  } finally {
    fixture.close()
  }
})


it('lists and installs selected marketplace records and existing-agent imports without contacting external services', async () => {
  const fixture = managementFixture()
  const { home, call } = fixture
  const archive = gzipSync(Buffer.concat([
    tarEntry('owner-repo-sha/local-skill/SKILL.md', Buffer.from('---\nname: local-skill\ndescription: Catalog demo\n---\nBody')),
    Buffer.alloc(1024),
  ]))
  const repo = { id: 'repo', name: 'Repo', description: 'Demo', url: 'owner/repo' }
  const local = { id: 'market-stdio', name: 'Local', description: 'Local tools', homepage: 'https://example.invalid', transport: 'stdio', command: 'unused' }
  const remote = { id: 'market-http', name: 'HTTP', description: 'Remote tools', homepage: 'https://example.invalid',
    transport: 'streamable-http', url: 'https://example.invalid/mcp' }
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input) => {
    if (typeof input !== 'string') throw new Error('Unexpected network input')
    if (input.endsWith('/market/skills.json')) return new Response(JSON.stringify({ repos: [repo] }))
    if (input.endsWith('/market/mcp.json')) return new Response(JSON.stringify({ servers: [local, remote] }))
    if (input.startsWith('https://codeload.github.com/owner/repo/')) return new Response(Uint8Array.from(archive))
    throw new Error('Unexpected network request: ' + input)
  }))
  try {
    expect(await call('market/skills')).toMatchObject({ status: 200, body: { repos: [{ id: 'repo', installedId: null }] } })
    expect(await call('market/skills/install', {})).toMatchObject({ status: 400 })
    const installed = await call('market/skills/install', { url: 'owner/repo' })
    expect(installed).toMatchObject({ status: 200, body: { root: { live: true } } })
    const rootId = (installed.body as { root: { id: string } }).root.id
    expect(await call('market/skills')).toMatchObject({ status: 200, body: { repos: [{ id: 'repo', installedId: rootId }] } })
    expect(await call('market/skills/install', { url: 'owner/repo' })).toMatchObject({ status: 400 })
    expect(await call('market/mcp')).toMatchObject({ status: 200, body: { servers: [{ id: 'market-stdio', installed: false }, { id: 'market-http', installed: false }] } })
    expect(await call('market/mcp/install', {})).toMatchObject({ status: 400 })
    expect(await call('market/mcp/install', { id: 'missing' })).toMatchObject({ status: 404 })
    expect(await call('market/mcp/install', { id: 'market-stdio', scope: 'global' })).toMatchObject({ status: 200, body: { applied: true, scope: 'global' } })
    expect(await call('market/mcp/install', { id: 'market-http' })).toMatchObject({ status: 200, body: { applied: true, scope: 'profile' } })
    expect(await call('market/mcp/install', { id: 'market-stdio' })).toMatchObject({ status: 409 })
    expect(await call('market/mcp')).toMatchObject({ status: 200, body: { servers: [{ id: 'market-stdio', installed: true }, { id: 'market-http', installed: true }] } })

    writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: {
      'market-stdio': { command: 'unused' },
      local: { command: 'unused', args: ['local.js'] },
      remote: { type: 'http', url: 'https://example.invalid/remote' },
    } }))
    const scan = await call('import/scan')
    expect(scan.status).toBe(200)
    expect((scan.body as { servers: unknown[] }).servers).toContainEqual({ agent: 'claude-code', name: 'local', transport: 'stdio', command: 'unused', args: ['local.js'] })
    const applied = await call('import/apply', { items: [{ agent: 'claude-code', name: 'local' }, { agent: 'claude-code', name: 'market-stdio' }, null] })
    expect(applied).toMatchObject({ status: 200, body: { ok: false, applied: true } })
    expect((applied.body as { results: unknown[] }).results).toContainEqual({ name: 'local', ok: true })
    expect((applied.body as { results: unknown[] }).results).toContainEqual({ name: 'market-stdio', ok: false, error: 'already configured' })
    expect(await call('import/apply', {})).toMatchObject({ status: 200, body: { ok: true, applied: false, results: [] } })
    expect(await call('roots/remove', { id: rootId })).toMatchObject({ status: 200 })
  } finally {
    fixture.close()
  }
})


it('validates source settings, fences cross-origin writes, persists the choice and remounts only after success', async () => {
  const fixture = managementFixture()
  const { call, home, remountProvider } = fixture
  try {
    const initial = await call('sources')
    expect(initial.status).toBe(200)
    expect(initial.body).toEqual({ sources: [
      { id: 'builtin', value: true }, { id: 'personal', value: true }, { id: 'workspace', value: true },
    ] })
    expect(await call('sources', { id: 'personal', value: false }, 'https://untrusted.example')).toMatchObject({ status: 403 })
    expect(await call('sources', { id: 'personal', value: ['wrong'] })).toMatchObject({ status: 400 })
    expect(remountProvider).not.toHaveBeenCalled()
    const updated = await call('sources', { id: 'personal', value: false })
    expect(updated.status).toBe(200)
    expect((updated.body as { sources: unknown[] }).sources).toContainEqual({ id: 'personal', value: false })
    expect(remountProvider).toHaveBeenCalledOnce()
    expect(await call('sources')).toEqual(updated)
    expect(JSON.parse(readFileSync(join(home, 'dsh-plugin-capabilities', 'sources.json'), 'utf8'))).toEqual({ personal: false })
  } finally {
    fixture.close()
  }
})

it('locks product and personal module skills when the dependent MCP is disabled, without changing files', async () => {
  const fixture = managementFixture()
  const { call, home, skills, product, server } = fixture
  try {
    const installed = join(home, 'product', 'reports')
    const personal = join(home, 'skills', 'reports-personal')
    mkdirSync(installed, { recursive: true })
    mkdirSync(personal, { recursive: true })
    const original = '---\nname: reports-personal\ndescription: Personal\nmetadata:\n  zharnessModule: reports\n---\nOriginal'
    const file = join(personal, 'SKILL.md')
    writeFileSync(file, original)
    writeFileSync(join(installed, 'SKILL.md'), '---\nname: reports\ndescription: Reports\n---\nOriginal')
    product.skills.set(installed, server.module)
    const invoke = { modelInvocable: true, userInvocable: true }
    skills.push({ name: 'reports', description: 'Reports', source: 'custom', provider: 'product', path: join(installed, 'SKILL.md'),
      invocation: invoke, resourceBase: { kind: 'directory', path: installed } },
    { name: 'reports-personal', description: 'Personal', source: 'user-dsh', provider: 'local', path: file,
      metadata: { zharnessModule: 'reports' }, invocation: invoke, resourceBase: { kind: 'directory', path: personal } })
    expect(await call('mcp/toggle', { id: server.id, scope: 'global', disabled: true })).toMatchObject({ status: 200 })
    expect(await call('skills')).toMatchObject({ status: 200, body: { skills: [
      { name: 'reports', copyable: false, policyEditable: false, product: { services: [{ state: 'disabled' }] } },
      { name: 'reports-personal', source: 'user-dsh', editable: false, removable: false, policyEditable: false },
    ] } })
    expect(await call('skill/copy', { name: 'reports' })).toMatchObject({ status: 403 })
    expect(await call('skill/policy', { names: ['reports-personal'], enabled: true })).toMatchObject({ status: 409 })
    expect(await call('skill/save', { name: 'reports-personal', description: 'changed', content: 'changed' })).toMatchObject({ status: 403 })
    expect(await call('skill/delete', { name: 'reports-personal' })).toMatchObject({ status: 404 })
    expect(await call('open', { target: 'skill', name: 'reports-personal' })).toMatchObject({ status: 403 })
    expect(readFileSync(file, 'utf8')).toBe(original)
    expect(await call('mcp/toggle', { id: server.id, scope: 'global', disabled: false })).toMatchObject({ status: 200 })
    expect(await call('skills')).toMatchObject({ status: 200, body: { skills: [
      { name: 'reports', copyable: true, policyEditable: true },
      { name: 'reports-personal', editable: true, removable: true, policyEditable: true },
    ] } })
  } finally {
    fixture.close()
  }
})
