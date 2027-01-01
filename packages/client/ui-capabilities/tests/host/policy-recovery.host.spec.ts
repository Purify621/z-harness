import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { mountPolicy, preferences } from '../../src/policy.ts'
import { pluginStateDir } from '../../src/state.ts'

it('rejects corrupted capability preferences instead of silently lifting restrictions', () => {
  const home = mkdtempSync(join(tmpdir(), 'cap-policy-recovery-'))
  try {
    const dir = pluginStateDir(home)
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'disabled-skills.json')
    for (const invalid of ['{}', '[41]', '{invalid']) {
      writeFileSync(file, invalid)
      expect(() => preferences(home, 'disabled-skills.json')).toThrow()
      expect(readFileSync(file, 'utf8')).toBe(invalid)
    }
    rmSync(file)
    mkdirSync(file)
    expect(() => preferences(home, 'disabled-skills.json')).toThrow()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

it('publishes invocation restrictions before releasing previous policy and rejects updates after disposal', () => {
  const home = mkdtempSync(join(tmpdir(), 'cap-policy-lifecycle-'))
  const operations: string[] = []
  const registerDisabledFiles = vi.fn((files: ReadonlySet<string>) => {
    const key = [...files].join(',')
    operations.push('register:' + key)
    return () => { operations.push('release:' + key) }
  })
  try {
    const policy = mountPolicy({ registerDisabledFiles }, home)
    policy.set(['skill.md'], false)
    expect(operations).toEqual(['register:', 'register:skill.md', 'release:'])
    policy.dispose()
    expect(() => { policy.set(['skill.md'], true) }).toThrow('Skill settings closed')
    expect(operations).toEqual(['register:', 'register:skill.md', 'release:', 'release:skill.md'])
    expect(preferences(home, 'disabled-skills.json').current).toEqual(new Set(['skill.md']))
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
