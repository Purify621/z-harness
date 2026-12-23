/**
 * Live recompose: apply MCP patch-layer changes to the running host without
 * a restart. The HMR service owns profile reconciliation, including the
 * root-level boot call; this plugin asks that service through `ctx.get`
 * and never reads the Cordis root context. Hosts without HMR fall back to
 * the restart-required banner.
 */

import type { CapabilitiesHost } from './types.ts'

/** HMR subset used to recompose the running profile after a patch write. */
interface HmrReconcile {
  runExclusive<T>(operation: () => Promise<T>): Promise<T>
  reconcileProfile(): Promise<{
    warnings: readonly string[]
    pending: readonly unknown[]
    restartReason?: string
  }>
}

/** Outcome subset this recompose reads after HMR finishes. */
interface HmrReconcileResult {
  pending: readonly unknown[]
  restartReason?: string
}

/** True when `value` is the HMR service this recompose calls. */
function isHmrReconcile(value: unknown): value is HmrReconcile {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { runExclusive?: unknown; reconcileProfile?: unknown }
  return typeof candidate.runExclusive === 'function' && typeof candidate.reconcileProfile === 'function'
}

/** True when HMR returned a reconciliation result this caller can judge. */
function isHmrReconcileResult(value: unknown): value is HmrReconcileResult {
  if (typeof value !== 'object' || value === null) return false
  return Array.isArray((value as { pending?: unknown }).pending)
}

/**
 * Recompose the running profile from the patch layers on disk. Returns true
 * when HMR applied the current patches and no restart is needed. False when
 * HMR is absent, reconciliation asks for a restart, or the call fails;
 * callers keep the restart-required notice for exactly those hosts.
 * @param host - capabilities host with optional `ctx.get` lookup.
 * @returns whether the MCP rows are live.
 */
export async function recomposeProfile(host: CapabilitiesHost): Promise<boolean> {
  try {
    if (host.get === undefined) return false
    const hmr = host.get('hmr')
    if (!isHmrReconcile(hmr)) return false
    const result = await hmr.runExclusive(() => hmr.reconcileProfile())
    if (!isHmrReconcileResult(result)) return false
    return result.restartReason === undefined && result.pending.length === 0
  } catch (error) {
    // The patch is already on disk; callers surface restart-required instead of failing the save.
    void error
    return false
  }
}
