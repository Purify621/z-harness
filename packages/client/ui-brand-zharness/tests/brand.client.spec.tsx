// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply as hostApply } from '../src/index.ts'
import { BrandMark, BrandName } from '../src/client/Brand.tsx'
import { apply, inject } from '../src/client/index.ts'
import { ProductUserLauncher } from '../src/client/ProductUser.tsx'
import { createProductUserSource, requestProductSignOut, type ProductUserView } from '../src/client/product-user.ts'

afterEach(cleanup)

const HOLES = ['sidebar.brand.mark', 'sidebar.brand.name', 'conversation.hero.brand.mark'] as const

function translate(key: string): string {
  return key
}

describe('product brand plugin', () => {
  it('keeps the host Loader entry inert', () => {
    expect(hostApply).not.toThrow()
  })

  it('reads the slot registry and locale dictionaries', () => {
    expect(inject).toEqual(['slots', 'locale'])
  })

  it('renders the product mark and name', () => {
    const mark = render(<BrandMark size={20} t={translate} />)
    expect(mark.getByRole('img', { name: 'name' }).getAttribute('width')).toBe('20')
    expect(mark.getByRole('img').getAttribute('data-align')).toBe('sidebar')
    cleanup()
    const hero = render(<BrandMark size={28} t={translate} />)
    expect(hero.getByRole('img').getAttribute('data-align')).toBe('hero')
    cleanup()
    expect(render(<BrandMark size={24} t={translate} />).getByRole('img').hasAttribute('data-align')).toBe(false)
    cleanup()
    expect(render(<BrandName t={translate} />).getByText('name')).toBeTruthy()
  })

  it('fills the brand slots and removes them on teardown', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    ctx.provide('locale', { register: () => () => {} })
    const slots = ctx.get('slots') as SlotRegistry
    const declare = () => slots.register({
      name: 'root',
      children: Object.fromEntries(HOLES.map(name => [name, { kind: 'single', scope: 'root' }])),
    } as never, () => null)
    declare()
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    for (const hole of HOLES) expect(slots.entries(hole)).toHaveLength(1)
    await fiber.dispose()
    for (const hole of HOLES) expect(slots.entries(hole)).toHaveLength(0)
  })

  it('occupies the settings launcher and removes it on teardown', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    ctx.provide('locale', { register: () => () => {} })
    const slots = ctx.get('slots') as SlotRegistry
    slots.register({
      name: 'root',
      children: { 'settings.launcher': { kind: 'single', scope: 'root' } },
    } as never, () => null)
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(slots.entries('settings.launcher')).toHaveLength(1)
    await fiber.dispose()
    expect(slots.entries('settings.launcher')).toHaveLength(0)
  })
})

const user: ProductUserView = {
  userName: '樊登乐', userAccount: 'ZZ009', departmentName: '智变项目部', avatarUrl: 'https://cdn.example/a.jpeg',
}

function useUser<T>(select: (value: ProductUserView | null) => T): T {
  return select(user)
}

function useNobody<T>(select: (value: ProductUserView | null) => T): T {
  return select(null)
}

function renderLauncher(options: {
  wide?: boolean
  user?: typeof useUser
  openSettings?: () => void
  signOut?: () => Promise<void>
  settingsShortcut?: { keys: readonly string[]; aria?: string }
  t?: (key: string) => string
} = {}) {
  // The launcher reads none of the global hooks. The settings slot still requires the standard seat.
  const globals = {} as Partial<GlobalStandardProps> as GlobalStandardProps
  return render(<ProductUserLauncher {...globals} wide={options.wide ?? true} settingsOpen={false}
    openSettings={options.openSettings ?? (() => {})} openOnboarding={() => {}}
    {...(options.settingsShortcut === undefined ? {} : { settingsShortcut: options.settingsShortcut })}
    signOut={options.signOut ?? (async () => {})} t={options.t ?? (key => key)}
    useProductUser={options.user ?? useUser} />)
}

describe('product user launcher', () => {
  it('opens settings from the menu and does not open it from the user row', () => {
    const openSettings = vi.fn()
    const signOut = vi.fn(async () => {})
    const view = renderLauncher({ openSettings, signOut, settingsShortcut: { keys: ['Ctrl', ','] } })
    expect(view.getByRole('button', { name: '樊登乐' }).textContent).toContain('ZZ009')
    fireEvent.click(view.getByRole('button'))
    expect(openSettings).not.toHaveBeenCalled()
    fireEvent.click(view.getByRole('menuitem', { name: 'settings' }))
    expect(openSettings).toHaveBeenCalledOnce()
    expect(signOut).not.toHaveBeenCalled()
  })

  it('signs out from the menu', () => {
    const openSettings = vi.fn()
    const signOut = vi.fn(async () => {})
    const view = renderLauncher({ openSettings, signOut })
    fireEvent.click(view.getByRole('button'))
    fireEvent.click(view.getByRole('menuitem', { name: 'signOut' }))
    expect(signOut).toHaveBeenCalledOnce()
    expect(openSettings).not.toHaveBeenCalled()
  })

  it('keeps the window when sign-out fails', async () => {
    const view = renderLauncher({ signOut: async () => { throw new Error('closed') } })
    fireEvent.click(view.getByRole('button'))
    fireEvent.click(view.getByRole('menuitem', { name: 'signOut' }))
    await Promise.resolve()
    expect(view.getByRole('button', { name: '樊登乐' })).toBeTruthy()
  })

  it('hides the account in the collapsed sidebar and falls back when no user is available', () => {
    const collapsed = renderLauncher({ wide: false })
    expect(collapsed.getByRole('button').textContent).not.toContain('ZZ009')
    cleanup()
    const empty = renderLauncher({ user: useNobody, t: key => key === 'signedIn' ? '已登录' : key })
    expect(empty.getByRole('button', { name: '已登录' })).toBeTruthy()
  })

  it('replaces an avatar that fails to load with the name initial', () => {
    const view = renderLauncher()
    const image = view.container.querySelector('img')
    if (image === null) throw new Error('avatar missing')
    fireEvent.error(image)
    expect(view.getByRole('button').textContent?.startsWith('樊')).toBe(true)
    expect(view.container.querySelector('img')).toBeNull()
  })

  it('publishes one desktop profile and ignores an unusable read', async () => {
    const pending = Promise.withResolvers<unknown>()
    const source = createProductUserSource(() => pending.promise)
    const seen: Array<ProductUserView | null> = []
    const stop = source.subscribe(() => { seen.push(source.getSnapshot()) })
    expect(source.getSnapshot()).toBeNull()
    pending.resolve(user)
    await pending.promise
    await vi.waitFor(() => { expect(seen).toEqual([user]) })
    stop()
    const rejected = Promise.reject(new Error('closed'))
    createProductUserSource(() => rejected)
    await rejected.catch((_error: unknown) => undefined)
    const unusable = [null, 'nope', { userName: 1 }, { userName: '' }, { userName: 'a' },
      { userName: 'a', userAccount: 'b' }, { userName: 'a', userAccount: 'b', departmentName: 'c' }]
    await Promise.all(unusable.map(async (value) => {
      const source = createProductUserSource(async () => value)
      await Promise.resolve()
      await Promise.resolve()
      expect(source.getSnapshot()).toBeNull()
    }))
    const absent = createProductUserSource(undefined)
    expect(absent.getSnapshot()).toBeNull()
    const listener = vi.fn()
    expect(absent.subscribe(listener)()).toBeUndefined()
    expect(listener).not.toHaveBeenCalled()
  })

  it('asks the desktop bridge to sign out and ignores a browser without that bridge', async () => {
    const global = globalThis as { dshProductUser?: { signOut?: () => Promise<void> } }
    await expect(requestProductSignOut()).resolves.toBeUndefined()
    const signOut = vi.fn(async () => {})
    global.dshProductUser = {}
    await expect(requestProductSignOut()).resolves.toBeUndefined()
    global.dshProductUser = { signOut }
    await requestProductSignOut()
    expect(signOut).toHaveBeenCalledOnce()
    delete global.dshProductUser
  })
})
