/** Transient success/failure toast for Skills & MCP actions (no layout shift). */

import { useCallback, useState, type ReactElement } from 'react'
import { StateDot, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** One flash message, keyed so the same text can show again. */
export interface Feedback {
  readonly ok: boolean
  readonly text: string
  readonly key: number
}

/** Hold outcome state and publish a new toast for each show. */
export function useFeedback(): {
  feedback: Feedback | null
  show: (ok: boolean, text: string) => void
  clear: () => void
} {
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const show = useCallback((ok: boolean, text: string): void => {
    setFeedback(previous => ({ ok, text, key: (previous?.key ?? 0) + 1 }))
  }, [])
  const clear = useCallback((): void => { setFeedback(null) }, [])
  return { feedback, show, clear }
}

/**
 * Portal toast for the latest feedback; unmounts after fade via `clear`.
 * @param props.feedback - current flash, or null when idle.
 * @param props.onDone - clear the feedback after Toast finishes.
 */
export function FeedbackToast(props: {
  feedback: Feedback | null
  onDone: () => void
}): ReactElement | null {
  const { feedback, onDone } = props
  if (feedback === null) return null
  return (
    <Toast
      key={feedback.key}
      text={feedback.text}
      {...(feedback.ok
        ? { tone: 'success' as const }
        : { icon: <StateDot state="error" size={14} /> })}
      onDone={onDone}
    />
  )
}
