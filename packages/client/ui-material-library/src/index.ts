/** Account library for local references, attachment objects and retained snapshots. */
import { MaterialError } from './error.ts'
import type { OfficeSourceKey } from '@deepseek-ai/dsh-office-kit'
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-session-store'
import type {} from '@deepseek-ai/dsh-api-workspace-files'
import type {} from '@deepseek-ai/dsh-fs'
import { importLocalAttachment } from '@deepseek-ai/dsh-attachment-local/migration'
import type { SessionHeader, SessionId, SessionEvent } from '@deepseek-ai/dsh-session'
import { createHash, randomUUID, verify } from 'node:crypto'
import { mkdir, readFile, writeFile, stat, unlink } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve as absolute } from 'node:path'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { defineDomain, type DomainTableSpec } from '@deepseek-ai/dsh-storage-domain'
import { register, spec, collect, row, identity, intake, type Entry, type Candidate } from './catalog.ts'
import { advanceUndo, checkBatch, undoLimitMs, undoMs, route, type Library, type MaterialId, type FileStatus, type UndoClock } from './protocol.ts'

/** Local storage and transfer limits. */
export interface Config {
  /** Absolute directory for the current account's stored copies. */
  root: string
  /** Maximum bytes in one upload, read or converted PDF. */
  maxBytes: number
  /** Optional previous attachment directory for migrating records from this account's history. */
  legacyAttachments?: string
  /** Milliseconds between checks of the original file during preview. */
  checkIntervalMs: number
  /** Maximum concurrent file checks in a status request. */
  checkConcurrency: number
  /** Maximum concurrent thumbnail renders per library client. */
  thumbnailConcurrency: number
  /** Maximum number of thumbnail entries retained per library client. */
  thumbnailCacheSize: number
  /** Byte limit for the selected files and the resulting ZIP including headers. */
  maxArchiveBytes: number
}

/** The overlay supplies an account-private absolute directory. */
export const Config: Schema<Config> = Schema.object({
  root: Schema.string().required(),
  legacyAttachments: Schema.string(),
  checkConcurrency: Schema.number().min(1).max(checkBatch).step(1).default(4),
  thumbnailConcurrency: Schema.number().min(1).step(1).default(2),
  thumbnailCacheSize: Schema.number().min(1).step(1).default(96),
  maxArchiveBytes: Schema.number().min(1).max(0x7fffffff).step(1).default(256 * 1024 * 1024),
  checkIntervalMs: Schema.number().min(500).step(1).default(4000),
  maxBytes: Schema.number().min(1).step(1).default(64 * 1024 * 1024),
})

/** Services scoped to the signed-in Host. */
export const inject = ['connection', 'sessionQuery', 'storageDomain', 'fs', 'attachments', 'desktopFiles', 'sessions', 'officeKit']

const id = z.string().regex(/^[a-f0-9]{64}$/).transform(value => value as MaterialId)
const view = z.enum(['grid', 'list'])
const display: DomainTableSpec<'view', Library['view']> = { valueSchema: view }
const preferences = defineDomain({
  name: 'material_preferences', version: 1, layout: 'per-record',
  tables: { display },
})
const requestSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), path: z.string().refine(isAbsolute), proof: z.string(), replace: id.optional(),
    session: z.string().min(1).transform(value => value as SessionId).optional() }),
  z.object({ op: z.literal('item'), id, action: z.enum(['favorite', 'remove', 'copy', 'open', 'reveal', 'check']) }),
  z.object({ op: z.literal('remove'), ids: z.array(id).min(1) }),
  z.object({ op: z.literal('restore'), token: z.uuid() }),
  z.object({ op: z.literal('undoState'), token: z.uuid(), state: z.enum(['pause', 'resume', 'dismiss']) }),
  z.object({ op: z.literal('reuse'), id, session: z.string().min(1).transform(value => value as SessionId) }),
  z.object({ op: z.literal('view'), view }),
  z.object({ op: z.literal('refresh') }),
])

function inside(root: string, path: string): boolean {
  const suffix = relative(root, path)
  return !isAbsolute(suffix) && !suffix.startsWith('..')
}

function mediaOf(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const formats: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' }
  if (!Object.hasOwn(formats, ext)) return ''
  return formats[ext] ?? ''
}

/**
 * Mount the authenticated catalogue and replay committed sources in the background.
 * @param ctx - product Host context.
 * @param config - account directory and byte limit.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  if (!isAbsolute(config.root)) throw new MaterialError('Material root must be absolute', 'MATERIAL_INVALID_CONFIGURATION')
  const display = await ctx.storageDomain.open(preferences)
  ctx.effect(() => () => display.close())
  const settings = display.table('display')
  const thumbnailScope = randomUUID() as Library['thumbnailScope']
  const domain = await ctx.storageDomain.open(spec)
  const table = domain.table('items')
  const objects = join(config.root, 'objects')
  const localAttachments = absolute(config.root, '../attachments/v1')
  const legacy = config.legacyAttachments
  const privateUsers = absolute(config.root, '../..')
  const privatePath = (value: string) => inside(config.root, value)
    || (legacy !== undefined && inside(legacy, value))
    || (basename(privateUsers) === 'users' && inside(privateUsers, value))
  const publicKey = process.env.DSH_MATERIAL_PUBLIC_KEY
  const controller = new AbortController()
  const { signal } = controller
  let tail = Promise.resolve()
  let indexing = false
  let failed = false
  let replay: Promise<void> | undefined
  const report = (error: unknown) => {
    if (signal.aborted) return
    failed = true
    ctx.logger.warn('Material indexing incomplete', error)
  }
  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const task = tail.then(() => {
      signal.throwIfAborted()
      return run()
    })
    tail = task.then(() => undefined, () => undefined)
    return task
  }

  async function resolve(path: string) {
    if (!isAbsolute(path) || privatePath(path)) return
    const info = await ctx.fs.lstat(path, {}, signal)
    if (info?.type !== 'file') return
    const target = await ctx.fs.resolve(path, { signal })
    if (privatePath(ctx.fs.processPath(target))) return
    return { target, bytes: info.size ?? 0 }
  }

  async function observe(path: string): Promise<FileStatus> {
    try {
      const file = await resolve(path)
      if (!file) return { state: 'missing' }
      const current = await stat(ctx.fs.processPath(file.target), { bigint: true })
      const version = createHash('sha256').update([current.ino, current.mtimeNs, current.ctimeNs, current.size].join('/')).digest('hex')
      return { state: 'ready', version, bytes: Number(current.size), modified: Number(current.mtimeMs) }
    } catch (error) {
      signal.throwIfAborted()
      const code = error instanceof Error && 'code' in error ? error.code : undefined
      if (code === 'EACCES' || code === 'EPERM' || code === 'FS_PERMISSION_DENIED') return { state: 'denied' }
      if (code === 'ENOENT' || code === 'FS_NOT_FOUND') return { state: 'missing' }
      return { state: 'error' }
    }
  }

  async function read(entry: Entry, limit = config.maxBytes, lifetime = signal): Promise<Uint8Array | undefined> {
    const loc = entry.location
    if (loc.kind === 'reference') {
      const file = await resolve(loc.path)
      if (!file) return
      return ctx.fs.readBytes(file.target, lifetime, limit)
    }
    if (entry.bytes > limit) return
    if (loc.kind === 'copy') {
      const path = join(objects, loc.object)
      if ((await stat(path)).size !== entry.bytes) return
      const data = await readFile(path, { signal: lifetime })
      if (createHash('sha256').update(data).digest('hex') !== loc.object) return
      return data
    }
    if (loc.kind === 'image') return (await ctx.attachments.readImage({ ...loc.image, name: entry.name }, lifetime)).data
    const parts = []
    for await (const chunk of ctx.attachments.readFileStream(loc.file, lifetime)) parts.push(chunk)
    return Buffer.concat(parts)
  }

  async function save(name: string, data: Uint8Array): Promise<Candidate> {
    const object = createHash('sha256').update(data).digest('hex')
    await mkdir(objects, { recursive: true, mode: 0o700 })
    const path = join(objects, object)
    try {
      await writeFile(path, data, { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
      if ((await stat(path)).size !== data.length || !(await readFile(path, { signal })).equals(data)) throw error
    }
    return { name, bytes: data.length, media: mediaOf(name), location: { kind: 'copy', object } }
  }

  async function ingest(items: ReturnType<typeof collect>) {
    for (const [candidate, source] of items) {
      signal.throwIfAborted()
      try {
        const backing = candidate.location
        if ((backing.kind === 'file' || backing.kind === 'image') && !table.get(identity(backing))) {
          const digest = (backing.kind === 'file' ? backing.file : backing.image).attachmentId.slice(7)
          for (const [, saved] of table.entries()) {
            if (saved.removed || saved.location.kind !== 'copy' || !saved.location.instance) continue
            if (saved.location.object === digest && saved.name === candidate.name && (saved.firstTime ?? saved.time) <= source.time) {
              candidate.location = saved.location
              break
            }
          }
        }
        const current = table.get(identity(candidate.location))
        if (current?.removed && current.time >= source.time) continue
        if (current && !current.removed && current.firstTime !== undefined && current.firstTime <= source.time
          && current.name === candidate.name && current.origins.some(o =>
          o.session === source.session && o.source === source.source && o.time >= source.time)) continue
        const loc = candidate.location
        if (loc.kind === 'reference') {
          if (privatePath(loc.path)) continue
          const file = await resolve(loc.path)
          if (file) {
            candidate.bytes = file.bytes
            candidate.media = mediaOf(candidate.name)
            if (inside(tmpdir(), loc.path) && !(source.cwd && inside(source.cwd, loc.path))) {
              const data = await ctx.fs.readBytes(file.target, signal, config.maxBytes)
              const object = createHash('sha256').update(data).digest('hex')
              const existing = table.get(identity({ kind: 'copy', object }))
              if (!existing?.removed || existing.time < source.time) {
                const copy = await save(candidate.name, data)
                await register(table, copy, source)
              }
              await table.put(identity(loc), { removed: true, time: source.time })
              continue
            }
          }
        }
        if (loc.kind === 'file') candidate.media = mediaOf(candidate.name)
        await register(table, candidate, source)
      } catch (error) { report(error) }
    }
  }

  async function migrate(location: Entry['location']) {
    if (!legacy) return
    if (location.kind === 'image' || location.kind === 'file') {
      const ref = location.kind === 'file' ? location.file : { ...location.image, name: location.image.name ?? 'image' }
      try {
        await importLocalAttachment(legacy, localAttachments, ref, signal)
      } catch (error) { report(error) }
    }
  }

  function backfill() {
    if (indexing) return
    indexing = true
    failed = false
    replay = (async () => {
      const records = await ctx.sessionQuery.filterSessions([], signal)
      const available = new Set(records.map(r => r.header.id))
      if (legacy) {
        for (const [, entry] of table.entries()) {
          signal.throwIfAborted()
          if (!entry.removed) await migrate(entry.location)
        }
      }
      await enqueue(async () => {
        for (const [key, entry] of table.entries()) {
          if (entry.removed) continue
          const origins = entry.origins.filter(o => available.has(o.session) || ctx.sessions.get(o.session))
          if (origins.length !== entry.origins.length) await table.put(key, { ...entry, ...intake(entry), origins })
        }
      })
      for (const { header } of records) {
        signal.throwIfAborted()
        if (!legacy && header.origin === 'subagent') continue
        try {
          const log = await ctx.sessionQuery.readSession(header.id)
          if (legacy) {
            for (const event of log.events) {
              if (event.type !== 'user/message') continue
              for (const block of event.data.content) {
                if (block.type === 'file') await migrate({ kind: 'file', file: block.attachment })
                if (block.type === 'image') await migrate({ kind: 'image', image: block.attachment })
              }
            }
          }
          if (header.origin === 'subagent') continue
          const items = log.events.slice(log.inheritedEventCount).flatMap(event => collect(header, event))
          if (items.length) await enqueue(() => ingest(items))
        } catch (error) { report(error) }
      }
    })().catch(report).finally(() => { indexing = false })
  }

  type Records = Map<MaterialId, { entry: Entry; time: number }>
  const undo = new Map<string, { records: Records; clock: UndoClock; timer: ReturnType<typeof setTimeout> }>()

  function retain(token: string, records: Records, clock: UndoClock) {
    const timer = setTimeout(() => undo.delete(token), clock.paused ? clock.limit : clock.left)
    undo.set(token, { records, timer, clock })
  }

  async function remove(ids: MaterialId[]) {
    const failed: MaterialId[] = []
    const shared = new Map<string, number>()
    for (const [, record] of table.entries()) {
      if (record.removed || record.location.kind !== 'copy') continue
      const object = record.location.object
      shared.set(object, (shared.get(object) ?? 0) + 1)
    }
    const records: Records = new Map()
    for (const key of new Set(ids)) {
      signal.throwIfAborted()
      const entry = table.get(key)
      if (!entry || entry.removed) { failed.push(key); continue }
      const loc = entry.location
      try {
        if (loc.kind === 'copy' && shared.get(loc.object) === 1) {
          await unlink(join(objects, loc.object)).catch((error: unknown) => {
            if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
          })
        }
        const time = Date.now()
        await table.put(key, { removed: true, time })
        if (loc.kind === 'copy') shared.set(loc.object, (shared.get(loc.object) ?? 1) - 1)
        else records.set(key, { entry, time })
      } catch (error) {
        ctx.logger.warn('Material removal failed', error)
        failed.push(key)
      }
    }
    if (!records.size) return { failed, reversible: 0 }
    const token = randomUUID()
    const clock = { at: Date.now(), left: undoMs, limit: undoLimitMs, paused: false }
    retain(token, records, clock)
    return { failed, reversible: records.size, undo: token, clock }
  }

  async function mutation(request: Request): Promise<Response> {
    const bad = () => new Response(null, { status: 400 })
    const missing = () => new Response(null, { status: 404 })
    const done = (key?: MaterialId) => Response.json({ id: key })
    const url = new URL(request.url)
    if (url.searchParams.has('upload')) {
      if (request.headers.get('content-type') !== 'application/octet-stream') return bad()
      const name = url.searchParams.get('upload')
      if (!name || name === '.' || name === '..' || basename(name) !== name || /[\\/:\x00-\x1f]/u.test(name)) return bad()
      const data = new Uint8Array(await request.arrayBuffer())
      if (data.length > config.maxBytes) return new Response(null, { status: 413 })
      return done(await register(table, await save(name, data)))
    }
    if (!request.headers.get('content-type')?.startsWith('application/json')) return bad()
    const parsed = requestSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return bad()
    const input = parsed.data
    if (input.op === 'remove') return Response.json(await remove(input.ids))
    if (input.op === 'restore' || input.op === 'undoState') {
      const batch = undo.get(input.token)
      if (!batch) return missing()
      undo.delete(input.token)
      clearTimeout(batch.timer)
      const clock = advanceUndo(batch.clock, Date.now(), input.op === 'undoState' && input.state === 'pause')
      if (!clock.left) return missing()
      if (input.op === 'undoState') {
        if (input.state !== 'dismiss') retain(input.token, batch.records, clock)
        return Response.json(clock)
      }
      const failed: MaterialId[] = []
      for (const [key, { entry, time }] of batch.records) {
        const current = table.get(key)
        if (!current?.removed || current.time !== time) { failed.push(key); continue }
        try { await table.put(key, entry) } catch (error) {
          ctx.logger.warn('Material restoration failed', error)
          failed.push(key)
        }
      }
      return Response.json({ failed })
    }
    if (input.op === 'view') {
      await settings.put('view', input.view)
      return done()
    }
    if (input.op === 'refresh') {
      backfill()
      return done()
    }
    if (input.op === 'add') {
      if (!publicKey || !verify(null, Buffer.from(input.path), publicKey, Buffer.from(input.proof, 'base64'))) {
        return new Response(null, { status: 403 })
      }
      if (input.replace && input.session) return bad()
      const existing = input.replace && table.get(input.replace)
      const old = existing?.removed ? undefined : existing
      if (input.replace && (!old || old.location.kind !== 'reference')) return missing()
      const file = await resolve(input.path)
      if (!file) return missing()
      const session = input.session && ctx.sessions.get(input.session)
      if (input.session && (!session || session.header.origin === 'subagent')) return missing()
      const key = await register(table, {
        name: basename(input.path), bytes: file.bytes, media: mediaOf(input.path), location: { kind: 'reference', path: input.path },
      }, session ? { session: session.id, cwd: session.header.cwd ?? '', time: Date.now(), source: 'submitted' } : undefined, old)
      if (old && input.replace && key !== input.replace) await table.put(input.replace, { removed: true, time: Date.now() })
      return done(key)
    }
    const entry = table.get(input.id)
    if (!entry || entry.removed) return missing()
    const loc = entry.location
    if (input.op === 'reuse') {
      const session = ctx.sessions.get(input.session)
      if (!session || session.header.origin === 'subagent') return missing()
      await register(table, entry, { session: session.id, cwd: session.header.cwd ?? '', source: 'submitted', time: Date.now() })
      return done(input.id)
    }
    switch (input.action) {
      case 'favorite':
        await table.put(input.id, { ...entry, favorite: !entry.favorite })
        break
      case 'remove': {
        const result = await remove([input.id])
        if (result.failed.length) return new Response(null, { status: 500 })
        return Response.json({ id: input.id, ...result })
      }
      case 'copy': {
        const data = await read(entry)
        if (!data) return missing()
        const copy = await save(entry.name, data)
        if (copy.location.kind !== 'copy') return bad()
        copy.location.instance = randomUUID()
        return done(await register(table, copy))
      }
      case 'check':
      case 'open':
      case 'reveal': {
        if (loc.kind !== 'reference') return bad()
        if (input.action === 'check') {
          const status = await observe(loc.path)
          if (status.state === 'missing') return missing()
          if (status.state !== 'ready') return new Response(null, { status: status.state === 'denied' ? 403 : 503 })
          return Response.json(status)
        }
        const file = await resolve(loc.path)
        if (!file) return missing()
        await ctx.desktopFiles.open(input.action === 'open' ? { path: loc.path } : { path: loc.path, action: 'reveal' }, signal)
        break
      }
    }
    return done(input.id)
  }

  async function handle(request: Request) {
    if (request.method === 'POST') return enqueue(() => mutation(request))
    const query = new URL(request.url).searchParams
    if (query.has('check')) {
      const ids = z.array(id).min(1).max(checkBatch).safeParse(query.getAll('check'))
      if (!ids.success) return new Response(null, { status: 400 })
      const pending = new Set(ids.data)
      const statuses: Record<string, FileStatus> = {}
      const worker = async () => {
        for (const key of pending) {
          request.signal.throwIfAborted()
          pending.delete(key)
          const entry = table.get(key)
          if (!entry || entry.removed || entry.location.kind !== 'reference') continue
          statuses[key] = await observe(entry.location.path)
        }
      }
      await Promise.all(Array.from({ length: Math.min(config.checkConcurrency, pending.size) }, worker))
      return Response.json(statuses, { headers: { 'cache-control': 'no-store' } })
    }
    const raw = query.get('id')
    if (raw === null) {
      await tail
      const rows = [...table.entries()].flatMap(([key, e]) => e.removed ? [] : [row(key, e)])
      rows.sort((a, b) => b.time - a.time)
      return Response.json({
        rows, indexing, failed, view: settings.get('view') ?? 'list',
        thumbnailScope, thumbnailConcurrency: config.thumbnailConcurrency, thumbnailCacheSize: config.thumbnailCacheSize,
        maxArchiveBytes: config.maxArchiveBytes, checkIntervalMs: config.checkIntervalMs, desktop: ctx.desktopFiles.hostDesktop().available,
      } satisfies Library, { headers: { 'cache-control': 'no-store' } })
    }
    const key = id.safeParse(raw)
    const entry = key.success ? table.get(key.data) : undefined
    if (!entry || entry.removed) return new Response(null, { status: 404 })
    const extension = entry.name.split('.').pop()?.toLowerCase()
    const lifetime = AbortSignal.any([signal, request.signal])
    const versionTag = entry.location.kind === 'reference' && query.has('preview')
      ? (await observe(entry.location.path)).version : undefined
    let data: Uint8Array | undefined
    if (new URL(request.url).searchParams.has('pdf')) {
      if (extension !== 'doc' && extension !== 'docx' && extension !== 'ppt' && extension !== 'pptx') {
        return new Response(null, { status: 415 })
      }
      // References can change between requests, including edits that preserve the byte length.
      const version = entry.location.kind === 'reference' ? randomUUID() : String(entry.time)
      const result = await ctx.officeKit.convert({
        extension, priority: new URL(request.url).searchParams.has('thumbnail') ? 'background' : 'foreground',
        source: {
          key: JSON.stringify([config.root, raw]) as OfficeSourceKey, version,
          ...(entry.location.kind === 'reference' ? {} : { bytes: entry.bytes }),
          read: async (upstream, maxBytes) => {
            const bytes = await read(entry, Math.min(config.maxBytes, maxBytes), AbortSignal.any([signal, upstream]))
            if (!bytes) throw new MaterialError('Office source unavailable', 'MATERIAL_SOURCE_UNAVAILABLE')
            return { bytes, version }
          },
        },
      }, lifetime)
      if (result.pdf.byteLength > config.maxBytes) return new Response(null, { status: 413 })
      data = result.pdf
    } else {
      data = await read(entry, config.maxBytes, lifetime)
    }
    if (!data) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(data), { headers: {
      ...(versionTag ? { 'x-material-version': versionTag } : {}),
      'content-type': 'application/octet-stream', 'content-disposition': 'attachment',
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    } })
  }

  ctx.effect(() => async () => {
    controller.abort()
    await Promise.allSettled([tail, replay])
    for (const batch of undo.values()) clearTimeout(batch.timer)
    undo.clear()
    await domain.close()
  })
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/' + route, methods: ['GET', 'POST'], requestBody: 'buffered',
    fetch: request => handle(request).catch((error: unknown) => {
      if (!signal.aborted) ctx.logger.warn('Material operation failed', error)
      return new Response(null, { status: 500 })
    }),
  }))
  ctx.on('session/event', (session: { header: SessionHeader }, event: SessionEvent) => {
    const items = collect(session.header, event)
    if (items.length) void enqueue(() => ingest(items)).catch(report)
  })
  backfill()
}
