import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureQwenApiKey, syncCosTokenCredential } from '../../../../apps/desktop/src/cos-api.ts'
import { parseCredentialsDocument } from '../src/index.ts'

const homes: string[] = []
afterEach(async () => {
  while (homes.length !== 0) await rm(homes.pop()!, { recursive: true, force: true })
})

async function fixture(text?: string) {
  const home = await mkdtemp(join(tmpdir(), 'cos-credential-safety-'))
  homes.push(home)
  const path = join(home, '.credentials.yaml')
  if (text !== undefined) await writeFile(path, text, { mode: 0o600 })
  const read = () => readFile(path, 'utf8')
  return { home, path, read }
}

describe('COS credential repair safeguards', () => {
  it('refuses malformed or noncanonical old token headers without interpreting their suffixes', async () => {
    for (const original of [
      'version: 1\nrefs:\n  COS_TOKEN: "\\q"\n    orphan\n',
      'version: 1\nrefs:\n  COS_TOKEN: "\\x61"\n    orphan\n',
    ]) {
      const { home, read } = await fixture(original)
      await expect(ensureQwenApiKey(home, 'default')).rejects.toMatchObject({ code: 'DESKTOP_INVALID_CREDENTIALS' })
      expect(await read()).toBe(original)
    }
  })

  it('propagates credential-path I/O errors rather than interpreting a directory as no file', async () => {
    const { home, path } = await fixture()
    await mkdir(path)
    await expect(ensureQwenApiKey(home, 'default')).rejects.toThrow()
    expect((await stat(path)).isDirectory()).toBe(true)
  })

  it.skipIf(process.platform === 'win32')('rejects a non-owner-only existing file without replacing it', async () => {
    const original = 'version: 1\nrefs: {}\n'
    const { home, path, read } = await fixture(original)
    await chmod(path, 0o644)
    await expect(ensureQwenApiKey(home, 'default')).rejects.toMatchObject({ code: 'DESKTOP_INVALID_CREDENTIALS' })
    expect(await read()).toBe(original)
  })

  it('seeds a comment-only document and leaves its comment intact', async () => {
    const { home, path, read } = await fixture('# credential file annotation\n')
    await ensureQwenApiKey(home, 'default')
    const text = await read()
    expect(parseCredentialsDocument(text, path).refs.get('QWEN_API_KEY')).toBe('default')
    expect(text).toContain('# credential file annotation')
  })

  it('refuses to rotate a COS anchor when a provider record relies on the old value', async () => {
    const original = 'version: 1\nrefs:\n  COS_TOKEN: &shared old\nrecords:\n  provider/sample:\n    kind: api-key\n    key: *shared\n'
    const { home, path, read } = await fixture(original)
    expect(parseCredentialsDocument(await read(), path).records.get('provider/sample')).toEqual({ kind: 'api-key', key: 'old' })
    await expect(syncCosTokenCredential(home, 'new')).rejects.toMatchObject({ code: 'DESKTOP_INVALID_CREDENTIALS' })
    expect(await read()).toBe(original)
  })
})
