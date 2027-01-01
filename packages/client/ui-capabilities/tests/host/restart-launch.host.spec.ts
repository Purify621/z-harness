/** Restart safety: exercise launch scheduling without spawning or stopping any actual process. */
import { spawn } from 'node:child_process'
import { openSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { scheduleRestart } from '../../src/restart.ts'

const { unref } = vi.hoisted(() => ({ unref: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn: vi.fn(() => ({ pid: 45678, unref })) }))
vi.mock('node:fs', () => ({ openSync: vi.fn() }))

it('writes both logs inside the system temp directory and hands off only after spawning a replacement', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-01-01T07:00:00.000Z'))
  const kill = vi.spyOn(process, 'kill').mockReturnValue(true)
  vi.mocked(openSync).mockReturnValueOnce(11).mockReturnValueOnce(12)
  try {
    const cwd = join(tmpdir(), 'dsh-test')
    const launch = { file: process.execPath, args: ['web', '--port', '0'], cwd, viaShell: false }
    const info = scheduleRestart(launch)
    const logOut = join(tmpdir(), 'dsh-plugin-capabilities-restart-2027-01-01T07-00-00.out.log')
    const logErr = join(tmpdir(), 'dsh-plugin-capabilities-restart-2027-01-01T07-00-00.err.log')
    expect(info).toEqual({ pid: process.pid, replacementPid: 45678, logOut, logErr })
    expect(dirname(info.logOut)).toBe(dirname(logOut))
    expect(openSync).toHaveBeenNthCalledWith(1, logOut, 'a')
    expect(openSync).toHaveBeenNthCalledWith(2, logErr, 'a')
    expect(spawn).toHaveBeenCalledWith(launch.file, launch.args, {
      cwd, stdio: ['ignore', 11, 12], env: process.env, shell: false, windowsHide: true,
    })
    expect(unref).toHaveBeenCalledOnce()
    expect(kill).not.toHaveBeenCalled()
    vi.advanceTimersByTime(499)
    expect(kill).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(kill).toHaveBeenCalledExactlyOnceWith(process.pid, 'SIGTERM')
  } finally {
    vi.clearAllTimers()
    vi.useRealTimers()
    kill.mockRestore()
  }
})
