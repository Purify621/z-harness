// @vitest-environment jsdom
/** Visibility priority and catalogue lifetime are independent of full document reads. */
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createLibraryViewStore, useReferenceChecks, useVisibleRows } from '../src/client/browse.ts'
import { checkBatch, type Material, type MaterialId, type FileStatus } from '../src/protocol.ts'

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
  vi.restoreAllMocks()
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
  const { rerender } = renderHook<undefined, { rows: Material[] | undefined }>(({ rows }) => {
    useReferenceChecks(rows, list, publish)
    return undefined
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

it('keeps the view preference isolated to each client store instance', () => {
  const store = createLibraryViewStore()
  const first = store.create()
  const second = store.create()
  expect(first.getSnapshot()).toEqual({})
  first.actions.remember('grid')
  expect(first.getSnapshot()).toEqual({ view: 'grid' })
  expect(second.getSnapshot()).toEqual({})
  first.actions.remember('list')
  expect(first.getSnapshot()).toEqual({ view: 'list' })
})

it('honors the responsive grid column count and compact picker row estimate', async () => {
  const element = document.createElement('div')
  element.style.setProperty('--library-columns', '3')
  Object.defineProperties(element, { offsetWidth: { value: 800 }, offsetHeight: { value: 600 } })
  document.body.append(element)
  const ids = ['a', 'b', 'c', 'd'].map(value => value as MaterialId)
  const { result, rerender, unmount } = renderHook(({ grid, picker }) => {
    const rows = useVisibleRows(ids, grid, picker)
    rows.list.current = element
    return rows
  }, { initialProps: { grid: true, picker: false } })
  try {
    await waitFor(() => { expect(result.current.width).toBe(3) })
    expect(result.current.virtual.options.count).toBe(2)
    expect(result.current.virtual.options.estimateSize(0)).toBe(240)
    expect(result.current.virtual.options.getItemKey(1)).toBe('3:d')
    rerender({ grid: false, picker: true })
    expect(result.current.width).toBe(1)
    expect(result.current.virtual.options.count).toBe(4)
    expect(result.current.virtual.options.estimateSize(0)).toBe(63)
    rerender({ grid: false, picker: false })
    expect(result.current.virtual.options.estimateSize(0)).toBe(74)
  } finally {
    unmount()
    element.remove()
  }
})

it('bounds each reference scan request even when more than one batch is visible', async () => {
  const node = document.createElement('div')
  const files = Array.from({ length: checkBatch + 2 }, (_, i) => material('f' + String(i), '/tmp/' + String(i)))
  node.innerHTML = '<div data-viewport="true">' + files.map(file => '<span data-material="' + file.id + '"></span>').join('') + '</div>'
  const list = { current: node }
  const publish = vi.fn()
  const fetch = vi.fn(async (url: string) => {
    const keys = new URL(url, 'https://example.test').searchParams.getAll('check')
    return Response.json(Object.fromEntries(keys.map(key => [key, { state: 'ready' }])))
  })
  vi.stubGlobal('fetch', fetch)
  renderHook(() => { useReferenceChecks(files, list, publish) })
  await waitFor(() => { expect(publish).toHaveBeenCalledTimes(2) })
  const requests = fetch.mock.calls.map(([url]) => new URL(url, 'https://example.test').searchParams.getAll('check'))
  expect(requests.map(keys => keys.length)).toEqual([checkBatch, 2])
  expect(requests.flat()).toEqual(files.map(file => file.id))
})

it('coalesces fast offscreen observations while publishing elapsed batches and the final tail', async () => {
  const files = Array.from({ length: checkBatch * 3 + 1 }, (_, i) => material('off' + String(i), '/tmp/' + String(i)))
  const list = { current: null }
  const publish = vi.fn<(changes: Map<MaterialId, FileStatus>) => void>()
  let clock = 0
  let requests = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  const fetch = vi.fn(async (url: string) => {
    requests++
    if (requests === 3) clock = 200
    const keys = new URL(url, 'https://example.test').searchParams.getAll('check')
    return Response.json(Object.fromEntries(keys.map(key => [key, { state: 'ready' }])))
  })
  vi.stubGlobal('fetch', fetch)
  renderHook(() => { useReferenceChecks(files, list, publish) })
  await waitFor(() => { expect(publish).toHaveBeenCalledTimes(3) })
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(publish.mock.calls.map(([changes]) => changes.size))
    .toEqual([checkBatch, checkBatch * 2, 1])
})

it('falls back to two columns when the CSS measurement is not yet available', () => {
  const element = document.createElement('div')
  Object.defineProperties(element, { offsetWidth: { value: 400 }, offsetHeight: { value: 300 } })
  document.body.append(element)
  const ids = ['file' as MaterialId]
  const { result, unmount } = renderHook(() => {
    const rows = useVisibleRows(ids, true, false)
    rows.list.current = element
    return rows
  })
  try {
    expect(result.current.width).toBe(2)
    expect(result.current.virtual.options.count).toBe(1)
    // A row measured before the list shrank has a stable fallback key.
    expect(result.current.virtual.options.getItemKey(3)).toBe('2:3')
  } finally { unmount(); element.remove() }
})
