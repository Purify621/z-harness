/**
 * Skill catalog plumbing: frontmatter serialization for user-root SKILL.md
 * files plus create/update/delete against `$DSH_HOME/skills`. Discovery is the
 * host's business — the filesystem provider watches the directory, so writes
 * land in the catalog without any restart.
 */

import { HarnessError } from '@deepseek-ai/dsh-error'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Resolve the packaged skill directory shared by discovery and Settings. */
export function packagedSkillsDir(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '..', 'skills')
}

/** Host skill name grammar (dsh-skill's SKILL_NAME). */
export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** One skill write request from the browser. */
export interface SkillInput {
  name: string
  description: string
  whenToUse?: string | undefined
  modelInvocable: boolean
  userInvocable: boolean
  content: string
}

/** The user-owned skill root this plugin writes into (provider rank 400). */
export function userSkillsDir(dshHome: string | undefined = process.env.DSH_HOME): string {
  return join(dshHome ?? join(homedir(), '.dsh'), 'skills')
}

/** YAML double-quoted scalar (JSON string syntax is valid YAML 1.2). */
function quote(value: string): string {
  return JSON.stringify(value)
}

/** Frontmatter + body for one skill file. Policy keys only when non-default. */
export function serializeSkill(input: SkillInput): string {
  const lines = [
    `name: ${input.name}`,
    `description: ${quote(input.description)}`,
  ]
  if (input.whenToUse !== undefined && input.whenToUse !== '') lines.push(`whenToUse: ${quote(input.whenToUse)}`)
  if (!input.modelInvocable) lines.push('disable-model-invocation: true')
  if (!input.userInvocable) lines.push('user-invocable: false')
  const body = input.content.replace(/\r\n/g, '\n').trim()
  return `---\n${lines.join('\n')}\n---\n\n${body}\n`
}

/** Validate one write request; returns the rejection reason or null. */
export function validateSkillInput(input: SkillInput): string | null {
  if (!SKILL_NAME_RE.test(input.name)) return 'name must be kebab-case (a-z, 0-9, dashes)'
  if (input.description.trim() === '') return 'description is required'
  if (input.description.length > 1024) return 'description too long (max 1024)'
  if (input.whenToUse !== undefined && input.whenToUse.length > 2048) return 'whenToUse too long (max 2048)'
  if (input.content.length > 256 * 1024) return 'content too large (max 256 KiB)'
  return null
}

/** Directory holding one user skill's SKILL.md; name grammar blocks traversal. */
function skillDir(name: string, dshHome?: string): string {
  return join(userSkillsDir(dshHome), name)
}

/** Create or update a user skill. Returns the written path. */
export function writeSkill(input: SkillInput, dshHome?: string): string {
  const dir = skillDir(input.name, dshHome)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'SKILL.md')
  writeFileSync(file, serializeSkill(input), 'utf8')
  return file
}

/**
 * Choose a free user-root name for a personal copy. Product skills outrank
 * user skills, so a same-name copy would stay hidden in the catalog.
 * @param base - original skill name.
 * @param dshHome - optional DSH_HOME override.
 * @returns a kebab-case name that is unused under the user skills root.
 */
export function personalCopyName(base: string, dshHome?: string): string {
  if (!SKILL_NAME_RE.test(base)) throw new HarnessError('name must be kebab-case (a-z, 0-9, dashes)', 'INVALID_SKILL_NAME')
  const root = userSkillsDir(dshHome)
  let candidate = `${base}-personal`
  let suffix = 2
  while (existsSync(join(root, candidate))) {
    candidate = `${base}-personal-${suffix}`
    suffix += 1
  }
  return candidate
}

function copiedFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) files.push(...copiedFiles(path))
    else files.push(path)
  }
  return files
}

/**
 * Copy a read-only skill directory into the user root so the copy can be edited.
 * The copied SKILL.md `name` is rewritten to the destination name, and `$original`
 * references in Markdown and YAML files follow that new name. References to other
 * skills stay unchanged.
 * @param sourceDir - existing skill folder that contains SKILL.md.
 * @param name - destination skill name; must match the skill grammar.
 * @param dshHome - optional DSH_HOME override.
 * @returns the written destination directory.
 */
export function copySkillDirectory(sourceDir: string, name: string, dshHome?: string): string {
  if (!SKILL_NAME_RE.test(name)) throw new HarnessError('name must be kebab-case (a-z, 0-9, dashes)', 'INVALID_SKILL_NAME')
  const sourceFile = join(sourceDir, 'SKILL.md')
  if (!existsSync(sourceFile)) throw new HarnessError('skill source is missing SKILL.md', 'SKILL_SOURCE_MISSING')
  const dest = skillDir(name, dshHome)
  if (existsSync(dest)) throw new HarnessError('skill already exists', 'SKILL_ALREADY_EXISTS')
  mkdirSync(userSkillsDir(dshHome), { recursive: true })
  cpSync(sourceDir, dest, { recursive: true })
  const copied = readFileSync(join(dest, 'SKILL.md'), 'utf8')
  const original = copied.match(/^name:\s*["']?([a-z0-9]+(?:-[a-z0-9]+)*)["']?\s*$/m)?.[1]
  writeFileSync(join(dest, 'SKILL.md'), copied.replace(/^name:\s*.+$/m, `name: ${name}`), 'utf8')
  if (original !== undefined && original !== name) {
    const token = new RegExp(`\\$${original}(?![a-z0-9-])`, 'g')
    for (const file of copiedFiles(dest)) {
      if (!/\.(md|ya?ml)$/i.test(file)) continue
      const text = readFileSync(file, 'utf8')
      const next = text.replace(token, `$${name}`)
      if (next !== text) writeFileSync(file, next, 'utf8')
    }
  }
  return dest
}

/** Delete a user skill directory. Returns false when it does not exist. */
export function deleteSkill(name: string, dshHome?: string): boolean {
  if (!SKILL_NAME_RE.test(name)) return false
  const dir = skillDir(name, dshHome)
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return false
  // Only ever remove the exact directory this name resolves to under the
  // skills root; the regex already pins it to one safe path segment.
  rmSync(dir, { recursive: true, force: true })
  return true
}

/**
 * Edit an existing skill file in place — for skills that do not live in the
 * user root (market/custom repositories). Only the keys the editor owns
 * (name, description, whenToUse, the two invocation flags) are rewritten;
 * every other frontmatter key — license, allowed-tools, anything a
 * repository ships — survives in order. The body is
 * replaced by the editor's content.
 */
export function updateSkillFile(file: string, input: SkillInput): void {
  const text = readFileSync(file, 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  const frontmatter = match?.[1]
  if (frontmatter === undefined) throw new HarnessError('skill file has no frontmatter block', 'SKILL_FRONTMATTER_MISSING')
  const newline = text.includes('\r\n---') ? '\r\n' : '\n'
  const lines = frontmatter.split(/\r?\n/)
  const kept = lines.filter(line => !/^(name|description|whenToUse|disable-model-invocation|user-invocable):/.test(line))
  const head = [`name: ${input.name}`, `description: ${quote(input.description)}`]
  if (input.whenToUse !== undefined && input.whenToUse !== '') head.push(`whenToUse: ${quote(input.whenToUse)}`)
  if (!input.modelInvocable) kept.push('disable-model-invocation: true')
  if (!input.userInvocable) kept.push('user-invocable: false')
  const body = input.content.replace(/\r\n/g, '\n').trim()
  writeFileSync(file, `---${newline}${[...head, ...kept].join(newline)}${newline}---${newline}${newline}${body}${newline}`, 'utf8')
}
