/** Verify the account-local HTTP contract and desktop attestation boundary. */
import { afterEach, expect, it, vi } from 'vitest'
import type { Material, MaterialId } from '../src/protocol.ts'
import { route } from '../src/protocol.ts'

const id = 'one' as MaterialId
const file = new File(['hello'], 'report #1.txt', { type: 'text/plain' })
const item: Material = {
  id, name: file.name, bytes: file.size, media: file.type, mode: 'reference',
  favorite: false, firstSource: 'manual', firstTime: 1, aliases: [], independent: false,
  origins: [], time: 1,
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('requests only the active authenticated catalogue and rejects HTTP errors', async () => {
  const rows = { rows: [item], view: 'grid' }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(rows))
    .mockResolvedValueOnce(Response.json({ id })).mockResolvedValueOnce(new Response(null, { status: 401 }))
  vi.stubGlobal('fetch', fetch)
  const { list, submit } = await import('../src/client/requests.ts')
  const signal = new AbortController().signal
  await expect(list(signal)).resolves.toEqual(rows)
  expect(fetch).toHaveBeenNthCalledWith(1, route, { signal })
  await expect(submit({ op: 'favorite', id })).resolves.toEqual({ id })
  expect(fetch).toHaveBeenNthCalledWith(2, route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'favorite', id }),
  })
  await expect(list(signal)).rejects.toMatchObject({ code: 'MATERIAL_REQUEST_FAILED', message: 'Library request failed (401)' })
})

it('attests native references, forwards replacement id, and rejects unlinked files', async () => {
  const grant = vi.fn(async () => 'attestation')
  const pathFor = vi.fn((value: File) => value === file ? '/data/report.txt' : '')
  vi.stubGlobal('__DSH_HOST_PATHS__', { grant, pathFor })
  const fetch = vi.fn(async () => Response.json({ id }))
  vi.stubGlobal('fetch', fetch)
  const requests = await import('../src/client/requests.ts')
  expect(requests.native).toBe(true)
  expect(requests.canLink(file)).toBe(true)
  const other = new File([], 'unknown.txt')
  expect(requests.canLink(other)).toBe(false)
  await expect(requests.grant(other)).resolves.toBeUndefined()
  await expect(requests.add(other, false)).rejects.toMatchObject({ code: 'MATERIAL_GRANT_UNAVAILABLE' })
  expect(grant).not.toHaveBeenCalled()
  await expect(requests.add(file, false, id)).resolves.toEqual({ id })
  expect(grant).toHaveBeenCalledWith(file)
  expect(fetch).toHaveBeenCalledExactlyOnceWith(route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'add', path: '/data/report.txt', proof: 'attestation', replace: id }),
  })
})

it('uploads independent bytes without attempting to relink, and reads named content', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ id }))
    .mockResolvedValueOnce(new Response('hello')).mockResolvedValueOnce(new Response('raw'))
  vi.stubGlobal('fetch', fetch)
  const requests = await import('../src/client/requests.ts')
  expect(requests.native).toBe(false)
  expect(requests.canLink(file)).toBe(false)
  await expect(requests.add(file, true, id)).rejects.toMatchObject({ code: 'MATERIAL_RELINK_REQUIRES_NATIVE_FILE' })
  await expect(requests.add(file, true)).resolves.toEqual({ id })
  expect(fetch).toHaveBeenNthCalledWith(1, route + '?upload=report%20%231.txt', {
    method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' },
  })
  const signal = new AbortController().signal
  const named = await requests.content(item, signal)
  expect(named.name).toBe(file.name)
  expect(named.type).toBe('text/plain')
  expect(await named.text()).toBe('hello')
  expect(fetch).toHaveBeenNthCalledWith(2, route + '?id=' + id, { signal })
  const raw = await requests.content({ ...item, media: '' })
  expect(raw.type).toBe('application/octet-stream')
  expect(await raw.text()).toBe('raw')
  expect(fetch).toHaveBeenNthCalledWith(3, route + '?id=' + id, {})
})

it('maps status codes and polls only the requested reference keys', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockResolvedValueOnce(Response.json({ state: 'ready', version: 'v1' }))
    .mockResolvedValueOnce(Response.json({ one: { state: 'missing' } }))
  vi.stubGlobal('fetch', fetch)
  const { inspect, inspectBatch } = await import('../src/client/requests.ts')
  const signal = new AbortController().signal
  const result = []
  for (let i = 0; i < 4; i++) result.push(await inspect(id, signal))
  expect(result).toEqual([{ state: 'missing' }, { state: 'denied' }, { state: 'error' }, { state: 'ready', version: 'v1' }])
  expect(fetch).toHaveBeenNthCalledWith(1, route, { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'item', id, action: 'check' }) })
  await expect(inspectBatch([id, 'two /' as MaterialId], signal)).resolves.toEqual({ one: { state: 'missing' } })
  expect(fetch).toHaveBeenNthCalledWith(5, route + '?check=one&check=two+%2F', { signal })
})

it('checks native references before reuse but attaches image or browser copy bytes', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ id }))
    .mockResolvedValueOnce(new Response('image')).mockResolvedValueOnce(new Response('copy'))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
  vi.stubGlobal('fetch', fetch)
  const { prepare } = await import('../src/client/requests.ts')
  await expect(prepare({ ...item, path: '/data/file.txt' })).resolves.toBe('/data/file.txt')
  expect(fetch).toHaveBeenNthCalledWith(1, route, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'item', id, action: 'check' }) })
  const image = await prepare({ ...item, path: '/data/image.png', media: 'image/png' })
  expect(image).toBeInstanceOf(File)
  expect(await (image as File).text()).toBe('image')
  const copy = await prepare({ ...item, mode: 'copy' })
  expect(await (copy as File).text()).toBe('copy')
  await expect(prepare({ ...item, path: '/data/denied.txt' })).rejects.toMatchObject({ code: 'MATERIAL_REQUEST_FAILED' })
})
