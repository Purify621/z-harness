/** Late input insertions preserve references, subsequent edits, and undo ownership. */
import { Context } from '@deepseek-ai/cordis'
import { UNDO_COMMAND } from 'lexical'
import { expect, it, vi } from 'vitest'
import { SessionInputShell } from '../src/client/input/facade.ts'

function shell(): SessionInputShell {
  return new SessionInputShell({ actx: new Context(), defaultSink: vi.fn(), commandAttachments: {
    serialize: async () => [], release: () => {}, unsupportedNotice: () => '',
  } })
}

it('inserts text beside an existing reference and undoes only that insertion', async () => {
  const input = shell()
  try {
    input.setDraft('@ref')
    input.insertReference({ source: 'file', ref: 'src/main.ts', label: 'main.ts', clipboardText: '@[main.ts](src/main.ts)' },
      { start: 0, end: 4, draftRev: input.state.getSnapshot().draftRev })
    const original = input.state.getSnapshot()
    expect(input.actions.insertText(' check types', input.actions.captureInsertion())).toBe(true)
    expect(input.state.getSnapshot().draft).toContain('check types')
    expect(input.state.getSnapshot().occurrences).toEqual(original.occurrences)
    input.editor.dispatchCommand(UNDO_COMMAND, undefined)
    await vi.waitFor(() => { expect(input.state.getSnapshot().draft).toBe(original.draft) })
  } finally { input.dispose() }
})

it('appends at the document end without flattening references and undoes the append alone', async () => {
  const input = shell()
  try {
    input.setDraft('@ref notes')
    input.insertReference({ source: 'file', ref: 'a.ts', label: 'a.ts', clipboardText: '@[a.ts](a.ts)' },
      { start: 0, end: 4, draftRev: input.state.getSnapshot().draftRev })
    const before = input.state.getSnapshot()
    expect(input.actions.insertText('\nexample', 'end')).toBe(true)
    expect(input.state.getSnapshot().draft).toBe(before.draft + '\nexample')
    expect(input.state.getSnapshot().occurrences).toEqual(before.occurrences)
    input.editor.dispatchCommand(UNDO_COMMAND, undefined)
    await vi.waitFor(() => { expect(input.state.getSnapshot().draft).toBe(before.draft) })
  } finally { input.dispose() }
})

it('undoes the first example and all of its references in one edit', async () => {
  const input = shell()
  try {
    const reference = { source: 'skill', ref: '/office', label: 'Office', clipboardText: '/office', appearance: 'skill' } as const
    expect(input.actions.insertText('Create slides', { appendWith: [reference] })).toBe(true)
    expect(input.state.getSnapshot().draft).toBe('/office Create slides')
    expect(input.state.getSnapshot().occurrences[0]).toMatchObject(reference)
    input.editor.dispatchCommand(UNDO_COMMAND, undefined)
    await vi.waitFor(() => { expect(input.state.getSnapshot().draft).toBe('') })
    expect(input.state.getSnapshot().occurrences).toEqual([])
  } finally { input.dispose() }
})

it('replaces text and skill chips together only at the displayed draft revision', async () => {
  const input = shell()
  try {
    const reference = { source: 'skill', ref: '/office', label: 'Office', clipboardText: '/office', appearance: 'skill' } as const
    input.setDraft('original')
    const draftRev = input.state.getSnapshot().draftRev
    expect(input.actions.insertText('slides', { replaceWith: [reference], draftRev })).toBe(true)
    const slides = input.state.getSnapshot()
    expect(slides.draft).toBe('/office slides')
    expect(input.actions.insertText('stale', { replaceWith: [], draftRev })).toBe(false)
    expect(input.state.getSnapshot().draft).toBe(slides.draft)
    expect(input.actions.insertText('notes', { replaceWith: [], draftRev: slides.draftRev })).toBe(true)
    expect(input.state.getSnapshot()).toMatchObject({ draft: 'notes', occurrences: [] })
    input.editor.dispatchCommand(UNDO_COMMAND, undefined)
    await vi.waitFor(() => { expect(input.state.getSnapshot().draft).toBe(slides.draft) })
    expect(input.state.getSnapshot().occurrences).toEqual(slides.occurrences)
  } finally { input.dispose() }
})

it('refuses results captured before a user edit or after editor disposal', () => {
  const input = shell()
  input.setDraft('before')
  const span = input.actions.captureInsertion()
  input.setDraft('my newer text')
  expect(input.actions.insertText('late voice', span)).toBe(false)
  expect(input.state.getSnapshot().draft).toBe('my newer text')
  const latest = input.actions.captureInsertion()
  input.dispose()
  expect(input.actions.insertText('late voice', latest)).toBe(false)
})
