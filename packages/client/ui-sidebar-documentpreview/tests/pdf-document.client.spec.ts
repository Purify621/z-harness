// @vitest-environment jsdom
/** Page cleanup waits for rendering and never writes to a cancelled canvas. */
import { expect, it, vi } from 'vitest'
import type { PDFPageProxy, PageViewport } from 'pdfjs-dist'
import { renderPdfPage, type PdfDocument } from '../src/client/pdf/document.ts'

function fixture(width = 200, height = 100) {
  const rendered = Promise.withResolvers<undefined>()
  const cancel = vi.fn(() => { rendered.reject(new Error('render cancelled')) })
  const viewport = { width, height } as PageViewport
  const render = vi.fn<PDFPageProxy['render']>()
  vi.mocked(render, { partial: true }).mockReturnValue({ promise: rendered.promise, cancel })
  const page = { getViewport: vi.fn(() => viewport), cleanup: vi.fn(() => true), render }
  const getPage = vi.fn<PdfDocument['getPage']>()
  vi.mocked(getPage, { partial: true }).mockResolvedValue(page)
  const doc: PdfDocument = { numPages: 1, getPage }
  return { doc, page, rendered, cancel, viewport }
}

it('keeps display geometry independent of raster ratio and releases the rendered page', async () => {
  const { doc, page, rendered, viewport } = fixture()
  const canvas = document.createElement('canvas')
  const task = renderPdfPage(doc, 1, canvas, new AbortController().signal, 1)
  await vi.waitFor(() => { expect(page.render).toHaveBeenCalledOnce() })
  expect(page.render).toHaveBeenCalledWith({ canvas, viewport, transform: undefined })
  expect(canvas.width).toBe(200)
  expect(canvas.height).toBe(100)
  expect(canvas.style.getPropertyValue('--pdf-page-width')).toBe('200px')
  expect(page.cleanup).not.toHaveBeenCalled()
  rendered.resolve(undefined)
  await expect(task).resolves.toEqual({ width: 200, height: 100 })
  expect(page.cleanup).toHaveBeenCalledOnce()
})

it('bounds raster allocation while keeping original page dimensions', async () => {
  const { doc, page, rendered } = fixture(8192, 8192)
  const canvas = document.createElement('canvas')
  const task = renderPdfPage(doc, 1, canvas, new AbortController().signal, 2)
  await vi.waitFor(() => { expect(page.render).toHaveBeenCalledOnce() })
  expect(canvas.width).toBe(4096)
  expect(canvas.height).toBe(4096)
  expect(page.render).toHaveBeenCalledWith(expect.objectContaining({ transform: [.5, 0, 0, .5, 0, 0] }))
  rendered.resolve(undefined)
  await expect(task).resolves.toEqual({ width: 8192, height: 8192 })
  expect(canvas.style.getPropertyValue('--pdf-page-height')).toBe('8192px')
})

it('cancels both canvas and selectable text work before cleanup', async () => {
  const { doc, page, cancel } = fixture()
  const text = Promise.withResolvers<undefined>()
  const cancelText = vi.fn(() => { text.reject(new Error('text cancelled')) })
  const controller = new AbortController()
  const run = renderPdfPage(doc, 1, document.createElement('canvas'), controller.signal, 2, () => ({
    cancel: cancelText, promise: text.promise,
  }))
  const failure = expect(run).rejects.toThrow()
  await vi.waitFor(() => { expect(page.render).toHaveBeenCalledOnce() })
  controller.abort()
  await failure
  expect(cancel).toHaveBeenCalledOnce()
  expect(cancelText).toHaveBeenCalledOnce()
  expect(page.cleanup).toHaveBeenCalledOnce()
})

it('does not touch an already cancelled canvas or a page that resolves after cancellation', async () => {
  const { doc, page } = fixture()
  const canvas = document.createElement('canvas')
  const controller = new AbortController()
  const reason = new Error('panel closed')
  controller.abort(reason)
  await expect(renderPdfPage(doc, 1, canvas, controller.signal, 2)).rejects.toBe(reason)
  expect(doc.getPage).not.toHaveBeenCalled()
  const later = new AbortController()
  const run = renderPdfPage(doc, 1, canvas, later.signal, 2)
  later.abort(reason)
  await expect(run).rejects.toBe(reason)
  expect(page.render).not.toHaveBeenCalled()
  expect(page.cleanup).toHaveBeenCalledOnce()
  expect(canvas.width).toBe(300)
})
