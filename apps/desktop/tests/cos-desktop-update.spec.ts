import { createHash } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { downloadZhijieInstaller, findZhijieUpdate, selectZhijieRelease } from '../src/cos-desktop-update.ts'

const origin = 'http://10.10.0.225:30000'
const exe = Buffer.from('installer-bytes')

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('Zhijie desktop update', () => {
  it('keeps the newest Zhijie semver and ignores other clients', () => {
    const release = selectZhijieRelease('0.2.3-alpha.4', [
      { clientType: 'APP', versionCode: '9.0.0', appFile: [{ fileId: 'app' }] },
      { clientType: 'ZHIJIE', versionCode: '0.2.3-alpha.3', appFile: [{ fileId: 'old' }] },
      { clientType: 'ZHIJIE', versionCode: '0.2.4', description: '修复会话', sha256: 'abc', appFile: '[{"fileId":"new.exe","name":"zharness.exe"}]' },
    ])
    expect(release).toEqual({
      version: '0.2.4',
      description: '修复会话',
      sha256: 'abc',
      fileId: 'new.exe',
      fileName: 'zharness.exe',
    })
    expect(selectZhijieRelease('0.2.4', [
      { clientType: 'ZHIJIE', versionCode: '0.2.4', appFile: [{ fileId: 'same' }] },
    ])).toBeUndefined()
  })

  it('reads the version list from the login origin', async () => {
    const fetchImpl: typeof fetch = async (input, init) => {
      const request = new Request(input, init)
      expect(request.url).toBe(`${origin}/api/app/AppVersion/getList`)
      expect(new Headers(init?.headers).get('Authorization')).toBe('token-1')
      const body = JSON.parse(await request.text()) as { clientType: string }
      expect(body.clientType).toBe('ZHIJIE')
      return jsonResponse({
        code: 200,
        data: { list: [{ clientType: 'ZHIJIE', versionCode: '0.2.5', appFile: [{ fileId: 'pack' }] }] },
      })
    }
    await expect(findZhijieUpdate(origin, 'token-1', '0.2.3-alpha.4', fetchImpl)).resolves.toMatchObject({ version: '0.2.5', fileId: 'pack' })
  })

  it('distinguishes invalid release metadata from a request failure', async () => {
    const malformed: typeof fetch = async () => jsonResponse({ code: 200, data: {} })
    await expect(findZhijieUpdate(origin, 'token-1', '0.2.3-alpha.4', malformed))
      .rejects.toMatchObject({ name: 'CosError', code: 'COS_UPDATE_INVALID_RESPONSE', message: '没有读到版本列表' })
    const failed: typeof fetch = async () => jsonResponse(null, 500)
    await expect(findZhijieUpdate(origin, 'token-1', '0.2.3-alpha.4', failed))
      .rejects.toMatchObject({ name: 'CosError', code: 'COS_UPDATE_REQUEST_FAILED', message: '检查更新失败' })
  })

  it('rejects an installer whose downloaded bytes do not match its published checksum', async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new Request(input).url
      if (url.includes('/api/file/Download/appinstaller/')) {
        return jsonResponse({ code: 200, data: { url: '/api/file/Download?encryption=ticket' } })
      }
      return new Response(exe)
    }
    await expect(downloadZhijieInstaller(origin, 'token-1', {
      version: '0.2.5', description: '', sha256: '0'.repeat(64), fileId: 'pack id', fileName: 'zharness.exe',
    }, fetchImpl)).rejects.toMatchObject({ name: 'CosError', code: 'COS_UPDATE_INTEGRITY_MISMATCH', message: '安装包校验不一致' })
  })

  it('downloads the installer through the COS file ticket and checks SHA-256', async () => {
    const sha256 = createHash('sha256').update(exe).digest('hex')
    const fetchImpl: typeof fetch = async (input) => {
      const url = new Request(input).url
      if (url.includes('/api/file/Download/appinstaller/')) {
        return jsonResponse({ code: 200, data: { url: '/api/file/Download?encryption=ticket' } })
      }
      expect(url).toBe(`${origin}/api/file/Download?encryption=ticket`)
      return new Response(exe, { headers: { 'content-length': String(exe.length) } })
    }
    const seen: Array<[number, number | undefined]> = []
    const path = await downloadZhijieInstaller(origin, 'token-1', {
      version: '0.2.5', description: '', sha256: `  ${sha256.toUpperCase()} \n`, fileId: 'pack id', fileName: 'zharness.exe',
    }, fetchImpl, (received, total) => { seen.push([received, total]) })
    try {
      expect(readFileSync(path).equals(exe)).toBe(true)
      expect(seen.at(-1)).toEqual([exe.length, exe.length])
    } finally {
      rmSync(path, { force: true })
    }
  })
})
