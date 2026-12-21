/** Session-independent renderers for already authorized document contents. */
import { lazy, Suspense, useCallback, useEffect, useState, type CSSProperties } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ExcelLimits } from '../types.ts'
import { BasicHtmlFrame } from './html/HtmlBody.tsx'
import { SheetPreview } from './excel/LazyExcelBody.tsx'
import { excelFormat } from './excel/format.ts'
import { MarkdownPreview } from './markdown/MarkdownBody.tsx'
import { LoadingIndicator } from './LoadingIndicator.tsx'
import { ZoomViewport, zoomSurfaceClass } from './zoom/ZoomViewport.tsx'
import { FIT_WIDTH, type ZoomPreference } from './zoom/types.ts'
import { loadPdf } from './pdf/LazyPdfBody.tsx'
import type { PdfView } from './pdf/store.ts'
import css from './image/ImageBody.module.css'

import type { DocumentBytes as Bytes } from './index.ts'

const Reader = lazy(async () => ({ default: (await loadPdf()).PdfReader }))
const ignoreScrollport = () => undefined

function Html({ data, t }: Bytes & PropsLocale<'documentHtml'>) {
  return <BasicHtmlFrame data={data} frameName="" t={t} />
}

function Sheet({ name, data, limits, t }: Bytes & PropsLocale<'sidebarExcel'> & { limits: ExcelLimits }) {
  return <SheetPreview content={{ kind: 'bytes', data }} limits={limits} format={excelFormat(name)} t={t} />
}

function Markdown({ text, t }: { text: string } & PropsLocale<'documentMarkdown'>) {
  return <MarkdownPreview content={{ kind: 'text', text, pages: [], eof: true }} t={t} />
}

function Pdf({ data, t }: Bytes & PropsLocale<'sidebarPdf'>) {
  const [view, set] = useState<PdfView>({ page: 1 })
  const [signal] = useState(() => new AbortController().signal)
  const pageVisible = useCallback((page: number) => { set(old => old.page === page ? old : { ...old, page }) }, [])
  const setPreference = useCallback((zoom: ZoomPreference) => { set(old => ({ ...old, zoom })) }, [])
  const loading = <LoadingIndicator label={t('loading')} />
  return <Suspense fallback={loading}>
    <Reader content={{ kind: 'bytes', data }} t={t} view={view} lifetime={signal} loading={loading}
      ZoomViewport={ZoomViewport} zoomSurfaceClass={zoomSurfaceClass} scrollportRef={ignoreScrollport}
      pageVisible={pageVisible} setPreference={setPreference} />
  </Suspense>
}

function Image({ name, data, t }: Bytes & PropsLocale<'sidebarImage'>) {
  const [signal] = useState(() => new AbortController().signal)
  const [zoom, setZoom] = useState<ZoomPreference>(FIT_WIDTH)
  const [url, setUrl] = useState<string>()
  const [width, setWidth] = useState<number>()
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([data]))
    setUrl(src)
    return () => { URL.revokeObjectURL(src) }
  }, [data])
  if (width === 0) return <p role="alert">{t('failed')}</p>
  return <ZoomViewport preference={zoom} intrinsicWidth={width} horizontalInset={24} signal={signal}
    scrollportRef={ignoreScrollport} onPreference={setZoom} labels={{
      controls: t('zoomControls'), menu: t('zoomMenu'), out: t('zoomOut'), into: t('zoomIn'),
      fitWidth: t('zoomFitWidth'), value: percent => t('zoomValue', { percent }),
    }}>
    <div className={css.frame} data-image-preview>
      {!width && <LoadingIndicator label={t('loading')} />}
      <div className={`${css.surface} ${zoomSurfaceClass}`} data-document-zoom-surface hidden={!width}
        style={{ '--document-zoom-width': `${width ?? 0}px` } as CSSProperties}>
        {url && <img className={css.image} src={url} alt={name} onError={() => { setWidth(0) }}
          onLoad={(event) => { setWidth(event.currentTarget.naturalWidth) }} />}
      </div>
    </div>
  </ZoomViewport>
}

/**
 * @param ctx - client plugin lifetime.
 * @param limits - same limits as workspace spreadsheets.
 */
export function registerReaders(ctx: Context, limits: ExcelLimits) {
  ctx.slots.registerFactory({ name: 'document.html', scope: 'root', locale: 'documentHtml' }, Html)
  ctx.slots.registerFactory({ name: 'document.sheet', scope: 'root', locale: 'sidebarExcel', inject: () => ({ limits }) }, Sheet)
  ctx.slots.registerFactory({ name: 'document.pdf', scope: 'root', locale: 'sidebarPdf' }, Pdf)
  ctx.slots.registerFactory({ name: 'document.markdown', scope: 'root', locale: 'documentMarkdown' }, Markdown)
  ctx.slots.registerFactory({ name: 'document.image', scope: 'root', locale: 'sidebarImage' }, Image)
}
