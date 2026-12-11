import { describe, expect, it } from 'vitest'
import { brandLocale, readProductBrand } from '../src/brand.ts'
import { resolveDesktopLocale } from '../src/locale.ts'

describe('product brand', () => {
  it('reads the checkout brand file', () => {
    expect(readProductBrand()).toMatchObject({
      displayName: '智界4.0',
      slogan: '智变无限，全球领先',
      packageName: 'zharness',
      appId: 'app.zharness.desktop',
      userDataName: 'zharness',
    })
  })

  it('replaces the upstream product name and welcome slogan', () => {
    const brand = readProductBrand()
    const locale = brandLocale(resolveDesktopLocale('zh-CN'), brand)
    expect(locale.messages.welcomeTitle).toBe('智界4.0')
    expect(locale.messages.aboutMenu).toBe('关于 智界4.0')
    expect(locale.messages.welcomeDescription).toBe('智变无限，全球领先')
    expect(locale.messages.quit).toBe('退出')
  })

  it('leaves a dictionary unchanged without a brand', () => {
    const locale = resolveDesktopLocale('en')
    expect(brandLocale(locale, undefined)).toBe(locale)
  })
})
