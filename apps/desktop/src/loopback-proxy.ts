/** Keep the owned Host off an inherited HTTP proxy. */

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1']

/**
 * Add loopback names to the proxy bypass list Node consults.
 * `no_proxy` wins when both names are present, matching Node's environment proxy.
 * `*` already bypasses every host and is left unchanged.
 * @param environment - Process or Host environment to update.
 */
export function installLoopbackProxyBypass(environment: NodeJS.ProcessEnv = process.env): void {
  const key = environment.no_proxy !== undefined ? 'no_proxy' : 'NO_PROXY'
  const next = withLoopbackProxyBypass(environment[key])
  if (environment[key] !== next) environment[key] = next
}

/**
 * Return the bypass list with loopback names added once.
 * @param current - Existing `NO_PROXY` or `no_proxy` value.
 * @returns The same list when it already covers loopback, otherwise the list plus the missing names.
 */
export function withLoopbackProxyBypass(current: string | undefined): string {
  const entries = (current ?? '').split(',').map(entry => entry.trim()).filter(entry => entry !== '')
  if (entries.includes('*')) return entries.join(',')
  const present = new Set(entries.map(entry => entry.toLowerCase()))
  for (const host of LOOPBACK_HOSTS) {
    if (!present.has(host)) entries.push(host)
  }
  return entries.join(',')
}
