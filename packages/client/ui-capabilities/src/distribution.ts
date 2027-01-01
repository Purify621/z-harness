/** Immutable inputs for a single branded desktop package. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { sourceDefaults } from './source-policy.ts'
import { loadProduct } from './product.ts'
import { productDistributionLocale as copy } from './locale.ts'

function encode(data: object): Buffer {
  return Buffer.from(JSON.stringify(data, null, 2) + '\n')
}

/**
 * Capture the selection, skill resources and filtered service configuration before packaging.
 * @param brand Absolute source brand directory.
 * @returns A printable inventory and operations on the unpacked destination brand directory.
 */
export function productDistribution(brand: string) {
  const catalog = loadProduct(brand)
  const root = join(brand, 'capabilities')
  const selected = catalog.selections.filter(item => item.enabled)
  const registered = new Set(catalog.selections.map(item => item.id))
  const lines = catalog.selections.map(({ id, enabled }) => {
    if (!enabled) return `  ${copy.exclude}  ${id}`
    const skills = [...catalog.skills.values()].filter(skill => skill.id === id).length
    const servers = catalog.servers.filter(server => server.module.id === id).length
    return `  ${copy.include}  ${id}  ${copy.skill} ${String(skills)} / ${copy.mcp} ${String(servers)}`
  })
  for (const item of readdirSync(root, { withFileTypes: true })) {
    if (item.isDirectory() && !registered.has(item.name)) lines.push(`  ${copy.unregistered}  ${item.name}`)
  }
  const summary = [
    `${copy.module} ${String(selected.length)}`,
    `${copy.skill} ${String(catalog.skills.size)}`,
    `${copy.mcp} ${String(catalog.servers.length)}`,
  ].join(' / ')
  const services: unknown = JSON.parse(readFileSync(join(brand, 'services.json'), 'utf8'))
  if (!services || typeof services !== 'object' || Array.isArray(services)) throw new HarnessError('Invalid brand/services.json', 'INVALID_PRODUCT_DISTRIBUTION')
  const files = new Map<string, Buffer>()
  const legacy = join(brand, 'legacy-skill-hashes.json')
  if (existsSync(legacy)) files.set('legacy-skill-hashes.json', readFileSync(legacy))
  files.set('skill-sources.json', encode(sourceDefaults(brand)))
  files.set('services.json', encode({ ...services, mcpEndpoints: Object.fromEntries(catalog.endpoints) }))
  files.set('capabilities/capabilities.json', encode({ version: 1, packages: selected }))
  const directories = new Set(['capabilities'])
  for (const file of catalog.files) {
    if (file === 'capabilities.json') continue
    const path = 'capabilities/' + file
    files.set(path, readFileSync(join(root, file)))
    for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) directories.add(path.slice(0, i))
  }

  function verify(destination: string): void {
    const dir = join(destination, 'capabilities')
    if (!lstatSync(dir).isDirectory()) throw new HarnessError('Invalid output directory ' + dir, 'INVALID_PRODUCT_DISTRIBUTION')
    for (const item of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      const path = relative(destination, join(item.parentPath, item.name)).split(sep).join('/')
      if (item.isDirectory() ? !directories.has(path) : !item.isFile() || !files.has(path)) {
        throw new HarnessError('Unexpected product resource: ' + path, 'INVALID_PRODUCT_DISTRIBUTION')
      }
    }
    for (const [path, bytes] of files) {
      const output = join(destination, path)
      if (!lstatSync(output).isFile() || !readFileSync(output).equals(bytes)) throw new HarnessError('Product resource mismatch: ' + path, 'INVALID_PRODUCT_DISTRIBUTION')
    }
    const installed = loadProduct(destination)
    if (installed.skills.size !== catalog.skills.size || installed.servers.length !== catalog.servers.length) {
      throw new HarnessError('Installed product catalog differs from the selected modules', 'INVALID_PRODUCT_DISTRIBUTION')
    }
  }

  return {
    summary,
    inventory: [...lines, `  ${copy.total}  ${summary}`].join('\n'),
    verify,
    write(destination: string): void {
      if (existsSync(join(destination, 'capabilities')) || existsSync(join(destination, 'services.json'))) {
        throw new HarnessError('Existing product resources in ' + destination + '. Use a clean packaging output directory.', 'INVALID_PRODUCT_DISTRIBUTION')
      }
      for (const [path, bytes] of files) {
        const output = join(destination, path)
        mkdirSync(dirname(output), { recursive: true })
        writeFileSync(output, bytes, { flag: 'wx' })
      }
      verify(destination)
    },
  }
}
