/** Product brand occupants for the sidebar and the blank-home mark. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { BrandMark, BrandName, COS_PANEL_ID, NS, preloadBrandMarks } from './Brand.tsx'
import { CosPage } from './CosPage.tsx'
import { CosSystemIcon } from './CosSystemIcon.tsx'
import { de, en, es, fr, ja, pt, ru, zh, type BrandKey } from './locales.ts'
import { ProductUserLauncher } from './ProductUser.tsx'
import { createProductUserSource, requestProductSignOut } from './product-user.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Product name shown in the sidebar and home mark. */
    'zharness-brand': BrandKey
  }
}

/** Rank below the default so this identity wins when another brand is also registered. */
const BRAND_PRIORITY = -10

/** Sidebar entry and main panel for the embedded COS page. */
const PANEL_ID = COS_PANEL_ID as MainPanelId

/** Services this plugin reads: slot registry and locale dictionaries. */
export const inject = ['slots', 'locale']

/**
 * Fill the sidebar brand seats and the home mark with the product identity.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  if (typeof Image !== 'undefined') ctx.effect(preloadBrandMarks, 'ui-brand-zharness: preload product marks')
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-brand-zharness: dictionaries')
  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', () =>
      ctx.slots.inject('conversation.hero.brand.mark', function* () {
        yield ctx.slots.register({ name: 'sidebar.brand.mark', priority: BRAND_PRIORITY, locale: NS }, BrandMark)
        yield ctx.slots.register({ name: 'sidebar.brand.name', priority: BRAND_PRIORITY, locale: NS }, BrandName)
        yield ctx.slots.register({ name: 'conversation.hero.brand.mark', priority: BRAND_PRIORITY, locale: NS }, BrandMark)
      })))
  const bridge = (globalThis as { dshProductUser?: { read(): Promise<unknown> } }).dshProductUser
  const productUser = createProductUserSource(bridge === undefined ? undefined : () => bridge.read())
  ctx.slots.inject('settings.launcher', function* () {
    yield ctx.slots.register({
      name: 'settings.launcher', locale: NS, inject: () => ({ hooks: { productUser }, signOut: requestProductSignOut }),
    }, ProductUserLauncher)
  })
  const t = ctx.locale.bind(NS)
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: -2,
    locale: NS,
    label: () => t('cos.panel'),
  }, CosSystemIcon))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
  }, CosPage))
  ctx.slots.inject('sidebar.autofold', () => ctx.slots.register({
    name: 'sidebar.autofold',
    id: PANEL_ID,
  }, () => null))
}
