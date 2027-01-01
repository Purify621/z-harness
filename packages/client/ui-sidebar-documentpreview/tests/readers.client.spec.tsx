// @vitest-environment jsdom
/** Library readers receive authorized bytes, never session resources. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { type ComponentType } from 'react'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, expect, it, vi } from 'vitest'
import { registerReaders } from '../src/client/Readers.tsx'

type Props = { name?: string; text?: string; data?: Uint8Array<ArrayBuffer>; t: (key: string) => string }
function readers() {
  const slots = new Map<string, { options: { scope: string; locale: string }; Reader: ComponentType<Props> }>()
  type FactoryOptions = { name: string; scope: string; locale: string }
  const context = new Context().extend({ slots: { registerFactory: (options: FactoryOptions, Reader: ComponentType<Props>) => {
    slots.set(options.name, { options, Reader })
  } } })
  registerReaders(context, { maxBytes: 1024, maxCells: 100, timeoutMs: 1000 })
  return slots
}
const t = (key: string) => key
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('registers each authorized-content reader in root scope and displays static Markdown and sandboxed HTML', () => {
  const slots = readers()
  expect([...slots.keys()]).toEqual(['document.html', 'document.sheet', 'document.pdf', 'document.markdown', 'document.image'])
  expect([...slots.values()].map(slot => slot.options.scope)).toEqual(['root', 'root', 'root', 'root', 'root'])
  const Markdown = slots.get('document.markdown')!.Reader
  const Html = slots.get('document.html')!.Reader
  const view = render(<Markdown text="# Report title" t={t} />)
  expect(screen.getByText('Report title')).toBeDefined()
  view.rerender(<Html name="report.html" data={new TextEncoder().encode('<h1>Report</h1><script>window.parent.location.reload()</script>')} t={t} />)
  const frame = screen.getByTitle('frame') as HTMLIFrameElement
  expect(frame.getAttribute('sandbox')).toBe('')
  expect(frame.srcdoc).toContain('Report')
  expect(frame.srcdoc).not.toContain('window.parent.location.reload()')
})

it('revokes the image URL on replacement and reports decode failure', () => {
  const createObjectURL = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
  const Image = readers().get('document.image')!.Reader
  const view = render(<Image name="first.png" data={new Uint8Array([1])} t={t} />)
  const first = screen.getByAltText('first.png', { exact: true })
  expect(first.getAttribute('src')).toBe('blob:first')
  view.rerender(<Image name="second.png" data={new Uint8Array([2])} t={t} />)
  const second = screen.getByAltText('second.png', { exact: true })
  expect(second.getAttribute('src')).toBe('blob:second')
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:first')
  fireEvent.error(second)
  expect(screen.getByRole('alert').textContent).toBe('failed')
  view.unmount()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:second')
})
