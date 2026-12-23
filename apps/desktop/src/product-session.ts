/** Prepare the product home, Qwen key, and COS session before the host starts. */

import { ensureQwenApiKey, installProductDataHome, productDshHome, readProductServices, readRememberedAccount, readStoredSession, restoreCosSession, sessionDirectoryId, syncCosTokenCredential, writeStoredSession, type CosSession } from './cos-api.ts'
import { promptCosLogin } from './cos-login-window.ts'

export { installProductDataHome }

/**
 * Seed the model key and require a COS session.
 * @returns the directory id of the signed-in user.
 */
export async function prepareProductSession(): Promise<string> {
  const services = await readProductServices()
  const home = productDshHome()
  await ensureQwenApiKey(home, services.qwenApiKey)
  const stored = await readStoredSession(home)
  const restored = stored === undefined ? undefined : await restoreCosSession(services.cosOrigin, stored)
  const session: CosSession = restored ?? await promptCosLogin(services.cosOrigin, home, await readRememberedAccount(home))
  await writeStoredSession(home, session)
  await syncCosTokenCredential(home, session.token)
  return sessionDirectoryId(session.userId)
}
