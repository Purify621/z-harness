/** Render a single small page with the same isolated parsers used by full previews. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { DocumentBytes } from './index.ts'
import type { ExcelLimits } from '../types.ts'
import { excelFormat } from './excel/format.ts'
import { loadPdf } from './pdf/LazyPdfBody.tsx'
import { loadExcel } from './excel/LazyExcelBody.tsx'

/**
 * Render a small, static document cover for the library.
 * @param file - authorized file name and bytes.
 * @param kind - the input format after any Office conversion.
 * @param limits - workbook parser limits.
 * @param signal - lifetime of the visible card.
 * @returns bounded PNG preview without a live document or Worker.
 */
export async function thumbnail(file: DocumentBytes, kind: 'sheet' | 'pdf', limits: ExcelLimits, signal: AbortSignal): Promise<string> {
  const canvas = document.createElement('canvas')
  if (kind === 'sheet') {
    const { parseExcel } = await loadExcel()
    const book = await parseExcel(file.data, excelFormat(file.name), limits, signal)
    const sheet = book.sheets.find(s => !s.hide)
    if (!sheet?.celldata?.length) throw new HarnessError('Empty workbook', 'DOCUMENT_THUMBNAIL_EMPTY_WORKBOOK')
    const columns = Math.min(sheet.column ?? 4, 4)
    const rows = Math.min(sheet.row ?? 7, 7)
    canvas.width = 540
    canvas.height = 310
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new HarnessError('Canvas unavailable', 'DOCUMENT_THUMBNAIL_CANVAS_UNAVAILABLE')
    const width = canvas.width / columns
    const height = Math.min(60, canvas.height / rows)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#e6f2ed'
    ctx.fillRect(0, 0, canvas.width, height)
    ctx.strokeStyle = '#d1d6db'
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) ctx.strokeRect(c * width, r * height, width, height)
    }
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#25292c'
    for (const { r, c, v } of sheet.celldata) {
      if (r >= rows || c >= columns || !v) continue
      ctx.font = r === 0 ? 'bold 20px sans-serif' : '19px sans-serif'
      const value = typeof v === 'object' ? v.m ?? v.v : v
      ctx.save()
      ctx.beginPath()
      ctx.rect(c * width + 8, r * height, width - 16, height)
      ctx.clip()
      ctx.fillText(String(value ?? '').slice(0, 64), c * width + 8, (r + 0.5) * height)
      ctx.restore()
    }
  } else {
    const { openPdf, renderPdfPage } = await loadPdf()
    signal.throwIfAborted()
    const controller = new AbortController()
    const lifetime = AbortSignal.any([signal, controller.signal])
    const reader = openPdf(file.data, lifetime, (error) => { controller.abort(error) })
    try {
      const doc = await reader.document
      const page = await doc.getPage(1)
      const { width, height } = page.getViewport({ scale: 96 / 72 })
      await renderPdfPage(doc, 1, canvas, lifetime, 640 / Math.max(width, height))
    } finally { await reader.dispose() }
  }
  signal.throwIfAborted()
  return canvas.toDataURL()
}
