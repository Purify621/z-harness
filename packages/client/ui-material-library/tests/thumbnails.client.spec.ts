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

it('lets light cards finish during a conversion without exceeding two slots', async () => {
  const started: string[] = []
  const document = Promise.withResolvers<undefined>()
  const text = Promise.withResolvers<undefined>()
  vi.stubGlobal('fetch', async (url: string) => {
    const id = new URL(url, 'https://example.test').searchParams.get('id')!
    started.push(id)
    if (id === 'one') await document.promise
    if (id === 'notes') await text.promise
    return new Response('preview')
  })
  const schedule = thumbnailQueue(async () => 'page', 2, 5)
  const ready = vi.fn()
  for (const id of ['one', 'two', 'notes', 'summary']) {
    const name = id === 'one' || id === 'two' ? 'file.pptx' : 'file.md'
    schedule({ ...original, id: id as MaterialId, name }, ready)
  }
  await vi.waitFor(() => { expect(started).toEqual(['one', 'notes']) })
  text.resolve(undefined)
  await vi.waitFor(() => { expect(started).toEqual(['one', 'notes', 'summary', 'two']) })
  document.resolve(undefined)
  await vi.waitFor(() => { expect(ready).toHaveBeenCalledTimes(4) })
})

it('alternates queued light and document work with one slot', async () => {
  const request = vi.fn(async () => new Response('preview'))
  vi.stubGlobal('fetch', request)
  const schedule = thumbnailQueue(async () => 'page', 1, 3)
  const done: string[] = []
  for (const name of ['slides.ppt', 'note.txt', 'readme.md']) {
    schedule({ ...original, name, id: name as MaterialId }, () => { done.push(name) })
  }
  await vi.waitFor(() => { expect(done).toEqual(['note.txt', 'slides.ppt', 'readme.md']) })
})

it('distinguishes failed covers from canceled work and allows another attempt', async () => {
  const request = vi.fn().mockResolvedValueOnce(new Response('', { status: 404 }))
    .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response('source'))
  vi.stubGlobal('fetch', request)
  const schedule = thumbnailQueue(async () => 'cover', 1, 1)
  const read = () => new Promise((resolve) => { schedule(original, resolve) })
  expect(await read()).toBeNull()
  expect(await read()).toBeNull()
  expect(schedule.peek(original)).toBeUndefined()
  expect(await read()).toEqual({ image: 'cover' })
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
