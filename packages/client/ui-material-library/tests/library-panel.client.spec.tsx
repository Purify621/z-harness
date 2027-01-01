// @vitest-environment jsdom
/** The library panel retains view preferences and distinguishes empty search from failed loading. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryPanel } from '../src/client/Library.tsx'
import { dictionaries } from '../src/client/locales.ts'
import { feedback } from '../src/client/feedback.tsx'
import { thumbnailStore } from '../src/client/Thumbnail.tsx'
import type { Library, Material, MaterialId } from '../src/protocol.ts'

type PanelProps = Parameters<typeof LibraryPanel>[0]
type WorkspaceSnapshot = Parameters<Parameters<PanelProps['useWorkspaces']>[0]>[0]
type SessionListSnapshot = Parameters<Parameters<PanelProps['useSessions']>[0]>[0]
const workspaces: WorkspaceSnapshot = { items: [], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null }
const sessions: SessionListSnapshot = { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }
const english: Readonly<Record<string, string>> = dictionaries.en
function catalogue(rows: Material[] = []): Library {
  return { rows, view: 'list', indexing: false, failed: false, desktop: false, checkIntervalMs: 0,
    thumbnailScope: 'account' as Library['thumbnailScope'], thumbnailConcurrency: 1,
    thumbnailCacheSize: 4, maxArchiveBytes: 4096 }
}
function props() {
  const remember = vi.fn()
  const channel = feedback()
  return {
    remember, channel,
    panel: {
      t: (label: string) => english[label] ?? label,
      useStore: select => select({}),
      actions: { remember }, channel,
      thumbnail: thumbnailStore(async () => ''),
      onReselect: () => () => {}, open: vi.fn(), insert: vi.fn(), renderFactorySlot: vi.fn(),
      useWorkspaces: select => select(workspaces),
      useSessions: select => select(sessions),
    // The panel consumes these seats; the slot runtime's other standard-kit seats are not used here.
    } satisfies Pick<PanelProps, 't' | 'useStore' | 'actions' | 'channel' | 'thumbnail' | 'onReselect' | 'open' | 'insert'
      | 'renderFactorySlot' | 'useWorkspaces' | 'useSessions'> as PanelProps,
  }
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('presents an empty catalogue, switches stored layout and acknowledges a refresh', async () => {
  const fetch = vi.fn(async () => Response.json(catalogue()))
  vi.stubGlobal('fetch', fetch)
  const { panel, remember, channel } = props()
  render(<LibraryPanel {...panel} />)
  await screen.findByText(dictionaries.en.empty)
  expect(remember).toHaveBeenCalledWith('list')
  const grid = screen.getByRole('button', { name: dictionaries.en.grid })
  fireEvent.click(grid)
  expect(grid.getAttribute('aria-pressed')).toBe('true')
  expect(fetch).toHaveBeenCalledWith('api/material-library', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ op: 'view', view: 'grid' }),
  }))
  expect(remember).toHaveBeenCalledWith('grid')
  fireEvent.click(screen.getByRole('button', { name: dictionaries.en.refresh }))
  await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(3) })
  channel.dispose()
}, 15_000)

it('recovers from a failed catalogue load and separates search and favorite empty states', async () => {
  const row: Material = {
    id: 'one' as MaterialId, name: 'report.txt', bytes: 2, media: 'text/plain',
    mode: 'copy', favorite: false, firstSource: 'manual', firstTime: 1, aliases: ['summary'],
    independent: true, origins: [], time: 2,
  }
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockResolvedValueOnce(Response.json(catalogue([row])))
  vi.stubGlobal('fetch', fetch)
  const { panel, channel } = props()
  render(<LibraryPanel {...panel} />)
  await screen.findByRole('alert')
  expect(screen.getByText(dictionaries.en.loadError)).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: dictionaries.en.retry }))
  await waitFor(() => { expect(screen.queryByText(dictionaries.en.loadError)).toBeNull() })
  fireEvent.click(screen.getByRole('button', { name: dictionaries.en.favorite }))
  await screen.findByText(dictionaries.en.noFavorites)
  fireEvent.click(screen.getByRole('button', { name: dictionaries.en.all }))
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'unmatchedxyz' } })
  await screen.findByText(dictionaries.en.noMatch)
  fireEvent.click(screen.getByRole('button', { name: dictionaries.en.reset }))
  expect(screen.queryByText(dictionaries.en.noMatch)).toBeNull()
  channel.dispose()
}, 15_000)

it('selects filtered records through shortcuts, confirms removal, and restores reversible rows through undo', async () => {
  const first: Material = {
    id: 'first' as MaterialId, name: 'report.txt', bytes: 2, media: 'text/plain',
    mode: 'attachment', favorite: false, firstSource: 'manual', firstTime: 1,
    aliases: [], independent: false, origins: [], time: 2,
  }
  const second = { ...first, id: 'second' as MaterialId, name: 'summary.txt' }
  const all = [first, second]
  let rows = all
  const commands: object[] = []
  const request = vi.fn(async (_url: string, initial?: RequestInit) => {
    if (initial?.method !== 'POST' || typeof initial.body !== 'string') return Response.json(catalogue(rows))
    const command = JSON.parse(initial.body) as { op: string; token?: string; ids?: MaterialId[] }
    commands.push(command)
    if (command.op === 'remove') {
      rows = rows.filter(row => !command.ids?.includes(row.id))
      return Response.json({ failed: [], reversible: 2, undo: 'undo-token',
        clock: { at: Date.now(), left: 8000, limit: 60000, paused: false } })
    }
    if (command.op === 'restore') {
      rows = all
      return Response.json({ failed: [] })
    }
    return Response.json({})
  })
  vi.stubGlobal('fetch', request)
  const { panel, channel } = props()
  render(<LibraryPanel {...panel} />)
  await waitFor(() => { expect(screen.getByRole('button', { name: dictionaries.en.refresh }).hasAttribute('disabled')).toBe(false) })
  fireEvent.keyDown(window, { key: 'a', ctrlKey: true })
  expect(screen.getByText(dictionaries.en.selected + ' 2 ' + dictionaries.en.count)).toBeDefined()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByText(dictionaries.en.selected + ' 2 ' + dictionaries.en.count)).toBeNull()
  fireEvent.keyDown(window, { key: 'a', ctrlKey: true })
  fireEvent.click(screen.getByRole('button', { name: dictionaries.en.discard }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText(dictionaries.en.keep)).toBeDefined()
  fireEvent.click(within(dialog).getByRole('button', { name: dictionaries.en.cancel }))
  expect(commands).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: dictionaries.en.discard }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: dictionaries.en.remove }))
  const undo = await screen.findByRole('button', { name: dictionaries.en.undo })
  expect(commands).toContainEqual({ op: 'remove', ids: [first.id, second.id] })
  expect(rows).toEqual([])
  fireEvent.click(undo)
  await waitFor(() => { expect(commands).toContainEqual({ op: 'restore', token: 'undo-token' }) })
  expect(rows).toEqual(all)
  channel.dispose()
}, 15_000)
