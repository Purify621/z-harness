import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { clearCosTokenCredential, clearStoredSession, cosPageNavigationAllowed, cosPageTokenArgument, ensureQwenApiKey, loginCos, productUserView, readProductServices, readRememberedAccount, readStoredSession, restoreCosSession, sessionDirectoryId, syncCosTokenCredential, writeRememberedAccount, writeStoredSession, type CosSession } from '../src/cos-api.ts'

const origin = 'http://10.10.0.231:30000'
const webOrigin = 'http://10.10.0.231:3008'
const profile = {
  userId: '772903953703683397',
  userAccount: 'ZZ009',
  userName: '樊登乐',
  headIcon: '/api/file/Image/userAvatar/a.jpeg',
  departmentName: '智变项目部',
  organizeName: '浙江江山变压器/智变项目部',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('COS login', () => {
  const homes: string[] = []
  afterEach(() => {
    for (const home of homes) rmSync(home, { recursive: true, force: true })
    homes.length = 0
  })

  it('reads the checkout service file', async () => {
    const services = await readProductServices()
    expect(services.cosOrigin).toBe(origin)
    expect(services.cosWebOrigin).toBe(webOrigin)
    expect(services.qwenApiKey.startsWith('sk-')).toBe(true)
  })

  it('keeps the embedded page on the COS web origin and passes the token as one argument', () => {
    expect(cosPageTokenArgument('abc.def')).toBe('--dsh-cos-token=abc.def')
    expect(() => cosPageTokenArgument('line\nbreak')).toThrow('COS token cannot be passed to the embedded page')
    expect(cosPageNavigationAllowed('http://10.10.0.225/home', 'http://10.10.0.225')).toBe(true)
    expect(cosPageNavigationAllowed('http://evil.test/', 'http://10.10.0.225')).toBe(false)
    expect(cosPageNavigationAllowed('http://user:pw@10.10.0.225/', 'http://10.10.0.225')).toBe(false)
  })

  it('stores the Qwen key once', async () => {
    const home = mkdtempSync(join(tmpdir(), 'zjh-cred-'))
    homes.push(home)
    await ensureQwenApiKey(home, 'sk-test')
    await ensureQwenApiKey(home, 'sk-other')
    expect(readFileSync(join(home, '.credentials.yaml'), 'utf8')).toBe('version: 1\nrefs:\n  QWEN_API_KEY: sk-test\n')
  })

  it('logs in and restores a token without keeping the password', async () => {
    const calls: string[] = []
    const fetchImpl: typeof fetch = async (input, init) => {
      const request = new Request(input, init)
      const url = request.url
      calls.push(url)
      if (url.endsWith('/Login')) {
        const params = new URLSearchParams(await request.text())
        expect(params.get('grant_type')).toBe('password')
        expect(params.get('account')).toBe('ZZ009')
        expect(params.get('password')).toBe(createHash('md5').update('secret', 'utf8').digest('hex'))
        return jsonResponse({ code: 200, data: { token: 'token-1' } })
      }
      expect(url).toBe(`${origin}/api/oauth/CurrentUser`)
      expect(new Headers(init?.headers).get('Authorization')).toBe('token-1')
      return jsonResponse({ code: 200, data: { menuList: [], userInfo: profile } })
    }
    const session = await loginCos(origin, 'ZZ009', 'secret', fetchImpl)
    expect(session.token).toBe('token-1')
    expect(session.userName).toBe('樊登乐')
    expect(JSON.stringify(session)).not.toContain('secret')
    const home = mkdtempSync(join(tmpdir(), 'zjh-session-'))
    homes.push(home)
    await writeStoredSession(home, session)
    const stored = await readStoredSession(home)
    expect(stored?.userAccount).toBe('ZZ009')
    const restored = await restoreCosSession(origin, session, fetchImpl)
    expect(restored?.departmentName).toBe('智变项目部')
    expect(calls).toHaveLength(3)
  })

  it('preserves native COS failure messages and machine-readable failure classes', async () => {
    expect(() => cosPageTokenArgument('line\nbreak')).toThrow(
      expect.objectContaining({ name: 'CosError', code: 'COS_TOKEN_INVALID', message: 'COS token cannot be passed to the embedded page' }),
    )
    expect(() => sessionDirectoryId('../other')).toThrow(
      expect.objectContaining({ name: 'CosError', code: 'COS_USER_ID_INVALID' }),
    )
    const fetchImpl: typeof fetch = async () => jsonResponse({ code: 600, msg: '登录过期' })
    await expect(loginCos(origin, 'ZZ009', 'secret', fetchImpl))
      .rejects.toMatchObject({ name: 'CosError', code: 'COS_LOGIN_REJECTED', message: '登录过期' })
    const malformed: typeof fetch = async () => jsonResponse(null)
    await expect(loginCos(origin, 'ZZ009', 'secret', malformed))
      .rejects.toMatchObject({ name: 'CosError', code: 'COS_LOGIN_INVALID_RESPONSE', message: '登录失败' })
  })

  it('drops a rejected stored token', async () => {
    const fetchImpl: typeof fetch = async () => jsonResponse({ code: 600, msg: '登录过期' })
    const session: CosSession = { ...profile, token: 'old' }
    expect(await restoreCosSession(origin, session, fetchImpl)).toBeUndefined()
  })

  it('accepts a numeric user id as a session directory', () => {
    expect(sessionDirectoryId(profile.userId)).toBe(profile.userId)
    expect(() => { sessionDirectoryId('../other') }).toThrow(/session directory/)
  })

  it('builds a sidebar view without the token and drops a non-HTTP avatar', () => {
    expect(productUserView(profile, origin)).toEqual({
      userName: '樊登乐', userAccount: 'ZZ009', departmentName: '智变项目部',
      avatarUrl: `${origin}${profile.headIcon}`,
    })
    expect(productUserView({ ...profile, headIcon: 'https://cdn.example/a.jpeg' }, origin).avatarUrl).toBe('https://cdn.example/a.jpeg')
    expect(productUserView({ ...profile, headIcon: 'javascript:alert(1)' }, origin).avatarUrl).toBe('')
  })

  it('removes the stored session and leaves a missing file alone', async () => {
    const home = mkdtempSync(join(tmpdir(), 'zjh-session-'))
    homes.push(home)
    await writeStoredSession(home, { ...profile, token: 'secret' })
    await clearStoredSession(home)
    expect(await readStoredSession(home)).toBeUndefined()
    await clearStoredSession(home)
  })

  it('remembers only the account', async () => {
    const home = mkdtempSync(join(tmpdir(), 'zjh-account-'))
    homes.push(home)
    expect(await readRememberedAccount(home)).toBeUndefined()
    await writeRememberedAccount(home, 'ZZ009')
    expect(await readRememberedAccount(home)).toBe('ZZ009')
    expect(readFileSync(join(home, 'cos-account.json'), 'utf8')).not.toContain('password')
    await writeRememberedAccount(home, undefined)
    expect(await readRememberedAccount(home)).toBeUndefined()
  })

  it('syncs and clears COS_TOKEN in .credentials.yaml while preserving QWEN_API_KEY', async () => {
    const home = mkdtempSync(join(tmpdir(), 'zjh-cos-cred-'))
    homes.push(home)
    await ensureQwenApiKey(home, 'sk-test')
    await syncCosTokenCredential(home, 'bearer tok-1')
    expect(readFileSync(join(home, '.credentials.yaml'), 'utf8')).toBe(
      'version: 1\nrefs:\n  COS_TOKEN: "bearer tok-1"\n  QWEN_API_KEY: sk-test\n',
    )
    await syncCosTokenCredential(home, 'bearer tok-2')
    expect(readFileSync(join(home, '.credentials.yaml'), 'utf8')).toBe(
      'version: 1\nrefs:\n  COS_TOKEN: "bearer tok-2"\n  QWEN_API_KEY: sk-test\n',
    )
    await clearCosTokenCredential(home)
    expect(readFileSync(join(home, '.credentials.yaml'), 'utf8')).toBe(
      'version: 1\nrefs:\n  QWEN_API_KEY: sk-test\n',
    )
    await expect(syncCosTokenCredential(home, '')).rejects.toThrow('COS token cannot be stored')
    await expect(syncCosTokenCredential(home, 'line\nbreak')).rejects.toThrow('COS token cannot be stored')
  })
})
