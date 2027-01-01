/** Secondary memory views use the same content pane and return path as Skills. */
import { useCallback, useState, type ChangeEvent, type SubmitEvent, type MouseEvent } from 'react'
import { Button, Input, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MemoryRow, MemoryView } from '../memory-schema.ts'
import type { Translate } from './index.ts'

/** Visible facts share a category across the editor, filters and fallback summary. */
export const categories = ['preference', 'profile', 'project', 'decision', 'fact'] as const

interface Props {
  data: MemoryView
  t: Translate
  busy: boolean
}

function projectChoices(data: MemoryView) {
  return [...new Set([...data.projects, ...data.rows.map(row => row.project)])].filter(Boolean)
    .map(path => <option key={path} value={path}>{path}</option>)
}

function source(row: MemoryRow, data: MemoryView, t: Translate) {
  if (!row.source) return t('memoryManual')
  return data.titles?.[row.source.split('/').at(0) ?? ''] || t('memoryChat')
}

/** Browse records without losing filters or scroll when opening an editor.
 * @param props - settings state and host-backed row operations.
 * @returns searchable account catalog.
 */
export function MemoryList({ data, busy, t, select }: Props & {
  select: (op: string, row: MemoryRow) => void
}) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [scope, setScope] = useState('*')
  const [menu, setMenu] = useState('')
  const [detail, setDetail] = useState('')
  const changeQuery = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setQuery(event.target.value) }, [])
  const changeCategory = useCallback((event: ChangeEvent<HTMLSelectElement>): void => { setCategory(event.target.value) }, [])
  const changeScope = useCallback((event: ChangeEvent<HTMLSelectElement>): void => { setScope(event.target.value) }, [])
  const closeMenu = useCallback((): void => { setMenu('') }, [])
  const toggleMenu = useCallback((id: string): void => { setMenu(current => current === id ? '' : id) }, [])
  const selectMenu = useCallback((id: string, row: MemoryRow): void => {
    setMenu('')
    if (id === 'source') setDetail(current => current === row.id ? '' : row.id)
    else select(id, row)
  }, [select])
  const rows = data.rows.filter(row => (!category || row.category === category) && (scope === '*' || row.project === scope)
    && [row.content, row.topic, row.project, source(row, data, t)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    <div className="dpc-memoryLine">
      <Input className="dpc-toolbarSearch" type="search" placeholder={t('memorySearch')} aria-label={t('memorySearch')}
        value={query} onChange={changeQuery} />
      <select className="dpc-toolbarSelect" value={category} aria-label={t('memoryCategory')} onChange={changeCategory}>
        <option value="">{t('memoryAll')}</option>
        {categories.map(key => <option key={key} value={key}>{t('mem_' + key)}</option>)}
      </select>
      <select className="dpc-toolbarSelect" value={scope} aria-label={t('memoryScope')} onChange={changeScope}>
        <option value="*">{t('memoryAnyScope')}</option>
        <option value="">{t('memoryGlobal')}</option>{projectChoices(data)}
      </select>
    </div>
    <div className="dpc-scroll">
      {!rows.length && <p className="dpc-empty">{t(data.rows.length ? 'memoryNoMatches' : 'memoryEmpty')}</p>}
      <ul className="dpc-rows">{rows.map(row => <MemoryListRow
        key={row.id} row={row} data={data} busy={busy} t={t} menuOpen={menu === row.id} detailOpen={detail === row.id}
        closeMenu={closeMenu} toggleMenu={toggleMenu} selectMenu={selectMenu} />)}</ul>
    </div>
  </>
}

/** Keep row-specific menu callbacks stable without changing shared menu or detail selection. */
function MemoryListRow({ row, data, busy, t, menuOpen, detailOpen, closeMenu, toggleMenu, selectMenu }: Props & {
  row: MemoryRow
  menuOpen: boolean
  detailOpen: boolean
  closeMenu: () => void
  toggleMenu: (id: string) => void
  selectMenu: (id: string, row: MemoryRow) => void
}) {
  const onToggle = useCallback((): void => { toggleMenu(row.id) }, [toggleMenu, row.id])
  const onSelect = useCallback((id: string): void => { selectMenu(id, row) }, [selectMenu, row])
  return <li className="dpc-card" key={row.id}>
    <div className="dpc-memoryLine">
      <div className="dpc-memoryMeta">
        <p className="dpc-memoryText">{row.content}</p>
        <span className="dpc-intro">{row.pinned && t('memoryPinned') + ' · '}{t('mem_' + row.category)} · {row.project || t('memoryGlobal')}</span>
      </div>
      <Menu portal align="end" autoFocus open={menuOpen} onClose={closeMenu}
        anchor={<Button variant="ghost" size="sm" disabled={busy} aria-label={t('more') + ' ' + row.content}
          aria-expanded={menuOpen} onClick={onToggle}>⋯</Button>}
        items={[
          { id: 'update', label: t('mem_update'), disabled: !data.enabled },
          { id: 'pin', label: t(row.pinned ? 'memoryUnpin' : 'memoryPinAction'), disabled: !data.enabled },
          { id: 'source', label: t('memorySource') },
          { id: 'forget', label: t('mem_forget'), danger: true },
        ]} onSelect={onSelect} />
    </div>
    {detailOpen && <p className="dpc-intro">{source(row, data, t)} · {new Date(row.updated).toLocaleString()}</p>}
  </li>
}

/** Render paragraphs and editable originals for exactly one selected scope.
 * @param props - account view, scope selection and correction callbacks.
 * @returns summary and review controls.
 */
export function MemorySummary({ data, busy, t, project, change, edit, prompt, setPrompt, propose }: Props & {
  project: string
  change: (project: string) => void
  edit: (item: MemoryRow) => void
  prompt: string
  setPrompt: (value: string) => void
  propose: () => void
}) {
  const changeProject = useCallback((event: ChangeEvent<HTMLSelectElement>): void => { change(event.target.value) }, [change])
  const changePrompt = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setPrompt(event.target.value) }, [setPrompt])
  const submitCorrection = useCallback((event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault()
    propose()
  }, [propose])
  const editOriginal = useCallback((event: MouseEvent<HTMLButtonElement>): void => {
    const row = data.rows.find(item => item.id === event.currentTarget.dataset.memoryId)
    if (row) edit(row)
  }, [data.rows, edit])
  const current = data.summaries.find(item => item.project === project)
  const rows = data.rows.filter(row => row.project === project)
  let summaryStatus = t('memoryRaw')
  if (busy) summaryStatus = t('memoryGenerating')
  else if (current) summaryStatus = t('memoryUpdated') + ' ' + new Date(current.updated).toLocaleString()
  const groups = current?.sections ?? categories.map(category => ({
    category, text: '', sources: rows.filter(row => row.category === category),
  })).filter(item => item.sources.length)
  return <>
    <div className="dpc-memoryLine">
      <select className="dpc-toolbarSelect" value={project} disabled={busy} aria-label={t('memoryScope')} onChange={changeProject}>
        <option value="">{t('memoryGlobal')}</option>{projectChoices(data)}
      </select>
      <span className="dpc-intro" role="status">{summaryStatus}</span>
    </div>
    <div className="dpc-scroll" key={project}>
      {!rows.length && <p className="dpc-empty">{t('memoryAllProjects')}</p>}
      {current && <p className="dpc-intro">{t('memoryScopeHint')}</p>}
      {groups.map((group) => {
        const originals = group.sources.map(ref => rows.find(row => row.id === ref.id && ref.revision === row.revision))
          .filter((row): row is MemoryRow => !!row)
        const facts = originals.map(item => <div className="dpc-memoryLine dpc-original" key={item.id}>
          <div className="dpc-memoryMeta">
            <p className="dpc-memoryText">{item.content}</p>
            <span className="dpc-intro">{source(item, data, t)} · {new Date(item.updated).toLocaleString()}</span>
          </div>
          {data.enabled && <Button size="sm" variant="ghost" disabled={busy} data-memory-id={item.id} onClick={editOriginal}>{t('memoryFix')}</Button>}
        </div>)
        return <section key={group.category} className="dpc-memGroup">
          <h3>{t('mem_' + group.category)}</h3>
          {group.text ? <><p className="dpc-memoryText">{group.text}</p>
            <details><summary>{t('source')} · {facts.length}</summary>{facts}</details></> : facts}
        </section>
      })}
    </div>
    {data.enabled && rows.length > 0 && <form className="dpc-memoryLine" onSubmit={submitCorrection}>
      <Input className="dpc-memoryMeta" disabled={busy} maxLength={500} value={prompt} onChange={changePrompt}
        aria-label={t('memoryPrompt')} placeholder={t('memoryPrompt')} />
      <Button type="submit" variant="primary" disabled={busy || !prompt.trim()}>{t('memorySuggest')}</Button>
    </form>}
  </>
}
