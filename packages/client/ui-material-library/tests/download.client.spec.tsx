// @vitest-environment jsdom
/** Failed reads must not deliver a silently partial archive. */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useDownload } from '../src/client/download.tsx'
import type { Material, MaterialId } from '../src/protocol.ts'

function item(id: string): Material {
  return { id: id as MaterialId, name: id + '.txt', bytes: 1, media: 'text/plain',
    mode: 'copy', favorite: false, firstSource: 'manual', firstTime: 1,
    aliases: [], independent: true, origins: [], time: 1 }
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('retains good reads for an explicit partial download and never re-fetches them', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('A')).mockResolvedValueOnce(new Response(null, { status: 404 }))
  vi.stubGlobal('fetch', fetch)
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const createObjectURL = vi.fn(() => 'blob:download')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
  const outcome = vi.fn()
  const { result } = renderHook(() => useDownload(outcome))
  const files = [item('a'), item('b')]
  act(() => { result.current.download(files, 4096) })
  await waitFor(() => { expect(result.current.partial).toBeDefined() })
  expect(click).not.toHaveBeenCalled()
  expect(result.current.partial?.loaded.size).toBe(1)
  const partial = result.current.partial!
  await act(async () => { await result.current.start(partial, true) })
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(click).toHaveBeenCalledOnce()
  expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'a.txt' }))
  expect(outcome).toHaveBeenCalledExactlyOnceWith([files[1]!.id], false)
  expect(result.current.busy).toBe(false)
  expect(result.current.partial).toBeUndefined()
  await waitFor(() => { expect(revokeObjectURL).toHaveBeenCalledOnce() })
})

it('reports archive overflow but not user cancellation, and aborts a pending read when unmounted', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('larger-than-limit'))
  vi.stubGlobal('fetch', fetch)
  const outcome = vi.fn()
  const { result, unmount } = renderHook(() => useDownload(outcome))
  act(() => { result.current.download([item('a'), item('b')], 2) })
  await waitFor(() => { expect(outcome).toHaveBeenCalledExactlyOnceWith([], true) })
  expect(result.current.busy).toBe(false)
  outcome.mockClear()
  const pending = Promise.withResolvers<Response>()
  fetch.mockReturnValueOnce(pending.promise)
  act(() => { result.current.download([item('a')], 100) })
  await waitFor(() => { expect(result.current.busy).toBe(true) })
  const signal = (fetch.mock.calls.at(-1)?.[1] as RequestInit).signal
  act(() => { result.current.cancel() })
  expect(signal?.aborted).toBe(true)
  pending.resolve(new Response('A'))
  await waitFor(() => { expect(result.current.busy).toBe(false) })
  expect(outcome).not.toHaveBeenCalled()
  const next = Promise.withResolvers<Response>()
  fetch.mockReturnValueOnce(next.promise)
  act(() => { result.current.download([item('b')], 100) })
  await waitFor(() => { expect(result.current.busy).toBe(true) })
  const nextSignal = (fetch.mock.calls.at(-1)?.[1] as RequestInit).signal
  unmount()
  expect(nextSignal?.aborted).toBe(true)
  next.resolve(new Response('B'))
})
