/** Local source preferences, independent of external applications' skill files. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import { AGENT_SKILL_SOURCES, agentSourceOf, expandAgentRoots } from './agents.ts'
import { pluginStateDir } from './state.ts'
import { packagedSkillsDir } from './skills.ts'
import type { HostSkill, SkillsService } from './types.ts'

type Selection = boolean | string[]
const local = ['builtin', 'personal', 'workspace']
const external = [...AGENT_SKILL_SOURCES, { key: 'shared', label: '', segments: ['.agents', 'skills'] }]

function read(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {}
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HarnessError('Invalid skill settings file ' + path, 'INVALID_SKILL_SOURCE')
  return value as Record<string, unknown>
}

function write(path: string, data: object) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = path + '.' + randomUUID()
  try {
    writeFileSync(temp, JSON.stringify(data) + '\n', { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
  } finally { rmSync(temp, { force: true }) }
}

/**
 * @param brand Product configuration directory, including legacy installations.
 * @returns Validated source defaults.
 */
export function sourceDefaults(brand: string) {
  const path = join(brand, 'skill-sources.json')
  const data = read(path)
  const legacy = !existsSync(path)
  if (!legacy && data.version !== 1) throw new HarnessError('Unsupported skill-sources.json version', 'INVALID_SKILL_SOURCE')
  function flag(id: string, key: string, fallback: boolean): boolean {
    if (legacy) return fallback
    const value = data[id]
    const result: unknown = value && typeof value === 'object' ? Reflect.get(value, key) : undefined
    if (typeof result !== 'boolean') throw new HarnessError('Invalid skill-sources.json field ' + id + '.' + key, 'INVALID_SKILL_SOURCE')
    return result
  }
  return {
    version: 1,
    builtin: { enabled: flag('builtin', 'enabled', true) },
    personal: { enabled: flag('personal', 'enabled', true) },
    workspace: { enabled: flag('workspace', 'enabled', true) },
    external: { defaultEnabled: flag('external', 'defaultEnabled', false), allowUserOverride: flag('external', 'allowUserOverride', true) },
  }
}

function valid(value: unknown): value is Selection {
  return typeof value === 'boolean' || (Array.isArray(value) && value.every(key => typeof key === 'string'))
}

function folders(root: string) {
  const items = new Set<string>()
  for (const parent of expandAgentRoots(root)) {
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      const dir = join(parent, entry.name)
      if (!entry.isDirectory() || entry.name.startsWith('.') || !existsSync(join(dir, 'SKILL.md'))) continue
      const key = relative(root, dir)
      if (!key.startsWith('..')) items.add(key || '.')
    }
  }
  return [...items].sort()
}

/**
 * @param registry Shared skill registry used by the settings and agent layers.
 * @param home Active product home.
 * @param brand Brand configuration directory.
 * @param user User home owning external tool directories.
 * @returns Source settings and registrations owned by the product plugin.
 */
export function mountSources(registry: Pick<SkillsService, 'registerSourceFilter' | 'observeLoads'>, home: string, brand: string, user = homedir()) {
  const defaults = sourceDefaults(brand)
  const path = join(pluginStateDir(home), 'sources.json')
  const usagePath = join(pluginStateDir(home), 'usage.json')
  const usage = read(usagePath)
  const preferences = read(path)
  const roots = external.map(source => ({ ...source, root: join(user, ...source.segments) }))
  function selection(id: string): Selection {
    const option = preferences[id]
    if (option !== undefined && (!valid(option) || (local.includes(id) && Array.isArray(option)))) throw new HarnessError('Invalid skill source ' + id, 'INVALID_SKILL_SOURCE')
    if (id === 'personal' || id === 'workspace' || id === 'builtin') return option ?? defaults[id].enabled
    return (defaults.external.allowUserOverride ? option : undefined) ?? defaults.external.defaultEnabled
  }
  for (const id of [...local, ...roots.map(row => row.key)]) selection(id)
  const packaged = packagedSkillsDir()
  const filter = registry.registerSourceFilter((skill) => {
    const dir = skill.resourceBase?.kind === 'directory' ? skill.resourceBase : undefined
    if (dir?.host !== undefined) return true
    if (skill.source === 'user-dsh') return selection('personal') === true
    if (skill.source === 'project-dsh' || skill.source === 'project-agents') return selection('workspace') === true
    if (skill.source === 'bundled' || (dir && dirname(dir.path) === packaged)) return selection('builtin') === true
    if (skill.source !== 'user-agents' && skill.source !== 'custom') return true
    const id = skill.source === 'user-agents' ? 'shared' : agentSourceOf(dir?.path, user)?.key
    if (!id) return true
    const value = selection(id)
    if (typeof value === 'boolean') return value
    const source = roots.find(row => row.key === id)
    return !!dir && !!source && value.includes(relative(source.root, dir.path) || '.')
  })
  const keyOf = (skill: HostSkill) => JSON.stringify([skill.source, skill.name, skill.path])
  function stats(skill: HostSkill) {
    const row = usage[keyOf(skill)]
    if (!row || typeof row !== 'object' || !('count' in row) || !('last' in row)
      || typeof row.count !== 'number' || typeof row.last !== 'number') return undefined
    return { count: row.count, last: row.last }
  }
  const unobserve = registry.observeLoads((skill) => {
    usage[keyOf(skill)] = { count: (stats(skill)?.count ?? 0) + 1, last: Date.now() }
    write(usagePath, usage)
  })
  return {
    stats,
    dispose() { unobserve(); filter.dispose() },
    mounts() {
      return roots.flatMap((row) => {
        if (row.key === 'shared' || !existsSync(row.root)) return []
        const value = selection(row.key)
        if (!value || (Array.isArray(value) && !value.length)) return []
        return [row.root, ...expandAgentRoots(row.root)]
      })
    },
    list() {
      return [
        ...local.map(id => ({ id, value: selection(id) })),
        ...roots.filter(row => existsSync(row.root)).map(row => ({
          id: row.key, label: row.label, value: selection(row.key), items: folders(row.root),
          locked: !defaults.external.allowUserOverride,
        })),
      ]
    },
    save(id: string, value: unknown) {
      const source = roots.find(row => row.key === id)
      if (!valid(value)) return false
      if (source) {
        if (!defaults.external.allowUserOverride) return false
        if (Array.isArray(value)) {
          const allowed = new Set(folders(source.root))
          if (value.some(key => !allowed.has(key))) return false
        }
      } else if (!local.includes(id) || typeof value !== 'boolean') return false
      write(path, { ...preferences, [id]: value })
      preferences[id] = value
      filter.refresh()
      return true
    },
  }
}
