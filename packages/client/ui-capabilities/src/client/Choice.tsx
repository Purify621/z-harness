/** Settings selectors use the shell menu for keyboard navigation and placement. */
import { useCallback, useState, type ReactElement } from 'react'
import { IconChevronDownOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'

/**
 * Render one selection with optional counts in the popup.
 * @param props - current value, accessible label and permitted choices.
 * @returns the menu and its trigger.
 */
export function Choice<T extends string>(props: {
  label: string
  value: T
  options: { id: T; label: string; disabled?: boolean; count?: number }[]
  disabled?: boolean
  onChange(value: T): void
}): ReactElement {
  const [open, setOpen] = useState(false)
  const current = props.options.find(item => item.id === props.value)?.label ?? props.label
  const close = useCallback((): void => { setOpen(false) }, [])
  const toggle = useCallback((): void => { setOpen(value => !value) }, [])
  const select = useCallback((id: string): void => {
    setOpen(false)
    const item = props.options.find(option => option.id === id)
    if (item && !item.disabled) props.onChange(item.id)
  }, [props])
  return <Menu portal autoFocus minWidthFromAnchor maxVisibleRows={9} open={open} onClose={close}
    selectedId={props.value}
    items={props.options.map(item => ({
      id: item.id, disabled: item.disabled === true,
      label: <span className="dpc-choiceItem">{item.label}{item.count !== undefined && <small>{item.count}</small>}</span>,
    }))}
    onSelect={select}
    anchor={<button type="button" className="dpc-choice" disabled={props.disabled} title={current}
      aria-label={props.label + ' · ' + current} aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
      <span>{current}</span><IconChevronDownOutlineRegular aria-hidden="true" size={14} />
    </button>} />
}
