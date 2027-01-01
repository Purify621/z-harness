// @vitest-environment jsdom
/** Undo notices display only actionable batches and report restore failure without a false acknowledgement. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { UndoNotice } from '../src/client/UndoNotice.tsx'
import { dictionaries } from '../src/client/locales.ts'
import { undoQueue } from '../src/client/undo.ts'
import { undoLimitMs, undoMs, type MaterialId, type Removal } from '../src/protocol.ts'

const english: Readonly<Record<string, string>> = dictionaries.en
const t = (label: string) => english[label] ?? label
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

it('pauses while mouse or keyboard focus holds the notice, and resumes only after both leave', async () => {
  const transitions: string[] = []
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    if (typeof init.body !== 'string') throw new Error('Expected a JSON restore command')
    const request = JSON.parse(init.body) as { state: string }
    transitions.push(request.state)
    return Response.json({ at: Date.now(), left: undoMs - 50, limit: undoLimitMs, paused: request.state === 'pause' })
  })
  vi.stubGlobal('fetch', fetch)
  const queue = undoQueue()
  render(<UndoNotice queue={queue} t={t} onRestore={vi.fn()} />)
  act(() => { queue.offer(removal(), 1, Date.now()) })
  const undo = screen.getByRole('button', { name: t('undo') })
  const close = screen.getByRole('button', { name: t('closeUndo') })
  const notice = undo.parentElement!
  fireEvent.pointerEnter(notice, { pointerType: 'mouse' })
  await waitFor(() => { expect(transitions).toEqual(['pause']) })
  expect(queue.snapshot()?.clock.paused).toBe(true)
  fireEvent.focus(undo)
  fireEvent.pointerLeave(notice)
  expect(transitions).toEqual(['pause'])
  fireEvent.blur(undo, { relatedTarget: close })
  fireEvent.focus(close)
  expect(queue.snapshot()?.clock.paused).toBe(true)
  fireEvent.blur(close, { relatedTarget: document.body })
  await waitFor(() => { expect(transitions).toEqual(['pause', 'resume']) })
  expect(queue.snapshot()?.clock.paused).toBe(false)
  queue.dispose()
})

it('shows successful restore acknowledgement and dismisses it without another host request', async () => {
  const fetch = vi.fn(async () => Response.json({ failed: [] }))
  vi.stubGlobal('fetch', fetch)
  const queue = undoQueue()
  const onRestore = vi.fn()
  render(<UndoNotice queue={queue} t={t} onRestore={onRestore} />)
  act(() => { queue.offer(removal(), 1, Date.now()) })
  fireEvent.click(screen.getByRole('button', { name: t('undo') }))
  await waitFor(() => { expect(screen.getByText(t('restored').replace('{n}', '1'))).toBeDefined() })
  expect(onRestore).toHaveBeenCalledExactlyOnceWith(false)
  expect(screen.queryByRole('button', { name: t('undo') })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: t('closeUndo') }))
  expect(screen.queryByRole('status')).toBeNull()
  expect(fetch).toHaveBeenCalledOnce()
  queue.dispose()
})

it('automatically reveals an earlier pending removal after acknowledging the newer restore', async () => {
  const fetch = vi.fn(async () => Response.json({ failed: [] }))
  vi.stubGlobal('fetch', fetch)
  const queue = undoQueue()
  render(<UndoNotice queue={queue} t={t} onRestore={vi.fn()} />)
  act(() => {
    queue.offer({ ...removal(), undo: 'earlier' as NonNullable<Removal['undo']> }, 1, Date.now())
    queue.offer(removal(), 1, Date.now())
  })
  fireEvent.click(screen.getByRole('button', { name: t('undo') }))
  await waitFor(() => { expect(screen.getByText(t('restored').replace('{n}', '1'))).toBeDefined() })
  await waitFor(() => { expect(screen.getByRole('button', { name: t('undo') })).toBeDefined() }, { timeout: 3000 })
  expect(queue.snapshot()?.batch.token).toBe('earlier')
  expect(fetch).toHaveBeenCalledOnce()
  queue.dispose()
})

it('does not extend expiration for touch hovering, and refuses an expired restore without a false success', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const queue = undoQueue()
  const onRestore = vi.fn()
  const now = Date.now()
  const time = vi.spyOn(Date, 'now').mockReturnValue(now)
  render(<UndoNotice queue={queue} t={t} onRestore={onRestore} />)
  act(() => { queue.offer(removal(), 1, now) })
  const undo = screen.getByRole('button', { name: t('undo') })
  const notice = undo.parentElement!
  const touch = new Event('pointerover', { bubbles: true })
  Object.defineProperty(touch, 'pointerType', { value: 'touch' })
  fireEvent(notice, touch)
  expect(queue.snapshot()?.clock.paused).toBe(false)
  time.mockReturnValue(now + undoMs + 1)
  fireEvent.click(undo)
  await waitFor(() => { expect(screen.queryByRole('status')).toBeNull() })
  expect(fetch).not.toHaveBeenCalled()
  expect(onRestore).not.toHaveBeenCalled()
  queue.dispose()
})
