/** Account memory settings, with page-local navigation and protected drafts. */
import { useCallback, useEffect, useLayoutEffect, useState, type ChangeEvent, type MouseEvent } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MemoryRow, MemoryView } from '../memory-schema.ts'
import { categories, MemoryList, MemorySummary } from './MemoryPages.tsx'
import { FeedbackToast, useFeedback } from './FeedbackToast.tsx'
import { CSS } from './css.ts'
import type { Translate, CapabilitiesSectionProps } from './index.ts'

type Page = 'home' | 'list' | 'summary' | 'instructions'
type Draft = Pick<MemoryRow, 'content' | 'category' | 'pinned' | 'project' | 'topic'>
type Dialog = { op: 'save' } | { op: 'update' | 'forget'; row: MemoryRow; suggestion?: boolean } | { op: 'clear' }
const empty: Draft = { content: '', category: 'preference', project: '', topic: '', pinned: false }
const styles = CSS + `
.dpc-memoryLine{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px}
.dpc-memoryText{margin:0;font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7}
.dpc-memoryMeta{overflow-wrap:anywhere;flex:1;min-width:110px}
.dpc-memoryLine .dpc-toolbarSearch{min-width:120px}
.dpc-memoryNote{resize:vertical;min-height:105px;padding:10px;font:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:8px}
.dpc-memoryLine .dpc-toolbarSelect{max-width:min(220px,100%)}
.dpc-memRow{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:17px 0;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dpc-memRow>div{min-width:0;overflow-wrap:anywhere}
.dpc-memRow>button{flex:none}
.dpc-memRow h3,.dpc-memGroup h3{font-size:14px;font-weight:500;margin:0 0 4px;line-height:22px}
.dpc-memGroup h3{font-size:16px;margin-bottom:8px}
.dpc-memGroup{padding:8px 0;overflow-wrap:anywhere}
.dpc-memGroup summary{color:var(--dsw-alias-label-tertiary);cursor:pointer;margin-top:6px;font-size:12px}
.dpc-original{padding:9px 0}
.dpc-memFooter{justify-content:flex-end}
.dpc-memDanger{color:var(--dsw-alias-state-error-primary)}
.dpc-memoryPage .dpc-heading{font-weight:500}
.dpc-memoryPage .dpc-label{font-size:13px;gap:8px}
.dpc-memoryPage .dpc-scroll>*{flex-shrink:0}
.dpc-memoryPage .dpc-form{padding:3px;gap:18px}
.dpc-memoryPage .dpc-memoryNote{font-size:14px;line-height:1.6}
`

function fields({ project, category, topic, pinned, content }: Draft): Draft {
  return { project, category, topic, pinned, content }
}

/** Render the memory controls inside Settings.
 * @param props - account operations, localized labels and settings exit guard.
 * @returns memory overview and secondary pages.
 */
export function MemorySection({ t, request, leaveGuard }: {
  t: Translate
  request: (body: object) => Promise<MemoryView>
  leaveGuard?: CapabilitiesSectionProps['leaveGuard']
}) {
  const { feedback, show, clear } = useFeedback()
  const [data, setData] = useState<MemoryView>()
  const [page, setPage] = useState<Page>('home')
  const [project, setProject] = useState('')
  const [prompt, setPrompt] = useState('')
  const [guide, setGuide] = useState<MemoryView['instructions']>()
  const [draft, setDraft] = useState<Draft>(empty)
  const [dialog, setDialog] = useState<Dialog>()
  const [discard, setDiscard] = useState<{ proceed(): void }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    let active = true
    void request({ op: 'list' }).then((value) => {
      if (active) setData(value)
    }, () => {
      if (active) setError('memoryUnavailable')
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [request])

  const editing = dialog?.op === 'save' || dialog?.op === 'update'
  const initial = dialog?.op === 'update' ? dialog.row : empty
  const dirty = editing && JSON.stringify(fields(initial)) !== JSON.stringify(fields(draft))
  const changed = page === 'instructions' && guide && (!data || guide.about !== data.instructions.about || guide.replies !== data.instructions.replies)
  const unsaved = Boolean(changed || dirty || prompt.trim())
  useLayoutEffect(() => {
    if (!leaveGuard || !unsaved) return
    const guard = (proceed: () => void) => { if (!busy) setDiscard({ proceed }) }
    leaveGuard.current = guard
    return () => { if (leaveGuard.current === guard) leaveGuard.current = null }
  }, [leaveGuard, unsaved, busy])

  const leave = useCallback((proceed: () => void, warn = unsaved): void => {
    if (busy) return
    if (warn) setDiscard({ proceed })
    else proceed()
  }, [busy, unsaved])
  const open = useCallback((item: Dialog, suggestion?: string): void => {
    setError('')
    if (item.op === 'update') setDraft({ ...fields(item.row), content: suggestion ?? item.row.content })
    else setDraft(empty)
    setDialog(item)
  }, [])
  const run = useCallback(async (body: { op: string; [key: string]: unknown }): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const value = await request(body)
      setData({ ...value, titles: value.titles ?? data?.titles ?? {} })
      if (value.suggestion) {
        const item = value.rows.find(row => row.id === value.suggestion?.id)
        if (item) open({ op: 'update', row: item, suggestion: true }, value.suggestion.content)
        return
      }
      setDialog(undefined)
      if (body.op === 'instructions') setPage('home')
      if (body.op === 'update' && dialog?.op === 'update' && dialog.suggestion) setPrompt('')
      if (!['list', 'sources', 'summary'].includes(body.op)) show(true, t('memoryChanged'))
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : ''
      if (code === 'MEMORY_MODEL') setError(body.op === 'correct' ? 'memoryCorrectionFailed' : 'memoryModelFailed')
      else setError(['MEMORY_DUPLICATE', 'MEMORY_CONFLICT', 'MEMORY_SECRET', 'MEMORY_PROJECT', 'MEMORY_DISABLED'].includes(code) ? code : 'memoryFailed')
    } finally {
      setBusy(false)
    }
  }, [request, data?.titles, dialog, open, show, t])
  const submit = useCallback((item: Dialog): Promise<void> => {
    switch (item.op) {
      case 'clear': return run({ op: item.op, generation: data?.generation })
      case 'forget': return run({ op: item.op, id: item.row.id, revision: item.row.revision })
      case 'update': return run({ op: item.op, id: item.row.id, revision: item.row.revision, ...draft })
      case 'save': return run({ op: item.op, ...draft })
    }
  }, [run, data?.generation, draft])
  const summarize = useCallback((target: string, refresh: boolean): void => {
    setProject(target)
    setPrompt('')
    setError('')
    if (data?.enabled && data.rows.some(row => row.project === target)) {
      void run({ op: 'summary', project: target, generation: data.generation, refresh })
    }
  }, [data, run])
  const navigate = useCallback((next: Page): void => {
    if (next === 'home' && error) void run({ op: 'list' })
    setPage(next)
    setError('')
    setPrompt('')
    if (next === 'instructions') setGuide(data?.instructions)
    if (next === 'summary') summarize('', false)
    if (next === 'list') void run({ op: 'sources' })
  }, [data?.instructions, error, run, summarize])
  const notice = error && <p role="alert" className="dpc-formError">{t(error)}</p>
  const close = useCallback((): void => {
    leave(() => {
      setDialog(undefined)
      if (error !== 'MEMORY_CONFLICT') setError('')
    }, dirty && !(dialog.op === 'update' && dialog.suggestion))
  }, [leave, error, dirty, dialog])
  const returnHome = useCallback((): void => { leave(() => { navigate('home') }) }, [leave, navigate])
  const openSave = useCallback((): void => { open({ op: 'save' }) }, [open])
  const openClear = useCallback((): void => { open({ op: 'clear' }) }, [open])
  const refreshSummary = useCallback((): void => {
    leave(() => { summarize(project, true) })
  }, [leave, summarize, project])
  const toggleMemory = useCallback((): void => {
    if (data) void run({ op: 'enable', enabled: !data.enabled })
  }, [data, run])
  const goToPage = useCallback((event: MouseEvent<HTMLButtonElement>): void => {
    const target = event.currentTarget.dataset.page
    if (target === 'summary' || target === 'list' || target === 'instructions') navigate(target)
  }, [navigate])
  const selectRecord = useCallback((op: string, row: MemoryRow): void => {
    if (op === 'pin') void run({ op, id: row.id, revision: row.revision, pinned: !row.pinned })
    else if (op === 'forget' || op === 'update') open({ op, row })
  }, [open, run])
  const editRecord = useCallback((row: MemoryRow): void => { open({ op: 'update', row }) }, [open])
  const changeSummaryScope = useCallback((target: string): void => {
    leave(() => { summarize(target, false) })
  }, [leave, summarize])
  const requestCorrection = useCallback((): void => {
    if (data) void run({ op: 'correct', project, prompt, generation: data.generation })
  }, [run, project, prompt, data])
  const updateGuide = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    const key = event.currentTarget.dataset.guideField
    const value = event.target.value
    if (key === 'about' || key === 'replies') setGuide(previous => previous && { ...previous, [key]: value })
  }, [])
  const saveGuide = useCallback((): void => {
    if (guide) void run({ op: 'instructions', ...guide })
  }, [run, guide])
  const keepEditing = useCallback((): void => { setDiscard(undefined) }, [])
  const discardChanges = useCallback((): void => {
    setDiscard(undefined)
    discard?.proceed()
  }, [discard])
  const submitDialog = useCallback((): void => {
    if (dialog) void submit(dialog)
  }, [dialog, submit])
  const updateDraftContent = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    const content = event.target.value
    setDraft(previous => ({ ...previous, content }))
  }, [])
  const updateDraftCategory = useCallback((event: ChangeEvent<HTMLSelectElement>): void => {
    const category = categories.find(key => key === event.target.value)
    if (category) setDraft(previous => ({ ...previous, category }))
  }, [])
  const updateDraftScope = useCallback((event: ChangeEvent<HTMLSelectElement>): void => {
    const project = event.target.value
    setDraft(previous => ({ ...previous, project }))
  }, [])
  const updateDraftPinned = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    const pinned = event.target.checked
    setDraft(previous => ({ ...previous, pinned }))
  }, [])
  const choices = categories.map(key => <option key={key} value={key}>{t('mem_' + key)}</option>)
  const shared = { t, busy }
  const titles = { home: t('memoryTitle'), list: t('memorySaved'), summary: t('memorySummary'), instructions: t('memoryInstructions') }
  const hints = { list: t('memorySavedHint'), summary: t('memorySummaryHint'), instructions: t('memoryInstructionsHint') }
  const actions = { summary: t('memoryView'), list: t('memoryManage'), instructions: t('mem_update') }
  const removalWarning = dialog?.op === 'clear' ? t('memoryClearWarning') : t('memoryDeleteWarning')
  return <div className="dpc-shell dpc-memoryPage">
    <style>{styles}</style>
    <FeedbackToast feedback={feedback} onDone={clear} />
    {page !== 'home' && <div><Button variant="ghost" autoFocus disabled={busy} onClick={returnHome}>← {t('memoryBack')}</Button></div>}
    <div className="dpc-memoryLine">
      <h2 className="dpc-heading dpc-memoryMeta">{titles[page]}</h2>
      {page === 'list' && <Button variant="primary" size="sm" disabled={!data?.enabled || busy} onClick={openSave}>{t('mem_save')}</Button>}
      {page === 'summary' && data?.enabled && <Button variant="outline" size="sm" disabled={busy || !data.rows.some(row => row.project === project)}
        onClick={refreshSummary}>{t('memoryRefresh')}</Button>}
      {!dialog && (page === 'home' ? error : error === 'MEMORY_CONFLICT') && <Button disabled={busy} onClick={returnHome}>{t('memoryReload')}</Button>}
    </div>
    {!dialog && notice}
    {!data && busy && <div role="status" className="dpc-intro">{t('memoryLoading')}</div>}
    {data && page === 'home' && <div className="dpc-scroll">
      <div>
        <div className="dpc-memRow">
          <div><h3>{t('memoryEnable')}</h3><p className="dpc-intro">{t(data.enabled ? 'memoryEnableHint' : 'memoryDisabledHint')}</p></div>
          <button type="button" className="dpc-switch" role="switch" aria-label={t('memoryEnable')} aria-checked={data.enabled} disabled={busy}
            onClick={toggleMemory}><span className="dpc-switchKnob" /></button>
        </div>
        {(['summary', 'list', 'instructions'] as const).map(key => <div className="dpc-memRow" key={key}>
          <div><h3>{titles[key]}{key === 'list' && <span className="dpc-intro">　{data.rows.length} {t('memoryTotal')}</span>}</h3>
            <p className="dpc-intro">{hints[key]}</p></div>
          <Button variant="outline" size="sm" disabled={busy} data-page={key} onClick={goToPage}>
            {actions[key]}
          </Button>
        </div>)}
      </div>
      <div><p className="dpc-intro">{t('memoryStorage')}</p><div className="dpc-memRow">
        <div><h3>{t('mem_clear')}</h3><p className="dpc-intro">{t('memoryClearHint')}</p></div>
        <Button className="dpc-memDanger" variant="outline" size="sm" disabled={busy || !data.rows.length} onClick={openClear}>{t('memoryClearAction')}</Button>
      </div></div>
    </div>}
    {data && page === 'list' && <MemoryList {...shared} data={data} select={selectRecord} />}
    {data && page === 'summary' && <MemorySummary {...shared} data={data} project={project} prompt={prompt} setPrompt={setPrompt}
      edit={editRecord} change={changeSummaryScope}
      propose={requestCorrection} />}
    {page === 'instructions' && guide && <div className="dpc-detail">
      <div className="dpc-form dpc-detailBody">
        <p className="dpc-intro">{t('memoryGuideHint')}</p>
        {(['about', 'replies'] as const).map(key => <label key={key} className="dpc-label">
          {t(key === 'about' ? 'memoryAbout' : 'memoryReplies')}
          <textarea className="dpc-memoryNote" disabled={busy} maxLength={1500} value={guide[key]}
            placeholder={t(key === 'about' ? 'memoryAboutExample' : 'memoryReplyExample')}
            data-guide-field={key} onChange={updateGuide} />
          <span>{guide[key].length}/1500</span>
        </label>)}
      </div>
      <div className="dpc-memoryLine dpc-memFooter">
        <Button variant="ghost" disabled={busy} onClick={returnHome}>{t('memoryCancel')}</Button>
        <Button variant="primary" disabled={busy || !changed} onClick={saveGuide}>{t('memorySubmit')}</Button>
      </div>
    </div>}
    {discard && <Modal open onClose={keepEditing} title={t('discard')} closeLabel={t('memoryCancel')}
      footer={<><Button onClick={keepEditing}>{t('memoryContinue')}</Button>
        <Button variant="primary" onClick={discardChanges}>{t('memoryDiscard')}</Button></>} />}
    {dialog && !discard && <Modal open onClose={close} title={t('mem_' + dialog.op)} closeLabel={t('memoryCancel')}
      footer={<><Button disabled={busy} onClick={close}>{t('memoryCancel')}</Button>
        <Button variant="primary" disabled={busy || (editing && !draft.content.trim())} onClick={submitDialog}>
          {t(editing ? 'memorySubmit' : 'mem_' + dialog.op)}</Button></>}>
      <div className="dpc-form">
        {editing ? <>
          {dialog.op === 'update' && dialog.suggestion && <p className="dpc-intro">{t('memoryPrevious')} · {dialog.row.content}</p>}
          <textarea className="dpc-memoryNote" maxLength={300} aria-label={t('memoryContent')} placeholder={t('memoryContent')}
            value={draft.content} onChange={updateDraftContent} />
          <span className="dpc-intro">{draft.content.length}/300</span>
          <label className="dpc-memoryLine">{t('memoryCategory')}
            <select className="dpc-toolbarSelect" value={draft.category}
              onChange={updateDraftCategory}>{choices}</select>
          </label>
          <label className="dpc-memoryLine">{t('memoryScope')}
            <select className="dpc-toolbarSelect" value={draft.project} onChange={updateDraftScope}>
              <option value="">{t('memoryGlobal')}</option>
              {[...new Set([...(data?.projects ?? []), draft.project])].filter(Boolean)
                .map(path => <option key={path} value={path}>{path}</option>)}
            </select>
          </label>
          <label className="dpc-memoryLine">
            <input type="checkbox" checked={draft.pinned} onChange={updateDraftPinned} />{t('memoryPin')}
          </label>
        </> : <>
          {dialog.op === 'forget' && <p className="dpc-memoryText">{dialog.row.content}</p>}
          <p className="dpc-intro">{removalWarning}</p>
        </>}
        {notice}
      </div>
    </Modal>}
  </div>
}
