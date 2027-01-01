/** Shared management request and response fields. */
import { z } from 'zod'

const category = z.enum(['profile', 'preference', 'project', 'decision', 'fact'])
const key = z.string().trim().max(100).regex(/^[\p{L}\p{N}._-]*$/u)
const id = z.uuid().brand<'MemoryId'>()
const version = z.int().positive()
const draft = z.strictObject({
  content: z.string().trim().min(1).max(300),
  category, topic: key, pinned: z.boolean(), project: z.string(),
})
/** Runtime validation for rows read from SQLite. */
export const row = draft.extend({
  id, revision: version, source: z.string(), updated: z.int(), pinned: z.int().min(0).max(1).transform(Boolean),
})
/** A saved fact with its originating session and optimistic edit version. */
export type MemoryRow = z.infer<typeof row>
/** Account guidance independent of the saved facts switch. */
export const instructions = z.strictObject({
  about: z.string().max(1500), replies: z.string().max(1500), revision: z.int().nonnegative(),
})
/** A generated paragraph refers to the underlying editable record versions. */
export const summary = z.strictObject({
  updated: z.int(), project: z.string(), sections: z.array(z.strictObject({
    category, text: z.string().trim().min(1).max(1200), sources: z.array(z.strictObject({ id, revision: version })).min(1),
  })),
})
/** Settings actions carry the version displayed when confirming destructive edits. */
export const action = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('list') }),
  instructions.extend({ op: z.literal('instructions') }),
  z.strictObject({ op: z.literal('pin'), id, revision: version, pinned: z.boolean() }),
  z.strictObject({ op: z.literal('enable'), enabled: z.boolean() }),
  z.strictObject({ op: z.literal('clear'), generation: z.int() }),
  draft.extend({ op: z.literal('save') }),
  draft.extend({ op: z.literal('update'), id, revision: version }),
  z.strictObject({ op: z.literal('forget'), id, revision: version }),
])
/** Read-only model requests never share the database mutation path. */
export const management = z.union([action,
  z.strictObject({ op: z.literal('summary'), project: z.string(), generation: z.int(), refresh: z.boolean() }),
  z.strictObject({ op: z.literal('correct'), project: z.string(), generation: z.int(), prompt: z.string().trim().min(1).max(500) }),
  z.strictObject({ op: z.literal('sources') }),
])
/** Settings response scoped to the signed-in account. */
export interface MemoryView {
  instructions: z.infer<typeof instructions>
  summaries: z.infer<typeof summary>[]
  titles?: Record<string, string>
  suggestion?: { id: MemoryRow['id']; content: string }
  enabled: boolean
  generation: number
  rows: MemoryRow[]
  projects: string[]
}
