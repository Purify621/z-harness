import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseCredentialsDocument } from '@deepseek-ai/dsh-credentials-local'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearCosTokenCredential, clearStoredSession, cosPageNavigationAllowed, cosPageTokenArgument, ensureQwenApiKey, loginCos, productUserView, readProductServices, readRememberedAccount, readStoredSession, restoreCosSession, sessionDirectoryId, syncCosTokenCredential, writeRememberedAccount, writeStoredSession, type CosSession } from '../src/cos-api.ts'

vi.mock('node:crypto', { spy: true })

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

  it('requires explicit reauthentication if the service resolves a saved token to another user', async () => {
    const saved: CosSession = { ...profile, token: 'synthetic-old-token' }
    const fetchImpl: typeof fetch = async () => jsonResponse({ code: 200, data: { userInfo: { ...profile, userId: 'other-user' } } })
    expect(await restoreCosSession(origin, saved, fetchImpl)).toBeUndefined()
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
    expect(parseCredentialsDocument(readFileSync(join(home, '.credentials.yaml'), 'utf8'), 'test').refs.get('COS_TOKEN')).toBe('bearer tok-1')
    await syncCosTokenCredential(home, 'bearer tok-2')
    expect(parseCredentialsDocument(readFileSync(join(home, '.credentials.yaml'), 'utf8'), 'test').refs.get('COS_TOKEN')).toBe('bearer tok-2')
    await clearCosTokenCredential(home)
    expect(readFileSync(join(home, '.credentials.yaml'), 'utf8')).toBe(
      'version: 1\nrefs:\n  QWEN_API_KEY: sk-test\n',
    )
    await expect(syncCosTokenCredential(home, '')).rejects.toThrow('COS token cannot be stored')
    await expect(syncCosTokenCredential(home, 'line\nbreak')).rejects.toThrow('COS token cannot be stored')
  })

  const token = 'Bearer ' + 'a'.repeat(391)
  const header = 'version: 1\nrefs:\n'
  const tail = ('    ' + 'a'.repeat(75) + '\\\n').repeat(5) + '    ' + 'a'.repeat(16) + '"\n'
  const other = '  QWEN_API_KEY: custom\nrecords:\n  mock/test:\n    kind: grant\n    payload: { version: 1 }\n'
  const broken = header + '  COS_TOKEN: "' + token + '"\n' + tail + other

  function fixture(text: string) {
    const home = mkdtempSync(join(tmpdir(), 'cos-restart-'))
    homes.push(home)
    const path = join(home, '.credentials.yaml')
    writeFileSync(path, text, { mode: 0o600 })
    const read = () => readFileSync(path, 'utf8')
    return { home, path, read, parse: () => parseCredentialsDocument(read(), 'test') }
  }

  it('leaves folded tokens untouched on restart and edits the whole value on rotation and sign-out', async () => {
    const folded = header + '  COS_TOKEN: "Bearer \\\n' + tail + other
    const { home, path, read, parse } = fixture(folded)
    const stamp = statSync(path).mtimeMs
    await ensureQwenApiKey(home, 'default')
    await syncCosTokenCredential(home, token)
    expect(read()).toBe(folded)
    expect(statSync(path).mtimeMs).toBe(stamp)
    await syncCosTokenCredential(home, 'b'.repeat(398))
    expect(parse().refs.get('COS_TOKEN')).toBe('b'.repeat(398))
    await clearCosTokenCredential(home)
    expect([...parse().refs]).toEqual([['QWEN_API_KEY', 'custom']])
    expect(parse().records.size).toBe(1)
  })

  it('backs up duplicate continuations once and preserves the other credentials across launches', async () => {
    const { home, parse } = fixture(broken)
    for (let i = 0; i < 2; i++) {
      await ensureQwenApiKey(home, 'default')
      await syncCosTokenCredential(home, token)
      expect(parse().refs.get('COS_TOKEN')).toBe(token)
      expect(parse().refs.get('QWEN_API_KEY')).toBe('custom')
      expect(parse().records.get('mock/test')).toEqual({ kind: 'grant', payload: { version: 1 } })
    }
    const backups = readdirSync(home).filter(name => name.endsWith('.bak'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(home, backups[0]!), 'utf8')).toBe(broken)
  })

  it('refuses unrelated damage or a different token suffix without rewriting or logging values', async () => {
    for (const original of [broken.replace('    a', '    x'), broken + 'bad: [', 'version: 1\nrefs:\n  KEY: []\n']) {
      const { home, read } = fixture(original)
      const attempt = ensureQwenApiKey(home, 'default')
      await expect(attempt).rejects.toMatchObject({ code: 'DESKTOP_INVALID_CREDENTIALS' })
      await expect(attempt).rejects.not.toThrow(token)
      expect(read()).toBe(original)
      expect(readdirSync(home)).toEqual(['.credentials.yaml'])
    }
  })

  it('migrates flat references even when the configured Qwen key needs no update', async () => {
    const { home, read, parse } = fixture('QWEN_API_KEY: custom\nCOS_TOKEN: previous\nOTHER: "001"\n')
    await ensureQwenApiKey(home, 'default')
    expect(Object.fromEntries(parse().refs)).toEqual({ QWEN_API_KEY: 'custom', COS_TOKEN: 'previous', OTHER: '001' })
    const migrated = read()
    await syncCosTokenCredential(home, 'previous')
    expect(read()).toBe(migrated)
  })

  it('adds a missing Qwen key while migrating flat references', async () => {
    const { home, parse } = fixture('OTHER: custom\n')
    await ensureQwenApiKey(home, 'default')
    expect(Object.fromEntries(parse().refs)).toEqual({ OTHER: 'custom', QWEN_API_KEY: 'default' })
  })

  it('leaves both files untouched when the recovery backup already exists', async () => {
    const { home, path, read } = fixture(broken)
    const id = randomUUID()
    const backup = `${path}.${id}.bak`
    writeFileSync(backup, 'previous backup')
    vi.mocked(randomUUID).mockReturnValueOnce(id)
    await expect(ensureQwenApiKey(home, 'default')).rejects.toMatchObject({ code: 'EEXIST' })
    expect(read()).toBe(broken)
    expect(readFileSync(backup, 'utf8')).toBe('previous backup')
  })

  it('refuses a stale file even after making an exact recovery backup', async () => {
    const { home, path, read } = fixture(broken)
    const replacement = 'version: 1\nrefs:\n  QWEN_API_KEY: external-editor\n'
    const id = randomUUID()
    vi.mocked(randomUUID).mockImplementationOnce(() => {
      writeFileSync(path, replacement, { mode: 0o600 })
      return id
    })
    await expect(ensureQwenApiKey(home, 'default')).rejects.toMatchObject({ code: 'DESKTOP_INVALID_CREDENTIALS' })
    expect(read()).toBe(replacement)
    expect(readFileSync(`${path}.${id}.bak`, 'utf8')).toBe(broken)
  })

  it('refuses to rotate a COS anchor that also changes another ref or unknown field', async () => {
    for (const original of [
      'version: 1\nrefs:\n  COS_TOKEN: &shared old\n  OTHER: *shared\n',
      'version: 1\nrefs:\n  COS_TOKEN: &shared old\nforeign: *shared\n',
    ]) {
      const { home, read } = fixture(original)
      await expect(syncCosTokenCredential(home, 'new')).rejects.toMatchObject({ code: 'DESKTOP_INVALID_CREDENTIALS' })
      expect(read()).toBe(original)
    }
  })

  it('refuses invalid UTF-8 without altering the original bytes', async () => {
    const { home, path } = fixture('')
    const bytes = Buffer.from([0xff, 0xfe, 0xfd])
    writeFileSync(path, bytes, { mode: 0o600 })
    await expect(ensureQwenApiKey(home, 'default')).rejects.toMatchObject({ code: 'DESKTOP_INVALID_CREDENTIALS' })
    expect(readFileSync(path)).toEqual(bytes)
  })

  it('repairs a proven duplicate continuation with CRLF and privately backs up exact bytes', async () => {
    const original = broken.replaceAll('\n', '\r\n')
    const { home, parse } = fixture(original)
    await ensureQwenApiKey(home, 'default')
    expect(parse().refs.get('COS_TOKEN')).toBe(token)
    expect(parse().refs.get('QWEN_API_KEY')).toBe('custom')
    const backup = readdirSync(home).find(name => name.endsWith('.bak'))
    expect(backup).toBeDefined()
    expect(readFileSync(join(home, backup!), 'utf8')).toBe(original)
  })

  it('serializes concurrent seed and token updates without dropping either value', async () => {
    const { home, parse } = fixture('version: 1\nrefs: {}\n')
    await Promise.all([ensureQwenApiKey(home, 'default'), syncCosTokenCredential(home, 'a: $&')])
    expect(Object.fromEntries(parse().refs)).toEqual({ QWEN_API_KEY: 'default', COS_TOKEN: 'a: $&' })
  })
})
