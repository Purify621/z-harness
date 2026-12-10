/** Signed-in display fields supplied by the desktop shell. The value never includes a token. */
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'

/** Sidebar identity for the current product user. */
export interface ProductUserView {
  readonly userName: string
  readonly userAccount: string
  readonly departmentName: string
  readonly avatarUrl: string
}

/**
 * Read the desktop bridge once and publish one stable snapshot.
 * @param read - desktop profile reader. Absent in a plain browser, which stays on the signed-in label.
 * @returns an observable the sidebar launcher selects during render.
 */
export function createProductUserSource(read: (() => Promise<unknown>) | undefined): HostObservable<ProductUserView | null> {
  let current: ProductUserView | null = null
  const listeners = new Set<() => void>()
  const publish = (next: ProductUserView): void => {
    current = next
    for (const listener of listeners) listener()
  }
  if (read !== undefined) {
    void read().then((value) => {
      if (isProductUserView(value)) publish(value)
    }).catch((_error: unknown) => {
      // The launcher keeps the signed-in label when the desktop profile cannot be read.
    })
  }
  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

function isProductUserView(value: unknown): value is ProductUserView {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.userName === 'string' && record.userName !== ''
    && typeof record.userAccount === 'string'
    && typeof record.departmentName === 'string'
    && typeof record.avatarUrl === 'string'
}

/** Desktop bridge that can clear the stored session and relaunch. */
interface ProductUserBridge {
  read(): Promise<unknown>
  signOut?(): Promise<void>
}

/**
 * Ask the desktop shell to drop the stored session and return to login.
 * A plain browser has no bridge, so the call does nothing.
 * @returns after the shell accepts the request.
 */
export function requestProductSignOut(): Promise<void> {
  const bridge = (globalThis as { dshProductUser?: ProductUserBridge }).dshProductUser
  if (bridge?.signOut === undefined) return Promise.resolve()
  return bridge.signOut()
}
