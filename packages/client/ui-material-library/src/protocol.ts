/** Local library metadata and authenticated connection route. */
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Account-local catalogue key. */
export type MaterialId = Branded<'MaterialId'>

/** One origin in a human conversation. */
export interface Origin {
  session: SessionId
  cwd: string
  source: 'submitted' | 'delivered'
  time: number
  seq?: number | undefined
}

/** First intake channel, independent of later submissions. */
export type Source = Origin['source'] | 'manual'

/** Latest observation of a linked file. */
export interface FileStatus {
  state: 'ready' | 'missing' | 'denied' | 'error'
  modified?: number
  version?: string
  bytes?: number
}

/** A list item never contains attachment credentials or the copy's storage path. */
export interface Material {
  id: MaterialId
  name: string
  bytes: number
  media: string
  path?: string | undefined
  mode: 'reference' | 'attachment' | 'copy'
  favorite: boolean
  firstSource: Source
  firstTime: number
  aliases: string[]
  independent: boolean
  status?: FileStatus
  origins: Origin[]
  time: number
}

/** Initial or refreshed account snapshot. */
export interface Library {
  rows: Material[]
  indexing: boolean
  failed: boolean
  desktop: boolean
  checkIntervalMs: number
  view: 'grid' | 'list'
  /** Changes when the account's library host is replaced. */
  thumbnailScope: Branded<'MaterialThumbnailScope'>
  thumbnailConcurrency: number
  thumbnailCacheSize: number
  maxArchiveBytes: number
}

/** Authenticated route relative to the application mount. */
export const route = 'api/material-library'

/** Maximum number of reference keys per status request. */
export const checkBatch = 24
/** Active time offered by the library's undo control. */
export const undoMs = 8000
/** Longest retention of one removal, including pauses. */
export const undoLimitMs = 60000

/** Host time at the last transition and both remaining budgets in milliseconds. */
export interface UndoClock {
  at: number
  left: number
  limit: number
  paused: boolean
}

/**
 * Deduct elapsed time from a pending removal’s active and absolute limits.
 * @param clock - time budgets at the previous transition.
 * @param at - current time in the same clock domain.
 * @param paused - whether the active budget stops after this transition.
 * @returns remaining time, including the hard limit while paused.
 */
export function advanceUndo(clock: UndoClock, at: number, paused = clock.paused): UndoClock {
  const elapsed = Math.max(0, at - clock.at)
  const limit = Math.max(0, clock.limit - elapsed)
  const left = Math.max(0, Math.min(limit, clock.left - (clock.paused ? 0 : elapsed)))
  return { at, left, limit, paused }
}

/** A batch reports actual changes so the UI keeps failed rows selected. */
export interface Removal {
  failed: MaterialId[]
  reversible: number
  undo?: Branded<'MaterialUndoToken'>
  clock?: UndoClock
}
