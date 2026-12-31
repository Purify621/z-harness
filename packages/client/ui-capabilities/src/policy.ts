/** Local invocation restrictions. Each write replaces the complete file before publication. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { pluginStateDir } from './state.ts'
import type { SkillsService } from './types.ts'

function load(path: string): Set<string> {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return new Set()
    throw error
  }
  const files: unknown = JSON.parse(raw)
  if (!Array.isArray(files) || !files.every(file => typeof file === 'string')) throw new HarnessError('Invalid capability preferences', 'INVALID_CAPABILITY_PREFERENCES')
  return new Set(files)
}

/**
 * @param home Configuration home for local preferences.
 * @param name File for this capability type.
 * @returns The persisted IDs and their atomic replacement operation.
 */
export function preferences(home: string, name: string) {
  const dir = pluginStateDir(home)
  const path = join(dir, name)
  let files = load(path)
  return {
    get current() { return files },
    set(paths: readonly string[], enabled: boolean) {
      const next = new Set(files)
      for (const file of paths) {
        if (enabled) next.delete(file)
        else next.add(file)
      }
      mkdirSync(dir, { recursive: true })
      const temp = path + '.' + randomUUID()
      try {
        writeFileSync(temp, JSON.stringify([...next]) + '\n', { flag: 'wx', mode: 0o600 })
        renameSync(temp, path)
      } finally {
        rmSync(temp, { force: true })
      }
      files = next
    },
  }
}

/**
 * @param skills Shared catalog.
 * @param home Configuration home.
 * @param keys Stable product skill IDs keyed by their installed paths.
 * @returns Local invocation restrictions and their disposer.
 */
export function mountPolicy(skills: Pick<SkillsService, 'registerDisabledFiles'>, home: string, keys: ReadonlyMap<string, string> = new Map()) {
  const stored = preferences(home, 'disabled-skills.json')
  const paths = new Map([...keys].map(([path, id]) => [id, path]))
  const register = () => skills.registerDisabledFiles(new Set([...stored.current].map(key => paths.get(key) ?? key)))
  let release = register()
  let closed = false
  return {
    dispose() {
      closed = true
      release()
    },
    set(files: readonly string[], enabled: boolean) {
      if (closed) throw new HarnessError('Skill settings closed', 'SKILL_SETTINGS_CLOSED')
      const ids = files.map(file => keys.get(file) ?? file)
      stored.set(enabled ? [...ids, ...files] : ids, enabled)
      const previous = release
      release = register()
      previous()
    },
  }
}
