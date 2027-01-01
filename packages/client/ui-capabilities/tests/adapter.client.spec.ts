// @vitest-environment jsdom
/** Settings slot registration preserves workspace, scope, and error semantics on the wire. */
import { isValidElement, type ComponentProps } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { apply, NS, type CapabilitiesSectionProps } from '../src/client/index.ts'
import { CapabilitiesSection } from '../src/client/CapabilitiesSection.tsx'
import { MemorySection } from '../src/client/MemorySection.tsx'

afterEach(() => { vi.unstubAllGlobals() })

function register() {
  const components = new Map<string, (props: CapabilitiesSectionProps) => unknown>()
  const dict = vi.fn<(namespace: string, dicts: Record<string, Record<string, string>>) => void>()
  const meta = vi.fn<(metadata: Record<string, unknown>) => void>()
  apply({
    effect: (callback) => { callback() },
    locale: { register: dict, bind: () => key => key },
    slots: {
      inject: (slot, callback) => { expect(slot).toBe('settings.section'); callback() },
      register: (value, render) => {
        meta(value)
        if (typeof value.id !== 'string') throw new Error('Missing settings slot id')
        components.set(value.id, render)
      },
    },
  })
  expect(dict.mock.calls[0]?.[0]).toBe(NS)
  const dictionaries = dict.mock.calls[0]![1]
  expect(Object.keys(dictionaries).sort()).toEqual(['de', 'en', 'es', 'fr', 'ja', 'pt', 'ru', 'zh'])
  for (const dictionary of Object.values(dictionaries)) {
    expect(dictionary.sectionNav).toBeTruthy()
    expect(dictionary.memoryTitle).toBeTruthy()
  }
  expect(meta).toHaveBeenCalledWith(expect.objectContaining({ name: 'settings.section', id: 'capabilities', locale: NS }))
  expect(meta).toHaveBeenCalledWith(expect.objectContaining({ name: 'settings.section', id: 'product-memory', locale: NS }))
  const capabilityMeta = meta.mock.calls.find(([value]) => value.id === 'capabilities')?.[0]
  const memoryMeta = meta.mock.calls.find(([value]) => value.id === 'product-memory')?.[0]
  expect((capabilityMeta as { label: () => string }).label()).toBe('sectionNav')
  expect((memoryMeta as { label: () => string }).label()).toBe('memoryTitle')
  const element = components.get('capabilities')?.({ close: () => {}, t: key => key })
  if (!isValidElement<ComponentProps<typeof CapabilitiesSection>>(element)) throw new Error('Missing capabilities settings slot')
  expect(element.type).toBe(CapabilitiesSection)
  const memory = components.get('product-memory')?.({ close: () => {}, t: key => key })
  if (!isValidElement<ComponentProps<typeof MemorySection>>(memory)) throw new Error('Missing memory settings slot')
  expect(memory.type).toBe(MemorySection)
  return { ...element.props, memoryRequest: memory.props.request }
}

it('sends only scoped, encoded requests and does not restart the desktop-owned host', async () => {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ ok: true })))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('dshDesktop', {})
  const { skills, mcp } = register()
  expect(mcp.desktop).toBe(true)
  await skills.list()
  await skills.list({ workspace: 'work & space' })
  await skills.get('my skill', { workspace: '' })
  await skills.get('my skill', { workspace: 'work' })
  await skills.save({ name: 'sample', description: 'sample desc', content: 'body', modelInvocable: true, userInvocable: true })
  await skills.remove('sample')
  await skills.policy(['sample'], false)
  await skills.policy(['sample'], true, { workspace: 'work' })
  await skills.open({ target: 'user-skills' })
  await skills.copy('sample')
  await skills.copy('sample', { workspace: 'work' })
  await skills.roots()
  await skills.addRoot({ kind: 'local', path: '/fake' })
  await skills.removeRoot('root')
  await skills.workspaces()
  await skills.importSkills({ source: { kind: 'folder', path: '/fake' }, dest: { kind: 'user' }, conflict: 'skip' })
  await mcp.list()
  await mcp.save({ serverName: 'server' })
  await mcp.toggle('server', true, 'global')
  await mcp.remove('server', 'profile')
  await mcp.retry('server', 'global')
  await mcp.check('server', 'profile')
  await mcp.copy('server', 'profile', 'global')
  await mcp.scanImport()
  await mcp.applyImport([{ agent: 'claude-code', name: 'server' }], 'global')
  await mcp.restart()
  const prefix = '/dsh-plugin-capabilities/'
  const wire = fetchMock.mock.calls.map(([path, init]) => {
    if (typeof path !== 'string') throw new Error('Unexpected non-string route')
    if (init && typeof init.body !== 'string') throw new Error('Unexpected body encoding')
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    return [path.slice(prefix.length), body]
  })
  expect(wire).toEqual([
    ['skills?1=1', undefined], ['skills?1=1&workspace=work%20%26%20space', undefined], ['skill?name=my%20skill', undefined], ['skill?name=my%20skill&workspace=work', undefined],
    ['skill/save', { name: 'sample', description: 'sample desc', content: 'body', modelInvocable: true, userInvocable: true }],
    ['skill/delete', { name: 'sample' }], ['skill/policy', { names: ['sample'], enabled: false }], ['skill/policy', { names: ['sample'], enabled: true, workspace: 'work' }],
    ['open', { target: 'user-skills' }], ['skill/copy', { name: 'sample' }], ['skill/copy', { name: 'sample', workspace: 'work' }],
    ['roots', undefined], ['roots/add', { kind: 'local', path: '/fake' }], ['roots/remove', { id: 'root' }], ['workspaces', undefined],
    ['skills/import', { source: { kind: 'folder', path: '/fake' }, dest: { kind: 'user' }, conflict: 'skip' }],
    ['mcp', undefined], ['mcp/save', { serverName: 'server' }], ['mcp/toggle', { id: 'server', disabled: true, scope: 'global' }],
    ['mcp/remove', { id: 'server', scope: 'profile' }], ['mcp/check', { id: 'server', scope: 'global', retry: true }],
    ['mcp/check', { id: 'server', scope: 'profile' }], ['mcp/copy', { id: 'server', scope: 'profile', toScope: 'global' }],
    ['import/scan', undefined], ['import/apply', { items: [{ agent: 'claude-code', name: 'server' }], scope: 'global' }],
  ])
})

it('reports host errors without conflating HTTP status and readable messages, and accepts restart disconnects in web', async () => {
  vi.stubGlobal('dshDesktop', undefined)
  const fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetchMock)
  const { skills, mcp } = register()
  expect(mcp.desktop).toBe(false)
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'scope denied' }), { status: 403 }))
  await expect(skills.list()).rejects.toMatchObject({ code: 'CAPABILITIES_HTTP_FAILED', message: 'scope denied' })
  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 503 }))
  await expect(skills.list()).rejects.toMatchObject({ code: 'CAPABILITIES_HTTP_FAILED', message: 'HTTP 503' })
  fetchMock.mockResolvedValueOnce(new Response('{}'))
  await expect(mcp.restart()).resolves.toBeUndefined()
  fetchMock.mockRejectedValueOnce(new Error('host socket closed'))
  await expect(mcp.restart()).resolves.toBeUndefined()
  expect(fetchMock).toHaveBeenLastCalledWith('/dsh-plugin-capabilities/restart', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
})

it('registers a separate memory settings slot and sends its scoped account operations to the Host', async () => {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ enabled: true, rows: [] })))
  vi.stubGlobal('fetch', fetchMock)
  const { memoryRequest } = register()
  await expect(memoryRequest({ op: 'list' })).resolves.toMatchObject({ enabled: true, rows: [] })
  expect(fetchMock).toHaveBeenCalledOnce()
  expect(fetchMock).toHaveBeenCalledWith('/dsh-plugin-capabilities/memory', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"op":"list"}' })
})
