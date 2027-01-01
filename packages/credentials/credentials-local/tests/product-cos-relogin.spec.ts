import { Context } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseDocument } from 'yaml'
import {
  clearCosTokenCredential, ensureQwenApiKey, sessionDirectoryId, syncCosTokenCredential,
} from '../../../../apps/desktop/src/cos-api.ts'
import { LocalCredentialProvider, parseCredentialsDocument } from '../src/index.ts'

const COS = credentialRef('COS_TOKEN')
const OTHER = credentialRef('EXTERNAL_TEST_REF')
const TOKEN_A = 'header.' + 'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(20) + '.signature'
const TOKEN_B = 'different.#: token "quoted" \\path [value] *alias true'
const QWEN = 'synthetic-qwen-key'
const homes: string[] = []

afterEach(async () => {
  while (homes.length !== 0) await rm(homes.pop()!, { recursive: true, force: true })
})

async function home(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'rc2-cos-credential-'))
  homes.push(dir)
  return dir
}

function credentialPath(dir: string): string {
  return join(dir, '.credentials.yaml')
}

async function readDocument(dir: string) {
  const path = credentialPath(dir)
  return parseCredentialsDocument(await readFile(path, 'utf8'), path)
}

async function withProvider(dir: string, action: (ctx: Context) => Promise<void>): Promise<void> {
  const ctx = new Context()
  const fiber = ctx.plugin(LocalCredentialProvider, { path: credentialPath(dir), watch: false })
  try {
    await fiber
    await action(ctx)
  } finally {
    await fiber.dispose()
  }
}

const initialText = () =>
  'version: 1\n# unrelated reference comment\nrefs:\n  QWEN_API_KEY: ' + QWEN
  + '\n  COS_TOKEN: ' + JSON.stringify(TOKEN_A)
  + '\nrecords:\n  provider/sample:\n    kind: api-key\n    key: unrelated-record\n'
  + 'foreign: 9007199254740993\n'

describe('desktop COS credential sign-out and relogin against the real Host provider', () => {
  it('removes a whole provider-folded token, boots after sign-out, and boots again with another token', async () => {
    const dir = await home()
    const path = credentialPath(dir)
    await writeFile(path, initialText(), { mode: 0o600 })
    // The official provider modifies another reference in the document, reserializing
    // the long quoted COS scalar the product previously wrote on one line.
    await withProvider(dir, async (ctx) => {
      expect(await ctx.credentials.resolve(COS)).toEqual({ value: TOKEN_A, source: 'file' })
      await ctx.credentials.set(OTHER, 'unrelated-reference')
    })
    const folded = await readFile(path, 'utf8')
    expect(folded).toMatch(/COS_TOKEN:[^\n]*\n {4}\S/u)
    expect((await readDocument(dir)).refs.get(COS)).toBe(TOKEN_A)
    const before = await readDocument(dir)

    await clearCosTokenCredential(dir)
    const signedOut = await readDocument(dir)
    expect(signedOut.refs.has(COS)).toBe(false)
    expect(signedOut.refs.get(OTHER)).toBe('unrelated-reference')
    expect(signedOut.refs.get('QWEN_API_KEY')).toBe(QWEN)
    expect(signedOut.records).toEqual(before.records)
    await withProvider(dir, async (ctx) => {
      expect(await ctx.credentials.resolve(COS)).toBeUndefined()
      expect(await ctx.credentials.resolve(OTHER)).toEqual({ value: 'unrelated-reference', source: 'file' })
    })

    await ensureQwenApiKey(dir, 'must-not-overwrite')
    await syncCosTokenCredential(dir, TOKEN_B)
    await withProvider(dir, async (ctx) => {
      expect(await ctx.credentials.resolve(COS)).toEqual({ value: TOKEN_B, source: 'file' })
      expect(await ctx.credentials.resolve(OTHER)).toEqual({ value: 'unrelated-reference', source: 'file' })
    })
    const next = await readFile(path, 'utf8')
    const final = await readDocument(dir)
    expect(final.records).toEqual(before.records)
    expect(final.refs.get('QWEN_API_KEY')).toBe(QWEN)
    expect(next).toContain('# unrelated reference comment')
    expect(parseDocument(next, { intAsBigInt: true }).get('foreign')).toBe(9007199254740993n)
  })

  it('replaces a folded token in place, preserving its neighbors and unknown fields', async () => {
    const dir = await home()
    const path = credentialPath(dir)
    await writeFile(path, initialText(), { mode: 0o600 })
    await withProvider(dir, async (ctx) => { await ctx.credentials.set(OTHER, 'neighbor') })
    const before = await readDocument(dir)
    await syncCosTokenCredential(dir, TOKEN_B)
    const after = await readDocument(dir)
    expect(after.refs.get(COS)).toBe(TOKEN_B)
    expect(after.refs.get(OTHER)).toBe('neighbor')
    expect(after.records).toEqual(before.records)
  })

  it('handles empty CRLF refs and YAML-significant scalar strings without changing existing versions', async () => {
    const dir = await home()
    const path = credentialPath(dir)
    await writeFile(path, 'version: 1\r\nrefs: {}\r\n# preserve annotation\r\nforeign: visible\r\n', { mode: 0o600 })
    const specialKey = '# qwen: "looks-like-yaml" *alias'
    await ensureQwenApiKey(dir, specialKey)
    await syncCosTokenCredential(dir, TOKEN_B)
    let document = await readDocument(dir)
    expect(document.refs.get('QWEN_API_KEY')).toBe(specialKey)
    expect(document.refs.get(COS)).toBe(TOKEN_B)
    await clearCosTokenCredential(dir)
    document = await readDocument(dir)
    expect(document.refs.get('QWEN_API_KEY')).toBe(specialKey)
    expect(document.refs.has(COS)).toBe(false)
    const text = await readFile(path, 'utf8')
    expect(text).toContain('# preserve annotation')
    expect(parseDocument(text).get('version')).toBe(1)
    expect(parseDocument(text).get('foreign')).toBe('visible')
  })

  it('does not mutate unrecognized or corrupt documents, nor accept invalid new secret values', async () => {
    const dir = await home()
    const path = credentialPath(dir)
    for (const original of ['version: 99\nrefs: {}\n', 'version: 1\nrefs:\n  OTHER_REF: [\n']) {
      await writeFile(path, original, { mode: 0o600 })
      for (const mutate of [
        () => ensureQwenApiKey(dir, QWEN),
        () => syncCosTokenCredential(dir, TOKEN_B),
        () => clearCosTokenCredential(dir),
      ]) {
        await expect(mutate()).rejects.toThrow()
        expect(await readFile(path, 'utf8')).toBe(original)
      }
    }
    const valid = 'version: 1\nrefs: {}\n'
    await writeFile(path, valid, { mode: 0o600 })
    for (const bad of ['', 'line\nbreak', 'null\0byte']) {
      await expect(syncCosTokenCredential(dir, bad)).rejects.toThrow()
      await expect(ensureQwenApiKey(dir, bad)).rejects.toThrow()
      expect(await readFile(path, 'utf8')).toBe(valid)
    }
  })

  it('coordinates COS and official provider writes and leaves account-owned data untouched', async () => {
    const dir = await home()
    const userA = join(dir, 'users', sessionDirectoryId('synthetic-user-a'))
    const userB = join(dir, 'users', sessionDirectoryId('synthetic-user-b'))
    for (const [user, marker] of [[userA, 'account-a'], [userB, 'account-b']] as const) {
      await mkdir(user, { recursive: true })
      for (const name of ['session', 'search', 'material']) await writeFile(join(user, name), marker)
    }
    await withProvider(dir, async (ctx) => {
      await Promise.all([
        ctx.credentials.set(OTHER, 'concurrent-provider'),
        ensureQwenApiKey(dir, QWEN),
        syncCosTokenCredential(dir, TOKEN_A),
      ])
    })
    const document = await readDocument(dir)
    expect(document.refs.get(OTHER)).toBe('concurrent-provider')
    expect(document.refs.get('QWEN_API_KEY')).toBe(QWEN)
    expect(document.refs.get(COS)).toBe(TOKEN_A)
    await clearCosTokenCredential(dir)
    await syncCosTokenCredential(dir, TOKEN_B)
    for (const name of ['session', 'search', 'material']) {
      expect(await readFile(join(userA, name), 'utf8')).toBe('account-a')
      expect(await readFile(join(userB, name), 'utf8')).toBe('account-b')
    }
  })
})
