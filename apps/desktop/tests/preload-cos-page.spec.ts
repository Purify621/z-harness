import { afterEach, describe, expect, it, vi } from 'vitest'

describe('COS page preload', () => {
  afterEach(() => {
    process.argv = process.argv.filter(item => !item.startsWith('--dsh-cos-token='))
    vi.resetModules()
    vi.unstubAllGlobals()
  })

  it('stores the token in the page format before scripts run', async () => {
    const setItem = vi.fn()
    vi.stubGlobal('localStorage', { setItem })
    process.argv.push('--dsh-cos-token=session-token')
    await import('../src/preload-cos-page.ts')
    expect(setItem).toHaveBeenCalledWith('cos_token', 'session-token|String')
  })

  it('leaves storage unchanged when the shell did not pass a token', async () => {
    const setItem = vi.fn()
    vi.stubGlobal('localStorage', { setItem })
    await import('../src/preload-cos-page.ts')
    expect(setItem).not.toHaveBeenCalled()
  })
})
