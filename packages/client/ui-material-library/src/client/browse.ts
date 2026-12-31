/** Virtual rows and background reference checks share the visible key range. */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { observeElementRect, useVirtualizer, type ReactVirtualizer } from '@tanstack/react-virtual'
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'
import { checkBatch, type Library, type MaterialId, type FileStatus } from '../protocol.ts'
import { inspectBatch } from './requests.ts'

type LibraryViewState = { view?: Library['view'] }
type LibraryViewActions = { remember(draft: LibraryViewState, view: Library['view']): void }

/**
 * Create the client-local layout preference store.
 * @returns the last layout for this client while the account catalogue reloads.
 */
export function createLibraryViewStore(): EngineStoreHandle<LibraryViewState, LibraryViewActions> {
  return defineStore({
    init: (): LibraryViewState => ({}),
    actions: {
      remember: (draft, view: Library['view']) => { draft.view = view },
    },
  })
}

/**
 * Measure visible rows and track the column count of a responsive grid.
 * @param ids - filtered keys in display order, including offscreen matches.
 * @param grid - group cards by the column count supplied by the stylesheet.
 * @param picker - the composer uses shorter list rows.
 * @returns the scroll owner and measured groups of items.
 */
export function useVisibleRows(ids: MaterialId[], grid: boolean, picker: boolean): {
  list: RefObject<HTMLDivElement | null>
  virtual: ReactVirtualizer<HTMLDivElement, Element>
  width: number
} {
  const list = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(2)
  const width = grid ? columns : 1
  const getItemKey = useCallback((index: number) => String(width) + ':' + String(ids[index * width] ?? index), [ids, width])
  const virtual = useVirtualizer({
    count: Math.ceil(ids.length / width), getScrollElement: () => list.current,
    // Read the container query before the virtualizer publishes its first row range.
    observeElementRect: (instance, report) => observeElementRect(instance, (rect) => {
      const node = instance.scrollElement
      if (node) setColumns(Number(getComputedStyle(node).getPropertyValue('--library-columns')) || 2)
      report(rect)
    }),
    estimateSize: () => {
      if (grid) return 240
      return picker ? 63 : 74
    }, getItemKey, overscan: 4,
  })
  return { list, virtual, width }
}

/**
 * Check local references in batches, prioritizing items near the viewport.
 * @param rows - unchanged snapshot identity for the lifetime of a scan.
 * @param list - visible rows take priority over virtual overscan after every scroll.
 * @param publish - merge a group of observations into the active browser.
 */
export function useReferenceChecks(rows: Library['rows'] | undefined, list: RefObject<HTMLDivElement | null>,
  publish: (changes: Map<MaterialId, FileStatus>) => void): void {
  useEffect(() => {
    if (!rows) return
    const pending = new Set(rows.filter(file => file.path).map(file => file.id))
    const controller = new AbortController()
    const { signal } = controller
    const scan = async () => {
      let changes = new Map<MaterialId, FileStatus>()
      let last = -Infinity
      while (pending.size) {
        const keys: MaterialId[] = []
        for (const el of list.current?.querySelectorAll<HTMLElement>('[data-viewport=true] [data-material]') ?? []) {
          const key = el.dataset.material as MaterialId
          if (pending.delete(key)) keys.push(key)
          if (keys.length === checkBatch) break
        }
        // An offscreen file on a slow volume must not hold up a visible batch.
        const visible = keys.length > 0
        if (!visible) {
          for (const key of pending) {
            pending.delete(key)
            keys.push(key)
            if (keys.length === checkBatch) break
          }
        }
        const result = await inspectBatch(keys, signal).catch((): Record<string, FileStatus> => ({}))
        if (signal.aborted) return
        for (const key of keys) changes.set(key, result[key] ?? { state: 'error' })
        if (visible || !pending.size || performance.now() - last >= 150) {
          publish(changes)
          changes = new Map()
          last = performance.now()
        }
      }
    }
    void scan()
    return () => { controller.abort() }
  }, [rows, list, publish])
}
