/** Pending removals belong to one library host and outlive the panel. */
import { advanceUndo, type MaterialId, type Removal, type UndoClock } from '../protocol.ts'
import { submit } from './requests.ts'

interface Batch {
  token: NonNullable<Removal['undo']>
  total: number
  reversible: number
  clock: UndoClock
  pending: Promise<void>
}

// Preserve the host deadline on desktop. A remote host's clock can be outside the local request interval.
function localClock(clock: UndoClock, sent: number): UndoClock {
  const now = Date.now()
  return clock.at < sent || clock.at > now ? { ...clock, at: now } : clock
}

interface UndoQueue {
  snapshot: () => { batch: Batch; clock: UndoClock } | undefined
  subscribe: (listener: () => void) => () => void
  offer: (result: Removal, total: number, sent: number) => void
  hold: (batch: Batch, paused: boolean) => void
  dismiss: (batch: Batch) => void
  restore: (batch: Batch) => Promise<{ failed: MaterialId[] } | undefined>
  dispose: () => void
}

/**
 * Track pending removals across panel switches for a single account.
 * @returns a newest-first undo queue with independent expiry for each removal.
 */
export function undoQueue(): UndoQueue {
  let batches: Batch[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  let current: { batch: Batch; clock: UndoClock } | undefined
  let disposed = false

  function update() {
    clearTimeout(timer)
    const now = Date.now()
    batches = batches.filter(batch => advanceUndo(batch.clock, now).left > 0)
    const batch = batches.at(-1)
    current = batch && { batch, clock: advanceUndo(batch.clock, now) }
    if (current) {
      const { left, limit, paused } = current.clock
      const next = paused && limit > left ? limit - left : (left - 1) % 1000 + 1
      timer = setTimeout(update, next)
    }
    for (const listener of listeners) listener()
  }

  function drop(batch: Batch) {
    batches = batches.filter(item => item !== batch)
    update()
  }

  function change(batch: Batch, state: 'pause' | 'resume' | 'dismiss') {
    // Serialize transitions for this token only. A slow pause must never overtake a resume.
    const pending = batch.pending.then(async () => {
      if (disposed || (state !== 'dismiss' && !batches.includes(batch))) return
      const sent = Date.now()
      const clock = await submit<UndoClock>({ op: 'undoState', token: batch.token, state })
      if (batch.pending === pending && batches.includes(batch)) {
        batch.clock = localClock(clock, sent)
        update()
      }
    }).catch(() => {
      // An expired or unreachable host cannot guarantee a further undo.
      if (batches.includes(batch)) drop(batch)
    })
    batch.pending = pending
  }

  function hold(batch: Batch, paused: boolean) {
    if (!batches.includes(batch) || batch.clock.paused === paused) return
    const clock = advanceUndo(batch.clock, Date.now(), paused)
    if (!clock.left) { update(); return }
    batch.clock = clock
    change(batch, paused ? 'pause' : 'resume')
    update()
  }

  return {
    snapshot: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      update()
      return () => { listeners.delete(listener) }
    },
    offer({ undo, clock, reversible }: Removal, total: number, sent: number) {
      if (disposed || !undo || !clock) return
      if (current) hold(current.batch, false)
      batches.push({ token: undo, total, reversible, clock: localClock(clock, sent), pending: Promise.resolve() })
      update()
    },
    hold,
    dismiss(batch: Batch) {
      if (current?.batch !== batch) return
      drop(batch)
      change(batch, 'dismiss')
    },
    async restore(batch: Batch) {
      if (current?.batch !== batch || !advanceUndo(batch.clock, Date.now()).left) { update(); return }
      drop(batch)
      await batch.pending
      if (!disposed) return submit<{ failed: MaterialId[] }>({ op: 'restore', token: batch.token })
    },
    dispose() {
      disposed = true
      batches = []
      update()
      listeners.clear()
    },
  }
}
