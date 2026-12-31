/** Built-in library panel and draft picker. */
import { MaterialError } from '../error.ts'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { dictionaries, type Label } from './locales.ts'
import { LibraryPanel, LibraryIcon, Picker, type Actions } from './Library.tsx'
import type { MaterialId } from '../protocol.ts'
import { thumbnailStore } from './Thumbnail.tsx'
import { createLibraryViewStore } from './browse.ts'
import { feedback, LibraryFeedback } from './feedback.tsx'
import { grant, submit, prepare } from './requests.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Account library and file picker. */
    'material-library': Label
  }
}

/** Services used for panel navigation and draft delivery. */
export const inject = ['slots', 'locale', 'uiWorkspace', 'sessions', 'conversation', 'documentThumbnail']

/**
 * Install the library and keep picker grants private to the composer that received them.
 * @param ctx - active client scope.
 */
export function apply(ctx: Context): void {
  const locale = 'material-library'
  const panel = locale as MainPanelId
  ctx.effect(() => ctx.locale.register(locale, dictionaries), 'material-library: labels')
  const t = ctx.locale.bind(locale)
  const grants = new Map<SessionId, Map<string, ReturnType<typeof grant>>>()
  const reuse = new Map<SessionId, Map<string, MaterialId>>()
  ctx.effect(() => () => { reuse.clear(); grants.clear() })
  const notify = (session: SessionId) => {
    const binding = ctx.sessions.binding(session)
    if (binding) ctx.conversation.input.for(binding.ctx).notify('error', t('partial'))
  }
  ctx.on('conversation/files-picked', (session, files) => {
    const pending = grants.get(session) ?? new Map<string, ReturnType<typeof grant>>()
    for (const { ref, file } of files) pending.set(ref, grant(file).catch(() => undefined))
    grants.set(session, pending)
  })
  ctx.on('conversation/files-accepted', (session, refs, attachments) => {
    const selected = reuse.get(session)
    reuse.delete(session)
    const ids = new Set([...refs, ...attachments].flatMap(token => selected?.get(token) ?? []))
    for (const id of ids) {
      void submit({ op: 'reuse', session, id }).catch(() => { notify(session) })
    }
    const pending = grants.get(session)
    grants.delete(session)
    for (const ref of new Set(refs)) {
      if (selected?.has(ref)) continue
      const proof = pending?.get(ref)
      if (proof) void proof.then(async (file) => {
        if (!file) throw new MaterialError('File grant unavailable', 'MATERIAL_GRANT_UNAVAILABLE')
        await submit({ op: 'add', session, ...file })
      }).catch((error: unknown) => {
        console.warn('Could not index the submitted file', error)
        notify(session)
      })
    }
  })
  const channel = feedback()
  ctx.effect(() => channel.dispose)
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'material-library.notice', inject: () => ({ channel }),
  }, LibraryFeedback))
  const actions: Actions = {
    channel,
    onReselect: (back) => {
      const dispose = ctx.on('sidebar/panel-reselected', (id) => { if (id === panel) back() })
      return () => { dispose() }
    },
    thumbnail: thumbnailStore((file, kind, signal) => ctx.documentThumbnail(file, kind, signal)),
    open: async (id, archived) => {
      if (archived) await ctx.uiWorkspace.unarchiveSession(id)
      ctx.uiWorkspace.openSession(id)
    },
    insert: async (items, session, workspace) => {
      const files = await Promise.all(items.map(prepare))
      const append = (target: SessionId) => {
        const tokens = reuse.get(target) ?? new Map<string, MaterialId>()
        const inserted = (file: File | string, token: string) => {
          const item = items[files.indexOf(file)]
          if (item) tokens.set(token, item.id)
        }
        if (!ctx.bail('conversation/append-files', target, files, inserted)) {
          throw new MaterialError('Draft rejected the files', 'MATERIAL_DRAFT_REJECTED')
        }
        reuse.set(target, tokens)
      }
      if (session) append(session)
      else if (workspace) await ctx.uiWorkspace.openWorkspace(workspace, append)
      else throw new MaterialError('No target workspace', 'MATERIAL_TARGET_UNAVAILABLE')
    },
  }
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist', id: panel, order: -1, locale, label: () => t('title'),
  }, LibraryIcon))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main', key: panel, locale, store: createLibraryViewStore(), inject: () => actions,
  }, LibraryPanel))
  ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left', id: locale, locale, inject: () => actions,
  }, Picker))
}
