import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { clientBundle } from '../tsdown.client.ts'

const root = dirname(createRequire(import.meta.url).resolve('fflate/package.json'))
const notice = readFileSync(join(root, 'LICENSE'), 'utf8').trimEnd().split('\n').map(line => '// ' + line).join('\n')

export default clientBundle(import.meta.dirname, ['lib/types/index.js'], {
  clientBanner: () => notice,
})
