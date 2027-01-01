// @vitest-environment jsdom
/** Settings controls against an in-memory catalog. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CapabilitiesSection } from '../src/client/CapabilitiesSection.tsx'
import { SkillsTab, type SkillsInjected } from '../src/client/SkillsTab.tsx'
import { McpTab, mcpJsonExample, parseMcpJson, type McpInjected } from '../src/client/McpTab.tsx'
import { zh } from '../src/client/locales.ts'
import { mcpErrorKey } from '../src/client/mcp-error.ts'

// The production module loader exposes the client entry under the package id.
vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async () => ({
  IconApiOutline14: undefined,
  IconRefreshOutline14: undefined,
  IconSkillOutline16: undefined,
  ...await vi.importActual<typeof import('@deepseek-ai/dsh-client-ui-primitives/client')>('@deepseek-ai/dsh-client-ui-primitives/client'),
}))

const t = (key: string) => zh[key as keyof typeof zh]

it('previews both JSON examples with a server name and connection details', () => {
  expect(parseMcpJson(mcpJsonExample('stdio'))).toMatchObject({
    transport: 'stdio', serverName: 'local-tools', command: 'node', args: ['D:/MCP/server.js'],
  })
  expect(parseMcpJson(mcpJsonExample('streamable-http'))).toMatchObject({
    transport: 'streamable-http', serverName: 'remote-tools', url: 'https://example.com/mcp',
  })
})

it('rejects empty and multi-server wrapper configurations without indexing a missing entry', () => {
  expect(parseMcpJson('{"mcpServers":{}}')).toEqual({ error: 'mcpServers object is empty' })
  expect(parseMcpJson('{"mcpServers":{"one":{},"two":{}}}')).toEqual({ error: 'singleServer' })
  expect(parseMcpJson('{"servers":{"one":null}}')).toEqual({ error: 'server entry is not an object' })
})

const unused = async (): Promise<never> => { throw new Error('Unexpected write') }

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it('keeps the filtered catalog behind details and changes only selected skills in one request', async () => {
  const policy = vi.fn(async () => ({ ok: true }))
  const pending = Promise.withResolvers<Awaited<ReturnType<SkillsInjected['list']>>>()
  const injected: SkillsInjected = {
    list: async scope => scope?.workspace ? pending.promise : ({ skills: ['finance', 'sales', 'example'].map(name => ({
      name, description: name, source: 'user-dsh', provider: 'local', editable: true, policyEditable: true,
      removable: true, invocation: { modelInvocable: false, userInvocable: true },
    })) }),
    policy, roots: async () => ({ roots: [] }), get: async () => ({ content: 'Details', preview: 'Use for reports' }),
    workspaces: async () => ({ supported: true, items: [{ id: 'a', title: 'Other workspace', path: '/project', available: true }] }),
    save: unused, remove: unused, open: unused, copy: unused, addRoot: unused, removeRoot: unused, importSkills: unused,
  }
  render(<SkillsTab injected={injected} t={t} />)
  const search = screen.getByRole('searchbox')
  fireEvent.change(search, { target: { value: 'finance' } })
  fireEvent.click(await screen.findByRole('button', { name: /finance.*finance/ }))
  fireEvent.click(await screen.findByRole('button', { name: /返回技能列表/ }))
  expect(screen.getAllByRole('switch')).toHaveLength(1)
  fireEvent.click(screen.getByText(zh.batch))
  fireEvent.click(screen.getByRole('checkbox', { name: /全选/ }))
  fireEvent.click(screen.getByText(zh.disableAction + ' (1)'))
  await waitFor(() => { expect(policy).toHaveBeenCalledWith(['finance'], false, undefined) })
  const workspace = screen.getByRole('button', { name: new RegExp(zh.workspaceLabel) })
  fireEvent.click(workspace)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Other workspace' }))
  expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('switch').getAttribute('aria-label')).toContain('finance')
  await act(async () => { pending.resolve({ skills: [] }) })
  expect(screen.queryByRole('switch')).toBeNull()
  fireEvent.click(workspace)
  fireEvent.click(await screen.findByRole('menuitem', { name: zh.workspaceAll }))
  await waitFor(() => { expect(screen.getAllByRole('switch')).toHaveLength(1) })
  expect(screen.getByDisplayValue('finance')).toBeDefined()
})

it('keeps the catalog in place until sources arrive and ignores late responses after switching tabs', async () => {
  const pending = Promise.withResolvers<{ sources: { id: string; value: boolean }[] }>()
  const sources = vi.fn(() => pending.promise)
  const injected: SkillsInjected = {
    sources, list: async () => ({ skills: [] }), roots: async () => ({ roots: [] }),
    workspaces: async () => ({ supported: false, items: [] }),
    get: unused, policy: unused, save: unused, remove: unused, open: unused, copy: unused,
    addRoot: unused, removeRoot: unused, importSkills: unused,
  }
  const view = render(<SkillsTab injected={injected} t={t} />)
  const search = screen.getByRole('searchbox')
  fireEvent.change(search, { target: { value: 'reports' } })
  const open = screen.getByText(zh.manageSources)
  fireEvent.click(open)
  expect(screen.getByDisplayValue('reports')).toBe(search)
  expect(screen.queryByText(zh.foreignSources)).toBeNull()
  view.rerender(<SkillsTab injected={injected} t={t} active={false} />)
  await act(async () => { pending.resolve({ sources: [{ id: 'personal', value: true }] }) })
  view.rerender(<SkillsTab injected={injected} t={t} active />)
  expect(screen.queryByText(zh.foreignSources)).toBeNull()
  fireEvent.click(open)
  expect(await screen.findByText(zh.foreignSources)).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: /返回技能列表/ }))
  expect(screen.getByRole('searchbox')).toBe(search)
  expect(document.activeElement).toBe(open)
  expect(sources).toHaveBeenCalledTimes(2)
})

it('selects desktop skill folders and Markdown files without carrying paths across formats', async () => {
  const importSkills = vi.fn(async () => ({ ok: true, imported: [], skipped: [], failed: [] }))
  const injected: SkillsInjected = {
    list: async () => ({ skills: [] }), roots: async () => ({ roots: [] }),
    workspaces: async () => ({ supported: false, items: [] }),
    get: unused, policy: unused, save: unused, remove: unused, open: unused, copy: unused,
    addRoot: unused, removeRoot: unused, importSkills,
    pickFolder: async () => 'D:/skills', pathFor: file => 'D:/docs/' + file.name,
  }
  render(<SkillsTab injected={injected} t={t} />)
  fireEvent.click(screen.getByText(zh.importSkills))
  expect(await screen.findByRole('button', { name: zh.importChooseZip })).toBeDefined()
  const run = screen.getByRole('button', { name: zh.importRun })
  expect(run.hasAttribute('disabled')).toBe(true)
  const choose = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(zh.importSourceKind) }))
    fireEvent.click(await screen.findByRole('menuitem', { name }))
  }
  await choose(zh.importKindFolder)
  fireEvent.click(screen.getByRole('button', { name: zh.importChooseFolder }))
  expect(await screen.findByDisplayValue('D:/skills')).toBeDefined()
  fireEvent.click(run)
  await waitFor(() => { expect(importSkills).toHaveBeenCalledWith(expect.objectContaining({ source: { kind: 'folder', path: 'D:/skills' } })) })
  await choose(zh.importKindFile)
  expect(run.hasAttribute('disabled')).toBe(true)
  const input = document.querySelector('input[type=file][accept=".md"]')!
  fireEvent.change(input, { target: { files: [new File(['text'], 'notes.md')] } })
  expect(screen.getByDisplayValue('D:/docs/notes.md')).toBeDefined()
  fireEvent.click(run)
  await waitFor(() => { expect(importSkills).toHaveBeenCalledWith(expect.objectContaining({ source: { kind: 'file', path: 'D:/docs/notes.md' } })) })
})

it('reviews a pasted server before saving and rejects multiple entries', async () => {
  const save = vi.fn(async () => ({ ok: true, id: 'test', applied: true }))
  const injected: McpInjected = {
    list: async () => ({ servers: [] }), save, desktop: true,
    toggle: unused, remove: unused, check: unused, retry: unused, scanImport: unused,
    applyImport: unused, copy: unused, restart: unused,
  }
  render(<McpTab injected={injected} t={t} />)
  fireEvent.click(screen.getByText(zh.addServer))
  expect(screen.queryByRole('dialog')).toBeNull()
  const paste = screen.getByLabelText(zh.formatPaste)
  fireEvent.click(screen.getByText(zh.insertExample))
  fireEvent.click(screen.getByText(zh.clearJson))
  fireEvent.click(screen.getByText(zh.cancel, { selector: '[role="dialog"] button, [role="dialog"] button *' }))
  expect(screen.getByDisplayValue(/server.js/)).toBeDefined()
  fireEvent.change(paste, { target: { value: '{"mcpServers":{"a":{},"b":{}}}' } })
  fireEvent.click(screen.getByText(zh.formatFill))
  expect(screen.getByText(zh.singleServer)).toBeDefined()
  fireEvent.change(paste, { target: { value: '{"mcpServers":{"demo":{"command":"local"}}}' } })
  fireEvent.click(screen.getByText(zh.formatFill))
  expect(screen.getByDisplayValue('local')).toBeDefined()
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: zh.paste }))
  expect(screen.getByDisplayValue(/mcpServers/)).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: zh.manual }))
  expect(screen.getByDisplayValue('local')).toBeDefined()
  fireEvent.click(screen.getByText(zh.save))
  await waitFor(() => { expect(save).toHaveBeenCalledWith(expect.objectContaining({ command: 'local', serverName: 'demo' })) })
})

it('maps a closed socket to a readable connection error', () => {
  expect(mcpErrorKey('mcp-client(cos-cost): connect: SdkError: Version negotiation probe failed: fetch failed, cause: TypeError: fetch failed, cause: SocketError: other side closed')).toBe('errorClosed')
})

it('hides open-folder for product skills and keeps a single-row connection test', async () => {
  const check = vi.fn(async (id: string) => ({ ok: false, detail: 'SocketError: other side closed', id }))
  const skills: SkillsInjected = {
    list: async () => ({ skills: [{
      name: 'cos-cost-query', description: 'query', source: 'product', provider: 'local', editable: false,
      policyEditable: true, removable: false, copyable: true, invocation: { modelInvocable: true, userInvocable: true },
      product: { id: 'cos-cost', name: '成本中心', title: '成本单查询', version: '1.0.0', servers: ['cos-cost'], kind: 'query',
        services: [{ serverName: 'cos-cost', state: 'failed', lastError: 'other side closed' }] },
    }] }),
    policy: unused, roots: async () => ({ roots: [] }), get: async () => ({ content: 'Details', preview: 'preview' }),
    workspaces: async () => ({ supported: false, items: [] }),
    save: unused, remove: unused, open: unused, copy: unused, addRoot: unused, removeRoot: unused, importSkills: unused,
  }
  render(<SkillsTab injected={skills} t={t} />)
  expect(await screen.findByText('成本单查询')).toBeDefined()
  expect(screen.getByText(zh.serviceUnavailable)).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: zh.more + ' cos-cost-query' }))
  expect(screen.queryByText(zh.openFolder)).toBeNull()
  expect(screen.getByText(zh.copyAsPersonal)).toBeDefined()

  cleanup()
  const openServer = vi.fn()
  const locked: SkillsInjected = { ...skills, list: async () => {
    const original = (await skills.list()).skills[0]!
    return { skills: [{ ...original, policyEditable: false, copyable: false,
      invocation: { modelInvocable: false, userInvocable: false },
      product: { ...original.product!, services: [{ serverName: 'cos-cost', state: 'disabled' }] } }] }
  } }
  render(<SkillsTab injected={locked} t={t} onOpenMcp={openServer} />)
  expect(await screen.findByText(zh.modulePaused, { exact: false })).toBeDefined()
  expect(screen.queryByRole('switch')).toBeNull()
  fireEvent.click(screen.getByText(zh.viewServer))
  expect(openServer).toHaveBeenCalledWith('cos-cost')

  const mcp: McpInjected = {
    list: async () => ({ servers: [
      { id: 'product:cos-cost', serverName: 'cos-cost', transport: 'streamable-http', disabled: false, scope: 'global', product: true,
        module: { id: 'cos-cost', name: '成本中心', version: '1.0.0' }, skillCount: 7, url: 'https://example.com/cost/mcp',
        runtime: { state: 'failed', reason: 'gave-up', lastError: 'SocketError: other side closed' } },
      { id: 'product:cos-sc', serverName: 'cos-sc', transport: 'streamable-http', disabled: false, scope: 'global', product: true,
        module: { name: '供应链', version: '1.0.0' }, skillCount: 27, url: 'https://example.com/supply/mcp',
        runtime: { state: 'connected', toolCount: 3 } },
    ] }),
    check, retry: unused, desktop: true, save: unused, toggle: unused, remove: unused, scanImport: unused,
    applyImport: unused, copy: unused, restart: unused,
  }
  cleanup()
  const openSkills = vi.fn()
  render(<McpTab injected={mcp} t={t} onOpenSkills={openSkills} />)
  expect(await screen.findByText('成本中心')).toBeDefined()
  fireEvent.click(screen.getByText(zh.relatedSkills + ' 7'))
  expect(openSkills).toHaveBeenCalledWith('cos-cost')
  expect(screen.getByText((_, node) => node?.classList.contains('dpc-count') === true && node.textContent === '共 2 · 已连接 1 · 异常 1')).toBeDefined()
  fireEvent.click(screen.getAllByText(zh.checkLabel)[0]!)
  await waitFor(() => { expect(check).toHaveBeenCalledTimes(1) })
  expect(check).toHaveBeenCalledWith('product:cos-cost', 'global')
  expect(await screen.findAllByText(zh.errorClosed)).not.toHaveLength(0)
  expect(screen.queryByText(zh.checkRunning)).toBeNull()
  expect(screen.getByText('供应链')).toBeDefined()
})

it('lazily mounts the MCP tab, keeps drafts mounted, and supports accessible keyboard navigation', async () => {
  const skills: SkillsInjected = {
    list: async () => ({ skills: [{
      name: 'reports', description: 'query', source: 'product', provider: 'local', editable: false,
      policyEditable: true, removable: false, copyable: true, invocation: { modelInvocable: true, userInvocable: true },
      product: { id: 'reports', title: 'Report query', name: 'Reports', version: '1', servers: ['reports'], kind: 'query',
        services: [{ serverName: 'reports', state: 'failed', lastError: 'offline' }] },
    }] }), policy: unused, roots: async () => ({ roots: [] }), get: async () => ({ content: 'Details', preview: 'preview' }),
    workspaces: async () => ({ supported: false, items: [] }),
    save: unused, remove: unused, open: unused, copy: unused, addRoot: unused, removeRoot: unused, importSkills: unused,
  }
  const list = vi.fn(async () => ({ servers: [] }))
  const mcp: McpInjected = {
    list, desktop: true, save: unused, toggle: unused, remove: unused, retry: unused, check: unused, scanImport: unused,
    applyImport: unused, copy: unused, restart: unused,
  }
  render(<CapabilitiesSection t={t} skills={skills} mcp={mcp} />)
  const skillTab = screen.getByRole('tab', { name: zh.skillsTab })
  const mcpTab = screen.getByRole('tab', { name: zh.mcpTab })
  expect(skillTab.getAttribute('aria-selected')).toBe('true')
  expect(list).not.toHaveBeenCalled()
  const search = screen.getByRole('searchbox')
  fireEvent.change(search, { target: { value: 'reports' } })
  fireEvent.click(await screen.findByRole('button', { name: zh.viewServer }))
  await waitFor(() => { expect(mcpTab.getAttribute('aria-selected')).toBe('true') })
  await waitFor(() => { expect(list).toHaveBeenCalled() })
  const panel = document.getElementById(skillTab.getAttribute('aria-controls')!)!
  expect(panel.hidden).toBe(true)
  fireEvent.keyDown(mcpTab, { key: 'ArrowRight' })
  expect(skillTab.getAttribute('aria-selected')).toBe('true')
  expect(document.activeElement).toBe(skillTab)
  expect(screen.getByRole('searchbox')).toBe(search)
  expect(screen.getByDisplayValue('reports')).toBe(search)
  fireEvent.keyDown(skillTab, { key: 'ArrowLeft' })
  expect(mcpTab.getAttribute('aria-selected')).toBe('true')
  fireEvent.keyDown(mcpTab, { key: 'Home' })
  expect(skillTab.getAttribute('aria-selected')).toBe('true')
  fireEvent.keyDown(skillTab, { key: 'End' })
  expect(mcpTab.getAttribute('aria-selected')).toBe('true')
  fireEvent.keyDown(mcpTab, { key: 'Escape' })
  expect(mcpTab.getAttribute('aria-selected')).toBe('true')
  fireEvent.click(skillTab)
  expect(skillTab.getAttribute('aria-selected')).toBe('true')
})
