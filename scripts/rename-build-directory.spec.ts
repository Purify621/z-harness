/** Verify bounded Windows-only retries preserve the same atomic publication operation. */
import { rename } from 'node:fs/promises'
import { afterEach, expect, it, vi } from 'vitest'
import { renameBuildDirectory } from './rename-build-directory.ts'

vi.mock('node:fs/promises', () => ({ rename: vi.fn() }))
const attempt = vi.mocked(rename)

afterEach(() => {
  attempt.mockReset()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code })
}

it('retries the same complete Windows directory after temporary interference', async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  vi.useFakeTimers()
  attempt.mockRejectedValueOnce(errno('EPERM')).mockRejectedValueOnce(errno('EBUSY')).mockResolvedValueOnce(undefined)
  const completion = renameBuildDirectory('stage', 'output')
  await vi.runAllTimersAsync()
  await completion
  expect(attempt.mock.calls).toEqual(Array.from({ length: 3 }, () => ['stage', 'output']))
})

it('rethrows the final error after bounded retries', async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  vi.useFakeTimers()
  const failure = errno('EPERM')
  attempt.mockRejectedValue(failure)
  const result = expect(renameBuildDirectory('stage', 'output')).rejects.toBe(failure)
  await vi.runAllTimersAsync()
  await result
  expect(attempt).toHaveBeenCalledTimes(8)
})

it.each(['ENOENT', 'EACCES', 'EEXIST'])('does not retry a Windows %s failure', async (code) => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  const failure = errno(code)
  attempt.mockRejectedValue(failure)
  await expect(renameBuildDirectory('stage', 'output')).rejects.toBe(failure)
  expect(attempt).toHaveBeenCalledTimes(1)
})

it('does not retry permission failures on another platform', async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
  const failure = errno('EPERM')
  attempt.mockRejectedValue(failure)
  await expect(renameBuildDirectory('stage', 'output')).rejects.toBe(failure)
  expect(attempt).toHaveBeenCalledTimes(1)
})
