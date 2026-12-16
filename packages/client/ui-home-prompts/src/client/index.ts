/** New conversation task examples for the 智界 product profile. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { HomePrompts } from './HomePrompts.tsx'
import { dictionaries, type PromptKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Task categories, example labels and editable instructions. */
    'home-prompts': PromptKey
  }
}

/** Browser services required by the composer layer. */
export const inject = ['slots', 'locale']

/**
 * Register the localized examples for the lifetime of the composer frame.
 * @param ctx - Client plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register('home-prompts', dictionaries), 'home-prompts: dictionaries')
  ctx.slots.inject('conversation.composer.frame', () => ctx.slots.register({
    name: 'conversation.composer.frame',
    id: 'home-prompts',
    locale: 'home-prompts',
  }, HomePrompts))
}
