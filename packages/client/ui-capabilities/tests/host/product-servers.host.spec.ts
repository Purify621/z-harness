/** Product MCP children follow preferences and profile shadowing without touching the network. */
import { Context } from '@deepseek-ai/cordis'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { McpListResult } from '../../src/mcp.ts'
import type { ProductCatalog, ProductServer } from '../../src/product.ts'
import { productServers, PRODUCT_MCP_RECOVERY_MS, PRODUCT_MCP_RECONNECT, PRODUCT_MCP_STARTUP_TIMEOUT_MS } from '../../src/product-servers.ts'
import { removeMcp, upsertMcp } from '../../src/mcp.ts'

const server: ProductServer = {
  id: 'product:reports', serverName: 'reports', url: 'https://example.invalid/mcp', transport: 'streamable-http',
  toolLoading: 'on-demand', module: { id: 'reports', name: 'Reports', version: '1', servers: ['reports'] }, skillCount: 1,
}

it('mounts only available product servers, honors persistent disable and user shadowing, and recovers exhausted connections', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cap-product-servers-'))
  const profile = join(home, 'profile')
  mkdirSync(profile)
  const disposeFiber = vi.fn(async () => {})
  const plugin = vi.fn(() => ({ dispose: disposeFiber }))
  const retry = vi.fn(() => true)
  const warn = vi.fn()
  const status = { state: 'failed', reason: 'gave-up' }
  const bail = vi.fn(() => ({ status, retry }))
  let close: (() => void) | undefined
  const root = new Context()
  const logger = root.logger
  vi.spyOn(logger, 'warn').mockImplementation(warn)
  const ctx = root.extend({
    plugin, bail, logger,
    effect: (setup: () => () => void) => { close = setup() },
  })
  const catalog: ProductCatalog = {
    servers: [server], files: [], roots: [], skills: new Map(), keys: new Map(),
    modules: new Map([[server.module.id, server.module]]),
    selections: [{ id: server.module.id, enabled: true }],
    endpoints: new Map(),
  }
  vi.useFakeTimers()
  try {
    const update = vi.fn<(listing: McpListResult) => void>()
    const manager = productServers(ctx, catalog, profile, home, update)
    await manager.reconcile()
    expect(plugin).toHaveBeenCalledTimes(1)
    expect(plugin).toHaveBeenCalledWith(expect.objectContaining({ inject: ['tools', 'credentials'] }), expect.objectContaining({
      serverName: server.serverName, url: server.url, expandTemplates: true,
      startupTimeoutMs: PRODUCT_MCP_STARTUP_TIMEOUT_MS, reconnect: { ...PRODUCT_MCP_RECONNECT, enabled: true },
      headers: { Authorization: '${credential:COS_TOKEN}' },
    }))
    expect(manager.list().servers).toMatchObject([{ id: server.id, disabled: false, shadowed: false, product: true }])
    await vi.advanceTimersByTimeAsync(PRODUCT_MCP_RECOVERY_MS)
    expect(retry).toHaveBeenCalledOnce()
    status.state = 'connected'
    await vi.advanceTimersByTimeAsync(PRODUCT_MCP_RECOVERY_MS)
    expect(retry).toHaveBeenCalledOnce()
    await manager.toggle(server.id, true)
    expect(disposeFiber).toHaveBeenCalledOnce()
    expect(manager.list().servers).toMatchObject([{ id: server.id, disabled: true }])
    expect(update.mock.calls.at(-1)?.[0]).toMatchObject({ servers: [{ id: server.id, disabled: true }] })
    await vi.advanceTimersByTimeAsync(PRODUCT_MCP_RECOVERY_MS)
    expect(retry).toHaveBeenCalledOnce()
    await expect(manager.toggle('unknown', false)).rejects.toMatchObject({ code: 'UNKNOWN_PRODUCT_SERVER' })
    await manager.toggle(server.id, false)
    expect(plugin).toHaveBeenCalledTimes(2)

    const id = upsertMcp(profile, { id: '', serverName: 'reports', transport: 'stdio', command: 'unused', args: [] })
    await manager.reconcile()
    expect(disposeFiber).toHaveBeenCalledTimes(2)
    expect(manager.list().servers).toMatchObject([
      { id: server.id, shadowed: true }, { id, serverName: 'reports' },
    ])
    expect(update.mock.calls.at(-1)?.[0]).toMatchObject({
      servers: [{ id: server.id, shadowed: true }, { id }],
    })
    expect(removeMcp(profile, id)).toBe(true)
    // Failure must be surfaced and logged, without breaking the next queued attempt.
    plugin.mockImplementationOnce(() => { throw new Error('context closed') })
    await expect(manager.reconcile()).rejects.toThrow('context closed')
    expect(warn).toHaveBeenCalledOnce()
    await manager.reconcile()
    expect(plugin).toHaveBeenCalledTimes(4)
    close?.()
    await manager.reconcile()
    await expect(manager.toggle(server.id, true)).rejects.toMatchObject({ code: 'UNKNOWN_PRODUCT_SERVER' })
  } finally {
    close?.()
    vi.useRealTimers()
    rmSync(home, { recursive: true, force: true })
  }
})
