/** Visible cards share a bounded cache for one account host. Only bounded static content survives a read. */
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { FileTypeIcon } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { route, type Library, type Material, type MaterialId } from '../protocol.ts'
import { category, renderer } from './Preview.tsx'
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
  const light = new Set<Job>()
  const documents = new Set<Job>()
  let running = 0
  let rendering = 0
  let nextLight = true
  let frame: number | undefined
  function advance() {
    while (running < concurrency) {
      const preferLight = concurrency === 1 ? nextLight : rendering > 0
      const queue = light.size && (preferLight || !documents.size) ? light : documents
      const job = queue.values().next().value
      if (!job) break
      queue.delete(job)
      nextLight = queue === documents
      if (queue === documents) rendering++
      running++
      void job().finally(() => {
        if (queue === documents) rendering--
        running--
        advance()
      })
    }
  }
  const peek = (file: Material) => {
    const cached = cache.get(file.id)
    if (cached && cached.version === revision(file)) return cached.cover
    return undefined
  }
  const schedule = (file: Material, ready: (value: Cover | null) => void) => {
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
        if (signal.aborted) return
        if (!result) { ready(null); return }
        cache.delete(key)
        cache.set(key, { version, cover: result })
        if (cache.size > capacity) {
          const oldest = cache.keys().next().value
          if (oldest !== undefined) cache.delete(oldest)
        }
        ready(result)
      } catch (error) {
        if (!signal.aborted) {
          console.debug('Thumbnail unavailable', error)
          ready(null)
        }
      }
    }
    const kind = renderer(file)
    const queue = kind === 'office' || kind === 'pdf' || kind === 'sheet' ? documents : light
    queue.add(job)
    // Let visible cards enqueue together before filling all slots with conversions.
    if (frame === undefined && running < concurrency) {
      frame = requestAnimationFrame(() => { frame = undefined; advance() })
    }
    return () => {
      queue.delete(job)
      controller.abort()
      if (frame !== undefined && !light.size && !documents.size) {
        cancelAnimationFrame(frame)
        frame = undefined
      }
    }
  }
  const discard = (file: Material, cover: Cover) => {
    if (peek(file) === cover) cache.delete(file.id)
  }
  return Object.assign(schedule, { peek, discard })
}

type Schedule = ReturnType<typeof thumbnailQueue>
type Result = { version: ReturnType<typeof revision>; cover: Cover | null; decoded?: boolean }

/**
 * @param file - the file behind a mounted card.
 * @param schedule - the grid queue, absent in list and picker views.
 * @returns the card's visible loading state and single-file retry action.
 */
export function useThumbnail(file: Material, schedule?: Schedule) {
  const ref = useRef<HTMLSpanElement>(null)
  const kind = schedule && renderer(file)
  const version = revision(file)
  const [entered, enter] = useState<number | null>()
  const [attempt, retry] = useState(0)
  const [result, set] = useState<Result>()
  const current = result?.version === version ? result : undefined
  const cached = entered === null ? undefined : schedule?.peek(file)
  const cover = current ? current.cover : cached
  const visible = typeof entered === 'number'
  useEffect(() => {
    const node = ref.current
    if (!node || !kind) return
    const observer = new IntersectionObserver((entries) => {
      const entry = entries.at(-1)
      if (!entry || ref.current !== node) return
      if (entry.isIntersecting) enter(entry.time)
      else { enter(null); set(undefined) }
    })
    observer.observe(node)
    return () => { observer.disconnect() }
  }, [kind])
  // Updated metadata for other cards must not restart an in-flight conversion.
  const read = useEffectEvent((queue: Schedule) => queue(file, (value) => {
    set(old => old?.version === version && old?.cover === value ? old : { version, cover: value })
  }))
  useEffect(() => {
    if (!visible || !schedule || !kind || version === undefined) return
    return read(schedule)
  }, [visible, version, schedule, attempt, kind])
  const supported = Boolean(kind && (version !== undefined || (file.mode === 'reference' && !file.status)))
  const failed = supported && cover === null
  const loading = visible && supported && !failed && (!cover || ('image' in cover && !current?.decoded))
  const reveal = useCallback((node: HTMLElement | null) => {
    if (node && typeof entered === 'number' && performance.now() - entered >= 150) node.dataset.late = 'true'
  }, [entered])
  return {
    ref, cover, loading, failed, fallback: !supported || failed, reveal,
    loaded: (image: Cover) => { set({ version, cover: image, decoded: true }) },
    broken: (image: Cover) => {
      schedule?.discard(file, image)
      set({ version, cover: null })
    },
    retry: () => { set(undefined); enter(performance.now()); retry(n => n + 1) },
  }
}

/**
 * @param props - current card content and localized slow-loading hint.
 * @returns a fixed-size preview with a delayed placeholder for visible files.
 */
export function Thumbnail({ file, card, hint }: { file: Material; card: ReturnType<typeof useThumbnail>; hint: string }) {
  const { ref, cover, loading, fallback, reveal, loaded, broken } = card
  const type = category(file)
  const shape = type === 'other' || type === 'pdf' ? 'document' : type
  return <span ref={ref} className={css.cover} aria-hidden>
    {loading && <span className={css.placeholder} data-shape={shape}>
      <span className={css.outline}><i /><i /><i /></span>
      <span className={css.hint}>{hint}</span>
    </span>}
    {fallback && <FileTypeIcon path={file.name} size={46} />}
    {!fallback && cover && 'text' in cover && <span ref={reveal} className={css.paper}>{cover.text}</span>}
    {!fallback && cover && 'image' in cover && <img src={cover.image} alt="" data-photo={type === 'image'}
      onLoad={(event) => { reveal(event.currentTarget); loaded(cover) }} onError={() => { broken(cover) }} />}
  </span>
}
