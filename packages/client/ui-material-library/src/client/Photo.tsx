/** Original image viewer confined to the library panel. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Button, DOCUMENT_ZOOM, ZoomControls } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './Library.module.css'

type PhotoProps = PropsLocale<'material-library'> & {
  data: Uint8Array<ArrayBuffer>
  name: string
  close: () => void
  retry: () => void
}

interface Size { width: number; height: number }
interface Pose { x: number; y: number; zoom: number }
const center = { x: 0, y: 0 }
const ignoreActivity = () => undefined

function bound(offset: number, overflow: number) {
  const edge = Math.max(0, overflow / 2)
  return Math.max(-edge, Math.min(edge, offset))
}

/**
 * @param props - original bytes for this mount, labels and recovery controls.
 * @returns a fitted image with bounded pan and pointer-centered zoom.
 */
export function Photo({ data, name, t, close, retry }: PhotoProps) {
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointer: number; x: number; y: number } | undefined>(undefined)
  const [url, setUrl] = useState<string>()
  const [failed, fail] = useState(false)
  const [natural, setNatural] = useState<Size>()
  const [area, setArea] = useState<Size>()
  const [pose, move] = useState<Pose>()
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([data], { type: /\.svg$/iu.test(name) ? 'image/svg+xml' : '' }))
    setUrl(src)
    return () => { URL.revokeObjectURL(src) }
  }, [data, name])

  useEffect(() => {
    const node = frame.current
    if (!node) return
    // Pixel limits for dragging and true 1:1 zoom depend on the available area after the toolbar wraps.
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setArea({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(node)
    return () => { observer.disconnect() }
  }, [])

  const fit = natural && area ? Math.min(1, area.width / natural.width, area.height / natural.height) : 1
  const zoom = pose?.zoom ?? fit
  const width = (natural?.width ?? 0) * zoom
  const height = (natural?.height ?? 0) * zoom
  const x = bound(pose?.x ?? 0, width - (area?.width ?? 0))
  const y = bound(pose?.y ?? 0, height - (area?.height ?? 0))
  const pan = area && (width > area.width || height > area.height)
  const reset = useCallback(() => { move(undefined) }, [])
  const scale = useCallback((value: number) => { move({ ...center, zoom: value }) }, [])
  const toggle = useCallback(() => { if (zoom === 1 && pose) reset(); else scale(1) }, [pose, zoom, reset, scale])
  useEffect(() => {
    const node = frame.current
    if (!node || !natural || !area || fit <= 0) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      if (!event.deltaY) return
      const bounds = node.getBoundingClientRect()
      const px = event.clientX - bounds.left - bounds.width / 2
      const py = event.clientY - bounds.top - bounds.height / 2
      const amount = event.deltaMode === 0 ? event.deltaY : event.deltaY * 16
      move((current) => {
        const old = current?.zoom ?? fit
        const next = Math.max(Math.min(fit, DOCUMENT_ZOOM.minimum), Math.min(DOCUMENT_ZOOM.maximum, old * Math.exp(-amount / 400)))
        const axis = (point: number, offset: number, full: number, space: number) => {
          const before = bound(offset, full * old - space)
          return bound(point + (before - point) * next / old, full * next - space)
        }
        return {
          zoom: next,
          x: axis(px, current?.x ?? 0, natural.width, area.width),
          y: axis(py, current?.y ?? 0, natural.height, area.height),
        }
      })
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => { node.removeEventListener('wheel', wheel) }
  }, [area, natural, fit])

  if (failed) return <div role="alert" className={css.blank}>
    {t('previewError')}<Button onClick={retry}>{t('retry')}</Button>
  </div>
  return <div className={css.photoBody}>
    <div className={css.stage} ref={frame} onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      {!natural && <span role="status">{t('loading')}</span>}
      {url && <img src={url} alt={name} draggable={false} data-pan={Boolean(pan)}
        style={{ width, height, transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))` }}
        onLoad={({ currentTarget }) => {
          if (!currentTarget.naturalWidth || !currentTarget.naturalHeight) { fail(true); return }
          setNatural({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })
        }}
        onError={() => { fail(true) }}
        onDoubleClick={toggle}
        onPointerDown={(event) => {
          if (!pan || event.button !== 0 || !event.isPrimary) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { pointer: event.pointerId, x: event.clientX - x, y: event.clientY - y }
        }}
        onPointerMove={(event) => {
          const start = drag.current
          if (start?.pointer !== event.pointerId || !area) return
          move({ zoom, x: bound(event.clientX - start.x, width - area.width), y: bound(event.clientY - start.y, height - area.height) })
        }}
        onLostPointerCapture={() => { drag.current = undefined }} />}
    </div>
    {natural && area && <ZoomControls zoom={zoom} visible onZoom={scale} onActiveChange={ignoreActivity}
      fit={{ label: t('fit'), selected: !pose, onSelect: reset }}
      labels={{ controls: t('zoom'), menu: t('zoomMenu'), out: t('zoomOut'), into: t('zoomIn'), value: percent => String(percent) + '%' }} />}
  </div>
}
