// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { apply as hostApply } from '../src/index.ts'
import { apply, inject } from '../src/client/index.ts'
import { HomePrompts } from '../src/client/HomePrompts.tsx'
import { dictionaries } from '../src/client/locales.ts'

afterEach(cleanup)

it('registers and disposes the frame and its locale with the plugin', async () => {
  expect(hostApply).not.toThrow()
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const dispose = vi.fn()
  ctx.provide('locale', { register: () => dispose })
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: { 'conversation.composer.frame': { kind: 'hoc', scope: 'session-maybe' } },
  } as never, () => null)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  expect(slots.entries('conversation.composer.frame')).toHaveLength(1)
  await fiber.dispose()
  expect(slots.entries('conversation.composer.frame')).toHaveLength(0)
  expect(dispose).toHaveBeenCalledOnce()
})

function mount(draft = '') {
  const translations: Partial<Record<string, string>> = dictionaries.zh
  const insertText = vi.fn(() => true)
  const props: ComponentProps<typeof HomePrompts> = {
    hero: true, disabled: false, sessionId: undefined,
    children: <textarea />,
    t: key => translations[key] ?? key,
    useInput: select => select({ draft, draftRev: 1, phase: 'plain', occurrences: [], attachmentIds: [], queue: [] }),
    inputActions: {
      insertText, setDraft: vi.fn(), captureInsertion: vi.fn(), insertQuote: vi.fn(),
      addAttachments: vi.fn(), removeAttachment: vi.fn(), pruneAttachments: vi.fn(),
      persistDraft: vi.fn(), submit: vi.fn(),
    },
  }
  const view = render(<HomePrompts {...props} />)
  const frame = view.getByRole('textbox').parentElement!
  return { view, props, insertText, preview: () => frame.style.getPropertyValue('--dsh-composer-preview') }
}

it('restores the same four mixed examples when the selected category is cleared', () => {
  const { view, props } = mount()
  const categories = within(view.getByRole('group', { name: '任务场景' }))
  const examples = within(view.getByRole('group', { name: '快捷示例' }))
  const titles = () => examples.getAllByRole('button').map(item => item.textContent)
  const mixed = titles()
  expect(new Set(mixed).size).toBe(4)
  expect(categories.queryByRole('button', { pressed: true })).toBeNull()
  const documents = categories.getByText('创建文档')
  fireEvent.click(documents)
  const documentsOnly = titles()
  expect(mixed.filter(title => documentsOnly.includes(title)).length).toBeLessThanOrEqual(1)
  fireEvent.click(documents)
  expect(categories.queryByRole('button', { pressed: true })).toBeNull()
  expect(titles()).toEqual(mixed)
  fireEvent.click(documents)
  const sessionId = 'another' as typeof props.sessionId
  view.rerender(<HomePrompts {...props} sessionId={sessionId} />)
  expect(categories.queryByRole('button', { pressed: true })).toBeNull()
})

it('filters four examples per category and only commits an activated template', () => {
  const { view, insertText, preview } = mount()
  const categories = within(view.getByRole('group', { name: '任务场景' }))
  const examples = within(view.getByRole('group', { name: '快捷示例' }))
  expect(categories.getAllByRole('button')).toHaveLength(6)
  for (const button of categories.getAllByRole('button')) {
    fireEvent.click(button)
    expect(categories.getByRole('button', { pressed: true })).toBe(button)
    expect(examples.getAllByRole('button')).toHaveLength(4)
  }
  fireEvent.click(categories.getByText('分析数据'))
  const item = examples.getByText('对比本月和上月的销售额')
  fireEvent.pointerEnter(item)
  expect(preview()).toContain('统计口径')
  fireEvent.pointerLeave(item)
  expect(preview()).toBe('')
  const focusVisible = vi.spyOn(item, 'matches').mockReturnValue(true)
  act(() => { item.focus() })
  focusVisible.mockRestore()
  expect(preview()).toContain('统计口径')
  fireEvent.keyDown(item, { key: 'Escape' })
  expect(preview()).toBe('')
  expect(insertText).not.toHaveBeenCalled()
  fireEvent.click(item)
  expect(insertText).toHaveBeenCalledWith(dictionaries.zh['sales.prompt'], { draftRev: 1, replaceWith: [
    { ref: '/office', source: 'skill', label: 'Office 办公', appearance: 'skill', clipboardText: '/office' },
    { ref: '/zj-data-analysis', source: 'skill', label: '数据分析', appearance: 'skill', clipboardText: '/zj-data-analysis' },
  ] })
})

it('opens suggestions over a restored draft and dismisses them on the next edit', () => {
  const { view, props, insertText, preview } = mount('/office 请保留说明')
  expect(view.queryByRole('group', { name: '快捷示例' })).toBeNull()
  const slides = view.getByText('制作 PPT')
  expect(slides.hasAttribute('disabled')).toBe(false)
  fireEvent.click(slides)
  const item = view.getByRole('button', { name: '制作项目进展汇报' })
  fireEvent.pointerEnter(item)
  expect(preview()).toContain('项目资料')
  fireEvent.click(slides)
  expect(preview()).toBe('')
  expect(slides.getAttribute('aria-pressed')).toBe('false')
  expect(view.getByRole('group', { name: '快捷示例' })).toBeDefined()
  view.rerender(<HomePrompts {...props} useInput={select => props.useInput(input =>
    select({ ...input, draft: 'changed', draftRev: 2 }))} />)
  expect(view.queryByRole('group', { name: '快捷示例' })).toBeNull()
  expect(insertText).not.toHaveBeenCalled()
  fireEvent.click(view.getByText('创建文档'))
  fireEvent.click(view.getByRole('button', { name: '整理会议纪要和待办' }))
  expect(insertText).toHaveBeenCalledWith(dictionaries.zh['minutes.prompt'], { draftRev: 2, replaceWith: [] })
  expect(view.queryByRole('group', { name: '快捷示例' })).toBeNull()
})

it('fills an empty draft and keeps the editor when the home closes', () => {
  const { view, props, insertText, preview } = mount()
  const editor = view.getByRole('textbox')
  fireEvent.click(view.getByText('创建文档'))
  const item = view.getByText('整理会议纪要和待办')
  fireEvent.pointerEnter(item)
  expect(preview()).toContain('会议记录')
  fireEvent.click(item)
  expect(insertText).toHaveBeenCalledWith(dictionaries.zh['minutes.prompt'], { draftRev: 1, replaceWith: [] })
  expect(preview()).toBe('')
  view.rerender(<HomePrompts {...props} disabled />)
  expect(item.hasAttribute('disabled')).toBe(true)
  fireEvent.pointerEnter(item)
  expect(preview()).toBe('')
  view.rerender(<HomePrompts {...props} hero={false} />)
  expect(view.queryByRole('group')).toBeNull()
  expect(view.getByRole('textbox')).toBe(editor)
  view.rerender(<HomePrompts {...props} inputActions={undefined} />)
  expect(view.queryByRole('group')).toBeNull()
})


it('keeps touch and non-focus-visible interactions from showing a preview and preserves examples after a rejected draft insertion', () => {
  const { view, insertText, preview } = mount()
  fireEvent.click(view.getByText('创建文档'))
  const item = view.getByText('整理会议纪要和待办')
  fireEvent.pointerEnter(item, { pointerType: 'touch' })
  expect(preview()).toBe('')
  const focusVisible = vi.spyOn(item, 'matches').mockReturnValue(false)
  fireEvent.focus(item)
  focusVisible.mockRestore()
  expect(preview()).toBe('')
  fireEvent.pointerEnter(item, { pointerType: 'mouse' })
  expect(preview()).toContain('会议记录')
  fireEvent.keyDown(item, { key: 'Tab' })
  expect(preview()).toContain('会议记录')
  insertText.mockReturnValueOnce(false)
  fireEvent.click(item)
  expect(insertText).toHaveBeenCalledOnce()
  expect(preview()).toBe('')
  expect(view.getByRole('group', { name: '快捷示例' })).toBeTruthy()
})
