/** Recovery windows and single-use removal actions. */
import { afterEach, expect, it, vi } from 'vitest'
import { advanceUndo, undoLimitMs, undoMs, type Removal } from '../src/protocol.ts'
import { undoQueue } from '../src/client/undo.ts'

function removal(token: string): Removal {
  return {
    failed: [], reversible: 1, undo: token as NonNullable<Removal['undo']>,
    clock: { at: Date.now(), left: undoMs, limit: undoLimitMs, paused: false },
  }
}

function latest(queue: ReturnType<typeof undoQueue>) {
  const current = queue.snapshot()
  if (!current) throw new Error('Missing removal')
  return current.batch
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('keeps separate deadlines and only restores the visible batch once', async () => {
  vi.useFakeTimers()
  const request = vi.fn(async () => Response.json({ failed: [] }))
  vi.stubGlobal('fetch', request)
  const queue = undoQueue()
  queue.offer(removal('older'), 2, Date.now())
  const older = latest(queue)
  vi.advanceTimersByTime(3100)
  queue.offer(removal('newer'), 1, Date.now())
  const newer = latest(queue)
  expect(await queue.restore(older)).toBeUndefined()
  expect(await queue.restore(newer)).toEqual({ failed: [] })
  expect(await queue.restore(newer)).toBeUndefined()
  expect(queue.snapshot()).toMatchObject({ batch: { total: 2, reversible: 1 }, clock: { left: 4900 } })
  vi.advanceTimersByTime(4900)
  expect(queue.snapshot()).toBeUndefined()
  expect(request).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('resumes with the unspent time and expires even if the final hold never ends', async () => {
  vi.useFakeTimers()
  const queue = undoQueue()
  const result = removal('held')
  if (!result.clock) throw new Error('Missing clock')
  let host = result.clock
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    if (typeof init.body !== 'string') throw new Error('Missing state')
    const { state } = JSON.parse(init.body) as { state: string }
    host = advanceUndo(host, Date.now(), state === 'pause')
    return Response.json(host)
  })
  vi.stubGlobal('fetch', request)
  queue.offer(result, 1, Date.now())
  const batch = latest(queue)
  vi.advanceTimersByTime(1340)
  queue.hold(batch, true)
  queue.hold(batch, true)
  await batch.pending
  vi.advanceTimersByTime(12000)
  expect(queue.snapshot()?.clock.left).toBe(6660)
  queue.hold(batch, false)
  await batch.pending
  vi.advanceTimersByTime(1660)
  expect(queue.snapshot()?.clock.left).toBe(5000)
  queue.hold(batch, true)
  await batch.pending
  vi.advanceTimersByTime(44999)
  expect(queue.snapshot()?.clock.left).toBe(1000)
  vi.advanceTimersByTime(1)
  expect(queue.snapshot()).toBeUndefined()
  expect(request).toHaveBeenCalledTimes(3)
})

it('dismisses one batch and drops outstanding actions on host disposal', async () => {
  vi.useFakeTimers()
  const request = vi.fn(async () => Response.json({}))
  vi.stubGlobal('fetch', request)
  const queue = undoQueue()
  queue.offer(removal('first'), 1, Date.now())
  queue.offer(removal('second'), 1, Date.now())
  const batch = latest(queue)
  queue.dismiss(batch)
  await batch.pending
  expect(latest(queue).token).toBe('first')
  expect(request).toHaveBeenCalledOnce()
  queue.dispose()
  queue.offer(removal('late'), 1, Date.now())
  expect(queue.snapshot()).toBeUndefined()
  expect(vi.getTimerCount()).toBe(0)
})

it('counts response latency and rejects an expired click before the timer fires', async () => {
  vi.useFakeTimers()
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  const queue = undoQueue()
  const sent = Date.now()
  const response = removal('delayed')
  vi.advanceTimersByTime(1600)
  queue.offer(response, 1, sent)
  expect(queue.snapshot()?.clock.left).toBe(6400)
  const batch = latest(queue)
  vi.setSystemTime(sent + undoMs)
  expect(await queue.restore(batch)).toBeUndefined()
  expect(queue.snapshot()).toBeUndefined()
  expect(request).not.toHaveBeenCalled()
})
