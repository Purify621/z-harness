/** Only file-bearing human inputs and explicit deliveries belong in the catalogue. */
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { SESSION_FORMAT_VERSION, SessionSeq, type SessionId, type SessionHeader, type SessionEvent } from '@deepseek-ai/dsh-session'
import { collect, identity, register, row, spec, type RecordValue, type Candidate } from '../src/catalog.ts'
import type { MaterialId } from '../src/protocol.ts'

const header: SessionHeader = {
  id: 'sales' as SessionId, version: SESSION_FORMAT_VERSION, isSeeded: false,
  createdAt: 1, cwd: resolve('.'), delegationDepth: 0,
}
const path = resolve('sales.xlsx')
const attachmentId = ('sha256:' + 'a'.repeat(64)) as import('@deepseek-ai/dsh-attachment').AttachmentId
const attachment = { attachmentId, name: 'sample.csv', bytes: 1024 }
const user: SessionEvent<'user/message'> = {
  type: 'user/message', surfaceOp: 'append', time: 1, seq: SessionSeq(0),
  data: { id: 'test' as SessionEvent<'user/message'>['data']['id'], role: 'user', source: { kind: 'user' }, content: [
    { type: 'text', text: '@secret.txt' }, { type: 'file', attachment },
    { type: 'image', attachment: { ...attachment, name: 'sample.png', mediaType: 'image/png', width: 4, height: 8 } },
  ] },
}

it('indexes successful deliveries and ignores intermediate work and child sessions', () => {
  const event = {
    type: 'deliverables/presented', time: 2, seq: SessionSeq(1),
    data: { files: [{ path }, { path: 'relative.txt' }], turn: 1, callId: 'test' },
  } as SessionEvent<'deliverables/presented'>
  expect(collect(header, event)).toMatchObject([[{ name: 'sales.xlsx' }, { session: header.id, source: 'delivered' }]])
  expect(collect({ ...header, origin: 'subagent' }, event)).toEqual([])
  expect(collect(header, { type: 'turn/start', data: { turn: 1 }, seq: SessionSeq(2), time: 3 })).toEqual([])
})

it('indexes attachment blocks without interpreting text or importing replacement context', () => {
  const results = collect(header, user)
  expect(results.map(([item]) => item.name)).toEqual(['sample.csv', 'sample.png'])
  expect(collect(header, { ...user, surfaceOp: { op: 'replace', startSeq: user.seq, endSeq: user.seq } })).toEqual([])
  for (const [candidate] of results) {
    const entry = spec.tables.items.valueSchema.parse({
      ...candidate, favorite: false, manual: false, time: 1, origins: [], removed: false,
    })
    if (entry.removed) throw new Error('Unexpected tombstone')
    expect(JSON.stringify(row(identity(entry.location), entry))).not.toContain(attachmentId)
  }
})

function catalogTable() {
  const rows = new Map<MaterialId, RecordValue>()
  return {
    rows,
    get: (key: MaterialId) => rows.get(key),
    put: async (key: MaterialId, entry: RecordValue) => { rows.set(key, spec.tables.items.valueSchema.parse(entry)) },
  }
}

it('collapses repeated use while preserving favorites, distinct origins and removal through replay', async () => {
  const table = catalogTable()
  const candidate: Candidate = { name: 'sales.xlsx', bytes: 10, media: '', location: { kind: 'reference', path } }
  const source = { session: header.id, cwd: resolve('.'), source: 'submitted' as const, time: 1 }
  const key = await register(table, candidate, source)
  const initial = table.get(key)
  if (!initial || initial.removed) throw new Error('Missing submitted file')
  await table.put(key, { ...initial, favorite: true })
  await register(table, candidate, source)
  await register(table, candidate, { ...source, source: 'delivered', time: 2 })
  expect(table.rows.size).toBe(1)
  expect(table.get(key)).toMatchObject({ favorite: true, origins: [{ source: 'delivered' }, { source: 'submitted' }] })
  await table.put(key, { removed: true, time: 3 })
  await register(table, candidate, source)
  expect(table.get(key)?.removed).toBe(true)
  await register(table, candidate, { ...source, time: 4 })
  expect(table.get(key)).toMatchObject({ favorite: false, removed: false })
})

it('keeps the earliest source across out-of-order replay and merges aliases by content', async () => {
  const table = catalogTable()
  const { rows } = table
  const file: Candidate = { name: 'latest.csv', bytes: 1024, media: '', location: { kind: 'file', file: attachment } }
  const use = { session: header.id, cwd: resolve('.'), source: 'submitted' as const, time: 20 }
  const id = await register(table, file, use)
  await register(table, { ...file, name: 'first.csv' }, { ...use, session: 'first' as SessionId, source: 'delivered', time: 5 })
  await register(table, file, { ...use, time: 30 })
  expect(rows.size).toBe(1)
  const record = rows.get(id)
  if (!record || record.removed) throw new Error('No record')
  expect(row(id, record)).toMatchObject({
    firstSource: 'delivered', firstTime: 5, time: 30, aliases: ['first.csv'],
    origins: [{ session: header.id, time: 30 }, { session: 'first', time: 5 }],
  })
  await table.put(id, { removed: true, time: 40 })
  await register(table, file, { ...use, time: 50 })
  await register(table, file, { ...use, time: 5, source: 'delivered' })
  expect(rows.get(id)).toMatchObject({ firstSource: 'submitted', firstTime: 50, time: 50, favorite: false })
})

it('derives first intake for pre-upgrade manual records and keeps their display identity on reuse', async () => {
  const candidate: Candidate = { name: 'manual.xlsx', bytes: 6, media: '', location: { kind: 'reference', path } }
  const key = identity(candidate.location)
  const table = catalogTable()
  await table.put(key, { ...candidate, removed: false, manual: true, favorite: true, time: 10, origins: [] })
  await register(table, candidate, { session: header.id, cwd: resolve('.'), source: 'delivered', time: 20 })
  const current = table.get(key)
  if (!current || current.removed) throw new Error('Missing manual file')
  expect(row(key, current)).toMatchObject({ firstSource: 'manual', firstTime: 10, time: 20, favorite: true })
})

it('isolates independent snapshots from attachment identities and strips backing object keys', async () => {
  const table = catalogTable()
  const object = 'a'.repeat(64)
  const snapshot: Candidate = { name: 'report.csv', bytes: 8, media: 'text/csv',
    location: { kind: 'copy', object, instance: '3a2df47b-ad25-4d70-b890-c361366339de' } }
  const dedup: Candidate = { ...snapshot, location: { kind: 'copy', object } }
  const first = await register(table, snapshot)
  const second = await register(table, dedup)
  expect(first).not.toBe(second)
  expect(second).toBe(identity({ kind: 'file', file: attachment }))
  const saved = table.get(first)
  if (!saved || saved.removed) throw new Error('Missing snapshot')
  expect(row(first, saved)).toMatchObject({ mode: 'copy', independent: true, firstSource: 'manual' })
  expect(JSON.stringify(row(first, saved))).not.toContain('3a2df47b-ad25-4d70-b890-c361366339de')
  expect(row(first, saved)).not.toHaveProperty('location')
})

it('uses a stable safe fallback name for an unnamed user image', () => {
  const image = { attachmentId, bytes: 12, width: 1, height: 2, mediaType: 'image/png' as const }
  const event = { ...user, data: { ...user.data, content: [{ type: 'image' as const, attachment: image }] } }
  expect(collect(header, event)).toMatchObject([[
    { name: 'image-aaaaaaaa.png', media: 'image/png', bytes: 12 },
    { session: header.id, source: 'submitted' },
  ]])
})
