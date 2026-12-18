/** AIRouter conversation surfaces: table/dashboard cards for recorded tool results. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { AIROUTER_PRESENTATION } from '../report.ts'
import { AirouterCard } from './AirouterCard.tsx'
import { airouterDefinition } from './definition.ts'
import { AIRROUTER_EN, AIROUTER_NS, AIRROUTER_ZH } from './i18n.ts'

/** Services the AIRouter cards read. */
export const inject = ['slots', 'locale', 'uiConversation']

/**
 * Mount the AIRouter result card and its dictionaries.
 * @param ctx - client plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(AIROUTER_NS, { en: AIRROUTER_EN, zh: AIRROUTER_ZH }), 'xiaoshi-airouter: dictionaries')
  ctx.effect(() => ctx.uiConversation.events.register(airouterDefinition), 'xiaoshi-airouter: conversation definition')
  ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
    name: 'conversation.chat.node',
    key: AIROUTER_PRESENTATION,
    locale: AIROUTER_NS,
  }, AirouterCard))
}
