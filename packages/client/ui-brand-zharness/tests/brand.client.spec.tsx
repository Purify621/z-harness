// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { createSlotRenderer } from '@deepseek-ai/dsh-client-ui-renderer/src/client/scoped-slots.tsx'
import type { GlobalStandardProps, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply as hostApply } from '../src/index.ts'
import { BrandMark, BrandName } from '../src/client/Brand.tsx'
import { CosPage } from '../src/client/CosPage.tsx'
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

  it('starts decoding both marks before any slots render and tolerates an unavailable image', async () => {
    const requests: string[] = []
    const release = vi.fn()
    vi.stubGlobal('Image', class {
      src = ''
      removeAttribute = release
      async decode() {
        requests.push(this.src)
        if (requests.length === 1) throw new Error('image unavailable')
      }
    })
    const ctx = new Context()
    try {
      await ctx.plugin(SlotRegistry).await()
      ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key })
      await ctx.plugin({ inject: [...inject], apply }).await()
      expect(requests).toHaveLength(2)
      const marks = render(<><BrandMark size={28} t={translate} /><BrandMark size={20} t={translate} /></>)
      expect(requests).toEqual(marks.getAllByRole('img').map(mark => mark.getAttribute('src')))
    } finally {
      vi.unstubAllGlobals()
      await ctx.fiber.dispose()
    }
    expect(release).toHaveBeenCalledTimes(2)
  })

  it('renders the product mark and name', () => {
    const mark = render(<BrandMark size={20} t={translate} />)
    expect(mark.getByRole('img', { name: 'name' }).getAttribute('width')).toBe('20')
    expect(mark.getByRole('img').getAttribute('data-align')).toBe('sidebar')
    cleanup()
    const hero = render(<BrandMark size={28} t={translate} />)
    expect(hero.getByRole('img').getAttribute('data-align')).toBe('hero')
    expect(hero.getByRole('img').getAttribute('width')).toBe('93')
    expect(hero.getByRole('img').getAttribute('height')).toBe('34')
    cleanup()
    expect(render(<BrandMark size={24} t={translate} />).getByRole('img').hasAttribute('data-align')).toBe(false)
    cleanup()
    expect(render(<BrandName t={translate} />).getByText('name')).toBeTruthy()
  })

  it('fills the brand slots and removes them on teardown', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key })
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

  it('registers the launcher and reads the desktop user without a browser Image constructor', async () => {
    vi.stubGlobal('Image', undefined)
    const read = vi.fn(async () => user)
    vi.stubGlobal('dshProductUser', { read })
    const ctx = new Context()
    try {
      await ctx.plugin(SlotRegistry).await()
      ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key })
      const slots = ctx.get('slots') as SlotRegistry
      slots.register({ name: 'root', children: { 'settings.launcher': { kind: 'single', scope: 'root' } } } as never, () => null)
      await ctx.plugin({ inject: [...inject], apply }).await()
      expect(read).toHaveBeenCalledOnce()
      const launch = slots.entries('settings.launcher')[0]!.inject!() as { hooks: { productUser: ReturnType<typeof createProductUserSource> } }
      await vi.waitFor(() => { expect(launch.hooks.productUser.getSnapshot()).toEqual(user) })
    } finally {
      vi.unstubAllGlobals()
      await ctx.fiber.dispose()
    }
  })

  it('occupies the settings launcher and removes it on teardown', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key })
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

  it('registers the COS system panel and removes it on teardown', async () => {
    const ctx = new Context()
    await ctx.plugin(SlotRegistry).await()
    ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key })
    const slots = ctx.get('slots') as SlotRegistry
    slots.install(createSlotRenderer())
    // The application root binds optional Session scope even with no selected Session.
    const absentSession = { key: undefined, hooks: {}, keyedHooks: {}, props: {} }
    const sessionSource = { getSnapshot: () => absentSession, subscribe: () => () => {} }
    slots.installScope('session', { current: sessionSource, bindingSource: () => sessionSource })
    slots.installLocale({
      bind: () => translate,
      getSnapshot: () => ({ revision: 0 }),
      subscribe: () => () => {},
    })
    slots.register({
      name: 'root',
      children: {
        'sidebar.panellist': { kind: 'list', scope: 'root' },
        main: { kind: 'keyed', scope: 'root' },
        'sidebar.autofold': { kind: 'list', scope: 'root' },
      },
    }, ({ renderSlot }: PropsRenderSlots<'sidebar.panellist'>) =>
      renderSlot('sidebar.panellist', { size: 18, active: false }))
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(slots.entries('sidebar.panellist').map(entry => entry.options.id)).toEqual(['cos-system'])
    expect(slots.entries('sidebar.panellist')[0]?.options.order).toBe(-2)
    const label = slots.entries('sidebar.panellist')[0]!.options.label
    if (typeof label !== 'function') throw new Error('COS label missing')
    expect(label()).toBe('cos.panel')
    const icon = render(slots.renderSlot('root', {}))
    expect(icon.container.querySelector('svg')?.getAttribute('width')).toBe('18')
    const autofold = slots.entries('sidebar.autofold')[0]!
    expect(autofold.options.id).toBe('cos-system')
    const Autofold = autofold.component as () => null
    expect(render(<Autofold />).container.textContent).toBe('')
    expect(slots.entries('main').map(entry => entry.options.key)).toEqual(['cos-system'])
    await fiber.dispose()
    expect(slots.entries('sidebar.panellist')).toHaveLength(0)
    expect(slots.entries('main')).toHaveLength(0)
  })
})

describe('COS page placeholder', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('measures the host again when the first load finishes', async () => {
    let release: () => void = () => {}
    const bridge = {
      show: vi.fn(() => new Promise<void>((resolve) => { release = resolve })),
      setBounds: vi.fn(async () => {}),
      hide: vi.fn(async () => {}),
    }
    const rects = [{ x: 280, width: 400 }, { x: 0, width: 1000 }]
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => {
      const next = rects.shift() ?? { x: 0, width: 1000 }
      return {
        x: next.x, y: 0, width: next.width, height: 700,
        top: 0, left: next.x, right: next.x + next.width, bottom: 700,
        toJSON() { return {} },
      }
    })
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
    const view = render(<CosPage t={key => key} />)
    await act(async () => { await Promise.resolve() })
    expect(bridge.show).toHaveBeenCalledWith(expect.objectContaining({ x: 280, width: 400 }))
    expect(bridge.setBounds).not.toHaveBeenCalled()
    await act(async () => { release(); await Promise.resolve() })
    expect(bridge.setBounds).toHaveBeenCalledWith(expect.objectContaining({ x: 0, width: 1000 }))
    view.unmount()
    vi.restoreAllMocks()
  })

  it('does not reveal the native page when a covering dialog appears during its first show', async () => {
    const pending = Promise.withResolvers<undefined>()
    const bridge = {
      show: vi.fn(async () => {}).mockReturnValueOnce(pending.promise),
      setBounds: vi.fn(async () => {}),
      hide: vi.fn(async () => {}),
    }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
    const view = render(<CosPage t={key => key} />)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    try {
      await act(async () => { await Promise.resolve() })
      expect(bridge.show).toHaveBeenCalledOnce()
      document.body.append(dialog)
      await act(async () => { await Promise.resolve() })
      await act(async () => { pending.resolve(undefined); await Promise.resolve() })
      expect(bridge.setBounds).not.toHaveBeenCalled()
      expect(bridge.hide).toHaveBeenCalledOnce()
      expect(view.getByRole('status').textContent).toBe('cos.loading')
      dialog.remove()
      await act(async () => { await Promise.resolve() })
      expect(bridge.show).toHaveBeenCalledTimes(2)
      expect(bridge.setBounds).toHaveBeenCalledOnce()
      expect(view.queryByRole('status')).toBeNull()
    } finally {
      dialog.remove()
      view.unmount()
    }
  })

  it('shows the embedded page and hides it when the panel leaves', async () => {
    const bridge = { show: vi.fn(async () => {}), setBounds: vi.fn(async () => {}), hide: vi.fn(async () => {}) }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
    const view = render(<CosPage t={key => key} />)
    await act(async () => { await Promise.resolve() })
    expect(bridge.show).toHaveBeenCalledOnce()
    view.unmount()
    expect(bridge.hide).toHaveBeenCalled()
  })

  it('cancels a queued reveal when the panel unmounts before the bridge starts', async () => {
    const bridge = { show: vi.fn(async () => {}), setBounds: vi.fn(async () => {}), hide: vi.fn(async () => {}) }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    const view = render(<CosPage t={translate} />)
    view.unmount()
    await act(async () => { await Promise.resolve() })
    expect(bridge.show).not.toHaveBeenCalled()
    expect(bridge.setBounds).not.toHaveBeenCalled()
    expect(bridge.hide).toHaveBeenCalledOnce()
  })

  it('does not mark a native view ready when setBounds finishes after a covering dialog appeared', async () => {
    const pending = Promise.withResolvers<undefined>()
    const bridge = {
      show: vi.fn(async () => {}), setBounds: vi.fn(async () => {}).mockReturnValueOnce(pending.promise),
      hide: vi.fn(async () => {}),
    }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    const view = render(<CosPage t={translate} />)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    try {
      await act(async () => { await Promise.resolve() })
      expect(bridge.setBounds).toHaveBeenCalledOnce()
      document.body.append(dialog)
      await act(async () => { await Promise.resolve() })
      await act(async () => { pending.resolve(undefined); await pending.promise })
      expect(view.getByRole('status').textContent).toBe('cos.loading')
      expect(bridge.hide).toHaveBeenCalledOnce()
    } finally {
      dialog.remove()
      view.unmount()
    }
  })

  it('skips a stale queued hide if the modal closes before the first show settles', async () => {
    const pending = Promise.withResolvers<undefined>()
    const bridge = {
      show: vi.fn(async () => {}).mockReturnValueOnce(pending.promise), setBounds: vi.fn(async () => {}),
      hide: vi.fn(async () => {}),
    }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    const view = render(<CosPage t={translate} />)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    try {
      await act(async () => { await Promise.resolve() })
      document.body.append(dialog)
      await act(async () => { await Promise.resolve() })
      dialog.remove()
      await act(async () => { await Promise.resolve() })
      await act(async () => { pending.resolve(undefined); await pending.promise })
      expect(bridge.hide).not.toHaveBeenCalled()
      expect(bridge.show).toHaveBeenCalledTimes(2)
      expect(view.queryByRole('status')).toBeNull()
    } finally {
      dialog.remove()
      view.unmount()
    }
  })

  it('does not publish a native page while initially covered and ignores resize during the dialog', async () => {
    let onResize: ResizeObserverCallback | undefined
    const bridge = { show: vi.fn(async () => {}), setBounds: vi.fn(async () => {}), hide: vi.fn(async () => {}) }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { onResize = callback }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    })
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    document.body.append(dialog)
    const view = render(<CosPage t={translate} />)
    try {
      await act(async () => { await Promise.resolve() })
      expect(bridge.show).not.toHaveBeenCalled()
      await act(async () => { onResize?.([], new ResizeObserver(() => {})); await Promise.resolve() })
      expect(bridge.setBounds).not.toHaveBeenCalled()
      dialog.remove()
      await act(async () => { await Promise.resolve() })
      expect(bridge.show).toHaveBeenCalledOnce()
      expect(bridge.setBounds).toHaveBeenCalledOnce()
    } finally {
      dialog.remove()
      view.unmount()
    }
  })

  it('ignores a rejected pending show after unmount and reports failures to hide', async () => {
    const pending = Promise.withResolvers<undefined>()
    const hideError = new Error('shell closed')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const bridge = {
      show: vi.fn(() => pending.promise),
      setBounds: vi.fn(async () => {}),
      hide: vi.fn(async () => { throw hideError }),
    }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    const view = render(<CosPage t={translate} />)
    await act(async () => { await Promise.resolve() })
    view.unmount()
    await act(async () => { pending.reject(new Error('cancelled')); await Promise.allSettled([pending.promise]) })
    expect(bridge.show).toHaveBeenCalledOnce()
    expect(bridge.setBounds).not.toHaveBeenCalled()
    expect(bridge.hide).toHaveBeenCalledOnce()
    expect(error).toHaveBeenCalledWith('COS page could not be hidden', hideError)
  })

  it('reports failed hide during failed show and while a modal is open', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const hideError = new Error('hide failed')
    const bridge = {
      show: vi.fn(async (): Promise<void> => { throw new Error('offline') }),
      setBounds: vi.fn(async () => {}),
      hide: vi.fn(async () => { throw hideError }),
    }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    const view = render(<CosPage t={translate} />)
    await act(async () => { await Promise.resolve() })
    expect(view.getByRole('button', { name: 'cos.retry' })).toBeTruthy()
    expect(error).toHaveBeenCalledWith('COS page could not be hidden', hideError)
    bridge.show.mockResolvedValueOnce(undefined)
    fireEvent.click(view.getByRole('button', { name: 'cos.retry' }))
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    try {
      await act(async () => { await Promise.resolve() })
      document.body.append(dialog)
      await act(async () => { await Promise.resolve() })
      // The failed attempt hides, retry disposal hides, and the modal hides the new page.
      expect(bridge.hide).toHaveBeenCalledTimes(3)
      expect(error).toHaveBeenCalledTimes(3)
    } finally {
      dialog.remove()
      view.unmount()
    }
  })

  it('says the page belongs to the desktop app when the shell bridge is absent', async () => {
    vi.stubGlobal('dshCosPage', undefined)
    const view = render(<CosPage t={key => key === 'cos.unavailable' ? '请在桌面应用中打开智变系统' : key} />)
    await act(async () => { await Promise.resolve() })
    expect(view.getByRole('status').textContent).toBe('请在桌面应用中打开智变系统')
  })

  it('offers a retry when the shell cannot open the page', async () => {
    const bridge = {
      show: vi.fn(async () => { throw new Error('offline') }),
      setBounds: vi.fn(async () => {}),
      hide: vi.fn(async () => {}),
    }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
    const view = render(<CosPage t={key => key} />)
    await act(async () => { await Promise.resolve() })
    expect(view.getByRole('button', { name: 'cos.retry' })).toBeTruthy()
    fireEvent.click(view.getByRole('button', { name: 'cos.retry' }))
    await act(async () => { await Promise.resolve() })
    expect(bridge.show).toHaveBeenCalledTimes(2)
  })

  it('hides the embedded page while a modal dialog is open and shows it again when the dialog closes', async () => {
    const bridge = { show: vi.fn(async () => {}), setBounds: vi.fn(async () => {}), hide: vi.fn(async () => {}) }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
    const view = render(<CosPage t={key => key} />)
    await act(async () => { await Promise.resolve() })
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    document.body.append(menu)
    await act(async () => { await Promise.resolve() })
    expect(bridge.hide).not.toHaveBeenCalled()
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    document.body.append(dialog)
    await act(async () => { await Promise.resolve() })
    expect(bridge.hide).toHaveBeenCalledOnce()
    dialog.remove()
    await act(async () => { await Promise.resolve() })
    expect(bridge.show).toHaveBeenCalledTimes(2)
    menu.remove()
    view.unmount()
  })

  it('keeps the embedded page visible and follows the host while the sidebar track is moving', async () => {
    let onResize: ResizeObserverCallback | undefined
    const bridge = { show: vi.fn(async () => {}), setBounds: vi.fn(async () => {}), hide: vi.fn(async () => {}) }
    vi.stubGlobal('dshCosPage', bridge)
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { onResize = callback }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    })
    const view = render(<CosPage t={key => key} />)
    await act(async () => { await Promise.resolve() })
    const frame = document.createElement('div')
    document.body.append(frame)
    frame.setAttribute('data-animating', '')
    const host = view.container.firstElementChild
    if (!(host instanceof HTMLElement)) throw new Error('COS host missing')
    const entry: ResizeObserverEntry = {
      target: host,
      contentRect: host.getBoundingClientRect(),
      borderBoxSize: [],
      contentBoxSize: [],
      devicePixelContentBoxSize: [],
    }
    await act(async () => {
      onResize?.([entry], new ResizeObserver(() => {}))
      await Promise.resolve()
    })
    expect(bridge.hide).not.toHaveBeenCalled()
    expect(bridge.setBounds).toHaveBeenCalledTimes(2)
    frame.remove()
    view.unmount()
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

  it('dismisses an open menu without invoking its actions', () => {
    const signOut = vi.fn(async () => {})
    const openSettings = vi.fn()
    const view = renderLauncher({ signOut, openSettings })
    fireEvent.click(view.getByRole('button'))
    expect(view.getByRole('menu')).toBeTruthy()
    fireEvent.keyDown(view.getByRole('menu'), { key: 'Escape' })
    expect(view.queryByRole('menu')).toBeNull()
    expect(signOut).not.toHaveBeenCalled()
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
    absent.subscribe(listener)()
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
