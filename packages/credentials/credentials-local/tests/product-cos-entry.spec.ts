import { Context } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearStoredSession, readStoredSession, type CosSession } from '../../../../apps/desktop/src/cos-api.ts'
import { prepareProductSession } from '../../../../apps/desktop/src/product-session.ts'
import { LocalCredentialProvider } from '../src/index.ts'

const fixture = vi.hoisted(() => ({
  home: '',
  prompt: vi.fn<() => Promise<CosSession>>(),
}))

vi.mock('../../../../apps/desktop/src/cos-api.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../../../../apps/desktop/src/cos-api.ts')>(),
  productDshHome: () => fixture.home,
  readProductServices: async () => ({
    cosOrigin: 'https://synthetic.invalid',
    cosWebOrigin: 'https://synthetic.invalid',
    qwenApiKey: 'qwen-synthetic',
  }),
}))

vi.mock('../../../../apps/desktop/src/cos-login-window.ts', () => ({
  promptCosLogin: fixture.prompt,
}))

const COS = credentialRef('COS_TOKEN')
const EXTRA = credentialRef('PRODUCT_ENTRY_EXTRA')

function syntheticSession(userId: string, token: string): CosSession {
  return {
    userId, token,
    userAccount: userId, userName: userId,
    headIcon: '', departmentName: '', organizeName: '',
  }
}

async function withProvider(action: (ctx: Context) => Promise<void>): Promise<void> {
  const ctx = new Context()
  const fiber = ctx.plugin(LocalCredentialProvider, { path: join(fixture.home, '.credentials.yaml'), dshHome: fixture.home, watch: false })
  try {
    await fiber
    await action(ctx)
  } finally {
    await fiber.dispose()
  }
}

async function logout(): Promise<void> {
  // Native sign-out now invalidates only the JSON session.
  await clearStoredSession(fixture.home)
  expect(await readStoredSession(fixture.home)).toBeUndefined()
  await withProvider(async (ctx) => {
    expect(await ctx.credentials.resolve(COS)).toBeUndefined()
  })
}

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fixture.prompt.mockReset()
  if (fixture.home !== '') await rm(fixture.home, { recursive: true, force: true })
  fixture.home = ''
})

describe('native COS session preparation entry (synthetic account service)', () => {
  it('restores the same identity, survives real provider edits and switches accounts without touching the old account directory', async () => {
    fixture.home = await mkdtemp(join(tmpdir(), 'rc2-product-entry-'))
    const userA = syntheticSession('synthetic-user-a', 'header.' + 'abcdef1234567890'.repeat(48) + '.signature')
    const userB = syntheticSession('synthetic-user-b', 'new-token-b')
    fixture.prompt.mockResolvedValueOnce(userA)
    const idA = await prepareProductSession()
    expect(idA).toBe(userA.userId)
    vi.stubEnv('DSH_ZJH_COS_JSON_AUTH', '1')
    vi.stubEnv('DSH_ZJH_USER_ID', idA)

    await withProvider(async (ctx) => {
      expect(await ctx.credentials.resolve(COS)).toEqual({ value: userA.token, source: 'product-session' })
      await ctx.credentials.set(EXTRA, 'provider-owned-ref')
    })
    const aDir = join(fixture.home, 'users', idA)
    const data = ['sessions', 'cache', 'materials'] as const
    for (const name of data) {
      await mkdir(join(aDir, name), { recursive: true })
      await writeFile(join(aDir, name, 'synthetic-marker'), 'account-a')
    }

    const fetchProfile: typeof fetch = async (_input, init) => {
      const auth = new Headers(init?.headers).get('Authorization')
      expect(auth).toBe(userA.token)
      return Response.json({ code: 200, data: { userInfo: userA } })
    }
    vi.stubGlobal('fetch', fetchProfile)
    expect(await prepareProductSession()).toBe(idA)
    expect(fixture.prompt).toHaveBeenCalledTimes(1)

    await logout()
    fixture.prompt.mockResolvedValueOnce(userB)
    const idB = await prepareProductSession()
    expect(idB).toBe(userB.userId)
    expect(idB).not.toBe(idA)
    vi.stubEnv('DSH_ZJH_USER_ID', idB)
    await withProvider(async (ctx) => {
      expect(await ctx.credentials.resolve(COS)).toEqual({ value: userB.token, source: 'product-session' })
      expect(await ctx.credentials.resolve(EXTRA)).toEqual({ value: 'provider-owned-ref', source: 'file' })
    })
    const bDir = join(fixture.home, 'users', idB)
    for (const name of data) {
      await mkdir(join(bDir, name), { recursive: true })
      await writeFile(join(bDir, name, 'synthetic-marker'), 'account-b')
    }

    await logout()
    fixture.prompt.mockResolvedValueOnce(userA)
    expect(await prepareProductSession()).toBe(idA)
    expect(fixture.prompt).toHaveBeenCalledTimes(3)
    vi.stubEnv('DSH_ZJH_USER_ID', idA)
    for (const name of data) {
      expect(await readFile(join(aDir, name, 'synthetic-marker'), 'utf8')).toBe('account-a')
      expect(await readFile(join(bDir, name, 'synthetic-marker'), 'utf8')).toBe('account-b')
    }
    await withProvider(async (ctx) => {
      expect(await ctx.credentials.resolve(COS)).toEqual({ value: userA.token, source: 'product-session' })
      expect(await ctx.credentials.resolve(EXTRA)).toEqual({ value: 'provider-owned-ref', source: 'file' })
    })
  })
})
