/** Product distribution and user preference checks, without network or live credentials. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, cpSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { loadProduct } from '../../src/product.ts'
import { mountPolicy } from '../../src/policy.ts'

const brand = fileURLToPath(new URL('../../../../../brand/', import.meta.url))
const temporary: string[] = []
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'zj-product-'))
  temporary.push(dir)
  return dir
}
afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true })
})

it('ships the selected COS skills, reference tables and named HTTP servers', () => {
  const catalog = loadProduct(brand)
  expect(catalog.servers.map(row => [row.serverName, row.skillCount, new URL(row.url).hostname, new URL(row.url).port])).toEqual([
    ['cos-cost', 7, '10.10.0.233', '18008'],
    ['cos-sc', 27, '10.10.0.233', '18009'],
    ['cos-product', 1, '10.10.0.233', '18010'],
  ])
  expect(catalog.files).toContain('cos-sc/skills/erp-document-number-recognition/references/单据类型代码对照.md')
  const installed = fixture()
  for (const file of catalog.files) {
    cpSync(join(brand, 'capabilities', file), join(installed, 'capabilities', file))
  }
  writeFileSync(join(installed, 'services.json'), JSON.stringify({
    mcpEndpoints: Object.fromEntries(catalog.servers.map(row => [row.serverName, row.url])),
  }))
  const copy = loadProduct(installed)
  expect(copy.servers).toEqual(catalog.servers)
  expect(copy.skills.size).toBe(35)
  expect([...copy.keys.values()].sort()).toEqual([...catalog.keys.values()].sort())
  expect([...catalog.skills.values()].every(skill => skill.title && skill.kind)).toBe(true)
  expect([...catalog.files].filter(file => file.endsWith('/SKILL.md')).every(file =>
    /^whenToUse:/m.test(readFileSync(join(brand, 'capabilities', file), 'utf8')))).toBe(true)
})

it('uses stable skill IDs after an installation moves', () => {
  const home = fixture()
  let active: ReadonlySet<string> = new Set()
  const skills = { registerDisabledFiles(files: ReadonlySet<string>) { active = files; return () => {} } }
  const key = 'product/finance/query'
  const previous = mountPolicy(skills, home)
  previous.set(['first'], false)
  previous.dispose()
  const original = mountPolicy(skills, home, new Map([['first', key]]))
  original.set(['first'], true)
  expect(active.size).toBe(0)
  original.set(['first'], false)
  original.dispose()
  const updated = mountPolicy(skills, home, new Map([['second', key]]))
  expect([...active]).toEqual(['second'])
  updated.set(['second'], true)
  expect(active.size).toBe(0)
  updated.dispose()
})

it('allows independent skills and MCP modules, skips excluded packages and rejects credential literals', () => {
  const dir = fixture()
  const root = join(dir, 'capabilities')
  mkdirSync(join(root, 'docs/skills/demo'), { recursive: true })
  mkdirSync(join(root, 'cos-cost'))
  const write = (path: string, data: object) => { writeFileSync(join(root, path), JSON.stringify(data)) }
  write('capabilities.json', { version: 1, packages: [
    { id: 'docs', enabled: true }, { id: 'cos-cost', enabled: true }, { id: 'excluded', enabled: false },
  ] })
  write('docs/manifest.json', { id: 'docs', name: 'Docs', version: '1', skills: { directory: './skills', autoDiscover: true } })
  writeFileSync(join(root, 'docs', 'skills', 'demo', 'SKILL.md'), '---\nname: demo\ndescription: Example\n---\nDemo')
  const cost = JSON.parse(readFileSync(join(brand, 'capabilities/cos-cost/manifest.json'), 'utf8')) as { skills?: unknown; mcp: { headers: Record<string, string> }[] }
  delete cost.skills
  write('cos-cost/manifest.json', cost)
  expect(() => loadProduct(dir)).toThrow(/services.json/)
  write('../services.json', { mcpEndpoints: { 'cos-cost': 'http://localhost/mcp' } })
  const catalog = loadProduct(dir)
  expect(catalog.servers[0]?.skillCount).toBe(0)
  expect(catalog.skills.size).toBe(1)
  const server = cost.mcp.at(0)
  if (server === undefined) throw new HarnessError('missing fixture MCP entry', 'TEST_MCP_FIXTURE_MISSING')
  server.headers.Authorization = 'literal'
  write('cos-cost/manifest.json', cost)
  expect(() => loadProduct(dir)).toThrow(/product MCP/)
})

it('rejects malformed module indexes, manifests, and unsafe distributable resources', () => {
  const dir = fixture()
  const root = join(dir, 'capabilities')
  const module = join(root, 'docs')
  const skill = join(module, 'skills', 'demo')
  mkdirSync(skill, { recursive: true })
  const json = (path: string, value: unknown) => { writeFileSync(join(root, path), JSON.stringify(value)) }
  const manifest = { id: 'docs', name: 'Docs', version: '1', skills: { directory: './skills', autoDiscover: true } }
  const index = { version: 1, packages: [{ id: 'docs', enabled: true }] }
  const body = '---\nname: demo\ndescription: Example\n---\nDemo'
  json('docs/manifest.json', manifest)
  writeFileSync(join(skill, 'SKILL.md'), body)
  for (const bad of [{ version: 2, packages: [] }, { version: 1, packages: {} }, null]) {
    json('capabilities.json', bad)
    expect(() => loadProduct(dir)).toThrow(HarnessError)
  }
  for (const packages of [[{ id: 'Bad', enabled: true }], [{ id: 'docs' }], [{ id: 'docs', enabled: false }, { id: 'docs', enabled: false }], [null]]) {
    json('capabilities.json', { version: 1, packages })
    expect(() => loadProduct(dir)).toThrow(HarnessError)
  }
  json('capabilities.json', index)
  for (const bad of [
    { ...manifest, id: 'other' }, { ...manifest, name: '' }, { ...manifest, version: null },
    { ...manifest, mcp: {} }, { ...manifest, skills: undefined }, { ...manifest, skills: null },
    { ...manifest, skills: { directory: '/unexpected', autoDiscover: true } },
    { ...manifest, skills: { directory: './skills', autoDiscover: false } },
  ]) {
    json('docs/manifest.json', bad)
    expect(() => loadProduct(dir)).toThrow(HarnessError)
  }
  json('docs/manifest.json', manifest)
  for (const bad of ['missing header', '---\nname: other\ndescription: Example\n---\n', '---\nname: demo\ndescription: ""\n---\n']) {
    writeFileSync(join(skill, 'SKILL.md'), bad)
    expect(() => loadProduct(dir)).toThrow(HarnessError)
  }
  writeFileSync(join(skill, 'SKILL.md'), body)
  for (const bad of ['.hidden.md', 'payload.js']) {
    const path = join(skill, bad)
    writeFileSync(path, 'unexpected')
    expect(() => loadProduct(dir)).toThrow(/Unexpected skill resource/)
    rmSync(path)
  }
  mkdirSync(join(skill, 'agents'))
  const agent = join(skill, 'agents', 'openai.yaml')
  writeFileSync(agent, 'interface: {}\n')
  expect([...loadProduct(dir).skills.values()][0]).not.toHaveProperty('title')
  writeFileSync(agent, 'interface:\n  display_name: Demo\n  kind: analysis\n')
  expect([...loadProduct(dir).skills.values()][0]).toMatchObject({ title: 'Demo', kind: 'analysis' })
})

it('validates product MCP endpoints and reserved authentication headers without connecting', () => {
  const dir = fixture()
  const root = join(dir, 'capabilities')
  mkdirSync(join(root, 'mcp'), { recursive: true })
  writeFileSync(join(root, 'capabilities.json'), JSON.stringify({ version: 1, packages: [{ id: 'mcp', enabled: true }] }))
  const endpoint = (url: string) => { writeFileSync(join(dir, 'services.json'), JSON.stringify({ mcpEndpoints: { example: url } })) }
  const valid = { serverName: 'reports', endpoint: 'example', transport: 'streamable-http', expandTemplates: true,
    headers: { Authorization: '${credential:COS_TOKEN}' }, toolLoading: 'eager' }
  const manifest = (servers: unknown[]) => { writeFileSync(join(root, 'mcp/manifest.json'), JSON.stringify({ id: 'mcp', name: 'MCP', version: '1', mcp: servers })) }
  endpoint('https://example.invalid/mcp')
  manifest([valid])
  expect(loadProduct(dir).servers[0]).toMatchObject({ serverName: 'reports', toolLoading: 'eager' })
  for (const invalid of [
    { ...valid, serverName: 'bad name' }, { ...valid, endpoint: 'unknown' }, { ...valid, transport: 'stdio' },
    { ...valid, expandTemplates: false }, { ...valid, headers: { ...valid.headers, Extra: 'unexpected' } },
    { ...valid, toolLoading: 'unknown' },
  ]) {
    manifest([invalid])
    expect(() => loadProduct(dir)).toThrow(HarnessError)
  }
  manifest([valid, valid])
  expect(() => loadProduct(dir)).toThrow(/duplicate product MCP/)
  manifest([valid])
  for (const url of ['ftp://example.invalid/mcp', 'https://user@example.invalid/mcp', 'https://:secret@example.invalid/mcp',
    'https://example.invalid/mcp?token=secret', 'https://example.invalid/mcp#fragment']) {
    endpoint(url)
    expect(() => loadProduct(dir)).toThrow(/Invalid or duplicate product MCP/)
  }
})
