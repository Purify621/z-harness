/** The input bar occupies the same child position through all conversation phases. */
import { useState, type CSSProperties, type ReactNode } from 'react'
import type { ReferenceInsert } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './HomePrompts.module.css'

const categories = {
  documents: ['minutes', 'weekly', 'email', 'manual'],
  data: ['sales', 'quality', 'orders', 'stock'],
  slides: ['progress', 'training', 'customer', 'shorten'],
  technical: ['compare', 'parameters', 'tender', 'clarify'],
  coding: ['project', 'debug', 'review', 'tests'],
  research: ['industry', 'products', 'sources', 'policy'],
} as const

type Category = keyof typeof categories
type Example = typeof categories[Category][number]
const categoryIds = Object.keys(categories) as Category[]
const skills: Partial<Record<Example, readonly ('office' | 'zj-ppt' | 'zj-data-analysis')[]>> = {
  progress: ['office', 'zj-ppt'],
  training: ['office', 'zj-ppt'],
  customer: ['office', 'zj-ppt'],
  shorten: ['office', 'zj-ppt'],
  sales: ['office', 'zj-data-analysis'],
  quality: ['zj-data-analysis'],
  orders: ['zj-data-analysis'],
  stock: ['zj-data-analysis'],
}
type Props = Pick<PropsRuntime<'conversation.composer.frame'>, 'hero' | 'disabled' | 'sessionId' | 'inputActions' | 'useInput'>
  & PropsLocale<'home-prompts'> & { children: ReactNode }

function sample<T>(items: readonly T[], count: number): T[] {
  return items.map(item => ({ item, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .slice(0, count)
    .map(entry => entry.item)
}

interface Suggestions {
  readonly sessionId: Props['sessionId']
  readonly mixed: readonly Example[]
  readonly category: Category | null
  readonly openedAt?: number
}

function newSuggestions(sessionId: Props['sessionId']): Suggestions {
  const mixed = sample(categoryIds, 4).flatMap(id => sample<Example>(categories[id], 1))
  return { sessionId, mixed, category: null }
}

interface Preview {
  readonly example: Example
  readonly revision: number
}

/**
 * Preview an example without changing the editor. Only explicit activation writes a draft.
 * @param props - Resident composer, session input actions and translated template keys.
 * @returns The composer with optional home controls.
 */
export function HomePrompts({ hero, disabled, sessionId, inputActions, useInput, children, t }: Props) {
  const [suggestions, setSuggestions] = useState(() => newSuggestions(sessionId))
  const [preview, setPreview] = useState<Preview | null>(null)
  const revision = useInput(input => hero ? input.draftRev : undefined)
  const empty = useInput(input => hero && input.draft === '')
  if (suggestions.sessionId !== sessionId) {
    setSuggestions(newSuggestions(sessionId))
    setPreview(null)
  }
  const { category, mixed } = suggestions
  const visible = hero && inputActions !== undefined
  const canChoose = visible && !disabled && revision !== undefined
  const expanded = revision !== undefined && (empty || suggestions.openedAt === revision)
  const active = canChoose && expanded && preview !== null && preview.revision === revision
  const style = active ? {
    '--dsh-composer-preview': JSON.stringify(t(`${preview.example}.prompt`)),
    '--dsh-composer-draft-opacity': 0,
  } as CSSProperties : undefined

  function show(example: Example) {
    if (canChoose && expanded) setPreview({ example, revision })
  }

  function clear() {
    setPreview(null)
  }

  return (
    <div className={css.frame} data-guided={visible || undefined} style={style}
      onKeyDown={(event) => { if (event.key === 'Escape') clear() }}>
      {visible && (
        <div className={css.categories} role="group" aria-label={t('categories')}>
          {categoryIds.map(id => (
            <button key={id} type="button" className={css.category} aria-pressed={category === id} disabled={!canChoose}
              onClick={() => {
                clear()
                if (canChoose) setSuggestions({ sessionId, mixed, category: category === id ? null : id, openedAt: revision })
              }}>
              {t(id)}
            </button>
          ))}
        </div>
      )}
      {children}
      {visible && (
        <div className={css.examples} role="group" aria-label={t('examples')} inert={!expanded} aria-hidden={!expanded}>
          {(category === null ? mixed : categories[category]).map(id => (
            <button key={id} type="button" className={css.example} disabled={!canChoose || !expanded}
              aria-description={t(`${id}.prompt`)}
              onPointerEnter={(event) => { if (event.pointerType !== 'touch') show(id) }}
              onPointerLeave={clear}
              onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) show(id) }}
              onBlur={clear}
              onClick={() => {
                if (!canChoose || !expanded) return
                clear()
                const prompt = t(`${id}.prompt`)
                const replaceWith = (skills[id] ?? []).map((name): ReferenceInsert => {
                  const ref = `/${name}`
                  return { source: 'skill', ref, clipboardText: ref, label: t(name), appearance: 'skill' }
                })
                if (inputActions.insertText(prompt, { replaceWith, draftRev: revision })) {
                  setSuggestions({ sessionId, mixed, category })
                }
              }}>
              {t(id)}
              <span aria-hidden="true" className={css.arrow}>↗</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
