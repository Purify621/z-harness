/** Stable ordering, additive range selection and safe archive names. */
import { Zip, ZipPassThrough } from 'fflate/browser'
import type { Material, MaterialId } from '../protocol.ts'
import { content } from './requests.ts'

/**
 * Format a library date relative to the current local day.
 * @param time - recorded timestamp.
 * @param now - current local time shared by the visible rows.
 * @param locale - active display language.
 * @param justNow - localized sub-minute label.
 * @returns a short relative time, or a calendar date for older records.
 */
export function relativeTime(time: number, now: number, locale: string, justNow: string): string {
  const minutes = Math.floor((now - time) / 60000)
  if (minutes < 1) return justNow
  const date = new Date(time)
  const today = new Date(now)
  const day = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate())
  const days = (day(today) - day(date)) / 86400000
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (days === 1) return format.format(-1, 'day')
  if (days < 7 && days > 1) return new Intl.RelativeTimeFormat(locale).format(-days, 'day')
  if (days >= 7) return date.toLocaleDateString(locale, {
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
    month: 'short', day: 'numeric',
  })
  if (minutes < 60) return format.format(-minutes, 'minute')
  return format.format(-Math.floor(minutes / 60), 'hour')
}

/** Sort labels in menu order. */
export const orders = ['time', 'added', 'modified', 'name', 'size'] as const
/** Sort key for the current browser. */
export type Order = typeof orders[number]

/**
 * Compare two records using the active library sort order.
 * @param order - selected sort key.
 * @param a - left record.
 * @param b - right record.
 * @returns newest or largest first, names in natural order. Unknown modification dates sort last.
 */
export function compare(order: Order, a: Material, b: Material): number {
  switch (order) {
    case 'name': return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    case 'time': return b.time - a.time
    case 'added': return b.firstTime - a.firstTime
    case 'size': return b.bytes - a.bytes
    case 'modified': return (b.status?.modified ?? -1) - (a.status?.modified ?? -1)
  }
}

/**
 * Toggle one record or extend the selection through a visible range.
 * @param ids - previous selection.
 * @param visible - ordered results.
 * @param id - clicked file.
 * @param anchor - start of an optional range.
 * @returns selection in insertion order without duplicates.
 */
export function toggle(ids: MaterialId[], visible: MaterialId[], id: MaterialId, anchor?: MaterialId): MaterialId[] {
  const from = anchor ? visible.indexOf(anchor) : -1
  const to = visible.indexOf(id)
  if (from < 0 || to < 0) return ids.includes(id) ? ids.filter(key => key !== id) : [...ids, id]
  return [...new Set([...ids, ...visible.slice(Math.min(from, to), Math.max(from, to) + 1)])]
}

/**
 * Choose a unique flat filename for a ZIP entry.
 * @param raw - untrusted display name.
 * @param used - names already assigned in this archive.
 * @returns unique, flat, Windows-compatible archive path.
 */
export function archiveName(raw: string, used: Set<string>): string {
  const clean = raw.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/gu, '_').replace(/[. ]+$/u, '') || '_'
  const name = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/iu.test(clean) ? '_' + clean : clean
  const dot = name.lastIndexOf('.')
  const split = dot > 0 ? dot : name.length
  let candidate = name
  for (let i = 2; used.has(candidate.toLowerCase()); i++) {
    candidate = name.slice(0, split) + ' (' + String(i) + ')' + name.slice(split)
  }
  used.add(candidate.toLowerCase())
  return candidate
}

/**
 * Fetch one file at a time. Never offer a partial archive after a failed read.
 * @param items - confirmed readable selection.
 * @param limit - maximum combined payload including ZIP headers.
 * @param signal - owning browser lifetime.
 * @param loaded - successful reads retained while resolving failed files.
 * @returns a single unmodified file or one ZIP.
 */
export async function exportFiles(
  items: Material[], limit: number, signal: AbortSignal, loaded = new Map<MaterialId, File>(),
): Promise<File> {
  if (items.length === 1 && items[0]) return loaded.get(items[0].id) ?? content(items[0], signal)
  if (!items.length || items.length >= 65535 || items.reduce((n, f) => n + f.bytes, 0) > limit) {
    throw /* plain-error: exportFiles rejects over-capacity archives with RangeError. */ new RangeError('Archive capacity exceeded')
  }
  const used = new Set<string>()
  const parts: BlobPart[] = []
  let bytes = 0
  let error: Error | undefined
  const zip = new Zip((failure, chunk) => {
    if (failure) { error = failure; return }
    bytes += chunk.byteLength
    if (bytes > limit) {
      error = /* plain-error: Preserve exportFiles' capacity RangeError. */ new RangeError('Archive capacity exceeded')
      return
    }
    parts.push(chunk.slice())
  })
  try {
    for (const item of items) {
      signal.throwIfAborted()
      const file = loaded.get(item.id) ?? await content(item, signal)
      if (bytes + file.size > limit) {
        throw /* plain-error: Preserve exportFiles' capacity RangeError. */ new RangeError('Archive capacity exceeded')
      }
      const entry = new ZipPassThrough(archiveName(file.name, used))
      zip.add(entry)
      entry.push(new Uint8Array(await file.arrayBuffer()), true)
      signal.throwIfAborted()
      if (error) throw error
    }
    zip.end()
    if (error) throw error
    return new File(parts, 'materials.zip', { type: 'application/zip' })
  } finally { zip.terminate() }
}
