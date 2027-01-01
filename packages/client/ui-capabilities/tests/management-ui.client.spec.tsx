// @vitest-environment jsdom
/** User operations surface errors and retain unsaved data until explicit confirmation. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SkillsTab, type SkillsInjected, type SkillRowView } from '../src/client/SkillsTab.tsx'
import { McpTab, type McpInjected, type McpRow } from '../src/client/McpTab.tsx'
import { zh } from '../src/client/locales.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async () => ({
  IconApiOutline14: undefined,
  IconRefreshOutline14: undefined,
  IconSkillOutline16: undefined,
  ...await vi.importActual<typeof import('@deepseek-ai/dsh-client-ui-primitives/client')>('@deepseek-ai/dsh-client-ui-primitives/client'),
}))

const t = (key: string) => zh[key as keyof typeof zh]
const unused = async (): Promise<never> => { throw new Error('Unexpected write') }
afterEach(() => { cleanup(); localStorage.clear() })

function card(name: string) {
  const title = screen.getByText(name, { selector: 'strong.dpc-cardTitle' })
  const row = title.closest('li')
  if (!row) throw new Error('Missing server card')
  return within(row)
}

it('MCP row mutations preserve scope, disable a pending probe, and require deletion confirmation', async () => {
  let rows: McpRow[] = [
    { id: 'local', serverName: 'local-server', scope: 'profile', transport: 'stdio', disabled: false, command: 'node', args: ['server.js'],
      runtime: { state: 'connected', toolCount: 2 } },
    { id: 'other', serverName: 'other-server', scope: 'global', transport: 'streamable-http', disabled: false, url: 'https://example.invalid/mcp',
      runtime: { state: 'failed', reason: 'gave-up', lastError: 'ECONNREFUSED' } },
  ]
  const toggle = vi.fn<McpInjected['toggle']>(async (id, disabled) => {
    rows = rows.map(row => row.id === id ? { ...row, disabled } : row)
    return { ok: true, applied: true }
  })
  toggle.mockRejectedValueOnce(new Error('permission denied'))
  const remove = vi.fn<McpInjected['remove']>(async (id) => {
    rows = rows.filter(row => row.id !== id)
    return { ok: true, applied: true }
  })
  const copy = vi.fn<McpInjected['copy']>(async () => ({ ok: true, id: 'copied', applied: false }))
  const pending = Promise.withResolvers<Awaited<ReturnType<McpInjected['check']>>>()
  const check = vi.fn<McpInjected['check']>()
    .mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('SocketError: other side closed'))
  const retry = vi.fn<McpInjected['retry']>(async () => ({ ok: true }))
  const restart = vi.fn(async () => {})
  const injected: McpInjected = {
    list: async () => ({ servers: rows }), toggle, remove, check, retry, copy, restart, desktop: true,
    save: unused, scanImport: unused, applyImport: unused,
  }
  render(<McpTab injected={injected} t={t} />)
  await screen.findByText('local-server')
  fireEvent.click(card('local-server').getByRole('button', { name: zh.checkLabel }))
  expect(card('local-server').getByRole('button', { name: zh.checkLabel }).hasAttribute('disabled')).toBe(true)
  expect(card('local-server').getByRole('status').textContent).toContain(zh.checkRunning)
  await act(async () => { pending.resolve({ ok: true, tools: ['search', 'read'], truncated: true }) })
  expect(card('local-server').getByRole('status').textContent).toContain(zh.checkOk)
  expect(card('local-server').getByText(/search/, { selector: 'li' })).toBeDefined()
  fireEvent.click(card('other-server').getByRole('button', { name: zh.checkLabel }))
  await waitFor(() => { expect(card('other-server').getByRole('status').textContent).toContain(zh.errorClosed) })
  expect(check.mock.calls).toEqual([['local', 'profile'], ['other', 'global']])
  fireEvent.click(card('other-server').getByRole('button', { name: zh.retryMcp }))
  await waitFor(() => { expect(retry).toHaveBeenCalledWith('other', 'global') })

  fireEvent.click(card('local-server').getByRole('button', { name: zh.disableAction }))
  expect(await screen.findByText(/permission denied/)).toBeDefined()
  expect(card('local-server').getByRole('button', { name: zh.disableAction })).toBeDefined()
  fireEvent.click(card('local-server').getByRole('button', { name: zh.disableAction }))
  await waitFor(() => { expect(card('local-server').getByRole('button', { name: zh.enableAction })).toBeDefined() })
  expect(toggle).toHaveBeenLastCalledWith('local', true, 'profile')
  fireEvent.click(card('local-server').getByRole('button', { name: zh.enableAction }))
  await waitFor(() => { expect(card('local-server').getByRole('button', { name: zh.disableAction })).toBeDefined() })
  fireEvent.click(card('local-server').getByRole('button', { name: zh.copyAction }))
  await waitFor(() => { expect(copy).toHaveBeenCalledWith('local', 'profile', 'global') })
  expect(await screen.findAllByText(zh.restartNeeded)).not.toHaveLength(0)

  fireEvent.click(card('local-server').getByRole('button', { name: zh.delete }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: zh.cancel }))
  expect(remove).not.toHaveBeenCalled()
  fireEvent.click(card('local-server').getByRole('button', { name: zh.delete }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: zh.delete }))
  await waitFor(() => { expect(screen.queryByText('local-server')).toBeNull() })
  expect(remove).toHaveBeenCalledOnce()
  expect(remove).toHaveBeenCalledWith('local', 'profile')
})

it('retains an unsaved MCP editor when a close is cancelled and excludes previously imported rows', async () => {
  const scanImport = vi.fn<McpInjected['scanImport']>(async () => ({
    existing: ['existing'],
    servers: [
      { agent: 'claude-code', name: 'existing', transport: 'stdio', command: 'unused' },
      { agent: 'codex', name: 'new-server', transport: 'streamable-http', url: 'https://example.invalid/mcp' },
    ],
  }))
  const applyImport = vi.fn<McpInjected['applyImport']>(async () => ({
    ok: false, applied: false, results: [{ name: 'new-server', ok: false, error: 'scope denied' }],
  }))
  const save = vi.fn<McpInjected['save']>()
    .mockRejectedValueOnce(new Error('invalid config')).mockResolvedValueOnce({ ok: true, id: 'new', applied: true })
  const leaveGuard = { current: null as ((leave: () => void) => void) | null }
  const injected: McpInjected = {
    list: async () => ({ servers: [] }), save, scanImport, applyImport, desktop: true,
    toggle: unused, remove: unused, check: unused, retry: unused, copy: unused, restart: unused,
  }
  render(<McpTab injected={injected} t={t} leaveGuard={leaveGuard} />)
  await screen.findByText(zh.emptyMcp)
  fireEvent.click(screen.getByRole('button', { name: zh.manual }))
  fireEvent.change(screen.getByLabelText(zh.serverName), { target: { value: 'sample' } })
  fireEvent.change(screen.getByLabelText(zh.command), { target: { value: 'node' } })
  const leave = vi.fn()
  act(() => { leaveGuard.current?.(leave) })
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.click(dialog.getByRole('button', { name: zh.cancel }))
  expect(leave).not.toHaveBeenCalled()
  expect(screen.getByDisplayValue('sample')).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: zh.save }))
  expect(await screen.findByText('invalid config')).toBeDefined()
  expect(screen.getByDisplayValue('sample')).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: zh.save }))
  await waitFor(() => { expect(screen.queryByDisplayValue('sample')).toBeNull() })
  expect(save).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getAllByRole('button', { name: zh.importServers })[0]!)
  await screen.findByText('new-server')
  fireEvent.click(screen.getByRole('button', { name: zh.importSelected }))
  await waitFor(() => { expect(applyImport).toHaveBeenCalledWith([{ agent: 'codex', name: 'new-server' }], 'profile') })
  expect(await screen.findByText(/scope denied/)).toBeDefined()
  expect(scanImport).toHaveBeenCalledOnce()
})

it('keeps a failed skill edit visible, then updates policy and requires explicit removal', async () => {
  let rows: SkillRowView[] = [{
    name: 'notes', description: 'original description', source: 'user-dsh', provider: 'local', editable: true,
    policyEditable: true, removable: true, dir: '/fake/notes', invocation: { modelInvocable: true, userInvocable: true },
  }]
  const save = vi.fn<SkillsInjected['save']>(async (input) => {
    rows = rows.map(row => row.name === input.name ? { ...row, description: input.description } : row)
    return { ok: true }
  }).mockRejectedValueOnce(new Error('write denied'))
  const policy = vi.fn<SkillsInjected['policy']>(async (_names, enabled) => {
    rows = rows.map(row => ({ ...row, invocation: { modelInvocable: enabled, userInvocable: enabled } }))
    return { ok: true }
  }).mockRejectedValueOnce(new Error('policy denied'))
  const remove = vi.fn<SkillsInjected['remove']>(async (name) => {
    rows = rows.filter(row => row.name !== name)
    return { ok: true }
  })
  const open = vi.fn<SkillsInjected['open']>().mockRejectedValueOnce(new Error('folder unavailable'))
  const injected: SkillsInjected = {
    list: async () => ({ skills: rows }), save, policy, remove, open,
    get: async () => ({ content: 'Original body', preview: 'preview' }),
    roots: async () => ({ roots: [] }), workspaces: async () => ({ supported: false, items: [] }),
    copy: unused, addRoot: unused, removeRoot: unused, importSkills: unused,
  }
  render(<SkillsTab injected={injected} t={t} />)
  await screen.findByText('notes')
  const switchButton = screen.getByRole('switch', { name: zh.toggleSkill + ' notes' })
  fireEvent.click(switchButton)
  expect(await screen.findByText(/policy denied/)).toBeDefined()
  expect(switchButton.getAttribute('aria-checked')).toBe('true')
  fireEvent.click(switchButton)
  await waitFor(() => { expect(screen.getByRole('switch', { name: zh.toggleSkill + ' notes' }).getAttribute('aria-checked')).toBe('false') })
  expect(policy).toHaveBeenLastCalledWith(['notes'], false, undefined)
  fireEvent.click(screen.getByRole('button', { name: zh.more + ' notes' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: zh.openFolder }))
  expect(await screen.findByText(/folder unavailable/)).toBeDefined()
  expect(open).toHaveBeenCalledWith({ target: 'skill', name: 'notes' })
  fireEvent.click(screen.getByRole('button', { name: zh.more + ' notes' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: zh.edit }))
  fireEvent.change(await screen.findByLabelText(zh.skillDescription), { target: { value: 'edited description' } })
  fireEvent.change(screen.getByLabelText(zh.skillWhenToUse), { target: { value: 'for tests' } })
  fireEvent.click(screen.getByRole('button', { name: zh.save }))
  expect(await screen.findByText('write denied')).toBeDefined()
  expect(screen.getByDisplayValue('edited description')).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: zh.save }))
  await waitFor(() => { expect(screen.queryByDisplayValue('edited description')).toBeNull() })
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'notes', description: 'edited description', whenToUse: 'for tests' }))
  fireEvent.click(screen.getByRole('button', { name: zh.more + ' notes' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: zh.delete }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: zh.cancel }))
  expect(remove).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: zh.more + ' notes' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: zh.delete }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: zh.delete }))
  await waitFor(() => { expect(screen.queryByText('notes')).toBeNull() }, { timeout: 4000 })
  expect(remove).toHaveBeenCalledWith('notes')
})
