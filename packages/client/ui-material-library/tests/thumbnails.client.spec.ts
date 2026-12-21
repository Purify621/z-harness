// @vitest-environment jsdom
/** Card lifetimes and cached output for authorized thumbnail reads. */
import { afterEach, expect, it, vi } from 'vitest'
import type { Library, Material, MaterialId } from '../src/protocol.ts'
import { thumbnailQueue, thumbnailStore } from '../src/client/Thumbnail.tsx'

const original: Material = {
  id: 'one' as MaterialId, name: 'one.pdf', bytes: 10, mode: 'reference', media: 'application/pdf',
  origins: [], favorite: false, aliases: [], independent: false, time: 50, firstTime: 30, firstSource: 'manual',
  status: { state: 'ready', version: 'before' },
}

afterEach(() => { vi.unstubAllGlobals() })

it('drops offscreen jobs and reuses only the matching file revision within capacity', async () => {
  const request = vi.fn(async () => new Response('preview'))
  vi.stubGlobal('fetch', request)
  const pending = Promise.withResolvers<string>()
  const draw = vi.fn(async () => pending.promise)
  const schedule = thumbnailQueue(draw, 1, 1)
  const first = vi.fn()
  const canceled = vi.fn()
  const updated = { ...original, status: { state: 'ready' as const, version: 'after' } }
  schedule(original, first)
  const cancel = schedule(updated, canceled)
  await vi.waitFor(() => { expect(draw).toHaveBeenCalledOnce() })
  cancel()
  pending.resolve('data:image/png;base64,QQ==')
  await vi.waitFor(() => { expect(first).toHaveBeenCalledOnce() })
  schedule({ ...original, favorite: true }, first)
  expect(first).toHaveBeenCalledTimes(2)
  expect(canceled).not.toHaveBeenCalled()
  expect(request).toHaveBeenCalledOnce()
  schedule(updated, first)
  await vi.waitFor(() => { expect(first).toHaveBeenCalledTimes(3) })
  schedule(original, first)
  await vi.waitFor(() => { expect(first).toHaveBeenCalledTimes(4) })
  expect(request).toHaveBeenCalledTimes(3)
})

it('reduces HTML to inert text and never loads resources from the page', async () => {
  const request = vi.fn(async () => new Response('<script>bad()</script><h1>Title</h1><img src="https://invalid.test/pixel">'))
  vi.stubGlobal('fetch', request)
  const ready = vi.fn()
  thumbnailQueue(async () => '', 1, 1)({ ...original, name: 'note.html', media: 'text/html' }, ready)
  await vi.waitFor(() => { expect(ready).toHaveBeenCalledWith({ text: 'Title' }) })
  expect(request).toHaveBeenCalledOnce()
})

it('limits reuse across panel remounts to verified versions in the current account catalogue', async () => {
  const request = vi.fn(async () => new Response('source'))
  vi.stubGlobal('fetch', request)
  const store = thumbnailStore(async () => 'data:image/png;base64,QQ==')
  const catalogue: Library = {
    rows: [original], thumbnailScope: 'a' as Library['thumbnailScope'], view: 'grid', indexing: false,
    desktop: true, checkIntervalMs: 4000, thumbnailCacheSize: 4, thumbnailConcurrency: 2, maxArchiveBytes: 1024, failed: false,
  }
  const ready = vi.fn()
  store(catalogue)(original, ready)
  await vi.waitFor(() => { expect(ready).toHaveBeenCalledOnce() })
  const returned = store(catalogue)
  const pending = { ...original }
  delete pending.status
  returned(pending, ready)
  expect(returned.peek(pending)).toBeUndefined()
  expect(returned.peek({ ...original, status: { state: 'denied' } })).toBeUndefined()
  expect(returned.peek({ ...original, status: { state: 'ready', version: 'changed' } })).toBeUndefined()
  expect(returned.peek(original)).toEqual({ image: 'data:image/png;base64,QQ==' })
  returned(original, ready)
  expect(request).toHaveBeenCalledOnce()
  expect(ready).toHaveBeenCalledTimes(2)
  const switched = store({ ...catalogue, thumbnailScope: 'b' as Library['thumbnailScope'] })
  expect(switched.peek(original)).toBeUndefined()
  switched(original, ready)
  await vi.waitFor(() => { expect(ready).toHaveBeenCalledTimes(3) })
  expect(request).toHaveBeenCalledTimes(2)
  expect(store({ ...catalogue, thumbnailScope: 'b' as Library['thumbnailScope'], rows: [] }).peek(original)).toBeUndefined()
})
