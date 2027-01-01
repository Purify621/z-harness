import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { mountPolicy } from '../../src/policy.ts'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { copySkillDirectory, deleteSkill, personalCopyName, serializeSkill, updateSkillFile, validateSkillInput, writeSkill, type SkillInput } from '../../src/skills.ts'

const root = mkdtempSync(join(tmpdir(), 'dsh-caps-skills-'))
afterAll(() => { rmSync(root, { recursive: true, force: true }) })

const base: SkillInput = {
  name: 'my-skill',
  description: 'Greets politely',
  modelInvocable: true,
  userInvocable: true,
  content: 'Always say please.',
}

describe('serializeSkill', () => {
  it('writes required frontmatter and omits default policy keys', () => {
    const text = serializeSkill(base)
    expect(text).toContain('name: my-skill')
    expect(text).toContain('description: "Greets politely"')
    expect(text).toContain('Always say please.')
    expect(text).not.toContain('disable-model-invocation')
    expect(text).not.toContain('user-invocable')
  })
  it('writes non-default policy keys and whenToUse', () => {
    const text = serializeSkill({ ...base, modelInvocable: false, userInvocable: false, whenToUse: 'When greeting' })
    expect(text).toContain('disable-model-invocation: true')
    expect(text).toContain('user-invocable: false')
    expect(text).toContain('whenToUse: "When greeting"')
  })
  it('escapes quotes and newlines in descriptions (YAML double-quoted)', () => {
    const text = serializeSkill({ ...base, description: 'line1\n"quoted" \\ back' })
    expect(text).toContain('description: "line1\\n\\"quoted\\" \\\\ back"')
  })
})

describe('validateSkillInput', () => {
  it('rejects bad names, empty descriptions, oversized bodies', () => {
    expect(validateSkillInput({ ...base, name: 'Bad_Name' })).toContain('kebab')
    expect(validateSkillInput({ ...base, name: '../escape' })).toContain('kebab')
    expect(validateSkillInput({ ...base, description: '  ' })).toContain('description')
    expect(validateSkillInput({ ...base, content: 'x'.repeat(256 * 1024 + 1) })).toContain('content')
  })
  it('accepts a valid skill', () => {
    expect(validateSkillInput(base)).toBeNull()
  })
})

describe('writeSkill / deleteSkill', () => {
  it('round-trips into the user skills root and deletes by exact directory', () => {
    const file = writeSkill(base, root)
    expect(file).toBe(join(root, 'skills', 'my-skill', 'SKILL.md'))
    expect(readFileSync(file, 'utf8')).toBe(serializeSkill(base))

    expect(deleteSkill('my-skill', root)).toBe(true)
    expect(existsSync(join(root, 'skills', 'my-skill'))).toBe(false)
    expect(deleteSkill('my-skill', root)).toBe(false)
  })

  it('updateSkillFile edits in place, preserving keys the editor does not own', () => {
    const dir = join(root, 'keep-skill')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'SKILL.md')
    writeFileSync(file, '---\nname: keep-skill\nlicense: MIT\nallowed-tools: Bash\ndescription: "old one"\n---\n\n# Old\n')
    updateSkillFile(file, {
      name: 'keep-skill',
      description: 'new one',
      whenToUse: undefined,
      modelInvocable: false,
      userInvocable: true,
      content: '# New body',
    })
    const after = readFileSync(file, 'utf8')
    expect(after).toContain('license: MIT')
    expect(after).toContain('allowed-tools: Bash')
    expect(after).toContain('description: "new one"')
    expect(after).toContain('disable-model-invocation: true')
    expect(after).not.toContain('user-invocable')
    expect(after).toContain('# New body')
    expect(after).not.toContain('# Old')
  })
  it('never touches sibling directories on delete', () => {
    mkdirSync(join(root, 'skills', 'other'), { recursive: true })
    writeFileSync(join(root, 'skills', 'other', 'SKILL.md'), '---\nname: other\ndescription: d\n---\n\nx')
    expect(deleteSkill('my-skill', root)).toBe(false)
    expect(existsSync(join(root, 'skills', 'other', 'SKILL.md'))).toBe(true)
  })
  it('rejects non-directory skill names in delete', () => {
    mkdirSync(join(root, 'skills', 'flat'), { recursive: true })
    writeFileSync(join(root, 'skills', 'flat.txt'), 'stray')
    expect(deleteSkill('..', root)).toBe(false)
    expect(existsSync(join(root, 'skills', 'flat.txt'))).toBe(true)
  })
  it('copies a built-in skill into the user root once', () => {
    const source = join(root, 'builtin', 'copied-skill')
    mkdirSync(source, { recursive: true })
    writeFileSync(join(source, 'SKILL.md'), '---\nname: copied-skill\ndescription: d\n---\n\nUse $copied-skill, then $copied-skill-extra and $other-skill.\n')
    mkdirSync(join(source, 'agents'), { recursive: true })
    writeFileSync(join(source, 'agents', 'openai.yaml'), 'interface:\n  default_prompt: "Use $copied-skill"\n')
    expect(personalCopyName('copied-skill', root)).toBe('copied-skill-personal')
    expect(copySkillDirectory(source, 'copied-skill-personal', root)).toBe(join(root, 'skills', 'copied-skill-personal'))
    const copied = readFileSync(join(root, 'skills', 'copied-skill-personal', 'SKILL.md'), 'utf8')
    expect(copied).toContain('name: copied-skill-personal')
    expect(copied).toContain('Use $copied-skill-personal, then $copied-skill-extra and $other-skill.')
    expect(readFileSync(join(root, 'skills', 'copied-skill-personal', 'agents', 'openai.yaml'), 'utf8')).toContain('Use $copied-skill-personal')
    expect(personalCopyName('copied-skill', root)).toBe('copied-skill-personal-2')
    expect(() => copySkillDirectory(source, 'copied-skill-personal', root)).toThrow(/already exists/)
  })
})

it('persists local restrictions across mounts without rewriting the source', () => {
  const file = join(root, 'external.md')
  writeFileSync(file, 'original')
  const active = new Set<ReadonlySet<string>>()
  const skills = {
    list: () => Promise.resolve([]),
    get: () => Promise.resolve(undefined),
    registerDisabledFiles(files: ReadonlySet<string>) {
      active.add(files)
      return () => active.delete(files)
    },
  }
  const first = mountPolicy(skills, root)
  first.set([file], false)
  first.dispose()
  expect(active.size).toBe(0)
  const second = mountPolicy(skills, root)
  expect([...active][0]?.has(file)).toBe(true)
  second.set([file], true)
  expect([...active][0]?.has(file)).toBe(false)
  expect(readFileSync(file, 'utf8')).toBe('original')
  second.dispose()
})
