/** Product-owned resources shared by the packager and the host. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { lstatSync, realpathSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'

interface ProductModule {
  id: string
  name: string
  version: string
  servers: string[]
}

/** Display metadata attached to one product skill directory. */
export type ProductSkillMeta = ProductModule & {
  title?: string
  kind?: 'query' | 'analysis' | 'write'
}

export interface ProductServer {
  id: string
  serverName: string
  url: string
  transport: 'streamable-http'
  toolLoading: 'on-demand' | 'eager'
  module: ProductModule
  skillCount: number
}

export interface ProductCatalog {
  modules: Map<string, ProductSkillMeta>
  roots: string[]
  skills: Map<string, ProductSkillMeta>
  keys: Map<string, string>
  servers: ProductServer[]
  files: string[]
  selections: { id: string; enabled: boolean }[]
  endpoints: Map<string, string>
}

function object(input: unknown, field: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HarnessError('Expected object for ' + field, 'INVALID_PRODUCT_FIELD')
  return input as Record<string, unknown>
}

function fieldsOf(value: Record<string, unknown>, file: string, allowed: string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      const hint = key === 'enabled' ? ' Use capabilities.json packages[].enabled.' : ''
      throw new HarnessError(file + ': unknown field ' + key + '.' + hint, 'INVALID_PRODUCT_FIELD')
    }
  }
}

function label(input: unknown, field: string): string {
  if (typeof input !== 'string' || !input.trim()) throw new HarnessError('Missing ' + field, 'MISSING_PRODUCT_FIELD')
  return input
}

function read(path: string) {
  return object(JSON.parse(readFileSync(path, 'utf8')), path)
}

function productEndpoints(brand: string): Record<string, unknown> {
  const base = object(read(join(brand, 'services.json')).mcpEndpoints, 'mcpEndpoints')
  const overlayPath = join(brand, 'mcp-endpoints.json')
  if (!existsSync(overlayPath)) return base
  const extra = read(overlayPath)
  for (const [key, value] of Object.entries(extra)) {
    if (Object.hasOwn(base, key) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) {
      throw new HarnessError('Invalid or duplicate supplemental MCP endpoint ' + key, 'INVALID_PRODUCT_MCP')
    }
    const address = label(value, key)
    if (!URL.canParse(address)) throw new HarnessError('Invalid supplemental MCP endpoint ' + key, 'INVALID_PRODUCT_MCP')
    const url = new URL(address)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new HarnessError('Invalid supplemental MCP endpoint ' + key, 'INVALID_PRODUCT_MCP')
    }
  }
  return { ...base, ...extra }
}

/**
 * Validate the selected modules and return only their distributable files.
 * @param brand Absolute product resource directory.
 * @returns Module metadata, skill roots and credential-free server addresses.
 */
export function loadProduct(brand: string): ProductCatalog {
  const root = realpathSync.native(join(brand, 'capabilities'))
  const catalog: ProductCatalog = { modules: new Map(), roots: [], skills: new Map(), keys: new Map(), servers: [], files: ['capabilities.json'], selections: [], endpoints: new Map() }
  const index = read(join(root, 'capabilities.json'))
  fieldsOf(index, 'capabilities.json', ['version', 'packages'])
  if (index.version !== 1 || !Array.isArray(index.packages)) throw new HarnessError('Invalid capabilities.json', 'INVALID_CAPABILITY_INDEX')
  const ids = new Set<string>()
  const names = new Set<string>()
  let endpoints: Record<string, unknown> | undefined
  const grammar = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
  for (const entry of index.packages) {
    const selection = object(entry, 'package')
    const id = label(selection.id, 'package id')
    fieldsOf(selection, 'capabilities.json package ' + id, ['id', 'enabled'])
    if (!grammar.test(id) || ids.has(id)) throw new HarnessError('Invalid or duplicate module ' + id, 'INVALID_PRODUCT_MODULE')
    if (typeof selection.enabled !== 'boolean') throw new HarnessError('capabilities.json: ' + id + '.enabled must be a boolean', 'INVALID_PRODUCT_MODULE')
    catalog.selections.push({ id, enabled: selection.enabled })
    ids.add(id)
    if (!selection.enabled) continue
    const dir = join(root, id)
    if (!lstatSync(dir).isDirectory()) throw new HarnessError('Invalid module directory ' + id, 'INVALID_MODULE_DIRECTORY')
    const manifestPath = join(dir, 'manifest.json')
    if (!lstatSync(manifestPath).isFile()) throw new HarnessError('Invalid manifest ' + id, 'INVALID_MANIFEST')
    const manifest = read(manifestPath)
    fieldsOf(manifest, manifestPath, ['id', 'name', 'version', 'mcp', 'skills'])
    const servers = manifest.mcp === undefined ? [] : manifest.mcp
    if (manifest.id !== id || !Array.isArray(servers) || (!servers.length && !manifest.skills)) throw new HarnessError('Invalid manifest for ' + id, 'INVALID_MANIFEST')
    const info: ProductModule = { id, name: label(manifest.name, id + ' name'), version: label(manifest.version, id + ' version'), servers: [] }
    catalog.modules.set(id, info)
    catalog.files.push(id + '/manifest.json')
    let skillCount = 0
    if (manifest.skills !== undefined) {
      const settings = object(manifest.skills, id + ' skills')
      fieldsOf(settings, manifestPath + ' skills', ['directory', 'autoDiscover'])
      if (settings.directory !== './skills' || settings.autoDiscover !== true) throw new HarnessError('Invalid skills settings for ' + id, 'INVALID_SKILL_SETTINGS')
      const skills = join(dir, 'skills')
      if (!lstatSync(skills).isDirectory()) throw new HarnessError('Invalid skills directory ' + id, 'INVALID_SKILL_DIRECTORY')
      catalog.roots.push(skills)
      for (const item of readdirSync(skills, { withFileTypes: true })) {
        const name = item.name
        if (!item.isDirectory() || !grammar.test(name) || names.has(name)) throw new HarnessError('Invalid or duplicate skill ' + name, 'INVALID_PRODUCT_SKILL')
        names.add(name)
        const folder = join(skills, name)
        const path = join(folder, 'SKILL.md')
        if (!lstatSync(path).isFile()) throw new HarnessError('Invalid skill file ' + path, 'INVALID_SKILL_FILE')
        const header = /^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/.exec(readFileSync(path, 'utf8'))
        const fields = object(parse(header?.[1] ?? ''), path)
        if (servers.length && object(fields.metadata, path).zharnessModule !== id) throw new HarnessError('Invalid skill module ' + path, 'INVALID_PRODUCT_SKILL_MODULE')
        if (fields.name !== name) throw new HarnessError('Invalid skill ' + path, 'INVALID_SKILL_FRONTMATTER')
        label(fields.description, path + ' description')
        const agent = join(folder, 'agents', 'openai.yaml')
        let title: string | undefined
        let kind: ProductSkillMeta['kind']
        if (existsSync(agent)) {
          const metadata = object(parse(readFileSync(agent, 'utf8')), agent)
          if (metadata.interface) {
            const display = object(metadata.interface, agent)
            if (typeof display.display_name === 'string') title = display.display_name
            if (display.kind === 'query' || display.kind === 'analysis' || display.kind === 'write') kind = display.kind
          }
        }
        catalog.skills.set(folder, { ...info, ...(title ? { title } : {}), ...(kind ? { kind } : {}) })
        catalog.keys.set(realpathSync.native(path), 'product/' + id + '/' + name)
        skillCount++
        for (const file of readdirSync(folder, { recursive: true, withFileTypes: true })) {
          const relative = join(file.parentPath, file.name).slice(root.length + 1).replaceAll('\\', '/')
          if (file.isDirectory()) continue
          if (!file.isFile() || !/\.(md|yaml)$/i.test(file.name) || file.name.startsWith('.')) throw new HarnessError('Unexpected skill resource ' + relative, 'INVALID_SKILL_RESOURCE')
          catalog.files.push(relative)
        }
      }
      if (!skillCount) throw new HarnessError('Empty skills directory ' + id, 'EMPTY_SKILL_DIRECTORY')
    }
    for (const raw of servers) {
      const server = object(raw, id + ' MCP')
      fieldsOf(server, manifestPath + ' mcp', ['serverName', 'transport', 'endpoint', 'headers', 'expandTemplates', 'toolLoading'])
      const serverName = label(server.serverName, id + ' serverName')
      const endpoint = label(server.endpoint, serverName + ' endpoint')
      endpoints ??= productEndpoints(brand)
      const address = label(endpoints[endpoint], endpoint)
      const url = new URL(address)
      catalog.endpoints.set(endpoint, address)
      const headers = object(server.headers, serverName + ' headers')
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(serverName) || catalog.servers.some(row => row.serverName === serverName)
        || server.transport !== 'streamable-http' || server.expandTemplates !== true
        || headers.Authorization !== '${credential:COS_TOKEN}' || Object.keys(headers).length !== 1
        || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash
        || (server.toolLoading !== 'on-demand' && server.toolLoading !== 'eager')) throw new HarnessError('Invalid or duplicate product MCP ' + serverName, 'INVALID_PRODUCT_MCP')
      info.servers.push(serverName)
      catalog.servers.push({ id: 'product:' + serverName, serverName, url: url.href, transport: server.transport, toolLoading: server.toolLoading, module: info, skillCount })
    }
  }
  return catalog
}
