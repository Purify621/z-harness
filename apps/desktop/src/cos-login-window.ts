/** Native account login before the harness host starts. */

import { CosError } from './cos-error.ts'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, ipcMain, nativeTheme } from 'electron'
import { readProductBrand } from './brand.ts'
import { COS_LOGIN_IPC, CosLoginCancelled, type CosLoginResult } from './cos-login-api.ts'
import { loginCos, writeRememberedAccount, type CosSession } from './cos-api.ts'
import { loginPageDocument } from './login-page.ts'

let currentLoginWindow: BrowserWindow | undefined

/**
 * Whether the login window is still open.
 * The shell uses this to reveal the harness boot page after the password is accepted.
 * @returns true while that window exists.
 */
export function hasProductLoginWindow(): boolean {
  return currentLoginWindow !== undefined && !currentLoginWindow.isDestroyed()
}

/**
 * Close the login window after the harness boot page is visible.
 */
export function closeProductLoginWindow(): void {
  const window = currentLoginWindow
  currentLoginWindow = undefined
  if (window !== undefined && !window.isDestroyed()) window.close()
}

/**
 * Ask for a COS account and resolve when the password is accepted.
 * The shell closes this window and shows the harness boot page.
 * Closing the window before acceptance rejects with {@link CosLoginCancelled}.
 * @param origin - COS origin.
 * @param home - Product harness home. The remember-account file is written here.
 * @param rememberedAccount - Account to prefill, when one was saved.
 * @returns the session whose token stays in the main process.
 */
export function promptCosLogin(origin: string, home: string, rememberedAccount: string | undefined): Promise<CosSession> {
  return new Promise((resolve, reject) => {
    const theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
    const brand = readProductBrand()
    const icon = brand !== undefined && existsSync(brand.logoPath) ? brand.logoPath : undefined
    const window = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 520,
      minHeight: 600,
      show: true,
      autoHideMenuBar: true,
      backgroundColor: theme === 'dark' ? '#1b1b1c' : '#f7f8fa',
      title: brand?.displayName ?? '智界4.0',
      ...(icon === undefined ? {} : { icon }),
      webPreferences: {
        preload: fileURLToPath(new URL('./preload-cos-login.cjs', import.meta.url)),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    })
    currentLoginWindow = window
    let settled = false
    const cancel = (error?: Error): void => {
      if (settled) return
      settled = true
      ipcMain.removeHandler(COS_LOGIN_IPC.submit)
      if (currentLoginWindow === window) currentLoginWindow = undefined
      if (!window.isDestroyed()) window.close()
      reject(error ?? new CosLoginCancelled())
    }
    ipcMain.handle(COS_LOGIN_IPC.submit, async (
      _event, account: unknown, password: unknown, remember: unknown,
    ): Promise<CosLoginResult> => {
      if (typeof account !== 'string' || account.trim() === '' || typeof password !== 'string' || password === '') {
        return { ok: false, message: '请输入账号和密码' }
      }
      try {
        const session = await loginCos(origin, account.trim(), password)
        if (settled) return { ok: true }
        await writeRememberedAccount(home, remember === true ? account.trim() : undefined)
        settled = true
        ipcMain.removeHandler(COS_LOGIN_IPC.submit)
        resolve(session)
        return { ok: true }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : '登录失败' }
      }
    })
    window.on('closed', () => { cancel(new CosLoginCancelled()) })
    const directory = join(tmpdir(), 'zharness-login')
    void logoSource(icon)
      .then(logo => mkdir(directory, { recursive: true }).then(() => logo))
      .then(logo => writeFile(join(directory, 'login.html'), loginPageDocument(theme, logo, rememberedAccount ?? ''), 'utf8'))
      .then(() => window.loadFile(join(directory, 'login.html')))
      .catch((error: unknown) => {
        cancel(error instanceof Error ? error : new CosError('登录窗口打开失败', 'COS_LOGIN_WINDOW_FAILED', { cause: error }))
      })
  })
}

/** @returns a data URL for the product mark, or an empty string when the file is absent. */
async function logoSource(path: string | undefined): Promise<string> {
  if (path === undefined) return ''
  const bytes = await readFile(path)
  return `data:image/png;base64,${bytes.toString('base64')}`
}
