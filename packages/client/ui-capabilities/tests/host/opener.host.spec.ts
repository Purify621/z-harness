/** The directory opener never launches a file or follows a failed stat. */
import { afterEach, expect, it, vi } from 'vitest'
import { ChildProcess, spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { openDirectory } from '../../src/opener.ts'

vi.mock('node:child_process', async importOriginal => ({ ...await importOriginal<typeof import('node:child_process')>(), spawn: vi.fn() }))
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
  const child = new ChildProcess()
  const once = vi.spyOn(child, 'once')
  const unref = vi.spyOn(child, 'unref').mockImplementation(() => {})
  vi.mocked(spawn).mockReturnValue(child)
  expect(openDirectory('/sample/folder')).toBe(true)
  expect(spawn).toHaveBeenCalledWith(launcher, [expected], { detached: true, stdio: 'ignore' })
  expect(once).toHaveBeenCalledWith('error', expect.any(Function))
  expect(unref).toHaveBeenCalledOnce()
  // A launcher may emit an asynchronous error; the sidecar listens for it.
  expect(() => { child.emit('error', new Error('launcher failed')) }).not.toThrow()
})

it('returns failure if spawning itself throws', () => {
  vi.mocked(statSync).mockReturnValue({ isDirectory: () => true } as ReturnType<typeof statSync>)
  vi.mocked(spawn).mockImplementation(() => { throw new Error('spawn failed') })
  expect(openDirectory('/sample/folder')).toBe(false)
})
