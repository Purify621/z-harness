import { Context } from '@deepseek-ai/cordis'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseDocument } from 'yaml'
import { clearStoredSession, ensureQwenApiKey, prepareJsonCosSession, readStoredSession, syncCosTokenCredential, writeStoredSession, type CosSession } from '../../../../apps/desktop/src/cos-api.ts'
import { LocalCredentialProvider, parseCredentialsDocument } from '../src/index.ts'

const COS = credentialRef('COS_TOKEN')
const QWEN = credentialRef('QWEN_API_KEY')
const OTHER = credentialRef('OTHER_KEY')
const tokenA = 'Bearer ' + 'a'.repeat(391)
const tokenB = 'Bearer ' + 'b'.repeat(491)
const homes: string[] = []
const session = (userId: string, token: string): CosSession => ({
  userId, userAccount: userId, userName: 'Synthetic', headIcon: '', departmentName: '', organizeName: '', token,
})
const yamlPath = (home: string) => join(home, '.credentials.yaml')
const jsonPath = (home: string) => join(home, 'cos-user.json')
const neighbor = '  QWEN_API_KEY: synthetic-qwen\n  OTHER_KEY: synthetic-neighbor\nrecords:\n  mock/test:\n    kind: grant\n    payload: { version: 1 }\nforeign: 9007199254740993\n'
const prefix = 'version: 1\nrefs:\n'
const original = prefix + '  COS_TOKEN: ' + JSON.stringify(tokenA) + '\n' + neighbor

async function fixture(text?: string): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'zjh-json-session-'))
  homes.push(home)
  if (text !== undefined) await writeFile(yamlPath(home), text, { mode: 0o600 })
  return home
}
async function doc(home: string) { return parseCredentialsDocument(await readFile(yamlPath(home), 'utf8'), 'synthetic') }
async function withProvider(home: string, run: (ctx: Context) => Promise<void>) {
  const ctx = new Context()
  const fiber = ctx.plugin(LocalCredentialProvider, { path: yamlPath(home), dshHome: home, watch: false })
  try { await fiber; await run(ctx) } finally { await fiber.dispose() }
}
function productHost(userId: string) {
  vi.stubEnv('DSH_ZJH_COS_JSON_AUTH', '1')
  vi.stubEnv('DSH_ZJH_USER_ID', userId)
}
afterEach(async () => {
  vi.unstubAllEnvs()
  while (homes.length) await rm(homes.pop()!, { recursive: true, force: true })
})

describe('COS-only JSON migration and product Host resolution', () => {
  it('retires the legacy COS ref, keeps non-COS credentials and account data, then forces a single fresh login', async () => {
    const home = await fixture(original)
    await writeFile(jsonPath(home), JSON.stringify(session('a', tokenA)), { mode: 0o600 })
    const data = join(home, 'users', 'a')
    await mkdir(data, { recursive: true })
    await writeFile(join(data, 'history-example'), 'unchanged')
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    expect(await readStoredSession(home)).toBeUndefined()
    const newDoc = await doc(home)
    expect(newDoc.refs.has(COS)).toBe(false)
    expect(newDoc.refs.get(QWEN)).toBe('synthetic-qwen')
    expect(newDoc.refs.get(OTHER)).toBe('synthetic-neighbor')
    expect(newDoc.records.get('mock/test')).toEqual({ kind: 'grant', payload: { version: 1 } })
    expect(parseDocument(await readFile(yamlPath(home), 'utf8'), { intAsBigInt: true }).get('foreign')).toBe(9007199254740993n)
    expect(await readFile(join(data, 'history-example'), 'utf8')).toBe('unchanged')
    const backups = (await readdir(home)).filter(name => name.endsWith('.bak'))
    expect(backups).toHaveLength(1)
    expect(await readFile(join(home, backups[0]!), 'utf8')).toBe(original)
    await writeStoredSession(home, session('a', tokenB))
    const json = JSON.parse(await readFile(jsonPath(home), 'utf8')) as { authStorageVersion?: unknown }
    expect(json.authStorageVersion).toBe(2)
    const yamlBefore = await readFile(yamlPath(home), 'utf8')
    expect(await prepareJsonCosSession(home)).toEqual(session('a', tokenB))
    expect(await readFile(yamlPath(home), 'utf8')).toBe(yamlBefore)
    expect((await readdir(home)).filter(name => name.endsWith('.bak'))).toHaveLength(1)
  })

  it('recovers the known different-token folded-tail defect, without reading the old token as authentication', async () => {
    const folded = parseDocument(prefix + '  COS_TOKEN: ' + JSON.stringify(tokenA) + '\n' + neighbor).toString()
    expect(folded).toMatch(/COS_TOKEN:[^\n]*\n {4}\S/u)
    const corrupt = folded.replace(/^  COS_TOKEN:.*$/mu, '  COS_TOKEN: ' + JSON.stringify(tokenB))
    expect(() => parseCredentialsDocument(corrupt, 'synthetic')).toThrow()
    const home = await fixture(corrupt)
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    expect((await doc(home)).refs.has(COS)).toBe(false)
    expect((await doc(home)).refs.get(OTHER)).toBe('synthetic-neighbor')
    expect((await doc(home)).records.size).toBe(1)
    const backups = (await readdir(home)).filter(name => name.endsWith('.bak'))
    expect(backups).toHaveLength(1)
    expect(await readFile(join(home, backups[0]!), 'utf8')).toBe(corrupt)
  })

  it.each([
    ['COS first', '  COS_TOKEN: ' + JSON.stringify(tokenA) + '\n  QWEN_API_KEY: sk-synthetic\n'],
    ['COS after Qwen', '  QWEN_API_KEY: sk-synthetic\n  COS_TOKEN: ' + JSON.stringify(tokenA) + '\n'],
    ['COS only', '  COS_TOKEN: ' + JSON.stringify(tokenA) + '\n'],
  ])('repairs signed-out orphan fragments from legacy line deletion (%s)', async (_label, entries) => {
    const records = 'records:\n  mock/test:\n    kind: grant\n    payload: { version: 1 }\n'
    const folded = parseDocument(prefix + entries + records).toString()
    expect(folded).toMatch(/COS_TOKEN:[^\n]*\n {4}\S/u)
    // Match the actual old release's clearCosTokenCredential line replacement.
    const damaged = folded.replace(/^[ \t]*COS_TOKEN:.*(?:\r?\n|$)/gmu, '')
    const home = await fixture(damaged.replace(/\n/gu, '\r\n'))
    const originalBytes = await readFile(yamlPath(home), 'utf8')
    if (_label === 'COS after Qwen') {
      expect(parseCredentialsDocument(damaged, 'synthetic').refs.get(QWEN)).not.toBe('sk-synthetic')
    }
    // No prior session is necessary to identify this narrow old sign-out defect.
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    expect((await doc(home)).refs.has(COS)).toBe(false)
    expect((await doc(home)).records.get('mock/test')).toEqual({ kind: 'grant', payload: { version: 1 } })
    expect((await doc(home)).refs.get(QWEN)).toBe(entries.includes('QWEN') ? 'sk-synthetic' : undefined)
    await ensureQwenApiKey(home, 'new-default')
    expect((await doc(home)).refs.get(QWEN)).toBe(entries.includes('QWEN') ? 'sk-synthetic' : 'new-default')
    const backups = (await readdir(home)).filter(name => name.endsWith('.bak'))
    expect(backups).toHaveLength(1)
    expect(await readFile(join(home, backups[0]!), 'utf8')).toBe(originalBytes)
    await writeStoredSession(home, session('a', tokenB))
    expect(await prepareJsonCosSession(home)).toEqual(session('a', tokenB))
  })

  it('recovers a shorter legacy token with only one folded tail line', async () => {
    const short = 'Bearer ' + 'x'.repeat(70)
    const folded = parseDocument(prefix + '  COS_TOKEN: ' + JSON.stringify(short) + '\n  QWEN_API_KEY: sk-synthetic\n').toString()
    expect(folded).toMatch(/COS_TOKEN:[^\n]*\n {4}[^\n]*"\n/u)
    for (const replacement of ['', '  COS_TOKEN: ' + JSON.stringify(tokenB) + '\n']) {
      const damaged = folded.replace(/^[ \t]*COS_TOKEN:.*(?:\r?\n|$)/gmu, replacement)
      const home = await fixture(damaged)
      expect(await prepareJsonCosSession(home)).toBeUndefined()
      expect((await doc(home)).refs.has(COS)).toBe(false)
      expect((await doc(home)).refs.get(QWEN)).toBe('sk-synthetic')
    }
  })

  it('recovers a canonical orphan after a complete quoted unrelated credential without modifying it', async () => {
    const folded = parseDocument(prefix + '  OTHER_KEY: "quoted value"\n  COS_TOKEN: ' + JSON.stringify(tokenA) + '\n').toString()
    const damaged = folded.replace(/^[ \t]*COS_TOKEN:.*(?:\r?\n|$)/gmu, '')
    const home = await fixture(damaged)
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    expect((await doc(home)).refs.get(OTHER)).toBe('quoted value')
    expect((await doc(home)).refs.has(COS)).toBe(false)
  })

  it('does not silently admit a non-canonical detached tail as part of a Qwen key', async () => {
    const malformed = prefix + '  QWEN_API_KEY: sk-synthetic\n    unverified\\\n    tail"\n'
    const home = await fixture(malformed)
    await expect(prepareJsonCosSession(home)).rejects.toThrow('unverified legacy token fragment')
    expect(await readFile(yamlPath(home), 'utf8')).toBe(malformed)
  })

  it('does not guess at a canonical orphan following an unrelated credential', async () => {
    const folded = parseDocument(prefix + '  OTHER_KEY: original-key\n  COS_TOKEN: ' + JSON.stringify(tokenA) + '\n').toString()
    const damaged = folded.replace(/^[ \t]*COS_TOKEN:.*(?:\r?\n|$)/gmu, '')
    const home = await fixture(damaged)
    const oldJson = JSON.stringify(session('a', tokenA))
    await writeFile(jsonPath(home), oldJson, { mode: 0o600 })
    await expect(prepareJsonCosSession(home)).rejects.toThrow('unverified legacy token fragment')
    expect(await readFile(yamlPath(home), 'utf8')).toBe(damaged)
    expect(await readFile(jsonPath(home), 'utf8')).toBe(oldJson)
    expect((await readdir(home)).filter(name => name.endsWith('.bak'))).toHaveLength(0)
  })

  it('does not mistake a valid long quoted non-COS value for a legacy orphan', async () => {
    const valid = parseDocument(prefix + '  OTHER_KEY: ' + JSON.stringify(tokenA) + '\n').toString()
    const home = await fixture(valid)
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    expect(await readFile(yamlPath(home), 'utf8')).toBe(valid)
    expect((await doc(home)).refs.get(OTHER)).toBe(tokenA)
  })

  it('upgrades the earliest JSON-only login with no YAML COS and preserves all legacy account data paths', async () => {
    const yaml = prefix + '  QWEN_API_KEY: sk-synthetic\n'
    const home = await fixture(yaml)
    await writeFile(jsonPath(home), JSON.stringify(session('a', tokenA)), { mode: 0o600 })
    const remembered = JSON.stringify({ account: 'a' })
    await writeFile(join(home, 'cos-account.json'), remembered, { mode: 0o600 })
    for (const userId of ['a', 'b']) {
      for (const kind of ['sessions', 'storages', 'cache', 'materials', 'memory']) {
        const folder = join(home, 'users', userId, kind)
        await mkdir(folder, { recursive: true })
        await writeFile(join(folder, 'old-data'), userId + ':' + kind)
      }
    }
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    expect(await readStoredSession(home)).toBeUndefined()
    expect(await readFile(yamlPath(home), 'utf8')).toBe(yaml)
    expect(await readFile(join(home, 'cos-account.json'), 'utf8')).toBe(remembered)
    await writeStoredSession(home, session('a', tokenB))
    expect(await prepareJsonCosSession(home)).toEqual(session('a', tokenB))
    for (const userId of ['a', 'b']) {
      for (const kind of ['sessions', 'storages', 'cache', 'materials', 'memory']) {
        expect(await readFile(join(home, 'users', userId, kind, 'old-data'), 'utf8')).toBe(userId + ':' + kind)
      }
    }
  })

  it('migrates the historical flat credential document and retires only COS', async () => {
    const flat = 'QWEN_API_KEY: sk-synthetic\nCOS_TOKEN: old-token\nOTHER_KEY: other-key\n'
    const home = await fixture(flat)
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    const migrated = await doc(home)
    expect(migrated.refs.get(QWEN)).toBe('sk-synthetic')
    expect(migrated.refs.get(OTHER)).toBe('other-key')
    expect(migrated.refs.has(COS)).toBe(false)
    const backups = (await readdir(home)).filter(name => name.endsWith('.bak'))
    expect(backups).toHaveLength(1)
    expect(await readFile(join(home, backups[0]!), 'utf8')).toBe(flat)
  })

  it.each(['refs:\n', 'refs: null\n', 'refs: {}\n', ''])('initializes an admitted empty reference map (%j)', async (refs) => {
    const home = await fixture('version: 1\n' + refs + 'records:\n  mock/test:\n    kind: grant\n    payload: {}\n')
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    await ensureQwenApiKey(home, 'sk-fresh')
    const current = await doc(home)
    expect(current.refs.get(QWEN)).toBe('sk-fresh')
    expect(current.refs.has(COS)).toBe(false)
    expect(current.records.get('mock/test')).toEqual({ kind: 'grant', payload: {} })
  })

  it('refuses unrelated malformed fields and leaves the original JSON and YAML intact', async () => {
    const broken = prefix + '  COS_TOKEN: ' + JSON.stringify(tokenA) + '\n  OTHER_KEY: [\n'
    const home = await fixture(broken)
    const oldJson = JSON.stringify(session('a', tokenA))
    await writeFile(jsonPath(home), oldJson, { mode: 0o600 })
    await expect(prepareJsonCosSession(home)).rejects.toThrow()
    expect(await readFile(yamlPath(home), 'utf8')).toBe(broken)
    expect(await readFile(jsonPath(home), 'utf8')).toBe(oldJson)
  })

  it('uses JSON for COS and YAML for every other credential; never falls back to stale COS YAML/env', async () => {
    const home = await fixture(original)
    productHost('a')
    vi.stubEnv('COS_TOKEN', 'stale-env-token')
    await withProvider(home, async (ctx) => {
      expect(await resolveCredentialRef(ctx, COS)).toBeUndefined()
      expect(await ctx.credentials.describe(COS)).toMatchObject({ configured: false, writable: false })
      expect(await resolveCredentialRef(ctx, QWEN)).toBe('synthetic-qwen')
      await writeStoredSession(home, session('a', tokenB))
      expect(await resolveCredentialRef(ctx, COS)).toBe(tokenB)
      expect(await ctx.credentials.describe(COS)).toMatchObject({ configured: true, writable: false, source: 'product-session' })
      await expect(ctx.credentials.set(COS, 'wrong-write')).rejects.toThrow()
      await expect(ctx.credentials.unset(COS)).rejects.toThrow()
      await ctx.credentials.set(OTHER, 'new-neighbor')
      expect(await resolveCredentialRef(ctx, OTHER)).toBe('new-neighbor')
      expect((await doc(home)).refs.get(COS)).toBe(tokenA)
      await clearStoredSession(home)
      expect(await resolveCredentialRef(ctx, COS)).toBeUndefined()
      await writeStoredSession(home, session('b', tokenA))
      expect(await resolveCredentialRef(ctx, COS)).toBeUndefined()
    })
    productHost('b')
    await withProvider(home, async (ctx) => { expect(await resolveCredentialRef(ctx, COS)).toBe(tokenA) })
  })

  it('fresh-install and restart preserve JSON-only storage and reject malformed or wrong-account data', async () => {
    const home = await fixture()
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    await ensureQwenApiKey(home, 'synthetic-qwen')
    await writeStoredSession(home, session('a', tokenA))
    const bytes = await readFile(yamlPath(home), 'utf8')
    productHost('a')
    await withProvider(home, async (ctx) => {
      expect(await resolveCredentialRef(ctx, COS)).toBe(tokenA)
      await writeStoredSession(home, session('a', tokenB))
      expect(await resolveCredentialRef(ctx, COS)).toBe(tokenB)
      expect(await readFile(yamlPath(home), 'utf8')).toBe(bytes)
      await writeFile(jsonPath(home), '{"token":', { mode: 0o600 })
      expect(await resolveCredentialRef(ctx, COS)).toBeUndefined()
    })
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    expect((await doc(home)).refs.has(COS)).toBe(false)
  })

  it('allows legacy readers to read the JSON profile, and safely remigrates after returning from a legacy version', async () => {
    const home = await fixture(original)
    await prepareJsonCosSession(home)
    await writeStoredSession(home, session('a', tokenB))
    const json = JSON.parse(await readFile(jsonPath(home), 'utf8')) as { userId?: unknown; token?: unknown }
    // The legacy reader accepts the old fields and ignores the version field.
    expect(json.userId).toBe('a')
    expect(json.token).toBe(tokenB)
    await syncCosTokenCredential(home, tokenB) // simulate the old app restoring its YAML projection
    await writeFile(jsonPath(home), JSON.stringify(session('a', tokenB)), { mode: 0o600 }) // old app drops stamp
    expect(await prepareJsonCosSession(home)).toBeUndefined()
    expect((await doc(home)).refs.has(COS)).toBe(false)
    expect((await doc(home)).refs.get(QWEN)).toBe('synthetic-qwen')
  })

  it('leaves the official provider behavior unchanged when the product mode is not enabled', async () => {
    const home = await fixture(original)
    vi.stubEnv('DSH_ZJH_COS_JSON_AUTH', undefined)
    await withProvider(home, async (ctx) => {
      expect(await resolveCredentialRef(ctx, COS)).toBe(tokenA)
      await ctx.credentials.set(COS, tokenB)
      expect(await resolveCredentialRef(ctx, COS)).toBe(tokenB)
    })
  })
})
