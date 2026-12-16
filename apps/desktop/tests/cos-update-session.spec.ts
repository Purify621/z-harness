import { describe, expect, it } from 'vitest'
import { CosDesktopUpdateSession } from '../src/cos-update-session.ts'
import type { DesktopUpdateState } from '../src/ipc.ts'
import type { ZhijieRelease } from '../src/cos-desktop-update.ts'

const release: ZhijieRelease = {
  version: '0.3.0-alpha.1.20261215.1',
  description: '修复',
  sha256: 'abc',
  fileId: 'file-1',
  fileName: 'zharness.exe',
}

function session(overrides: Partial<ConstructorParameters<typeof CosDesktopUpdateSession>[1]> = {}) {
  const published: DesktopUpdateState[] = []
  const updates = new CosDesktopUpdateSession((state) => { published.push(state) }, {
    enabled: () => true,
    currentVersion: () => '0.3.0-alpha.1.20261214.1',
    readOrigin: async () => 'http://cos.example',
    readToken: async () => 'token-1',
    lookup: async () => release,
    fetchInstaller: async (_origin, _token, item, progress) => {
      progress?.(40, 100)
      progress?.(40, 100)
      progress?.(100, 100)
      return `C:\\tmp\\${item.version}.exe`
    },
    ...overrides,
  })
  return { updates, published }
}

describe('COS desktop update session', () => {
  it('publishes availability without downloading', async () => {
    const { updates, published } = session()
    await expect(updates.check()).resolves.toMatchObject({ phase: 'available', version: release.version })
    expect(published).toEqual([{ phase: 'available', version: release.version }])
    expect(updates.installer).toBeUndefined()
  })

  it('stays quiet when unpackaged or signed out', async () => {
    const unpackaged = session({ enabled: () => false })
    await expect(unpackaged.updates.check()).resolves.toEqual({ phase: 'idle' })
    expect(unpackaged.published).toEqual([])
    const signedOut = session({ readToken: async () => undefined })
    await expect(signedOut.updates.check()).resolves.toEqual({ phase: 'idle' })
    expect(signedOut.published).toEqual([])
    await expect(signedOut.updates.check(true)).resolves.toMatchObject({ phase: 'error', failedOperation: 'check' })
  })

  it('keeps an automatic probe failure off the indicator and backs off via the returned state', async () => {
    const { updates, published } = session({ lookup: async () => { throw new Error('offline') } })
    await expect(updates.check()).resolves.toMatchObject({ phase: 'error', failedOperation: 'check' })
    expect(published).toEqual([])
    expect(updates.state.phase).toBe('idle')
  })

  it('downloads once, then ignores a later probe until installation', async () => {
    const { updates, published } = session()
    await updates.check()
    await expect(updates.download(release.version)).resolves.toMatchObject({ phase: 'ready', version: release.version })
    expect(updates.installer).toBe(`C:\\tmp\\${release.version}.exe`)
    expect(published.map(state => state.phase)).toEqual(['available', 'downloading', 'downloading', 'verifying', 'ready'])
    await updates.check(true)
    expect(updates.state.phase).toBe('ready')
  })

  it('returns to idle when the installed build is current', async () => {
    const { updates } = session({ lookup: async () => undefined })
    await expect(updates.check()).resolves.toEqual({ phase: 'idle' })
  })
})
