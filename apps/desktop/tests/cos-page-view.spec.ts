import { afterEach, expect, it, vi } from 'vitest'
import { DesktopCosPage, type CosPageSession } from '../src/cos-page-view.ts'

const state = vi.hoisted(() => ({
  views: [] as Array<{
    setBounds: ReturnType<typeof vi.fn>
    setVisible: ReturnType<typeof vi.fn>
  }>,
  load: undefined as Promise<void> | undefined,
}))

vi.mock('electron', () => ({
  shell: { openExternal: vi.fn(async () => {}) },
  WebContentsView: class {
    setBounds = vi.fn()
    setVisible = vi.fn()
    webContents = {
      setWindowOpenHandler: vi.fn(),
      on: vi.fn(),
      loadURL: vi.fn(async () => { await state.load }),
      isDestroyed: () => false,
      close: vi.fn(),
      session: { setPermissionRequestHandler: vi.fn() },
    }
    constructor() { state.views.push(this) }
  },
}))

afterEach(() => {
  state.views.length = 0
  state.load = undefined
})

const narrow = { x: 280, y: 0, width: 400, height: 700 }
const wide = { x: 0, y: 0, width: 1000, height: 700 }

function owner() {
  return { contentView: { addChildView: vi.fn(), removeChildView: vi.fn() }, isDestroyed: () => false }
}

function gate(): { promise: Promise<void>; open: () => void } {
  let open: () => void = () => {}
  const promise = new Promise<void>((resolve) => { open = resolve })
  return { promise, open }
}

it('shows the first load at the newest rectangle, not the one captured when loading started', async () => {
  const load = gate()
  state.load = load.promise
  let releaseSession: (session: CosPageSession) => void = () => {}
  const page = new DesktopCosPage('preload.cjs', () => new Promise((resolve) => { releaseSession = resolve }))
  const window = owner()
  const showing = page.show(window as never, narrow)
  await Promise.resolve()
  page.setBounds(wide)
  releaseSession({ token: 'token', webOrigin: 'http://10.10.0.225' })
  await vi.waitUntil(() => state.views.length === 1)
  load.open()
  await showing
  const view = state.views[0]!
  expect(view.setBounds).toHaveBeenLastCalledWith(wide)
  expect(view.setVisible).toHaveBeenLastCalledWith(true)
  expect(view.setBounds.mock.invocationCallOrder.at(-1)).toBeLessThan(view.setVisible.mock.invocationCallOrder.at(-1)!)
})

it('keeps a rectangle delivered while the document is loading', async () => {
  const load = gate()
  state.load = load.promise
  const page = new DesktopCosPage('preload.cjs', async () => ({ token: 'token', webOrigin: 'http://10.10.0.225' }))
  const showing = page.show(owner() as never, narrow)
  await vi.waitUntil(() => state.views.length === 1)
  page.setBounds(wide)
  load.open()
  await showing
  expect(state.views[0]!.setBounds).toHaveBeenLastCalledWith(wide)
})

it('does not reveal a document hidden before its first load finishes', async () => {
  const load = gate()
  state.load = load.promise
  const page = new DesktopCosPage('preload.cjs', async () => ({ token: 'token', webOrigin: 'http://10.10.0.225' }))
  const showing = page.show(owner() as never, narrow)
  await vi.waitUntil(() => state.views.length === 1)
  page.hide()
  load.open()
  await showing
  expect(state.views[0]!.setVisible).not.toHaveBeenCalledWith(true)
})
