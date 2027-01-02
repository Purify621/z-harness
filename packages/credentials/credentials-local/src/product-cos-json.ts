/** Product-only reference bridge: no COS token is ever written to core YAML or process.env. */
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Resolve only a new-format session bound to the authenticated Host account.
 * Missing, expired-by-sign-out, malformed, or wrong-account data fails closed;
 * the caller must not fall back to a stale YAML/env value.
 */
export async function readProductCosToken(home: string, userId: string | undefined): Promise<string | undefined> {
  if (userId === undefined || !/^[A-Za-z0-9_-]{1,64}$/u.test(userId)) return undefined
  const filename = join(home, 'cos-user.json')
  let text: string
  try {
    if (process.platform !== 'win32' && ((await stat(filename)).mode & 0o077) !== 0) return undefined
    text = await readFile(filename, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw new Error('Unable to read product authentication session')
  }
  let value: unknown
  try { value = JSON.parse(text) } catch { return undefined }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (record.authStorageVersion !== 2 || record.userId !== userId || typeof record.token !== 'string'
    || record.token.length === 0 || /[\u0000\r\n]/u.test(record.token)) return undefined
  return record.token
}
