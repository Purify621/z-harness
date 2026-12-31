/** COS version probes for the product desktop, using the ordinary update state vocabulary. */

import { CosError } from './cos-error.ts'
import type { DesktopUpdateState } from './ipc.ts'
import { downloadZhijieInstaller, findZhijieUpdate, type ZhijieRelease } from './cos-desktop-update.ts'

/** How a product build reads the COS version list and installer. */
export interface CosDesktopUpdateDeps {
  /** Packaged builds probe; unpackaged development stays idle. */
  readonly enabled: () => boolean
  /** Installed application version compared with published rows. */
  readonly currentVersion: () => string
  /** COS API origin, including the port. */
  readonly readOrigin: () => Promise<string>
  /** Stored login token, absent when nobody is signed in. */
  readonly readToken: () => Promise<string | undefined>
  /** Version-list lookup. Tests replace the network. */
  readonly lookup?: (origin: string, token: string, currentVersion: string) => Promise<ZhijieRelease | undefined>
  /** Installer download. Tests replace the network. */
  readonly fetchInstaller?: (
    origin: string,
    token: string,
    release: ZhijieRelease,
    progress?: (received: number, total: number | undefined) => void,
  ) => Promise<string>
}

const BUSY = new Set<DesktopUpdateState['phase']>(['downloading', 'verifying', 'installing', 'ready'])

/**
 * Publish product-update availability without downloading until the user asks.
 * Automatic failures stay off the indicator; a manual check keeps them visible.
 */
export class CosDesktopUpdateSession {
  private current: DesktopUpdateState = { phase: 'idle' }
  private pending: Promise<DesktopUpdateState> | undefined
  private downloading: Promise<DesktopUpdateState> | undefined
  private found: ZhijieRelease | undefined
  private installerPath: string | undefined

  /**
   * @param publish - Sends one state to every Desktop window.
   * @param deps - Login, origin, and network operations.
   */
  constructor(
    private readonly publish: (state: DesktopUpdateState) => void,
    private readonly deps: CosDesktopUpdateDeps,
  ) {}

  /** Latest published state. */
  get state(): DesktopUpdateState { return this.current }

  /** Local installer from the completed download, when one is ready. */
  get installer(): string | undefined { return this.installerPath }

  /** Release selected by the latest successful probe. */
  get release(): ZhijieRelease | undefined { return this.found }

  /**
   * Read the COS version list. A signed-out or unpackaged automatic probe stays idle.
   * @param manual - Whether a failure must remain on the indicator.
   * @returns The published state, or an unpublished automatic failure.
   */
  check(manual = false): Promise<DesktopUpdateState> {
    if (!this.deps.enabled()) return Promise.resolve(this.current)
    if (BUSY.has(this.current.phase) || this.downloading !== undefined) return Promise.resolve(this.current)
    if (!manual && this.current.phase === 'error' && this.current.failedOperation === 'download') return Promise.resolve(this.current)
    this.pending ??= this.probe(manual).finally(() => { this.pending = undefined })
    return this.pending
  }

  /**
   * Download the release the user confirmed.
   * @param version - Version shown on the indicator.
   * @returns Ready, or a visible download failure.
   */
  download(version: string): Promise<DesktopUpdateState> {
    if (this.found === undefined || this.found.version !== version || this.installerPath !== undefined) {
      return Promise.resolve(this.current)
    }
    const release = this.found
    this.downloading ??= this.fetch(release).finally(() => { this.downloading = undefined })
    return this.downloading
  }

  /**
   * @param state - Next indicator state.
   * @returns The same state.
   */
  note(state: DesktopUpdateState): DesktopUpdateState {
    this.current = state
    this.publish(state)
    return state
  }

  private async probe(manual: boolean): Promise<DesktopUpdateState> {
    try {
      const token = await this.deps.readToken()
      if (token === undefined || token === '') {
        if (!manual) return this.current
        return this.note({ phase: 'error', failedOperation: 'check', message: '请先登录后再检查更新。' })
      }
      const origin = await this.deps.readOrigin()
      const lookup = this.deps.lookup ?? findZhijieUpdate
      const release = await lookup(origin, token, this.deps.currentVersion())
      if (release === undefined) {
        this.found = undefined
        return this.note({ phase: 'idle' })
      }
      this.found = release
      return this.note({ phase: 'available', version: release.version })
    } catch (error) {
      const failure: DesktopUpdateState = {
        phase: 'error', failedOperation: 'check',
        message: error instanceof Error ? error.message : '检查更新失败',
      }
      if (!manual) return failure
      return this.note(failure)
    }
  }

  private async fetch(release: ZhijieRelease): Promise<DesktopUpdateState> {
    const version = release.version
    this.note({ phase: 'downloading', version, percent: 0 })
    try {
      const token = await this.deps.readToken()
      if (token === undefined || token === '') throw new CosError('请先登录后再检查更新。', 'COS_SESSION_UNAVAILABLE')
      const origin = await this.deps.readOrigin()
      let shown = -1
      const onProgress = (received: number, total: number | undefined): void => {
        if (total !== undefined && received >= total) {
          if (this.current.phase !== 'verifying') this.note({ phase: 'verifying', version, percent: 100 })
          return
        }
        const percent = total === undefined ? 0 : Math.min(99, Math.floor(received * 100 / total))
        if (percent === shown) return
        shown = percent
        this.note({ phase: 'downloading', version, percent })
      }
      const path = this.deps.fetchInstaller !== undefined
        ? await this.deps.fetchInstaller(origin, token, release, onProgress)
        : await downloadZhijieInstaller(origin, token, release, fetch, onProgress)
      this.installerPath = path
      return this.note({ phase: 'ready', version })
    } catch (error) {
      this.installerPath = undefined
      return this.note({
        phase: 'error', failedOperation: 'download', version,
        message: error instanceof Error ? error.message : '安装包下载失败',
      })
    }
  }
}
