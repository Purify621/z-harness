/** Visible cards share a bounded cache for one account host. Only bounded static content survives a read. */
import { useEffect, useRef, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { FileTypeIcon } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { route, type Library, type Material, type MaterialId } from '../protocol.ts'
import { renderer } from './Preview.tsx'
import css from './Library.module.css'

type Draw = Context['documentThumbnail']
type Cover = { image: string } | { text: string }
type Job = () => Promise<void>
type Cache = Map<MaterialId, { version: number | string; cover: Cover }>

function revision(file: Material) {
  if (file.mode === 'reference') return file.status?.state === 'ready' ? file.status.version : undefined
  return file.firstTime
}

/**
 * @param draw - document rasterizer for this client plugin instance.
 * @returns an account-scoped thumbnail scheduler, pruned against each full catalogue.
 */
export function thumbnailStore(draw: Draw) {
  let scope: Library['thumbnailScope'] | undefined
  let cache: Cache = new Map()
  return (library: Library) => {
    if (scope !== library.thumbnailScope) {
      scope = library.thumbnailScope
      cache = new Map()
    }
    if (cache.size) {
      const ids = new Set(library.rows.map(file => file.id))
      for (const key of cache.keys()) {
        if (!ids.has(key)) cache.delete(key)
      }
    }
    return thumbnailQueue(draw, library.thumbnailConcurrency, library.thumbnailCacheSize, cache)
  }
}

async function generate(file: Material, draw: Draw, signal: AbortSignal): Promise<Cover | undefined> {
  const kind = renderer(file)
  if (!kind) return
  const response = await fetch(route + '?id=' + file.id + '&thumbnail' + (kind === 'office' ? '&pdf' : ''), { signal })
  if (!response.ok) return
  if (kind === 'pdf' || kind === 'office' || kind === 'sheet') {
    const data = new Uint8Array(await response.arrayBuffer())
    return { image: await draw({ name: file.name, data }, kind === 'sheet' ? 'sheet' : 'pdf', signal) }
  }
  if (kind === 'image') {
    const bitmap = await createImageBitmap(await response.blob())
    try {
      signal.throwIfAborted()
      const scale = Math.min(1, 560 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      return { image: canvas.toDataURL('image/webp') }
    } finally { bitmap.close() }
  }
  let text = await (await response.blob()).slice(0, 8192).text()
  if (text.includes('\0')) return
  if (kind === 'html') {
    // Template contents are inert. Only plain text ever enters the document.
    const template = document.createElement('template')
    template.innerHTML = text
    template.content.querySelectorAll('script,style,noscript,iframe,head,title,object,svg').forEach((node) => { node.remove() })
    text = template.content.textContent
  }
  if (kind === 'markdown') text = text.replace(/^#{1,6}\s+/gmu, '').replaceAll('**', '')
  if (text.trim()) return { text: text.trim().slice(0, 480) }
}

/**
 * @param draw - framework document rasterizer.
 * @param concurrency - maximum active jobs.
 * @param capacity - maximum retained thumbnails.
 * @param cache - completed covers from the same account host. Standalone queues start empty.
 * @returns schedule callback whose disposer cancels obsolete work.
 */
export function thumbnailQueue(draw: Draw, concurrency: number, capacity: number, cache: Cache = new Map()) {
  const waiting = new Set<Job>()
  let running = 0
  function advance() {
    for (const job of waiting) {
      if (running >= concurrency) break
      waiting.delete(job)
      running++
      void job().finally(() => { running--; advance() })
    }
  }
  const peek = (file: Material) => {
    const cached = cache.get(file.id)
    if (cached && cached.version === revision(file)) return cached.cover
    return undefined
  }
  const schedule = (file: Material, ready: (value: Cover) => void) => {
    const key = file.id
    const version = revision(file)
    if (version === undefined) return () => undefined
    const hit = cache.get(key)
    if (hit?.version === version) {
      cache.delete(key)
      cache.set(key, hit)
      ready(hit.cover)
      return () => undefined
    }
    const controller = new AbortController()
    const { signal } = controller
    const job = async () => {
      try {
        const result = await generate(file, draw, signal)
        if (!result || signal.aborted) return
        cache.delete(key)
        cache.set(key, { version, cover: result })
        if (cache.size > capacity) {
          const oldest = cache.keys().next().value
          if (oldest !== undefined) cache.delete(oldest)
        }
        ready(result)
      } catch (error) {
        if (!signal.aborted) console.debug('Thumbnail unavailable', error)
      }
    }
    waiting.add(job)
    advance()
    return () => { waiting.delete(job); controller.abort() }
  }
  return Object.assign(schedule, { peek })
}

/**
 * @param props - a version-keyed card and its panel queue.
 * @returns static cover with an immediate file icon fallback.
 */
export function Thumbnail({ file, schedule }: { file: Material; schedule: ReturnType<typeof thumbnailQueue> }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [cover, set] = useState<Cover | undefined>(() => schedule.peek(file))
  useEffect(() => {
    if (!ref.current || revision(file) === undefined) return
    let cancel: (() => void) | undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) cancel = schedule(file, set)
      else { cancel?.(); cancel = undefined; set(undefined) }
    })
    observer.observe(ref.current)
    return () => { observer.disconnect(); cancel?.() }
  }, [file, schedule])
  return <span ref={ref} className={css.cover} aria-hidden>
    {!cover ? <FileTypeIcon path={file.name} size={46} /> : 'text' in cover
      ? <span className={css.paper}>{cover.text}</span>
      : <img src={cover.image} alt="" data-photo={renderer(file) === 'image'} />}
  </span>
}
