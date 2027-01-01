/** Full document viewing is deferred until an explicit selection. */
import { useCallback, useEffect, useState } from 'react'
import type { PropsLocale, PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/client'
import { Button, FileTypeIcon } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { route, type Material } from '../protocol.ts'
import { Photo } from './Photo.tsx'
import css from './Library.module.css'

const groups = {
  sheet: ['xlsx', 'xls', 'csv', 'tsv', 'ods'], slides: ['ppt', 'pptx', 'odp'],
  document: ['doc', 'docx', 'rtf', 'odt', 'txt', 'md', 'markdown'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'], pdf: ['pdf'],
}

/**
 * @param file - catalogue item.
 * @returns localized type filter, independent of where the file came from.
 */
export function category(file: Material): keyof typeof groups | 'other' {
  if (file.media.startsWith('image/')) return 'image'
  const ext = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()
  return (Object.keys(groups) as (keyof typeof groups)[]).find(key => groups[key].includes(ext)) ?? 'other'
}

/**
 * @param file - catalogued file.
 * @returns content reader shared by preview and thumbnail requests.
 */
export function renderer(file: Material) {
  if (/\.(docx?|pptx?)$/iu.test(file.name)) return 'office'
  if (/\.(xlsx?|csv|tsv)$/iu.test(file.name)) return 'sheet'
  if (/\.pdf$/iu.test(file.name)) return 'pdf'
  if (category(file) === 'image') return 'image'
  if (/\.(md|markdown)$/iu.test(file.name)) return 'markdown'
  if (/\.html?$/iu.test(file.name)) return 'html'
  if (file.media.startsWith('text/') || /\.(txt|log|json|xml|ya?ml|[cm]?[jt]sx?|py|java|go|sql|css|sh|rs|cpp|c|h|cs|vue|toml|ini|rb|php|swift|kt)$/iu.test(file.name)) return 'text'
  return undefined
}

type PreviewProps = PropsRenderFactories & PropsLocale<'material-library'> & {
  item: Material
  onVersion: (version: string) => void
  openOriginal?: (() => void) | undefined
  download: () => void
  closePhoto: () => void
}
type Result = { data: Uint8Array<ArrayBuffer> } | { text: string } | 'error'

/**
 * @param props - selected file and available fallbacks. The parent keys each selection separately.
 * @returns a complete document reader or a recovery action.
 */
export function Preview({ item, onVersion, t, openOriginal, download, closePhoto, renderFactorySlot }: PreviewProps) {
  const kind = renderer(item)
  const [result, set] = useState<Result>()
  const [attempt, retry] = useState(0)
  const reload = useCallback(() => { set(undefined); retry(i => i + 1) }, [])
  useEffect(() => {
    if (!kind) return
    const controller = new AbortController()
    const { signal } = controller
    const load = async (): Promise<Result> => {
      const response = await fetch(route + '?id=' + item.id + '&preview' + (kind === 'office' ? '&pdf' : ''), { signal })
      if (!response.ok) return 'error'
      const version = response.headers.get('x-material-version')
      if (!signal.aborted && version) onVersion(version)
      if (kind === 'markdown' || kind === 'text') {
        const text = await response.text()
        return text.includes('\0') ? 'error' : { text }
      }
      return { data: new Uint8Array(await response.arrayBuffer()) }
    }
    void load().then((value) => { if (!signal.aborted) set(value) }, () => { if (!signal.aborted) set('error') })
    return () => { controller.abort() }
  }, [item.id, kind, attempt, onVersion])

  if (!kind || result === 'error') return <div className={css.blank}>
    <FileTypeIcon path={item.name} size={40} />
    <span role="status">{t(kind ? 'previewError' : 'unsupported')}</span>
    <div className={css.actions}>
      {kind && <Button onClick={reload}>{t('retry')}</Button>}
      {openOriginal && <Button variant="outline" onClick={openOriginal}>{t('open')}</Button>}
      <Button variant="outline" onClick={download}>{t('download')}</Button>
    </div>
  </div>
  if (!result) return <div className={css.blank} role="status">{t('loading')}</div>
  if ('data' in result) {
    const props = { name: item.name, data: result.data }
    if (kind === 'html') return renderFactorySlot('document.html', props)
    if (kind === 'sheet') return renderFactorySlot('document.sheet', props)
    if (kind === 'image') return <Photo t={t} name={item.name} data={result.data} close={closePhoto} retry={reload} />
    return renderFactorySlot('document.pdf', props)
  }
  if (kind === 'markdown') return renderFactorySlot('document.markdown', { text: result.text })
  return <pre className={css.text}>{result.text}</pre>
}
