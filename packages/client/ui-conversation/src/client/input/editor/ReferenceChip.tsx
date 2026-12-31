/**
 * Visual body of one inline reference chip: the DecoratorNode's React
 * face. Identity, invalidation, and lifecycle live on the
 * ReferenceChipNode; this component renders whatever the node carries.
 */
import clsx from 'clsx'
import { createContext, useContext, type ReactNode } from 'react'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import { createCommand, type LexicalEditor, type NodeKey } from 'lexical'
import { IconCloseOutlineRegular, ReferenceIconRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ReferenceIconKind } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './ReferenceChip.module.css'
import referenceCss from './composer-editor.module.css'

/** Current editability and localized removal action for mounted editor portals. */
export const SkillRemovalLabel = createContext<string | undefined>(undefined)

/** Remove one reference without replacing its surrounding text. */
export const REMOVE_REFERENCE_COMMAND = createCommand<NodeKey>('REMOVE_REFERENCE_COMMAND')

/** Display inputs of one chip (the node's cached owner projections). */
export interface ReferenceChipData {
  readonly source: string
  readonly reference: string
  readonly label: string
  /** Domain glyph; absent renders the trigger marker instead of an icon. */
  readonly appearance?: ReferenceIconKind | 'skill' | undefined
  /** The mounted editor and node identity for removable references. */
  readonly editor?: LexicalEditor
  readonly nodeKey?: NodeKey
  /** Owner-resolution failure styling bit. */
  readonly invalid: boolean
}

/** The composer supplies its Session's icon renderer when mounting the portal. */
export interface ReferenceChipProps extends ReferenceChipData {
  readonly renderSlot: PropsRenderSlots<'conversation.input.reference.icon'>['renderSlot']
}

/**
 * Render one inline reference chip.
 * @param props - label, optional domain glyph, and the invalid bit.
 * @returns the chip body (icon + truncating label).
 */
export function ReferenceChip({
  source, reference, label, appearance, invalid, editor, nodeKey, renderSlot,
}: ReferenceChipProps): ReactNode {
  const remove = useContext(SkillRemovalLabel)
  if (appearance === 'skill') {
    return (
      <span className={clsx(css.chip, css.skill, invalid && css.invalid)}>
        <span className={css.label}>{label}</span>
        {remove !== undefined && editor !== undefined && nodeKey !== undefined && (
          <button type="button" className={css.remove} aria-label={`${remove} ${label}`} title={remove}
            onMouseDown={(event) => { event.preventDefault() }}
            onClick={(event) => {
              event.stopPropagation()
              editor.dispatchCommand(REMOVE_REFERENCE_COMMAND, nodeKey)
            }}>
            <IconCloseOutlineRegular size={12} />
          </button>
        )}
      </span>
    )
  }
  const fallback = appearance === undefined
    ? <span className={css.marker} aria-hidden>@</span>
    : <ReferenceIconRegular kind={appearance} size={14} className={css.icon} />
  return (
    <span className={clsx(referenceCss.reference, css.chip, (appearance === 'file' || appearance === 'browser-tab') && !invalid && referenceCss.openable, invalid && css.invalid)} title={label}>
      {invalid ? fallback : renderSlot('conversation.input.reference.icon',
        { reference, size: 14, className: css.icon }, { entryKey: source, fallback })}
      <span className={css.label}>{label}</span>
    </span>
  )
}
