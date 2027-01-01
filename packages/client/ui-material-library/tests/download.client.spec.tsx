// @vitest-environment jsdom
/** Failed reads must not deliver a silently partial archive. */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DownloadDialog, useDownload } from '../src/client/download.tsx'
import { dictionaries } from '../src/client/locales.ts'
import type { Material, MaterialId } from '../src/protocol.ts'

function item(id: string): Material {
  return { id: id as MaterialId, name: id + '.txt', bytes: 1, media: 'text/plain',
    mode: 'copy', favorite: false, firstSource: 'manual', firstTime: 1,
    aliases: [], independent: true, origins: [], time: 1 }
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('retains good reads for an explicit partial download and never re-fetches them', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('A')).mockResolvedValueOnce(new Response(null, { status: 404 }))
  vi.stubGlobal('fetch', fetch)
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const createObjectURL = vi.fn(() => 'blob:download')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }))
  const outcome = vi.fn()
  const { result } = renderHook(() => useDownload(outcome))
  const files = [item('a'), item('b')]
  act(() => { result.current.download(files, 4096) })
  await waitFor(() => { expect(result.current.partial).toBeDefined() })
  expect(click).not.toHaveBeenCalled()
  expect(result.current.partial?.loaded.size).toBe(1)
  const partial = result.current.partial!
  await act(async () => { await result.current.start(partial, true) })
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(click).toHaveBeenCalledOnce()
  expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'a.txt' }))
  expect(outcome).toHaveBeenCalledExactlyOnceWith([files[1]!.id], false)
  expect(result.current.busy).toBe(false)
  expect(result.current.partial).toBeUndefined()
  await waitFor(() => { expect(revokeObjectURL).toHaveBeenCalledOnce() })
})

it('reports archive overflow but not user cancellation, and aborts a pending read when unmounted', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('larger-than-limit'))
  vi.stubGlobal('fetch', fetch)
  const outcome = vi.fn()
  const { result, unmount } = renderHook(() => useDownload(outcome))
  act(() => { result.current.download([item('a'), item('b')], 2) })
  await waitFor(() => { expect(outcome).toHaveBeenCalledExactlyOnceWith([], true) })
  expect(result.current.busy).toBe(false)
  outcome.mockClear()
  const pending = Promise.withResolvers<Response>()
  fetch.mockReturnValueOnce(pending.promise)
  act(() => { result.current.download([item('a')], 100) })
  await waitFor(() => { expect(result.current.busy).toBe(true) })
  const signal = (fetch.mock.calls.at(-1)?.[1] as RequestInit).signal
  act(() => { result.current.cancel() })
  expect(signal?.aborted).toBe(true)
  pending.resolve(new Response('A'))
  await waitFor(() => { expect(result.current.busy).toBe(false) })
  expect(outcome).not.toHaveBeenCalled()
  const next = Promise.withResolvers<Response>()
  fetch.mockReturnValueOnce(next.promise)
  act(() => { result.current.download([item('b')], 100) })
  await waitFor(() => { expect(result.current.busy).toBe(true) })
  const nextSignal = (fetch.mock.calls.at(-1)?.[1] as RequestInit).signal
  unmount()
  expect(nextSignal?.aborted).toBe(true)
  next.resolve(new Response('B'))
})

const english: Readonly<Record<string, string>> = dictionaries.en
const t = (label: string) => english[label] ?? label
function DownloadHarness({ files, outcome }: { files: Material[]; outcome: (skipped: MaterialId[], failed: boolean) => void }) {
  const job = useDownload(outcome)
  return <><button type="button" onClick={() => { job.download(files, 4096) }}>Start</button>
    <DownloadDialog job={job} t={t} /></>
}

it('requires a successful read before offering a partial download and retries only the missing file', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('A')).mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response('B'))
  vi.stubGlobal('fetch', fetch)
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn(() => 'blob:archive'), revokeObjectURL: vi.fn(),
  }))
  render(<DownloadHarness files={[item('a'), item('b')]} outcome={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
  await waitFor(() => { expect(screen.getByText('b.txt')).toBeDefined() })
  expect(screen.getByRole('button', { name: t('proceed') })).toBeDefined()
  expect(click).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: t('retry') }))
  await waitFor(() => { expect(click).toHaveBeenCalledOnce() })
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(fetch.mock.calls[1]?.[0]).toBe(fetch.mock.calls[2]?.[0])
  expect(screen.queryByText('b.txt')).toBeNull()
})

it('offers no proceed action when every read fails and allows cancel without exporting', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 404 }))
  vi.stubGlobal('fetch', fetch)
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const outcome = vi.fn()
  render(<DownloadHarness files={[item('a')]} outcome={outcome} />)
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
  await waitFor(() => { expect(screen.getByText(t('exportFailed'))).toBeDefined() })
  expect(screen.queryByRole('button', { name: t('proceed') })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: t('cancel') }))
  expect(screen.queryByText(t('exportFailed'))).toBeNull()
  expect(click).not.toHaveBeenCalled()
  expect(outcome).not.toHaveBeenCalled()
})

it('displays delayed preparation progress for a slow download and cancels the in-flight read', async () => {
  const second = Promise.withResolvers<Response>()
  const fetch = vi.fn().mockResolvedValueOnce(new Response('A')).mockReturnValueOnce(second.promise)
  vi.stubGlobal('fetch', fetch)
  const outcome = vi.fn()
  render(<DownloadHarness files={[item('a'), item('b')]} outcome={outcome} />)
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
  await waitFor(() => { expect(screen.getByRole('progressbar', { name: t('preparing') })).toBeDefined() }, { timeout: 3000 })
  expect(screen.getByRole('status').textContent).toBe('1 / 2')
  fireEvent.click(screen.getByRole('button', { name: t('cancel') }))
  expect((fetch.mock.calls[1]?.[1] as RequestInit).signal?.aborted).toBe(true)
  second.resolve(new Response('B'))
  await waitFor(() => { expect(screen.queryByRole('progressbar')).toBeNull() })
  expect(outcome).not.toHaveBeenCalled()
})

it('proceeds with the explicitly confirmed successful subset and refuses a duplicate active start', async () => {
  const pending = Promise.withResolvers<Response>()
  const fetch = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(new Response(null, { status: 404 }))
  vi.stubGlobal('fetch', fetch)
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: vi.fn(() => 'blob:subset'), revokeObjectURL: vi.fn(),
  }))
  const outcome = vi.fn()
  const files = [item('a'), item('b')]
  render(<DownloadHarness files={files} outcome={outcome} />)
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
  expect(fetch).toHaveBeenCalledOnce()
  pending.resolve(new Response('A'))
  await waitFor(() => { expect(screen.getByRole('button', { name: t('proceed') })).toBeDefined() })
  fireEvent.click(screen.getByRole('button', { name: t('proceed') }))
  await waitFor(() => { expect(click).toHaveBeenCalledOnce() })
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(outcome).toHaveBeenCalledExactlyOnceWith([files[1]!.id], false)
})
