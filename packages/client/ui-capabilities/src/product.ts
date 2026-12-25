/** Product-owned resources shared by the packager and the host. */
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
  roots: string[]
  skills: Map<string, ProductSkillMeta>
  keys: Map<string, string>
  servers: ProductServer[]
  files: string[]
}

function object(input: unknown, field: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected object for ' + field)
  return input as Record<string, unknown>
}

function label(input: unknown, field: string): string {
  if (typeof input !== 'string' || !input.trim()) throw new Error('Missing ' + field)
  return input
}

function read(path: string) {
  return object(JSON.parse(readFileSync(path, 'utf8')), path)
}

/**
 * Validate the selected modules and return only their distributable files.
 * @param brand Absolute product resource directory.
 * @returns Module metadata, skill roots and credential-free server addresses.
 */
export function loadProduct(brand: string): ProductCatalog {
  const root = realpathSync.native(join(brand, 'capabilities'))
  const catalog: ProductCatalog = { roots: [], skills: new Map(), keys: new Map(), servers: [], files: ['capabilities.json'] }
  const index = read(join(root, 'capabilities.json'))
  if (index.version !== 1 || !Array.isArray(index.packages)) throw new Error('Invalid capabilities.json')
  const ids = new Set<string>()
  const names = new Set<string>()
  let endpoints: Record<string, unknown> | undefined
  const grammar = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
  for (const entry of index.packages) {
    const selection = object(entry, 'package')
    const id = label(selection.id, 'package id')
    if (!grammar.test(id) || ids.has(id) || typeof selection.enabled !== 'boolean') throw new Error('Invalid or duplicate module ' + id)
    ids.add(id)
    if (!selection.enabled) continue
    const dir = join(root, id)
    if (!lstatSync(dir).isDirectory()) throw new Error('Invalid module directory ' + id)
    const manifestPath = join(dir, 'manifest.json')
    if (!lstatSync(manifestPath).isFile()) throw new Error('Invalid manifest ' + id)
    const manifest = read(manifestPath)
    const servers = manifest.mcp ?? []
    if (manifest.id !== id || !Array.isArray(servers) || (!servers.length && !manifest.skills)) throw new Error('Invalid manifest for ' + id)
    const info: ProductModule = { id, name: label(manifest.name, id + ' name'), version: label(manifest.version, id + ' version'), servers: [] }
    catalog.files.push(id + '/manifest.json')
    let skillCount = 0
    if (manifest.skills !== undefined) {
      const settings = object(manifest.skills, id + ' skills')
      if (settings.directory !== './skills' || settings.autoDiscover !== true) throw new Error('Invalid skills settings for ' + id)
      const skills = join(dir, 'skills')
      if (!lstatSync(skills).isDirectory()) throw new Error('Invalid skills directory ' + id)
      catalog.roots.push(skills)
      for (const item of readdirSync(skills, { withFileTypes: true })) {
        const name = item.name
        if (!item.isDirectory() || !grammar.test(name) || names.has(name)) throw new Error('Invalid or duplicate skill ' + name)
        names.add(name)
        const folder = join(skills, name)
        const path = join(folder, 'SKILL.md')
        if (!lstatSync(path).isFile()) throw new Error('Invalid skill file ' + path)
        const header = /^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/.exec(readFileSync(path, 'utf8'))
        const fields = object(parse(header?.[1] ?? ''), path)
        if (fields.name !== name) throw new Error('Invalid skill ' + path)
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
          if (!file.isFile() || !/\.(md|yaml)$/i.test(file.name) || file.name.startsWith('.')) throw new Error('Unexpected skill resource ' + relative)
          catalog.files.push(relative)
        }
      }
      if (!skillCount) throw new Error('Empty skills directory ' + id)
    }
    for (const raw of servers) {
      const server = object(raw, id + ' MCP')
      const serverName = label(server.serverName, id + ' serverName')
      const endpoint = label(server.endpoint, serverName + ' endpoint')
      endpoints ??= object(read(join(brand, 'services.json')).mcpEndpoints, 'mcpEndpoints')
      const url = new URL(label(endpoints[endpoint], endpoint))
      const headers = object(server.headers, serverName + ' headers')
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(serverName) || catalog.servers.some(row => row.serverName === serverName)
        || server.transport !== 'streamable-http' || server.expandTemplates !== true
        || headers.Authorization !== '${credential:COS_TOKEN}' || Object.keys(headers).length !== 1
        || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash
        || (server.toolLoading !== 'on-demand' && server.toolLoading !== 'eager')) throw new Error('Invalid or duplicate product MCP ' + serverName)
      info.servers.push(serverName)
      catalog.servers.push({ id: 'product:' + serverName, serverName, url: url.href, transport: server.transport, toolLoading: server.toolLoading, module: info, skillCount })
    }
  }
  return catalog
}
