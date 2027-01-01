/** Publish a complete build-only directory by sibling rename. */
import { rename } from 'node:fs/promises'

const WINDOWS_RENAME_RETRY_DELAYS_MS = [100, 200, 400, 800, 1600, 2000, 2000] as const

/**
 * Rename a complete generated directory without exposing partial output.
 * Windows may temporarily refuse the same rename while another process holds a handle.
 * Retry only EPERM and EBUSY on Windows, for a bounded interval; other failures propagate immediately.
 * @param source - Complete temporary directory.
 * @param destination - Final sibling path.
 */
export async function renameBuildDirectory(source: string, destination: string): Promise<void> {
  for (let attempt = 0;; attempt += 1) {
    try {
      await rename(source, destination)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      const delay = WINDOWS_RENAME_RETRY_DELAYS_MS[attempt]
      if (process.platform !== 'win32' || (code !== 'EPERM' && code !== 'EBUSY') || delay === undefined) throw error
      await new Promise(resolve => setTimeout(resolve, delay))
    }
  }
}
