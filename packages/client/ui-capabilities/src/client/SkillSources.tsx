/** Product and per-tool source preferences, saved independently of skill contents. */
import { useCallback, useState } from 'react'
import type { MouseEvent, ReactElement } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Translate } from './index.ts'
import type { SkillsInjected } from './SkillsTab.tsx'

export interface SourceOption {
  id: string
  label?: string
  value: boolean | string[]
  locked?: boolean
  items?: string[]
}

/**
 * @param props Settings transport and catalog refresh handlers.
 * @returns A secondary page with local switches and per-directory external selection.
 */
export function SkillSources({ t, injected, initialRows, back, changed }: {
  initialRows: SourceOption[]
  t: Translate
  injected: SkillsInjected
  back: () => void
  changed: () => void
}): ReactElement {
  const [rows, setRows] = useState(initialRows)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState('')
  const [query, setQuery] = useState('')
  const save = async (id: string, value: SourceOption['value']) => {
    if (!injected.saveSource || pending) return
    setPending(true)
    setError('')
    try {
      const result = await injected.saveSource(id, value)
      setRows(result.sources)
      changed()
    } catch (err) { setError(String(err)) }
    finally { setPending(false) }
  }
  const expand = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const id = event.currentTarget.value
    setExpanded(current => current === id ? '' : id)
    setQuery('')
  }, [])
  const external = rows.filter(row => row.items)
  const render = (row: SourceOption) => {
    const name = row.label || t('origin-' + row.id)
    const items = row.items ?? []
    let selected: string[]
    if (row.value === true) selected = items
    else if (row.value === false) selected = []
    else selected = row.value
    const on = row.value === true || selected.length > 0
    const opened = expanded === row.id
    let hint = t('originHint-' + row.id)
    if (row.items) {
      const selectionLabel = row.value === true ? t('allFromSource') : t('selectedFolders') + ' ' + String(selected.length)
      hint = selectionLabel + ' · ' + t('foundFolders') + ' ' + String(items.length)
    }
    return <div key={row.id} className="dpc-origin">
      <div className="dpc-cardRow">
        <div className="dpc-originName">
          <strong>{name}</strong>
          <div className="dpc-formatHint">{hint}</div>
        </div>
        {row.items && items.length > 0 && !row.locked && <Button variant="ghost" size="sm" aria-expanded={opened}
          value={row.id} onClick={expand}>{t(opened ? 'collapseSource' : 'pickSkills')}</Button>}
        {row.locked && <span className="dpc-tag">{t('sourceLocked')}</span>}
        <button type="button" role="switch" className="dpc-switch" aria-label={name} aria-checked={on}
          disabled={pending || row.locked} onClick={() => void save(row.id, !on)}><span className="dpc-switchKnob" /></button>
      </div>
      {opened && <div className="dpc-originPicker">
        <input type="search" className="dpc-toolbarSearch" placeholder={t('folderSearch')} aria-label={t('folderSearch')}
          value={query} onChange={(event) => { setQuery(event.target.value) }} />
        <div className="dpc-formatHint">{t('pickHint')}</div>
        <div className="dpc-originList">
          {items.filter(key => key.toLowerCase().includes(query.toLowerCase())).map(key =>
            <label key={key}><input type="checkbox" checked={selected.includes(key)} disabled={pending}
              onChange={event => void save(row.id, event.target.checked
                ? [...selected, key] : selected.filter(item => item !== key))} />{key}</label>)}
        </div>
      </div>}
    </div>
  }
  return <div className="dpc-pane dpc-sources">
    <div className="dpc-head">
      <Button size="sm" variant="ghost" autoFocus disabled={pending} onClick={back}>← {t('back')}</Button>
      <h3>{t('manageSources')}</h3>
    </div>
    {error && <div className="dpc-formError" role="alert">{t('failed')} · {error}</div>}
    <div className="dpc-scroll" aria-busy={pending}>
      <div>{rows.filter(row => !row.items).map(render)}</div>
      <div>
        <h3 className="dpc-originGroup">{t('foreignSources')}</h3>
        <p className="dpc-formatHint">{t('foreignHint')}</p>
        {external.map(render)}
        {!external.length && !pending && !error && <p className="dpc-intro">{t('noSources')}</p>}
      </div>
      <p className="dpc-formatHint">{t('productOriginHint')}</p>
    </div>
  </div>
}
