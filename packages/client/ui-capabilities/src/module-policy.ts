/* Module availability is independent of individual skill preferences. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProductCatalog } from './product.ts'
import type { HostSkill, SkillsService } from './types.ts'
import type { McpListResult } from './mcp.ts'

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

function legacyIndex(brand: string): Map<string, Set<string>> {
  const path = join(brand, 'legacy-skill-hashes.json')
  if (!existsSync(path)) return new Map()
  const index: unknown = JSON.parse(readFileSync(path, 'utf8'))
  const hash = /^[0-9a-f]{64}$/
  if (!index || typeof index !== 'object' || Array.isArray(index)) throw new HarnessError('Invalid legacy skill index', 'INVALID_LEGACY_SKILL_INDEX')
  return new Map(Object.entries(index as Record<string, unknown>).map(([key, values]) => {
    if (!hash.test(key) || !Array.isArray(values) || !values.every((value): value is string => typeof value === 'string' && hash.test(value))) {
      throw new HarnessError('Invalid legacy skill fingerprint', 'INVALID_LEGACY_SKILL_INDEX')
    }
    return [key, new Set<string>(values)]
  }))
}

/**
 * @param catalog Installed modules.
 * @param skill Local skill or renamed copy.
 * @returns Owning module, including dependencies inherited by personal copies.
 */
export function moduleFor(catalog: ProductCatalog, skill: HostSkill) {
  if (!skill.path || skill.resourceBase?.kind !== 'directory' || skill.resourceBase.host !== undefined) return
  const id = skill.metadata?.zharnessModule
  return catalog.skills.get(skill.resourceBase.path) ?? (typeof id === 'string' ? catalog.modules.get(id) : undefined)
}

/**
 * @param registry Local settings and invocation registry.
 * @param catalog Selected product resources.
 * @param brand Brand directory with migration fingerprints.
 * @returns Hooks for service reconciliation and teardown.
 */
export function mountModulePolicy(registry: Pick<SkillsService, 'registerSourceFilter' | 'registerInvocationBlocker'>,
  catalog: ProductCatalog, brand: string) {
  const legacy = legacyIndex(brand)
  let blocked = new Set(catalog.servers.map(row => row.serverName))
  const filter = registry.registerSourceFilter((skill) => {
    if (!skill.path || skill.resourceBase?.kind !== 'directory' || skill.resourceBase.host !== undefined) return true
    if (skill.metadata?.zharnessModule !== undefined) return !!moduleFor(catalog, skill)
    if (catalog.keys.has(skill.path) || !legacy.size) return true
    const known = legacy.get(digest(skill.name))
    if (!known || !existsSync(skill.path)) return true
    return !known.has(digest(readFileSync(skill.path, 'utf8').replaceAll('\r\n', '\n')))
  })
  const release = registry.registerInvocationBlocker(skill =>
    moduleFor(catalog, skill)?.servers.some(name => blocked.has(name)) ?? false)
  return {
    update(listing: McpListResult) {
      const next = new Set(listing.servers.filter(row => row.product && (row.disabled || row.shadowed)).map(row => row.serverName))
      if (next.size === blocked.size && [...next].every(name => blocked.has(name))) return
      blocked = next
      filter.refresh()
    },
    dispose() { release(); filter.dispose() },
  }
}
