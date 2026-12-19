/**
 * XiaoShi Desktop client surfaces: the served brand marks, the settings roster, and the voice activity. The whole surface
 * belongs to the Desktop application; a plain web composition mounts nothing.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type { ConfigForms } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  ACCOUNT_NS, BRAND_NS, IAM_NS, MONITORING_NS, PLATFORM_NS, registerDictionaries,
} from './locales.ts'
import { installRuneLogoStyles, installSettingsStyles, installTitle } from './styles.ts'
import { hasDesktop } from './desktop.ts'
import { HeroBrandMarkEntry, SidebarBrandMarkEntry } from './brand.tsx'
import { IamSection } from './iam.tsx'
import {
  BillingEntry, KeysEntry, VoiceComposer, VoiceEntry,
} from './account.tsx'
import { PlatformSection, sectionIcon, type SectionIconKind } from './platform.tsx'
import { BusinessCard } from './BusinessCard.tsx'
import { businessDefinition } from './business-definition.ts'
import { BUSINESS_PRESENTATION } from '../business-report.ts'
import { MonitoringCard } from './MonitoringCard.tsx'
import type {} from '@deepseek-ai/dsh-client-ui-session-status/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { Workbench, WorkbenchIcon } from './Workbench.tsx'
import { HeroQuickStart } from './HeroQuickStart.tsx'
import { monitoringDefinition } from './monitoring-definition.ts'
import { MONITORING_PRESENTATION } from '../monitoring-report.ts'

/** Services the XiaoShi surfaces read: the slot registry, the locale runtime, and the RPC carrier. */
export const inject = ['slots', 'locale', 'connection', 'uiConversation', 'uiWorkspace', 'uiSession.sessionStatus']

/**
 * Settings-section ids whose rail glyph this package draws, paired with the
 * glyph family. The shell only knows the stock section ids; without these the
 * whole XiaoShi roster would fall back to one gear glyph.
 */
const SECTION_ICON_IDS: readonly (readonly [id: string, kind: SectionIconKind])[] = [
  ['xiaoshi-platform', 'platform'],
  ['xiaoshi-iam', 'account'],
  ['models', 'models'],
  ['xiaoshi-airouter-plans', 'plans'],
  ['xiaoshi-airouter-keys', 'keys'],
  ['xiaoshi-airouter-voice', 'voice'],
]

/** Settings-section entry of one AIRouter account page. */
type AccountSectionEntry = typeof BillingEntry

/** AIRouter account pages in rail order, each with its dictionary key and entry component. */
const ACCOUNT_ENTRIES: readonly (readonly [
  id: string,
  key: string,
  order: number,
  entry: AccountSectionEntry,
])[] = [
  ['xiaoshi-airouter-plans', 'plans', 9, BillingEntry],
  ['xiaoshi-airouter-keys', 'keys', 10, KeysEntry],
  ['xiaoshi-airouter-voice', 'voice', 12, VoiceEntry],
]

/**
 * Mount every XiaoShi client surface into a Desktop composition.
 * @param ctx - client plugin context.
 */
export function apply(ctx: Context): void {
  // The XiaoShi surface belongs to the desktop application; the web profile
  // never grows these seats.
  if (!hasDesktop()) return
  ctx.effect(installTitle, 'xiaoshi: document title')
  ctx.effect(installRuneLogoStyles, 'rune: logo theme')
  ctx.effect(installSettingsStyles, 'xiaoshi: settings layout')
  ctx.effect(
    () => registerDictionaries((ns, locale, dict) => ctx.locale.register(ns, locale, dict)),
    'xiaoshi: dictionaries',
  )
  const brandT = ctx.locale.bind(BRAND_NS)
  const iamT = ctx.locale.bind(IAM_NS)
  const accountT = ctx.locale.bind(ACCOUNT_NS)
  const platformT = ctx.locale.bind(PLATFORM_NS)
  ctx.effect(() => {
    let reset = ctx.uiConversation.setHeroHeadline(brandT('heroHeadline'))
    const unsubscribe = ctx.locale.subscribe(() => {
      reset()
      reset = ctx.uiConversation.setHeroHeadline(brandT('heroHeadline'))
    })
    return () => {
      unsubscribe()
      reset()
    }
  }, 'rune: hero headline')
  const connection = ctx.get('connection') as ConnectionHandle | undefined
  if (connection === undefined) return
  const monitorT = ctx.locale.bind(MONITORING_NS)
  const openLocalSession = (id: Parameters<typeof HeroQuickStart>[0]['sessionId']) => { ctx.uiWorkspace.openSession(id) }
  for (const view of ['tasks', 'resources'] as const) {
    const id = 'rune-' + view
    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main', key: id, locale: MONITORING_NS,
      inject: () => ({
        view, connection, localT: platformT, openLocalSession,
        ask: (prompt: string) => { ctx.uiWorkspace.startSession(undefined, { prompt, whenDraftExists: 'append' }) },
      }),
    }, Workbench))
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist', id, order: view === 'tasks' ? -20 : -10, label: () => monitorT(view),
      inject: () => ({ view }),
    }, WorkbenchIcon))
  }
  // Optional: a composition without the settings forms keeps the page but
  // shows the write switch read-only.
  const forms: ConfigForms | undefined = ctx.get('configForms')
  const insertDraft = (text: string): boolean => {
    const target = ctx.get('uiSession')?.adapter.current.getSnapshot().props['inputActions'] as InputActions | undefined
    return target?.insertText(text, target.captureInsertion()) === true
  }

  ctx.effect(() => ctx.uiConversation.events.register(businessDefinition), 'rune: business results')
  ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
    name: 'conversation.chat.node',
    key: BUSINESS_PRESENTATION,
    locale: MONITORING_NS,
    inject: () => ({ connection }),
  }, BusinessCard))

  ctx.effect(() => ctx.uiConversation.events.register(monitoringDefinition), 'rune: monitoring conversation definition')
  ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
    name: 'conversation.chat.node',
    key: MONITORING_PRESENTATION,
    locale: MONITORING_NS,
    inject: () => ({ connection }),
  }, MonitoringCard))

  ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register({
    name: 'sidebar.brand.mark',
    priority: -10,
    locale: BRAND_NS,
  }, SidebarBrandMarkEntry))
  ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({
    name: 'sidebar.brand.name',
    priority: -10,
  }, () => null))
  ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({
    name: 'conversation.hero.brand.mark',
    priority: -10,
    locale: BRAND_NS,
  }, HeroBrandMarkEntry))

  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: 'xiaoshi-quickstart',
    inject: () => ({ openLocalSession }),
    order: -10,
    locale: PLATFORM_NS,
  }, HeroQuickStart))

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'xiaoshi-platform',
    order: 5,
    label: () => platformT('title'),
    locale: PLATFORM_NS,
    inject: () => ({ connection, forms }),
  }, PlatformSection))

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'xiaoshi-iam',
    order: 6,
    label: () => iamT('title'),
    locale: IAM_NS,
    inject: () => ({ connection }),
  }, IamSection))

  ctx.slots.inject('conversation.input.activity', () => ctx.slots.register({
    name: 'conversation.input.activity',
    priority: -10,
    locale: ACCOUNT_NS,
    inject: () => ({ connection }),
  }, VoiceComposer))

  for (const [id, key, order, Entry] of ACCOUNT_ENTRIES) {
    ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section',
      id,
      order,
      label: () => accountT(key),
      locale: ACCOUNT_NS,
      inject: () => ({ connection, ...(id === 'xiaoshi-airouter-voice' ? { insertDraft } : {}) }),
    }, Entry))
  }

  for (const [id, kind] of SECTION_ICON_IDS) {
    ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
      name: 'settings.section.icon',
      id,
    }, sectionIcon(kind)))
  }
}
