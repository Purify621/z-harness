/** Validated product identity from brand/product.json. */
export interface ProductBrand {
  /** Name shown in every language. */
  readonly displayName: string
  /** Welcome and About line. */
  readonly slogan: string
  /** Install directory and artifact prefix. */
  readonly packageName: string
  /** Installed executable name. */
  readonly executableName: string
  /** Reverse-DNS application id. */
  readonly appId: string
  /** Electron user-data directory name. */
  readonly userDataName: string
  /** Upstream name replaced in Desktop dictionaries and installer text. */
  readonly officialName: string
  /** Absolute path of the square mark. */
  readonly logoPath: string
}

/**
 * Read the brand beside this module.
 * @returns the brand, or undefined when product.json is absent.
 */
export function readProductBrand(): ProductBrand | undefined
