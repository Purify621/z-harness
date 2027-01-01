/**
 * Build the node half to lib/index.js (single ESM bundle).
 *
 * External: the host's cordis (peer dependency resolved by the profile) and
 * node builtins. Everything else is inlined, so the published package is
 * self-contained on the host side.
 */
import { loadProduct } from '../src/product.ts'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const product = loadProduct(join(root, '../../../brand'))
console.log('[ui-capabilities] validated', product.skills.size, 'product skills and', product.servers.length, 'servers')

await build({
  entryPoints: [join(root, 'src', 'index.ts')],
  outfile: join(root, 'lib', 'index.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  sourcemap: true,
  // yaml stays external: bundling its CJS dist into the ESM output makes
  // esbuild's require shim throw "Dynamic require of process" under the
  // loader's real-ESM import. The profile installs it from "dependencies".
  // The installed skill-filesystem and MCP client are host-plane peers; keep shared provider identity.
  external: ['@deepseek-ai/cordis', '@deepseek-ai/dsh-error', '@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-mcp-client', 'yaml', 'zod', '@deepseek-ai/dsh-skill-filesystem'],
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
  },
  logLevel: 'info',
})

console.log('[ui-capabilities] node half written to lib/index.js')
