/** Product distribution and user preference checks, without network or live credentials. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, cpSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { productDistribution } from '../../src/distribution.ts'
import { mountModulePolicy } from '../../src/module-policy.ts'
import type { HostSkill } from '../../src/types.ts'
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
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

function json(path: string): unknown {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'))
  return value
}

type FixtureServices = { cosOrigin: string; mcpEndpoints: Record<string, string> }
type FixtureManifest = { mcp: Array<{ endpoint: string }> }

function select(dir: string, enabled: string[]) {
  writeFileSync(join(dir, 'capabilities/capabilities.json'), JSON.stringify({
    version: 1, packages: ['cos-cost', 'cos-sc', 'cos-product', 'cos-equ', 'cos-order', 'cos-plan'].map(id => ({ id, enabled: enabled.includes(id) })),
  }))
}

function source() {
  const dir = fixture()
  cpSync(join(brand, 'legacy-skill-hashes.json'), join(dir, 'legacy-skill-hashes.json'))
  cpSync(join(brand, 'capabilities'), join(dir, 'capabilities'), { recursive: true })
  writeFileSync(join(dir, 'services.json'), JSON.stringify({
    cosOrigin: 'https://example.com',
    mcpEndpoints: Object.fromEntries(['cos-cost', 'cos-sc', 'cos-product', 'cos-equ', 'cos-order', 'cos-plan', 'unused'].map(id => [id, 'https://example.com/' + id])),
  }))
  return dir
}

it('distributes the current selection with the same skills and servers after relocation', () => {
  const catalog = loadProduct(brand)
  const installed = fixture()
  productDistribution(brand).write(installed)
  const copy = loadProduct(installed)
  expect(copy.servers).toEqual(catalog.servers)
  expect(copy.skills.size).toBe(catalog.skills.size)
  expect([...copy.keys.values()].sort()).toEqual([...catalog.keys.values()].sort())
  expect(copy.selections).toEqual(catalog.selections.filter(item => item.enabled))
})

it('checks the full COS resource set independently of the release selection', () => {
  const dir = source()
  select(dir, ['cos-cost', 'cos-sc', 'cos-product', 'cos-equ', 'cos-order', 'cos-plan'])
  const catalog = loadProduct(dir)
  expect(catalog.files).toContain('cos-sc/skills/erp-document-number-recognition/references/单据类型代码对照.md')
  expect([...catalog.skills.values()].every(skill => skill.title && skill.kind)).toBe(true)
  expect(catalog.files.filter(file => file.endsWith('/SKILL.md')).every(file =>
    /^whenToUse:/m.test(readFileSync(join(dir, 'capabilities', file), 'utf8')))).toBe(true)
})

it.each([['cos-cost', 'cos-product'], ['cos-sc'], []].map(enabled => ({ enabled })))(
  'only distributes selected modules, endpoints and files for $enabled', ({ enabled }) => {
    const dir = source()
    select(dir, enabled)
    const snapshot = productDistribution(dir)
    const dest = fixture()
    snapshot.write(dest)
    const output = loadProduct(dest)
    expect(output.servers.map(row => row.serverName)).toEqual(enabled)
    expect(output.selections.map(item => item.id)).toEqual(enabled)
    expect(readdirSync(join(dest, 'capabilities')).sort()).toEqual(['capabilities.json', ...enabled].sort())
    expect(output.skills.size).toBe(enabled.reduce((count, id) => count + readdirSync(join(dir, 'capabilities', id, 'skills')).length, 0))
    const services = (json(join(dest, 'services.json')) as FixtureServices)
    expect(Object.keys(services.mcpEndpoints)).toEqual(enabled)
    expect(services.cosOrigin).toBe('https://example.com')
    expect((json(join(dir, 'services.json')) as FixtureServices).mcpEndpoints.unused).toBeDefined()
  },
)

it('adds supplemental endpoint mappings without rewriting the base service config and flattens only the selected mappings', () => {
  const dir = source()
  select(dir, ['cos-equ'])
  const base = { cosOrigin: 'https://example.com', mcpEndpoints: { 'cos-cost': 'https://example.com/cost' } }
  const basePath = join(dir, 'services.json')
  const overlayPath = join(dir, 'mcp-endpoints.json')
  writeFileSync(basePath, JSON.stringify(base))
  const extra = { 'cos-equ': 'https://example.com/equipment', 'cos-plan': 'https://example.com/plan' }
  writeFileSync(overlayPath, JSON.stringify(extra))
  const catalog = loadProduct(dir)
  expect(catalog.servers.map(row => row.serverName)).toEqual(['cos-equ'])
  expect([...catalog.endpoints]).toEqual([['cos-equ', extra['cos-equ']]])
  const dest = fixture()
  productDistribution(dir).write(dest)
  expect(json(join(dest, 'services.json'))).toEqual({ ...base, mcpEndpoints: { 'cos-equ': extra['cos-equ'] } })
  expect(existsSync(join(dest, 'mcp-endpoints.json'))).toBe(false)
  expect(json(basePath)).toEqual(base)
  writeFileSync(overlayPath, JSON.stringify({ ...extra, 'cos-cost': 'https://example.com/duplicate' }))
  expect(() => loadProduct(dir)).toThrow(/Invalid or duplicate supplemental MCP endpoint/)
  for (const address of ['not a url', 'https://user:example@example.com/equipment', 'https://example.com/equipment?token=placeholder']) {
    writeFileSync(overlayPath, JSON.stringify({ 'cos-equ': address }))
    expect(() => loadProduct(dir)).toThrow(/Invalid supplemental MCP endpoint/)
  }
})

it('filters by endpoint reference even when an excluded module shares that address', () => {
  const dir = source()
  select(dir, ['cos-cost'])
  const file = join(dir, 'capabilities/cos-cost/manifest.json')
  const manifest = json(file) as FixtureManifest
  const server = manifest.mcp[0]
  if (!server) throw new HarnessError('Missing fixture MCP entry', 'TEST_MCP_FIXTURE_MISSING')
  server.endpoint = 'cos-sc'
  writeFileSync(file, JSON.stringify(manifest))
  const dest = fixture()
  productDistribution(dir).write(dest)
  expect((json(join(dest, 'services.json')) as FixtureServices).mcpEndpoints).toEqual({ 'cos-sc': 'https://example.com/cos-sc' })
})

it('rejects stale output on a second build and detects edits or leftovers after staging', () => {
  const dir = source()
  select(dir, ['cos-cost', 'cos-sc'])
  const dest = fixture()
  productDistribution(dir).write(dest)
  select(dir, ['cos-cost'])
  const next = productDistribution(dir)
  expect(() => { next.write(dest) }).toThrow(/clean packaging/)
  expect(() => { next.verify(dest) }).toThrow(/cos-sc/)
  const clean = fixture()
  next.write(clean)
  writeFileSync(join(clean, 'services.json'), '{}')
  expect(() => { next.verify(clean) }).toThrow(/services.json/)
})

it('reports misplaced switches and unknown fields instead of silently defaulting', () => {
  const dir = source()
  select(dir, ['cos-cost'])
  const file = join(dir, 'capabilities/cos-cost/manifest.json')
  writeFileSync(file, JSON.stringify({ ...(json(file) as Record<string, unknown>), enabled: false }))
  expect(() => loadProduct(dir)).toThrow(/manifest.json.*enabled.*capabilities.json/)
  const index = join(dir, 'capabilities/capabilities.json')
  writeFileSync(index, JSON.stringify({ version: 1, packages: [{ id: 'cos-cost', enable: false }] }))
  expect(() => loadProduct(dir)).toThrow(/unknown field enable/)
  writeFileSync(index, JSON.stringify({ version: 1, packages: [{ id: 'cos-cost', enabled: 'false' }] }))
  expect(() => loadProduct(dir)).toThrow(/boolean/)
})

it('rejects missing or mismatched ownership for a skill that depends on MCP', () => {
  const dir = source()
  select(dir, ['cos-cost'])
  const path = join(dir, 'capabilities/cos-cost/skills/cos-cost-query/SKILL.md')
  const text = readFileSync(path, 'utf8')
  writeFileSync(path, text.replace('zharnessModule: cos-cost', 'zharnessModule: cos-sc'))
  expect(() => loadProduct(dir)).toThrow(/Invalid skill module/)
  writeFileSync(path, text.replace(/metadata:\r?\n  zharnessModule: cos-cost\r?\n/, ''))
  expect(() => loadProduct(dir)).toThrow(/Expected object.*SKILL.md/)
})

it('honors the current release selection without making product switches a fixed test requirement', () => {
  const config = json(join(brand, 'capabilities', 'capabilities.json')) as { packages: Array<{ id: string; enabled: boolean }> }
  const catalog = loadProduct(brand)
  const enabled = config.packages.filter(item => item.enabled).map(item => item.id)
  expect(catalog.selections).toEqual(config.packages)
  expect([...catalog.modules.keys()]).toEqual(enabled)
  expect(catalog.servers.every(server => enabled.includes(server.module.id))).toBe(true)
  expect([...catalog.skills.values()].every(skill => enabled.includes(skill.id))).toBe(true)
})

it('ships the selected COS skills, reference tables and named HTTP servers', () => {
  const full = source()
  select(full, ['cos-cost', 'cos-sc', 'cos-product', 'cos-equ', 'cos-order', 'cos-plan'])
  cpSync(join(brand, 'services.json'), join(full, 'services.json'))
  cpSync(join(brand, 'mcp-endpoints.json'), join(full, 'mcp-endpoints.json'))
  const catalog = loadProduct(full)
  expect(catalog.servers.map(row => [row.serverName, row.skillCount, new URL(row.url).hostname, new URL(row.url).port])).toEqual([
    ['cos-cost', 7, '10.10.0.233', '18008'],
    ['cos-sc', 27, '10.10.0.233', '18009'],
    ['cos-product', 1, '10.10.0.233', '18010'],
    ['cos-equ', 6, '10.10.0.233', '18011'],
    ['cos-order', 1, '10.10.0.233', '18024'],
    ['cos-plan', 1, '10.10.0.233', '18012'],
  ])
  expect(catalog.files).toContain('cos-sc/skills/erp-document-number-recognition/references/单据类型代码对照.md')
  const installed = fixture()
  productDistribution(full).write(installed)
  const copy = loadProduct(installed)
  expect(copy.servers).toEqual(catalog.servers)
  expect(copy.skills.size).toBe(43)
  expect([...copy.keys.values()].sort()).toEqual([...catalog.keys.values()].sort())
  expect([...catalog.skills.values()].every(skill => skill.title && skill.kind)).toBe(true)
  expect([...catalog.files].filter(file => file.endsWith('/SKILL.md')).every(file =>
    /^whenToUse:/m.test(readFileSync(join(full, 'capabilities', file), 'utf8')))).toBe(true)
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

it('hides excluded modules and exact legacy copies without suppressing unrelated personal files', () => {
  const dir = source()
  const installed = fixture()
  select(dir, [])
  productDistribution(dir).write(installed)
  let allows = (_skill: HostSkill) => true
  let blocked = (_skill: HostSkill) => false
  const registry = {
    registerSourceFilter(fn: typeof allows) { allows = fn; return { refresh() {}, dispose() {} } },
    registerInvocationBlocker(fn: typeof blocked) { blocked = fn; return () => undefined },
  }
  const hidden = mountModulePolicy(registry, loadProduct(installed), installed)
  const path = join(dir, 'SKILL.md')
  const name = 'cos-cost-query'
  const skill: HostSkill = { path, name, source: 'user-dsh', provider: 'files', description: 'personal',
    invocation: { modelInvocable: true, userInvocable: true }, resourceBase: { kind: 'directory', path: dir } }
  const copy = { ...skill, name: 'my-copy', metadata: { zharnessModule: 'cos-cost' } }
  const text = readFileSync(join(dir, 'capabilities/cos-cost/skills', name, 'SKILL.md'), 'utf8')
  writeFileSync(path, text.replace(/metadata:\r?\n  zharnessModule: cos-cost\r?\n/, ''))
  expect(allows(skill)).toBe(false)
  expect(allows(copy)).toBe(false)
  writeFileSync(path, 'independent document')
  expect(allows(skill)).toBe(true)
  hidden.dispose()
  select(dir, ['cos-cost'])
  const catalog = loadProduct(dir)
  const active = mountModulePolicy(registry, catalog, dir)
  const server = catalog.servers[0]
  if (!server) throw new HarnessError('Missing cost service fixture', 'TEST_MCP_FIXTURE_MISSING')
  const row = { ...server, scope: 'global' as const, product: true, disabled: false }
  expect(allows(copy)).toBe(true)
  active.update({ servers: [{ ...row, disabled: true }] })
  expect(blocked(copy)).toBe(true)
  expect(blocked(skill)).toBe(false)
  active.update({ servers: [row] })
  expect(blocked(copy)).toBe(false)
  active.update({ servers: [{ ...row, shadowed: true }] })
  expect(blocked(copy)).toBe(true)
  active.dispose()
})
