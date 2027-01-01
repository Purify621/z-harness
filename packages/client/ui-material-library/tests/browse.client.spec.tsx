// @vitest-environment jsdom
/** Visibility priority and catalogue lifetime are independent of full document reads. */
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useReferenceChecks } from '../src/client/browse.ts'
import type { Material, MaterialId } from '../src/protocol.ts'

function material(id: string, path?: string): Material {
  return {
    id: id as MaterialId, name: id, bytes: 1, media: '', path, mode: 'reference',
    favorite: false, firstSource: 'manual', firstTime: 1, aliases: [], independent: false,
    origins: [], time: 1,
  }
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('checks visible references before offscreen entries and does not inspect stored copies', async () => {
  const node = document.createElement('div')
  node.innerHTML = '<div data-viewport="true"><div data-material="visible"></div></div>'
  const list = { current: node }
  const publish = vi.fn()
  const fetch = vi.fn(async (url: string) => {
    const keys = new URL(url, 'https://example.test').searchParams.getAll('check')
    return Response.json(Object.fromEntries(keys.map(key => [key, { state: 'ready' }])))
  })
  vi.stubGlobal('fetch', fetch)
  const rows = [material('offscreen', '/tmp/offscreen'), material('visible', '/tmp/visible'), material('copy')]
  renderHook(() => { useReferenceChecks(rows, list, publish) })
  await waitFor(() => { expect(publish).toHaveBeenCalledTimes(2) })
  expect(fetch.mock.calls.map(([url]) => new URL(url, 'https://example.test').searchParams.getAll('check')))
    .toEqual([['visible'], ['offscreen']])
  expect(publish.mock.calls[0]?.[0]).toEqual(new Map([['visible', { state: 'ready' }]]))
  expect(publish.mock.calls[1]?.[0]).toEqual(new Map([['offscreen', { state: 'ready' }]]))
})

it('marks unavailable references as error and aborts replaced catalogue checks without publishing stale data', async () => {
  const list = { current: null }
  const publish = vi.fn()
  const slow = Promise.withResolvers<Response>()
  const fetch = vi.fn().mockReturnValueOnce(slow.promise).mockRejectedValueOnce(new Error('offline'))
  vi.stubGlobal('fetch', fetch)
  const old = [material('old', '/tmp/old')]
  const next = [material('next', '/tmp/next')]
  const { rerender } = renderHook(({ rows }: { rows: Material[] | undefined }) => {
    useReferenceChecks(rows, list, publish)
  }, { initialProps: { rows: old } })
  await waitFor(() => { expect(fetch).toHaveBeenCalledOnce() })
  const signal = (fetch.mock.calls[0]?.[1] as RequestInit).signal
  rerender({ rows: next })
  expect(signal?.aborted).toBe(true)
  slow.resolve(Response.json({ old: { state: 'ready' } }))
  await waitFor(() => { expect(publish).toHaveBeenCalledExactlyOnceWith(new Map([['next', { state: 'error' }]])) })
  rerender({ rows: undefined })
  expect(fetch).toHaveBeenCalledTimes(2)
})
