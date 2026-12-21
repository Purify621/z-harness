/** Library-local removal feedback, anchored above the selection controls. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { IconCheckCircleOutlineRegular, IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { undoMs } from '../protocol.ts'
import type { undoQueue } from './undo.ts'
import css from './Library.module.css'

type Props = PropsLocale<'material-library'> & {
  queue: ReturnType<typeof undoQueue>
  onRestore: (failed: boolean) => void
}

/**
 * @param props - active library queue and catalogue refresh.
 * @returns the most recent reversible removal or its brief acknowledgement.
 */
export function UndoNotice({ t, queue, onRestore }: Props) {
  const current = useSyncExternalStore(queue.subscribe, queue.snapshot)
  const [restored, setRestored] = useState<number>()
  const [saving, setSaving] = useState(false)
  const hover = useRef(false)
  const focus = useRef(false)
  const batch = restored || saving ? undefined : current?.batch
  useEffect(() => {
    if (!restored) return
    const timer = setTimeout(() => { setRestored(undefined) }, queue.snapshot() ? 650 : 1500)
    return () => { clearTimeout(timer) }
  }, [restored, queue])
  useEffect(() => () => {
    hover.current = focus.current = false
    if (batch) queue.hold(batch, false)
  }, [batch, queue])
  if (!restored && !batch) return null
  const clock = current?.clock
  const seconds = Math.ceil((clock?.left ?? 0) / 1000)
  const message = restored ? t('restored').replace('{n}', String(restored))
    : t('removed').replace('{n}', String(batch?.total))
  const restore = async () => {
    if (!batch) return
    setSaving(true)
    try {
      const result = await queue.restore(batch)
      if (!result) return
      onRestore(Boolean(result.failed.length))
      if (!result.failed.length) setRestored(batch.reversible)
    } catch {
      onRestore(true)
    } finally { setSaving(false) }
  }
  return <div className={css.undo} key={batch?.token ?? 'restored'}
    onPointerEnter={(event) => {
      if (event.pointerType === 'touch' || !batch) return
      hover.current = true
      queue.hold(batch, true)
    }}
    onPointerLeave={() => {
      hover.current = false
      if (batch && !focus.current) queue.hold(batch, false)
    }}
    onFocus={() => {
      focus.current = true
      if (batch) queue.hold(batch, true)
    }}
    onBlur={(event) => {
      if (event.currentTarget.contains(event.relatedTarget)) return
      focus.current = false
      if (batch && !hover.current) queue.hold(batch, false)
    }}>
    <span className={css.done} aria-hidden><IconCheckCircleOutlineRegular size={17} /></span>
    <span role="status">{message}
      {batch && batch.total !== batch.reversible && <small>{t('reversible').replace('{n}', String(batch.reversible))}</small>}
    </span>
    {batch && clock && <button type="button" aria-label={t('undo')} aria-description={t('remaining').replace('{n}', String(seconds))}
      onClick={() => { void restore() }}>
      <span className={css.clock} aria-hidden>
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="10" cy="10" r="9" opacity=".22" />
          <circle key={clock.at} cx="10" cy="10" r="9" pathLength="100" strokeDasharray="100" strokeLinecap="round"
            strokeDashoffset={100 * (1 - clock.left / undoMs)} transform="rotate(-90 10 10)"
            style={{ animationDuration: String(clock.left) + 'ms', animationPlayState: clock.paused && clock.limit > clock.left ? 'paused' : 'running' }} />
        </svg>
        {seconds}
      </span>
      {t('undo')}
    </button>}
    <button type="button" aria-label={t('closeUndo')} onClick={() => {
      if (batch) queue.dismiss(batch)
      else setRestored(undefined)
    }}><IconCloseOutlineRegular size={16} /></button>
  </div>
}
