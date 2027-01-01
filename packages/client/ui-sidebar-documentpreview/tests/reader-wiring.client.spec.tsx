// @vitest-environment jsdom
/** Root-registered byte readers keep their own navigation state and forward parser constraints. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, expect, it, vi } from 'vitest'
import type { PdfPosition, PdfView } from '../src/client/pdf/store.ts'
import type { ZoomPreference } from '../src/client/zoom/types.ts'
import type { ExcelLimits } from '../src/types.ts'

const { sheetProps, pdfProps } = vi.hoisted(() => ({ sheetProps: vi.fn(), pdfProps: vi.fn() }))
vi.mock('../src/client/excel/LazyExcelBody.tsx', () => ({
  SheetPreview: (props: unknown) => {
    sheetProps(props)
    return <div>Workbook</div>
  },
}))
vi.mock('../src/client/pdf/LazyPdfBody.tsx', () => ({
  loadPdf: async () => ({
    PdfReader: (props: { view: PdfView; pageVisible: (position: PdfPosition) => void; setPreference: (zoom: ZoomPreference) => void }) => {
      pdfProps(props)
      return <><span>Page {props.view.position.page}</span>
        <button type="button" onClick={() => { props.pageVisible({ page: 3 }) }}>Next page</button>
        <button type="button" onClick={() => { props.setPreference({ kind: 'fixed', scale: 1.5 }) }}>Zoom page</button></>
    },
  }),
}))
import { registerReaders } from '../src/client/Readers.tsx'

const limits = { maxBytes: 2048, maxCells: 150, timeoutMs: 3000 }
const data = new Uint8Array([1, 2, 3])
const t = (key: string, args?: { percent?: number }) => args ? String(args.percent) + '%' : key
type ReaderProps = { name: string; data: Uint8Array<ArrayBuffer>; limits?: ExcelLimits; t: typeof t }
function readers() {
  const result = new Map<string, { inject?: () => { limits: ExcelLimits }; Reader: ComponentType<ReaderProps> }>()
  type FactoryOptions = { name: string; inject?: () => { limits: ExcelLimits } }
  const context = new Context().extend({ slots: { registerFactory: (options: FactoryOptions, Reader: ComponentType<ReaderProps>) => {
    result.set(options.name, { ...(options.inject ? { inject: options.inject } : {}), Reader })
  } } })
  registerReaders(context, limits)
  return result
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks() })

it('passes exactly the admitted workbook format, original byte payload and configured parser budgets', () => {
  const sheet = readers().get('document.sheet')!
  const Sheet = sheet.Reader
  expect(sheet.inject?.()).toEqual({ limits })
  const view = render(<Sheet name="sales.CSV" data={data} t={t} {...sheet.inject?.()} />)
  expect(screen.getByText('Workbook')).toBeDefined()
  expect(sheetProps).toHaveBeenLastCalledWith(expect.objectContaining({ content: { kind: 'bytes', data }, format: 'csv', limits }))
  view.rerender(<Sheet name="new.XLSX" data={data} t={t} {...sheet.inject?.()} />)
  expect(sheetProps).toHaveBeenLastCalledWith(expect.objectContaining({ content: { kind: 'bytes', data }, format: 'xlsx', limits }))
})

it('maintains independent PDF navigation and zoom state in each authorized byte reader', async () => {
  const Pdf = readers().get('document.pdf')!.Reader
  const view = render(<Pdf name="report.pdf" data={data} t={t} />)
  await screen.findByText('Page 1')
  expect(pdfProps).toHaveBeenLastCalledWith(expect.objectContaining({
    content: { kind: 'bytes', data }, view: { position: { page: 1 } },
  }))
  const firstProps = pdfProps.mock.lastCall?.[0] as { lifetime: unknown }
  expect(firstProps.lifetime).toBeInstanceOf(AbortSignal)
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  fireEvent.click(screen.getByRole('button', { name: 'Zoom page' }))
  expect(screen.getByText('Page 3')).toBeDefined()
  expect(pdfProps).toHaveBeenLastCalledWith(expect.objectContaining({
    view: { position: { page: 3 }, zoom: { kind: 'fixed', scale: 1.5 } },
  }))
  view.unmount()
  render(<Pdf name="second.pdf" data={data} t={t} />)
  await screen.findByText('Page 1')
  expect(pdfProps).toHaveBeenLastCalledWith(expect.objectContaining({ view: { position: { page: 1 } } }))
})

it('reveals an image after decode and forwards localized actual-size zoom controls', () => {
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn(() => 'blob:image'), revokeObjectURL: vi.fn(),
  }))
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
  const Image = readers().get('document.image')!.Reader
  const view = render(<Image name="report.png" data={data} t={t} />)
  const image = screen.getByAltText('report.png')
  Object.defineProperty(image, 'naturalWidth', { value: 1000 })
  fireEvent.load(image)
  expect(view.container.querySelector('[data-document-zoom-surface]')?.hasAttribute('hidden')).toBe(false)
  const zoom = screen.getByRole('button', { name: 'zoomMenu' })
  expect(zoom.textContent).toContain('48%')
  fireEvent.click(zoom)
  fireEvent.click(screen.getByRole('menuitem', { name: '100%' }))
  expect(zoom.textContent).toContain('100%')
})
