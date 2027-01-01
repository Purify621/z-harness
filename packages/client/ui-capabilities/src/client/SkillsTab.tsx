/** Settings “技能” tab: view the discovered catalog, edit the user-owned
 * root, toggle skills on/off, open their folders, and manage the custom
 * skill repositories (local paths and GitHub checkouts) feeding the catalog.
 * Pure presentation-layer — data arrives through props. */

import { zipSync } from 'fflate/browser'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactElement } from 'react'
import { Button, Menu, Modal, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SkillSources, type SourceOption } from './SkillSources.tsx'
import { Choice } from './Choice.tsx'
import { FeedbackToast, useFeedback } from './FeedbackToast.tsx'
import { IconRefresh, IconSkill } from './icons.ts'
import { MarkdownPreview } from './MarkdownPreview.tsx'
import { mcpErrorKey } from './mcp-error.ts'
import { CapabilitiesClientError } from './errors.ts'
import type { ImportOutcomeView, ImportRequest, OpenTarget, Translate, WorkspaceItemView } from './index.ts'

/** One registered skill repository as the roots route reports it. */
export interface RootRowView {
  id: string
  kind: 'local' | 'git'
  label: string
  url?: string
  ref?: string
  path?: string
  roots: string[]
  materialDir?: string
  addedAt: number
  /** False once one of its scan roots vanished from disk. */
  live: boolean
}

/** One skill as the host reports it (plus the flags the route adds). */
export interface SkillRowView {
  name: string
  description: string
  whenToUse?: string
  sourceInvocation?: SkillRowView['invocation']
  invocation: { modelInvocable: boolean; userInvocable: boolean }
  source: string
  provider: string
  editable: boolean
  /** Only user-root skills can be deleted (the delete route removes one
   * directory under $DSH_HOME/skills); other editable sources just save. */
  removable: boolean
  /** Built-in skills can be copied into the user root. */
  copyable?: boolean
  /** The skill's folder when it lives on disk (drives open-folder). */
  dir?: string
  /** File-backed skills can be enabled/disabled through the policy route. */
  policyEditable: boolean
  /** Set for cataloged foreign-agent skills (drives the source label). */
  agent?: string
  agentLabel?: string
  usage?: { count: number; last: number }
  shadowedCount?: number
  product?: {
    id: string
    name: string
    title?: string
    version: string
    servers: string[]
    kind?: 'query' | 'analysis' | 'write'
    services?: Array<{ serverName: string; state: string; lastError?: string }>
  }
}

/** Options threading the selected workspace through to the routes. */
export interface WorkspaceScope {
  workspace?: string
}

export interface SkillsInjected {
  pickFolder?: (() => Promise<string | null>) | undefined
  pathFor?: ((file: File) => string) | undefined
  sources?(): Promise<{ sources: SourceOption[] }>
  saveSource?(id: string, value: SourceOption['value']): Promise<{ sources: SourceOption[] }>
  list(options?: WorkspaceScope): Promise<{ skills: SkillRowView[] }>
  get(name: string, options?: WorkspaceScope): Promise<{ content: string; preview: string }>
  save(input: {
    name: string
    description: string
    whenToUse?: string
    modelInvocable: boolean
    userInvocable: boolean
    content: string
    workspace?: string
  }): Promise<{ ok: boolean }>
  remove(name: string): Promise<{ ok: boolean }>
  policy(names: string[], enabled: boolean, options?: WorkspaceScope): Promise<{ ok: boolean }>
  open(target: OpenTarget): Promise<{ ok: boolean }>
  copy(name: string, options?: WorkspaceScope): Promise<{ ok: boolean; name: string }>
  roots(): Promise<{ roots: RootRowView[] }>
  addRoot(input: { kind: 'local' | 'git'; path?: string; url?: string }): Promise<{ ok: boolean; root: RootRowView }>
  removeRoot(id: string): Promise<{ ok: boolean }>
  workspaces(): Promise<{ supported: boolean; items: WorkspaceItemView[] }>
  importSkills(input: ImportRequest): Promise<ImportOutcomeView>
}

/** Editor dialog state; null when closed. */
interface EditorState {
  preview?: string
  mode: 'create' | 'edit' | 'view'
  name: string
  description: string
  whenToUse: string
  modelInvocable: boolean
  userInvocable: boolean
  content: string
}

const SOURCE_KEYS: Record<string, string> = {
  'project-dsh': 'sourceProjectDsh',
  'project-agents': 'sourceProjectAgents',
  'user-dsh': 'sourceUserDsh',
  'user-agents': 'sourceUserAgents',
  runtime: 'sourceRuntime',
  bundled: 'sourceBundled',
  product: 'sourceProduct',
  custom: 'sourceCustom',
}

function skillEnabled(skill: SkillRowView): boolean {
  return skill.invocation.modelInvocable || skill.invocation.userInvocable
}

/** Status tag for the invocation policy; undefined = default (both allowed). */
function policyTag(skill: SkillRowView): { key?: string; off: boolean } {
  const { modelInvocable, userInvocable } = skill.invocation
  if (!modelInvocable && !userInvocable) return { key: 'skillDisabled', off: true }
  if (!modelInvocable) return { key: 'skillUserOnly', off: false }
  if (!userInvocable) return { key: 'skillModelOnly', off: false }
  return { off: false }
}

/** Add-repository form state; null when the form is collapsed. */
interface AddRootState {
  kind: 'local' | 'git'
  value: string
}

/** Import dialog state; null when closed. */
interface ImportState {
  kind: 'zip' | 'folder' | 'file'
  path: string
  files: File[]
  dest: 'user' | 'workspace'
  destId: string
  conflict: 'skip' | 'overwrite'
}

/** ZIP upload bound mirrors the server (32 MiB archive). */
const ZIP_MAX_BYTES = 32 * 1024 * 1024

/** Read a picked File as the base64 payload the import route expects. */
function readZipBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const text = reader.result
      if (typeof text !== 'string') {
        reject(new CapabilitiesClientError('file read failed', 'CAPABILITIES_FILE_READ_FAILED'))
        return
      }
      const comma = text.indexOf(',')
      resolve(comma >= 0 ? text.slice(comma + 1) : text)
    }
    reader.onerror = () => { reject(new CapabilitiesClientError('file read failed', 'CAPABILITIES_FILE_READ_FAILED')) }
    reader.readAsDataURL(file)
  })
}

/** Browser uploads use the existing ZIP staging and validation route. */
async function importSource(state: ImportState, t: Translate): Promise<ImportRequest['source']> {
  if (state.kind !== 'zip' && !state.files.length) return { kind: state.kind, path: state.path.trim() }
  let archive: Blob
  if (state.kind === 'zip') {
    const file = state.files.at(0)
    if (!file) throw new CapabilitiesClientError(t('importPickZip'), 'CAPABILITIES_IMPORT_PICK_ZIP')
    archive = file
  } else {
    const files: Array<readonly [string, Uint8Array]> = []
    for (const file of state.files) {
      const key = state.kind === 'folder' ? file.webkitRelativePath : file.name
      files.push([key, new Uint8Array(await file.arrayBuffer())])
    }
    const entries = Object.fromEntries(files)
    archive = new Blob([new Uint8Array(zipSync(entries, { level: 0 }))])
  }
  if (archive.size > ZIP_MAX_BYTES) throw new CapabilitiesClientError(t('zipTooLarge'), 'CAPABILITIES_IMPORT_ZIP_TOO_LARGE')
  return { kind: 'zip', data: await readZipBase64(archive) }
}

const kindLabel = {
  query: 'skillKindQuery',
  analysis: 'skillKindAnalysis',
  write: 'skillKindWrite',
} as const

function serviceWarning(state: string): string {
  if (state === 'waiting') return 'serviceWaiting'
  if (state === 'disabled') return 'serviceDisabled'
  if (state === 'reconnecting') return 'serviceReconnecting'
  if (state === 'connecting') return 'serviceConnecting'
  return 'serviceUnavailable'
}

/** One catalog card; Button handlers stay stable via useCallback. */
function linkedServiceState(skill: SkillRowView): string | undefined {
  const services = skill.product?.services
  if (!services?.length) return undefined
  if (services.some(item => item.state === 'disabled' || item.state === 'shadowed')) return 'disabled'
  if (services.some(item => item.state === 'failed' || item.state === 'unavailable')) return 'failed'
  if (services.some(item => item.state === 'waiting-credentials' || item.state === 'waiting-authorization')) return 'waiting'
  if (services.some(item => item.state === 'reconnecting')) return 'reconnecting'
  if (services.some(item => item.state === 'connecting')) return 'connecting'
  return undefined
}

function SkillCard(props: {
  skill: SkillRowView
  t: Translate
  busy: boolean
  sourceLabel: string
  selected: boolean
  selecting: boolean
  groupedWarning: boolean
  select: (skill: SkillRowView) => void
  onOpen: (skill: SkillRowView, edit?: boolean) => void
  onDelete: (name: string) => void
  onToggle: (skill: SkillRowView) => void
  onOpenFolder: (skill: SkillRowView) => void
  onCopy: (skill: SkillRowView) => void
  onOpenMcp?: (name: string) => void
}): ReactElement {
  const { skill, t, busy, sourceLabel, onOpen, onDelete, onToggle, onOpenFolder, onCopy } = props
  const tag = policyTag(skill)
  const service = linkedServiceState(skill)
  const target = skill.product?.services?.find(item => item.state === 'disabled' || item.state === 'shadowed')
    ?? skill.product?.services?.find(item => item.state !== 'connected')
  const [menu, setMenu] = useState(false)
  const closeMenu = useCallback((): void => { setMenu(false) }, [])
  const toggleMenu = useCallback((): void => { setMenu(open => !open) }, [])
  const selectMenu = useCallback((id: string): void => {
    setMenu(false)
    if (id === 'edit') onOpen(skill, true)
    if (id === 'copy') onCopy(skill)
    if (id === 'folder') onOpenFolder(skill)
    if (id === 'delete') onDelete(skill.name)
  }, [onCopy, onDelete, onOpen, onOpenFolder, skill])
  const items = [
    ...(skill.editable ? [{ id: 'edit', label: t('edit') }] : []),
    ...(skill.copyable ? [{ id: 'copy', label: t('copyAsPersonal') }] : []),
    ...(skill.dir ? [{ id: 'folder', label: t('openFolder') }] : []),
    ...(skill.removable ? [{ id: 'delete', label: t('delete'), danger: true }] : []),
  ]
  return (
    <li className="dpc-card dpc-skill" data-locked={service === 'disabled' || undefined}>
      <button type="button" className="dpc-hit" disabled={busy || (props.selecting && !skill.policyEditable)}
        onClick={() => { if (props.selecting) props.select(skill); else onOpen(skill) }}>
        <span className="dpc-cardTop">
          <strong className="dpc-cardTitle" title={skill.name}>{skill.product?.title ?? skill.name}</strong>
          {sourceLabel !== '' && <span className="dpc-tag" data-kind="source">{sourceLabel}</span>}
          {skill.product?.kind && <span className="dpc-tag">{t(kindLabel[skill.product.kind])}</span>}
        </span>
        <span className="dpc-cardDesc" title={skill.description}>{skill.description}</span>
        {!props.groupedWarning && service && (service === 'disabled' || skillEnabled(skill)) && <span className="dpc-formError">{t(serviceWarning(service))}</span>}
      </button>
      <div className="dpc-cardRow">
        {!props.groupedWarning && target && service && props.onOpenMcp && <button type="button" className="dpc-link" onClick={() => props.onOpenMcp?.(target.serverName)}>{t('viewServer')}</button>}
        {tag.key && <span className="dpc-tag" data-kind={tag.off ? 'off' : undefined}>{t(tag.key)}</span>}
        {props.selecting ? (
          <input type="checkbox" aria-label={skill.name} checked={props.selected} disabled={busy || !skill.policyEditable} onChange={() => { props.select(skill) }} />
        ) : <>
          {skill.policyEditable && (
            <button
              type="button"
              className="dpc-switch"
              role="switch"
              aria-checked={skill.invocation.modelInvocable || skill.invocation.userInvocable}
              aria-label={t('toggleSkill') + ' ' + skill.name}
              title={t('toggleSkillHint')}
              disabled={busy}
              onClick={() => { onToggle(skill) }}
            >
              <span className="dpc-switchKnob" />
            </button>
          )}
          {items.length > 0 && <Menu portal align="end" autoFocus open={menu} onClose={closeMenu}
            anchor={<Button size="sm" variant="ghost" disabled={busy} aria-expanded={menu} aria-label={t('more') + ' ' + skill.name} onClick={toggleMenu}>⋯</Button>}
            items={items} onSelect={selectMenu} />}
        </>}
      </div>
    </li>
  )
}

/** One custom-repository row; Button delete uses a stable handler. */
function RootRow(props: {
  root: RootRowView
  t: Translate
  rootBusy: boolean
  onOpenFolder: (root: RootRowView) => void
  onDelete: (id: string) => void
}): ReactElement {
  const { root, t, rootBusy, onOpenFolder, onDelete } = props
  const remove = useCallback((): void => { onDelete(root.id) }, [onDelete, root.id])
  return (
    <li className="dpc-root">
      <span className="dpc-tag" data-kind="source">{root.kind === 'git' ? t('githubLabel') : t('rootLocal')}</span>
      <strong className="dpc-rootLabel" title={root.kind === 'git' ? root.url : root.path}>{root.label}</strong>
      <span className="dpc-rootPath">{root.kind === 'git' ? root.url : root.path}</span>
      {!root.live && <span className="dpc-tag" data-kind="off">{t('rootStale')}</span>}
      <span className="dpc-spacer" />
      <button type="button" className="dpc-link" onClick={() => { onOpenFolder(root) }}>{t('openFolder')}</button>
      <Button variant="ghost" size="sm" disabled={rootBusy} onClick={remove}>{t('delete')}</Button>
    </li>
  )
}

export function SkillsTab(props: {
  t: Translate
  injected: SkillsInjected
  active?: boolean
  moduleTarget?: { id: string } | undefined
  onOpenMcp?: (name: string) => void
}): ReactElement {
  const { t, injected } = props
  const [sourcePage, setSourcePage] = useState<SourceOption[] | 'loading' | null>(null)
  const catalog = useRef<HTMLDivElement>(null)
  const returnToSourcesButton = useRef(false)
  const managing = Array.isArray(sourcePage)
  const opening = sourcePage === 'loading'
  const [skills, setSkills] = useState<SkillRowView[] | null>(null)
  const [editor, setEditor] = useState<EditorState | null>(null)
  /** Content pane of the editor modal: rendered Markdown vs the raw editor. */
  const [preview, setPreview] = useState(false)
  const [confirmName, setConfirmName] = useState<string | null>(null)
  const [writing, setBusy] = useState(false)
  const { feedback, show, clear } = useFeedback()
  const [formError, setFormError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [cards, setCards] = useState(() => {
    try { return localStorage.getItem('zharness.skills.view') === 'cards' }
    catch (_storageUnavailable) { return false }
  })
  const [status, setStatus] = useState('all')
  const [selected, setSelected] = useState<string[] | null>(null)
  const [query, setQuery] = useState('')
  const [sourceFilter, setSourceFilter] = useState<string>('all')
  const [moduleFilter, setModuleFilter] = useState<string>('all')
  useEffect(() => {
    if (!props.moduleTarget) return
    setEditor(current => current?.mode === 'view' ? null : current)
    setSourcePage(null)
    setSourceFilter('product')
    setModuleFilter(props.moduleTarget.id)
    setQuery('')
    setStatus('all')
    setSelected(null)
  }, [props.moduleTarget])

  useEffect(() => {
    if (!opening || !injected.sources) return
    if (props.active === false) {
      setSourcePage(null)
      return
    }
    let live = true
    void injected.sources().then((result) => {
      if (live) setSourcePage(result.sources)
    }, (error: unknown) => {
      if (!live) return
      returnToSourcesButton.current = true
      setSourcePage(null)
      show(false, t('failed') + ' · ' + String(error))
    })
    return () => { live = false }
  }, [opening, injected, props.active, show, t])

  useLayoutEffect(() => {
    if (catalog.current) catalog.current.inert = opening
    if (sourcePage === null && returnToSourcesButton.current) {
      returnToSourcesButton.current = false
      catalog.current?.querySelector<HTMLButtonElement>('.dpc-sourceButton')?.focus({ preventScroll: true })
    }
  }, [sourcePage, opening])

  // Project skills: the registered-workspace picker ('' = global catalog).
  const [workspace, setWorkspace] = useState('')
  const [target, setTarget] = useState('')
  const switching = target !== workspace
  const busy = switching || writing
  const scroll = useRef<HTMLDivElement>(null)
  const savedViews = useRef(new Map<string, { query: string; source: string; status: string; top: number }>())
  const generation = useRef(0)
  const nextTop = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (nextTop.current !== null && scroll.current) {
      scroll.current.scrollTop = nextTop.current
      const media: Partial<Pick<Window, 'matchMedia'>> = window
      const animation: Partial<Pick<HTMLDivElement, 'animate'>> = scroll.current
      if (media.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) {
        animation.animate?.([{ opacity: 0.8 }, { opacity: 1 }], { duration: 130, easing: 'ease-out' })
      }
    }
    nextTop.current = null
  }, [workspace])
  const [workspaces, setWorkspaces] = useState<{ supported: boolean; items: WorkspaceItemView[] } | null>(null)

  // Import dialog.
  const [importState, setImportState] = useState<ImportState | null>(null)
  const [importOutcome, setImportOutcome] = useState<ImportOutcomeView | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [importBusy, setImportBusy] = useState(false)

  // Custom skill repositories.
  const [roots, setRoots] = useState<RootRowView[] | null>(null)
  const [addRoot, setAddRoot] = useState<AddRootState | null>(null)
  const [rootBusy, setRootBusy] = useState(false)
  const [confirmRootId, setConfirmRootId] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void injected.workspaces().then(
      (body) => { if (current) setWorkspaces(body) },
      () => { if (current) setWorkspaces({ supported: false, items: [] }) },
    )
    return () => { current = false }
  }, [injected])

  useEffect(() => {
    let current = true
    if (props.active === false) return
    const scope = target === '' ? undefined : { workspace: target }
    void injected.list(scope).then(
      (body) => {
        if (!current) return
        if (target !== workspace) {
          const view = savedViews.current.get(target)
          nextTop.current = view?.top ?? 0
          setSourceFilter(view?.source ?? 'all')
          setQuery(view?.query ?? '')
          setStatus(view?.status ?? 'all')
          setSelected(null)
          setWorkspace(target)
        }
        setSkills(body.skills)
      },
      (error: unknown) => {
        if (!current) return
        setTarget(workspace)
        setSkills(previous => previous ?? [])
        show(false, t('failed') + ' · ' + (error instanceof Error ? error.message : String(error)))
      },
    )
    return () => { current = false }
  }, [injected, reload, t, target, show, props.active])

  useEffect(() => {
    if (props.active === false || !skills?.some((skill) => {
      const state = linkedServiceState(skill)
      return state && state !== 'disabled'
    })) return
    const timer = window.setTimeout(() => { setReload(value => value + 1) }, 2500)
    return () => { window.clearTimeout(timer) }
  }, [skills, props.active])

  useEffect(() => {
    let current = true
    void injected.roots().then(
      (body) => { if (current) setRoots(body.roots) },
      () => { if (current) setRoots([]) },
    )
    return () => { current = false }
  }, [injected, reload])

  const openCreate = useCallback((): void => {
    setFormError(null)
    setPreview(false)
    setEditor({ mode: 'create', name: '', description: '', whenToUse: '', modelInvocable: true, userInvocable: true, content: '' })
  }, [])

  const openExisting = useCallback(async (skill: SkillRowView, edit = false): Promise<void> => {
    setBusy(true)
    setFormError(null)
    try {
      const body = await injected.get(skill.name, workspace === '' ? undefined : { workspace })
      setPreview(!edit)
      const policy = skill.sourceInvocation ?? skill.invocation
      setEditor({
        mode: edit && skill.editable ? 'edit' : 'view',
        name: skill.name,
        description: skill.description,
        whenToUse: skill.whenToUse ?? '',
        modelInvocable: policy.modelInvocable,
        userInvocable: policy.userInvocable,
        content: body.content,
        preview: body.preview,
      })
    } catch (error) {
      show(false, `${t('failed')}: ${String(error instanceof Error ? error.message : error)}`)
    } finally {
      setBusy(false)
    }
  }, [injected, show, t, workspace])

  /**
   * After a write/delete, the watched directory takes a moment to invalidate
   * the catalog — poll until the change is visible (bounded), then stop.
   */
  const refreshUntil = useCallback((predicate: (skills: SkillRowView[]) => boolean, timeoutMs = 10_000): void => {
    const scope = workspace === '' ? undefined : { workspace }
    const id = ++generation.current
    const deadline = Date.now() + timeoutMs
    const tick = (): void => {
      if (id !== generation.current || Date.now() > deadline) return
      setTimeout(() => {
        void injected.list(scope).then(
          (body) => {
            if (id !== generation.current) return
            setSkills(body.skills)
            if (!predicate(body.skills)) tick()
          },
          () => { tick() },
        )
      }, 1000)
    }
    tick()
  }, [injected, workspace])

  const doSave = useCallback(async (): Promise<void> => {
    if (editor === null) return
    setBusy(true)
    setFormError(null)
    try {
      const name = editor.name.trim()
      await injected.save({
        name,
        description: editor.description,
        ...(editor.whenToUse.trim() === '' ? {} : { whenToUse: editor.whenToUse }),
        modelInvocable: editor.modelInvocable,
        userInvocable: editor.userInvocable,
        content: editor.content,
        ...(workspace === '' ? {} : { workspace }),
      })
      show(true, t('saved'))
      setEditor(null)
      refreshUntil(skills => skills.some(skill => skill.name === name))
    } catch (error) {
      setFormError(String(error instanceof Error ? error.message : error))
    } finally {
      setBusy(false)
    }
  }, [editor, injected, refreshUntil, show, t, workspace])

  const doDelete = useCallback(async (): Promise<void> => {
    if (confirmName === null) return
    const name = confirmName
    setBusy(true)
    try {
      await injected.remove(name)
      show(true, t('saved'))
      refreshUntil(skills => !skills.some(skill => skill.name === name))
    } catch (error) {
      show(false, `${t('failed')}: ${String(error instanceof Error ? error.message : error)}`)
    } finally {
      setBusy(false)
      setConfirmName(null)
    }
  }, [confirmName, injected, refreshUntil, show, t])

  const changePolicy = useCallback(async (rows: SkillRowView[], enabled: boolean): Promise<void> => {
    setBusy(true)
    try {
      await injected.policy(rows.map(row => row.name), enabled, workspace === '' ? undefined : { workspace })
      setSelected(null)
      show(true, `${enabled ? t('skillEnabled') : t('skillDisabledMsg')} (${rows.length})`)
    } catch (error) {
      show(false, t('failed') + ' · ' + String(error instanceof Error ? error.message : error))
    } finally {
      setReload(value => value + 1)
      setBusy(false)
    }
  }, [injected, show, t, workspace])

  const doOpen = useCallback(async (target: OpenTarget): Promise<void> => {
    try {
      await injected.open(target)
    } catch (error) {
      show(false, `${t('failed')}: ${String(error instanceof Error ? error.message : error)}`)
    }
  }, [injected, show, t])

  const doAddRoot = useCallback(async (): Promise<void> => {
    if (addRoot === null || addRoot.value.trim() === '') return
    setRootBusy(true)
    setFormError(null)
    try {
      await injected.addRoot(addRoot.kind === 'local'
        ? { kind: 'local', path: addRoot.value.trim() }
        : { kind: 'git', url: addRoot.value.trim() })
      show(true, t('rootAdded'))
      setAddRoot(null)
      void injected.roots().then(
        (body) => { setRoots(body.roots) },
        () => { setRoots([]) },
      )
      // The provider remounts asynchronously; refresh the catalog a few
      // times so the repository's skills appear without manual reload.
      for (let tick = 0; tick < 4; tick++) {
        await new Promise(resolve => setTimeout(resolve, 1500))
        setReload(value => value + 1)
      }
    } catch (error) {
      setFormError(String(error instanceof Error ? error.message : error))
    } finally {
      setRootBusy(false)
    }
  }, [addRoot, injected, show, t])

  const doRemoveRoot = useCallback(async (): Promise<void> => {
    if (confirmRootId === null) return
    setRootBusy(true)
    try {
      await injected.removeRoot(confirmRootId)
      show(true, t('rootRemoved'))
      setRoots(null)
      void injected.roots().then(
        (body) => { setRoots(body.roots) },
        () => { setRoots([]) },
      )
      setReload(value => value + 1)
    } catch (error) {
      show(false, `${t('failed')}: ${String(error instanceof Error ? error.message : error)}`)
    } finally {
      setRootBusy(false)
      setConfirmRootId(null)
    }
  }, [confirmRootId, injected, show, t])

  const readOnly = editor?.mode === 'view'

  const openImport = useCallback((): void => {
    setImportOutcome(null)
    setImportError(null)
    setImportState({
      kind: 'zip',
      path: '',
      files: [],
      dest: workspace === '' ? 'user' : 'workspace',
      destId: workspace,
      conflict: 'skip',
    })
  }, [workspace])

  const picker = useRef<HTMLInputElement | null>(null)
  const chooseImport = useCallback(async (): Promise<void> => {
    if (importState?.kind !== 'folder' || !injected.pickFolder) {
      picker.current?.click()
      return
    }
    try {
      const path = await injected.pickFolder()
      if (path) {
        setImportState(current => current === importState ? { ...current, path, files: [] } : current)
        setImportError(null)
        setImportOutcome(null)
      }
    } catch (error) {
      setImportError(t('failed') + ' · ' + String(error))
    }
  }, [importState, injected, t])

  const onChooseImport = useCallback(() => { void chooseImport() }, [chooseImport])

  const onPick = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    const first = files.at(0)
    if (!first || !importState) return
    const kind = importState.kind
    setImportOutcome(null)
    setImportError(null)
    setImportState({ ...importState, files: [], path: '' })
    if ((kind === 'zip' && !/\.zip$/i.test(first.name)) || (kind === 'file' && !/\.md$/i.test(first.name))) {
      setImportError(t(kind === 'zip' ? 'importPickZip' : 'importPickMd'))
      return
    }
    const path = kind === 'file' ? injected.pathFor?.(first) : undefined
    if (!path && (files.length > 1000 || files.reduce((total, file) => total + file.size, 0) > ZIP_MAX_BYTES)) {
      setImportError(t(files.length > 1000 ? 'importFileLimit' : 'zipTooLarge'))
      return
    }
    setImportState({ ...importState, files: path ? [] : files, path: path ?? '' })
  }

  let importAccept: string | undefined
  let importChooseLabel = t('importChooseFile')
  if (importState?.kind === 'zip') {
    importAccept = '.zip'
    importChooseLabel = t('importChooseZip')
  } else if (importState?.kind === 'folder') {
    importChooseLabel = t('importChooseFolder')
  } else if (importState?.kind === 'file') {
    importAccept = '.md'
  }
  const importPathLabel = t(importState?.kind === 'folder' ? 'importKindFolder' : 'importKindFile')
  const picked = importState?.files.at(0)
  const pickedName = picked?.webkitRelativePath.split('/')[0] || picked?.name
  const ready = !!importState && (!!picked || (importState.kind !== 'zip' && !!importState.path.trim()))
  const doImport = useCallback(async (): Promise<void> => {
    if (!importState || !ready) return
    let dest: ImportRequest['dest'] | null = null
    if (importState.dest === 'user') dest = { kind: 'user' }
    else if (importState.destId !== '') dest = { kind: 'workspace', id: importState.destId }
    if (dest === null) {
      setImportError(t('importPickDest'))
      return
    }
    setImportBusy(true)
    setImportError(null)
    try {
      const source = await importSource(importState, t)
      const body: ImportRequest = { source, dest, conflict: importState.conflict }
      const result = await injected.importSkills(body)
      setImportOutcome(result)
      // Refresh whichever catalog the destination belongs to.
      const refreshDest = (importState.dest === 'workspace' && importState.destId === workspace)
        || (importState.dest === 'user' && workspace === '')
      if (refreshDest) setReload(value => value + 1)
    } catch (error) {
      setImportError(String(error instanceof Error ? error.message : error))
    } finally {
      setImportBusy(false)
    }
  }, [importState, injected, ready, t, workspace])

  const openUserSkills = useCallback((): void => {
    void doOpen({ target: 'user-skills' })
  }, [doOpen])

  const openSkillCard = useCallback((skill: SkillRowView, edit = false): void => {
    void openExisting(skill, edit)
  }, [openExisting])

  const confirmDeleteSkill = useCallback((name: string): void => {
    setConfirmName(name)
  }, [])

  const openSkillFolder = useCallback((skill: SkillRowView): void => {
    void doOpen({ target: 'skill', name: skill.name, ...(workspace === '' ? {} : { workspace }) })
  }, [doOpen, workspace])

  const copySkill = useCallback(async (skill: SkillRowView): Promise<void> => {
    setBusy(true)
    try {
      const result = await injected.copy(skill.name, workspace === '' ? undefined : { workspace })
      show(true, t('copiedPersonal').replace('{name}', result.name))
      setReload(value => value + 1)
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error)
      show(false, message.includes('already exists') ? t('copyExists') : `${t('failed')}: ${message}`)
    } finally {
      setBusy(false)
    }
  }, [injected, show, t, workspace])

  const openAddRoot = useCallback((): void => {
    setAddRoot({ kind: 'git', value: '' })
  }, [])

  const openRootFolder = useCallback((root: RootRowView): void => {
    void doOpen({ target: 'root', id: root.id })
  }, [doOpen])

  const confirmDeleteRoot = useCallback((id: string): void => {
    setConfirmRootId(id)
  }, [])

  const onAddRootClick = useCallback((): void => {
    void doAddRoot()
  }, [doAddRoot])

  const cancelAddRoot = useCallback((): void => {
    setAddRoot(null)
    setFormError(null)
  }, [])

  const closeEditor = useCallback((): void => {
    setEditor(null)
  }, [])

  const onSaveClick = useCallback((): void => {
    void doSave()
  }, [doSave])

  const closeConfirmDelete = useCallback((): void => {
    setConfirmName(null)
  }, [])

  const onDeleteClick = useCallback((): void => {
    void doDelete()
  }, [doDelete])

  const closeConfirmRoot = useCallback((): void => {
    setConfirmRootId(null)
  }, [])

  const onRemoveRootClick = useCallback((): void => {
    void doRemoveRoot()
  }, [doRemoveRoot])

  const closeImport = useCallback((): void => {
    if (importBusy) return
    setImportState(null)
    setImportOutcome(null)
    setImportError(null)
  }, [importBusy])

  const onImportClick = useCallback((): void => {
    void doImport()
  }, [doImport])

  const needle = query.trim().toLowerCase()
  const sourceKeyOf = (skill: SkillRowView): string => skill.agent ?? skill.source
  const sourceLabelOf = (skill: SkillRowView): string => skill.agentLabel ?? t(SOURCE_KEYS[skill.source] ?? 'sourceCustom')
  const isEnabled = skillEnabled
  const sourceCounts = new Map<string, number>()
  for (const row of skills ?? []) {
    const id = sourceKeyOf(row)
    sourceCounts.set(id, (sourceCounts.get(id) ?? 0) + 1)
  }
  const effectiveSource = sourceCounts.has(sourceFilter) ? sourceFilter : 'all'
  const productSkills = (skills ?? []).filter(skill => skill.source === 'product')
  const moduleCounts = new Map<string, { name: string; count: number }>()
  for (const skill of productSkills) {
    if (!skill.product) continue
    const current = moduleCounts.get(skill.product.id) ?? { name: skill.product.name, count: 0 }
    moduleCounts.set(skill.product.id, { name: skill.product.name, count: current.count + 1 })
  }
  const effectiveModule = moduleCounts.has(moduleFilter) ? moduleFilter : 'all'
  const captionOf = (skill: SkillRowView): string => {
    if (!skill.product || skill.source !== 'product') return sourceLabelOf(skill)
    if (effectiveSource === 'product' && effectiveModule !== 'all') return ''
    if (effectiveSource === 'product') return skill.product.name
    return t('sourceProduct') + ' · ' + skill.product.name
  }
  const filtered = skills === null ? [] : skills.filter(skill =>
    (effectiveSource === 'all' || sourceKeyOf(skill) === effectiveSource)
    && (effectiveSource !== 'product' || effectiveModule === 'all' || skill.product?.id === effectiveModule)
    && (status === 'all' || (status === 'on' && isEnabled(skill)) || (status === 'off' && !isEnabled(skill))
      || (status === 'editable' && skill.editable) || policyTag(skill).key === status)
    && needle.split(/\s+/).every(term => [skill.name, skill.product?.title ?? '', skill.product?.name ?? '', skill.description, skill.whenToUse ?? '', sourceLabelOf(skill)].some(text => text.toLowerCase().includes(term))))
  const firstModule = filtered[0]?.product
  const lockedService = firstModule && filtered.every(item => item.product?.id === firstModule.id)
    ? firstModule.services?.find(item => item.state === 'disabled' || item.state === 'shadowed')
    : undefined
  const enabledCount = filtered.filter(isEnabled).length
  const available = filtered.filter(skill => skill.policyEditable)
  const chosen = available.filter(skill => selected?.includes(skill.name))
  const rootLabel = roots?.find(root => root.id === confirmRootId)?.label
  const detail = skills?.find(skill => skill.name === editor?.name)
  const select = useCallback((skill: SkillRowView): void => {
    setSelected((current) => {
      if (!current) return null
      if (current.includes(skill.name)) return current.filter(name => name !== skill.name)
      return [...current, skill.name]
    })
  }, [])
  const changeWorkspace = useCallback((id: string): void => {
    if (id === target) return
    generation.current++
    if (!switching) {
      savedViews.current.set(workspace, {
        query, status, source: effectiveSource, top: scroll.current?.scrollTop ?? 0,
      })
    }
    setTarget(id)
  }, [effectiveSource, query, status, switching, target, workspace])
  const changeSource = useCallback((id: string): void => {
    setSourceFilter(id)
    if (selected) setSelected([])
  }, [selected])
  const changeStatus = useCallback((id: string): void => {
    setStatus(id)
    if (selected) setSelected([])
  }, [selected])
  const toggleBatch = useCallback((): void => {
    setSelected(selected ? null : [])
  }, [selected])
  const toggleSkill = useCallback((row: SkillRowView): void => {
    void changePolicy([row], !isEnabled(row))
  }, [changePolicy])
  const copySkillRow = useCallback((row: SkillRowView): void => {
    void copySkill(row)
  }, [copySkill])
  const changeAddRootKind = useCallback((kind: AddRootState['kind']): void => {
    setAddRoot(current => current === null ? current : { ...current, kind })
  }, [])
  const startEdit = useCallback((): void => {
    if (editor === null) return
    setEditor({ ...editor, mode: 'edit' })
    setPreview(false)
  }, [editor])
  const copyCommand = useCallback(async (): Promise<void> => {
    if (editor === null) return
    try {
      await navigator.clipboard.writeText('/' + editor.name)
      show(true, t('copied'))
    } catch (_clipboardDenied) {
      show(false, t('copyFailed'))
    }
  }, [editor, show, t])
  const copyCommandClick = useCallback((): void => { void copyCommand() }, [copyCommand])
  const copyDetail = useCallback((): void => {
    if (detail) void copySkill(detail)
  }, [copySkill, detail])
  const changeImportKind = useCallback((kind: ImportState['kind']): void => {
    setImportError(null)
    setImportOutcome(null)
    setImportState(current => current === null || kind === current.kind ? current : { ...current, kind, path: '', files: [] })
  }, [])
  const changeImportDest = useCallback((value: string): void => {
    setImportState((current) => {
      if (current === null) return current
      const user = value === 'user'
      return { ...current, dest: user ? 'user' : 'workspace', destId: user ? '' : value }
    })
  }, [])
  const changeImportConflict = useCallback((conflict: ImportState['conflict']): void => {
    setImportState(current => current === null ? current : { ...current, conflict })
  }, [])
  const enableChosen = useCallback((): void => {
    void changePolicy(chosen.filter(row => !isEnabled(row)), true)
  }, [changePolicy, chosen])
  const disableChosen = useCallback((): void => {
    void changePolicy(chosen.filter(row => isEnabled(row)), false)
  }, [changePolicy, chosen])
  const openSources = useCallback(() => { setSourcePage('loading') }, [])
  const closeSources = useCallback((): void => {
    returnToSourcesButton.current = true
    setSourcePage(null)
  }, [])
  const refreshSources = useCallback((): void => {
    setSourceFilter('all')
    setModuleFilter('all')
    setSelected(null)
    setReload(value => value + 1)
  }, [])
  const sources = skills === null ? [] : [...new Map(skills.map(skill => [sourceKeyOf(skill), sourceLabelOf(skill)])).entries()]
    .map(([id, label]) => ({ id, label, count: sourceCounts.get(id) ?? 0 }))

  return (
    <div className="dpc-pane">
      <FeedbackToast feedback={feedback} onDone={clear} />
      {managing && <SkillSources t={t} injected={injected} initialRows={sourcePage}
        back={closeSources} changed={refreshSources} />}
      <div className="dpc-catalog" hidden={editor !== null || managing} aria-busy={opening} ref={catalog}>
        <div className="dpc-paneTop">
          <div className="dpc-head">
            <IconSkill aria-hidden="true" />
            <h3>{t('skillsTitle')}</h3>
            <span className="dpc-spacer" />
            {injected.sources && <Button className="dpc-sourceButton" variant="ghost" size="sm"
              disabled={busy} aria-busy={opening} onClick={openSources}>{t('manageSources')}</Button>}
            <Button variant="ghost" size="sm" onClick={openUserSkills}>{t('openUserSkills')}</Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={openImport}>{t('importSkills')}</Button>
            <Button
              variant="primary"
              size="sm"
              disabled={busy || workspace !== ''}
              title={workspace !== '' ? t('importCreateHint') : undefined}
              onClick={openCreate}
            >
              {t('newSkill')}
            </Button>
          </div>


          <div className="dpc-listHead dpc-search">
            <input
              className="dpc-toolbarSearch"
              type="search" disabled={switching}
              placeholder={t('searchSkills')}
              aria-label={t('searchSkills')}
              value={query}
              onChange={(event) => { setQuery(event.target.value); if (selected) setSelected([]) }}
            />
            <button type="button" className="dpc-refresh" aria-label={t('refresh')} title={t('refresh')} disabled={busy} onClick={() => { setReload(value => value + 1) }}>
              <IconRefresh size={14} aria-hidden="true" />
            </button>
          </div>

          <div className="dpc-filters">
            {workspaces?.supported && <Choice label={t('workspaceLabel')} value={target} disabled={writing || rootBusy}
              options={[{ id: '', label: t('workspaceAll') }, ...workspaces.items.map(item => ({
                id: item.id, label: item.available ? item.title : item.title + ' · ' + t('workspaceMissing'), disabled: !item.available,
              }))]} onChange={changeWorkspace} />}
            <Choice label={t('source')} value={effectiveSource} disabled={switching}
              options={[{ id: 'all', label: t('allSources'), count: skills?.length ?? 0 }, ...sources]}
              onChange={changeSource} />
            <Choice label={t('allStates')} value={status} disabled={switching}
              options={[{ id: 'all', label: t('allStates') }, { id: 'on', label: t('activeCount') }, { id: 'off', label: t('skillDisabled') },
                ...['skillUserOnly', 'skillModelOnly', 'editable'].map(id => ({ id, label: t(id) }))]}
              onChange={changeStatus} />
          </div>
          {effectiveSource === 'product' && moduleCounts.size > 0 && <div className="dpc-chips">
            <button type="button" className="dpc-chip" data-active={effectiveModule === 'all' ? 'true' : undefined}
              onClick={() => { setModuleFilter('all'); if (selected) setSelected([]) }}>{t('allModules')} {productSkills.length}</button>
            {[...moduleCounts.entries()].map(([id, item]) => (
              <button type="button" key={id} className="dpc-chip" data-active={effectiveModule === id ? 'true' : undefined}
                onClick={() => { setModuleFilter(id); if (selected) setSelected([]) }}>{item.name} {item.count}</button>
            ))}
          </div>}
          <div className="dpc-listHead">
            <span className="dpc-count" role="status">{t('totalCount')} {filtered.length} · {t('activeCount')} {enabledCount}
              {switching && <span className="dpc-loading">{t('loading')}</span>}
            </span>
            <span className="dpc-spacer" />
            <Button size="sm" variant="ghost" disabled={busy || (!selected && !available.length)} onClick={toggleBatch}>{selected ? t('cancel') : t('batch')}</Button>
            <div className="dpc-segments">
              {['list', 'cards'].map(view => <button type="button" key={view} className="dpc-segment" aria-pressed={cards === (view === 'cards')}
                data-active={cards === (view === 'cards') || undefined} onClick={() => {
                  setCards(view === 'cards')
                  try { localStorage.setItem('zharness.skills.view', view) }
                  catch (_storageUnavailable) { show(false, t('storageError')) }
                }}>{t(view)}</button>)}
            </div>
          </div>
          {lockedService && <div className="dpc-banner" data-kind="info">
            <span className="dpc-bannerBody">{firstModule?.name} · {t(lockedService.state === 'shadowed' ? 'productConflict' : 'modulePaused')}</span>
            {props.onOpenMcp && <button type="button" className="dpc-link" onClick={() => props.onOpenMcp?.(lockedService.serverName)}>{t('viewServer')}</button>}
          </div>}
          {selected && <div className="dpc-listHead">
            <label><input type="checkbox" disabled={busy || !available.length} checked={!!available.length && available.length === chosen.length}
              onChange={(e) => { setSelected(e.target.checked ? available.map(row => row.name) : []) }} /> {t('selectAll')} ({chosen.length})</label>
            <span className="dpc-spacer" />
            <Button variant="outline" size="sm" disabled={busy || !chosen.some(row => !isEnabled(row))}
              onClick={enableChosen}>{t('enableAction')} ({chosen.filter(row => !isEnabled(row)).length})</Button>
            <Button variant="outline" size="sm" disabled={busy || !chosen.some(row => isEnabled(row))}
              onClick={disableChosen}>{t('disableAction')} ({chosen.filter(row => isEnabled(row)).length})</Button>
          </div>}
        </div>

        <div className="dpc-scroll" ref={scroll} aria-busy={switching}>
          {skills === null && <p className="dpc-empty" role="status">{t('loading')}</p>}
          {skills !== null && filtered.length === 0 && <p className="dpc-empty">{skills.length === 0 ? t('emptySkills') : t('noMatch')}</p>}
          {skills !== null && filtered.length > 0 && (
            <ul className={cards ? 'dpc-cards' : 'dpc-rows'}>
              {filtered.map(skill => (
                <SkillCard
                  groupedWarning={!!lockedService}
                  key={`${skill.source}/${skill.name}`}
                  skill={skill}
                  t={t}
                  busy={busy}
                  sourceLabel={captionOf(skill)}
                  onOpen={openSkillCard}
                  onDelete={confirmDeleteSkill}
                  selecting={selected !== null}
                  selected={selected?.includes(skill.name) ?? false}
                  select={select}
                  onToggle={toggleSkill}
                  onOpenFolder={openSkillFolder}
                  onCopy={copySkillRow}
                  {...(props.onOpenMcp ? { onOpenMcp: props.onOpenMcp } : {})}
                />
              ))}
            </ul>
          )}

          <div className="dpc-listHead dpc-rootsHead">
            <h3>{t('rootsTitle')}</h3>
            {roots !== null && <span className="dpc-count"><span className="dpc-countTotal">{roots.length}</span></span>}
            <span className="dpc-spacer" />
            {addRoot === null && (
              <Button variant="ghost" size="sm" onClick={openAddRoot}>{t('addRoot')}</Button>
            )}
          </div>
          <p className="dpc-intro">{t('rootsIntro')}</p>
          {roots === null && <p className="dpc-empty" role="status">{t('loading')}</p>}
          {roots !== null && roots.length === 0 && <p className="dpc-empty">{t('emptyRoots')}</p>}
          {roots !== null && roots.length > 0 && (
            <ul className="dpc-roots">
              {roots.map(root => (
                <RootRow
                  key={root.id}
                  root={root}
                  t={t}
                  rootBusy={rootBusy}
                  onOpenFolder={openRootFolder}
                  onDelete={confirmDeleteRoot}
                />
              ))}
            </ul>
          )}
          {addRoot !== null && (
            <div className="dpc-form dpc-addRoot">
              <div className="dpc-addRootRow">
                <Choice<AddRootState['kind']> label={t('rootKind')} value={addRoot.kind}
                  options={[{ id: 'git', label: t('githubLabel') }, { id: 'local', label: t('rootLocal') }]}
                  onChange={changeAddRootKind} />
                <input
                  className="dpc-input"
                  type="text"
                  placeholder={addRoot.kind === 'git' ? t('githubRepoPlaceholder') : t('rootLocalPlaceholder')}
                  aria-label={t('rootPlaceholder')}
                  value={addRoot.value}
                  autoFocus
                  onChange={(event) => { setAddRoot({ ...addRoot, value: event.target.value }) }}
                  onKeyDown={(event) => { if (event.key === 'Enter') void doAddRoot() }}
                />
                <Button variant="primary" size="sm" disabled={rootBusy || addRoot.value.trim() === ''} onClick={onAddRootClick}>{t('add')}</Button>
                <Button variant="ghost" size="sm" disabled={rootBusy} onClick={cancelAddRoot}>{t('cancel')}</Button>
              </div>
              <p className="dpc-intro">{addRoot.kind === 'git' ? t('rootGitHint') : t('rootLocalHint')}</p>
              {formError !== null && <p className="dpc-formError">{formError}</p>}
            </div>
          )}
        </div>

      </div>
      {editor !== null && (
        <section className="dpc-detail" key={editor.mode}>
          <div className="dpc-cardRow">
            <Button variant="ghost" autoFocus disabled={busy} onClick={closeEditor}>← {t('back')}</Button>
            <span className="dpc-spacer" />
            {detail && <span className="dpc-tag">{sourceLabelOf(detail)}</span>}
            {readOnly && detail?.editable && <Button variant="outline" size="sm" onClick={startEdit}>{t('edit')}</Button>}
          </div>
          <div className="dpc-form dpc-detailBody">
            {readOnly && <>
              <h3>{detail?.product?.title ?? editor.name}</h3>
              <p>{editor.description}</p>
              <div className="dpc-facts">
                <strong>{t('scenarios')}</strong>
                <p>{editor.whenToUse || (detail?.product ? editor.description : t('useDescription'))}</p>
                <strong>{t('invoke')}</strong>
                <div>
                  {detail?.invocation.modelInvocable && <p>{t('automatic')}</p>}
                  {detail && !isEnabled(detail) && <p>{t('skillDisabled')}</p>}
                  {detail?.invocation.userInvocable && <div className="dpc-cardRow">
                    <code>/{editor.name}</code>
                    <Button size="sm" variant="ghost" onClick={copyCommandClick}>{t('copyCommand')}</Button>
                  </div>}
                </div>
                <strong>{t('source')}</strong><span>{detail && sourceLabelOf(detail)}{detail?.product && ' · ' + detail.product.name + ' ' + t('productVersion').replace('{version}', detail.product.version)} · {workspaces?.items.find(item => item.id === workspace)?.title ?? t('workspaceAll')}</span>
                {detail && <>
                  {detail.shadowedCount && <><strong>{t('sameName')}</strong><span>{t('hiddenCopies')} {detail.shadowedCount}</span></>}
                  <strong>{t('skillUsage')}</strong><span>{detail.usage
                    ? String(detail.usage.count) + ' · ' + new Date(detail.usage.last).toLocaleString() : t('neverLoaded')}</span>
                  {(detail.agent || detail.source === 'user-agents') && <>
                    <strong>{t('compatibility')}</strong><span>{t('foreignCompatibility')}</span>
                  </>}
                </>}
                {detail?.product && (detail.product.services?.length || detail.product.servers.length > 0) && <>
                  <strong>{t('relatedServers')}</strong>
                  <span>{(detail.product.services ?? detail.product.servers.map(serverName => ({ serverName, state: 'unavailable' as const }))).map((item) => {
                    const lastError = 'lastError' in item ? item.lastError : undefined
                    return `${detail.product?.name ?? item.serverName} · ${t('runtime-' + item.state)}${lastError ? ' · ' + t(mcpErrorKey(lastError)) : ''}`
                  }).join('；')}</span>
                </>}
                {detail?.copyable && <><strong>{t('copyAsPersonal')}</strong>
                  <Button size="sm" variant="outline" disabled={busy} onClick={copyDetail}>{t('copyAsPersonal')}</Button></>}
              </div>
              {detail?.invocation.modelInvocable && <details className="dpc-format">
                <summary>{t('modelPreview')}</summary>
                <p className="dpc-formatHint">{t('previewNote')}</p>
                <p><code>{editor.name}</code> · {editor.preview}</p>
              </details>}
            </>}
            {!readOnly && <>
              <label className="dpc-label">
                <span>{t('skillName')}</span>
                <input
                  className="dpc-input"
                  value={editor.name}
                  disabled={editor.mode === 'edit'}
                  onChange={(event) => { setEditor({ ...editor, name: event.target.value }) }}
                />
              </label>
              <label className="dpc-label">
                <span>{t('skillDescription')}</span>
                <input
                  className="dpc-input"
                  value={editor.description}
                  disabled={readOnly}
                  onChange={(event) => { setEditor({ ...editor, description: event.target.value }) }}
                />
              </label>
              <label className="dpc-label">
                <span>{t('skillWhenToUse')}</span>
                <input
                  className="dpc-input"
                  value={editor.whenToUse}
                  disabled={readOnly}
                  onChange={(event) => { setEditor({ ...editor, whenToUse: event.target.value }) }}
                />
              </label>
              <div className="dpc-checks">
                <label>
                  <input
                    type="checkbox"
                    checked={editor.modelInvocable}
                    disabled={readOnly}
                    onChange={(event) => { setEditor({ ...editor, modelInvocable: event.target.checked }) }}
                  />
                  {t('modelInvocable')}
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={editor.userInvocable}
                    disabled={readOnly}
                    onChange={(event) => { setEditor({ ...editor, userInvocable: event.target.checked }) }}
                  />
                  {t('userInvocable')}
                </label>
              </div>
            </>}
            <div className="dpc-label">
              <div className="dpc-cardRow">
                <span>{t('skillContent')}</span>
                <span className="dpc-spacer" />
                <div className="dpc-segments" role="tablist" aria-label={t('skillContent')}>
                  <button type="button" role="tab" aria-selected={preview} className="dpc-segment" data-active={preview ? 'true' : undefined} onClick={() => { setPreview(true) }}>
                    {t('skillPreview')}
                  </button>
                  <button type="button" role="tab" aria-selected={!preview} className="dpc-segment" data-active={!preview ? 'true' : undefined} onClick={() => { setPreview(false) }}>
                    {readOnly ? t('skillPlainText') : t('edit')}
                  </button>
                </div>
              </div>
              {preview
                ? <div className="dpc-mdPreview"><MarkdownPreview text={editor.content} /></div>
                : (
                  <textarea
                    className="dpc-textarea"
                    value={editor.content}
                    readOnly={readOnly}
                    onChange={(event) => { setEditor({ ...editor, content: event.target.value }) }}
                  />
                )}
            </div>
            {formError !== null && <p className="dpc-formError">{formError}</p>}
            <div className="dpc-cardRow">
              <span className="dpc-spacer" />
              <Button variant="ghost" onClick={closeEditor}>{readOnly ? t('close') : t('cancel')}</Button>
              {!readOnly && <Button variant="primary" disabled={busy} onClick={onSaveClick}>{t('save')}</Button>}
            </div>
          </div>
        </section>
      )}

      <Modal
        open={confirmName !== null}
        onClose={closeConfirmDelete}
        title={t('confirmDelete')}
        {...(confirmName === null ? {} : { description: confirmName })}
        footer={
          <>
            <Button variant="ghost" onClick={closeConfirmDelete}>{t('cancel')}</Button>
            <Button variant="primary" disabled={busy} onClick={onDeleteClick}>{t('delete')}</Button>
          </>
        }
      >
        <p>{t('deleteWarn')}</p>
      </Modal>

      <Modal
        open={confirmRootId !== null}
        onClose={closeConfirmRoot}
        title={t('confirmRemoveRoot')}
        {...(rootLabel === undefined ? {} : { description: rootLabel })}
        footer={
          <>
            <Button variant="ghost" onClick={closeConfirmRoot}>{t('cancel')}</Button>
            <Button variant="primary" disabled={rootBusy} onClick={onRemoveRootClick}>{t('delete')}</Button>
          </>
        }
      >
        <p>{t('removeRootWarn')}</p>
      </Modal>

      <Modal
        open={importState !== null}
        onClose={closeImport}
        title={t('importSkills')}
        className="dpc-modalForm"
        contentClassName="dpc-modalScroll"
      >
        {importState !== null && (
          <div className="dpc-form">
            <p className="dpc-intro">{t('skillImportIntro')}</p>
            <div className="dpc-label">
              <span>{t('importSourceKind')}</span>
              <Choice<ImportState['kind']> label={t('importSourceKind')} value={importState.kind}
                options={[{ id: 'zip', label: t('importKindZip') }, { id: 'folder', label: t('importKindFolder') }, { id: 'file', label: t('importKindFile') }]}
                disabled={importBusy} onChange={changeImportKind} />
            </div>
            <div className="dpc-pick">
              <input hidden type="file" key={importState.kind}
                ref={(node) => {
                  picker.current = node
                  if (node) node.webkitdirectory = importState.kind === 'folder'
                }}
                accept={importAccept}
                onChange={onPick} />
              <Button variant="outline" disabled={importBusy} onClick={onChooseImport}>
                {importChooseLabel}
              </Button>
              {importState.kind === 'zip' || pickedName
                ? <span role="status">{pickedName ?? t('importZipHint')}</span>
                : <input className="dpc-input" type="text" disabled={importBusy}
                  aria-label={importPathLabel}
                  placeholder={t('importPickPath')} value={importState.path}
                  onChange={(event) => {
                    setImportError(null)
                    setImportOutcome(null)
                    setImportState({ ...importState, path: event.target.value })
                  }} />}
            </div>
            <div className="dpc-label">
              <span>{t('importDest')}</span>
              <Choice label={t('importDest')} value={importState.dest === 'user' ? 'user' : importState.destId}
                options={[{ id: 'user', label: t('importDestUser') }, ...(workspaces?.items ?? []).filter(item => item.available).map(item => ({ id: item.id, label: item.title }))]}
                disabled={importBusy} onChange={changeImportDest} />
            </div>
            <div className="dpc-label">
              <span>{t('importConflict')}</span>
              <Choice<ImportState['conflict']> label={t('importConflict')} value={importState.conflict}
                options={[{ id: 'skip', label: t('conflictSkip') }, { id: 'overwrite', label: t('conflictOverwrite') }]}
                disabled={importBusy} onChange={changeImportConflict} />
            </div>
            {importError !== null && <p className="dpc-formError">{importError}</p>}
            {importOutcome !== null && (
              <div className="dpc-importResult">
                <p className="dpc-intro">
                  <StateDot state={importOutcome.ok ? 'done' : 'error'} size={10} />
                  {' '}{t('importResultOk')}: {importOutcome.imported.length}
                  {' · '}{t('importResultSkip')}: {importOutcome.skipped.length}
                  {' · '}{t('importResultFail')}: {importOutcome.failed.length}
                </p>
                {importOutcome.skipped.length > 0 && <p className="dpc-intro">{t('importResultSkip')}: {importOutcome.skipped.join(', ')}</p>}
                {importOutcome.failed.map(item => (
                  <p className="dpc-formError" key={item.name}>{item.name}: {item.error}</p>
                ))}
              </div>
            )}
            <div className="dpc-cardRow">
              <span className="dpc-spacer" />
              <Button variant="ghost" disabled={importBusy} onClick={closeImport}>{t('close')}</Button>
              <Button variant="primary" disabled={importBusy || !ready} onClick={onImportClick}>
                {importBusy ? t('importBusy') : t('importRun')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
