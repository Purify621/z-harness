import type { HeroBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import logo from './assets/logo.png'
import css from './brand.module.css'
import type { BrandKey } from './locales.ts'

/** Locale namespace registered with the brand slots. */
export const NS = 'zharness-brand'

/**
 * Render the product mark at the size requested by the sidebar or the home hero.
 * @param props - Host size and the localized product name used as the accessible name.
 * @returns the square product mark.
 */
export function BrandMark({ size, t }: (SidebarBrandMarkOwnerProps | HeroBrandMarkOwnerProps) & PropsLocale<typeof NS>) {
  const align = size <= 20 ? 'sidebar' : size >= 28 ? 'hero' : undefined
  return <img className={css.mark} src={logo} alt={t('name')} width={size} height={size}
    {...(align === undefined ? {} : { 'data-align': align })} />
}

/**
 * Render the product name beside the expanded sidebar mark.
 * @param props - Localized product name.
 * @returns the product name.
 */
export function BrandName({ t }: PropsLocale<typeof NS>) {
  return <span className={css.name}>{t('name')}</span>
}

export type { BrandKey }
