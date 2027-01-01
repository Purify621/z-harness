// @vitest-environment jsdom
/** Account changes discard pending recovery actions, while notices follow the host. */
import { cleanup, render, screen } from '@testing-library/react'
import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { feedback, LibraryFeedback } from '../src/client/feedback.tsx'
import { undoLimitMs, undoMs, type Library, type Removal } from '../src/protocol.ts'

function removal(): Removal {
  return { failed: [], reversible: 1, undo: 'token' as NonNullable<Removal['undo']>,
    clock: { at: Date.now(), left: undoMs, limit: undoLimitMs, paused: false } }
}
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('preserves a recovery queue across same-account reloads but never across a replaced library host', async () => {
  vi.useFakeTimers()
  const channel = feedback()
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const scopeA = 'account-a' as Library['thumbnailScope']
  const scopeB = 'account-b' as Library['thumbnailScope']
  const first = channel.removals(scopeA)
  first.offer(removal(), 1, Date.now())
  const batch = first.snapshot()!.batch
  expect(channel.removals(scopeA)).toBe(first)
  const second = channel.removals(scopeB)
  expect(second).not.toBe(first)
  expect(second.snapshot()).toBeUndefined()
  expect(first.snapshot()).toBeUndefined()
  await expect(first.restore(batch)).resolves.toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()
  second.offer(removal(), 1, Date.now())
  expect(second.snapshot()).toBeDefined()
  channel.dispose()
  expect(second.snapshot()).toBeUndefined()
})

it('notifies independent listeners, differentiates successive notices and dismisses the active one', () => {
  const channel = feedback()
  const listener = vi.fn()
  const off = channel.subscribe(listener)
  expect(channel.snapshot()).toBeUndefined()
  channel.notify({ text: 'Saved' })
  const first = channel.snapshot()
  channel.notify({ text: 'Saved', failed: true })
  expect(channel.snapshot()).toMatchObject({ text: 'Saved', failed: true })
  expect(channel.snapshot()?.key).not.toBe(first?.key)
  expect(listener).toHaveBeenCalledTimes(2)
  off()
  channel.dismiss()
  expect(channel.snapshot()).toBeUndefined()
  expect(listener).toHaveBeenCalledTimes(2)
})

it('renders success and failure outcomes and clears the overlay on dismissal', () => {
  const channel = feedback()
  render(<LibraryFeedback channel={channel} />)
  expect(screen.queryByText('Saved')).toBeNull()
  act(() => { channel.notify({ text: 'Saved' }) })
  expect(screen.getByText('Saved')).toBeDefined()
  act(() => { channel.notify({ text: 'Unavailable', failed: true }) })
  expect(screen.queryByText('Saved')).toBeNull()
  expect(screen.getByText('Unavailable')).toBeDefined()
  act(() => { channel.dismiss() })
  expect(screen.queryByText('Unavailable')).toBeNull()
})
