/** Product-owned capabilities client: Settings section for Skills and MCP. */

import { createElement as h, type ReactNode } from 'react'
import { MemorySection } from './MemorySection.tsx'
import type { MemoryView } from '../memory-schema.ts'
import { CapabilitiesSection } from './CapabilitiesSection.tsx'
import type { McpInjected, McpRow, McpScope } from './McpTab.tsx'
import type { RootRowView, SkillsInjected, SkillRowView } from './SkillsTab.tsx'
import { CapabilitiesClientError } from './errors.ts'
import { zh, en, ja, es, fr, de, ru, pt } from './locales.ts'

/** Locale dictionary namespace owned by this plugin. */
export const NS = 'settings.pluginCapabilities'

/** The `t` function bound by the locale service. */
export interface Translate {
  (key: string): string
}

/** Minimal structural subset of the slots service. */
interface SlotsService {
  inject(slot: string, register: () => unknown): void
  register(meta: Record<string, unknown>, component: (props: CapabilitiesSectionProps) => ReactNode): unknown
}

/** Minimal structural subset of the locale service. */
interface LocaleService {
  register(namespace: string, dicts: Record<string, Record<string, string>>): unknown
  bind(namespace: string): Translate
}

/** The client cordis context this plugin relies on (structural). */
interface CapabilitiesClientContext {
  effect(callback: () => unknown, label?: string): void
  locale: LocaleService
  slots: SlotsService
}

/** Props the Settings shell passes to a `settings.section` entry. */
export interface CapabilitiesSectionProps {
  readonly leaveGuard?: { current: ((leave: () => void) => void) | null } | undefined
  readonly close: () => void
  readonly t: Translate
}

/** Same-origin fetch of the manager's host routes. */
async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new CapabilitiesClientError(body.error ?? `HTTP ${response.status}`, 'CAPABILITIES_HTTP_FAILED')
  return body
}

const post = (path: string, body: unknown): Promise<unknown> =>
  fetchJson(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export const name = '@deepseek-ai/dsh-client-ui-capabilities'
export const inject = ['slots', 'locale']

/** Loaded editable skill body and rendered invocation preview. */
export interface SkillBody { content: string; preview: string }

/** One foreign-agent server from the import scan. */
export interface ImportedServerView {
  agent: 'claude-code' | 'codex'
  name: string
  transport: 'stdio' | 'streamable-http'
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
}

/** Openable targets on the host (server resolves real paths). */
export type OpenTarget =
  | { target: 'user-skills' }
  | { target: 'skill'; name: string; workspace?: string }
  | { target: 'root'; id: string }

/** One registered workspace as the picker shows it. */
export interface WorkspaceItemView {
  id: string
  title: string
  path: string
  available: boolean
}

/** Skill import request/response shapes (server: POST /skills/import). */
export interface ImportRequest {
  source: { kind: 'folder' | 'file'; path: string } | { kind: 'zip'; data: string }
  dest: { kind: 'user' } | { kind: 'workspace'; id: string }
  conflict: 'skip' | 'overwrite'
}

/** Per-skill import outcomes returned after the host finishes the request. */
export interface ImportOutcomeView {
  ok: boolean
  imported: Array<{ name: string; overwritten: boolean }>
  skipped: string[]
  failed: Array<{ name: string; error: string }>
}

export function apply(ctx: CapabilitiesClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-capabilities: dictionaries')
  const t = ctx.locale.bind(NS)

  const wsQuery = (workspace?: string): string =>
    workspace === undefined || workspace === '' ? '' : `&workspace=${encodeURIComponent(workspace)}`

  const desktop = globalThis as {
    __DSH_DIRECTORY_PICKER__?: { pick: () => Promise<string | null> }
    __DSH_HOST_PATHS__?: { pathFor: (file: File) => string }
  }
  const skillsInjected: SkillsInjected = {
    pickFolder: desktop.__DSH_DIRECTORY_PICKER__?.pick,
    pathFor: desktop.__DSH_HOST_PATHS__?.pathFor,
    sources: () => fetchJson('/dsh-plugin-capabilities/sources'),
    saveSource: (id, value) => post('/dsh-plugin-capabilities/sources', { id, value }) as ReturnType<NonNullable<SkillsInjected['sources']>>,
    list: (options?: { workspace?: string }) =>
      fetchJson<{ skills: SkillRowView[] }>(`/dsh-plugin-capabilities/skills?1=1${wsQuery(options?.workspace)}`),
    get: (name: string, options?: { workspace?: string }) =>
      fetchJson<SkillBody>(`/dsh-plugin-capabilities/skill?name=${encodeURIComponent(name)}${wsQuery(options?.workspace)}`),
    save: (input: unknown) => post('/dsh-plugin-capabilities/skill/save', input) as Promise<{ ok: boolean }>,
    remove: (name: string) => post('/dsh-plugin-capabilities/skill/delete', { name }) as Promise<{ ok: boolean }>,
    policy: (names: string[], enabled: boolean, options?: { workspace?: string }) =>
      post('/dsh-plugin-capabilities/skill/policy', { names, enabled, ...(options?.workspace ? { workspace: options.workspace } : {}) }) as Promise<{ ok: boolean }>,
    open: (target: OpenTarget) => post('/dsh-plugin-capabilities/open', target) as Promise<{ ok: boolean }>,
    copy: (name: string, options?: { workspace?: string }) =>
      post('/dsh-plugin-capabilities/skill/copy', { name, ...(options?.workspace ? { workspace: options.workspace } : {}) }) as Promise<{ ok: boolean; name: string }>,
    roots: () => fetchJson<{ roots: RootRowView[] }>('/dsh-plugin-capabilities/roots'),
    addRoot: (input: { kind: 'local' | 'git'; path?: string; url?: string }) =>
      post('/dsh-plugin-capabilities/roots/add', input) as Promise<{ ok: boolean; root: RootRowView }>,
    removeRoot: (id: string) => post('/dsh-plugin-capabilities/roots/remove', { id }) as Promise<{ ok: boolean }>,
    workspaces: () => fetchJson<{ supported: boolean; items: WorkspaceItemView[] }>('/dsh-plugin-capabilities/workspaces'),
    importSkills: (input: ImportRequest) => post('/dsh-plugin-capabilities/skills/import', input) as Promise<ImportOutcomeView>,
  }

  const mcpInjected: McpInjected = {
    list: () => fetchJson<{ servers: McpRow[]; globalError?: string }>('/dsh-plugin-capabilities/mcp'),
    save: (input: unknown) => post('/dsh-plugin-capabilities/mcp/save', input) as Promise<{ ok: boolean; id: string; applied?: boolean; restartNeeded?: boolean }>,
    toggle: (id: string, disabled: boolean, scope: McpScope) =>
      post('/dsh-plugin-capabilities/mcp/toggle', { id, disabled, scope }) as Promise<{ ok: boolean; applied?: boolean; restartNeeded?: boolean }>,
    remove: (id: string, scope: McpScope) => post('/dsh-plugin-capabilities/mcp/remove', { id, scope }) as Promise<{ ok: boolean; applied?: boolean; restartNeeded?: boolean }>,
    retry: (id: string, scope: McpScope) => post('/dsh-plugin-capabilities/mcp/check', { id, scope, retry: true }) as Promise<{ ok: boolean }>,
    check: (id: string, scope: McpScope) => post('/dsh-plugin-capabilities/mcp/check', { id, scope }) as Promise<{ ok: boolean; detail?: string }>,
    copy: (id: string, scope: McpScope, toScope: McpScope) =>
      post('/dsh-plugin-capabilities/mcp/copy', { id, scope, toScope }) as Promise<{ ok: boolean; id: string; applied?: boolean; restartNeeded?: boolean }>,
    scanImport: () => fetchJson<{ servers: ImportedServerView[]; existing: string[] }>('/dsh-plugin-capabilities/import/scan'),
    applyImport: (items: Array<{ agent: string; name: string }>, scope: McpScope) =>
      post('/dsh-plugin-capabilities/import/apply', { items, scope }) as Promise<{ ok: boolean; results: Array<{ name: string; ok: boolean; error?: string }>; applied?: boolean; restartNeeded?: boolean }>,
    restart: async (): Promise<void> => {
      if (window.dshDesktop !== undefined) return
      try { await post('/dsh-plugin-capabilities/restart', {}) } catch (_connectionClosedDuringRestart) { /* Restart closes the transport; desktop or polling owns recovery. */ }
    },
    desktop: window.dshDesktop !== undefined,
  }

  const request = (body: object) => post('/dsh-plugin-capabilities/memory', body) as Promise<MemoryView>
  ctx.effect(() => { ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'product-memory',
    order: 16,
    label: () => t('memoryTitle'),
    locale: NS,
  }, (props: CapabilitiesSectionProps) => h(MemorySection, { t, request, leaveGuard: props.leaveGuard }))) }, 'ui-capabilities: memory settings')

  // Settings nav only: product disables the Plugins panel, so do not use plugins.item.
  ctx.effect(() => { ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'capabilities',
    order: 15,
    label: () => t('sectionNav'),
    locale: NS,
  }, (props: CapabilitiesSectionProps) => h(CapabilitiesSection, {
    leaveGuard: props.leaveGuard,
    t,
    skills: skillsInjected,
    mcp: mcpInjected,
  }))) }, 'ui-capabilities: settings.section')
}


/** Browser aliases for the shared market records. */
export type {
  MarketSkillItem as MarketSkillItemView,
  MarketSkillRepo as MarketRepoView,
  MarketMcpServer as MarketServerView,
} from '../market-types.ts'
