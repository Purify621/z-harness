/** Built-in Skills / MCP manager host entry: mount HTTP routes once the
 * profile composes both the web server and the skill registry, and mount a
 * host-plane filesystem skill provider so the Settings page sees a live
 * catalog (the web composition deliberately leaves the host row to presets).
 * The provider's custom roots also take the user-registered skill
 * repositories from the plugin state file, and remount whenever those
 * change — the catalog follows without a dsh restart. */

import { HarnessError } from '@deepseek-ai/dsh-error'
import type { Context } from '@deepseek-ai/cordis'
import { apply as applyFilesystemSkills, Config as filesystemSkillsConfig, inject as filesystemSkillsInject, name as filesystemSkillsName } from '@deepseek-ai/dsh-skill-filesystem'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadProduct } from './product.ts'
import { productServers } from './product-servers.ts'
import { agentSkillMountRoots } from './agents.ts'
import { activeProfileContext, argvProfile, dshHomeDir, profileDir } from './profile.ts'
import { mountCapabilitiesRoutes } from './routes.ts'
import { loadState } from './state.ts'
import { packagedSkillsDir } from './skills.ts'
import type { CapabilitiesHost } from './types.ts'

export const name = '@deepseek-ai/dsh-client-ui-capabilities'

/** Optional cordis.yml configuration; profile defaults to the booted one. */
export interface Config {
  /** Profile whose patch layer holds the MCP rows; defaults to argv or `web`. */
  profile?: string
  /** Enable the product-owned catalog in branded profiles. */
  product?: boolean
}

export const inject = ['webServer', 'skills']

/** Use the profile's one provider package instance rather than a private copy. */
const filesystemSkillsPlugin = {
  name: filesystemSkillsName, inject: filesystemSkillsInject,
  Config: filesystemSkillsConfig, apply: applyFilesystemSkills,
}

/** The disposable fiber `ctx.plugin()` returns, as far as we use it. */
interface PluginFiber {
  dispose(): Promise<void>
}

function isCapabilitiesHost(value: unknown): value is CapabilitiesHost {
  if (typeof value !== 'object' || value === null || !('bail' in value) || typeof value.bail !== 'function'
      || !('webServer' in value) || !('skills' in value)) return false
  const web = value.webServer
  const skills = value.skills
  return typeof web === 'object' && web !== null && 'register' in web && typeof web.register === 'function'
    && typeof skills === 'object' && skills !== null
    && 'list' in skills && typeof skills.list === 'function'
    && 'get' in skills && typeof skills.get === 'function'
    && 'catalogDescription' in skills && typeof skills.catalogDescription === 'function'
    && 'registerDisabledFiles' in skills && typeof skills.registerDisabledFiles === 'function'
}

export function apply(ctx: Context, config?: Config): void {
  // The desktop host never puts --profile on argv; prefer the profile the
  // module physically runs from (pnpm resolves installs under
  // <home>/profiles/<name>/node_modules) so profile-scoped MCP writes land
  // on the right one. The argv fallback covers file: development checkouts,
  // which sit outside any profile.
  const active = activeProfileContext(fileURLToPath(import.meta.url))
  const profile = config?.profile ?? active?.profile ?? argvProfile() ?? 'web'
  const profileDirPath = config?.profile !== undefined || active === undefined
    ? profileDir(profile)
    : active.profileDirPath
  const brand = process.env.DSH_ZJH_BRAND_ROOT ?? fileURLToPath(new URL('../../../../brand/', import.meta.url))
  if (config?.product && !existsSync(brand)) throw new HarnessError('product capabilities require brand root: ' + brand, 'BRAND_ROOT_MISSING')
  const product = config?.product ? loadProduct(brand) : undefined
  ctx.inject(['webServer', 'skills'], (hostCtx: Context) => {
    if (!isCapabilitiesHost(hostCtx)) throw new HarnessError('capabilities host services are unavailable', 'INVALID_CAPABILITIES_HOST')
    // The web bundle disables the host-plane `skill-filesystem` row on
    // purpose (presets own per-session discovery). This manager mounts its
    // own host-plane provider as a CHILD of this plugin: it dies with us,
    // registers into the registry's global layer (deployment-level providers
    // are exactly what that layer is for — agents read the merged catalog),
    // and preset layers keep their semantics (nearest layer still wins
    // duplicate names). Custom roots, in scan order: the package's own
    // vendored skills (read-only, update with the plugin), the user's
    // registered repositories (local paths and GitHub checkouts, managed
    // from the Settings page), then the foreign-agent skill catalog —
    // zero-copy, live-synced both ways. Registering or removing a repository
    // remounts the provider with the new root set; a failed load only means
    // an empty catalog — the routes keep serving. The agent catalog (Claude
    // Code, Codex, Gemini, Cursor, …) contributes each existing root plus
    // parents of nested skill folders, so marketplace-style layouts stay
    // discoverable through the provider's one-level scan; a newly installed
    // agent's directory shows up on the next remount or restart.
    const servers = product && productServers(hostCtx, product, profileDirPath, dshHomeDir())
    let providerFiber: PluginFiber | undefined
    let disposed = false
    const isDisposed = (): boolean => disposed
    ctx.effect(() => {
      const disposer = (): void => { disposed = true }
      let chain: Promise<void> = Promise.resolve()
      const remountProvider = (): Promise<void> => {
        // Serialize remounts; concurrent add/remove requests must not
        // interleave dispose and re-plugin on the same provider.
        chain = chain.then(async () => {
          if (isDisposed()) return
          if (providerFiber !== undefined) {
            const old = providerFiber
            providerFiber = undefined
            try { await old.dispose() } catch (error) { /* unloading raced us */ void error }
          }
          if (isDisposed()) return
          const roots = [
            packagedSkillsDir(),
            ...(product?.roots ?? []),
            ...loadState().skillRoots.flatMap(entry => entry.roots),
            ...agentSkillMountRoots(),
          ].filter(dir => existsSync(dir))
          try {
            providerFiber = hostCtx.plugin(filesystemSkillsPlugin, roots.length > 0 ? { customSkillDirs: roots } : {})
          } catch (error) {
            void error
            // Context already disposed: nothing left to mount for.
          }
        })
        chain = chain.catch(() => undefined)
        return chain
      }
      void remountProvider()

      ctx.effect(
        () => mountCapabilitiesRoutes(hostCtx, {
          profileDirPath,
          dshHomePath: dshHomeDir(),
          remountProvider,
          product,
          servers,
        }),
        'ui-capabilities: http routes',
      )
      return disposer
    }, 'ui-capabilities: skill provider')
  })
}
