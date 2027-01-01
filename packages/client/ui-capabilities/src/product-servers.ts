/** Product servers are children of the settings plugin, independent of user patch files. */
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { Context } from '@deepseek-ai/cordis'
import { apply as applyMcpClient, Config as mcpConfig, inject as mcpInject, name as mcpName } from '@deepseek-ai/dsh-mcp-client'
import { listMcpScoped, type McpListResult } from './mcp.ts'
import { preferences } from './policy.ts'
import type { ProductCatalog, ProductServer } from './product.ts'

/** Intranet product MCP: fewer reconnects and a bounded connect budget. */
export const PRODUCT_MCP_STARTUP_TIMEOUT_MS = 8_000
export const PRODUCT_MCP_RECONNECT = Object.freeze({
  initialDelayMs: 1_000,
  maxDelayMs: 8_000,
  maxAttempts: 3,
})
/** After the attempt budget is exhausted, retry so a restored intranet can recover. */
export const PRODUCT_MCP_RECOVERY_MS = 30_000

/**
 * @param ctx Host context that owns each connection.
 * @param catalog Validated product resources.
 * @param profile Active profile path.
 * @param home Configuration home.
 * @param update Publish disabled and shadowed dependencies before connection changes.
 * @returns Listing and serialized per-server preference changes.
 */
export function productServers(ctx: Context, catalog: ProductCatalog, profile: string, home: string,
  update: (listing: McpListResult) => void) {
  const disabled = preferences(home, 'disabled-product-mcp.json')
  const live = new Map<string, { dispose(): Promise<void> }>()
  const plugin = { name: mcpName, apply: applyMcpClient, Config: mcpConfig, inject: [...mcpInject, 'credentials'] }
  function list(): McpListResult {
    const listing = listMcpScoped(profile, home)
    const taken = new Set(listing.servers.flatMap(row => [row.serverName, row.id]))
    const product = catalog.servers.map(server => ({
      ...server, scope: 'global' as const, product: true, disabled: disabled.current.has(server.id),
      shadowed: taken.has(server.serverName) || taken.has(server.id),
    }))
    return { ...listing, servers: [...product, ...listing.servers] }
  }
  function connect(server: ProductServer) {
    const { serverName, url, transport, toolLoading } = server
    const config = mcpConfig({
      serverName, url, transport, toolLoading, expandTemplates: true,
      headers: { Authorization: '${credential:COS_TOKEN}' },
      startupTimeoutMs: PRODUCT_MCP_STARTUP_TIMEOUT_MS,
      reconnect: PRODUCT_MCP_RECONNECT,
    })
    live.set(server.id, ctx.plugin(plugin, config))
  }
  let queue = Promise.resolve()
  let closed = false
  function reconcile() {
    update(list())
    const next = queue.then(async () => {
      for (const row of list().servers) {
        if (closed || !row.product) continue
        const fiber = live.get(row.id)
        if (row.disabled || row.shadowed) {
          if (fiber) {
            await fiber.dispose()
            live.delete(row.id)
          }
        } else if (!fiber) {
          const server = catalog.servers.find(server => server.id === row.id)
          if (server) connect(server)
        }
      }
    })
    queue = next.catch((error: unknown) => {
      ctx.logger.warn(error)
    })
    return next
  }
  ctx.effect(() => {
    void reconcile()
    const timer = setInterval(() => {
      if (closed) return
      for (const row of list().servers) {
        if (!row.product || row.disabled || row.shadowed) continue
        const runtime = ctx.bail('mcp/server-control', row.serverName)
        if (runtime?.status.state === 'failed' && runtime.status.reason === 'gave-up') runtime.retry()
      }
    }, PRODUCT_MCP_RECOVERY_MS)
    timer.unref()
    return () => {
      closed = true
      clearInterval(timer)
    }
  }, 'ui-capabilities: product MCP')
  return {
    list,
    reconcile,
    async toggle(id: string, off: boolean) {
      if (closed || !catalog.servers.some(server => server.id === id)) throw new HarnessError('Unknown product server', 'UNKNOWN_PRODUCT_SERVER')
      disabled.set([id], !off)
      await reconcile()
    },
  }
}
