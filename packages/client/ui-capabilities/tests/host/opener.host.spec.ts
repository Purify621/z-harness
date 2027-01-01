/** The directory opener never launches a file or follows a failed stat. */
import { afterEach, expect, it, vi } from 'vitest'
import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { openDirectory } from '../../src/opener.ts'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))
vi.mock('node:fs', () => ({ statSync: vi.fn() }))

const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform')!
afterEach(() => {
  vi.resetAllMocks()
  Object.defineProperty(process, 'platform', platformDescriptor)
})

it('rejects missing paths and files without spawning a GUI launcher', () => {
  vi.mocked(statSync).mockImplementationOnce(() => { throw new Error('missing') })
  vi.mocked(statSync).mockReturnValueOnce({ isDirectory: () => false } as ReturnType<typeof statSync>)
  expect(openDirectory('/missing')).toBe(false)
  expect(openDirectory('/file')).toBe(false)
  expect(spawn).not.toHaveBeenCalled()
})

it.each([
  ['linux', 'xdg-open', '/sample/folder'],
  ['darwin', 'open', '/sample/folder'],
  ['win32', 'explorer', '\\sample\\folder'],
] as const)('chooses the correct detached launcher on %s', (platform, launcher, expected) => {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  vi.mocked(statSync).mockReturnValue({ isDirectory: () => true } as ReturnType<typeof statSync>)
  const once = vi.fn()
  const unref = vi.fn()
  vi.mocked(spawn).mockReturnValue({ once, unref } as unknown as ReturnType<typeof spawn>)
  expect(openDirectory('/sample/folder')).toBe(true)
  expect(spawn).toHaveBeenCalledWith(launcher, [expected], { detached: true, stdio: 'ignore' })
  expect(once).toHaveBeenCalledWith('error', expect.any(Function))
  expect(unref).toHaveBeenCalledOnce()
  // A launcher may emit an asynchronous error; the sidecar listens for it.
  const onError = once.mock.calls[0]?.[1] as () => void
  expect(onError).not.toThrow()
})

it('returns failure if spawning itself throws', () => {
  vi.mocked(statSync).mockReturnValue({ isDirectory: () => true } as ReturnType<typeof statSync>)
  vi.mocked(spawn).mockImplementation(() => { throw new Error('spawn failed') })
  expect(openDirectory('/sample/folder')).toBe(false)
})
