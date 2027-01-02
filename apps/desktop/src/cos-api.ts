/** COS login and the product harness home. Passwords stay in memory for one request. */

import { CosError } from './cos-error.ts'
import { createHash } from 'node:crypto'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { editProductCredential, retireProductCosCredential } from './product-credentials.ts'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'

/** Directory name of this product's harness home. Official clients keep `~/.dsh`. */
export const PRODUCT_HOME_DIR = '.zharness'

/** Session file under the product home. It holds the token and the display profile. */
export const COS_SESSION_FILE = 'cos-user.json'

/** Account remembered by the login checkbox. It never holds a password or token. */
export const REMEMBERED_ACCOUNT_FILE = 'cos-account.json'

/** Credential reference name kept in sync with the active COS session token. */
export const COS_TOKEN_CREDENTIAL_REF = 'COS_TOKEN'

/** Launcher-owned id selecting this user's session directory. */
export const SESSION_USER_ENV = 'DSH_ZJH_USER_ID'

/** Opt in only for the product's authenticated Desktop Host. */
export const COS_JSON_AUTH_ENV = 'DSH_ZJH_COS_JSON_AUTH'
const COS_JSON_AUTH_VERSION = 2

/** Display fields kept after login. The token never crosses into the renderer. */
export interface CosProfile {
  readonly userId: string
  readonly userAccount: string
  readonly userName: string
  readonly headIcon: string
  readonly departmentName: string
  readonly organizeName: string
}

/** Stored login. `token` is host-only. */
export interface CosSession extends CosProfile {
  readonly token: string
}

/** Sidebar identity. This view has no token. */
export interface ProductUserView {
  readonly userName: string
  readonly userAccount: string
  readonly departmentName: string
  readonly avatarUrl: string
}

/** Addresses and the bundled model key. */
export interface ProductServices {
  readonly cosOrigin: string
  /** Embedded 智变 page. Its port is independent of `cosOrigin`. */
  readonly cosWebOrigin: string
  readonly qwenApiKey: string
}

/**
 * Resolve this product's harness home.
 * @returns absolute `~/.zharness` path.
 */
export function productDshHome(): string {
  return join(homedir(), PRODUCT_HOME_DIR)
}

/**
 * Point the process at the product home before any harness path is resolved.
 */
export function installProductDataHome(): void {
  process.env.DSH_HOME = productDshHome()
}

/**
 * Read the packaged or checkout service file.
 * @returns API origin, embedded-page origin, and the Qwen key.
 */
export async function readProductServices(): Promise<ProductServices> {
  const packaged = typeof process.resourcesPath === 'string'
    ? join(process.resourcesPath, 'brand', 'services.json')
    : undefined
  const checkout = fileURLToPath(new URL('../../../brand/services.json', import.meta.url))
  const path = packaged !== undefined && await exists(packaged) ? packaged : checkout
  const value: unknown = JSON.parse(await readFile(path, 'utf8'))
  if (typeof value !== 'object' || value === null) throw new CosError('brand/services.json must be an object', 'COS_CONFIGURATION_INVALID')
  const record = value as Record<string, unknown>
  const cosOrigin = httpOrigin(record.cosOrigin, 'cosOrigin')
  const cosWebOrigin = httpOrigin(record.cosWebOrigin, 'cosWebOrigin')
  const qwenApiKey = record.qwenApiKey
  if (typeof qwenApiKey !== 'string' || qwenApiKey === '') {
    throw new CosError('brand/services.json qwenApiKey must be a non-empty string', 'COS_CONFIGURATION_INVALID')
  }
  return { cosOrigin, cosWebOrigin, qwenApiKey }
}

/**
 * Accept one configured HTTP origin with no path.
 * @param value - field read from the service file.
 * @param field - field name used in the failure.
 * @returns the origin.
 */
function httpOrigin(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^https?:\/\/[^/]+$/u.test(value)) {
    throw new CosError(`brand/services.json ${field} must be an HTTP origin`, 'COS_CONFIGURATION_INVALID')
  }
  return value
}

/** Prefix the embedded page preload reads. The token stays in this argument and never reaches the app renderer. */
export const COS_PAGE_TOKEN_ARGUMENT = '--dsh-cos-token='

/**
 * Build the preload argument for one stored token.
 * @param token - COS token kept in the main process.
 * @returns one argv item.
 * @throws when the token cannot be one argv item.
 */
export function cosPageTokenArgument(token: string): string {
  if (token.length === 0 || token.length > 4096 || /[\u0000\r\n]/.test(token)) {
    throw new CosError('COS token cannot be passed to the embedded page', 'COS_TOKEN_INVALID')
  }
  return `${COS_PAGE_TOKEN_ARGUMENT}${token}`
}

/**
 * Whether a document URL stays on the embedded COS web origin.
 * @param url - navigation target.
 * @param webOrigin - allowed COS web origin.
 * @returns true when the URL is that origin and carries no credentials.
 */
export function cosPageNavigationAllowed(url: string, webOrigin: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.origin === webOrigin && parsed.username === '' && parsed.password === ''
  } catch (error: unknown) {
    // A malformed navigation target is not the COS web app.
    void error
    return false
  }
}

/**
 * Display fields for the signed-in user.
 * @param profile - stored COS profile.
 * @param origin - COS origin used to resolve a relative avatar path.
 * @returns the sidebar view. A relative avatar path is joined to `origin`; any other non-HTTP value is omitted.
 */
export function productUserView(profile: CosProfile, origin: string): ProductUserView {
  const head = profile.headIcon
  let avatarUrl = ''
  if (head.startsWith('/')) avatarUrl = `${origin}${head}`
  else if (head.startsWith('https://') || head.startsWith('http://')) avatarUrl = head
  return {
    userName: profile.userName,
    userAccount: profile.userAccount,
    departmentName: profile.departmentName,
    avatarUrl,
  }
}

/**
 * Keep a user id that can be one path segment.
 * @param userId - COS user id.
 * @returns the same id when it is a single safe segment.
 */
export function sessionDirectoryId(userId: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId)) throw new CosError('COS user id cannot name a session directory', 'COS_USER_ID_INVALID')
  return userId
}

/**
 * Write the Qwen key into the product credential file when that reference is absent.
 * An existing value is left in place.
 * @param home - product harness home.
 * @param apiKey - key from the service file.
 */
export async function ensureQwenApiKey(home: string, apiKey: string): Promise<void> {
  if (apiKey.length === 0 || /[\u0000\r\n]/.test(apiKey)) {
    throw new CosError('Qwen key cannot be stored as a credential reference', 'COS_CONFIGURATION_INVALID')
  }
  await editProductCredential(home, { ref: 'QWEN_API_KEY', value: apiKey })
}

/**
 * Sync the active COS session token into the product credential file so MCP servers
 * referencing `${credential:COS_TOKEN}` always receive the latest signed-in token.
 * @param home - product harness home.
 * @param token - COS session token.
 * @throws when the token is empty or contains line breaks or NUL bytes.
 */
export async function syncCosTokenCredential(home: string, token: string): Promise<void> {
  if (token.length === 0 || /[\u0000\r\n]/.test(token)) {
    throw new CosError('COS token cannot be stored as a credential reference', 'COS_TOKEN_INVALID')
  }
  await editProductCredential(home, { ref: COS_TOKEN_CREDENTIAL_REF, value: token })
}

/**
 * Remove the synced COS session token from the product credential file on sign-out.
 * Other credentials, such as the Qwen key, remain intact.
 * @param home - product harness home.
 */
export async function clearCosTokenCredential(home: string): Promise<void> {
  await editProductCredential(home, { ref: COS_TOKEN_CREDENTIAL_REF, value: undefined })
}

/**
 * Read the stored COS session.
 * @param home - product harness home.
 * @param requireJsonAuth - Accept only a session created by the JSON-only login path.
 * @returns the session, or undefined when the file is absent or unusable.
 */
export async function readStoredSession(home: string, requireJsonAuth = false): Promise<CosSession | undefined> {
  const text = await readOptional(join(home, COS_SESSION_FILE))
  if (text === '') return undefined
  let value: unknown
  try { value = JSON.parse(text) } catch { return undefined }
  if (!isSession(value) || /[\u0000\r\n]/u.test(value.token) || !/^[A-Za-z0-9_-]{1,64}$/u.test(value.userId)) return undefined
  const storedVersion = (value as CosSession & { authStorageVersion?: unknown }).authStorageVersion
  if (requireJsonAuth && storedVersion !== COS_JSON_AUTH_VERSION) return undefined
  const { userId, userAccount, userName, headIcon, departmentName, organizeName, token } = value
  return { userId, userAccount, userName, headIcon, departmentName, organizeName, token }
}

/**
 * Remove the stored COS session so the next launch asks for a password again.
 * The model key stays. The token is not returned.
 * @param home - product harness home.
 */
export async function clearStoredSession(home: string): Promise<void> {
  const path = join(home, COS_SESSION_FILE)
  await mkdir(home, { recursive: true, mode: 0o700 })
  await withFileLock(path, () => rm(path, { force: true }), { waitMs: 30_000 })
}

/**
 * Read the account kept by「记住账号」.
 * A missing or unreadable file means the field starts empty.
 * @param home - Product harness home.
 * @returns the account, when one was remembered.
 */
export async function readRememberedAccount(home: string): Promise<string | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(join(home, REMEMBERED_ACCOUNT_FILE), 'utf8'))
    if (typeof value !== 'object' || value === null) return undefined
    const account = (value as { account?: unknown }).account
    return typeof account === 'string' && account !== '' ? account : undefined
  } catch (error) {
    // A missing or damaged preference must not block the login form.
    void (error as NodeJS.ErrnoException).code
    return undefined
  }
}

/**
 * Remember or forget the account. The password is never written.
 * @param home - Product harness home.
 * @param account - Account to keep, or undefined to remove the preference.
 */
export async function writeRememberedAccount(home: string, account: string | undefined): Promise<void> {
  const path = join(home, REMEMBERED_ACCOUNT_FILE)
  if (account === undefined || account === '') {
    await rm(path, { force: true })
    return
  }
  await mkdir(home, { recursive: true })
  await writeFile(path, `${JSON.stringify({ account })}\n`, { encoding: 'utf8', mode: 0o600 })
  await chmod(path, 0o600)
}

/**
 * Store the COS session for the next launch.
 * @param home - product harness home.
 * @param session - token and display profile.
 */
export async function writeStoredSession(home: string, session: CosSession): Promise<void> {
  await mkdir(home, { recursive: true })
  const path = join(home, COS_SESSION_FILE)
  if (!isSession(session) || /[\u0000\r\n]/u.test(session.token)) throw new CosError('COS session is invalid', 'COS_TOKEN_INVALID')
  sessionDirectoryId(session.userId)
  await withFileLock(path, () => writeFileAtomic(path, JSON.stringify({ ...session, authStorageVersion: COS_JSON_AUTH_VERSION }) + '\n', { mode: 0o600, dirMode: 0o700 }), { waitMs: 30_000 })
}

/** First JSON-only launch (including returning from a legacy installer) retires
 * the YAML projection and asks for a fresh login. No other user data is moved.
 * The version is committed with a successful new login, making cancellation safe.
 */
export async function prepareJsonCosSession(home: string): Promise<CosSession | undefined> {
  await mkdir(home, { recursive: true, mode: 0o700 })
  const path = join(home, COS_SESSION_FILE)
  // Serialize migration with cooperating Desktop login/sign-out writes; do not
  // clear a newer session that was written between the read and the removal.
  return withFileLock(path, async () => {
    const retired = await retireProductCosCredential(home)
    const stored = retired ? undefined : await readStoredSession(home, true)
    if (stored === undefined) await rm(path, { force: true })
    return stored
  }, { waitMs: 30_000 })
}

/**
 * Exchange an account and password for a profile and token.
 * @param origin - COS origin without a path.
 * @param account - login account.
 * @param password - typed password. The request sends its MD5 hex, the same value the COS web client
 * submits. The typed password is not stored.
 * @param fetchImpl - HTTP implementation.
 * @returns the session.
 */
export async function loginCos(origin: string, account: string, password: string, fetchImpl: typeof fetch = fetch): Promise<CosSession> {
  const body = new URLSearchParams({ account, password: cosLoginPassword(password), grant_type: 'password' })
  const login = await fetchImpl(`${origin}/api/oauth/Login`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  })
  const loginPayload = await readAction(login)
  const token = typeof loginPayload.data === 'object' && loginPayload.data !== null
    ? (loginPayload.data as { token?: unknown }).token
    : undefined
  if (!accepted(loginPayload.code) || typeof token !== 'string' || token === '') {
    const message = typeof loginPayload.msg === 'string' && loginPayload.msg !== '' ? loginPayload.msg : '登录失败'
    throw new CosError(message, 'COS_LOGIN_REJECTED')
  }
  const profile = await currentProfile(origin, token, fetchImpl)
  return { ...profile, token }
}

/**
 * Reload the profile when the stored token is still accepted.
 * @param origin - COS origin.
 * @param session - stored session.
 * @param fetchImpl - HTTP implementation.
 * @returns the refreshed session, or undefined when COS rejects the token.
 */
export async function restoreCosSession(
  origin: string, session: CosSession, fetchImpl: typeof fetch = fetch,
): Promise<CosSession | undefined> {
  try {
    const profile = await currentProfile(origin, session.token, fetchImpl)
    // Never silently open a different user's local data on a token restore.
    if (profile.userId !== session.userId) return undefined
    return { ...profile, token: session.token }
  } catch {
    return undefined
  }
}

async function currentProfile(origin: string, token: string, fetchImpl: typeof fetch): Promise<CosProfile> {
  // An empty type selects the Web profile. Any supplied type is treated as App.
  const response = await fetchImpl(`${origin}/api/oauth/CurrentUser`, {
    headers: { Authorization: token },
  })
  const payload = await readAction(response)
  if (!accepted(payload.code)) {
    throw new CosError(typeof payload.msg === 'string' && payload.msg !== '' ? payload.msg : '登录失败', 'COS_LOGIN_REJECTED')
  }
  return profileFrom(payload.data)
}

async function readAction(response: Response): Promise<{ code?: unknown; msg?: unknown; data?: unknown }> {
  if (!response.ok) throw new CosError('登录失败', 'COS_LOGIN_FAILED')
  const payload: unknown = await response.json()
  if (typeof payload !== 'object' || payload === null) throw new CosError('登录失败', 'COS_LOGIN_INVALID_RESPONSE')
  return payload
}

/** Inner digest the COS password granter hashes again with the account secret key. */
function cosLoginPassword(password: string): string {
  return createHash('md5').update(password, 'utf8').digest('hex')
}

function accepted(code: unknown): boolean {
  return code === 200 || code === '200'
}

function profileFrom(value: unknown): CosProfile {
  const record = userRecord(value)
  if (record === undefined) throw new CosError('登录成功，但没有读到用户信息', 'COS_PROFILE_UNAVAILABLE')
  return {
    userId: record.userId,
    userAccount: text(record.userAccount),
    userName: text(record.userName),
    headIcon: text(record.headIcon),
    departmentName: text(record.departmentName),
    organizeName: text(record.organizeName),
  }
}

/** COS puts the display fields on `userInfo`. A flat record is accepted for callers that already unwrapped it. */
function userRecord(value: unknown): (Record<string, unknown> & { userId: string }) | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Record<string, unknown>
  const nested = record.userInfo
  const source = typeof nested === 'object' && nested !== null ? nested as Record<string, unknown> : record
  if (typeof source.userId !== 'string' || source.userId === '') return undefined
  return { ...source, userId: source.userId }
}

function isSession(value: unknown): value is CosSession {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.userId === 'string' && record.userId !== ''
    && typeof record.token === 'string' && record.token !== ''
    && typeof record.userAccount === 'string'
    && typeof record.userName === 'string'
    && typeof record.headIcon === 'string'
    && typeof record.departmentName === 'string'
    && typeof record.organizeName === 'string'
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

async function readOptional(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw error
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await readFile(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}
