/** Placeholder under the native COS page. The desktop shell owns the document and the token. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './CosPage.module.css'
import { NS } from './Brand.tsx'

/** Rectangle in window content coordinates. It carries no credentials. */
interface CosPageBounds {
  x: number
  y: number
  width: number
  height: number
}

/** Commands the desktop preload exposes. None of them accept or return a token. */
interface CosPageBridge {
  show(bounds: CosPageBounds): Promise<void>
  setBounds(bounds: CosPageBounds): Promise<void>
  hide(): Promise<void>
}

function pageBridge(): CosPageBridge | undefined {
  return (globalThis as { dshCosPage?: CosPageBridge }).dshCosPage
}

function boundsOf(element: HTMLElement): CosPageBounds {
  const rect = element.getBoundingClientRect()
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

/** A window-covering dialog. The native page paints above it. */
function coveringDialog(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null
}

/** A covering dialog. A moving sidebar track resizes the host, and the native page follows that rectangle. */
function pageHeld(): boolean {
  return coveringDialog()
}

/**
 * Hold the rectangle the desktop shell covers with the COS web app.
 * @param props - localized status copy.
 * @returns the placeholder. A desktop bridge covers it with the native page.
 */
export function CosPage({ t }: PropsLocale<typeof NS>) {
  const host = useRef<HTMLDivElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable' | 'failed'>('loading')
  useEffect(() => {
    const bridge = pageBridge()
    const element = host.current
    if (bridge === undefined || element === null) {
      setStatus('unavailable')
      return
    }
    let stopped = false
    const fail = (): void => {
      if (stopped) return
      setStatus('failed')
      void bridge.hide().catch((error: unknown) => {
        // The shell can close before the failure state is painted.
        console.error('COS page could not be hidden', error)
      })
    }
    setStatus('loading')
    let covered = pageHeld()
    // The mutation observer and cleanup can change these flags while bridge calls are pending.
    const canReveal = (): boolean => !stopped && !covered
    let chain = Promise.resolve()
    const reveal = (): void => {
      chain = chain.then(async () => {
        if (!canReveal()) return
        await bridge.show(boundsOf(element))
        if (!canReveal()) return
        await bridge.setBounds(boundsOf(element))
        if (canReveal()) setStatus('ready')
      }, fail).catch(fail)
    }
    const syncCover = (): void => {
      if (stopped) return
      const next = pageHeld()
      if (next === covered) return
      covered = next
      if (!next) { reveal(); return }
      chain = chain.then(async () => {
        if (stopped || !covered) return
        await bridge.hide()
      }).catch((error: unknown) => {
        // Hiding during a dialog or a sidebar animation still leaves the document loaded.
        console.error('COS page could not be hidden', error)
      })
    }
    if (!covered) reveal()
    const resize = new ResizeObserver(() => {
      if (covered) return
      void bridge.setBounds(boundsOf(element)).catch(fail)
    })
    resize.observe(element)
    const dialogs = new MutationObserver(syncCover)
    dialogs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'aria-modal'] })
    return () => {
      stopped = true
      resize.disconnect()
      dialogs.disconnect()
      void bridge.hide().catch((error: unknown) => {
        // Leaving the panel during shutdown has no document left to hide.
        console.error('COS page could not be hidden', error)
      })
    }
  }, [attempt])
  const retry = useCallback(() => { setAttempt(value => value + 1) }, [])
  const statusCopy = (): string => {
    if (status === 'failed') return t('cos.failed')
    if (status === 'unavailable') return t('cos.unavailable')
    return t('cos.loading')
  }
  return <div ref={host} className={css.host}>
    {status !== 'ready' && <p className={css.message} role="status">{statusCopy()}</p>}
    {status === 'failed' && <Button variant="outline" onClick={retry}>{t('cos.retry')}</Button>}
  </div>
}
