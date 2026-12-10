/** Read the fork's product brand. Absent file keeps the upstream product identity. */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const file = join(dirname(fileURLToPath(import.meta.url)), 'product.json')

/**
 * @returns {ProductBrand | undefined} Validated brand, or undefined when this checkout has no brand file.
 */
export function readProductBrand() {
  if (!existsSync(file)) return undefined
  const value = JSON.parse(readFileSync(file, 'utf8'))
  if (typeof value !== 'object' || value === null) throw new Error('brand/product.json must be an object')
  for (const key of ['displayName', 'slogan', 'packageName', 'executableName', 'appId', 'userDataName', 'officialName']) {
    if (typeof value[key] !== 'string' || value[key] === '') throw new Error(`brand/product.json ${key} must be a non-empty string`)
  }
  return {
    displayName: value.displayName,
    slogan: value.slogan,
    packageName: value.packageName,
    executableName: value.executableName,
    appId: value.appId,
    userDataName: value.userDataName,
    officialName: value.officialName,
    logoPath: join(dirname(file), 'logo.png'),
  }
}
