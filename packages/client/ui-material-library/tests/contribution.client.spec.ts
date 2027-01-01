// @vitest-environment jsdom
/** Library contributions, draft ownership, accepted-reference registration and disposal. */
import { afterEach, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Actions } from '../src/client/Library.tsx'
import type { Material, MaterialId, Library } from '../src/protocol.ts'

type Listener = (...args: unknown[]) => unknown
type Contribution = { name: string; id?: string; key?: string; inject?: () => unknown; label?: () => string }
const sid = 'first' as SessionId
const other = 'second' as SessionId
const workspace = 'workspace-1' as Parameters<Actions['insert']>[2]
const item: Material = { id: 'file' as MaterialId, name: 'report.pdf', media: 'application/pdf', bytes: 5, mode: 'copy',
  favorite: false, firstSource: 'manual', firstTime: 1, aliases: [], independent: true, origins: [], time: 1 }
const cleanup: (() => void)[] = []

afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetModules()
})

async function install() {
  const contributions = new Map<string, Contribution>()
  const events = new Map<string, Set<Listener>>()
  const registerLocale = vi.fn()
  const unarchiveSession = vi.fn(async () => {})
  const openSession = vi.fn()
  const openWorkspace = vi.fn(async (_id: unknown, append: (id: SessionId) => void) => { append(other) })
  const notify = vi.fn()
  const binding = vi.fn((id: SessionId) => id === sid ? { ctx: { id } } : undefined)
  const bail = vi.fn((_event: string, _session: SessionId, files: (File | string)[],
    inserted: (file: File | string, token: string) => void) => {
    files.forEach((file, i) => { inserted(file, 'token-' + String(i)) })
    inserted(new File([], 'unrelated.txt'), 'unrelated-token')
    return true
  })
  const documentThumbnail = vi.fn(async () => 'data:image/png;base64,cover')
  const context = {
    effect: (init: () => unknown) => {
      const close = init()
      if (typeof close === 'function') cleanup.push(() => { (close as () => unknown)() })
    },
    locale: { register: registerLocale, bind: () => (label: string) => label },
    slots: {
      inject: (_name: string, add: () => unknown) => add(),
      register: (value: Contribution) => { contributions.set(value.name, value) },
    },
    on: (name: string, listener: Listener) => {
      const list = events.get(name) ?? new Set<Listener>()
      list.add(listener)
      events.set(name, list)
      return () => { list.delete(listener) }
    },
    sessions: { binding }, conversation: { input: { for: () => ({ notify }) } },
    uiWorkspace: { unarchiveSession, openSession, openWorkspace },
    bail, documentThumbnail,
  } as unknown as Context
  const { apply } = await import('../src/client/index.ts')
  apply(context)
  function emit(name: string, ...args: unknown[]) {
    for (const callback of events.get(name) ?? []) callback(...args)
  }
  const actions = contributions.get('main')!.inject!() as Actions
  return { actions, contributions, emit, registerLocale, unarchiveSession, openSession, openWorkspace, notify, bail, documentThumbnail }
}
function provider() {
  const commands: object[] = []
  const fail = new Set<string>()
  const request = vi.fn(async (_url: string, initial?: RequestInit) => {
    if (initial?.method !== 'POST' || typeof initial.body !== 'string') return new Response('bytes')
    const data = JSON.parse(initial.body) as { op: string; session?: string }
    commands.push(data)
    return data.session && fail.has(data.session) ? new Response(null, { status: 500 }) : Response.json({ id: item.id })
  })
  vi.stubGlobal('fetch', request)
  return { commands, fail, request }
}

it('registers panel/picker/overlay, navigates archived chats, and removes the panel reselect listener', async () => {
  const { contributions, actions, emit, registerLocale, unarchiveSession, openSession, documentThumbnail } = await install()
  expect(registerLocale.mock.calls[0]?.[0]).toBe('material-library')
  expect(registerLocale.mock.calls[0]?.[1]).toHaveProperty('zh')
  expect(registerLocale).toHaveBeenCalledOnce()
  expect([...contributions.keys()]).toEqual(['shell.overlay', 'sidebar.panellist', 'main', 'conversation.input.left'])
  expect(contributions.get('sidebar.panellist')?.label?.()).toBe('title')
  expect(contributions.get('conversation.input.left')?.inject?.()).toBe(actions)
  expect(contributions.get('shell.overlay')?.inject?.()).toEqual({ channel: actions.channel })
  const back = vi.fn()
  const dispose = actions.onReselect(back)
  emit('sidebar/panel-reselected', 'other')
  expect(back).not.toHaveBeenCalled()
  emit('sidebar/panel-reselected', 'material-library')
  dispose()
  emit('sidebar/panel-reselected', 'material-library')
  expect(back).toHaveBeenCalledOnce()
  await actions.open(sid, true)
  await actions.open(other, false)
  expect(unarchiveSession).toHaveBeenCalledExactlyOnceWith(sid)
  expect(openSession.mock.calls).toEqual([[sid], [other]])
  provider()
  const catalogue = { thumbnailScope: 'account' as Library['thumbnailScope'], thumbnailConcurrency: 1, thumbnailCacheSize: 3,
    rows: [item] } as Library
  const ready = vi.fn()
  actions.thumbnail(catalogue)(item, ready)
  await vi.waitFor(() => { expect(ready).toHaveBeenCalledOnce() })
  expect(documentThumbnail).toHaveBeenCalledOnce()
})

it('records accepted reused attachments only for their target session, with rejection reporting and no implicit draft target', async () => {
  const { commands, fail } = provider()
  const { actions, emit, bail, openWorkspace, notify } = await install()
  await actions.insert([item], sid)
  emit('conversation/files-accepted', other, ['token-0'], [])
  expect(commands).toEqual([])
  emit('conversation/files-accepted', sid, ['token-0', 'token-0', 'unrelated-token'], ['token-0'])
  await vi.waitFor(() => { expect(commands).toEqual([{ op: 'reuse', session: sid, id: item.id }]) })
  emit('conversation/files-accepted', sid, ['token-0'], [])
  expect(commands).toHaveLength(1)
  await actions.insert([item], undefined, workspace)
  expect(openWorkspace).toHaveBeenCalledWith(workspace, expect.any(Function))
  fail.add(other)
  emit('conversation/files-accepted', other, ['token-0'], [])
  await vi.waitFor(() => { expect(commands).toHaveLength(2) })
  expect(notify).not.toHaveBeenCalled() // the failed session has no binding
  await actions.insert([item], sid)
  fail.add(sid)
  emit('conversation/files-accepted', sid, ['token-0'], [])
  await vi.waitFor(() => { expect(notify).toHaveBeenCalledExactlyOnceWith('error', 'partial') })
  bail.mockReturnValueOnce(false)
  await expect(actions.insert([item], sid)).rejects.toMatchObject({ code: 'MATERIAL_DRAFT_REJECTED' })
  await expect(actions.insert([item])).rejects.toMatchObject({ code: 'MATERIAL_TARGET_UNAVAILABLE' })
})

it('only registers picked native files after acceptance and drops stale or ungranted entries', async () => {
  const { commands } = provider()
  const grant = vi.fn().mockResolvedValueOnce('proof').mockRejectedValueOnce(new Error('unavailable'))
  vi.stubGlobal('__DSH_HOST_PATHS__', { pathFor: (file: File) => '/' + file.name, grant })
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { emit, notify } = await install()
  const file = new File(['a'], 'first.txt')
  const failed = new File(['b'], 'failed.txt')
  emit('conversation/files-picked', sid, [{ ref: 'first', file }])
  emit('conversation/files-picked', sid, [{ ref: 'failed', file: failed }])
  expect(commands).toEqual([])
  emit('conversation/files-accepted', sid, ['first', 'failed', 'not-picked'], [])
  await vi.waitFor(() => { expect(notify).toHaveBeenCalledExactlyOnceWith('error', 'partial') })
  expect(commands).toEqual([{ op: 'add', session: sid, path: '/first.txt', proof: 'proof' }])
  expect(warn).toHaveBeenCalledOnce()
  emit('conversation/files-accepted', sid, ['first'], [])
  expect(commands).toHaveLength(1)
  grant.mockResolvedValueOnce('later')
  emit('conversation/files-picked', sid, [{ ref: 'stale', file }])
  for (const close of cleanup.splice(0).reverse()) close()
  emit('conversation/files-accepted', sid, ['stale'], [])
  expect(commands).toHaveLength(1)
})
