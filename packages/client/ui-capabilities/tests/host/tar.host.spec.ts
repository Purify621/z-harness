import { gzipSync } from 'node:zlib'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { extractTarGz } from '../../src/tar.ts'
import { tarEntry } from './tar-fixture.host.ts'

const root = mkdtempSync(join(tmpdir(), 'dsh-caps-tar-'))
afterAll(() => { rmSync(root, { recursive: true, force: true }) })

function tarGz(entries: Buffer[]): Buffer {
  return gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]))
}

describe('extractTarGz', () => {
  it('extracts files and directories with stripComponents', () => {
    const target = join(root, 'basic')
    const archive = tarGz([
      tarEntry('owner-repo-abc123/', null),
      tarEntry('owner-repo-abc123/SKILL.md', Buffer.from('---\nname: x\n---\n')),
      tarEntry('owner-repo-abc123/docs/', null),
      tarEntry(['owner-repo-abc123', 'docs', 'a.md'].join('/'), Buffer.from('hello')),
    ])
    const written = extractTarGz(archive, target, { stripComponents: 1 })
    expect(written).toBe(4)
    expect(readFileSync(join(target, 'SKILL.md'), 'utf8')).toContain('name: x')
    expect(readFileSync(join(target, 'docs', 'a.md'), 'utf8')).toBe('hello')
  })

  it('rejects entries that escape the target directory', () => {
    const target = join(root, 'escape')
    mkdirSync(target, { recursive: true })
    const guard = join(root, 'escape-guard.txt')
    writeFileSync(guard, 'keep')
    const archive = tarGz([tarEntry('../../escape-guard.txt', Buffer.from('pwn'))])
    expect(() => extractTarGz(archive, target)).toThrow(/unsafe/)
    expect(readFileSync(guard, 'utf8')).toBe('keep')
  })

  it('rejects absolute paths', () => {
    const archive = tarGz([tarEntry('/etc/pwned', Buffer.from('x'))])
    expect(() => extractTarGz(archive, join(root, 'absolute'))).toThrow(/unsafe/)
  })

  it('handles a long name delivered via the GNU L entry', () => {
    const target = join(root, 'longname')
    const long = `deep/${'a'.repeat(120)}/SKILL.md`
    const archive = tarGz([
      tarEntry('././@LongLink', Buffer.from(`${long}\0`), 'L'),
      tarEntry('placeholder', Buffer.from('---\nname: long\n---\n')),
    ])
    extractTarGz(archive, target, { stripComponents: 1 })
    expect(readFileSync(join(target, 'a'.repeat(120), 'SKILL.md'), 'utf8')).toContain('long')
  })

  it('skips symlink entries without writing them', () => {
    const target = join(root, 'links')
    const archive = tarGz([
      tarEntry('pkg/', null),
      tarEntry('pkg/link', null, '2'),
    ])
    extractTarGz(archive, target, { stripComponents: 1 })
    expect(existsSync(join(target, 'link'))).toBe(false)
  })

  it('rejects a truncated archive', () => {
    const archive = tarGz([tarEntry('pkg/SKILL.md', Buffer.from('x'.repeat(600)))])
    const cut = archive.subarray(0, archive.length - 700)
    expect(() => extractTarGz(cut, join(root, 'truncated'))).toThrow(/truncated|too large|end of file/)
  })

  it('handles multi-block file bodies', () => {
    const target = join(root, 'big')
    const body = Buffer.from('y'.repeat(1025))
    const archive = tarGz([tarEntry('pkg/data.md', body)])
    extractTarGz(archive, target, { stripComponents: 1 })
    expect(readFileSync(join(target, 'data.md'), 'utf8')).toHaveLength(1025)
  })
})
