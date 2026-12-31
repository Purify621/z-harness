/** Download preparation retains successful reads until the user resolves the failures. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { Material, MaterialId } from '../protocol.ts'
import { content } from './requests.ts'
import { exportFiles } from './operations.ts'
import css from './Library.module.css'

interface Batch {
  files: Material[]
  loaded: Map<MaterialId, File>
  limit: number
}

/**
 * @param outcome - publish failures and retain the skipped selection.
 * @returns a cancellable download and its confirmation state.
 */
export function useDownload(outcome: (skipped: MaterialId[], failed: boolean) => void) {
  const active = useRef<AbortController | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [partial, setPartial] = useState<Batch>()
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  useEffect(() => () => { active.current?.abort() }, [])
  const cancel = useCallback(() => {
    active.current?.abort()
    setPartial(undefined)
  }, [])
  const start = useCallback(async (batch: Batch, skip = false) => {
    if (active.current) return
    const { files, limit, loaded } = batch
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setPartial(undefined)
    setBusy(true)
    let done = loaded.size
    const timer = setTimeout(() => { setProgress({ done, total: files.length }) }, 450)
    try {
      let bytes = [...loaded.values()].reduce((sum, file) => sum + file.size, 0)
      if (!skip) {
        for (const item of files) {
          if (loaded.has(item.id)) continue
          signal.throwIfAborted()
          try {
            const file = await content(item, signal)
            loaded.set(item.id, file)
            bytes += file.size
          } catch (error) {
            signal.throwIfAborted()
            console.debug('Library download read failed', error)
          }
          if (files.length > 1 && bytes > limit) {
            throw /* plain-error: Match exportFiles' native capacity RangeError. */ new RangeError('Archive capacity exceeded')
          }
          done++
          setProgress(old => old && { done, total: files.length })
        }
      }
      signal.throwIfAborted()
      const missing = files.filter(file => !loaded.has(file.id))
      if (missing.length && !skip) { setPartial(batch); return }
      const ready = files.filter(file => loaded.has(file.id))
      const file = await exportFiles(ready, limit, signal, loaded)
      signal.throwIfAborted()
      const anchor = document.createElement('a')
      anchor.href = URL.createObjectURL(file)
      anchor.download = file.name
      anchor.click()
      setTimeout(() => { URL.revokeObjectURL(anchor.href) }, 0)
      if (missing.length) outcome(missing.map(file => file.id), false)
    } catch (error) {
      if (!signal.aborted) {
        console.warn('Library download failed', error)
        outcome([], true)
      }
    } finally {
      clearTimeout(timer)
      active.current = undefined
      setBusy(false)
      setProgress(undefined)
    }
  }, [outcome])
  const download = useCallback((files: Material[], limit: number) => {
    void start({ files, limit, loaded: new Map() })
  }, [start])
  return { busy, progress, partial, cancel, download, start }
}

/**
 * @param props - current job and panel translations.
 * @returns a delayed progress dialog or options for a partial download.
 */
export function DownloadDialog({ job, t }: PropsLocale<'material-library'> & { job: ReturnType<typeof useDownload> }) {
  const { partial, progress, cancel, start } = job
  const retry = useCallback(() => { if (partial) void start(partial) }, [partial, start])
  const proceed = useCallback(() => { if (partial) void start(partial, true) }, [partial, start])
  if (partial) return <Modal open title={t('download')} closeLabel={t('close')} onClose={cancel}
    footer={<><Button onClick={cancel}>{t('cancel')}</Button>
      <Button onClick={retry}>{t('retry')}</Button>
      {partial.loaded.size > 0 && <Button variant="primary" onClick={proceed}>{t('proceed')}</Button>}</>}>
    <p>{t(partial.loaded.size ? 'skip' : 'exportFailed')}</p>
    <div className={css.names}>{partial.files.filter(f => !partial.loaded.has(f.id)).map(f => <div key={f.id}>{f.name}</div>)}</div>
  </Modal>
  if (!progress) return null
  return <Modal open title={t('preparing')} closeLabel={t('close')} onClose={cancel}
    footer={<Button onClick={cancel}>{t('cancel')}</Button>}>
    <div role="status">{progress.done} / {progress.total}</div>
    <progress className={css.progress} max={progress.total} value={progress.done} aria-label={t('preparing')} />
  </Modal>
}
