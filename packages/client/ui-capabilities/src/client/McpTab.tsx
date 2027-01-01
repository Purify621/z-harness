/** Settings “MCP” tab: manage the mcp-client rows in both patch layers
 * (profile + global). Mutations rewrite the target patch; live apply flashes
 * a toast, while a pending restart keeps a sticky banner for the action. */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Button, Modal, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Choice } from './Choice.tsx'
import { FeedbackToast, useFeedback } from './FeedbackToast.tsx'
import { IconApi, IconRefresh } from './icons.ts'
import { mcpErrorKey, retryWaitSeconds } from './mcp-error.ts'
import type { CapabilitiesSectionProps, ImportedServerView, Translate } from './index.ts'

/** Which patch layer a row lives in. */
export type McpScope = 'global' | 'profile'

export interface McpRow {
  product?: boolean
  module?: { id?: string; name: string; version: string }
  skillCount?: number
  id: string
  serverName: string
  transport: 'stdio' | 'streamable-http'
  disabled: boolean
  scope: McpScope
  /** Profile rows only: a global row with the same id composes after this one and wins. */
  shadowed?: boolean
  runtime?: {
    state: string
    toolCount?: number
    lastError?: string
    reason?: string
    attempt?: number
    maxAttempts?: number
    nextRetryAtMs?: number
  }
  command?: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  url?: string
  headers?: Record<string, string>
}

interface CheckResult {
  ok: boolean
  detail?: string
  tools?: string[]
  truncated?: boolean
}

export interface McpInjected {
  retry(id: string, scope: McpScope): Promise<{ ok: boolean }>
  list(): Promise<{ servers: McpRow[]; globalError?: string }>
  save(input: Record<string, unknown>): Promise<{ ok: boolean; id: string; applied?: boolean; restartNeeded?: boolean }>
  toggle(id: string, disabled: boolean, scope: McpScope): Promise<{ ok: boolean; applied?: boolean; restartNeeded?: boolean }>
  remove(id: string, scope: McpScope): Promise<{ ok: boolean; applied?: boolean; restartNeeded?: boolean }>
  check(id: string, scope: McpScope): Promise<CheckResult>
  copy(id: string, scope: McpScope, toScope: McpScope): Promise<{ ok: boolean; id: string; applied?: boolean; restartNeeded?: boolean }>
  scanImport(): Promise<{ servers: ImportedServerView[]; existing: string[] }>
  applyImport(
    items: Array<{ agent: string; name: string }>,
    scope: McpScope,
  ): Promise<{
    ok: boolean
    results: Array<{ name: string; ok: boolean; error?: string }>
    applied?: boolean
    restartNeeded?: boolean
  }>
  restart(): Promise<void>
  desktop: boolean
}

/** Editor dialog state; null when closed. Textareas hold line-based values. */
interface EditorState {
  id: string
  /** Fixed after create: a row is edited in the layer that holds it. */
  scope: McpScope
  serverName: string
  transport: 'stdio' | 'streamable-http'
  command: string
  args: string
  env: string
  url: string
  headers: string
}

/** One import entry together with its index in the flat state array —
 *  checkbox handlers rewrite the flat array, so indices must survive grouping. */
type ImportItem = { server: ImportedServerView; existing: boolean; checked: boolean }

/** Group import candidates by source agent, known agents first. */
export function importGroups(items: ImportItem[]): Array<{
  agent: string
  label: string
  items: Array<{ item: ImportItem; index: number }>
}> {
  // Canonical agent brand names are identical in every locale.
  const agentNames = new Map([
    ['claude-code', 'Claude Code'],
    ['codex', 'Codex'],
    ['cursor', 'Cursor'],
    ['gemini', 'Gemini CLI'],
  ])
  const label = (agent: string) => agentNames.get(agent) ?? agent
  const order = ['claude-code', 'codex', 'cursor', 'gemini']
  const agents = [...new Set(items.map(item => item.server.agent))]
    .sort((a, b) => {
      const rank = (agent: string) => { const at = order.indexOf(agent); return at === -1 ? order.length : at }
      return rank(a) - rank(b) || a.localeCompare(b)
    })
  return agents.map(agent => ({
    agent,
    label: label(agent),
    items: items.map((item, index) => ({ item, index })).filter(({ item }) => item.server.agent === agent),
  }))
}

/** Convert editable transport fields to the normalized configuration shared by save and preview. */
function editorTransportFields(editor: EditorState) {
  return editor.transport === 'stdio'
    ? {
      command: editor.command.trim(),
      args: editor.args.split(/\r?\n/).map(line => line.trim()).filter(line => line !== ''),
      env: parsePairs(editor.env, '='),
    }
    : {
      url: editor.url.trim(),
      headers: parsePairs(editor.headers, ':'),
    }
}

/** KEY=VALUE / KEY: VALUE lines to a map. */
function parsePairs(text: string, separator: ':' | '='): Record<string, string> {
  const map: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const at = trimmed.indexOf(separator)
    if (at <= 0) continue
    map[trimmed.slice(0, at).trim()] = trimmed.slice(at + 1).trim()
  }
  return map
}

function mapToPairs(map: Record<string, string> | undefined, separator: string): string {
  if (map === undefined) return ''
  return Object.entries(map).map(([key, value]) => `${key}${separator}${value.includes('\n') ? JSON.stringify(value) : value}`).join('\n')
}

/** YAML double-quoted scalar (JSON syntax is valid YAML); plain for simple ids. */
function yamlScalar(value: string): string {
  return /^[A-Za-z0-9_./@-]+$/.test(value) ? value : JSON.stringify(value)
}

/** Shape the profile patch row exactly as the host would persist it (preview). */
export function mcpRowYaml(input: {
  serverName: string
  transport: 'stdio' | 'streamable-http'
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
}): string {
  const name = input.serverName.trim() === '' ? 'server-name' : input.serverName.trim()
  const lines = [
    '- insert:',
    `    - id: mcp-${name}`,
    "      name: '@deepseek-ai/dsh-mcp-client'",
    '      config:',
    `        serverName: ${yamlScalar(name)}`,
    `        transport: ${input.transport}`,
  ]
  if (input.transport === 'stdio') {
    lines.push(`        command: ${yamlScalar(input.command ?? '')}`)
    const args = input.args ?? []
    if (args.length > 0) {
      lines.push('        args:')
      for (const arg of args) lines.push(`          - ${yamlScalar(arg)}`)
    }
    const env = input.env ?? {}
    if (Object.keys(env).length > 0) {
      lines.push('        env:')
      for (const [key, value] of Object.entries(env)) lines.push(`          ${yamlScalar(key)}: ${yamlScalar(value)}`)
    }
  } else {
    lines.push(`        url: ${yamlScalar(input.url ?? '')}`)
    const headers = input.headers ?? {}
    if (Object.keys(headers).length > 0) {
      lines.push('        headers:')
      for (const [key, value] of Object.entries(headers)) lines.push(`          ${yamlScalar(key)}: ${yamlScalar(value)}`)
    }
  }
  return lines.join('\n')
}

/**
 * @param transport Connection method selected in the editor.
 * @returns A single pasteable server with a placeholder path or URL.
 */
export function mcpJsonExample(transport: 'stdio' | 'streamable-http'): string {
  const example = transport === 'stdio'
    ? { name: 'local-tools', command: 'node', args: ['D:/MCP/server.js'] }
    : { name: 'remote-tools', type: 'http', url: 'https://example.com/mcp' }
  return JSON.stringify(example, null, 2)
}

/** Fields parsed out of a pasted MCP JSON config (any common shape). */
export interface ParsedMcpJson {
  serverName?: string
  transport: 'stdio' | 'streamable-http'
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
}

/** Parse one MCP server from pasted JSON: a bare entry, a dsh row, or a
 *  `{"mcpServers": {…}}` wrapper with one entry. Returns the reason on bad input. */
export function parseMcpJson(text: string): ParsedMcpJson | { error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { error: 'not valid JSON' }
  }
  if (typeof parsed !== 'object' || parsed === null) return { error: 'expected a JSON object' }
  let record = parsed as Record<string, unknown>
  let nameFromWrapper: string | undefined
  const wrapped = record.mcpServers ?? record.mcp_servers ?? record.servers
  if (typeof wrapped === 'object' && wrapped !== null && !Array.isArray(wrapped)) {
    if (Object.keys(wrapped).length > 1) return { error: 'singleServer' }
    const first = Object.entries(wrapped as Record<string, unknown>).at(0)
    if (first === undefined) return { error: 'mcpServers object is empty' }
    nameFromWrapper = first[0]
    if (typeof first[1] !== 'object' || first[1] === null) return { error: 'server entry is not an object' }
    record = first[1] as Record<string, unknown>
  }
  const stringMap = (value: unknown): Record<string, string> | undefined => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
    const out: Record<string, string> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === 'string') out[key] = entry
    }
    return Object.keys(out).length > 0 ? out : undefined
  }
  const args = Array.isArray(record.args) && record.args.every(entry => typeof entry === 'string')
    ? record.args
    : undefined
  const command = typeof record.command === 'string' ? record.command : undefined
  const url = typeof record.url === 'string' ? record.url : undefined
  let declared = typeof record.transport === 'string' ? record.transport : undefined
  if (typeof record.type === 'string') declared = record.type
  const httpDeclared = declared === 'http' || declared === 'streamable-http' || declared === 'sse'
  let transport: 'stdio' | 'streamable-http' = 'stdio'
  if (!(command !== undefined && !httpDeclared) && (url !== undefined || httpDeclared)) transport = 'streamable-http'
  if (transport === 'stdio' && command === undefined) return { error: 'stdio config needs a "command" field' }
  if (transport === 'streamable-http' && url === undefined) return { error: 'http config needs a "url" field' }
  const serverName = nameFromWrapper
    ?? (typeof record.serverName === 'string' ? record.serverName : undefined)
    ?? (typeof record.name === 'string' && record.name !== '@deepseek-ai/dsh-mcp-client' ? record.name : undefined)
  const env = stringMap(record.env)
  const headers = stringMap(record.headers)
  return {
    ...(serverName !== undefined ? { serverName } : {}),
    transport,
    ...(command !== undefined ? { command } : {}),
    ...(args !== undefined ? { args } : {}),
    ...(env !== undefined ? { env } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(headers !== undefined ? { headers } : {}),
  }
}

function runtimeState(row: McpRow): string {
  if (row.disabled) return 'disabled'
  if (row.shadowed) return 'shadowed'
  return row.runtime?.state ?? 'unavailable'
}

function addressOf(row: McpRow): string {
  return row.transport === 'stdio' ? `${row.command ?? ''} ${(row.args ?? []).join(' ')}`.trim() : row.url ?? ''
}

function hostOf(url: string | undefined): string {
  if (!url) return ''
  try { return new URL(url).host + new URL(url).pathname } catch { return url }
}

/** One MCP server card; Button handlers stay stable via useCallback. */
function McpServerCard(props: {
  row: McpRow
  serverTarget?: { name: string } | undefined
  onOpenSkills?: ((id: string) => void) | undefined
  t: Translate
  busy: boolean
  now: number
  check: CheckResult | 'busy' | undefined
  onRetry: (row: McpRow) => void
  onCheck: (row: McpRow) => void
  onCopy: (row: McpRow) => void
  onToggle: (row: McpRow) => void
  onEdit: (row: McpRow) => void
  onDelete: (row: McpRow) => void
}): ReactElement {
  const { row, t, busy, now, check, onRetry, onCheck, onCopy, onToggle, onEdit, onDelete } = props
  const card = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (row.product && props.serverTarget?.name === row.serverName) card.current?.focus()
  }, [props.serverTarget, row.product, row.serverName])
  const runtime = row.runtime
  const state = runtimeState(row)
  const checkClick = useCallback((): void => { onCheck(row) }, [onCheck, row])
  const copyClick = useCallback((): void => { onCopy(row) }, [onCopy, row])
  const toggleClick = useCallback((): void => { onToggle(row) }, [onToggle, row])
  const editClick = useCallback((): void => { onEdit(row) }, [onEdit, row])
  const deleteClick = useCallback((): void => { onDelete(row) }, [onDelete, row])
  const retryClick = useCallback((): void => { onRetry(row) }, [onRetry, row])
  const errorText = runtime?.lastError
  const wait = retryWaitSeconds(runtime?.nextRetryAtMs, now)
  const title = row.product ? (row.module?.name ?? row.serverName) : row.serverName
  let statusLabel = t('runtime-' + state)
  if (state === 'reconnecting' && runtime?.attempt !== undefined && runtime.maxAttempts !== undefined) {
    statusLabel = t('reconnectProgress').replace('{attempt}', String(runtime.attempt)).replace('{max}', String(runtime.maxAttempts))
  } else if (runtime?.toolCount !== undefined) {
    statusLabel += ` · ${runtime.toolCount} ${t('tools')}`
  }
  const address = row.product ? `${row.serverName} · ${hostOf(row.url)}` : addressOf(row)
  let source = t(row.scope === 'global' ? 'scopeGlobal' : 'scopeProfile')
  if (row.product) source = t('sourceProduct')
  const relatedSkillsLabel = row.product ? t('relatedSkills') + ' ' + String(row.skillCount ?? 0) : ''
  return (
    <li className="dpc-card dpc-mcp" tabIndex={-1} ref={card}>
      <strong className="dpc-cardTitle dpc-mcpName" title={title}>{title}</strong>
      <div className="dpc-mcpMeta">
        <span className="dpc-tag dpc-mcpSource" data-kind={row.product || row.scope === 'global' ? 'source' : undefined}
          title={source}>{source}</span>
        {row.product && row.module?.id && row.skillCount && props.onOpenSkills
          ? <button type="button" className="dpc-link dpc-mcpSkills" onClick={() => {
            if (row.module?.id) props.onOpenSkills?.(row.module.id)
          }}>{t('relatedSkills')} {row.skillCount}</button>
          : <span className="dpc-mcpSkills">{relatedSkillsLabel}</span>}
      </div>
      <span className="dpc-tag dpc-mcpStatus" data-state={state}>{statusLabel}</span>
      <p className="dpc-cardDesc dpc-mcpAddr" title={address}>{address}</p>
      <div className="dpc-cardActions dpc-mcpActions">
        {state === 'reconnecting' && runtime?.reason !== 'unclosed-generation' &&
          <Button variant="outline" size="sm" disabled={busy} onClick={retryClick}>{t('retryNow')}</Button>}
        {state === 'failed' && runtime?.reason !== 'unclosed-generation' &&
          <Button variant="outline" size="sm" disabled={busy} onClick={retryClick}>{t('retryMcp')}</Button>}
        {(state === 'connected' || state === 'failed') &&
          <Button variant="ghost" size="sm" disabled={busy || !runtime || check === 'busy'} title={t('probeHint')} onClick={checkClick}>{t('checkLabel')}</Button>}
        {!row.product && <Button variant="ghost" size="sm" disabled={busy} title={t('copyToOther')} onClick={copyClick}>{t('copyAction')}</Button>}
        <Button variant="ghost" size="sm" disabled={busy} onClick={toggleClick}>{row.disabled ? t('enableAction') : t('disableAction')}</Button>
        {!row.product && <Button variant="ghost" size="sm" disabled={busy} onClick={editClick}>{t('edit')}</Button>}
        {!row.product && <Button variant="ghost" size="sm" disabled={busy} onClick={deleteClick}>{t('delete')}</Button>}
      </div>
      {state === 'reconnecting' && wait > 0 && <p className="dpc-intro">{t(mcpErrorKey(errorText))} {t('reconnectWait').replace('{seconds}', String(wait))}</p>}
      {state === 'failed' && <p className="dpc-formError">{t(mcpErrorKey(errorText))}{runtime?.reason === 'gave-up' ? ' ' + t('reconnectGaveUp') : ''}</p>}
      {(state === 'failed' || state === 'reconnecting') && errorText && <details className="dpc-formError"><summary>{t('viewDetails')}</summary>
        {row.url && <p>{t('checkAddress')} {hostOf(row.url)}</p>}
        <p>{t('checkHint')}</p>
        <p>{errorText}</p>
      </details>}
      {row.shadowed === true && <p className="dpc-formError">{t(row.product ? 'productConflict' : 'shadowedByGlobal')}</p>}
      {check && <div className="dpc-result" role="status">
        {check === 'busy' && t('checkRunning')}
        {check !== 'busy' && <>
          <span className={check.ok ? 'dpc-intro' : 'dpc-formError'}>{check.ok ? t('checkOk') : t(mcpErrorKey(check.detail))}</span>
          {check.detail && !check.ok && <details><summary>{t('viewDetails')}</summary>{check.detail}</details>}
          {check.tools && <details>
            <summary>{t('advertisedTools')} ({check.tools.length}{check.truncated && '+'})</summary>
            <ul>{check.tools.map(name => <li key={name}>{name}</li>)}</ul>
          </details>}
        </>}
      </div>}
    </li>
  )
}

export function McpTab(props: { t: Translate; injected: McpInjected; serverTarget?: { name: string } | undefined; onOpenSkills?: (id: string) => void; leaveGuard?: CapabilitiesSectionProps['leaveGuard'] }): ReactElement {
  const { t, injected } = props
  const [servers, setServers] = useState<McpRow[] | null>(null)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [confirmRow, setConfirmRow] = useState<McpRow | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importItems, setImportItems] = useState<Array<{ server: ImportedServerView; existing: boolean; checked: boolean }> | null>(null)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState(false)
  const [restartConfirm, setRestartConfirm] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const { feedback, show, clear } = useFeedback()
  const [formError, setFormError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [pasting, setPasting] = useState(true)
  const [pasteJson, setPasteJson] = useState('')
  const [pasteError, setPasteError] = useState<string | null>(null)
  /** Connectivity probes keyed by `${scope}/${id}`; absent = never checked. */
  const [checks, setChecks] = useState<Record<string, CheckResult | 'busy'>>({})
  const [example, setExample] = useState<EditorState['transport']>('stdio')
  const [now, setNow] = useState(() => Date.now())
  const [confirmation, setConfirmation] = useState<{ title: string; proceed(): void } | null>(null)
  const initial = useRef<EditorState | null>(null)
  const scan = useRef(0)
  const dirty = editor !== null && (pasteJson.trim() !== '' || JSON.stringify(initial.current) !== JSON.stringify(editor))
  const leave = useCallback((proceed: () => void) => {
    if (busy) return
    if (dirty) setConfirmation({ title: t('discard'), proceed })
    else proceed()
  }, [dirty, busy, t])
  useLayoutEffect(() => {
    const guard = props.leaveGuard
    if (!guard || !editor) return
    guard.current = leave
    return () => { if (guard.current === leave) guard.current = null }
  }, [props.leaveGuard, leave, editor])
  const importScope = editor?.scope ?? 'profile'


  const openImport = useCallback(async (refresh = false): Promise<void> => {
    setImportOpen(true)
    if (!refresh && importItems !== null) return
    setImportItems(null)
    const request = ++scan.current
    try {
      const body = await injected.scanImport()
      if (scan.current !== request) return
      const existing = new Set(body.existing)
      setImportItems(body.servers.map(server => ({
        server,
        existing: existing.has(server.name),
        checked: !existing.has(server.name),
      })))
    } catch (error) {
      if (scan.current !== request) return
      setImportItems([])
      show(false, `${t('failed')}: ${String(error instanceof Error ? error.message : error)}`)
    }
  }, [injected, importItems, show, t])

  const doImport = useCallback(async (): Promise<void> => {
    if (importItems === null) return
    const items = importItems
      .filter(item => item.checked && !item.existing)
      .map(item => ({ agent: item.server.agent, name: item.server.name }))
    setBusy(true)
    try {
      const body = await injected.applyImport(items, importScope)
      const failed = body.results.filter(item => !item.ok)
      const applied = body.applied === true
      const outcome = t(applied ? 'appliedLive' : 'restartNeeded')
      show(failed.length === 0, failed.length === 0
        ? outcome
        : `${t('failed')}: ${failed.map(item => `${item.name} (${item.error})`).join(', ')}`)
      setEditor(null)
      setImportItems(null)
      setImportOpen(false)
      setPending(!applied)
      setReload(value => value + 1)
    } catch (error) {
      show(false, `${t('failed')}: ${String(error instanceof Error ? error.message : error)}`)
    } finally {
      setBusy(false)
    }
  }, [importItems, importScope, injected, show, t])

  const reloadList = useCallback((showPending: boolean): void => {
    setReload(value => value + 1)
    if (showPending) setPending(true)
  }, [])

  useEffect(() => {
    let current = true
    void injected.list().then(
      (body) => {
        if (!current) return
        setServers(body.servers)
        if (body.globalError !== undefined && body.globalError !== '') {
          show(false, `${t('globalLayerError')}: ${body.globalError}`)
        }
      },
      (error: unknown) => { if (current) { setServers(old => old ?? []); show(false, `${t('failed')}: ${error instanceof Error ? error.message : String(error)}`) } },
    )
    return () => { current = false }
  }, [injected, reload, t, show])

  useEffect(() => {
    if (!servers?.some((row) => {
      const state = runtimeState(row)
      return state === 'connecting' || state === 'reconnecting'
        || state === 'waiting-credentials' || state === 'waiting-authorization'
        || (row.product === true && state === 'failed')
    })) return
    const timer = window.setTimeout(() => { setReload(value => value + 1) }, 2500)
    return () => { window.clearTimeout(timer) }
  }, [servers])

  useEffect(() => {
    if (!servers?.some(row => row.runtime?.state === 'reconnecting')) return
    const timer = window.setInterval(() => { setNow(Date.now()) }, 1000)
    return () => { window.clearInterval(timer) }
  }, [servers])

  const openCreate = useCallback((): void => {
    setImportOpen(false)
    setImportItems(null)
    setPasting(true)
    setFormError(null)
    setPasteError(null)
    setPasteJson('')
    initial.current = { id: '', scope: 'profile', serverName: '', transport: 'stdio', command: '', args: '', env: '', url: '', headers: '' }
    setEditor(initial.current)
  }, [])

  const openEdit = useCallback((row: McpRow): void => {
    setPasting(false)
    setFormError(null)
    setPasteError(null)
    setPasteJson('')
    setImportOpen(false)
    initial.current = {
      id: row.id,
      scope: row.scope,
      serverName: row.serverName,
      transport: row.transport,
      command: row.command ?? '',
      args: (row.args ?? []).join('\n'),
      env: mapToPairs(row.env, '='),
      url: row.url ?? '',
      headers: mapToPairs(row.headers, ':'),
    }
    setEditor(initial.current)
  }, [])

  const formatJson = useCallback((): string | undefined => {
    try {
      const text = JSON.stringify(JSON.parse(pasteJson), null, 2)
      setPasteError(null)
      return text
    } catch (error) {
      const position = /position (\d+)/.exec(String(error))
      let location = ''
      if (position) {
        const lines = pasteJson.slice(0, Number(position[1])).split('\n')
        location = ` · ${t('line')} ${lines.length} · ${t('column')} ${(lines.at(-1)?.length ?? 0) + 1}`
      }
      setPasteError(t('badJson') + location)
      return undefined
    }
  }, [pasteJson, t])

  const replaceJson = useCallback((value: string): void => {
    const proceed = () => {
      setPasteJson(value)
      setPasteError(null)
    }
    if (pasteJson.trim() && pasteJson !== value) setConfirmation({ title: t('replaceJson'), proceed })
    else proceed()
  }, [pasteJson, t])

  /** Fill the form from pasted JSON (mcpServers wrapper, bare entry, dsh row). */
  const doPasteFill = useCallback((): void => {
    if (editor === null || pasteJson.trim() === '') return
    const formatted = formatJson()
    if (formatted === undefined) return
    const parsed = parseMcpJson(formatted)
    if ('error' in parsed) {
      setPasteError(t(parsed.error === 'singleServer' ? 'singleServer' : 'badJson'))
      return
    }
    // Existing rows keep their identity (serverName + transport); a pasted
    // config of the other transport cannot apply to them.
    const lockIdentity = editor.id !== ''
    if (lockIdentity && parsed.transport !== editor.transport) {
      setPasteError(t('pasteTransportMismatch'))
      return
    }
    setPasteError(null)
    setPasting(false)
    setFormError(null)
    setEditor({
      ...editor,
      ...(parsed.serverName !== undefined && !lockIdentity ? { serverName: parsed.serverName } : {}),
      ...(!lockIdentity ? { transport: parsed.transport } : {}),
      ...(parsed.transport === 'stdio'
        ? {
          command: parsed.command ?? editor.command,
          args: (parsed.args ?? []).join('\n'),
          env: mapToPairs(parsed.env, '='),
        }
        : {
          url: parsed.url ?? editor.url,
          headers: mapToPairs(parsed.headers, ':'),
        }),
    })
  }, [editor, pasteJson, t, formatJson])

  const doSave = useCallback(async (): Promise<void> => {
    if (editor === null) return
    setBusy(true)
    setFormError(null)
    try {
      const result = await injected.save({
        id: editor.id,
        scope: editor.scope,
        serverName: editor.serverName.trim(),
        transport: editor.transport,
        ...editorTransportFields(editor),
      })
      setEditor(null)
      const applied = result.applied === true
      show(true, applied ? t('appliedLive') : t('restartNeeded'))
      reloadList(!applied)
    } catch (error) {
      setFormError(String(error instanceof Error ? error.message : error))
    } finally {
      setBusy(false)
    }
  }, [editor, injected, reloadList, show, t])

  const applyRowMutation = useCallback(async (operation: () => Promise<{ applied?: boolean }>): Promise<void> => {
    setBusy(true)
    try {
      const result = await operation()
      const applied = result.applied === true
      show(true, applied ? t('appliedLive') : t('restartNeeded'))
      reloadList(!applied)
    } catch (error) {
      show(false, `${t('failed')}: ${String(error instanceof Error ? error.message : error)}`)
    } finally {
      setBusy(false)
    }
  }, [reloadList, show, t])

  const doToggle = useCallback(async (row: McpRow): Promise<void> => {
    await applyRowMutation(() => injected.toggle(row.id, !row.disabled, row.scope))
  }, [injected, applyRowMutation])

  const doRemove = useCallback(async (): Promise<void> => {
    if (confirmRow === null) return
    try {
      await applyRowMutation(() => injected.remove(confirmRow.id, confirmRow.scope))
    } finally {
      setConfirmRow(null)
    }
  }, [confirmRow, injected, applyRowMutation])

  /** Retry one failed or backing-off row without locking the rest of the list. */
  const retry = useCallback(async (row: McpRow): Promise<void> => {
    try {
      const result = await injected.retry(row.id, row.scope)
      show(result.ok, t(result.ok ? 'runtime-connecting' : 'retryUnavailable'))
      setReload(value => value + 1)
    } catch (error) {
      show(false, String(error))
    }
  }, [injected, show, t])

  const doCheck = useCallback(async (row: McpRow): Promise<void> => {
    const key = `${row.scope}/${row.id}`
    setChecks(current => ({ ...current, [key]: 'busy' }))
    try {
      const result = await injected.check(row.id, row.scope)
      setChecks(current => ({ ...current, [key]: result }))
    } catch (error) {
      setChecks(current => ({ ...current, [key]: { ok: false, detail: String(error instanceof Error ? error.message : error) } }))
    }
  }, [injected])

  /** Duplicate the row into the other patch layer (ids dedupe server-side). */
  const doCopy = useCallback(async (row: McpRow): Promise<void> => {
    const toScope: McpScope = row.scope === 'global' ? 'profile' : 'global'
    await applyRowMutation(() => injected.copy(row.id, row.scope, toScope))
  }, [injected, applyRowMutation])

  const doRestart = useCallback((): void => {
    setRestartConfirm(false)
    setRestarting(true)
    void injected.restart()
    // 桌面模式：壳层重启完成后会重载窗口。独立模式：轮询本源，恢复即刷新。
    if (injected.desktop) return
    const deadline = Date.now() + 60_000
    const poll = (): void => {
      if (Date.now() > deadline) return
      window.setTimeout(() => {
        void injected.list().then(
          () => { window.location.reload() },
          () => { poll() },
        )
      }, 1500)
    }
    window.setTimeout(poll, 3000)
  }, [injected])

  const openImportClick = useCallback((): void => {
    openCreate()
    void openImport(true)
  }, [openCreate, openImport])

  const openRestartConfirm = useCallback((): void => {
    setRestartConfirm(true)
  }, [])

  const checkRow = useCallback((row: McpRow): void => {
    void doCheck(row)
  }, [doCheck])

  const copyRow = useCallback((row: McpRow): void => {
    void doCopy(row)
  }, [doCopy])

  const toggleRow = useCallback((row: McpRow): void => {
    void doToggle(row)
  }, [doToggle])

  const deleteRow = useCallback((row: McpRow): void => {
    setConfirmRow(row)
  }, [])

  const closeEditor = useCallback((): void => {
    leave(() => {
      scan.current++
      setEditor(null)
      setImportOpen(false)
      setImportItems(null)
      setPasteJson('')
    })
  }, [leave])

  const onSaveClick = useCallback((): void => {
    void doSave()
  }, [doSave])

  const closeConfirm = useCallback((): void => {
    setConfirmRow(null)
  }, [])

  const onRemoveClick = useCallback((): void => {
    void doRemove()
  }, [doRemove])

  const closeRestartConfirm = useCallback((): void => {
    setRestartConfirm(false)
  }, [])

  const onImportClick = useCallback((): void => {
    void doImport()
  }, [doImport])

  const openManual = useCallback((): void => {
    openCreate()
    setPasting(false)
  }, [openCreate])
  const retryRow = useCallback((row: McpRow): void => {
    void retry(row)
  }, [retry])
  const changeScope = useCallback((scope: McpScope): void => {
    setEditor(current => current === null ? current : { ...current, scope })
  }, [])
  const changeTransport = useCallback((transport: EditorState['transport']): void => {
    setEditor(current => current === null ? current : { ...current, transport })
  }, [])
  const formatPaste = useCallback((): void => {
    const formatted = formatJson()
    if (formatted) setPasteJson(formatted)
  }, [formatJson])
  const clearPaste = useCallback((): void => { replaceJson('') }, [replaceJson])
  const insertExample = useCallback((): void => {
    replaceJson(mcpJsonExample(example))
  }, [example, replaceJson])
  const closeConfirmation = useCallback((): void => { setConfirmation(null) }, [])
  const proceedConfirmation = useCallback((): void => {
    setConfirmation(null)
    confirmation?.proceed()
  }, [confirmation])

  let restartHint: string | false = t(injected.desktop ? 'restartDesktopHint' : 'restartOtherHint')
  if (restarting) restartHint = !injected.desktop && t('restartPortHint')
  const restartBanner = (
    <div className="dpc-banner" data-kind="info" role="status">
      <StateDot state="ongoing" size={10} />
      <div className="dpc-bannerBody">
        <span>{restarting ? t('restarting') : t('restartNeeded')}</span>
        <span className="dpc-bannerHint">
          {restartHint}
        </span>
      </div>
    </div>
  )

  const serverTotal = servers?.length ?? 0
  const connectedServers = servers?.filter(row => runtimeState(row) === 'connected').length ?? 0
  const connectingServers = servers?.filter(row => runtimeState(row) === 'connecting').length ?? 0
  const reconnectingServers = servers?.filter(row => runtimeState(row) === 'reconnecting').length ?? 0
  const failedServers = servers?.filter(row => runtimeState(row) === 'failed').length ?? 0
  const waitingServers = servers?.filter((row) => {
    const state = runtimeState(row)
    return state === 'waiting-credentials' || state === 'waiting-authorization'
  }).length ?? 0


  return (
    <div className="dpc-pane">
      <FeedbackToast feedback={feedback} onDone={clear} />
      <div className="dpc-catalog" hidden={editor !== null}>
        <div className="dpc-paneTop">
          <div className="dpc-head">
            <IconApi size={14} aria-hidden="true" />
            <h3>{t('mcpTitle')}</h3>
            <span className="dpc-spacer" />
            {!injected.desktop && <Button variant="ghost" size="sm" disabled={restarting} onClick={openRestartConfirm}>{t('restart')}</Button>}
            <Button variant="ghost" size="sm" onClick={openImportClick}>{t('importServers')}</Button>
            <Button variant="primary" size="sm" onClick={openCreate}>{t('addServer')}</Button>
          </div>

          {(pending || restarting) && restartBanner}

          <div className="dpc-listHead">
            {serverTotal > 0 && <span className="dpc-count">{t('totalCount')} {serverTotal}
              {' · '}{t('connectedCount')} {connectedServers}
              {connectingServers > 0 && <>{' · '}{t('connectingCount')} {connectingServers}</>}
              {reconnectingServers > 0 && <>{' · '}{t('reconnectingCount')} {reconnectingServers}</>}
              {failedServers > 0 && <>{' · '}{t('failedCount')} {failedServers}</>}
              {waitingServers > 0 && <>{' · '}{t('waitingCount')} {waitingServers}</>}
            </span>}
            <span className="dpc-spacer" />
            <button type="button" className="dpc-refresh" aria-label={t('refresh')} title={t('refresh')} disabled={busy} onClick={() => { setReload(value => value + 1) }}>
              <IconRefresh size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="dpc-scroll">
          {servers === null && <p className="dpc-empty" role="status">{t('loading')}</p>}
          {servers !== null && servers.length === 0 && <div className="dpc-guide">
            <h3>{t('emptyMcp')}</h3><p>{t('guide')}</p>
            <Button variant="outline" onClick={openCreate}>{t('paste')}</Button>
            <Button variant="ghost" onClick={openManual}>{t('manual')}</Button>
            <Button variant="ghost" onClick={openImportClick}>{t('importServers')}</Button>
          </div>}
          {servers !== null && servers.length > 0 && (
            <ul className="dpc-rows">
              {servers.map(row => (
                <McpServerCard
                  key={`${row.scope}/${row.id}`}
                  row={row}
                  onOpenSkills={props.onOpenSkills}
                  serverTarget={props.serverTarget}
                  t={t}
                  busy={busy}
                  now={now}
                  check={checks[`${row.scope}/${row.id}`]}
                  onRetry={retryRow}
                  onCheck={checkRow}
                  onCopy={copyRow}
                  onToggle={toggleRow}
                  onEdit={openEdit}
                  onDelete={deleteRow}
                />
              ))}
            </ul>
          )}
        </div>

      </div>
      {editor && <section className="dpc-editor">
        <div className="dpc-editorTop">
          <div className="dpc-cardRow">
            <Button variant="ghost" size="sm" autoFocus disabled={busy} onClick={closeEditor}>← {t('backMcp')}</Button>
            <strong>{t(editor.id ? 'editServer' : 'addServer')}</strong>
          </div>
          <div className="dpc-segments">
            <button type="button" disabled={busy} className="dpc-segment" data-active={pasting && !importOpen} aria-pressed={pasting && !importOpen}
              onClick={() => { setImportOpen(false); setPasting(true) }}>{t('paste')}</button>
            <button type="button" disabled={busy} className="dpc-segment" data-active={!pasting && !importOpen} aria-pressed={!pasting && !importOpen}
              onClick={() => { setImportOpen(false); setPasting(false) }}>{t('manual')}</button>
            {!editor.id && <button type="button" disabled={busy} className="dpc-segment" data-active={importOpen} aria-pressed={importOpen}
              onClick={() => void openImport()}>{t('importServers')}</button>}
          </div>
        </div>
        <div className="dpc-editorScroll" key={importOpen ? 'import' : String(pasting)}>
          <div className="dpc-form">
            <div className="dpc-scope">
              <span>{t('scopeLabel')}</span>
              <Choice<McpScope> label={t('scopeLabel')} value={editor.scope} disabled={!!editor.id || busy}
                options={[{ id: 'profile', label: t('scopeProfile') }, { id: 'global', label: t('scopeGlobal') }]}
                onChange={changeScope} />
              <span className="dpc-formatHint">{t('scopeHint')}</span>
            </div>
            {importOpen && <>
              <p className="dpc-intro">{t('importIntro')}</p>
              {importItems === null && <p className="dpc-empty" role="status">{t('loading')}</p>}
              {importItems !== null && importItems.length === 0 && <p className="dpc-empty">{t('importEmpty')}</p>}
              {importItems !== null && importItems.length > 0 && (
                <div className="dpc-importScroll">
                  {importGroups(importItems).map((group) => {
                    const selectable = group.items
                      .filter(({ item }) => !item.existing)
                      .map(({ index }) => index)
                    const allChecked = selectable.length > 0
                  && selectable.every(index => importItems[index]?.checked)
                    return (
                      <section className="dpc-importGroup" key={group.agent}>
                        <div className="dpc-importHead">
                          <span className="dpc-tag" data-kind="source">{group.label}</span>
                          <span className="dpc-importCount">{group.items.length}</span>
                          {selectable.length > 0 && (
                            <label className="dpc-importAll">
                              <input
                                type="checkbox"
                                checked={allChecked}
                                onChange={(event) => {
                                  const indices = new Set(selectable)
                                  setImportItems(importItems.map((item, index) => indices.has(index)
                                    ? { ...item, checked: event.target.checked }
                                    : item))
                                }}
                              />
                              {t('importSelectAll')}
                            </label>
                          )}
                        </div>
                        <ul className="dpc-cards" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
                          {group.items.map(({ item, index }) => {
                            const command = item.server.transport === 'stdio'
                              ? `${item.server.command ?? ''} ${(item.server.args ?? []).join(' ')}`.trim()
                              : item.server.url ?? ''
                            return (
                              <li className="dpc-card" key={`${item.server.agent}/${item.server.name}`} style={{ opacity: item.existing ? 0.55 : 1 }}>
                                <div className="dpc-cardTop">
                                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, cursor: item.existing ? 'default' : 'pointer' }}>
                                    <input
                                      type="checkbox"
                                      checked={item.checked}
                                      disabled={item.existing}
                                      onChange={(event) => {
                                        const next = importItems.slice()
                                        next[index] = { ...item, checked: event.target.checked }
                                        setImportItems(next)
                                      }}
                                    />
                                    <strong className="dpc-cardTitle" title={item.server.name}>{item.server.name}</strong>
                                  </label>
                                  <span className="dpc-tag">{item.server.transport}</span>
                                  {item.existing && <span className="dpc-tag">{t('importExisting')}</span>}
                                </div>
                                <p className="dpc-cardDesc" title={command}>{command}</p>
                              </li>
                            )
                          })}
                        </ul>
                      </section>
                    )
                  })}
                </div>
              )}
            </>}
            {!importOpen && pasting && <>
              <div className="dpc-cardRow">
                <label htmlFor="dpc-json">{t('formatPaste')}</label>
                <span className="dpc-spacer" />
                <Button variant="ghost" size="sm" disabled={!pasteJson.trim()} onClick={formatPaste}>{t('formatJson')}</Button>
                <Button variant="ghost" size="sm" disabled={!pasteJson} onClick={clearPaste}>{t('clearJson')}</Button>
              </div>
              <textarea id="dpc-json" spellCheck={false} className="dpc-textarea dpc-json" placeholder={t('jsonPlaceholder')}
                value={pasteJson} onChange={(event) => { setPasteError(null); setPasteJson(event.target.value) }} />
              {pasteError && <p role="alert" className="dpc-formError">{pasteError}</p>}
              <div className="dpc-example">
                <div className="dpc-cardRow">
                  <div className="dpc-segments">
                    {(['stdio', 'streamable-http'] as const).map(kind =>
                      <button key={kind} type="button" className="dpc-segment" data-active={example === kind}
                        aria-pressed={example === kind} onClick={() => { setExample(kind) }}>{t(kind === 'stdio' ? 'localExample' : 'httpExample')}</button>)}
                  </div>
                  <span className="dpc-spacer" />
                  <Button variant="outline" size="sm" onClick={insertExample}>{t('insertExample')}</Button>
                </div>
                <pre className="dpc-code">{mcpJsonExample(example)}</pre>
                <p className="dpc-formatHint">{t('exampleHint')}</p>
              </div>
            </>}
            {!importOpen && !pasting && <>
              <label className="dpc-label">
                <span>{t('serverName')}</span>
                <input
                  className="dpc-input"
                  value={editor.serverName}
                  disabled={editor.id !== ''}
                  onChange={(event) => { setEditor({ ...editor, serverName: event.target.value }) }}
                />
              </label>
              <div className="dpc-label">
                <span>{t('transport')}</span>
                <Choice<EditorState['transport']> label={t('transport')} value={editor.transport} disabled={editor.id !== ''}
                  options={[{ id: 'stdio', label: t('transportStdio') }, { id: 'streamable-http', label: t('transportHttp') }]}
                  onChange={changeTransport} />
              </div>
              {editor.transport === 'stdio' ? (
                <>
                  <label className="dpc-label">
                    <span>{t('command')}</span>
                    <input className="dpc-input" value={editor.command} onChange={(event) => { setEditor({ ...editor, command: event.target.value }) }} />
                  </label>
                  <label className="dpc-label">
                    <span>{t('args')}</span>
                    <textarea className="dpc-textarea" data-short="true" value={editor.args} onChange={(event) => { setEditor({ ...editor, args: event.target.value }) }} />
                  </label>
                  <details className="dpc-format" open={Boolean(editor.env)}><summary>{t('advanced')}</summary>
                    <label className="dpc-label">
                      <span>{t('envPairs')}</span>
                      <textarea className="dpc-textarea" data-short="true" value={editor.env} onChange={(event) => { setEditor({ ...editor, env: event.target.value }) }} />
                    </label></details>
                </>
              ) : (
                <>
                  <label className="dpc-label">
                    <span>{t('url')}</span>
                    <input className="dpc-input" value={editor.url} onChange={(event) => { setEditor({ ...editor, url: event.target.value }) }} />
                  </label>
                  <details className="dpc-format" open={Boolean(editor.headers)}><summary>{t('advanced')}</summary>
                    <label className="dpc-label">
                      <span>{t('headersPairs')}</span>
                      <textarea className="dpc-textarea" data-short="true" value={editor.headers} onChange={(event) => { setEditor({ ...editor, headers: event.target.value }) }} />
                    </label></details>
                </>
              )}
              <details className="dpc-format">
                <summary>{t('formatTitle')}</summary>
                <div className="dpc-form">
                  <p className="dpc-formatHint">{t('formatYamlHint')}</p>
                  <pre className="dpc-code">{mcpRowYaml({
                    serverName: editor.serverName,
                    transport: editor.transport,
                    ...editorTransportFields(editor),
                  })}</pre>
                  <p className="dpc-formatHint">{t('formatJsonHint')}</p>
                  <pre className="dpc-code">{mcpJsonExample(editor.transport)}</pre>
                </div>
              </details>
            </>}
          </div>
        </div>
        <div className="dpc-footer">
          {formError && <p className="dpc-formError" role="alert">{formError}</p>}
          <span className="dpc-spacer" />
          <Button variant="ghost" disabled={busy} onClick={closeEditor}>{t('cancel')}</Button>
          {importOpen && <Button variant="primary" disabled={busy || !importItems?.some(item => item.checked && !item.existing)} onClick={onImportClick}>{t('importSelected')}</Button>}
          {!importOpen && pasting && <Button variant="primary" disabled={!pasteJson.trim() || busy} onClick={doPasteFill}>{t('formatFill')}</Button>}
          {!importOpen && !pasting && <Button variant="primary" disabled={busy} onClick={onSaveClick}>{t('save')}</Button>}
        </div>
      </section>}
      <Modal open={confirmation !== null} title={confirmation?.title ?? ''} onClose={closeConfirmation}
        footer={<>
          <Button variant="ghost" onClick={closeConfirmation}>{t('cancel')}</Button>
          <Button variant="primary" onClick={proceedConfirmation}>{t('proceed')}</Button>
        </>}
      />
      <Modal
        open={confirmRow !== null}
        onClose={closeConfirm}
        title={t('confirmRemove')}
        {...(confirmRow === null ? {} : { description: confirmRow.serverName })}
        footer={
          <>
            <Button variant="ghost" onClick={closeConfirm}>{t('cancel')}</Button>
            <Button variant="primary" disabled={busy} onClick={onRemoveClick}>{t('delete')}</Button>
          </>
        }
      >
        <p>{t('removeWarn')}</p>
      </Modal>

      <Modal
        open={restartConfirm}
        onClose={closeRestartConfirm}
        title={t('restartConfirmTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={closeRestartConfirm}>{t('cancel')}</Button>
            <Button variant="primary" onClick={doRestart}>{t('restartNow')}</Button>
          </>
        }
      >
        <p>{t('restartConfirmBody')}</p>
      </Modal>

    </div>
  )
}
