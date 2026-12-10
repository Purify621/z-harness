/** Pure product-name replacement for Desktop dictionaries. No filesystem or Electron access. */
import type { DesktopLocale, DesktopMessages } from './locale.ts'

/** Fields owned by brand/product.json. */
export interface ProductBrand {
  readonly displayName: string
  readonly slogan: string
  readonly packageName: string
  readonly executableName: string
  readonly appId: string
  readonly userDataName: string
  readonly officialName: string
  readonly logoPath: string
}

/**
 * Replace the upstream product name and welcome slogan.
 * @param locale - Dictionary selected for this window.
 * @param brand - Product brand, or undefined to keep the dictionary.
 * @returns a copied dictionary when a brand is applied.
 */
export function brandLocale(locale: DesktopLocale, brand: ProductBrand | undefined): DesktopLocale {
  if (brand === undefined) return locale
  const messages = { ...locale.messages }
  for (const key of Object.keys(messages) as (keyof DesktopMessages)[]) {
    messages[key] = messages[key].replaceAll(brand.officialName, brand.displayName) as DesktopMessages[typeof key]
  }
  messages.welcomeDescription = brand.slogan as DesktopMessages['welcomeDescription']
  return { id: locale.id, messages }
}
