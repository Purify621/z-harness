// @vitest-environment jsdom
/** Fitted original image pan/zoom and Blob lifetime are independent of the panel. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Photo } from '../src/client/Photo.tsx'
import { dictionaries } from '../src/client/locales.ts'

const english: Readonly<Record<string, string>> = dictionaries.en
const t = (label: string) => english[label] ?? label
function setup() {
  const close = vi.fn()
  const retry = vi.fn()
  const create = vi.fn().mockReturnValueOnce('blob:one').mockReturnValueOnce('blob:two')
  const revoke = vi.fn()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }))
  let resize: ResizeObserverCallback | undefined
  const disconnect = vi.fn()
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { resize = callback }
    observe() {}
    disconnect() { disconnect() }
  })
  const props = { t, close, retry, name: 'photo.png', data: new Uint8Array([1, 2]) }
  const view = render(<Photo {...props} />)
  return {
    ...view, props, close, retry, create, revoke, disconnect,
    image: () => screen.getByAltText<HTMLImageElement>(props.name),
    resize: (width: number, height: number) => {
      act(() => {
        resize?.([{ contentRect: { width, height } } as ResizeObserverEntry], {} as ResizeObserver)
      })
    },
  }
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('fits the photo, toggles one-to-one zoom, clamps wheel zoom, and closes only when clicking the stage', () => {
  const view = setup()
  const image = view.image()
  const stage = image.parentElement!
  vi.spyOn(image, 'naturalWidth', 'get').mockReturnValue(800)
  vi.spyOn(image, 'naturalHeight', 'get').mockReturnValue(400)
  expect(screen.getByRole('status').textContent).toBe(dictionaries.en.loading)
  view.resize(400, 300)
  fireEvent.load(image)
  expect(image.style.width).toBe('400px')
  expect(image.style.height).toBe('200px')
  expect(image.dataset.pan).toBe('false')
  fireEvent.doubleClick(image)
  expect(image.style.width).toBe('800px')
  expect(image.dataset.pan).toBe('true')
  fireEvent.doubleClick(image)
  expect(image.style.width).toBe('400px')
  vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, top: 0, left: 0, right: 400, bottom: 300, width: 400, height: 300, toJSON: () => ({}),
  })
  fireEvent.wheel(stage, { deltaY: -400, deltaMode: 0, clientX: 200, clientY: 150 })
  expect(Number.parseFloat(image.style.width)).toBeGreaterThan(400)
  fireEvent.wheel(stage, { deltaY: 100000, deltaMode: 1, clientX: 200, clientY: 150 })
  expect(Number.parseFloat(image.style.width)).toBeLessThanOrEqual(400)
  fireEvent.click(image)
  expect(view.close).not.toHaveBeenCalled()
  fireEvent.click(stage)
  expect(view.close).toHaveBeenCalledOnce()
  view.unmount()
  expect(view.revoke).toHaveBeenCalledWith('blob:one')
  expect(view.disconnect).toHaveBeenCalled()
})

it('releases replaced bytes, preserves SVG MIME, and provides decode-failure retry', () => {
  const view = setup()
  expect(view.create).toHaveBeenCalledOnce()
  view.rerender(<Photo {...view.props} name="image.svg" data={new Uint8Array([3])} />)
  expect(view.revoke).toHaveBeenCalledWith('blob:one')
  expect(view.create).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'image/svg+xml' }))
  const image = screen.getByAltText<HTMLImageElement>('image.svg')
  vi.spyOn(image, 'naturalWidth', 'get').mockReturnValue(0)
  fireEvent.load(image)
  expect(screen.getByRole('alert').textContent).toContain(dictionaries.en.previewError)
  fireEvent.click(screen.getByRole('button', { name: dictionaries.en.retry }))
  expect(view.retry).toHaveBeenCalledOnce()
  view.unmount()
  expect(view.revoke).toHaveBeenCalledWith('blob:two')
})

it('reports a failed original image instead of presenting a usable blank preview', () => {
  const view = setup()
  fireEvent.error(view.image())
  expect(screen.getByRole('alert').textContent).toContain(dictionaries.en.previewError)
})

it('bounds primary-pointer panning and stops dragging once pointer capture is lost', () => {
  const view = setup()
  const image = view.image()
  vi.spyOn(image, 'naturalWidth', 'get').mockReturnValue(800)
  vi.spyOn(image, 'naturalHeight', 'get').mockReturnValue(400)
  const capture = vi.fn()
  Object.defineProperty(image, 'setPointerCapture', { value: capture })
  function pointer(type: string, x: number, y: number, id = 1, primary = true, button = 0) {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button })
    Object.defineProperties(event, { pointerId: { value: id }, isPrimary: { value: primary } })
    fireEvent(image, event)
  }
  pointer('pointerdown', 0, 0)
  expect(capture).not.toHaveBeenCalled()
  view.resize(400, 300)
  fireEvent.load(image)
  fireEvent.doubleClick(image)
  pointer('pointerdown', 0, 0, 1, false)
  pointer('pointerdown', 0, 0, 1, true, 2)
  expect(capture).not.toHaveBeenCalled()
  pointer('pointerdown', 0, 0)
  expect(capture).toHaveBeenCalledExactlyOnceWith(1)
  const centered = image.style.transform
  pointer('pointermove', 1000, 1000, 2)
  expect(image.style.transform).toBe(centered)
  pointer('pointermove', 1000, 1000)
  expect(image.style.transform).toContain('200px')
  expect(image.style.transform).toContain('50px')
  const edge = image.style.transform
  pointer('lostpointercapture', 0, 0)
  pointer('pointermove', -1000, -1000)
  expect(image.style.transform).toBe(edge)
  fireEvent.wheel(image.parentElement!, { deltaY: 0 })
  expect(image.style.transform).toBe(edge)
})
