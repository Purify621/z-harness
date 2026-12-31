/** Fork product identity. Tests and checkouts without brand/product.json keep the upstream strings. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app } from 'electron'
import { type ProductBrand } from './brand-locale.ts'

export type { ProductBrand } from './brand-locale.ts'
export { brandLocale } from './brand-locale.ts'

function brandFile(): string | undefined {
  const packaged = typeof process.resourcesPath === 'string'
    ? join(process.resourcesPath, 'brand', 'product.json')
    : undefined
  const checkout = fileURLToPath(new URL('../../../brand/product.json', import.meta.url))
  if (packaged !== undefined && existsSync(packaged)) return packaged
  if (existsSync(checkout)) return checkout
  return undefined
}

/**
 * Read the checkout or packaged product brand.
 * @returns the brand, or undefined when this build has no brand file.
 */
export function readProductBrand(): ProductBrand | undefined {
  const path = brandFile()
  if (path === undefined) return undefined
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (typeof value !== 'object' || value === null) throw new HarnessError('brand/product.json must be an object', 'PRODUCT_BRAND_INVALID')
  const record = value as Record<string, unknown>
  for (const key of ['displayName', 'slogan', 'packageName', 'executableName', 'appId', 'userDataName', 'officialName'] as const) {
    if (typeof record[key] !== 'string' || record[key] === '') {
      throw new HarnessError(`brand/product.json ${key} must be a non-empty string`, 'PRODUCT_BRAND_INVALID')
    }
  }
  const directory = dirname(path)
  return {
    displayName: record.displayName as string,
    slogan: record.slogan as string,
    packageName: record.packageName as string,
    executableName: record.executableName as string,
    appId: record.appId as string,
    userDataName: record.userDataName as string,
    officialName: record.officialName as string,
    logoPath: join(directory, 'logo.png'),
  }
}

/**
 * Brand used by the running shell. Unit tests keep the upstream identity.
 * @returns the product brand outside Vitest.
 */
export function activeProductBrand(): ProductBrand | undefined {
  if (process.env.VITEST !== undefined) return undefined
  return readProductBrand()
}

/**
 * Apply the product name to Electron's user-data directory before the first path read.
 * Vitest imports this module while exercising the upstream shell, so the rename stays off there.
 */
export function installProductBrand(): void {
  const brand = activeProductBrand()
  if (brand === undefined) return
  app.setName(brand.userDataName)
  if (process.platform === 'win32') app.setAppUserModelId(brand.appId)
}
