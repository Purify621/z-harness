import type { HeroBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import heroLogo from './assets/hero-logo.png'
import logo from './assets/logo.png'
import css from './brand.module.css'
import type { BrandKey } from './locales.ts'

/**
 * Home wordmark box. The file is 1024×374 and the ink occupies 287px of that
 * height, so 34px of box makes the letters the same height as the 26px title.
 */
const HERO_WORDMARK_HEIGHT = 34
const HERO_WORDMARK_WIDTH = 93

/** Locale namespace registered with the brand slots. */
export const NS = 'zharness-brand'

/**
 * Keep both PNGs available through the first render, even when navigation is slow.
 * @returns A disposer for the image requests.
 */
export function preloadBrandMarks(): () => void {
  const images = [heroLogo, logo].map((src) => {
    const image = new Image()
    image.fetchPriority = 'high'
    image.src = src
    if (typeof image.decode === 'function') {
      void image.decode().catch((_error: unknown) => {
        // The visible image still loads normally and has the product name as alternative text.
      })
    }
    return image
  })
  return () => {
    for (const image of images) image.removeAttribute('src')
  }
}

/**
 * Render the product mark at the size requested by the sidebar or the home hero.
 * The home uses the wide wordmark at title height. The sidebar keeps the square mark.
 * @param props - Host size and the localized product name used as the accessible name.
 * @returns the product mark.
 */
export function BrandMark({ size, t }: (SidebarBrandMarkOwnerProps | HeroBrandMarkOwnerProps) & PropsLocale<typeof NS>) {
  const hero = size >= 28
  let align: 'sidebar' | 'hero' | undefined
  if (size <= 20) align = 'sidebar'
  else if (hero) align = 'hero'
  return <img className={css.mark} src={hero ? heroLogo : logo} alt={t('name')} decoding="sync"
    width={hero ? HERO_WORDMARK_WIDTH : size} height={hero ? HERO_WORDMARK_HEIGHT : size}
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

/** Panel id whose selection collapses the sidebar. Shared with the autofold registration. */
export const COS_PANEL_ID = 'cos-system'

export type { BrandKey }
