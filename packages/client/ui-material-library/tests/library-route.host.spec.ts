/** Account catalogue HTTP route owns its backing files and rejects unauthorized references. */
import { generateKeyPairSync, sign } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { afterEach, expect, it, vi } from 'vitest'
import { apply, type Config } from '../src/index.ts'
import type { Library } from '../src/protocol.ts'

type Mount = { fetch: (request: Request) => Promise<Response>; close: () => Promise<void> }
const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  vi.unstubAllEnvs()
})
async function mount(root: string): Promise<Mount> {
  const map = new Map<string, unknown>()
  const settings = new Map<string, unknown>()
  const effects: (() => unknown)[] = []
  let fetch: Mount['fetch'] | undefined
  const context = {
    storageDomain: { open: async ({ name }: { name: string }) => ({
      table: () => {
        const data = name === 'materials' ? map : settings
        return { get: (key: string) => data.get(key), put: async (key: string, value: unknown) => { data.set(key, value) },
          entries: () => data.entries() }
      }, close: async () => {},
    }) },
    effect: (init: () => unknown) => {
      const destroy = init()
      if (typeof destroy === 'function') effects.push(() => (destroy as () => unknown)())
    },
    logger: { warn: vi.fn() },
    sessionQuery: { filterSessions: async () => [] },
    sessions: { get: () => undefined },
    fs: {
      lstat: async (path: string) => { const info = await lstat(path); return { type: info.isFile() ? 'file' : 'directory', size: info.size } },
      resolve: async (path: string) => path,
      processPath: (path: string) => path,
      readBytes: async (path: string) => readFile(path),
    },
    desktopFiles: { hostDesktop: () => ({ available: true }), open: vi.fn() },
    connection: { fetch: { register: ({ fetch: handler }: { fetch: Mount['fetch'] }) => { fetch = handler } } },
    on: vi.fn(),
  } as unknown as Context
  const config: Config = { root, maxBytes: 64, checkIntervalMs: 1000, checkConcurrency: 2,
    thumbnailConcurrency: 1, thumbnailCacheSize: 4, maxArchiveBytes: 4096 }
  await apply(context, config)
  if (!fetch) throw new Error('Library route was not registered')
  const close = async () => { for (const destroy of effects.reverse()) await destroy() }
  cleanup.push(close)
  return { fetch, close }
}
const base = 'https://local.test/api/material-library'
function get(mounted: Mount, query = '') { return mounted.fetch(new Request(base + query)) }
function post(mounted: Mount, command: object) {
  return mounted.fetch(new Request(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(command) }))
}
function upload(mounted: Mount, name: string, content: string) {
  return mounted.fetch(new Request(base + '?upload=' + encodeURIComponent(name), {
    method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: content,
  }))
}
async function catalogue(mounted: Mount): Promise<Library> {
  return await (await get(mounted)).json() as Library
}
async function target() {
  const root = await mkdtemp(join(tmpdir(), 'material-route-test-'))
  cleanup.push(async () => { await rm(root, { recursive: true, force: true }) })
  return root
}
it('stores independent upload bytes within one account and never resolves another account’s key', async () => {
  const root = await target()
  const a = await mount(join(root, 'a'))
  const b = await mount(join(root, 'b'))
  expect((await upload(a, '../escape.txt', 'secret')).status).toBe(400)
  expect((await upload(a, 'large.txt', 'x'.repeat(65))).status).toBe(413)
  const response = await upload(a, 'report.txt', 'hello')
  expect(response.status).toBe(200)
  const { id } = await response.json() as { id: string }
  expect((await catalogue(a)).rows).toMatchObject([{ id, name: 'report.txt', mode: 'copy' }])
  expect((await catalogue(b)).rows).toEqual([])
  expect((await get(b, '?id=' + id)).status).toBe(404)
  expect((await post(b, { op: 'item', action: 'favorite', id })).status).toBe(404)
  const data = await get(a, '?id=' + id)
  expect(await data.text()).toBe('hello')
  expect(data.headers.get('x-content-type-options')).toBe('nosniff')
  expect(data.headers.get('cache-control')).toBe('no-store')
  expect((await get(a, '?id=' + id + '&pdf')).status).toBe(415)
  await post(a, { op: 'view', view: 'grid' })
  expect((await catalogue(a)).view).toBe('grid')
  expect((await catalogue(b)).view).toBe('list')
  await post(a, { op: 'item', action: 'favorite', id })
  expect((await catalogue(a)).rows[0]?.favorite).toBe(true)
  await post(a, { op: 'item', action: 'copy', id })
  const rows = (await catalogue(a)).rows
  expect(rows).toHaveLength(2)
  const duplicate = rows.find(row => row.id !== id)!
  expect(duplicate.independent).toBe(true)
  const removed = await post(a, { op: 'remove', ids: [id] })
  expect(await removed.json()).toEqual({ failed: [], reversible: 0 })
  expect(await (await get(a, '?id=' + duplicate.id)).text()).toBe('hello')
  await post(a, { op: 'remove', ids: [duplicate.id] })
  expect((await get(a, '?id=' + duplicate.id)).status).toBe(404)
})

it('requires a signed native file grant, checks current availability and restores only the same account’s reversible removal', async () => {
  const root = await target()
  const path = join(root, 'original.txt')
  await writeFile(path, 'source')
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  vi.stubEnv('DSH_MATERIAL_PUBLIC_KEY', publicKey.export({ type: 'spki', format: 'pem' }).toString())
  const a = await mount(join(root, 'a'))
  const b = await mount(join(root, 'b'))
  expect((await post(a, { op: 'add', path, proof: 'invalid' })).status).toBe(403)
  const proof = sign(null, Buffer.from(path), privateKey).toString('base64')
  const { id } = await (await post(a, { op: 'add', path, proof })).json() as { id: string }
  expect((await catalogue(a)).rows).toMatchObject([{ id, path, mode: 'reference' }])
  const status = await post(a, { op: 'item', action: 'check', id })
  expect(await status.json()).toMatchObject({ state: 'ready', bytes: 6 })
  expect(await (await get(a, '?check=' + id)).json()).toMatchObject({ [id]: { state: 'ready' } })
  const data = await get(a, '?id=' + id + '&preview')
  expect(data.headers.get('x-material-version')).toBeTruthy()
  expect(await data.text()).toBe('source')
  const { undo } = await (await post(a, { op: 'remove', ids: [id] })).json() as { undo: string }
  expect((await catalogue(a)).rows).toEqual([])
  expect((await post(b, { op: 'restore', token: undo })).status).toBe(404)
  expect((await post(a, { op: 'undoState', token: undo, state: 'pause' })).status).toBe(200)
  expect((await post(a, { op: 'undoState', token: undo, state: 'resume' })).status).toBe(200)
  expect(await (await post(a, { op: 'restore', token: undo })).json()).toEqual({ failed: [] })
  expect(await (await get(a, '?id=' + id)).text()).toBe('source')
  expect((await post(a, { op: 'restore', token: undo })).status).toBe(404)
  await rm(path)
  expect((await post(a, { op: 'item', action: 'check', id })).status).toBe(404)
})

it('refuses even signed reference grants into the private account storage tree', async () => {
  const root = await target()
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  vi.stubEnv('DSH_MATERIAL_PUBLIC_KEY', publicKey.export({ type: 'spki', format: 'pem' }).toString())
  const a = await mount(join(root, 'users', 'a', 'materials'))
  const foreign = join(root, 'users', 'b', 'materials', 'private.txt')
  await mkdir(join(root, 'users', 'b', 'materials'), { recursive: true })
  await writeFile(foreign, 'account-b-data')
  const proof = sign(null, Buffer.from(foreign), privateKey).toString('base64')
  expect((await post(a, { op: 'add', path: foreign, proof })).status).toBe(404)
  expect((await catalogue(a)).rows).toEqual([])
  expect((await get(a, '?check=invalid')).status).toBe(400)
  expect((await post(a, { op: 'unknown' })).status).toBe(400)
  expect((await a.fetch(new Request(base, { method: 'POST', body: 'not-json' }))).status).toBe(400)
  expect((await a.fetch(new Request(base + '?upload=report.txt', { method: 'POST', body: 'not-binary' }))).status).toBe(400)
})
