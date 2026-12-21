/** Scope-local outcomes remain available when a library panel closes. */
import { useSyncExternalStore } from 'react'
import { Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Library } from '../protocol.ts'
import { undoQueue } from './undo.ts'

interface Notice {
  text: string
  failed?: boolean
}

/** @returns an independent outcome channel for one plugin instance. */
export function feedback() {
  let serial = 0
  let scope: Library['thumbnailScope'] | undefined
  let queue = undoQueue()
  let current: Notice & { key: number } | undefined
  const listeners = new Set<() => void>()
  return {
    removals(host: Library['thumbnailScope']): ReturnType<typeof undoQueue> {
      if (scope !== host) {
        queue.dispose()
        scope = host
        queue = undoQueue()
      }
      return queue
    },
    dispose: () => { queue.dispose() },
    notify: (value: Notice) => {
      current = { ...value, key: ++serial }
      for (const listener of listeners) listener()
    },
    dismiss: () => {
      current = undefined
      for (const listener of listeners) listener()
    },
    snapshot: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

/**
 * @param props - the plugin instance's notifications.
 * @returns an ordinary outcome in the shell overlay.
 */
export function LibraryFeedback({ channel }: { channel: ReturnType<typeof feedback> }) {
  const notice = useSyncExternalStore(channel.subscribe, channel.snapshot)
  if (!notice) return null
  return <Toast key={notice.key} text={notice.text} holdMs={3000}
    {...(notice.failed ? {} : { tone: 'success' as const })} onDone={channel.dismiss} />
}
