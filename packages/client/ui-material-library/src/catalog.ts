/** Per-account catalogue. Session history supplies file identities, never path-like prose. */
import { createHash } from 'node:crypto'
import { basename, isAbsolute, normalize } from 'node:path'
import { z } from 'zod'
import { defineDomain, type DomainTableSpec, type KvTable } from '@deepseek-ai/dsh-storage-domain'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment'
import type { SessionEvent, SessionHeader, SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import type { Material, MaterialId, Origin } from './protocol.ts'

const attachmentId = z.string().regex(/^sha256:[a-f0-9]{64}$/).transform(value => value as AttachmentId)
const bytes = z.number().int().nonnegative()
const name = z.string().min(1)
const file = z.object({ attachmentId, bytes, name })
const image = z.object({
  attachmentId, bytes, name: name.optional(), width: bytes, height: bytes,
  mediaType: z.enum(['image/png', 'image/webp', 'image/jpeg', 'image/gif']),
})
const location = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('reference'), path: z.string().refine(isAbsolute) }),
  z.object({ kind: z.literal('copy'), object: z.string().regex(/^[a-f0-9]{64}$/), instance: z.uuid().optional() }),
  z.object({ kind: z.literal('file'), file }),
  z.object({ kind: z.literal('image'), image }),
])
const origin = z.object({
  session: name.transform(value => value as SessionId), cwd: z.string(),
  source: z.enum(['submitted', 'delivered']), time: bytes, seq: bytes.optional(),
})
const saved = z.object({
  name, bytes, media: z.string(), location, favorite: z.boolean(), manual: z.boolean(),
  cutoff: bytes.optional(), firstSource: z.enum(['manual', 'submitted', 'delivered']).optional(),
  firstTime: bytes.optional(), aliases: z.array(name).optional(),
  time: bytes, origins: z.array(origin), removed: z.literal(false),
})

/** Persisted catalogue metadata. */
export type Entry = z.infer<typeof saved>
/** Removal retains only a time cutoff, so replay cannot reintroduce a private path or name. */
export type RecordValue = Entry | { removed: true; time: number }
const record = z.discriminatedUnion('removed', [saved, z.object({ removed: z.literal(true), time: bytes })])
/** A new file before it joins its other origins. */
export type Candidate = Pick<Entry, 'name' | 'bytes' | 'media' | 'location'>

const items: DomainTableSpec<MaterialId, RecordValue> = { valueSchema: record }

/** User-scoped storage follows the product's storage backend. */
export const spec = defineDomain({
  name: 'materials', version: 1, layout: 'per-record',
  tables: { items },
})

/**
 * Compute the content or path identity independently of a display name.
 * @param location - file backing.
 * @returns stable per-table key.
 */
export function identity(location: Entry['location']): MaterialId {
  let key: string
  switch (location.kind) {
    case 'reference': {
      const path = normalize(location.path)
      key = 'path:' + (process.platform === 'win32' ? path.toLowerCase() : path)
      break
    }
    case 'copy': key = location.instance ? 'snapshot:' + location.instance : 'bytes:sha256:' + location.object; break
    case 'file': key = 'bytes:' + location.file.attachmentId; break
    case 'image': key = 'bytes:' + location.image.attachmentId; break
  }
  return createHash('sha256').update(key).digest('hex') as MaterialId
}

/**
 * Return only confirmed human attachments and explicitly published results.
 * @param header - owner of the event.
 * @param event - committed event.
 * @returns source file candidates and their exact Session position.
 */
export function collect(header: SessionHeader, event: SessionEvent): [Candidate, Origin][] {
  if (header.origin === 'subagent') return []
  const common = { session: header.id, cwd: header.cwd ?? '', time: event.time, seq: event.seq }
  if (event.type === 'deliverables/presented') {
    return event.data.files.filter(f => isAbsolute(f.path)).map(({ path }) => [
      { location: { kind: 'reference', path }, bytes: 0, name: basename(path), media: '' },
      { ...common, source: 'delivered' },
    ])
  }
  if (event.type !== 'user/message' || event.surfaceOp !== 'append' || event.data.source.kind !== 'user') return []
  const result: [Candidate, Origin][] = []
  const source: Origin = { ...common, source: 'submitted' }
  for (const block of event.data.content) {
    if (block.type === 'image') {
      const ref = block.attachment
      result.push([{
        location: { kind: 'image', image: ref }, name: ref.name ?? `image-${ref.attachmentId.slice(7, 15)}.${ref.mediaType.slice(6)}`,
        media: ref.mediaType, bytes: ref.bytes,
      }, source])
    } else if (block.type === 'file') {
      const ref = block.attachment
      result.push([{ location: { kind: 'file', file: ref }, name: ref.name, media: '', bytes: ref.bytes }, source])
    }
  }
  return result
}

/**
 * Recover the initial source and date without changing the saved record.
 * @param entry - current or legacy catalogue record.
 * @returns immutable intake facts, reconstructed from the earliest surviving evidence for legacy rows.
 */
export function intake(entry: Entry): Pick<Material, 'firstSource' | 'firstTime'> {
  const oldest = entry.origins.at(-1)
  return {
    firstSource: entry.firstSource ?? (entry.manual ? 'manual' as const : oldest?.source ?? 'manual' as const),
    firstTime: entry.firstTime ?? Math.min(entry.time, oldest?.time ?? entry.time),
  }
}

/**
 * Merge repeat submissions without losing user choices. Removed items stay hidden on replay.
 * @param table - current account catalogue.
 * @param candidate - validated backing and display metadata.
 * @param source - absent for explicit imports.
 * @param previous - item being relinked to the newly chosen original.
 * @returns retained entry key.
 */
export async function register(
  table: Pick<KvTable<MaterialId, RecordValue>, 'get' | 'put'>, candidate: Candidate, source?: Origin, previous?: Entry,
): Promise<MaterialId> {
  const id = identity(candidate.location)
  const current = table.get(id)
  const old = current?.removed ? undefined : current
  const cutoff = current?.removed ? current.time : previous?.cutoff ?? old?.cutoff
  if (source && cutoff !== undefined && source.time <= cutoff) return id
  const prior = previous ?? old
  const origins = [...old?.origins ?? []]
  let changed = !old || !source || Boolean(previous)
  for (const item of [...previous?.origins ?? [], ...(source ? [source] : [])]) {
    const index = origins.findIndex(x => x.session === item.session && x.source === item.source)
    if (index < 0) origins.push(item)
    else if ((origins[index]?.time ?? 0) < item.time) origins[index] = item
    else continue
    changed = true
  }
  origins.sort((a, b) => b.time - a.time)
  const time = Math.max(old?.time ?? 0, source?.time ?? previous?.time ?? Date.now())
  const first = prior ? intake(prior) : { firstTime: time, firstSource: source?.source ?? 'manual' as const }
  if (source && source.time < first.firstTime) {
    first.firstTime = source.time
    first.firstSource = source.source
    changed = true
  }
  const data = old && source ? old : candidate
  const aliases = new Set([...(old?.aliases ?? []), ...(previous?.aliases ?? []), candidate.name])
  if (previous) aliases.add(previous.name)
  if (old) aliases.add(old.name)
  aliases.delete(data.name)
  if (!changed && aliases.size === (old?.aliases?.length ?? 0) && old?.firstSource) return id
  await table.put(id, {
    name: data.name, bytes: data.bytes, media: data.media, location: data.location, cutoff, ...first, aliases: [...aliases],
    origins, time, removed: false, favorite: Boolean(old?.favorite || previous?.favorite),
    manual: first.firstSource === 'manual',
  })
  return id
}

/**
 * Keep attachment addresses private to the Host.
 * @param id - item key.
 * @param entry - stored item.
 * @returns public row metadata.
 */
export function row(id: MaterialId, entry: Entry): Material {
  const { location, removed: _removed, cutoff: _cutoff, manual: _manual, ...rest } = entry
  const info = { ...rest, ...intake(entry), aliases: entry.aliases ?? [],
    independent: location.kind === 'copy' && Boolean(location.instance) }
  if (location.kind === 'reference') return { ...info, id, mode: 'reference', path: location.path }
  return { ...info, id, mode: location.kind === 'copy' ? 'copy' : 'attachment' }
}
