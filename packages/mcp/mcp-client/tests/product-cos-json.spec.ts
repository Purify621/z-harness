/** Product manifest credential contracts through real loopback HTTP MCP probes. */
import { Context } from '@deepseek-ai/cordis'
import { Config } from '@deepseek-ai/dsh-mcp-client'
import { probeServer } from '@deepseek-ai/dsh-mcp-client/src/probe.ts'
import { LocalCredentialProvider } from '../../../credentials/credentials-local/src/index.ts'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { startHttpMcpFixture } from './http-fixture.ts'

it('all six COS manifests resolve JSON authentication in actual MCP HTTP requests and fail closed on sign-out', async () => {
  const home = await mkdtemp(join(tmpdir(), 'zjh-mcp-json-'))
  const sessionPath = join(home, 'cos-user.json')
  const yaml = 'version: 1\nrefs:\n  QWEN_API_KEY: synthetic-other\n  COS_TOKEN: stale-yaml-test-only\n'
  const token = 'synthetic-new-json-token'
  await writeFile(join(home, '.credentials.yaml'), yaml, { mode: 0o600 })
  await writeFile(sessionPath, JSON.stringify({ authStorageVersion: 2, userId: 'synthetic-a', token }), { mode: 0o600 })
  vi.stubEnv('DSH_ZJH_COS_JSON_AUTH', '1')
  vi.stubEnv('DSH_ZJH_USER_ID', 'synthetic-a')
  const ctx = new Context()
  const fiber = ctx.plugin(LocalCredentialProvider, { path: join(home, '.credentials.yaml'), dshHome: home, watch: false })
  const server = await startHttpMcpFixture()
  try {
    await fiber
    const modules = ['cos-cost', 'cos-equ', 'cos-order', 'cos-plan', 'cos-product', 'cos-sc']
    for (const module of modules) {
      const manifest = JSON.parse(await readFile(new URL('../../../../brand/capabilities/' + module + '/manifest.json', import.meta.url), 'utf8')) as {
        mcp: Array<{ serverName: string; headers: Record<string, string>; transport: 'streamable-http'; expandTemplates: boolean }>
      }
      expect(manifest.mcp).toHaveLength(1)
      const { serverName, headers, transport, expandTemplates } = manifest.mcp[0]!
      expect(headers.Authorization).toBe('${credential:COS_TOKEN}')
      const before = server.authorization.length
      const config = Config({ serverName, url: server.url, transport, headers, expandTemplates })
      expect(await probeServer(ctx, config)).toMatchObject({ ok: true, toolNames: ['ping'], closeConfirmed: true })
      expect(server.authorization.length).toBeGreaterThan(before)
      expect(server.authorization.slice(before).every(value => value === token)).toBe(true)
    }
    expect(server.calls).toEqual([])
    const count = server.authorization.length
    await rm(sessionPath)
    const config = Config({ serverName: 'signed-out', url: server.url, transport: 'streamable-http', headers: { Authorization: '${credential:COS_TOKEN}' }, expandTemplates: true })
    expect(await probeServer(ctx, config)).toMatchObject({ ok: false })
    expect(server.authorization).toHaveLength(count)
    expect(await readFile(join(home, '.credentials.yaml'), 'utf8')).toBe(yaml)
  } finally {
    await fiber.dispose()
    await server.close()
    vi.unstubAllEnvs()
    await rm(home, { recursive: true, force: true })
  }
})
