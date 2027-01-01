// @vitest-environment jsdom
/** Undo notices display only actionable batches and report restore failure without a false acknowledgement. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { UndoNotice } from '../src/client/UndoNotice.tsx'
import { dictionaries, type Label } from '../src/client/locales.ts'
import { undoQueue } from '../src/client/undo.ts'
import { undoLimitMs, undoMs, type MaterialId, type Removal } from '../src/protocol.ts'

const t = (label: Label) => dictionaries.en[label]
function removal(): Removal {
  return { failed: [], reversible: 1, undo: 'token' as NonNullable<Removal['undo']>,
    clock: { at: Date.now(), left: undoMs, limit: undoLimitMs, paused: false } }
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('only displays the reversible subset and reports partial restoration rather than claiming all items revived', async () => {
  const fetch = vi.fn(async () => Response.json({ failed: ['missing' as MaterialId] }))
  vi.stubGlobal('fetch', fetch)
  const queue = undoQueue()
  const onRestore = vi.fn()
  render(<UndoNotice queue={queue} t={t} onRestore={onRestore} />)
  expect(screen.queryByRole('button', { name: t('undo') })).toBeNull()
  act(() => { queue.offer(removal(), 2, Date.now()) })
  expect(screen.getByText(t('removed').replace('{n}', '2'))).toBeDefined()
  expect(screen.getByText(t('reversible').replace('{n}', '1'))).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: t('undo') }))
  await waitFor(() => { expect(onRestore).toHaveBeenCalledExactlyOnceWith(true) })
  expect(screen.queryByText(t('restored').replace('{n}', '1'))).toBeNull()
  expect(fetch).toHaveBeenCalledOnce()
  queue.dispose()
})

it('reports failed restoration requests and dismisses an unused notice without restoring data', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json({}))
  vi.stubGlobal('fetch', fetch)
  const queue = undoQueue()
  const onRestore = vi.fn()
  render(<UndoNotice queue={queue} t={t} onRestore={onRestore} />)
  act(() => { queue.offer(removal(), 1, Date.now()) })
  fireEvent.click(screen.getByRole('button', { name: t('undo') }))
  await waitFor(() => { expect(onRestore).toHaveBeenCalledExactlyOnceWith(true) })
  act(() => { queue.offer(removal(), 1, Date.now()) })
  fireEvent.click(screen.getByRole('button', { name: t('closeUndo') }))
  await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(2) })
  expect((fetch.mock.calls[1]?.[1] as RequestInit).body).toBe(JSON.stringify({ op: 'undoState', token: 'token', state: 'dismiss' }))
  expect(screen.queryByRole('button', { name: t('undo') })).toBeNull()
  queue.dispose()
})
