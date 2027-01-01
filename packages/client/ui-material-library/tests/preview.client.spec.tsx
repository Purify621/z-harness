// @vitest-environment jsdom
/** Explicitly selected material routes to the correct document reader and handles unavailable bytes. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Preview, category, renderer } from '../src/client/Preview.tsx'
import { dictionaries } from '../src/client/locales.ts'
import type { Material, MaterialId } from '../src/protocol.ts'

const english: Readonly<Record<string, string>> = dictionaries.en
const t = (label: string) => english[label] ?? label
function item(name: string, media = ''): Material {
  return { id: name as MaterialId, name, media, bytes: 4, mode: 'attachment', favorite: false,
    firstSource: 'delivered', firstTime: 1, aliases: [], independent: false, origins: [], time: 1 }
}
function props(file: Material) {
  const slot = vi.fn((name: string, _data: unknown) => <div>{name}</div>)
  const onVersion = vi.fn()
  const openOriginal = vi.fn()
  const download = vi.fn()
  const closePhoto = vi.fn()
  return { slot, onVersion, openOriginal, download, closePhoto, preview: {
    item: file, renderFactorySlot: slot, t, onVersion, openOriginal, download, closePhoto,
  } satisfies Parameters<typeof Preview>[0] }
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it.each([
  ['REPORT.DOCX', '', 'document', 'office', 'document.pdf'],
  ['slide.pptx', '', 'slides', 'office', 'document.pdf'],
  ['results.xlsx', '', 'sheet', 'sheet', 'document.sheet'],
  ['reference.pdf', '', 'pdf', 'pdf', 'document.pdf'],
  ['notes.md', '', 'document', 'markdown', 'document.markdown'],
  ['index.html', '', 'other', 'html', 'document.html'],
] as const)('routes %s to the appropriate reader with the selected version and abort signal', async (name, media, group, kind, slotName) => {
  const file = item(name, media)
  expect(category(file)).toBe(group)
  expect(renderer(file)).toBe(kind)
  const request = vi.fn(async (_url: string, _options: RequestInit) => new Response('data', { headers: { 'x-material-version': 'version-1' } }))
  vi.stubGlobal('fetch', request)
  const { preview, slot, onVersion } = props(file)
  const view = render(<Preview {...preview} />)
  expect(screen.getByRole('status').textContent).toBe(t('loading'))
  await screen.findByText(slotName)
  expect(onVersion).toHaveBeenCalledExactlyOnceWith('version-1')
  const suffix = kind === 'office' ? '&pdf' : ''
  const signal = request.mock.calls[0]?.[1].signal
  expect(signal).toBeInstanceOf(AbortSignal)
  expect(request).toHaveBeenCalledExactlyOnceWith('api/material-library?id=' + file.id + '&preview' + suffix, { signal })
  if (kind === 'markdown') expect(slot).toHaveBeenCalledWith(slotName, { text: 'data' })
  else expect(slot).toHaveBeenCalledWith(slotName, { name, data: new Uint8Array([100, 97, 116, 97]) })
  view.unmount()
  expect(signal?.aborted).toBe(true)
})

it('rejects binary content from text readers and recovers after HTTP/network errors or binary data', async () => {
  const file = item('source.txt', 'text/plain')
  const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(new Response('not text\0'))
    .mockResolvedValueOnce(new Response('safe text'))
  vi.stubGlobal('fetch', request)
  const { preview, slot, download, openOriginal } = props(file)
  render(<Preview {...preview} />)
  for (let i = 0; i < 3; i++) {
    await screen.findByText(t('previewError'))
    if (i === 0) {
      fireEvent.click(screen.getByRole('button', { name: t('download') }))
      fireEvent.click(screen.getByRole('button', { name: t('open') }))
    }
    fireEvent.click(screen.getByRole('button', { name: t('retry') }))
  }
  await screen.findByText('safe text')
  expect(slot).not.toHaveBeenCalled()
  expect(request).toHaveBeenCalledTimes(4)
  expect(download).toHaveBeenCalledOnce()
  expect(openOriginal).toHaveBeenCalledOnce()
})

it('does not request unsupported content and aborts a pending preview when selection is discarded', async () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  const unsupported = item('archive.bin')
  expect(category(unsupported)).toBe('other')
  expect(renderer(unsupported)).toBeUndefined()
  const { preview, download } = props(unsupported)
  const view = render(<Preview {...preview} openOriginal={undefined} />)
  expect(screen.getByRole('status').textContent).toBe(t('unsupported'))
  expect(screen.queryByRole('button', { name: t('open') })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: t('download') }))
  expect(download).toHaveBeenCalledOnce()
  expect(request).not.toHaveBeenCalled()
  const pending = Promise.withResolvers<Response>()
  request.mockReturnValueOnce(pending.promise)
  const next = props(item('next.pdf'))
  view.rerender(<Preview {...next.preview} />)
  await waitFor(() => { expect(request).toHaveBeenCalledOnce() })
  const signal = (request.mock.calls[0]?.[1] as RequestInit).signal
  view.unmount()
  expect(signal?.aborted).toBe(true)
  pending.resolve(new Response('late bytes', { headers: { 'x-material-version': 'late' } }))
  await Promise.resolve()
  expect(next.onVersion).not.toHaveBeenCalled()
  expect(next.slot).not.toHaveBeenCalled()
})

it('mounts the photo reader for image media and routes a decode error back through the selected-file retry', async () => {
  const file = item('avatar.data', 'image/png')
  expect(category(file)).toBe('image')
  expect(renderer(file)).toBe('image')
  const request = vi.fn(async () => new Response('image'))
  const create = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:retry')
  const revoke = vi.fn()
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const { preview, slot, closePhoto } = props(file)
  render(<Preview {...preview} />)
  const image = await screen.findByAltText(file.name)
  expect(image.getAttribute('src')).toBe('blob:first')
  expect(slot).not.toHaveBeenCalled()
  fireEvent.error(image)
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: t('retry') }))
  const retried = await screen.findByAltText(file.name)
  expect(retried.getAttribute('src')).toBe('blob:retry')
  expect(revoke).toHaveBeenCalledWith('blob:first')
  expect(request).toHaveBeenCalledTimes(2)
  fireEvent.click(retried.parentElement!)
  expect(closePhoto).toHaveBeenCalledOnce()
})

it.each([
  ['', 'other', undefined],
  ['README', 'other', undefined],
  ['pdf', 'pdf', undefined],
  ['sheet.', 'other', undefined],
  ['report.final.XLSX', 'sheet', 'sheet'],
  ['.PnG', 'image', 'image'],
  ['..pdf', 'pdf', 'pdf'],
  ['image.png.backup', 'other', undefined],
  ['project/archive.DOCX', 'document', 'office'],
] as const)('preserves extension and renderer semantics for %j without relying on a missing split element', (name, group, kind) => {
  expect(name.slice(name.lastIndexOf('.') + 1).toLowerCase()).toBe(name.split('.').pop()?.toLowerCase() ?? '')
  expect(category(item(name))).toBe(group)
  expect(renderer(item(name))).toBe(kind)
})

it('ignores a late failed read from an aborted selection rather than rendering an error or a version', async () => {
  const pending = Promise.withResolvers<Response>()
  const request = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(new Response('next'))
  vi.stubGlobal('fetch', request)
  const first = props(item('old.pdf'))
  const second = props(item('new.txt'))
  const view = render(<Preview {...first.preview} />)
  await waitFor(() => { expect(request).toHaveBeenCalledOnce() })
  const signal = (request.mock.calls[0]?.[1] as RequestInit).signal
  view.rerender(<Preview {...second.preview} />)
  expect(signal?.aborted).toBe(true)
  await screen.findByText('next')
  pending.reject(new Error('old source disappeared'))
  await waitFor(() => { expect(screen.getByText('next')).toBeDefined() })
  expect(first.onVersion).not.toHaveBeenCalled()
  expect(first.slot).not.toHaveBeenCalled()
  expect(screen.queryByText(t('previewError'))).toBeNull()
})
