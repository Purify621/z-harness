/** Browser requests for selected catalogue entries. No method sends a prompt. */
import { MaterialError } from '../error.ts'
import { route, type FileStatus, type Material, type Library, type MaterialId } from '../protocol.ts'

const bridge = (globalThis as { __DSH_HOST_PATHS__?: {
  pathFor(file: File): string
  grant(file: File): Promise<string>
} }).__DSH_HOST_PATHS__

/** Native references require a path attested by the isolated preload. */
export const native = bridge !== undefined

/**
 * Request desktop proof for a file selected by the user.
 * @param file - user-selected native file.
 * @returns an attested path, or undefined for browser-only bytes.
 */
export async function grant(file: File): Promise<{ path: string; proof: string } | undefined> {
  const path = bridge?.pathFor(file)
  if (bridge && path) return { path, proof: await bridge.grant(file) }
  return undefined
}

function checked(response: Response) {
  if (!response.ok) throw new MaterialError(`Library request failed (${response.status})`, 'MATERIAL_REQUEST_FAILED')
  return response
}

/**
 * Fetch the current account’s catalogue.
 * @param signal - cancel on panel close.
 * @returns rows visible to the current account.
 */
export async function list(signal: AbortSignal): Promise<Library> {
  return checked(await fetch(route, { signal })).json() as Promise<Library>
}

/**
 * Send a library command and reject unsuccessful responses.
 * @param command - authenticated metadata change or file action.
 * @returns affected key or reference size.
 */
export async function submit<T = { id?: MaterialId; bytes?: number }>(command: object): Promise<T> {
  return checked(await fetch(route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command),
  })).json() as Promise<T>
}

/**
 * Check the current availability of one referenced file.
 * @param id - selected reference in the active account.
 * @param signal - stop watching on selection change or close.
 * @returns live file attributes without reading document bytes.
 */
export async function inspect(id: MaterialId, signal: AbortSignal): Promise<FileStatus> {
  const response = await fetch(route, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'item', id, action: 'check' }),
  })
  if (response.status === 404) return { state: 'missing' }
  if (response.status === 403) return { state: 'denied' }
  if (!response.ok) return { state: 'error' }
  return await response.json() as FileStatus
}

/**
 * Register a local reference or upload an independent copy.
 * @param file - local file selected in the picker.
 * @param copy - retain independent bytes.
 * @param replace - missing reference being relinked.
 * @returns selected key.
 */
export async function add(file: File, copy: boolean, replace?: MaterialId): Promise<{ id: MaterialId }> {
  if (!copy) {
    const approved = await grant(file)
    if (!approved) throw new MaterialError('Native file selection required', 'MATERIAL_GRANT_UNAVAILABLE')
    return submit<{ id: MaterialId }>({ op: 'add', ...approved, replace })
  }
  if (replace) throw new MaterialError('Cannot relink without a native file', 'MATERIAL_RELINK_REQUIRES_NATIVE_FILE')
  const response = checked(await fetch(route + '?upload=' + encodeURIComponent(file.name), {
    method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' },
  }))
  return await response.json() as { id: MaterialId }
}

/**
 * Read the bytes of a library item into a named file.
 * @param item - item already belonging to this account.
 * @param signal - preview lifetime.
 * @returns bytes held by the attachment intake or transient preview.
 */
export async function content(item: Material, signal?: AbortSignal): Promise<File> {
  const response = checked(await fetch(route + '?id=' + item.id, signal ? { signal } : {}))
  return new File([await response.blob()], item.name, { type: item.media || 'application/octet-stream' })
}

/**
 * Prepare a file or path for insertion into a conversation draft.
 * @param item - requested file.
 * @returns original path or browser attachment, for the ordinary draft intake.
 */
export async function prepare(item: Material): Promise<File | string> {
  if (!item.path || item.media.startsWith('image/')) return content(item)
  await submit({ op: 'item', id: item.id, action: 'check' })
  return item.path
}

/**
 * Check multiple references in one account-scoped request.
 * @param keys - one bounded group of catalogue references.
 * @param signal - abort when the catalogue is replaced.
 * @returns latest observable status by reference id.
 */
export async function inspectBatch(keys: MaterialId[], signal: AbortSignal): Promise<Record<string, FileStatus>> {
  const query = new URLSearchParams()
  for (const key of keys) query.append('check', key)
  return checked(await fetch(route + '?' + query.toString(), { signal })).json() as Promise<Record<string, FileStatus>>
}

/**
 * Check whether the desktop bridge can resolve the selected file.
 * @param file - the dropped or selected file.
 * @returns whether this desktop selection can supply a local path.
 */
export function canLink(file: File): boolean {
  return Boolean(bridge?.pathFor(file))
}
