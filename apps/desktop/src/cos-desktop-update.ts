/** Zhijie desktop releases published by the COS version page. */

import { CosError } from './cos-error.ts'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gt, valid } from 'semver'

/** Client type stored on the COS version row for this desktop product. */
export const ZHIJIE_CLIENT_TYPE = 'ZHIJIE'

/** Installer directory used by the COS upload field for an `.exe`. */
export const ZHIJIE_INSTALLER_TYPE = 'appinstaller'

/** One published installer newer than the running build. */
export interface ZhijieRelease {
  readonly version: string
  readonly description: string
  readonly sha256: string
  readonly fileId: string
  readonly fileName: string
}

/**
 * Choose the newest semver row for this desktop product.
 * @param currentVersion - `app.getVersion()` of the running build.
 * @param rows - version records returned by COS. Other client types are ignored.
 * @returns the release to install, or undefined when nothing is newer.
 */
export function selectZhijieRelease(currentVersion: string, rows: readonly unknown[]): ZhijieRelease | undefined {
  const current = valid(currentVersion)
  if (current === null) return undefined
  let selected: ZhijieRelease | undefined
  for (const row of rows) {
    const release = releaseFrom(row)
    if (release === undefined || !gt(release.version, current)) continue
    if (selected === undefined || gt(release.version, selected.version)) selected = release
  }
  return selected
}

/**
 * Read the newest Zhijie installer from the same COS origin used for login.
 * @param origin - COS API origin, including the port.
 * @param token - stored login token.
 * @param currentVersion - running desktop version.
 * @param fetchImpl - HTTP implementation.
 * @returns a newer release, or undefined when this build is current.
 */
export async function findZhijieUpdate(
  origin: string,
  token: string,
  currentVersion: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ZhijieRelease | undefined> {
  const response = await fetchImpl(`${origin}/api/app/AppVersion/getList`, {
    method: 'POST',
    headers: { Authorization: token, 'content-type': 'application/json' },
    body: JSON.stringify({
      currentPage: 1,
      pageSize: 50,
      sort: 'desc',
      sidx: 'creatorTime',
      dataType: 0,
      clientType: ZHIJIE_CLIENT_TYPE,
    }),
  })
  const payload = await readAction(response)
  const data = record(payload.data)
  const list = data?.list
  if (!Array.isArray(list)) throw new CosError('没有读到版本列表', 'COS_UPDATE_INVALID_RESPONSE')
  return selectZhijieRelease(currentVersion, list)
}

/**
 * Download one installer to a private temp file and check its SHA-256 when the row has one.
 * @param origin - COS API origin.
 * @param token - stored login token.
 * @param release - release chosen by {@link findZhijieUpdate}.
 * @param fetchImpl - HTTP implementation.
 * @param progress - Receives bytes written and the response length when the server sends one.
 * @param signal - Aborts the ticket request and the file download.
 * @returns the local `.exe` path. The caller launches it.
 */
export async function downloadZhijieInstaller(
  origin: string,
  token: string,
  release: ZhijieRelease,
  fetchImpl: typeof fetch = fetch,
  progress?: (received: number, total: number | undefined) => void,
  signal?: AbortSignal,
): Promise<string> {
  const init = { headers: { Authorization: token }, ...(signal === undefined ? {} : { signal }) }
  const link = await fetchImpl(
    `${origin}/api/file/Download/${ZHIJIE_INSTALLER_TYPE}/${encodeURIComponent(release.fileId)}`,
    init,
  )
  const linked = await readAction(link)
  const urlValue = record(linked.data)?.url
  if (typeof urlValue !== 'string' || urlValue === '') {
    throw new CosError('没有读到安装包下载地址', 'COS_UPDATE_INVALID_RESPONSE')
  }
  const downloadUrl = new URL(urlValue, origin).href
  const file = await fetchImpl(downloadUrl, init)
  if (!file.ok || file.body === null) throw new CosError('安装包下载失败', 'COS_UPDATE_DOWNLOAD_FAILED')
  const length = Number(file.headers.get('content-length'))
  const total = Number.isFinite(length) && length > 0 ? length : undefined
  const directory = join(tmpdir(), 'zharness-update')
  await mkdir(directory, { recursive: true })
  const path = join(directory, installerFileName(release))
  await rm(path, { force: true })
  const hash = createHash('sha256')
  const source = Readable.fromWeb(file.body as import('node:stream/web').ReadableStream<Uint8Array>)
  let received = 0
  let complete = false
  try {
    await pipeline(source, async function * (chunks) {
      for await (const chunk of chunks) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        hash.update(bytes)
        received += bytes.length
        progress?.(received, total)
        yield bytes
      }
    }, createWriteStream(path))
    const actual = hash.digest('hex')
    const expected = release.sha256.trim().toLowerCase()
    if (expected !== '' && actual.toLowerCase() !== expected) {
      throw new CosError('安装包校验不一致', 'COS_UPDATE_INTEGRITY_MISMATCH')
    }
    complete = true
    return path
  } finally {
    if (!complete) await rm(path, { force: true })
  }
}

function installerFileName(release: ZhijieRelease): string {
  const name = release.fileName.trim()
  return name.toLowerCase().endsWith('.exe') ? name.replace(/[\\/:*?"<>|]/g, '_') : `zharness-${release.version}.exe`
}

function releaseFrom(value: unknown): ZhijieRelease | undefined {
  const row = record(value)
  if (row === undefined) return undefined
  const clientType = text(row.clientType)
  if (clientType !== '' && clientType !== ZHIJIE_CLIENT_TYPE) return undefined
  const version = valid(text(row.versionCode))
  const file = firstFile(row.appFile)
  if (version === null || file === undefined) return undefined
  return {
    version,
    description: text(row.description),
    sha256: text(row.sha256).trim(),
    fileId: file.fileId,
    fileName: file.fileName,
  }
}

function firstFile(value: unknown): { fileId: string; fileName: string } | undefined {
  const parsed = typeof value === 'string' ? parseJson(value) : value
  if (!Array.isArray(parsed)) return undefined
  for (const item of parsed) {
    const file = record(item)
    const fileId = file === undefined ? '' : text(file.fileId)
    if (fileId === '') continue
    const fileName = file === undefined ? '' : text(file.name)
    return { fileId, fileName }
  }
  return undefined
}

function parseJson(value: string): unknown {
  try { return JSON.parse(value) } catch { return undefined }
}

async function readAction(response: Response): Promise<{ code?: unknown; msg?: unknown; data?: unknown }> {
  if (!response.ok) throw new CosError('检查更新失败', 'COS_UPDATE_REQUEST_FAILED')
  const payload: unknown = await response.json()
  const body = record(payload)
  if (body === undefined) throw new CosError('检查更新失败', 'COS_UPDATE_INVALID_RESPONSE')
  if (body.code !== 200 && body.code !== '200') {
    throw new CosError(text(body.msg) || '检查更新失败', 'COS_UPDATE_REQUEST_FAILED')
  }
  return body
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
