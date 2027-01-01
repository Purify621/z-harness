// @vitest-environment jsdom
/** Static covers use the selected parser, bounded raster, and release PDF resources. */
import { afterEach, expect, it, vi } from 'vitest'

const { parseExcel, openPdf, renderPdfPage } = vi.hoisted(() => ({
  parseExcel: vi.fn(), openPdf: vi.fn(), renderPdfPage: vi.fn(),
}))
vi.mock('../src/client/excel/LazyExcelBody.tsx', () => ({ loadExcel: async () => ({ parseExcel }) }))
vi.mock('../src/client/pdf/LazyPdfBody.tsx', () => ({ loadPdf: async () => ({ openPdf, renderPdfPage }) }))
import { thumbnail } from '../src/client/thumbnail.ts'

const limits = { maxBytes: 10000, maxCells: 10000, timeoutMs: 2000 }
const file = { name: 'report.xlsx', data: new Uint8Array([1, 2]) }
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks() })

it('renders a small visible worksheet without drawing hidden or out-of-cover cells', async () => {
  const fillText = vi.fn<(text: string, x: number, y: number) => void>()
  const strokeRect = vi.fn()
  const context = { fillRect: vi.fn(), strokeRect, fillText, save: vi.fn(), beginPath: vi.fn(),
    rect: vi.fn(), clip: vi.fn(), restore: vi.fn() }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  const url = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,cover')
  parseExcel.mockResolvedValue({ sheets: [{ hide: true, celldata: [{ r: 0, c: 0, v: 'SECRET' }] },
    { row: 10, column: 8, celldata: [{ r: 0, c: 0, v: { m: 'Header' } }, { r: 1, c: 1, v: { v: 42 } },
      { r: 2, c: 2, v: 'Value' }, { r: 2, c: 3, v: {} }, { r: 8, c: 0, v: 'HIDDEN' },
      { r: 0, c: 7, v: 'OUT' }, { r: 1, c: 2, v: null }] }] })
  const signal = new AbortController().signal
  await expect(thumbnail(file, 'sheet', limits, signal)).resolves.toBe('data:image/png;base64,cover')
  expect(parseExcel).toHaveBeenCalledExactlyOnceWith(file.data, 'xlsx', limits, signal)
  expect(strokeRect).toHaveBeenCalledTimes(28)
  expect(fillText.mock.calls.map(([label]) => label)).toEqual(['Header', '42', 'Value', ''])
  expect(url).toHaveBeenCalledOnce()
})

it('rejects empty worksheets and unavailable canvas rather than promising a cover', async () => {
  parseExcel.mockResolvedValueOnce({ sheets: [{ hide: true, celldata: [] }] })
    .mockResolvedValueOnce({ sheets: [{ celldata: [{ r: 0, c: 0, v: 'title' }] }] })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const signal = new AbortController().signal
  await expect(thumbnail(file, 'sheet', limits, signal)).rejects.toMatchObject({ code: 'DOCUMENT_THUMBNAIL_EMPTY_WORKBOOK' })
  await expect(thumbnail(file, 'sheet', limits, signal)).rejects.toMatchObject({ code: 'DOCUMENT_THUMBNAIL_CANVAS_UNAVAILABLE' })
})

it('renders only the first PDF page at bounded size, and disposes even when rendering fails', async () => {
  const page = { getViewport: vi.fn(() => ({ width: 1600, height: 800 })) }
  const doc = { getPage: vi.fn(async () => page) }
  const dispose = vi.fn(async () => {})
  openPdf.mockReturnValue({ document: Promise.resolve(doc), dispose })
  renderPdfPage.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('broken page'))
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,pdf')
  const input = { ...file, name: 'report.pdf' }
  const signal = new AbortController().signal
  await expect(thumbnail(input, 'pdf', limits, signal)).resolves.toBe('data:image/png;base64,pdf')
  expect(doc.getPage).toHaveBeenCalledExactlyOnceWith(1)
  expect(renderPdfPage).toHaveBeenCalledExactlyOnceWith(doc, 1, expect.any(HTMLCanvasElement), expect.any(AbortSignal), .4)
  expect(dispose).toHaveBeenCalledOnce()
  await expect(thumbnail(input, 'pdf', limits, signal)).rejects.toThrow('broken page')
  expect(dispose).toHaveBeenCalledTimes(2)
  const controller = new AbortController()
  controller.abort()
  await expect(thumbnail(input, 'pdf', limits, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(openPdf).toHaveBeenCalledTimes(2)
})

it('propagates asynchronous parser failure to the page render lifetime and disposes its reader', async () => {
  const error = new Error('PDF parser failed after opening')
  const doc = { getPage: vi.fn(async () => ({ getViewport: () => ({ width: 800, height: 1600 }) })) }
  const dispose = vi.fn(async () => {})
  let reportFailure: ((reason: Error) => void) | undefined
  openPdf.mockImplementation((_data: Uint8Array, _signal: AbortSignal, onFailure: (reason: Error) => void) => {
    reportFailure = onFailure
    return { document: Promise.resolve(doc), dispose }
  })
  renderPdfPage.mockImplementation(async (_doc, _page, _canvas, lifetime: AbortSignal) => {
    expect(lifetime.aborted).toBe(false)
    reportFailure?.(error)
    expect(lifetime.reason).toBe(error)
    lifetime.throwIfAborted()
  })
  const url = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL')
  await expect(thumbnail({ ...file, name: 'report.pdf' }, 'pdf', limits, new AbortController().signal)).rejects.toBe(error)
  expect(dispose).toHaveBeenCalledOnce()
  expect(url).not.toHaveBeenCalled()
})

it('bounds spreadsheet covers when the parser does not report worksheet dimensions', async () => {
  const strokeRect = vi.fn()
  const fillText = vi.fn()
  const context = { fillRect: vi.fn(), strokeRect, fillText, save: vi.fn(), beginPath: vi.fn(),
    rect: vi.fn(), clip: vi.fn(), restore: vi.fn() }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,cover')
  parseExcel.mockResolvedValue({ sheets: [{ celldata: [{ r: 0, c: 0, v: 'x'.repeat(80) }] }] })
  await expect(thumbnail(file, 'sheet', limits, new AbortController().signal)).resolves.toBe('data:image/png;base64,cover')
  expect(strokeRect).toHaveBeenCalledTimes(28)
  expect(fillText).toHaveBeenCalledWith('x'.repeat(64), expect.any(Number), expect.any(Number))
})
