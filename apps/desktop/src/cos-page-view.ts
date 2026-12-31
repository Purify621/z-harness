/** One long-lived COS web page. Hiding it does not reload the document. */
import { CosError } from './cos-error.ts'
import { WebContentsView, shell, type BrowserWindow } from 'electron'
import { cosPageNavigationAllowed, cosPageTokenArgument } from './cos-api.ts'
import type { PlatformBounds } from './platform-view.ts'

/** Token and web origin read from the product home. The token never crosses into the app renderer. */
export interface CosPageSession {
  readonly token: string
  readonly webOrigin: string
}

/**
 * Embed the COS web app in the main window.
 * The document is created once and only changes visibility afterwards.
 */
export class DesktopCosPage {
  private view: WebContentsView | undefined
  private owner: BrowserWindow | undefined
  private attached = false
  private shown = false
  private generation = 0
  private opening: Promise<void> | undefined
  /** Latest rectangle while shown. The first load can outlast the sidebar collapse that follows it. */
  private bounds: PlatformBounds | undefined

  /**
   * @param preload - sandboxed preload that writes the stored token before page scripts run.
   * @param readSession - current COS session. Absent means the page cannot open.
   */
  constructor(
    private readonly preload: string,
    private readonly readSession: () => Promise<CosPageSession | undefined>,
  ) {}

  /**
   * Show the existing document, creating it on the first call.
   * @param owner - main window that hosts the view.
   * @param bounds - rectangle in window content coordinates.
   */
  async show(owner: BrowserWindow, bounds: PlatformBounds): Promise<void> {
    this.shown = true
    this.owner = owner
    this.bounds = bounds
    if (this.view === undefined || this.view.webContents.isDestroyed()) {
      this.opening ??= this.open(owner).finally(() => { this.opening = undefined })
    }
    await this.opening
    this.present()
  }

  /** Keep the document loaded and remove it from view. */
  hide(): void {
    this.shown = false
    this.view?.setVisible(false)
  }

  /**
   * Move the visible document with the placeholder.
   * @param bounds - rectangle in window content coordinates.
   */
  setBounds(bounds: PlatformBounds): void {
    if (!this.shown) return
    this.bounds = bounds
    this.view?.setBounds(bounds)
  }

  /** Destroy the document. The next show loads it again. */
  dispose(): void {
    this.generation += 1
    this.shown = false
    this.bounds = undefined
    this.opening = undefined
    const view = this.view
    const attached = this.attached
    this.view = undefined
    this.attached = false
    const owner = this.owner
    this.owner = undefined
    if (view === undefined) return
    if (attached && owner !== undefined && !owner.isDestroyed()) owner.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close({ waitForBeforeUnload: false })
  }

  /** Place the loaded document at the newest rectangle and show it. */
  private present(): void {
    const view = this.view
    const bounds = this.bounds
    const owner = this.owner
    if (!this.shown || view === undefined || view.webContents.isDestroyed()
      || bounds === undefined || owner === undefined || owner.isDestroyed()) return
    this.attach(owner, view)
    view.setBounds(bounds)
    view.setVisible(true)
  }

  private attach(owner: BrowserWindow, view: WebContentsView): void {
    if (this.attached) return
    owner.contentView.addChildView(view)
    this.attached = true
  }

  private async open(owner: BrowserWindow): Promise<void> {
    const generation = this.generation
    const session = await this.readSession()
    if (generation !== this.generation) return
    if (session === undefined) throw new CosError('COS session unavailable', 'COS_SESSION_UNAVAILABLE')
    const view = new WebContentsView({
      webPreferences: {
        preload: this.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        partition: 'persist:dsh-cos-web',
        additionalArguments: [cosPageTokenArgument(session.token)],
      },
    })
    this.view = view
    this.owner = owner
    view.setVisible(false)
    const allow = (url: string): boolean => cosPageNavigationAllowed(url, session.webOrigin)
    view.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const destination = new URL(url)
        if ((destination.protocol === 'https:' || destination.protocol === 'http:') && destination.username === '' && destination.password === '') {
          void shell.openExternal(url).catch((error: unknown) => {
            // The embedded page stays available when the OS browser cannot open.
            console.error('COS page could not open an external link', error)
          })
        }
      } catch (error) {
        // An unusable popup URL stays inside the embedded page.
        console.error('COS page ignored a popup URL', error)
      }
      return { action: 'deny' }
    })
    view.webContents.on('will-navigate', (event, url) => { if (!allow(url)) event.preventDefault() })
    view.webContents.on('will-redirect', (event, url) => { if (!allow(url)) event.preventDefault() })
    view.webContents.on('will-attach-webview', (event) => { event.preventDefault() })
    view.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => { callback(false) })
    try {
      await view.webContents.loadURL(`${session.webOrigin}/`)
    } catch (error) {
      if (generation === this.generation && this.view === view) this.dispose()
      throw error
    }
    if (generation !== this.generation || this.view !== view) return
    this.attach(owner, view)
  }
}
