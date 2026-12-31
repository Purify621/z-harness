/** Account attachment migration. @module @deepseek-ai/dsh-attachment-local/migration */

import { lstat } from 'node:fs/promises'
import type { FileAttachmentRef, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment/types'
import { commitPreparedImageFile, normalizedImagePath, readImageFile } from './store.ts'
import { readFileStreamVerbatim, saveFileStreamVerbatim, storedFilePath } from './file-store.ts'

/**
 * Import a verified attachment referenced in the account's existing history.
 * @param from - previous versioned root.
 * @param to - private versioned root.
 * @param ref - reference from the account catalogue or committed log, never supplied by a download request.
 * @param signal - owner lifetime.
 * @returns once an existing private object is found or the verified object is published.
 */
export async function importLocalAttachment(
  from: string, to: string, ref: FileAttachmentRef | ImageAttachmentRef, signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const target = 'mediaType' in ref ? normalizedImagePath(to, ref) : storedFilePath(to, ref)
  const existing = await lstat(target).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
    throw error
  })
  if (existing) return
  if ('mediaType' in ref) {
    const image = await readImageFile(from, ref, signal)
    signal.throwIfAborted()
    await commitPreparedImageFile(to, image)
    return
  }
  await saveFileStreamVerbatim(to, { name: ref.name, data: readFileStreamVerbatim(from, ref, signal), signal })
}
