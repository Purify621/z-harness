/** Per-account memory database. Only the settings UI can enumerate all projects. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { z } from 'zod'
import { action, row, instructions, summary, type MemoryView, type MemoryRow } from './memory-schema.ts'

const SCHEMA_VERSION = 2
const secretWords = /(?:password|passwd|密码|口令|密钥|api[ _-]?key|access[ _-]?token|bearer\s|private key|secret\s*[:=])/iu
const secretTokens = /(?:(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w-]{8,}|:\/\/[^\s/]+:[^\s/]+@)/iu
function fail(code: string): never {
  throw new HarnessError('Memory operation rejected: ' + code, code)
}

/**
 * Reject common credentials before confirmation and at every storage entry.
 * @param content - proposed fact.
 * @param topic - proposed key.
 */
export function checkContent(content: string, topic: string): void {
  const normalized = (content + ' ' + topic).normalize('NFKC')
  if (secretWords.test(normalized) || secretTokens.test(normalized)) fail('MEMORY_SECRET')
}

const han = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u

function tokens(value: string, query = false): string[] {
  const result = new Set<string>()
  for (const word of value.normalize('NFKC').toLowerCase().match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|[\p{Script=Latin}\p{N}_]+|\p{L}/gu) ?? []) {
    if (!han.test(word) || word.length === 1) result.add(word)
    else {
      const chars = Array.from(word)
      for (const [i, char] of chars.entries()) {
        if (!query) result.add(char)
        if (i > 0) result.add(chars[i - 1] + char)
      }
    }
  }
  return [...result]
}

/** One connection owned by the product Host fiber. */
export class MemoryStore {
  private readonly db: DatabaseSync

  constructor(root: string) {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    const sqlite = process.getBuiltinModule('node:sqlite')
    const db = this.db = new sqlite.DatabaseSync(join(root, 'memory.sqlite'))
    try {
      const schema = db.prepare('PRAGMA user_version').get()?.user_version
      if (schema === 0) db.exec([
        'BEGIN IMMEDIATE',
        'CREATE TABLE settings(enabled INTEGER NOT NULL, generation INTEGER NOT NULL)',
        'INSERT INTO settings VALUES(1,0)',
        'CREATE TABLE memory(id TEXT PRIMARY KEY, project TEXT NOT NULL, category TEXT NOT NULL, topic TEXT NOT NULL, content TEXT NOT NULL, pinned INTEGER NOT NULL, source TEXT NOT NULL, updated INTEGER NOT NULL, revision INTEGER NOT NULL) STRICT',
        "CREATE UNIQUE INDEX topic_key ON memory(project,topic) WHERE topic <> ''",
        'CREATE VIRTUAL TABLE terms USING fts5(words)',
        'CREATE TRIGGER removed AFTER DELETE ON memory BEGIN DELETE FROM terms WHERE rowid=old.rowid; END',
        'PRAGMA user_version=1',
        'COMMIT',
      ].join(';'))
      if (schema === 0 || schema === 1) db.exec([
        'BEGIN IMMEDIATE',
        'CREATE TABLE guidance(about TEXT NOT NULL, replies TEXT NOT NULL, revision INTEGER NOT NULL) STRICT',
        "INSERT INTO guidance VALUES('','',0)",
        'CREATE TABLE summaries(project TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT',
        `PRAGMA user_version=${SCHEMA_VERSION}`,
        'COMMIT',
      ].join(';'))
      else if (schema !== SCHEMA_VERSION) fail('MEMORY_SCHEMA')
    } catch (cause) {
      db.close()
      throw new HarnessError('Cannot open account memory', 'MEMORY_OPEN', { cause })
    }
  }

  /** Release the account file on disposal. */
  close(): void { this.db.close() }

  /** Whether the agent may access this account's memories. */
  get enabled(): boolean { return this.db.prepare('SELECT enabled FROM settings').get()?.enabled === 1 }

  /** User-supplied preferences apply even when retrieval is disabled. */
  get guidance(): MemoryView['instructions'] {
    return instructions.parse(this.db.prepare('SELECT * FROM guidance').get())
  }

  /** Reject a model response if its input changed or access was revoked.
   * @param generation - snapshot used to generate the summary.
   * @param value - validated paragraphs and their source versions.
   */
  cache(generation: number, value: MemoryView['summaries'][number]): void {
    const saved = this.db.prepare('INSERT OR REPLACE INTO summaries SELECT ?,? FROM settings WHERE enabled=1 AND generation=?')
      .run(value.project, JSON.stringify(summary.parse(value)), generation)
    if (!saved.changes) fail('MEMORY_CONFLICT')
  }

  /** Read the management snapshot, including disabled entries for deletion.
   * @param projects - registered workspaces.
   * @returns settings and records across the account.
   */
  view(projects: string[]): MemoryView {
    const rows = this.db.prepare('SELECT * FROM memory ORDER BY pinned DESC, updated DESC').all().map(item => row.parse(item))
    const summaries = this.db.prepare('SELECT body FROM summaries').all().map(item => summary.parse(JSON.parse(String(item.body))))
    return { instructions: this.guidance, summaries, enabled: this.enabled, generation: z.int().parse(this.db.prepare('SELECT generation FROM settings').get()?.generation), rows, projects }
  }

  /** Select only global and active workspace records.
   * @param project - Host-resolved directory.
   * @param query - current input or explicit lookup.
   * @param limit - maximum hits.
   * @param pins - include pinned facts even without a match.
   * @returns visible records ranked by pin and relevance.
   */
  search(project: string, query: string, limit: number, pins: boolean): MemoryRow[] {
    if (!this.enabled) return []
    const words = tokens(query.slice(0, 4096), true).slice(0, 128).map(word => '"' + word + '"').join(' OR ')
    const matches = words ? 'SELECT rowid, rank FROM terms WHERE terms MATCH ?' : 'SELECT NULL AS rowid, NULL AS rank'
    const sql = 'SELECT m.* FROM memory m LEFT JOIN (' + matches + ') hits ON hits.rowid=m.rowid '
      + "WHERE m.project IN ('',?) AND (hits.rowid IS NOT NULL OR (? AND m.pinned=1) OR ?) "
      + 'ORDER BY m.pinned DESC, hits.rank IS NULL, hits.rank, m.updated DESC, m.id LIMIT ?'
    return this.db.prepare(sql).all(...(words ? [words] : []), project, Number(pins), Number(!pins && !query.trim()), limit)
      .map(item => row.parse(item))
  }

  /** Read a specific record without exposing another project.
   * @param project - Host-resolved directory.
   * @param value - model-supplied identifier.
   * @returns current visible version.
   */
  lookup(project: string, value: string): MemoryRow {
    if (!this.enabled) fail('MEMORY_DISABLED')
    const found = this.db.prepare("SELECT * FROM memory WHERE id=? AND project IN ('',?)").get(value, project)
    return found ? row.parse(found) : fail('MEMORY_CONFLICT')
  }

  /** Commit the content and its index atomically.
   * @param request - validated settings or confirmed model action.
   * @param source - session and event for a model operation.
   * @returns the affected id when changing one record.
   */
  change(request: z.infer<typeof action>, source = ''): string | undefined {
    if (request.op === 'list') return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = this.write(request, source)
      this.db.exec('UPDATE settings SET generation=generation+1; COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private write(request: Exclude<z.infer<typeof action>, { op: 'list' }>, source: string): string | undefined {
    const db = this.db
    if (request.op === 'enable') {
      db.prepare('UPDATE settings SET enabled=?').run(Number(request.enabled))
      return
    }
    if (request.op === 'instructions') {
      const saved = db.prepare('UPDATE guidance SET about=?, replies=?, revision=revision+1 WHERE revision=?')
        .run(request.about.trim(), request.replies.trim(), request.revision)
      if (!saved.changes) fail('MEMORY_CONFLICT')
      return
    }
    if (request.op === 'clear') {
      db.exec('DELETE FROM summaries')
      if (db.prepare('SELECT generation FROM settings').get()?.generation !== request.generation) fail('MEMORY_CONFLICT')
      db.exec('DELETE FROM memory')
      return
    }
    if (source && !this.enabled) fail('MEMORY_DISABLED')
    if ('id' in request) db.prepare('DELETE FROM summaries WHERE project=(SELECT project FROM memory WHERE id=?)').run(request.id)
    if (request.op === 'forget') {
      if (!db.prepare('DELETE FROM memory WHERE id=? AND revision=?').run(request.id, request.revision).changes) fail('MEMORY_CONFLICT')
      return request.id
    }
    if (!this.enabled) fail('MEMORY_DISABLED')
    if (request.op === 'pin') {
      const saved = db.prepare('UPDATE memory SET pinned=?, revision=revision+1 WHERE id=? AND revision=?')
        .run(Number(request.pinned), request.id, request.revision)
      if (!saved.changes) fail('MEMORY_CONFLICT')
      return request.id
    }
    const { project, content, topic, category, pinned } = request
    db.prepare('DELETE FROM summaries WHERE project=?').run(project)
    checkContent(content, topic)
    const record = request.op === 'save' ? randomUUID() : request.id
    if (db.prepare("SELECT 1 FROM memory WHERE project=? AND id<>? AND (content=? OR (topic<>'' AND topic=?))").get(project, record, content, topic)) fail('MEMORY_DUPLICATE')
    const values = [project, category, topic, content, Number(pinned), source, Date.now()]
    if (request.op === 'save') db.prepare('INSERT INTO memory VALUES(?,?,?,?,?,?,?,?,1)').run(record, ...values)
    else {
      const updated = db.prepare('UPDATE memory SET project=?, category=?, topic=?, content=?, pinned=?, source=?, updated=?, revision=revision+1 WHERE id=? AND revision=?')
        .run(...values, record, request.revision)
      if (!updated.changes) fail('MEMORY_CONFLICT')
      db.prepare('DELETE FROM terms WHERE rowid=(SELECT rowid FROM memory WHERE id=?)').run(record)
    }
    db.prepare('INSERT INTO terms(rowid,words) SELECT rowid,? FROM memory WHERE id=?').run(tokens(content + ' ' + topic).join(' '), record)
    return record
  }
}
