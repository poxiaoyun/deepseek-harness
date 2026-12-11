/** The platform connection page and the settings rail glyphs. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { JSX } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  ConfigFormSnapshot, ConfigForms, SettingsSectionIconOwnerProps,
} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { Detail, SettingsGroup, SettingsPage, SettingsState, Tag, action, loadStatus } from './primitives.tsx'
import { formatNumber } from './format.ts'
import { desktopBridge } from './desktop.ts'
import {
  PLATFORM_CHANNEL, callChannel, useChannel, type ChannelConnection, type ChannelState,
  type Coverage, type GatewayProbe, type PlatformOverview,
} from './wire.ts'

/** Host plugin entry whose configuration form carries the write switch. */
export const PLATFORM_ENTRY = 'xiaoshi-platform-management'

/** Business face of the platform connection page. */
export interface PlatformInjected {
  /** Connection whose RPC carrier reaches the platform channel. */
  readonly connection: ChannelConnection
  /** Configuration forms, when this composition installed the settings provider. */
  readonly forms: ConfigForms | undefined
}

/** Props of {@link PlatformSection}. */
export type PlatformSectionProps =
  PropsRuntime<'settings.section'> & PropsLocale<'xiaoshiPlatform'> & InjectFace<PlatformInjected>

/** The platform tools available in conversation. */
const PLATFORM_TOOLS: readonly { readonly id: string; readonly titleKey: string; readonly hintKey: string }[] = [
  { id: 'xiaoshi_catalog', titleKey: 'toolCatalog', hintKey: 'toolCatalogHint' },
  { id: 'xiaoshi_call', titleKey: 'toolCall', hintKey: 'toolCallHint' },
  { id: 'xiaoshi_monitor', titleKey: 'toolMonitor', hintKey: 'toolMonitorHint' },
  { id: 'xiaoshi_workflow', titleKey: 'toolWorkflow', hintKey: 'toolWorkflowHint' },
]

/** Glyph families the settings rail can show for a XiaoShi section. */
export type SectionIconKind =
  | 'platform' | 'account' | 'models' | 'plans' | 'keys' | 'voice'

/** 16px stroke glyphs for the settings rail, drawn here to stay dependency-free. */
const SECTION_ICONS: Readonly<Record<SectionIconKind, () => JSX.Element[]>> = {
  platform: () => [
    <circle key="a" cx={8} cy={8} r={6} />,
    <path key="b" d="M2 8h12M8 2c2.2 2.2 2.2 9.8 0 12M8 2c-2.2 2.2-2.2 9.8 0 12" />,
  ],
  account: () => [
    <circle key="a" cx={8} cy={5.6} r={2.6} />,
    <path key="b" d="M3 13.4c.9-2.3 2.8-3.5 5-3.5s4.1 1.2 5 3.5" />,
  ],
  models: () => [<path key="a" d="M8 2l5 3v6l-5 3-5-3V5zM3 5l5 3 5-3M8 8v6" />],
  plans: () => [
    <rect key="a" x={2.5} y={4} width={11} height={8} rx={1.5} />,
    <path key="b" d="M2.5 7h11" />,
  ],
  keys: () => [
    <circle key="a" cx={5.6} cy={8} r={2.4} />,
    <path key="b" d="M8 8h5.5M11.2 8v2M13.2 8v1.6" />,
  ],
  voice: () => [
    <rect key="a" x={6} y={2} width={4} height={7} rx={2} />,
    <path key="b" d="M4 8a4 4 0 0 0 8 0M8 12v2" />,
  ],
}

/**
 * One settings-rail glyph.
 * @param props - glyph family and requested edge.
 * @returns the glyph element.
 */
export function SectionIcon({ kind, size }: {
  readonly kind: SectionIconKind
  readonly size: number
}): JSX.Element {
  const edge = typeof size === 'number' && size > 0 ? size : 16
  return <svg
    width={edge}
    height={edge}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.4}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden={true}
  >
    {(SECTION_ICONS[kind] ?? SECTION_ICONS.platform)()}
  </svg>
}

/**
 * Build the settings-rail registration component of one glyph family.
 * @param kind - glyph family.
 * @returns the component the rail renders for that section.
 */
export function sectionIcon(kind: SectionIconKind): (props: SettingsSectionIconOwnerProps) => JSX.Element {
  return function SectionIconEntry(props: SettingsSectionIconOwnerProps): JSX.Element {
    return <SectionIcon kind={kind} size={props.size} />
  }
}

/** Props of {@link GatewaySettings}. */
export interface GatewaySettingsProps {
  /** Translate function of the platform namespace. */
  readonly t: Translate
  /** Connection whose RPC carrier reaches the platform channel. */
  readonly connection: ChannelConnection
  /** The overview read this group belongs to. */
  readonly overview: ChannelState<PlatformOverview>
}

/** 16px stroke glyphs for capability cards, keyed by service id. */
function CapabilityIcon({ service }: { readonly service: string }): JSX.Element {
  return <span className="xs-capability-icon" aria-hidden={true}>
    <svg width={17} height={17} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      {service === 'apps' || service === 'installer'
        ? <path d="M8 1.8l5.2 3v6.4l-5.2 3-5.2-3V4.8zM2.8 4.8L8 7.8l5.2-3M8 7.8v6.4" />
        : service === 'cloud'
          ? <><rect x={2} y={2.5} width={12} height={4.2} rx={1.2} /><rect x={2} y={9.3} width={12} height={4.2} rx={1.2} /></>
          : service === 'moha'
            ? <><ellipse cx={8} cy={4} rx={5} ry={2} /><path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" /></>
            : service === 'airouter'
              ? <><circle cx={8} cy={8} r={2.2} /><ellipse cx={8} cy={8} rx={6} ry={2.6} transform="rotate(30 8 8)" /><ellipse cx={8} cy={8} rx={6} ry={2.6} transform="rotate(-30 8 8)" /></>
              : service === 'batch'
                ? <path d="M5 4h8M5 8h8M5 12h8M2.6 4h.01M2.6 8h.01M2.6 12h.01" />
                : service === 'billing' || service === 'alerting'
                  ? <><rect x={2.2} y={3.5} width={11.6} height={9} rx={1.6} /><path d="M2.2 6.8h11.6" /></>
                  : <><circle cx={8} cy={5.5} r={2.5} /><path d="M3.2 13.4c.9-2.2 2.7-3.4 4.8-3.4s3.9 1.2 4.8 3.4" /></>}
    </svg>
  </span>
}

/**
 * Display the active APIServer, its connection probe, and the Desktop settings entry.
 * @param props - translate function, connection and overview state.
 * @returns the group element.
 */
export function GatewaySettings({ t, connection, overview }: GatewaySettingsProps): JSX.Element {
  const [probe, setProbe] = useState<GatewayProbe | null>(null)
  const [probing, setProbing] = useState(false)
  const [opening, setOpening] = useState(false)
  const [settingsFailed, setSettingsFailed] = useState(false)
  const url = overview.data?.apiserverUrl
  const openSettings = desktopBridge()?.openStartupSettings
  const sourceKeys: Readonly<Record<string, string>> = {
    env: 'sourceEnv', config: 'sourceConfig', default: 'sourceDefault',
  }
  const sourceLabel = (source: string | undefined): string =>
    t(sourceKeys[source ?? ''] ?? 'sourceDefault')
  const open = async (): Promise<void> => {
    if (openSettings === undefined || opening) return
    setOpening(true)
    setSettingsFailed(false)
    try {
      await openSettings()
    } catch {
      setSettingsFailed(true)
    } finally {
      setOpening(false)
    }
  }
  const run = async (): Promise<void> => {
    setProbing(true)
    try {
      setProbe(await callChannel<GatewayProbe>(connection, PLATFORM_CHANNEL, 'check', {}, undefined, t('failed')))
    } catch {
      setProbe({ ok: false, error: t('failed') })
    } finally {
      setProbing(false)
    }
  }
  const healthLine = probe?.health === undefined
    ? probe?.error === 'timeout'
      ? t('timeout')
      : probe?.error === 'not-an-apiserver'
        ? t('notGateway')
        : probe?.error ?? '—'
    : `HTTP ${String(probe.health.status)} · ${probe.health.body}`
  return <SettingsGroup title={t('gateway')} note={t('gatewayHint')}>
    <div className="xs-box xs-panel xs-gateway-card">
      <div className="xs-gateway-row">
        {url ? <div className="xs-inline xs-gateway-identity">
          <span className="xs-panel-value xs-mono-url">{url}</span>
          <Tag>{sourceLabel(overview.data?.apiserverSource)}</Tag>
          {probe !== null && probe.ok === true ? <Tag tone="positive">
            {`${t('reachable')} (${formatNumber(probe.latencyMs)} ${t('milliseconds')})`}
          </Tag> : null}
          {probe?.version?.gitVersion ? <Tag>{probe.version.gitVersion}</Tag> : null}
        </div> : <span />}
        <div className="xs-inline xs-gateway-actions">
          {action(probing ? t('checking') : t('check'), () => { void run() }, {
            primary: openSettings === undefined, disabled: probing || overview.data === undefined,
          })}
          {openSettings === undefined ? null : action(t('gatewaySettings'), () => { void open() }, {
            primary: true, disabled: opening,
          })}
        </div>
      </div>
      {settingsFailed ? <p role="alert" className="xs-field-error">{t('gatewaySettingsFailed')}</p> : null}
      {probe === null || probe.ok === true ? null : <div className="xs-gateway-probe-details">
        <Detail label={t('health')}>
          <span className="xs-inline">
            <Tag tone="negative">{t('unreachable')}</Tag>
            <span role="alert" className="xs-field-error">{healthLine}</span>
          </span>
        </Detail>
        <Detail label={t('latency')}>{`${formatNumber(probe.latencyMs)} ${t('milliseconds')}`}</Detail>
        {probe.version?.gitVersion === undefined || probe.version.gitVersion === ''
          ? null
          : <Detail label={t('version')}>{probe.version.gitVersion}</Detail>}
      </div>}
    </div>
  </SettingsGroup>
}

/** Props of {@link WriteSettings}. */
export interface WriteSettingsProps {
  /** Translate function of the platform namespace. */
  readonly t: Translate
  /** Configuration forms, when this composition installed the settings provider. */
  readonly forms: ConfigForms | undefined
  /** The overview read this group belongs to. */
  readonly overview: ChannelState<PlatformOverview>
  /** Reload the overview. */
  readonly refresh: () => void
}

/**
 * The write switch, backed by the Host configuration form when the build
 * exposes one.
 * @param props - translate function, forms, overview state and reload.
 * @returns the group element.
 */
export function WriteSettings({ t, forms, overview, refresh }: WriteSettingsProps): JSX.Element {
  const form = useMemo(() => forms?.get<{ readonly allowWrites?: boolean }>(PLATFORM_ENTRY) ?? null, [forms])
  const [snapshot, setSnapshot] = useState<ConfigFormSnapshot<{ readonly allowWrites?: boolean }> | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (form === null) return
    const sync = (): void => { setSnapshot(form.getSnapshot()) }
    sync()
    return form.subscribe(sync)
  }, [form])
  const enabled = snapshot?.status === 'ready'
    ? snapshot.value?.allowWrites === true
    : overview.data?.allowWrites === true
  const writable = form !== null && snapshot?.status === 'ready' && snapshot.writable !== false
  const change = async (next: boolean): Promise<void> => {
    if (!writable || saving || form === null) return
    setSaving(true)
    setFailed(false)
    try {
      const accepted = await form.set('allowWrites', next)
      if (!accepted) setFailed(true)
    } catch (_error) {
      setFailed(true)
    } finally {
      setSaving(false)
      refresh()
    }
  }
  return <SettingsGroup title={t('operations')}>
    <div className="xs-box xs-write-card">
      <label className="xs-switch-row">
        <span className="xs-write-copy">
          <span className="xs-write-title">{t('writes')}</span>
          <span className="xs-subtext">{t('writesHint')}</span>
        </span>
        <span className="xs-switch">
          <input
            type="checkbox"
            role="switch"
            checked={enabled}
            disabled={!writable || saving}
            onChange={(event) => { void change(event.target.checked) }}
          />
          <span className="xs-switch-track" aria-hidden="true" />
        </span>
      </label>
      {writable ? null : <p className="xs-subtext">{t('writesReadonly')}</p>}
      {failed ? <p role="alert" className="xs-field-error">{t('writesFailed')}</p> : null}
    </div>
  </SettingsGroup>
}

/**
 * Platform connection: gateway, write switch, capabilities and tools.
 * @param props - the shell's runtime share, the locale seat, the connection and the forms.
 * @returns the page element.
 */
export function PlatformSection({ t, connection, forms }: PlatformSectionProps): JSX.Element {
  const [revision, refresh] = useState(0)
  const reload = useCallback(() => { refresh(value => value + 1) }, [])
  useEffect(() => desktopBridge()?.subscribeXiaoshiIdentity?.(reload), [reload])
  const overview = useChannel<PlatformOverview>(connection, PLATFORM_CHANNEL, 'overview', '', revision, t('failed'))
  const coverageState = useChannel<Coverage>(connection, PLATFORM_CHANNEL, 'coverage', '', revision, t('failed'))
  // Every declared capability is listed, including the ones the gateway
  // does not publish, so a missing catalogue is visible instead of silent.
  const services = coverageState.data?.services ?? []
  const published = services.filter(row => row.operations > 0)
  const total = published.reduce((sum, row) => sum + row.operations, 0)
  const billing = coverageState.data?.billing
  return <SettingsPage
    title={t('title')}
    controls={action(t('refresh'), reload, { disabled: overview.loading || coverageState.loading })}
  >
    {loadStatus(t, overview)}
    {overview.data === undefined && desktopBridge()?.openStartupSettings === undefined ? null
      : <GatewaySettings t={t} connection={connection} overview={overview} />}
    {overview.data === undefined ? null : <WriteSettings t={t} forms={forms} overview={overview} refresh={reload} />}
    <SettingsGroup title={t('capabilities')} note={t('capabilitiesHint')}>
      {loadStatus(t, coverageState)}
      {services.length === 0
        ? coverageState.data?.signedIn === false ? <SettingsState>{t('capabilitiesSignedOut')}</SettingsState> : null
        : <div className="xs-content">
          <div className="xs-capability-bar">
            <span className="xs-capability-summary">
              <b>{String(published.length)}</b><span>{t('capabilitiesUnit')}</span>
              <i className="xs-capability-sep" aria-hidden={true}>·</i>
              <b>{formatNumber(total)}</b><span>{t('operationsUnit')}</span>
            </span>
          </div>
          {billing?.error === undefined || billing.error === ''
            ? null
            : <p role="alert" className="xs-field-error">{t('billingFallback')}</p>}
          <div className="xs-capability-grid">
            {services.map(row => <div className="xs-box xs-capability-card" key={row.service}>
              <CapabilityIcon service={row.service} />
              <div className="xs-capability-main">
                <span className="xs-capability-name">{t(`svc_${row.service}`)}</span>
                <span className="xs-subtext">{t(`svc_${row.service}_hint`)}</span>
              </div>
              <div className="xs-capability-meta">
                {row.operations > 0
                  ? <span className="xs-capability-pill">
                    <span className="xs-capability-count">{formatNumber(row.operations)}</span>
                    <span className="xs-capability-unit">
                      {row.executable < row.operations ? t('partiallyLimited') : t('operationsUnit')}
                    </span>
                  </span>
                  : <Tag tone={row.via === true ? undefined : 'negative'}>
                    {t(row.via === true ? 'viaApps' : 'notPublished')}
                  </Tag>}
              </div>
            </div>)}
          </div>
        </div>}
    </SettingsGroup>
    {overview.data === undefined ? null : <SettingsGroup title={t('toolGuide')} note={t('toolGuideHint')}>
      <div className="xs-tool-grid">
        {PLATFORM_TOOLS.map(tool => <div className="xs-box xs-tool" key={tool.id}>
          <div className="xs-toolbar">
            <span className="xs-cell-title">{t(tool.titleKey)}</span>
            <span className="xs-tool-id">{tool.id}</span>
          </div>
          <span className="xs-subtext">{t(tool.hintKey)}</span>
        </div>)}
      </div>
    </SettingsGroup>}
  </SettingsPage>
}
