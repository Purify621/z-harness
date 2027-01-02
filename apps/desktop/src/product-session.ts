/** Prepare the product home, Qwen key, and COS session before the host starts. */

import { ensureQwenApiKey, installProductDataHome, productDshHome, readProductServices, readRememberedAccount, prepareJsonCosSession, restoreCosSession, sessionDirectoryId, writeStoredSession, type CosSession } from './cos-api.ts'
import { promptCosLogin } from './cos-login-window.ts'

export { installProductDataHome }

/**
 * Seed the model key and require a COS session.
 * @returns the directory id of the signed-in user.
 */
export async function prepareProductSession(): Promise<string> {
  const services = await readProductServices()
  const home = productDshHome()
  const stored = await prepareJsonCosSession(home)
  await ensureQwenApiKey(home, services.qwenApiKey)
  const restored = stored === undefined ? undefined : await restoreCosSession(services.cosOrigin, stored)
  const session: CosSession = restored ?? await promptCosLogin(services.cosOrigin, home, await readRememberedAccount(home))
  await writeStoredSession(home, session)
  return sessionDirectoryId(session.userId)
}
