/** Selection and archive behavior without network or a document renderer. */
import { expect, it } from 'vitest'
import { archiveName, compare, exportFiles, relativeTime, orders, toggle } from '../src/client/operations.ts'
import { add } from '../src/client/requests.ts'
import type { Material, MaterialId } from '../src/protocol.ts'

const a = 'a' as MaterialId
const b = 'b' as MaterialId
const c = 'c' as MaterialId
const d = 'd' as MaterialId
const file: Material = {
  name: 'report10.csv', bytes: 42, id: a, time: 20, firstTime: 10, aliases: [], firstSource: 'manual',
  media: '', mode: 'reference', favorite: false, independent: false, origins: [],
}

it('keeps a prior selection while adding a backward range in display order', () => {
  const ids = [a, b, c, d]
  expect(toggle([d, c], ids, a, c)).toEqual([d, c, a, b])
  expect(toggle([a, b], ids, b)).toEqual([a])
  expect(toggle([a], [b, c], c, a)).toEqual([a, c])
})

it('sorts natural names, actual usage and known modification times independently', () => {
  const other: Material = { ...file, id: b, name: 'report2.csv', time: 15, firstTime: 12, bytes: 12, status: { state: 'ready', modified: 5 } }
  expect(orders.map(order => [file, other].sort((l, r) => compare(order, l, r))[0]?.id)).toEqual([a, b, b, b, a])
})

it('exports flat unique filenames even on case-insensitive filesystems', () => {
  const names = new Set<string>()
  expect(['report.csv', 'REPORT.csv', 'report (2).csv', 'report.csv', 'CON', '../dir/report', '..'].map(s => archiveName(s, names)))
    .toEqual(['report.csv', 'REPORT (2).csv', 'report (2) (2).csv', 'report (3).csv', '_CON', '.._dir_report', '_'])
})

it('rejects an oversized selection before requesting file contents', async () => {
  await expect(exportFiles([file, { ...file, id: b }], 83, new AbortController().signal)).rejects.toThrow(RangeError)
})

it('uses calendar days across midnight and includes the year for older dates', () => {
  const now = new Date(2026, 11, 17, 14, 30).getTime()
  const label = (time: number) => relativeTime(time, now, 'zh-CN', '刚刚')
  expect(label(now + 5)).toBe('刚刚')
  expect(label(now - 15 * 60000)).toMatch(/15.*分钟/)
  expect(label(now - 3 * 3600000)).toMatch(/3.*小时/)
  expect(label(new Date(2026, 11, 16, 23).getTime())).toBe('昨天')
  expect(label(new Date(2026, 11, 14).getTime())).toMatch(/3.*天/)
  expect(label(new Date(2026, 10, 14).getTime())).not.toContain('2026')
  expect(label(new Date(2025, 10, 14).getTime())).toContain('2025')
})

it('returns the sole successful file unchanged after resolving a partial download', async () => {
  const saved = new File(['report'], file.name)
  const signal = new AbortController().signal
  expect(await exportFiles([file], 100, signal, new Map([[a, saved]]))).toBe(saved)
})

it('requires an attested native file for reference creation or relinking', async () => {
  const selected = new File(['report'], file.name)
  await expect(add(selected, false))
    .rejects.toMatchObject({ name: 'MaterialError', code: 'MATERIAL_GRANT_UNAVAILABLE', message: 'Native file selection required' })
  await expect(add(selected, true, a))
    .rejects.toMatchObject({
      name: 'MaterialError', code: 'MATERIAL_RELINK_REQUIRES_NATIVE_FILE', message: 'Cannot relink without a native file',
    })
})
