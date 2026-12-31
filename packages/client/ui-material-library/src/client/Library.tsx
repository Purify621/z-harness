/** The account library and multi-file picker share filters and origin labels. */
import { MaterialError } from '../error.ts'
import { useCallback, useEffect, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, useMemo, useRef, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PropsLocale, PropsRuntime, PropsRenderFactories, PropsStore } from '@deepseek-ai/dsh-client-ui-slots/client'
import { writeClipboard, Button, Tooltip, IconFlatListOutlineRegular, FileTypeIcon,
  IconFolderCloseRegular, IconPlusOutlineRegular, IconRefreshOutlineRegular,
  IconSearchOutlineRegular, Modal, Menu, Pill, type MenuEntry, IconEllipsisOutlineRegular, IconSlidersTwoOutlineRegular,
  IconNewChatOutlineRegular, IconCopyOutlineRegular, IconDownloadOutlineRegular, IconTrashOutlineRegular, IconLayersOutlineRegular,
  IconCloseOutlineRegular, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular,
  IconInfoOutlineRegular, IconRightUpOutlineRegular, IconLinkOutlineRegular,
  IconFolderOpenOutlineRegular, IconCheckOutlineRegular, IconSparkleRegular, IconUserOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import type { Material, Library, MaterialId, FileStatus, Removal } from '../protocol.ts'
import { useVisibleRows, useReferenceChecks, type createLibraryViewStore } from './browse.ts'
import { useDownload, DownloadDialog } from './download.tsx'
import type { feedback } from './feedback.tsx'
import { UndoNotice } from './UndoNotice.tsx'
import { add, canLink, list, inspect, native, submit } from './requests.ts'
import type { Label } from './locales.ts'
import { category, Preview, renderer } from './Preview.tsx'
import { Thumbnail, useThumbnail, type thumbnailStore } from './Thumbnail.tsx'
import { compare, relativeTime, orders, toggle, type Order } from './operations.ts'
import css from './Library.module.css'

type WorkspaceId = Parameters<Context['uiWorkspace']['openWorkspace']>[0]
type Labels = PropsLocale<'material-library'>
type Common = Actions & Labels & PropsRenderFactories & Pick<PropsRuntime<'main'>, 'useWorkspaces' | 'useSessions'>
type ViewStore = PropsStore<ReturnType<typeof createLibraryViewStore>>
type BrowserProps = Common & {
  session?: SessionId
  close?: () => void
  previousView?: Library['view'] | undefined
  remember?: ViewStore['actions']['remember']
}

/** Draft and navigation actions supplied by the active client scope. */
export interface Actions {
  channel: ReturnType<typeof feedback>
  onReselect: (back: () => void) => () => void
  thumbnail: ReturnType<typeof thumbnailStore>
  open: (id: SessionId, archived: boolean) => Promise<void>
  insert: (items: Material[], session?: SessionId, workspace?: WorkspaceId) => Promise<void>
}

const categoryKeys = ['all', 'favorite', 'document', 'sheet', 'slides', 'pdf', 'image', 'other'] as const satisfies readonly Label[]
const sources = ['sources', 'submitted', 'delivered', 'manual'] as const
const states = ['allStates', 'issues', 'ready', 'missing', 'denied', 'checkFailed'] as const
type State = typeof states[number]

function fileState(file: Material): State | undefined {
  if (!file.path) return 'ready'
  if (file.status?.state === 'error') return 'checkFailed'
  return file.status?.state
}

function unavailable(file: Material) {
  return Boolean(file.status && file.status.state !== 'ready')
}

function inactiveHint(file: Material): Label {
  if (file.status?.state === 'missing') return 'inactive'
  return file.status?.state === 'denied' ? 'permission' : 'temporary'
}

type Source = typeof sources[number]
type Tab = typeof categoryKeys[number]

function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * @param props - sidebar icon size.
 * @returns the standard folder glyph.
 */
export function LibraryIcon({ size }: PropsRuntime<'sidebar.panellist'>) {
  return <IconFolderCloseRegular size={size} />
}

/**
 * @param props - root scope and library actions.
 * @returns account catalogue.
 */
export function LibraryPanel(props: PropsRuntime<'main'> & Actions & Labels & PropsRenderFactories & ViewStore) {
  const previousView = props.useStore(s => s.view)
  return <div className={css.page}><Browser {...props} previousView={previousView} remember={props.actions.remember} /></div>
}

/**
 * @param props - retained composer session and library actions.
 * @returns a compact file picker trigger and its modal.
 */
export function Picker(props: PropsRuntime<'conversation.input.left'> & Actions & Labels & PropsRenderFactories) {
  const [visible, set] = useState(false)
  const { t, sessionId, useSession } = props
  const disabled = useSession(s => s.removed || s.subagent !== null)
  const upload = props.useAccess('fileUploads/upload')
  const busy = props.useInput(s => ['adjudicating', 'submitting', 'sending'].includes(s.phase))
  const close = useCallback(() => { set(false) }, [])
  const show = useCallback(() => { set(true) }, [])
  if (!upload) return null
  return <>
    <Button size="sm" variant="ghost" className={css.icon} title={t('pick')} aria-label={t('pick')} disabled={disabled || busy}
      onClick={show} icon={<IconFolderCloseRegular size={17} />} />
    {visible && <Modal open title={t('pick')} closeLabel={t('close')} onClose={close} className={css.modal ?? ''}>
      <Browser {...props} session={sessionId} close={close} />
    </Modal>}
  </>
}

function FileButton({
  t, file, by, order, now, picking, checked, schedule, managing, mark, inspectFile, last, ...button
}: Labels & {
  file: Material
  by: Label
  order: Order
  now: number
  picking: boolean
  checked: boolean
  managing: boolean
  schedule: ReturnType<Actions['thumbnail']> | undefined
  mark: (file: Material, range: boolean) => void
  inspectFile: (file: Material, button: HTMLButtonElement) => void
  last: { current: MaterialId | undefined }
} & Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed' | 'disabled'>) {
  const card = useThumbnail(file, schedule)
  const suffix = Array.from(file.name).slice(-10).join('')
  const long = file.name.length > suffix.length + 6
  const when = order === 'added' ? file.firstTime : file.time
  const date = order === 'modified' ? file.status?.modified : when
  const timeKey = order === 'name' ? 'time' : order
  const iconSize = picking ? 26 : 30
  const timeTitle = date === undefined ? t('unknown') : new Date(date).toLocaleString()
  const timeText = date === undefined ? t('unknown') : relativeTime(date, now, t('language'), t('justNow'))
  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (picking || (event.key !== ' ' && event.key !== 'Enter')) return
    event.preventDefault()
    if (event.repeat) return
    if (event.key === ' ') mark(file, event.shiftKey)
    else inspectFile(file, event.currentTarget)
  }, [picking, mark, file, inspectFile])
  const onClick = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    if (picking || managing || event.ctrlKey || event.metaKey || event.shiftKey) {
      mark(file, !picking && event.shiftKey)
      return
    }
    inspectFile(file, event.currentTarget)
    last.current = file.id
  }, [picking, managing, mark, file, inspectFile, last])
  return <>
    <button type="button" className={css.file} title={file.name} aria-busy={card.loading} onKeyDown={onKeyDown} onClick={onClick} {...button}>
      {picking && <span className={css.check} aria-hidden>{checked && <IconCheckOutlineRegular />}</span>}
      {schedule ? <Thumbnail file={file} card={card} hint={t('generating')} />
        : <FileTypeIcon path={file.name} size={iconSize} />}
      <span className={css.summary}>
        <span className={css.name}>
          <span className={css.filename}>{long
            ? <><span className={css.ellipsis}>{file.name.slice(0, -suffix.length)}</span><span>{suffix}</span></>
            : <span className={css.ellipsis}>{file.name}</span>}</span>
          {file.favorite && <span className={css.star} aria-label={t('favorite')}>★</span>}</span>
        <span className={css.sub}>
          {schedule ? t(by) + ' · ' : file.name.includes('.') && file.name.slice(file.name.lastIndexOf('.') + 1).toUpperCase() + ' · '}
          {order === 'size' ? size(file.bytes) : <time title={t(timeKey) + ' · ' + timeTitle}>
            {timeText}
          </time>}
          {file.independent && ' · ' + t('copy')}
        </span>
        {unavailable(file) && <span className={css.warn}>{t(fileState(file) ?? 'unavailable')}</span>}
      </span>
    </button>
    {schedule && card.failed && <Button size="sm" className={css.retryCover} disabled={button.disabled}
      aria-label={t('retryCover') + ' ' + file.name} title={t('retryCover')} onClick={card.retry}
      icon={<IconRefreshOutlineRegular size={14} />}>{t('retry')}</Button>}
  </>
}

function Browser({
  t, channel, session, close, open, insert, thumbnail, onReselect, useWorkspaces, useSessions, renderFactorySlot, previousView, remember,
}: BrowserProps) {
  const spaces = useWorkspaces(s => s.items)
  const workspaces = useMemo(() => spaces.map(w => ({
    ...w, title: w.title === 'default-workspace' ? t('defaultSpace') : w.title,
  })), [spaces, t])
  const archived = useWorkspaces(s => s.archivedSessionIds)
  const sessions = useSessions(s => s.byId)
  const [catalogue, setCatalogue] = useState<Library & {
    schedule: ReturnType<Actions['thumbnail']>
    removals: ReturnType<Actions['channel']['removals']>
  }>()
  const [revision, refresh] = useState(0)
  const [tab, setTab] = useState<Tab>('all')
  const [query, setQuery] = useState('')
  const [workspace, setWorkspace] = useState('')
  const [origin, setOrigin] = useState<Source>('sources')
  const [chosen, choose] = useState<MaterialId>()
  const [selected, select] = useState<MaterialId[]>([])
  const [working, lock] = useState(false)
  const [state, setState] = useState<State>('allStates')
  const [ignore, setIgnore] = useState(false)
  const [now, setNow] = useState(Date.now)
  const [drag, setDrag] = useState<'link' | 'save' | 'over'>()
  const [fallback, setFallback] = useState<{ files: File[]; folders: number }>()
  const [replacement, setReplacement] = useState<{ file: File; original: Material }>()
  const [report, setReport] = useState<{ summary: string; failures: string[] }>()
  const [conflict, setConflict] = useState<{ proceed: () => void; copy: boolean }>()
  const [observations, update] = useState(new Map<MaterialId, FileStatus>())
  useEffect(() => {
    const timer = setInterval(() => { setNow(Date.now()) }, 60000)
    return () => { clearInterval(timer) }
  }, [])
  const [error, fail] = useState<Label>()
  const [confirm, setConfirm] = useState<Material[]>()
  const outcome = useCallback((missing: MaterialId[], failed: boolean) => {
    if (failed) fail('exportFailed')
    else { select(missing); refresh(n => n + 1) }
  }, [])
  const job = useDownload(outcome)
  const busy = working || job.busy
  const skipped = job.partial
  const [order, sort] = useState<Order>('time')
  const [view, changeView] = useState<Library['view']>()
  const last = useRef<MaterialId | undefined>(undefined)
  const surface = useRef<HTMLDivElement>(null)
  const lifetime = useRef<AbortController | undefined>(undefined)
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => { controller.abort() }
  }, [])
  const intake = useRef<{ copy: boolean; replace?: MaterialId | undefined }>({ copy: !native })
  const [popup, setPopup] = useState<'filter' | 'add' | 'actions' | 'target'>()
  const [menuId, setMenuId] = useState<MaterialId>()
  const [point, setPoint] = useState<{ x: number; y: number }>()
  const anchor = useRef<HTMLElement>(null)
  const [details, show] = useState<MaterialId>()
  const opener = useRef<HTMLButtonElement | null>(null)
  const backButton = useRef<HTMLButtonElement | null>(null)
  const search = useRef<HTMLInputElement | null>(null)
  const [readerRevision, refreshReader] = useState(0)
  const [loading, setLoading] = useState(true)
  const [archive, setArchive] = useState<SessionId>()
  const [preview, setPreview] = useState<{ id: MaterialId; version: string }>()
  const onVersion = useCallback((version: string) => {
    if (chosen) setPreview({ id: chosen, version })
  }, [chosen])
  const filePicker = useRef<HTMLInputElement>(null)
  const picking = session !== undefined
  const layout = view ?? catalogue?.view ?? previousView
  const grid = !picking && layout === 'grid'
  const schedule = catalogue?.schedule
  const switchView = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const next = event.currentTarget.value === 'grid' ? 'grid' : 'list'
    changeView(next)
    remember?.(next)
    void submit({ op: 'view', view: next }).catch(() => { fail('saveViewFailed') })
  }, [remember])

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const request = async () => {
      try {
        const result = await list(controller.signal)
        if (controller.signal.aborted) return
        remember?.(result.view)
        setCatalogue({ ...result, schedule: thumbnail(result), removals: channel.removals(result.thumbnailScope) })
        setNow(Date.now())
        update((old) => {
          const next = new Map<MaterialId, FileStatus>()
          for (const file of result.rows) {
            const previous = old.get(file.id)
            if (previous) next.set(file.id, previous)
          }
          return next
        })
        setLoading(false)
        if (result.indexing) timer = setTimeout(() => { void request() }, 1200)
      } catch {
        if (!controller.signal.aborted) { fail('loadError'); setLoading(false) }
      }
    }
    void request()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [revision, thumbnail, channel, remember])

  useEffect(() => {
    const onFocus = () => { refresh(n => n + 1) }
    window.addEventListener('focus', onFocus)
    return () => { window.removeEventListener('focus', onFocus) }
  }, [])

  const base = useMemo(() => {
    const workspaceMap = new Map(workspaces.flatMap(w => w.sessionIds.map(s => [s, w] as const)))
    return (catalogue?.rows ?? []).map((item) => {
      const origins = item.origins.map(o => ({
        ...o, title: sessions[o.session]?.displayTitle ?? o.session, group: workspaceMap.get(o.session),
      }))
      const chats = [...new Set(origins.map(o => o.session))]
      return { item, origins, chats, source: item.firstSource, type: category(item) } as const
    })
  }, [catalogue, workspaces, sessions])
  const entries = useMemo(() => base.map((row) => {
    const status = observations.get(row.item.id)
    if (!status) return row
    return { ...row, item: { ...row.item, status, bytes: status.bytes ?? row.item.bytes } }
  }), [base, observations])
  const issues = useMemo(() => entries.filter(row => unavailable(row.item)), [entries])
  const filtered = useMemo(() => {
    const subset = entries.filter(({ item, origins, type }) => {
      if (state === 'issues' && !unavailable(item)) return false
      if (state !== 'issues' && state !== 'allStates' && state !== fileState(item)) return false
      if (tab !== 'all' && (tab === 'favorite' ? !item.favorite : tab !== type)) return false
      if (workspace && !origins.some(o => o.group?.workspaceId === workspace)) return false
      return origin === 'sources' || origin === item.firstSource
    })
    subset.sort((a, b) => compare(order, a.item, b.item))
    if (!query.trim()) return subset
    return new TextSearchIndex(subset, ({ item, origins, type, source }) => ({
      fuzzy: [item.name, ...item.aliases, ...origins.map(o => o.title)],
      substring: [item.path ?? '', t(type), t(source), ...origins.map(o => o.group?.title ?? o.cwd)],
    })).search(query)
  }, [entries, origin, workspace, tab, query, t, order, state])
  const item = filtered.find(r => r.item.id === chosen)?.item
  const info = entries.find(r => r.item.id === details)
  const context = entries.find(r => r.item.id === menuId)
  const dismiss = useCallback(() => { setPopup(undefined); setMenuId(undefined); setPoint(undefined) }, [])
  const hide = useCallback(() => { choose(undefined); setPreview(undefined) }, [])
  const reading = Boolean(item && !picking)
  const photo = item && renderer(item) === 'image'
  const images = useMemo(() => photo ? filtered.flatMap(({ item: file }) =>
    renderer(file) === 'image' && (!file.status || file.status.state === 'ready') ? [file.id] : []) : [], [filtered, photo])
  const imageIndex = chosen ? images.indexOf(chosen) : -1
  const stepImage = useCallback((step: number) => {
    const id = images[imageIndex + step]
    if (imageIndex < 0 || !id) return
    setPreview(undefined)
    fail(undefined)
    choose(id)
  }, [imageIndex, images])
  const previous = useCallback(() => { stepImage(-1) }, [stepImage])
  const next = useCallback(() => { stepImage(1) }, [stepImage])
  useEffect(() => {
    if (!reading) {
      const target = opener.current
      opener.current = null
      if (target) (target.isConnected ? target : search.current)?.focus({ preventScroll: true })
      return
    }
    backButton.current?.focus({ preventScroll: true })
    return onReselect(hide)
  }, [reading, onReselect, hide])
  const visible = useMemo(() => filtered.map(r => r.item.id), [filtered])
  const { list: scroll, virtual, width } = useVisibleRows(visible, grid, picking)
  const groups = virtual.getVirtualItems()
  const watchedRef = useRef<MaterialId | undefined>(undefined)
  useEffect(() => { watchedRef.current = chosen }, [chosen])
  const publish = useCallback((changes: Map<MaterialId, FileStatus>) => {
    update((old) => {
      const next = new Map(old)
      for (const [key, status] of changes) {
        if (key !== watchedRef.current) next.set(key, status)
      }
      return next
    })
  }, [])
  // The catalogue can arrive before the virtualizer has mounted its first range.
  const waitingForRange = visible.length > 0 && groups.length === 0
  useReferenceChecks(waitingForRange ? undefined : catalogue?.rows, scroll, publish)
  const selectedKeys = useMemo(() => new Set(selected), [selected])
  const selection = useMemo(() => {
    const rows = new Map((picking ? entries : filtered).map(r => [r.item.id, r.item]))
    return selected.flatMap(id => rows.get(id) ?? [])
  }, [picking, entries, filtered, selected])
  const managing = !picking && selection.length > 0
  const clear = useCallback(() => { select([]); last.current = undefined }, [])
  const inspectFile = useCallback((file: Material, button: HTMLButtonElement) => {
    clear()
    fail(undefined)
    if (!renderer(file) || unavailable(file)) {
      show(file.id)
      return
    }
    opener.current = button
    setPreview(undefined)
    choose(file.id)
  }, [clear])
  const resetScope = useCallback(() => {
    hide()
    if (!picking) clear()
  }, [hide, picking, clear])
  const mark = useCallback((file: Material, range: boolean) => {
    hide()
    const start = range ? last.current : undefined
    if (!start) last.current = file.id
    select(ids => toggle(ids, visible, file.id, start))
  }, [hide, visible])
  useEffect(() => {
    if (picking || popup || confirm || skipped || details || archive || busy) return
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || document.querySelector('[aria-modal="true"]')) return
      if (event.key !== 'Escape' && event.target instanceof Element && event.target.closest('input,textarea,[contenteditable=true]')) return
      if (event.key === 'Escape') {
        if (managing) clear()
        else if (item) hide()
        else return
      } else if (photo && images.length > 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        if (event.target instanceof Element && event.target !== document.body && !surface.current?.contains(event.target)) return
        stepImage(event.key === 'ArrowLeft' ? -1 : 1)
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && visible.length && !reading) {
        if (event.target instanceof Element && event.target !== document.body && !surface.current?.contains(event.target)) return
        hide()
        select(visible)
        last.current = visible[0]
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', keydown)
    return () => { window.removeEventListener('keydown', keydown) }
  }, [picking, popup, confirm, skipped, details, archive, busy, managing, clear, reading, item, hide, visible,
    photo, images.length, stepImage])

  const watched = item?.path ? item.id : undefined
  const interval = catalogue?.checkIntervalMs
  const changed = item && preview?.id === item.id && item.status?.version && item.status.version !== preview.version
  const recheck = useCallback(async (id: MaterialId, signal: AbortSignal) => {
    const status = await inspect(id, signal).catch(() => ({ state: 'error' as const }))
    signal.throwIfAborted()
    update((old) => {
      const previous = old.get(id)
      if (previous?.state === status.state && previous.version === ('version' in status ? status.version : undefined)) return old
      return new Map(old).set(id, status)
    })
    return status
  }, [])
  useEffect(() => {
    if (!watched || !interval) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = async () => {
      await recheck(watched, controller.signal)
      timer = setTimeout(() => { void check().catch(reportError) }, interval)
    }
    const reportError = () => { if (!controller.signal.aborted) fail('checkFailed') }
    void check().catch(reportError)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [watched, interval, recheck, revision])
  const reason = (file: Material) => t(fileState(file) ?? 'unavailable')
  const guard = useCallback((files: Material[], proceed: () => void, copy = false) => {
    const signal = lifetime.current?.signal
    const current = files.find(f => f.path && f.id === preview?.id && f.id === chosen)
    if (!current || !signal || !preview) { proceed(); return }
    lock(true)
    void recheck(current.id, signal).then((status) => {
      if (signal.aborted) return
      lock(false)
      if (status.state !== 'ready') return
      if (status.version !== preview.version) setConflict({ proceed, copy })
      else proceed()
    }).catch(() => { if (!signal.aborted) { lock(false); fail('checkFailed') } })
  }, [chosen, preview, recheck])

  const reset = useCallback(() => {
    setQuery('')
    setState('allStates')
    setOrigin('sources')
    resetScope()
    setWorkspace('')
    setTab('all')
  }, [resetScope])

  const run = useCallback(async (task: () => Promise<void>, failure: Label = 'failed') => {
    if (busy) return
    lock(true)
    fail(undefined)
    try { await task() } catch { fail(failure) } finally { lock(false) }
  }, [busy])

  const act = useCallback((current: Material, action: 'favorite' | 'open' | 'reveal' | 'copy') => {
    void run(async () => {
      await submit({ op: 'item', action, id: current.id })
      if (action === 'open' || action === 'reveal') return
      if (chosen === current.id && action === 'favorite' && tab === 'favorite') hide()
      refresh(n => n + 1)
    })
  }, [run, chosen, hide, tab])

  const sendToDraft = useCallback((files: Material[], target?: WorkspaceId) => {
    guard(files, () => { void run(async () => {
      await insert(files, session, target)
      close?.()
    }, 'blocked') })
  }, [run, insert, session, close, guard])

  const retry = useCallback(() => {
    void run(async () => {
      if (catalogue?.failed) await submit({ op: 'refresh' })
      refresh(n => n + 1)
    })
  }, [run, catalogue])
  const addSelected = useCallback(() => {
    const rows = new Map(catalogue?.rows.map(row => [row.id, row]))
    const files = selected.flatMap(id => rows.get(id) ?? [])
    if (files.length !== selected.length) { fail('blocked'); return }
    sendToDraft(files)
  }, [catalogue, selected, sendToDraft])
  const cancelRemoval = useCallback(() => { setConfirm(undefined) }, [])
  const onRestore = useCallback((failed: boolean) => {
    refresh(n => n + 1)
    if (failed) fail('restoreFailed')
  }, [])
  const remove = useCallback(() => {
    if (!confirm || !catalogue) return
    void run(async () => {
      const sent = Date.now()
      const result = await submit<Removal>({ op: 'remove', ids: confirm.map(f => f.id) })
      const { failed } = result
      setConfirm(undefined)
      if (managing) select(failed)
      if (chosen && confirm.some(f => f.id === chosen) && !failed.includes(chosen)) hide()
      refresh(n => n + 1)
      if (failed.length) fail('removalFailed')
      const total = confirm.length - failed.length
      if (result.undo) {
        channel.dismiss()
        catalogue.removals.offer(result, total, sent)
      } else if (total) channel.notify({ text: t('removed').replace('{n}', String(total)) })
    }, 'removalFailed')
  }, [confirm, run, managing, chosen, hide, catalogue, channel, t])
  const prepareDownload = job.download
  const download = useCallback((input: Material | Material[]) => {
    if (!catalogue) return
    const files = Array.isArray(input) ? input : [input]
    fail(undefined)
    guard(files, () => { prepareDownload(files, catalogue.maxArchiveBytes) })
  }, [catalogue, guard, prepareDownload])
  const saveSelection = useCallback(() => { download(selection) }, [download, selection])
  const removeSelection = useCallback(() => { setConfirm(selection) }, [selection])

  const pick = useCallback((asCopy: boolean, replace?: MaterialId) => {
    intake.current = { copy: asCopy, replace }
    const input = filePicker.current
    if (input) {
      input.multiple = !replace
      input.click()
    }
  }, [])
  const trigger = useCallback((event: MouseEvent<HTMLElement>, menu: NonNullable<typeof popup>, current?: Material, right = false) => {
    if (busy) return
    if (popup && anchor.current === event.currentTarget && !right) { dismiss(); return }
    anchor.current = event.currentTarget
    setPoint(right ? { x: event.clientX, y: event.clientY } : undefined)
    setMenuId(current?.id)
    setPopup(menu)
  }, [busy, dismiss, popup])
  const start = useCallback((event: MouseEvent<HTMLElement>) => {
    const currentFiles = item ? [item] : []
    const files = managing ? selection : currentFiles
    if (!files.length) return
    if (workspaces.length > 1) trigger(event, 'target', files[0])
    else if (workspaces[0]) sendToDraft(files, workspaces[0].workspaceId)
    else fail('noWorkspace')
  }, [item, managing, selection, sendToDraft, trigger, workspaces])
  const importFiles = useCallback((event: MouseEvent<HTMLElement>) => {
    if (native) trigger(event, 'add')
    else pick(true)
  }, [trigger, pick])
  const openActions = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const file = entries.find(r => r.item.id === event.currentTarget.dataset.file)
    if (file) trigger(event, 'actions', file.item)
  }, [trigger, entries])
  const chooseTab = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const value = categoryKeys.find(v => v === event.currentTarget.value)
    if (value && value !== tab) { resetScope(); setTab(value) }
  }, [tab, resetScope])
  const toggleFilter = useCallback((event: MouseEvent<HTMLElement>) => { trigger(event, 'filter') }, [trigger])
  const reload = useCallback(() => {
    setConflict(undefined)
    setIgnore(false)
    setPreview(undefined)
    setLoading(true)
    fail(undefined)
    refreshReader(n => n + 1)
    refresh(n => n + 1)
  }, [])
  const relink = useCallback(() => { if (item) pick(false, item.id) }, [item, pick])
  const openOriginal = useCallback(() => { if (item) act(item, 'open') }, [act, item])
  const downloadCurrent = useCallback(() => { if (item) download(item) }, [download, item])
  const closeDetails = useCallback(() => { show(undefined) }, [])
  const navigate = useCallback((id: SessionId, restore = false) => {
    if (!restore && archived.includes(id)) { setArchive(id); return }
    void run(async () => {
      await open(id, restore)
      setArchive(undefined)
      show(undefined)
    }, 'openFailed')
  }, [archived, run, open])
  const goToSource = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const id = info?.chats.find(value => value === event.currentTarget.value)
    if (id) navigate(id)
  }, [info, navigate])
  const dismissArchive = useCallback(() => { setArchive(undefined) }, [])
  const restoreChat = useCallback(() => { if (archive) navigate(archive, true) }, [archive, navigate])
  const seeChats = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    show(entries.find(r => r.item.id === event.currentTarget.value)?.item.id)
  }, [entries])
  const addButton = (primary: boolean) => <Button variant={primary ? 'primary' : 'outline'} className={css.add}
    disabled={busy} icon={<IconPlusOutlineRegular size={16} />} onClick={importFiles}>{t('add')}</Button>
  const more = (file: Material) => <Button size="sm" className={css.icon} aria-haspopup="menu" disabled={busy}
    aria-label={t('more') + ' ' + file.name} title={t('more')} icon={<IconEllipsisOutlineRegular size={18} />}
    data-file={file.id} onClick={openActions} />
  const targets = workspaces.map(w => ({ id: 'workspace/' + w.workspaceId, label: w.title || w.path }))
  const menu: MenuEntry[] = []
  const selectedIds: string[] = []
  const checkOne = useCallback((file: Material) => {
    const signal = lifetime.current?.signal
    if (!signal) return
    void run(async () => {
      if ((await recheck(file.id, signal)).state === 'ready') show(undefined)
    })
  }, [run, recheck])
  const count = Number(state !== 'allStates') + Number(origin !== 'sources') + Number(Boolean(workspace))
  if (popup === 'filter') {
    menu.push({ type: 'label', id: 'sort', text: t('sort') },
      ...orders.map(id => ({ id, label: t(id) })), { type: 'separator', id: 'sortEnd' },
      { id: 'state', label: t('state'), submenu: states.map(id => ({ id, label: t(id) })) },
      { type: 'label', id: 'origin', text: t('source') },
      ...sources.map(id => ({ id, label: t(id) })), { type: 'separator', id: 'line' },
      { type: 'label', id: 'group', text: t('group') }, { id: 'workspace/', label: t('workspace') },
      ...targets, { type: 'separator', id: 'end' }, { id: 'reset', label: t('reset'), disabled: !count })
    selectedIds.push(order, origin, state, 'workspace/' + workspace)
  } else if (popup === 'add') {
    menu.push({ id: 'link', label: <span>{t('link')}<span className={css.menuHint}>{t('linkHint')}</span></span>, icon: <IconLinkOutlineRegular /> },
      { id: 'save', label: <span>{t('save')}<span className={css.menuHint}>{t('copyHint')}</span></span>, icon: <IconCopyOutlineRegular /> })
  } else if (popup === 'target') {
    menu.push({ type: 'label', id: 'destination', text: t('choose') }, ...targets)
  } else if (context && popup === 'actions') {
    const file = context.item
    if (unavailable(file)) {
      menu.push({ id: 'recheck', label: t('recheck'), icon: <IconRefreshOutlineRegular /> })
      if (native && file.status?.state === 'missing') menu.push({ id: 'relink', label: t('relink'), icon: <IconLinkOutlineRegular /> })
    } else {
      menu.push({ id: 'new', label: t('new'), icon: <IconNewChatOutlineRegular />,
        ...(targets.length > 1 ? { submenu: targets } : {}) }, { type: 'separator', id: 'file' })
      if (file.path && catalogue?.desktop) menu.push(
        { id: 'open', label: t('open'), icon: <IconRightUpOutlineRegular /> },
        { id: 'reveal', label: t('reveal'), icon: <IconFolderOpenOutlineRegular /> })
      if (file.path) menu.push({ id: 'copy', label: t('save'), icon: <IconCopyOutlineRegular /> })
      menu.push({ id: 'download', label: t('download'), icon: <IconDownloadOutlineRegular /> })
    }
    if (file.path) menu.push({ id: 'copyPath', label: t('copyPath'), icon: <IconCopyOutlineRegular /> })
    if (menu.length) menu.push({ type: 'separator', id: 'manage' })
    menu.push({ id: 'favorite', label: t(file.favorite ? 'unfavorite' : 'favorite'), icon: <span aria-hidden>{file.favorite ? '★' : '☆'}</span> },
      { id: 'info', label: t('details'), icon: <IconInfoOutlineRegular /> })
    const chats = context.chats.filter(id => sessions[id] || archived.includes(id))
    if (chats.length) menu.push({ id: 'source', label: t('sourceChat'), icon: <IconLinkOutlineRegular />,
      ...(chats.length > 1 ? { submenu: chats.map(id => ({
        id: 'session/' + id, label: (sessions[id]?.displayTitle ?? id) + (archived.includes(id) ? ' · ' + t('archived') : ''),
      })) } : {}) })
    menu.push({ type: 'separator', id: 'end' }, { id: 'remove', danger: true, label: t('remove'), icon: <IconTrashOutlineRegular /> })
  }
  const onSelect = useCallback((id: string) => {
    dismiss()
    if (popup === 'filter') {
      const key = orders.find(o => o === id)
      if (key) { sort(key); return }
      if (id === origin || id === 'workspace/' + workspace) return
      resetScope()
      const status = states.find(value => value === id)
      if (status) { setState(status); return }
      const source = sources.find(value => value === id)
      if (source) setOrigin(source)
      else if (id === 'reset') { setState('allStates'); setOrigin('sources'); setWorkspace('') }
      else setWorkspace(id.slice('workspace/'.length))
      return
    }
    if (popup === 'add') { pick(id === 'save'); return }
    if (!context) return
    const file = context.item
    if (id === 'new' || id.startsWith('workspace/')) {
      const target = id === 'new' ? workspaces[0] : workspaces.find(w => 'workspace/' + w.workspaceId === id)
      if (target) sendToDraft(popup === 'target' && managing ? selection : [file], target.workspaceId)
      else fail('noWorkspace')
    } else if (id === 'source' || id.startsWith('session/')) {
      const source = context.chats.find(key => (sessions[key] || archived.includes(key)) && (id === 'source' || id === 'session/' + key))
      if (source) navigate(source)
    } else if (id === 'info') show(file.id)
    else if (id === 'remove') setConfirm([file])
    else if (id === 'relink') pick(false, file.id)
    else if (id === 'download') download(file)
    else if (id === 'recheck') checkOne(file)
    else if (id === 'copyPath' && file.path) {
      void writeClipboard(file.path).then((success) => {
        channel.notify({ text: t(success ? 'copied' : 'clipboardFailed'), failed: !success })
      }).catch(() => { fail('clipboardFailed') })
    } else if (id === 'copy') guard([file], () => { act(file, 'copy') }, true)
    else if (id === 'open' || id === 'reveal' || id === 'favorite') act(file, id)
  }, [dismiss, popup, origin, workspace, resetScope, managing, selection, pick, context, workspaces,
    sendToDraft, sessions, archived, navigate, download, act, checkOne, channel, t, guard])
  const noFiles = !entries.length
  const narrowed = Boolean(count || query.trim())
  let emptyKey: Label = 'noType'
  if (noFiles) emptyKey = 'empty'
  else if (narrowed) emptyKey = 'noMatch'
  else if (tab === 'favorite') emptyKey = 'noFavorites'
  const emptyAction = narrowed ? 'reset' : 'viewAll'
  const openPreviewOriginal = item?.path && catalogue?.desktop ? openOriginal : undefined
  const problem = error ?? (catalogue?.failed ? 'partial' : undefined)
  const detailActions = info && (!renderer(info.item) || unavailable(info.item))
  const downloadInfo = useCallback(() => { if (info) download(info.item) }, [info, download])
  const locateInfo = useCallback(() => { if (info) pick(false, info.item.id) }, [info, pick])
  const openInfo = useCallback(() => { if (info) act(info.item, 'open') }, [info, act])
  const removeInfo = useCallback(() => {
    if (info) { show(undefined); setConfirm([info.item]) }
  }, [info])
  const copies = confirm?.filter(f => f.mode === 'copy').length ?? 0
  const blocked = selection.some(unavailable)
  const ingest = useCallback((files: File[], copy: boolean, link?: MaterialId, folders = 0) => {
    if (!files.length || busy) return
    setReplacement(undefined)
    setFallback(undefined)
    if (!copy && files.some(file => !canLink(file))) {
      if (link) fail('cannotLink')
      else setFallback({ files, folders })
      return
    }
    void run(async () => {
      const known = new Set(entries.map(r => r.item.id))
      const failures: string[] = []
      let added = 0
      let duplicates = 0
      for (const file of files) {
        if (lifetime.current?.signal.aborted) return
        try {
          const { id } = await add(file, copy, link)
          if (!id) throw new MaterialError('Missing material id', 'MATERIAL_INVALID_RESPONSE')
          if (known.has(id)) duplicates++
          else { known.add(id); added++ }
        } catch (error) {
          console.debug('Material import failed', error)
          failures.push(file.name)
        }
      }
      if (added || duplicates) { show(undefined); reset() }
      refresh(n => n + 1)
      const parts = [t('addedFiles') + ' ' + String(added)]
      if (duplicates) parts.push(t('exists') + ' ' + String(duplicates))
      if (folders) parts.push(t('foldersSkipped') + ' ' + String(folders))
      if (failures.length) {
        parts.push(t('importFailed') + ' ' + String(failures.length))
        setReport({ summary: parts.join(' · '), failures })
      } else channel.notify({ text: parts.join(' · ') })
    })
  }, [busy, entries, channel, reset, run, t])
  const viewIssues = useCallback(() => {
    reset(); setState('issues')
  }, [reset])
  const ignoreIssues = useCallback(() => {
    setIgnore(true)
  }, [])
  const resetState = useCallback(() => {
    resetScope(); setState('allStates')
  }, [resetScope])
  const removeIssues = useCallback(() => {
    setConfirm(filtered.map(r => r.item))
  }, [filtered])
  const checkCurrent = useCallback(() => {
    if (!item) return
    checkOne(item)
  }, [checkOne, item])
  const removeCurrent = useCallback(() => {
    if (!item) return
    setConfirm([item])
  }, [item])
  const cancelReplacement = useCallback(() => {
    setReplacement(undefined)
  }, [])
  const acceptReplacement = useCallback(() => {
    if (!replacement) return
    ingest([replacement.file], false, replacement.original.id)
  }, [ingest, replacement])
  const cancelFallback = useCallback(() => {
    setFallback(undefined)
  }, [])
  const saveFallback = useCallback(() => {
    if (!fallback) return
    ingest(fallback.files, true, undefined, fallback.folders)
  }, [fallback, ingest])
  const dismissReport = useCallback(() => {
    setReport(undefined)
  }, [])
  const dismissConflict = useCallback(() => {
    setConflict(undefined)
  }, [])
  const continueLatest = useCallback(() => {
    if (!conflict) return
    setConflict(undefined); conflict.proceed()
  }, [conflict])
  const recheckInfo = useCallback(() => {
    if (!info) return
    checkOne(info.item)
  }, [checkOne, info])
  const canDrop = !picking && !reading && !busy && !archive && !confirm && !details
    && !conflict && !skipped && !fallback && !report && !replacement
  const dragging = drag !== undefined
  useEffect(() => {
    if (!dragging) return
    if (!canDrop) { setDrag(undefined); return }
    const leave = () => { setDrag(undefined) }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      leave()
    }
    // Keep the drop zone mounted until its local handler reads the transfer.
    const outside = (event: DragEvent) => {
      if (!(event.target instanceof Node) || !surface.current?.contains(event.target)) leave()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('dragend', leave, true)
    window.addEventListener('drop', outside, true)
    window.addEventListener('blur', leave)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('dragend', leave, true)
      window.removeEventListener('drop', outside, true)
      window.removeEventListener('blur', leave)
    }
  }, [dragging, canDrop])
  function zone(event: ReactDragEvent<HTMLDivElement>) {
    if (!native) return 'save'
    const target = event.target
    // The initial drag can still target the list underneath the newly mounted overlay.
    const direct = target instanceof Element && target.closest<HTMLElement>('[data-zone]')
    const hit = direct || document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-zone]')
    if (hit && event.currentTarget.contains(hit)) return hit.dataset.zone === 'link' ? 'link' : 'save'
    return 'over'
  }
  function hover(event: ReactDragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.stopPropagation()
    if (!canDrop) { event.dataTransfer.dropEffect = 'none'; return }
    event.dataTransfer.dropEffect = 'copy'
    setDrag(zone(event))
  }
  return <div ref={surface} className={css.surface} data-picker={picking}
    onDragEnter={hover} onDragOver={hover}
    onDragLeave={(event) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDrag(undefined)
    }}
    onDrop={(event) => {
      event.preventDefault()
      event.stopPropagation()
      setDrag(undefined)
      if (!canDrop || !event.dataTransfer.types.includes('Files')) return
      const target = zone(event)
      if (target === 'over') return
      const items = Array.from(event.dataTransfer.items).filter(item => item.kind === 'file')
      const files = Array.from(event.dataTransfer.files)
      const accepted = files.filter((_, i) => {
        const item = items.at(i)
        return typeof item?.webkitGetAsEntry !== 'function' || !item.webkitGetAsEntry()?.isDirectory
      })
      const folders = files.length - accepted.length
      if (!accepted.length) {
        channel.notify({ text: t(folders ? 'folders' : 'failed'), failed: true })
        return
      }
      ingest(accepted, target === 'save', undefined, folders)
    }}>
    {drag && canDrop && <div className={css.drop} data-native={native} role="status">
      {native && <DropZone mode="link" active={drag === 'link'} t={t} />}
      <DropZone mode="save" active={drag === 'save'} t={t} />
    </div>}
    <div className={css.browser} inert={reading} aria-hidden={reading || undefined}>
      <div className={css.header}>
        {!picking && <h1 className={css.title}>{t('title')}</h1>}
        <label className={css.search}><IconSearchOutlineRegular size={16} />
          <input ref={search} type="search" className={css.query} value={query} onChange={(event) => { resetScope(); setQuery(event.target.value) }}
            placeholder={t('search')} aria-label={t('search')} />
        </label>
        {!picking && addButton(true)}
      </div>
      <div className={css.tools}>
        <div className={css.tabs}>{categoryKeys.map(value =>
          <Pill className={css.tab} key={value} active={tab === value} aria-pressed={tab === value}
            value={value} onClick={chooseTab}>{t(value)}</Pill>)}</div>
        <Button size="sm" className={css.filter} icon={<IconSlidersTwoOutlineRegular size={16} />}
          aria-label={t('filter')} title={t('filter')} aria-expanded={popup === 'filter'}
          onClick={toggleFilter}>
          <span className={css.filterText}>{t('filter')}</span>{count > 0 && count}
        </Button>
        <Button size="sm" className={css.icon} title={t('refresh')} aria-label={t('refresh')} disabled={busy || loading}
          onClick={reload}
          icon={<IconRefreshOutlineRegular className={loading ? css.spin : undefined} size={16} />} />
        {!picking && <div className={css.modes}>{(['grid', 'list'] as const).map(mode =>
          <Tooltip key={mode} label={t(mode)} side="bottom" portal>
            <Button size="sm" className={css.icon} value={mode} aria-label={t(mode)} aria-pressed={layout === mode}
              onClick={switchView} icon={mode === 'list' ? <IconFlatListOutlineRegular size={16} /> :
                <span aria-hidden className={css.tiles}><i /><i /><i /><i /></span>} />
          </Tooltip>)}</div>}
      </div>
      {issues.length > 0 && !ignore && state === 'allStates' && !picking && <div className={css.notice} role="status">
        <IconInfoOutlineRegular />{issues.length} {t('affected')}
        <Button size="sm" onClick={viewIssues}>{t('seeIssues')}</Button>
        <Button size="sm" aria-label={t('close')} icon={<IconCloseOutlineRegular />} onClick={ignoreIssues} />
      </div>}
      {state !== 'allStates' && <div className={css.alert}>
        <Button size="sm" onClick={resetState} icon={<IconCloseOutlineRegular />}>{t(state)}</Button>
        {!picking && state !== 'ready' && filtered.length > 0 &&
          <Button size="sm" disabled={busy} onClick={removeIssues}>{t('removeIssues')}</Button>}
      </div>}
      {catalogue?.indexing && <div className={css.sub} role="status">{t('history')}</div>}
      {problem && <div className={noFiles ? css.blank : css.alert} role="alert">{t(problem)}
        <Button size="sm" disabled={busy} onClick={retry}>{t('retry')}</Button>
      </div>}
      {(!catalogue || (noFiles && catalogue.indexing)) && !problem && <div aria-label={t('loading')} className={css.skeleton}
        data-returning={!catalogue && previousView !== undefined} />}
      {catalogue && !filtered.length && !(noFiles && (problem || catalogue.indexing)) && <div className={css.blank}>
        {narrowed ? <IconSearchOutlineRegular size={34} /> : <IconLayersOutlineRegular size={36} />}
        <h2>{t(emptyKey)}</h2>
        {noFiles ? <><span>{t('guidance')}</span>{!picking && addButton(false)}</>
          : <Button variant="outline" onClick={reset}>{t(emptyAction)}</Button>}
      </div>}
      <div ref={scroll} className={css.list} data-grid={grid} data-managing={managing}>
        {filtered.length > 0 && <div className={css.window} style={{ height: virtual.getTotalSize(), paddingTop: groups[0]?.start ?? 0 }}>
          {groups.map(group => <div key={group.key} ref={virtual.measureElement} data-index={group.index} className={css.line}
            data-viewport={virtual.range && group.index >= virtual.range.startIndex && group.index <= virtual.range.endIndex}>
            {filtered.slice(group.index * width, group.index * width + width).map(({ item: file, source, chats }) => {
              const checked = selectedKeys.has(file.id)
              const active = checked || file === item || file.id === menuId
              let by: Label = 'manual'
              let sourceHint: Label = 'manualHint'
              let SourceIcon = IconFolderCloseRegular
              if (source === 'submitted') {
                by = 'me'; sourceHint = 'meHint'; SourceIcon = IconUserOutlineRegular
              } else if (source === 'delivered') {
                by = 'ai'; sourceHint = 'aiHint'; SourceIcon = IconSparkleRegular
              }
              return <div key={file.id} data-material={file.id} data-selected={active} data-checked={checked}
                data-unavailable={unavailable(file)} className={css.row}
                onContextMenu={(event) => {
                  if (picking) return
                  event.preventDefault()
                  event.stopPropagation()
                  if (!managing) trigger(event, 'actions', file, true)
                }}>
                {!picking && <button type="button" className={css.tick} aria-pressed={checked}
                  aria-label={t('select') + ' ' + file.name} disabled={busy} onClick={(event) => { mark(file, event.shiftKey) }}>
                  <span>{checked && <IconCheckOutlineRegular size={14} />}</span>
                </button>}
                <FileButton key={grid ? catalogue?.thumbnailScope : 'list'} file={file} by={by} order={order} now={now}
                  t={t} schedule={grid ? schedule : undefined} picking={picking} checked={checked}
                  managing={managing} mark={mark} inspectFile={inspectFile} last={last}
                  aria-pressed={managing || picking ? checked : file === item}
                  disabled={busy || (picking && unavailable(file) && !checked)} />
                {!grid && !managing && !picking && chats.length > 1 && <Button size="sm" className={css.related} value={file.id} onClick={seeChats}>
                  {chats.length} {t('chats')}</Button>}
                {!grid && <span className={css.source} title={t(sourceHint)}>
                  <SourceIcon />
                  {t(by)}
                </span>}
                {!picking && !managing && more(file)}
              </div>
            })}
          </div>)}
        </div>}
      </div>
      {!picking && !reading && catalogue && <div className={css.batch}>
        <UndoNotice key={catalogue.thumbnailScope} t={t} queue={catalogue.removals} onRestore={onRestore} />
        {managing && <>
          <div className={css.pill}>
            <span aria-live="polite">{t('selected')} {selection.length} {t('count')}</span>
            <Button size="sm" variant="primary" className={css.create} disabled={busy || blocked}
              icon={<IconNewChatOutlineRegular />} onClick={start}>{t('chat')}</Button>
            <Button size="sm" disabled={busy || selection.every(unavailable)}
              icon={<IconDownloadOutlineRegular />} onClick={saveSelection}>{t('get')}</Button>
            <Button size="sm" className={css.discard} disabled={busy}
              icon={<IconTrashOutlineRegular />} onClick={removeSelection}>{t('discard')}</Button>
            <Tooltip label={t('deselect')} side="top" portal>
              <Button size="sm" disabled={busy} aria-label={t('deselect')} onClick={clear} icon={<IconCloseOutlineRegular />} />
            </Tooltip>
          </div>
          {blocked && <span role="status" className={css.explain}>{t('unavailableSelection')}</span>}
        </>}
      </div>}
      {picking && <div className={css.footer}><span>{t('selected')} {selected.length}</span>
        <Button disabled={busy} onClick={close}>{t('cancel')}</Button>
        <Button variant="primary" disabled={!selected.length || busy} onClick={addSelected}>{t('insert')}</Button>
      </div>}
    </div>
    {item && !picking && <section className={css.preview} data-photo={photo} data-gallery={photo && images.length > 1 && imageIndex >= 0}
      aria-label={t(photo ? 'photo' : 'preview')}
      onMouseDown={(event) => { if (event.button === 3) event.preventDefault() }}
      onAuxClick={(event) => {
        if (event.button === 3) { event.preventDefault(); hide() }
      }}>
      <div className={css.bar}>
        {!photo && <>
          <Button size="sm" ref={backButton} aria-label={t('backToLibrary')} className={css.back}
            icon={<IconChevronLeftOutlineRegular />} onClick={hide}><span>{t('back')}</span></Button>
          <FileTypeIcon size={20} path={item.name} />
        </>}
        <strong title={item.name} className={css.ellipsis}>{item.name}</strong>
        {!photo && <span className={css.readOnly}>{t('readOnly')}</span>}
        <span className={css.spacer} />
        {!unavailable(item) && <>
          <Tooltip label={t('download')} side="bottom" portal>
            <Button size="sm" className={css.icon} aria-label={t('download')} disabled={busy}
              onClick={downloadCurrent} icon={<IconDownloadOutlineRegular size={17} />} />
          </Tooltip>
          <Button size="sm" variant="primary" className={css.start} disabled={busy} onClick={start}>{t('chat')}</Button>
        </>}
        {more(item)}
        {photo && <Button ref={backButton} className={css.icon} size="sm" aria-label={t('dismissPhoto')} title={t('dismissPhoto')}
          onClick={hide} icon={<IconCloseOutlineRegular />} />}
      </div>
      {error && !confirm && !info && <div className={css.notice} role="alert">{t(error)}</div>}
      {changed && !unavailable(item) && <div className={css.notice} role="status">
        {t('changed')}<Button size="sm" variant="outline" onClick={reload}>{t('reload')}</Button>
      </div>}
      <div className={css.reader}>
        {unavailable(item) ? <div className={css.blank}>{reason(item)}
          <span>{t(inactiveHint(item))}</span>
          <div className={css.actions}>
            <Button disabled={busy} onClick={checkCurrent}>{t('recheck')}</Button>
            <Button disabled={busy} onClick={removeCurrent}>{t('remove')}</Button>
            {native && item.status?.state === 'missing' && <Button variant="outline" onClick={relink}>{t('relink')}</Button>}
          </div>
        </div> : <Preview onVersion={onVersion} closePhoto={hide} key={`${item.id}/${readerRevision}`} t={t} item={item} renderFactorySlot={renderFactorySlot}
          download={downloadCurrent} openOriginal={openPreviewOriginal} />}
      </div>
      {photo && images.length > 1 && imageIndex >= 0 && <div className={css.gallery}>
        <Button size="sm" className={css.icon} disabled={imageIndex === 0} onClick={previous}
          title={t('previous')} aria-label={t('previous')} icon={<IconChevronLeftOutlineRegular />} />
        <span aria-live="polite">{imageIndex + 1} / {images.length}</span>
        <Button size="sm" className={css.icon} disabled={imageIndex === images.length - 1} onClick={next}
          title={t('next')} aria-label={t('next')} icon={<IconChevronRightOutlineRegular />} />
      </div>}
    </section>}
    {popup && <Menu key={popup + (menuId ?? '')} open portal autoFocus contextual={Boolean(point)} align={point ? 'start' : 'end'}
      anchor={null} anchorRef={point ? undefined : anchor} anchorPoint={point} items={menu} selectedIds={selectedIds}
      onSelect={onSelect} onClose={dismiss} />}
    <input hidden type="file" ref={filePicker} onChange={(event) => {
      const { copy, replace: link } = intake.current
      const files = Array.from(event.target.files ?? [])
      event.target.value = ''
      if (link) {
        const original = entries.find(r => r.item.id === link)?.item
        const file = files[0]
        if (!original || !file || files.length !== 1) { fail('failed'); return }
        if (file.name !== original.name) { setReplacement({ file, original }); return }
      }
      ingest(files, copy, link)
    }} />
    <DownloadDialog job={job} t={t} />
    {replacement && <Modal open title={t('confirmLink')} closeLabel={t('close')} onClose={cancelReplacement}
      footer={<><Button onClick={cancelReplacement}>{t('cancel')}</Button>
        <Button variant="primary" onClick={acceptReplacement}>{t('relink')}</Button></>}>
      <p>{t('different')}</p><p className={css.path}>{replacement.original.name} → {replacement.file.name}</p>
    </Modal>}
    {fallback && <Modal open title={t('add')} closeLabel={t('close')} onClose={cancelFallback}
      footer={<><Button onClick={cancelFallback}>{t('cancel')}</Button>
        <Button variant="primary" onClick={saveFallback}>{t('save')}</Button></>}>
      <p>{t('cannotLink')}</p>
    </Modal>}
    {report && <Modal open title={t('importSummary')} closeLabel={t('close')} onClose={dismissReport}>
      <p>{report.summary}</p><p>{t('failed')}</p>
      <div className={css.names}>{report.failures.map((name, index) => <div key={name + String(index)}>{name}</div>)}</div>
    </Modal>}
    {conflict && <Modal open title={t('conflict')} closeLabel={t('close')} onClose={dismissConflict}
      footer={<><Button onClick={dismissConflict}>{t('cancel')}</Button>
        <Button variant="outline" onClick={reload}>{t('reload')}</Button>
        <Button variant="primary" onClick={continueLatest}>
          {t(conflict.copy ? 'latestCopy' : 'latest')}</Button></>}>
      <strong className={css.path}>{item?.name}</strong><p>{t('conflictHint')}</p>
    </Modal>}
    {confirm && <Modal open title={t('remove') + ' (' + String(confirm.length) + ')'} closeLabel={t('close')} onClose={cancelRemoval}
      footer={<><Button disabled={busy} onClick={cancelRemoval}>{t('cancel')}</Button>
        <Button variant="primary" className={css.danger} disabled={busy} onClick={remove}>
          {t(copies ? 'removeCopy' : 'remove')}</Button></>}>
      <div className={css.names}>{confirm.map(f => <div key={f.id}>{f.name} · {t(f.mode)}</div>)}</div>
      <p>{t('keep')}</p>
      {copies > 0 && <p className={css.warn}>{t('copies')} ({copies})</p>}
      {error && <p role="alert">{t(error)}</p>}
    </Modal>}
    {info && <Modal open title={t('details')} closeLabel={t('close')} onClose={closeDetails}>
      <strong className={css.path}>{info.item.name}</strong>
      {detailActions && <>
        <p role="status">{unavailable(info.item) ? reason(info.item) : t('unsupported')}</p>
        <div className={css.actions}>
          {unavailable(info.item) && <><span>{t(inactiveHint(info.item))}</span>
            <Button disabled={busy} onClick={recheckInfo}>{t('recheck')}</Button></>}
          {unavailable(info.item) ? native && info.item.status?.state === 'missing' &&
            <Button disabled={busy} variant="outline" onClick={locateInfo}>{t('relink')}</Button> : <>
            <Button disabled={busy} variant="primary" onClick={downloadInfo}>{t('download')}</Button>
            {info.item.path && catalogue?.desktop && <Button disabled={busy} onClick={openInfo}>{t('open')}</Button>}
          </>}
          <Button disabled={busy} onClick={removeInfo}>{t('remove')}</Button>
        </div>
        {error && <p role="alert">{t(error)}</p>}
      </>}
      <p>{t(info.type)} · {size(info.item.bytes)} · {t(info.item.mode)}</p>
      <dl className={css.facts}>
        <dt>{t('source')}</dt><dd>{t(info.source)}</dd>
        <dt>{t('first')}</dt><dd>{new Date(info.item.firstTime).toLocaleString()}</dd>
        <dt>{t('time')}</dt><dd>{new Date(info.item.time).toLocaleString()}</dd>
        {info.item.status?.modified !== undefined && <><dt>{t('modified')}</dt><dd>{new Date(info.item.status.modified).toLocaleString()}</dd></>}
        {info.item.path && <><dt>{t('location')}</dt><dd>{info.item.path}</dd></>}
        {info.item.aliases.length > 0 && <><dt>{t('aliases')}</dt><dd>{info.item.aliases.join(', ')}</dd></>}
      </dl>
      <p className={css.sub}>{t(info.item.path ? 'hint' : 'saveHint')}</p>
      {info.chats.length > 0 && <strong>{t('related')} ({info.chats.length})</strong>}
      {info.chats.map(id => <div className={css.chat} key={id}>
        {sessions[id] || archived.includes(id)
          ? <Button value={id} onClick={goToSource}><span className={css.ellipsis}>{sessions[id]?.displayTitle ?? id}</span></Button>
          : t('noSource')}
        {archived.includes(id) && <span className={css.sub}>{t('archived')}</span>}
        {info.origins.filter(o => o.session === id).map(o => <div className={css.sub} key={o.source}>
          {t(o.source)} · {new Date(o.time).toLocaleString()}</div>)}
      </div>)}
    </Modal>}
    {archive && <Modal open title={t('archived')} closeLabel={t('close')} onClose={dismissArchive}
      footer={<><Button disabled={busy} onClick={dismissArchive}>{t('cancel')}</Button>
        <Button variant="primary" disabled={busy} onClick={restoreChat}>{t('restoreChat')}</Button></>}>
      <strong>{sessions[archive]?.displayTitle ?? archive}</strong>
      <p>{t('archiveHint')}</p>
      {error && <p role="alert">{t(error)}</p>}
    </Modal>}
  </div>
}

function DropZone({ mode, active, t }: Labels & { mode: 'link' | 'save'; active: boolean }) {
  const link = mode === 'link'
  const Icon = link ? IconLinkOutlineRegular : IconCopyOutlineRegular
  return <div data-zone={mode} data-active={active}>
    <span className={css.dropArt} aria-hidden="true">
      <span className={css.dropPage} />
      <span className={css.dropBadge}><Icon size={24} /></span>
    </span>
    <strong className={css.dropTitle}>
      <span aria-hidden={active}>{t(link ? 'linkTitle' : 'copyTitle')}</span>
      <span aria-hidden={!active}>{t(link ? 'dropLink' : 'dropCopy')}</span>
    </strong>
    <span className={css.dropHint}>{t(link ? 'dropLinkHint' : 'dropCopyHint')}</span>
  </div>
}
