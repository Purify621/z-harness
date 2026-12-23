/* Real product plugin with authenticated file storage and the resident composer. */
import { createMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import { join } from 'node:path'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'
import { generateKeyPairSync, sign } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { launchWebScaffold } from './scaffold.ts'
import { connectFreshWorkspaceZh, ZH_BROWSER_LOCALE } from './support.ts'

interface Item {
  id: string
  name: string
  mode: string
  favorite: boolean
  independent: boolean
  firstSource: string
  firstTime: number
  time: number
  origins: { session: string }[]
}

function uploader(scaffold: Awaited<ReturnType<typeof launchWebScaffold>>) {
  return async (name: string, data: string | Buffer) => {
    const result = await scaffold.hostFetch('/api/material-library?upload=' + encodeURIComponent(name), {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream', origin: new URL(scaffold.baseUrl).origin },
      body: typeof data === 'string' ? data : new Uint8Array(data),
    })
    expect(result.ok).toBe(true)
  }
}

async function catalogue(response: Response) {
  expect(response.ok).toBe(true)
  return await response.json() as { rows: Item[] }
}

it('retains a local copy, filters favorites, and adds it to an unsent draft', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./material-library.overlay.yml', import.meta.url)),
  })
  try {
    const executablePath = process.env.DSH_PLAYWRIGHT_EXECUTABLE_PATH
    const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
    try {
      const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE })
      await page.goto(scaffold.authenticatedUrl)
      await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
      const agent = scaffold.ctx.agents.list().find(a => a.session.header.cwd === join(scaffold.workspaceCwd, 'workspace'))
      if (!agent) throw new Error('Missing test workspace')
      const session = agent.session
      const path = join(scaffold.workspaceCwd, 'workspace', 'final.md')
      await writeFile(path, 'Annual report')
      const attachment = await scaffold.ctx.attachments.saveFile({ name: 'source.txt', data: Buffer.from('input') })
      session.append('turn/start', { turn: 1 })
      session.append('user/message', createUserMessage({
        source: { kind: 'user' }, content: [{ type: 'text', text: '@private.txt' }, { type: 'file', attachment }],
      }), { surfaceOp: 'append' })
      session.append('step/start', { turn: 1, step: 1 })
      session.append('deliverables/presented', { turn: 1, callId: 'library-fixture' as ToolCallId, files: [{ path }] })
      session.append('assistant/message', {
        turn: 1, step: 1, stream: [], message: createMessage({
          role: 'assistant', source: { kind: 'model', provider: 'fixture', model: 'fixture' },
          content: [{ type: 'text', text: 'Report ready.' }],
        }),
      }, { surfaceOp: 'append' })
      session.append('step/end', { turn: 1, step: 1 })
      session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
      await scaffold.ctx.sessions.flush(session)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      await button('资料空间').click()
      const action = (name: string) => page.getByRole('menuitem', { name, exact: true })
      const row = (name: string) => page.getByTitle(name, { exact: true }).and(page.getByRole('button'))
      const preview = page.getByRole('region', { name: '内容预览' })
      await row('final.md').waitFor()
      await button('更多操作 final.md').click()
      await action('复制文件路径').waitFor()
      await page.keyboard.press('Escape')
      await button('更多操作 source.txt').click()
      await action('资料信息').waitFor()
      expect(await action('复制文件路径').count()).toBe(0)
      await page.keyboard.press('Escape')
      expect(await preview.count()).toBe(0)
      await button('筛选').click()
      await action('AI 交付').click()
      expect(await row('source.txt').count()).toBe(0)
      await button('图片').click()
      await page.getByText('未找到匹配的资料').waitFor()
      await button('清除筛选').click()
      await button('图片').click()
      await page.getByText('暂无此类资料').waitFor()
      await button('查看全部资料').click()
      await row('final.md').click()
      await preview.getByText('Annual report', { exact: true }).waitFor({ timeout: 6000 })
      await preview.getByText('只读').waitFor()
      expect(await preview.getByRole('separator').count()).toBe(0)
      expect(await button('筛选').count()).toBe(0)
      await button('返回资料空间').click()
      await preview.waitFor({ state: 'hidden' })
      await expect.poll(() => row('final.md').evaluate(el => el === document.activeElement)).toBe(true)
      await row('final.md').click({ button: 'right' })
      await action('另存为独立副本').click()
      await expect.poll(async () => {
        const { rows } = await catalogue(await scaffold.hostFetch('/api/material-library'))
        return rows.find(item => item.name === 'final.md' && item.independent)?.mode
      }).toBe('copy')
      await button('筛选').click()
      await action('AI 交付').click()
      await row('final.md').click()
      await preview.getByText('Annual report', { exact: true }).waitFor()
      await writeFile(path, 'Original changed')
      await preview.getByText(/原文件已更新/).waitFor()
      await preview.getByText('Annual report', { exact: true }).waitFor()
      await button('下载文件').click()
      const changed = page.getByRole('dialog', { name: '原文件已更新' })
      await changed.getByRole('button', { name: '使用最新文件' }).waitFor()
      await changed.getByRole('button', { name: '取消' }).click()
      await preview.getByRole('button', { name: '重新加载' }).click()
      await preview.getByText('Original changed', { exact: true }).waitFor()
      await page.keyboard.press('Escape')
      await button('筛选').click()
      await action('我提交的').click()
      await row('source.txt').click()
      await preview.getByText('input', { exact: true }).waitFor()
      await page.keyboard.press('Escape')
      const chooser = page.waitForEvent('filechooser')
      await button('添加资料').click()
      await (await chooser).setFiles({ name: 'sales.csv', mimeType: 'text/csv', buffer: Buffer.from('city,amount\nShanghai,100') })
      await row('sales.csv').click()
      await preview.locator('[data-excel-preview]').waitFor()
      await page.keyboard.press('Escape')
      await button('更多操作 sales.csv').click()
      await action('收藏').click()
      await row('sales.csv').getByLabel('收藏').waitFor()
      await button('收藏').click()
      await page.getByRole('searchbox', { name: '搜索文件名、来源会话' }).fill('sales')
      await button('更多操作 sales.csv').click()
      await action('用于新会话').click()
      await button('从资料空间选择').waitFor()
      await page.getByText('sales.csv', { exact: true }).first().waitFor()
      const composer = page.locator('[data-composer-input]').first()
      await composer.fill('保留这段草稿')
      await button('从资料空间选择').click()
      await button('表格').click()
      await page.getByRole('dialog').getByText('sales.csv', { exact: true }).first().click()
      await button('文档').click()
      await page.getByRole('dialog').getByText('source.txt', { exact: true }).first().click()
      await button('加入草稿').click()
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      expect(await composer.textContent()).toContain('保留这段草稿')
      await page.getByText('source.txt', { exact: true }).first().waitFor()
      const response = await scaffold.hostFetch('/api/material-library')
      const snapshot = await catalogue(response)
      expect(snapshot.rows).toHaveLength(4)
      expect(snapshot.rows.find(item => item.mode === 'reference')?.firstSource).toBe('delivered')
      expect(snapshot.rows.find(item => item.independent)?.firstSource).toBe('manual')
      expect(snapshot.rows.map((item: { name: string; mode: string }) => [item.name, item.mode]).sort()).toMatchInlineSnapshot(`
        [
          [
            "final.md",
            "copy",
          ],
          [
            "final.md",
            "reference",
          ],
          [
            "sales.csv",
            "copy",
          ],
          [
            "source.txt",
            "attachment",
          ],
        ]
      `)
      expect(snapshot.rows).toContainEqual(expect.objectContaining({ name: 'sales.csv', favorite: true, mode: 'copy' }))
      expect(snapshot.rows).toContainEqual(expect.objectContaining({ name: 'source.txt', mode: 'attachment' }))
      const copy = snapshot.rows.find(item => item.name === 'final.md' && item.independent)
      if (!copy) throw new Error('Missing report')
      expect(await (await scaffold.hostFetch('/api/material-library?id=' + copy.id)).text()).toBe('Annual report')
      expect((await scaffold.hostFetch('/api/material-library?id=' + 'f'.repeat(64))).status).toBe(404)
      const post = (command: object) => scaffold.hostFetch('/api/material-library', {
        method: 'POST', headers: { 'Content-Type': 'application/json', origin: new URL(scaffold.baseUrl).origin },
        body: JSON.stringify(command),
      })
      await button('资料空间').click()
      await button('筛选').click()
      await action('手动添加').click()
      await button('更多操作 final.md').click()
      await action('从资料空间移除').click()
      await button('移除并删除副本').click()
      await row('final.md').waitFor({ state: 'hidden' })
      expect((await scaffold.hostFetch('/api/material-library?id=' + copy.id + '&pdf')).status).toBe(404)
      expect((await post({ op: 'refresh' })).ok).toBe(true)
      await expect.poll(async () => {
        const reply = await scaffold.hostFetch('/api/material-library')
        return (await reply.json() as { indexing: boolean }).indexing
      }).toBe(false)
      const remaining = await catalogue(await scaffold.hostFetch('/api/material-library'))
      expect(remaining.rows.map(item => item.name).sort()).toEqual(['final.md', 'sales.csv', 'source.txt'])
      expect(await readFile(path, 'utf8')).toBe('Original changed')
      const original = snapshot.rows.find(item => item.mode === 'reference')
      if (!original) throw new Error('Missing reference')
      const target = scaffold.ctx.agents.list().find(a => a.session.id !== session.id && a.session.header.cwd === session.header.cwd)
      if (!target) throw new Error('Missing draft session')
      expect((await post({ op: 'reuse', id: original.id, session: target.session.id })).ok).toBe(true)
      const reused = (await catalogue(await scaffold.hostFetch('/api/material-library'))).rows.find(item => item.id === original.id)
      expect(reused?.firstSource).toBe('delivered')
      expect(reused?.origins).toHaveLength(2)
      await scaffold.ctx.workspaceRegistry.archiveSession(session.id)
      await button('筛选').click()
      await action('全部来源').click()
      await button('刷新').click()
      await button('2 个会话').waitFor()
      await button('2 个会话').click()
      const details = page.getByRole('dialog', { name: '资料信息', exact: true })
      const archived = details.getByText('已归档', { exact: true })
      await archived.waitFor()
      await archived.locator('..').getByRole('button').click()
      await button('取消归档并打开').click()
      await page.getByRole('dialog', { name: '已归档', exact: true }).waitFor({ state: 'hidden' })
      await details.waitFor({ state: 'hidden' })
      await composer.waitFor()
      await button('资料空间').click()
      const html = page.waitForEvent('filechooser')
      await button('添加资料').click()
      await (await html).setFiles({ name: 'note.html', mimeType: 'text/html',
        buffer: Buffer.from('<h1>Local report</h1><script>document.body.remove()</script><iframe src="about:blank"></iframe>') })
      await row('note.html').click()
      const frame = preview.frameLocator('[data-html-preview]')
      await frame.getByText('Local report').waitFor()
      expect(await frame.locator('script,iframe').count()).toBe(0)
      await page.keyboard.press('Escape')
      await preview.waitFor({ state: 'hidden' })
      await rename(path, path + '.moved')
      await button('刷新').click()
      await row('final.md').getByText('找不到原文件').waitFor()
      await button('查看详情').click()
      await button('批量移除记录').waitFor()
      await row('final.md').click()
      const status = page.getByRole('dialog', { name: '资料信息' })
      await status.getByRole('button', { name: '重新检查' }).waitFor()
      await status.getByRole('button', { name: '从资料空间移除' }).click()
      await page.getByRole('dialog').getByRole('button', { name: '从资料空间移除', exact: true }).click()
      await row('final.md').waitFor({ state: 'hidden' })
      const undo = button('撤销')
      await undo.waitFor()
      await page.getByText('已移除 1 份资料', { exact: true }).waitFor()
      await button('全部异常').click()
      await row('sales.csv').waitFor()
      await button('新建会话').filter({ hasText: '新会话' }).click()
      await composer.waitFor()
      expect(await undo.count()).toBe(0)
      await button('资料空间').click()
      const transition = (state: string) => page.waitForResponse(response =>
        response.url().endsWith('/api/material-library') && Boolean(response.request().postData()?.includes('"' + state + '"')))
      const paused = transition('pause')
      await undo.hover()
      expect(await (await paused).json()).toMatchObject({ paused: true })
      await undo.focus()
      await page.mouse.move(10, 10)
      expect(await undo.getAttribute('aria-description')).toMatch(/^还剩 [1-8] 秒$/u)
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
      await page.setViewportSize({ width: 390, height: 740 })
      const resumed = transition('resume')
      await button('选择 sales.csv').click()
      expect(await (await resumed).json()).toMatchObject({ paused: false })
      await button('新建对话').waitFor()
      const selectionBar = await button('新建对话').locator('..').boundingBox()
      const notice = await undo.locator('..').boundingBox()
      if (!selectionBar || !notice) throw new Error('Missing bottom controls')
      expect(notice.y + notice.height).toBeLessThan(selectionBar.y)
      expect(notice.x + notice.width).toBeLessThan(390)
      await button('取消选择').click()
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' })
      await undo.click()
      await page.getByText('已恢复 1 份资料', { exact: true }).waitFor()
      await row('final.md').waitFor()
      await button('选择 final.md').click()
      await row('sales.csv').click()
      expect(await button('新建对话').isDisabled()).toBe(true)
      await button('下载').click()
      const partial = page.getByRole('dialog', { name: '下载文件' })
      await partial.getByText('final.md').waitFor()
      const direct = page.waitForEvent('download')
      await button('继续下载').click()
      expect((await direct).suggestedFilename()).toBe('sales.csv')
      expect(await button('选择 final.md').getAttribute('aria-pressed')).toBe('true')
      await button('选择 sales.csv').click()
      await button('移除').click()
      await page.getByText('原文件和会话附件将保留').waitFor()
      await page.getByText('独立副本将被删除，无法恢复 (1)').waitFor()
      await button('移除并删除副本').click()
      await page.getByText('其中 1 份可撤销').waitFor()
      await undo.click()
      await row('final.md').waitFor()
      expect(await row('sales.csv').count()).toBe(0)
      expect(await readFile(path + '.moved', 'utf8')).toBe('Original changed')
    } finally {
      await browser.close()
    }
  } finally {
    await scaffold.close()
  }
})

it('keeps measured rows still during selection and reuses covers when returning from a chat', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./material-library.overlay.yml', import.meta.url)),
  })
  try {
    const executablePath = process.env.DSH_PLAYWRIGHT_EXECUTABLE_PATH
    const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
    try {
      const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE, viewport: { width: 1280, height: 780 }, deviceScaleFactor: 2 })
      const upload = uploader(scaffold)
      for (let i = 0; i < 15; i++) await upload('工作计划-' + String(i) + '.md', '# 计划摘要 ' + String(i))
      let thumbnails = 0
      page.on('request', (request) => {
        if (request.url().includes('api/material-library?') && request.url().includes('&thumbnail')) thumbnails++
      })
      await page.goto(scaffold.authenticatedUrl)
      await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const list = page.locator('[data-grid][data-managing]')
      const geometry = () => list.evaluate(async (node) => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const lines = Array.from(node.querySelectorAll('[data-index]'), el => el.getBoundingClientRect())
        const first = lines[0]!
        const second = lines[1]!
        return {
          top: first.y, distance: second.y - first.y, height: node.clientHeight,
          overlap: Math.round(first.bottom - second.y), scroll: node.scrollTop,
          width: node.querySelector('[data-material]')!.getBoundingClientRect().width,
        }
      })
      const checkSelection = async (index = 0) => {
        const before = await geometry()
        expect(before.overlap).toBeLessThanOrEqual(0)
        await list.locator('button[aria-label^="选择 "]').nth(index).click()
        await button('取消选择').waitFor()
        const selected = await geometry()
        expect(selected).toEqual(before)
        await button('取消选择').click()
        expect(await geometry()).toEqual(before)
      }
      await button('资料空间').click()
      await button('网格').click()
      await page.getByText('计划摘要 14', { exact: true }).waitFor()
      await checkSelection()
      await list.evaluate((el) => { el.scrollTop = 200 })
      await checkSelection(6)
      await list.evaluate((el) => { el.scrollTop = 0 })
      await button('列表').click()
      await page.locator('[data-grid=false] [data-material]').first().waitFor()
      await checkSelection()
      await list.evaluate((el) => { el.scrollTop = 200 })
      await checkSelection(6)
      await list.evaluate((el) => { el.scrollTop = 0 })
      await button('网格').click()
      await page.getByText('计划摘要 14', { exact: true }).waitFor()
      await page.getByText('计划摘要 6', { exact: true }).waitFor()
      const initial = thumbnails
      expect(initial).toBeGreaterThan(0)
      await button('新建会话').filter({ hasText: '新会话' }).click()
      await list.waitFor({ state: 'hidden' })
      await button('资料空间').click()
      await page.getByText('计划摘要 14', { exact: true }).waitFor()
      expect(await button('网格').getAttribute('aria-pressed')).toBe('true')
      await page.getByText('计划摘要 6', { exact: true }).waitFor()
      expect(thumbnails).toBe(initial)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.setViewportSize({ width: 390, height: 780 })
      await page.emulateMedia({ colorScheme: 'dark' })
      await checkSelection()
      await list.evaluate((node) => { node.scrollTop = node.scrollHeight })
      await button('选择 工作计划-0.md').click()
      await list.evaluate((node) => { node.scrollTop = node.scrollHeight })
      const last = await button('选择 工作计划-0.md').boundingBox()
      const bar = await button('取消选择').boundingBox()
      expect(last && last.y + last.height).toBeLessThan(bar!.y)
    } finally {
      await browser.close()
    }
  } finally {
    await scaffold.close()
  }
})

it('restores the grid before the catalogue and reveals only verified linked covers', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./material-library.overlay.yml', import.meta.url)),
  })
  const executablePath = process.env.DSH_PLAYWRIGHT_EXECUTABLE_PATH
  const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
  const catalogue = Promise.withResolvers<undefined>()
  const inspection = Promise.withResolvers<undefined>()
  try {
    const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE, viewport: { width: 1280, height: 780 } })
    const rows = Array.from({ length: 36 }, (_, i) => ({
      id: i.toString(16).padStart(64, '0'), name: `report-${i}.md`, path: `/docs/report-${i}.md`,
      mode: 'reference', firstSource: 'manual', bytes: 12, media: 'text/markdown',
      aliases: [], origins: [], time: 100 - i, firstTime: 100 - i, favorite: false,
    }))
    let returning = false
    let reads = 0
    const batches: string[][] = []
    await page.route('**/api/material-library*', async (route) => {
      const params = new URL(route.request().url()).searchParams
      if (params.has('thumbnail')) {
        if (params.get('id') === rows[0]!.id) reads++
        return route.fulfill({ body: 'Cover ' + (params.get('id') ?? '') })
      }
      if (params.has('check')) {
        const ids = params.getAll('check')
        if (returning) {
          batches.push(ids)
          await inspection.promise
        }
        return route.fulfill({ json: Object.fromEntries(ids.map(id => [id, { state: 'ready', version: 'v1' }])) })
      }
      if (returning) await catalogue.promise
      return route.fulfill({ json: { rows, indexing: false, failed: false, desktop: true, view: 'grid',
        checkIntervalMs: 4000, thumbnailScope: 'linked', thumbnailConcurrency: 2, thumbnailCacheSize: 96, maxArchiveBytes: 100000 } })
    })
    await page.goto(scaffold.authenticatedUrl)
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const list = page.locator('[data-grid][data-managing]')
    const first = list.locator('button[title="report-0.md"] > span[aria-hidden]').first()
    const text = 'Cover ' + rows[0]!.id
    await button('资料空间').click()
    await page.getByText(text, { exact: true }).waitFor()
    const box = await first.boundingBox()
    await button('新建会话').filter({ hasText: '新会话' }).click()
    await list.waitFor({ state: 'hidden' })
    returning = true
    await button('资料空间').click()
    expect(await list.getAttribute('data-grid')).toBe('true')
    expect(await button('网格').getAttribute('aria-pressed')).toBe('true')
    catalogue.resolve(undefined)
    await first.waitFor()
    await expect.poll(() => batches.length).toBe(1)
    expect(batches[0]?.[0]).toBe(rows[0]!.id)
    expect(batches[0]!.length).toBeLessThan(24)
    expect(await first.boundingBox()).toEqual(box)
    expect(await first.locator('svg, img').count()).toBe(0)
    expect(await first.getByText(text, { exact: true }).count()).toBe(0)
    inspection.resolve(undefined)
    await page.getByText(text, { exact: true }).waitFor()
    expect(await first.boundingBox()).toEqual(box)
    expect(reads).toBe(1)
  } finally {
    catalogue.resolve(undefined)
    inspection.resolve(undefined)
    await browser.close()
    await scaffold.close()
  }
})

it('shows delayed type-specific covers and retries only a failed card', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./material-library.overlay.yml', import.meta.url)),
  })
  const executablePath = process.env.DSH_PLAYWRIGHT_EXECUTABLE_PATH
  const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
  const release = Promise.withResolvers<undefined>()
  try {
    const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE, viewport: { width: 1280, height: 900 } })
    await page.setContent('<h1>Quarterly update</h1>')
    const pdf = await page.pdf()
    const image = await page.screenshot()
    const now = Date.now()
    const rows = ['季度汇报.pptx', '采购计划.xlsx', '技术资料.docx', '产品介绍.png', '会议纪要.md', '档案.zip'].map((name, i) => ({
      id: i.toString(16).padStart(64, '0'), name, mode: 'copy', firstSource: 'manual', bytes: 10,
      media: 'application/octet-stream', aliases: [], origins: [], time: now - i, firstTime: now - i, favorite: false,
    }))
    const reads = rows.map(() => 0)
    await page.route('**/api/material-library*', async (route) => {
      const params = new URL(route.request().url()).searchParams
      if (!params.has('thumbnail')) return route.fulfill({ json: {
        rows, indexing: false, failed: false, desktop: false, view: 'grid', thumbnailScope: 'cold',
        checkIntervalMs: 4000, thumbnailConcurrency: 2, thumbnailCacheSize: 96, maxArchiveBytes: 100000,
      } })
      const index = rows.findIndex(row => row.id === params.get('id'))
      reads[index] = reads[index]! + 1
      await release.promise
      if (index === 0 && reads[0] === 1) return route.fulfill({ status: 503 })
      if (params.has('pdf')) return route.fulfill({ body: pdf })
      if (index === 3) return route.fulfill({ body: image })
      return route.fulfill({ body: 'Summary' })
    })
    await page.goto(scaffold.authenticatedUrl)
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('资料空间').click()
    const list = page.locator('[data-grid=true][data-managing]')
    const slide = list.locator('button[title="季度汇报.pptx"]')
    const skeletons = list.locator('[data-shape]')
    await expect.poll(() => skeletons.count()).toBe(5)
    expect(await skeletons.evaluateAll(items => items.map(el => el.getAttribute('data-shape'))))
      .toEqual(['slides', 'sheet', 'document', 'image', 'document'])
    const before = await slide.boundingBox()
    const hint = slide.getByText('正在生成预览…')
    await expect.poll(() => hint.evaluate(node => getComputedStyle(node).opacity), { timeout: 5000 }).toBe('1')
    expect(await slide.getAttribute('aria-busy')).toBe('true')
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
    await expect.poll(() => slide.evaluate(node => node.getAnimations({ subtree: true }).length)).toBe(0)
    release.resolve(undefined)
    const retry = button('重试缩略图 季度汇报.pptx')
    await retry.waitFor()
    await list.getByText('Summary', { exact: true }).waitFor()
    await retry.click()
    await slide.locator('img').waitFor()
    await expect.poll(() => skeletons.count()).toBe(0)
    expect(await slide.getAttribute('aria-busy')).toBe('false')
    expect(await slide.boundingBox()).toEqual(before)
    expect(await retry.count()).toBe(0)
    expect(reads).toEqual([2, 1, 1, 1, 1, 0])
  } finally {
    release.resolve(undefined)
    await browser.close()
    await scaffold.close()
  }
})

it('windows large catalogues while retaining every search result and selection', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./material-library.overlay.yml', import.meta.url)),
  })
  const executablePath = process.env.DSH_PLAYWRIGHT_EXECUTABLE_PATH
  const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
  try {
    const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE })
    const now = Date.now()
    let total = 100
    await page.route('**/api/material-library', async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      const rows = Array.from({ length: total }, (_, i) => ({
        id: i.toString(16).padStart(64, '0'), name: '区域预算-' + String(i) + '.txt',
        mode: 'attachment', firstSource: 'submitted', bytes: i, media: 'text/plain',
        aliases: [], origins: [], time: now - i * 60000, firstTime: now, favorite: false,
      }))
      await route.fulfill({ json: { rows, indexing: false, failed: false, desktop: false, view: 'list',
        checkIntervalMs: 4000, thumbnailScope: 'large-library', thumbnailConcurrency: 2, thumbnailCacheSize: 96, maxArchiveBytes: 100000 } })
    })
    await page.goto(scaffold.authenticatedUrl)
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const rows = page.locator('[data-checked]')
    const list = page.locator('[data-grid][data-managing]')
    for (total of [100, 1000, 5000, 10000]) {
      await button(total === 100 ? '资料空间' : '刷新').click()
      await expect.poll(() => list.evaluate(el => el.scrollHeight)).toBeGreaterThan(total * 60)
      await rows.first().waitFor()
      expect(await rows.count()).toBeLessThan(60)
    }
    await list.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await button('选择 区域预算-9999.txt').waitFor()
    await button('选择 区域预算-9999.txt').press('Control+a')
    await page.getByText('已选 10000 份资料').waitFor()
    await button('取消选择').click()
    await button('网格').click()
    await page.locator('[data-grid=true]').waitFor()
    await rows.first().waitFor()
    expect(await rows.count()).toBeLessThan(100)
    await page.getByRole('searchbox', { name: '搜索文件名、来源会话' }).fill('区域预算-9723')
    await button('选择 区域预算-9723.txt').waitFor()
  } finally {
    await browser.close()
    await scaffold.close()
  }
}, 90000)

it('browses static covers, keeps selection across views and exports distinct files together', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./material-library.overlay.yml', import.meta.url)),
  })
  try {
    const executablePath = process.env.DSH_PLAYWRIGHT_EXECUTABLE_PATH
    const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
    try {
      const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE, viewport: { width: 1390, height: 810 } })
      const print = await browser.newPage()
      await print.setContent('<h1>Project review</h1><p>Planning and delivery</p>')
      const pdf = await print.pdf()
      await print.close()
      const upload = uploader(scaffold)
      const report = '季度销售分析.csv'
      const notes = '产品调研纪要.md'
      const title = '企业供应商协同平台项目管理方案与关键交付节点汇总表_最终评审版_V3.2.csv'
      await upload('交付计划.pdf', pdf)
      await upload(title, '项目,负责人,交付时间\n产品调研,王敏,3 月\n交互设计,李文,4 月\n开发,刘洋,5 月\n验收,张明,6 月')
      await upload(notes, '# 产品调研纪要\n\n一、访谈摘要\n销售团队需要在多个对话里使用同一份资料。\n\n二、下一步\n优化资料查找和复用体验。')
      await upload(report, '区域,销售额,增长率\n华东,382000,16%\n华南,218000,23%\n西南,196000,12%\n华北,162000,19%')
      await page.goto(scaffold.authenticatedUrl)
      await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const row = (name: string) => page.getByTitle(name, { exact: true }).and(page.getByRole('button'))
      const tick = (name: string) => button('选择 ' + name)
      await button('资料空间').click()
      await row(notes).waitFor()
      const dataTransfer = await page.evaluateHandle(() => {
        const files = new DataTransfer()
        files.items.add(new File(['draft'], 'draft.txt'))
        return files
      })
      await row(notes).dispatchEvent('dragenter', { dataTransfer })
      const zone = page.locator('[data-zone]')
      await zone.waitFor()
      expect(await zone.getAttribute('data-zone')).toBe('save')
      expect(await zone.getAttribute('data-active')).toBe('true')
      await zone.dispatchEvent('dragleave', { dataTransfer })
      await zone.waitFor({ state: 'detached' })
      await dataTransfer.dispose()
      expect(await button('列表').getAttribute('aria-pressed')).toBe('true')
      await page.evaluate(() => {
        document.documentElement.dataset.windowsTitlebar = ''
        document.documentElement.style.setProperty('--dsh-windows-titlebar-height', '40px')
      })
      const heading = page.getByRole('heading', { name: '资料空间' })
      await expect.poll(async () => (await heading.boundingBox())?.y).toBe(54)
      await button('网格').click()
      const squares = await button('网格').locator('i').evaluateAll(nodes => nodes.map((node) => {
        const rect = node.getBoundingClientRect()
        return [rect.width, rect.height]
      }))
      expect(squares).toEqual(Array.from({ length: 4 }, () => [6, 6]))
      await row(notes).getByText(/销售团队/).waitFor()
      await row(report).locator('img').waitFor()
      await row('交付计划.pdf').locator('img').waitFor()
      await row(notes).click()
      const preview = page.getByRole('region', { name: '内容预览' })
      await preview.getByText(/优化资料查找/).waitFor()
      expect((await preview.boundingBox())?.y).toBe(40)
      expect((await preview.boundingBox())?.width).toBeGreaterThan(1000)
      await button('资料空间').click()
      await preview.waitFor({ state: 'hidden' })
      await tick(report).click()
      await row(notes).click()
      await button('下载').waitFor()
      expect(await page.locator('button[aria-label^="选择 "][aria-pressed=true]').evaluateAll(nodes =>
        nodes.map(node => node.getAttribute('aria-label')).sort())).toMatchInlineSnapshot(`
        [
          "选择 产品调研纪要.md",
          "选择 季度销售分析.csv",
        ]
      `)
      await button('列表').click()
      expect(await tick(notes).getAttribute('aria-pressed')).toBe('true')
      await button('筛选').click()
      await page.getByRole('menuitem', { name: '资料名称', exact: true }).click()
      const saving = page.waitForEvent('download')
      await button('下载').click()
      const download = await saving
      const archive = unzipSync(await readFile(await download.path()))
      expect(Object.keys(archive).sort()).toEqual([report, notes].sort())
      expect(new TextDecoder().decode(archive[report])).toContain('382000')
      await button('移除').click()
      const modal = page.getByRole('dialog')
      await modal.getByText(/无法恢复/).waitFor()
      await button('取消').click()
      await modal.waitFor({ state: 'hidden' })
      await button('文档').click()
      expect(await button('移除').count()).toBe(0)
      await button('全部').click()
      await row(notes).press('Space')
      await button('下载').waitFor()
      await page.keyboard.press('Escape')
      await row(notes).press('Control+a')
      await button('下载').waitFor()
      await button('网格').click()
      await page.evaluate(() => { delete document.documentElement.dataset.windowsTitlebar })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.emulateMedia({ colorScheme: 'dark' })
      await button('取消选择').waitFor()
      expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390)
      for (const label of ['新建对话', '下载', '移除', '取消选择']) {
        const bounds = await button(label).boundingBox()
        expect(bounds?.x).toBeGreaterThanOrEqual(0)
        expect(bounds && bounds.x + bounds.width).toBeLessThanOrEqual(390)
      }
      await button('取消选择').click()
      await page.setViewportSize({ width: 1390, height: 810 })
      await tick(report).click()
      await row(notes).click()
      await button('新建对话').click()
      await button('从资料空间选择').waitFor()
      await page.getByText(report, { exact: true }).first().waitFor()
      await page.getByText(notes, { exact: true }).first().waitFor()
      await button('资料空间').click()
      await row(notes).waitFor()
      expect(await button('网格').getAttribute('aria-pressed')).toBe('true')
      await tick(notes).click()
      await row(report).click()
      await button('移除').click()
      await button('移除并删除副本').click()
      await row(report).waitFor({ state: 'hidden' })
      expect((await catalogue(await scaffold.hostFetch('/api/material-library'))).rows).toHaveLength(2)
    } finally { await browser.close() }
  } finally { await scaffold.close() }
})

it('keeps the library in place while reading, zooming images and inspecting unsupported files', async () => {
  const scaffold = await launchWebScaffold({
    extraOverlayPath: fileURLToPath(new URL('./material-library.overlay.yml', import.meta.url)),
  })
  try {
    const executablePath = process.env.DSH_PLAYWRIGHT_EXECUTABLE_PATH
    const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
    try {
      const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE, viewport: { width: 1320, height: 800 }, reducedMotion: 'reduce' })
      const upload = uploader(scaffold)
      const chart = await browser.newPage({ viewport: { width: 1440, height: 850 } })
      const graph = async (label: string, bars: number[], color: string) => {
        await chart.setContent(`<body style="margin:84px;font:24px Arial;color:#142235">
          <h1>${label}</h1><p>2026　/　01 — 08</p><div style="display:flex;align-items:end;justify-content:space-between;height:500px">
          ${bars.map((height, i) => `<div style="text-align:center"><div style="width:99px;margin-bottom:18px;border-radius:6px;
            height:${height}px;background:${color}"></div>${i + 1} 月</div>`).join('')}</div></body>`)
        return chart.screenshot()
      }
      await upload('访客增长.png', await graph('访客增长', [150, 200, 120, 240, 280, 330, 315, 400], '#5576be'))
      await upload('合同资料.zip', 'archive')
      await upload('月度销售趋势.png', await graph('月度销售趋势', [130, 190, 146, 270, 303, 358, 335, 410], '#179079'))
      await chart.close()
      const table = '季度销售分析.csv'
      await upload(table, '区域,负责人,销售额,增长率,回款情况,备注\n华东,林一,382000,16%,已确认,\n华南,李文,218000,23%,已确认,\n西南,陈安,196000,12%,复核中,')
      for (let i = 1; i <= 14; i++) await upload('项目资料-' + String(i) + '.txt', 'Notes ' + String(i))
      await page.goto(scaffold.authenticatedUrl)
      await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const file = (name: string) => page.getByTitle(name, { exact: true }).and(page.getByRole('button'))
      const photo = page.getByRole('region', { name: '图片预览' })
      const preview = page.getByRole('region', { name: '内容预览' })
      await button('资料空间').click()
      const search = page.getByRole('searchbox', { name: '搜索文件名、来源会话' })
      await search.fill('项目资料')
      const first = file('项目资料-1.txt')
      await first.scrollIntoViewIfNeeded()
      const before = await first.boundingBox()
      await first.click()
      await preview.getByText('Notes 1', { exact: true }).waitFor()
      await button('返回资料空间').click()
      expect(await search.inputValue()).toBe('项目资料')
      await expect.poll(() => first.boundingBox()).toEqual(before)
      await search.fill('')
      await file(table).click()
      await preview.locator('[data-excel-preview]').waitFor()
      expect(await preview.getByRole('button').evaluateAll(nodes =>
        nodes.slice(0, 4).map(node => node.getAttribute('aria-label') ?? node.textContent))).toMatchInlineSnapshot(`
          [
            "返回资料空间",
            "下载文件",
            "新建对话",
            "更多操作 季度销售分析.csv",
          ]
        `)
      await preview.dispatchEvent('auxclick', { button: 3 })
      await preview.waitFor({ state: 'hidden' })
      await file('合同资料.zip').click()
      const info = page.getByRole('dialog', { name: '资料信息' })
      await info.getByText(/暂不支持预览/).waitFor()
      await info.getByRole('button', { name: '下载文件' }).waitFor()
      expect(await preview.count()).toBe(0)
      await page.keyboard.press('Escape')
      await info.waitFor({ state: 'hidden' })
      const original = file('月度销售趋势.png')
      await original.click()
      const image = photo.getByRole('img', { name: '月度销售趋势.png' })
      await image.waitFor()
      await photo.getByText('1 / 2').waitFor()
      await button('缩放比例').waitFor()
      const fit = await image.boundingBox()
      if (!fit) throw new Error('Missing fitted image')
      expect(fit.width).toBeLessThan(1440)
      await image.dblclick()
      await expect.poll(async () => (await image.boundingBox())?.width).toBe(1440)
      const full = await image.boundingBox()
      if (!full) throw new Error('Missing natural-size image')
      await page.mouse.move(700, 350)
      await page.mouse.down()
      await page.mouse.move(760, 370, { steps: 3 })
      await page.mouse.up()
      await expect.poll(async () => (await image.boundingBox())?.x).toBeGreaterThan(full.x)
      await page.mouse.wheel(0, -80)
      await expect.poll(async () => (await image.boundingBox())?.width).toBeGreaterThan(1440)
      await page.keyboard.press('ArrowRight')
      await photo.getByRole('img', { name: '访客增长.png' }).waitFor()
      await button('上一张').click()
      await image.waitFor()
      await page.keyboard.press('Escape')
      await expect.poll(() => original.evaluate(el => el === document.activeElement)).toBe(true)
      await button('图片').click()
      await search.fill('月度')
      await original.click()
      await image.waitFor()
      expect(await button('下一张').count()).toBe(0)
      await image.locator('..').click({ position: { x: 24, y: 8 } })
      await photo.waitFor({ state: 'hidden' })
      await search.fill('')
      await button('网格').click()
      await original.click()
      await image.waitFor()
      await page.emulateMedia({ colorScheme: 'dark' })
      await page.setViewportSize({ width: 390, height: 844 })
      await button('关闭图片').click({ trial: true })
      await button('下一张').click()
      await photo.getByRole('img', { name: '访客增长.png' }).waitFor()
      const controls = await photo.getByRole('toolbar', { name: '缩放图片' }).boundingBox()
      const previous = await button('上一张').boundingBox()
      if (!controls || !previous) throw new Error('Missing narrow image controls')
      expect(controls.y + controls.height).toBeLessThanOrEqual(previous.y)
      await button('关闭图片').click()
      expect(await button('网格').getAttribute('aria-pressed')).toBe('true')
    } finally { await browser.close() }
  } finally { await scaffold.close() }
})

it('binds native grants to one selected path and leaves the original on removal', async () => {
  const keys = generateKeyPairSync('ed25519')
  vi.stubEnv('DSH_MATERIAL_PUBLIC_KEY', keys.publicKey.export({ type: 'spki', format: 'pem' }).toString())
  try {
    const scaffold = await launchWebScaffold({
      extraOverlayPath: fileURLToPath(new URL('./material-library.overlay.yml', import.meta.url)),
    })
    try {
      const endpoint = '/api/material-library'
      const post = (data: object) => scaffold.hostFetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json', origin: new URL(scaffold.baseUrl).origin },
        body: JSON.stringify(data),
      })
      const path = join(scaffold.workspaceCwd, 'draft.txt')
      const replacement = join(scaffold.workspaceCwd, 'replacement.txt')
      const proof = sign(null, Buffer.from(path), keys.privateKey).toString('base64')
      await writeFile(path, 'draft')
      await writeFile(replacement, 'replacement')
      expect((await post({ op: 'add', path: replacement, proof })).status).toBe(403)
      const result = await post({ op: 'add', path, proof })
      expect(result.status).toBe(200)
      const { id } = await result.json() as { id: string }
      expect((await scaffold.hostFetch(endpoint + '?id=' + id + '&pdf')).status).toBe(415)
      const save = () => post({ op: 'item', action: 'copy', id })
      const inspection = await scaffold.hostFetch(endpoint + '?check=' + id)
      expect(await inspection.json()).toMatchObject({ [id]: { state: 'ready', bytes: 5 } })
      expect((await scaffold.hostFetch(endpoint + '?check=invalid')).status).toBe(400)
      const a = await (await save()).json() as { id: string }
      const b = await (await save()).json() as { id: string }
      expect(new Set([a.id, b.id, id]).size).toBe(3)
      expect((await post({ op: 'item', action: 'remove', id: a.id })).ok).toBe(true)
      await writeFile(path, 'latest')
      expect(await (await scaffold.hostFetch(endpoint + '?id=' + b.id)).text()).toBe('draft')
      expect((await post({ op: 'item', action: 'remove', id: b.id })).ok).toBe(true)
      expect(await (await scaffold.hostFetch(endpoint + '?id=' + id)).text()).toBe('latest')
      const relink = await post({ op: 'add', path: replacement, replace: id,
        proof: sign(null, Buffer.from(replacement), keys.privateKey).toString('base64') })
      const next = await relink.json() as { id: string }
      expect((await scaffold.hostFetch(endpoint + '?id=' + id)).status).toBe(404)
      const removed = await post({ op: 'remove', ids: [next.id] })
      const token = (await removed.json() as { undo: string }).undo
      expect(await (await post({ op: 'undoState', token, state: 'pause' })).json()).toMatchObject({ paused: true })
      expect(await (await post({ op: 'undoState', token, state: 'resume' })).json()).toMatchObject({ paused: false })
      expect((await post({ op: 'restore', token })).ok).toBe(true)
      expect((await post({ op: 'restore', token })).status).toBe(404)
      const discarded = await post({ op: 'item', action: 'remove', id: next.id })
      const closed = (await discarded.json() as { undo: string }).undo
      expect((await post({ op: 'undoState', token: closed, state: 'dismiss' })).ok).toBe(true)
      expect((await post({ op: 'restore', token: closed })).status).toBe(404)
      expect(await readFile(replacement, 'utf8')).toBe('replacement')
      expect(await (await scaffold.hostFetch(endpoint)).json()).toMatchObject({ rows: [] })
    } finally {
      await scaffold.close()
    }
  } finally {
    vi.unstubAllEnvs()
  }
})

it('drops native references or copies in one gesture and retries only failed reads', async () => {
  const keys = generateKeyPairSync('ed25519')
  vi.stubEnv('DSH_MATERIAL_PUBLIC_KEY', keys.publicKey.export({ type: 'spki', format: 'pem' }).toString())
  try {
    const scaffold = await launchWebScaffold({
      extraOverlayPath: fileURLToPath(new URL('./material-library.overlay.yml', import.meta.url)),
    })
    const executablePath = process.env.DSH_PLAYWRIGHT_EXECUTABLE_PATH
    const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath })
    try {
      const path = join(scaffold.workspaceCwd, 'linked.txt')
      await writeFile(path, 'linked')
      const proof = sign(null, Buffer.from(path), keys.privateKey).toString('base64')
      const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE })
      await page.addInitScript((selection) => {
        Object.defineProperty(globalThis, '__DSH_HOST_PATHS__', { value: {
          pathFor: (file: File) => file.name === 'linked.txt' ? selection.path : '',
          grant: () => Promise.resolve(selection.proof),
        } })
      }, { path, proof })
      await page.goto(scaffold.authenticatedUrl)
      await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      await button('资料空间').click()
      const invitation = page.getByText('文件或图片拖动到此处即可添加')
      const list = page.locator('[data-grid][data-managing]')
      const drop = async (name: string, mode: string) => {
        const dataTransfer = await page.evaluateHandle((filename) => {
          const transfer = new DataTransfer()
          transfer.items.add(new File([filename], filename, { type: 'text/plain' }))
          return transfer
        }, name)
        await list.dispatchEvent('dragenter', { dataTransfer })
        await list.dispatchEvent('dragover', { dataTransfer })
        expect(await invitation.count()).toBe(0)
        const zone = page.locator('[data-zone=' + mode + ']')
        await zone.dispatchEvent('dragover', { dataTransfer })
        await zone.dispatchEvent('drop', { dataTransfer })
        expect(await invitation.count()).toBe(0)
        expect(await zone.count()).toBe(0)
        await dataTransfer.dispose()
      }
      const folder = join(scaffold.workspaceCwd, 'directory')
      await mkdir(folder)
      await writeFile(join(folder, 'nested.txt'), 'not imported')
      const cdp = await page.context().newCDPSession(page)
      const dropPaths = async (files: string[], mode: 'link' | 'save') => {
        const data = { items: [], files, dragOperationsMask: 1 }
        const box = await page.locator('[data-picker=false]').filter({ has: list }).boundingBox()
        if (!box) throw new Error('Library is not visible')
        const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
        await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', data, ...point })
        await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', data, ...point })
        const zone = page.locator('[data-zone=' + mode + ']')
        await zone.waitFor({ timeout: 5000 })
        expect(await invitation.count()).toBe(0)
        const target = await zone.boundingBox()
        if (!target) throw new Error('Drop area is not visible')
        // Hit the old gap beside the divider and the old outer padding.
        const release = { x: target.x + target.width - 2, y: target.y + 3 }
        await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', data, ...release })
        await cdp.send('Input.dispatchDragEvent', { type: 'drop', data, ...release })
        await zone.waitFor({ state: 'detached', timeout: 5000 })
        expect(await invitation.count()).toBe(0)
      }
      await list.waitFor({ state: 'attached' })
      const transfer = await page.evaluateHandle(() => {
        const files = new DataTransfer()
        files.items.add(new File(['test'], 'blocked.txt'))
        return files
      })
      const drag = { dataTransfer: transfer }
      const targets = page.locator('[data-zone]')
      await list.dispatchEvent('dragenter', drag)
      await list.dispatchEvent('dragover', drag)
      await targets.first().waitFor()
      const link = targets.first()
      const save = targets.last()
      const measure = () => targets.evaluateAll(zones => zones.map((node) => {
        const { left, right, top, bottom, width, height } = node.getBoundingClientRect()
        return { left, right, top, bottom, width, height, caption: node.querySelector('strong')!.getBoundingClientRect().top }
      }))
      await link.dispatchEvent('dragover', drag)
      const before = await measure()
      expect(before[0]!.width).toBeCloseTo(before[1]!.width, 1)
      expect(before[0]!.right).toBe(before[1]!.left)
      expect(await link.locator('strong [aria-hidden=false]').textContent()).toBe('松开以引用原文件')
      await save.dispatchEvent('dragover', drag)
      expect(await save.locator('strong [aria-hidden=false]').textContent()).toBe('松开以保存副本')
      await link.dispatchEvent('dragover', drag)
      await save.dispatchEvent('dragover', drag)
      expect(await save.getAttribute('data-active')).toBe('true')
      expect(await link.getAttribute('data-active')).toBe('false')
      expect(await measure()).toEqual(before)
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
      await page.setViewportSize({ width: 390, height: 720 })
      await link.dispatchEvent('dragover', drag)
      const narrow = await measure()
      expect(narrow[0]!.bottom).toBe(narrow[1]!.top)
      expect(narrow[0]!.height).toBeCloseTo(narrow[1]!.height, 1)
      expect(await link.evaluate(node => node.getAnimations({ subtree: true }).length)).toBe(0)
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' })
      await page.keyboard.press('Escape')
      await targets.first().waitFor({ state: 'detached' })
      await dropPaths([folder], 'save')
      await page.getByText('请直接拖入文件，不支持文件夹').waitFor({ timeout: 5000 })
      expect((await catalogue(await scaffold.hostFetch('/api/material-library'))).rows).toHaveLength(0)
      await dropPaths([folder, path], 'link')
      await page.getByText('已添加 1 · 已跳过文件夹 1').waitFor({ timeout: 5000 })
      await cdp.detach()
      await button('选择 linked.txt').waitFor()
      await page.getByTitle('linked.txt', { exact: true }).and(page.getByRole('button')).click()
      const preview = page.getByRole('region', { name: '内容预览' })
      await preview.dispatchEvent('dragenter', drag)
      await preview.dispatchEvent('dragover', drag)
      expect(await targets.count()).toBe(0)
      expect(await invitation.count()).toBe(0)
      await preview.dispatchEvent('drop', drag)
      await button('返回资料空间').click()
      await drop('copy.txt', 'save')
      await button('选择 copy.txt').waitFor()
      const { rows } = await catalogue(await scaffold.hostFetch('/api/material-library'))
      const linked = rows.find(item => item.mode === 'reference')
      const saved = rows.find(item => item.mode === 'copy')
      if (!linked || !saved) throw new Error('Expected both storage modes')
      const stalled = Promise.withResolvers<boolean>()
      await page.route('**/api/material-library?id=' + linked.id, async (route) => {
        await stalled.promise
        await route.continue()
      }, { times: 1 })
      await button('选择 linked.txt').click()
      await button('下载').click()
      await page.getByRole('dialog', { name: '正在准备下载' }).getByRole('button', { name: '取消' }).click()
      stalled.resolve(true)
      await button('取消选择').click()
      let reads = 0
      await page.route('**/api/material-library?id=' + linked.id, (route) => { reads++; return route.continue() })
      await page.route('**/api/material-library?id=' + saved.id, route => route.fulfill({ status: 503 }), { times: 1 })
      await button('选择 linked.txt').click()
      await button('选择 copy.txt').click()
      await button('下载').click()
      const download = page.waitForEvent('download')
      await page.getByRole('dialog', { name: '下载文件' }).getByRole('button', { name: '重试' }).click()
      expect(Object.keys(unzipSync(await readFile(await (await download).path()))).sort()).toEqual(['copy.txt', 'linked.txt'])
      expect(reads).toBe(1)
      await button('取消选择').click()
      await drop('without-path.txt', 'link')
      await page.getByText(/无法获取原文件路径/).waitFor()
      await button('取消').click()
      expect((await catalogue(await scaffold.hostFetch('/api/material-library'))).rows).toHaveLength(2)
      await button('新建会话').filter({ hasText: '新会话' }).click()
      await list.waitFor({ state: 'detached' })
      const composer = page.locator('[data-composer-card]').first()
      await composer.dispatchEvent('dragenter', drag)
      await invitation.waitFor({ timeout: 5000 })
      await composer.dispatchEvent('dragleave', drag)
      await invitation.waitFor({ state: 'detached', timeout: 5000 })
      await transfer.dispose()
    } finally {
      await browser.close()
      await scaffold.close()
    }
  } finally {
    vi.unstubAllEnvs()
  }
})
