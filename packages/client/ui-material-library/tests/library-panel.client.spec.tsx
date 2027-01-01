// @vitest-environment jsdom
/** The library panel retains view preferences and distinguishes empty search from failed loading. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryPanel } from '../src/client/Library.tsx'
import { dictionaries, type Label } from '../src/client/locales.ts'
import { feedback } from '../src/client/feedback.tsx'
import { thumbnailStore } from '../src/client/Thumbnail.tsx'
import type { Library, Material, MaterialId } from '../src/protocol.ts'

const workspaces = { items: [], archivedSessionIds: [] }
const sessions = { byId: {} }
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
      t: (label: Label) => dictionaries.en[label],
      useStore: (select: (value: object) => unknown) => select({}),
      actions: { remember }, channel,
      thumbnail: thumbnailStore(async () => ''),
      onReselect: () => () => {}, open: vi.fn(), insert: vi.fn(), renderFactorySlot: vi.fn(),
      useWorkspaces: (select: (value: typeof workspaces) => unknown) => select(workspaces),
      useSessions: (select: (value: typeof sessions) => unknown) => select(sessions),
    } as unknown as Parameters<typeof LibraryPanel>[0],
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
