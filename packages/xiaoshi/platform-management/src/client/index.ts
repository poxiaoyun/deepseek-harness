/**
 * XiaoShi Desktop client surfaces: the served brand marks, the composer scope
 * control, the settings roster, and the voice activity. The whole surface
 * belongs to the Desktop application; a plain web composition mounts nothing.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type { ConfigForms } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  ACCOUNT_NS, AIROUTER_NS, BRAND_NS, IAM_NS, PLATFORM_NS, SCOPE_NS, registerDictionaries,
} from './locales.ts'
import { installRuneLogoStyles, installSettingsStyles, installTitle } from './styles.ts'
import { hasDesktop } from './desktop.ts'
import { HeroBrandMarkEntry, SidebarBrandMarkEntry } from './brand.tsx'
import { IamSection } from './iam.tsx'
import {
  AirouterModelsEntry, AirouterUsageEntry, BillingEntry, KeysEntry, RatesEntry, VoiceComposer, VoiceEntry,
} from './account.tsx'
import { PlatformScope, PlatformSection, sectionIcon, type SectionIconKind } from './platform.tsx'

/** Services the XiaoShi surfaces read: the slot registry, the locale runtime, and the RPC carrier. */
export const inject = ['slots', 'locale', 'connection']

/**
 * Settings-section ids whose rail glyph this package draws, paired with the
 * glyph family. The shell only knows the stock section ids; without these the
 * whole XiaoShi roster would fall back to one gear glyph.
 */
const SECTION_ICON_IDS: readonly (readonly [id: string, kind: SectionIconKind])[] = [
  ['xiaoshi-platform', 'platform'],
  ['xiaoshi-iam', 'account'],
  ['models', 'models'],
  ['xiaoshi-airouter', 'usage'],
  ['xiaoshi-airouter-plans', 'plans'],
  ['xiaoshi-airouter-keys', 'keys'],
  ['xiaoshi-airouter-rates', 'rates'],
  ['xiaoshi-airouter-voice', 'voice'],
]

/** Settings-section entry of one AIRouter account page. */
type AccountSectionEntry = typeof BillingEntry

/** The four account pages in rail order, each with its dictionary key and its entry component. */
const ACCOUNT_ENTRIES: readonly (readonly [
  id: string,
  key: string,
  order: number,
  entry: AccountSectionEntry,
])[] = [
  ['xiaoshi-airouter-plans', 'plans', 9, BillingEntry],
  ['xiaoshi-airouter-keys', 'keys', 10, KeysEntry],
  ['xiaoshi-airouter-rates', 'rates', 11, RatesEntry],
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
  const iamT = ctx.locale.bind(IAM_NS)
  const airouterT = ctx.locale.bind(AIROUTER_NS)
  const accountT = ctx.locale.bind(ACCOUNT_NS)
  const platformT = ctx.locale.bind(PLATFORM_NS)
  const connection = ctx.get('connection') as ConnectionHandle | undefined
  if (connection === undefined) return
  // Optional: a composition without the settings forms keeps the page but
  // shows the write switch read-only.
  const forms: ConfigForms | undefined = ctx.get('configForms')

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

  ctx.slots.inject('conversation.composer.scope', () => ctx.slots.register({
    name: 'conversation.composer.scope',
    id: 'xiaoshi-platform-scope',
    order: -20,
    locale: SCOPE_NS,
    inject: () => ({ connection }),
  }, PlatformScope))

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

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'models',
    order: 7,
    label: () => airouterT('models'),
    locale: AIROUTER_NS,
    inject: () => ({ connection, resolveText: (text: LocalizedText) => ctx.locale.resolveText(text) }),
  }, AirouterModelsEntry))

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'xiaoshi-airouter',
    order: 8,
    label: () => airouterT('title'),
    locale: AIROUTER_NS,
    inject: () => ({ connection }),
  }, AirouterUsageEntry))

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
      inject: () => ({ connection }),
    }, Entry))
  }

  for (const [id, kind] of SECTION_ICON_IDS) {
    ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
      name: 'settings.section.icon',
      id,
    }, sectionIcon(kind)))
  }
}
