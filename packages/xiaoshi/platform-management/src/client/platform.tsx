/** The platform connection page and the settings rail glyphs. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { ConnectionRpcResult } from '@deepseek-ai/dsh-client-connection/client'
import type { InjectFace, PropsLocale, PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  ConfigFormSnapshot, ConfigForms, SettingsSectionIconOwnerProps,
} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { Detail, SettingsGroup, SettingsPage, SettingsState, ScopeSelect, Tag, action, loadStatus } from './primitives.tsx'
import { accountErrorStyle } from './styles.ts'
import { formatNumber } from './format.ts'
import { desktopBridge, type DesktopIdentity } from './desktop.ts'
import {
  IAM_CHANNEL, PLATFORM_CHANNEL, callChannel, useChannel, type ChannelConnection, type ChannelState,
  type Coverage, type GatewayProbe, type IamStatus, type PlatformOverview, type PlatformScopeValue,
  type ScopeFailure,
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

/** The three conversation tools, in the order a request usually needs them. */
const PLATFORM_TOOLS: readonly { readonly id: string; readonly titleKey: string; readonly hintKey: string }[] = [
  { id: 'xiaoshi_catalog', titleKey: 'toolCatalog', hintKey: 'toolCatalogHint' },
  { id: 'xiaoshi_call', titleKey: 'toolCall', hintKey: 'toolCallHint' },
  { id: 'xiaoshi_workflow', titleKey: 'toolWorkflow', hintKey: 'toolWorkflowHint' },
]

/** Dictionary key of each guided workflow the gateway publishes. */
const PLATFORM_WORKFLOWS: Readonly<Record<string, string>> = {
  'moha.dataset.create': 'wfDataset',
  'apps.instance.create': 'wfInstance',
  'batch.job.submit': 'wfBatch',
}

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

/**
 * Read the HTTP status of a failed transport call.
 * @param reason - the rejection value.
 * @returns the three-digit status text, or undefined for a transport failure.
 */
function transportStatus(reason: unknown): string | undefined {
  const message = reason instanceof Error ? reason.message : String(reason ?? '')
  return /transport failure .*: HTTP (\d{3})$/.exec(message)?.[1]
}

/**
 * Project one failed scope call onto the page's failure shape.
 * @param result - the failed result envelope.
 * @param target - level the call was reading.
 * @returns the failure the page labels.
 */
function scopeFailureFrom(result: ConnectionRpcResult<unknown>, target: string): ScopeFailure {
  if (result.ok) return { scope: target }
  const details = result.error.details as Record<string, unknown>
  const scope = typeof details['scope'] === 'string' ? details['scope'] : target
  const status = typeof details['status'] === 'number' ? details['status'] : undefined
  return {
    code: result.error.code,
    scope,
    ...(status === undefined ? {} : { details: { status } }),
  }
}

/**
 * The failure of a rejected transport call.
 * @param target - level the call was reading.
 * @param reason - the rejection value.
 * @returns the failure the page labels.
 */
function transportFailure(target: string, reason: unknown): ScopeFailure {
  const status = transportStatus(reason)
  return { scope: target, code: status === undefined ? 'host-unreachable' : 'host-http', status }
}

/**
 * Label one scope failure through the scope namespace.
 * @param t - translate function of the scope namespace.
 * @param failure - the failure, when one exists.
 * @returns the localized failure text, or undefined without a failure.
 */
export function scopeFailureLabel(t: Translate, failure: ScopeFailure | null | undefined): string | undefined {
  if (failure === undefined || failure === null) return undefined
  switch (failure.code) {
    case 'xiaoshi-iam/cloud-authentication': return t('cloudAuthentication')
    case 'xiaoshi-iam/cloud-permission': return t('cloudPermission')
    case 'xiaoshi-iam/cloud-unreachable': return t('cloudUnreachable')
    case 'xiaoshi-iam/cloud-response': return t('cloudResponse')
    case 'xiaoshi-iam/cloud-http': return t('cloudHttp', { status: failure.details?.status ?? failure.status })
    case 'xiaoshi-iam/unknown-endpoint': return t('updateHost')
    case 'host-http': return t('hostHttp', { status: failure.status })
    case 'host-unreachable': return t('hostUnreachable')
    default: return t('unavailable')
  }
}

/**
 * Cluster and workspace selection within the account's active tenant.
 * @param props - translate function and the connection.
 * @returns the scope form, or the signed-out state.
 */
export function ScopeSettings({ t, connection }: {
  readonly t: Translate
  readonly connection: ChannelConnection
}): JSX.Element {
  const [scope, setScope] = useState<PlatformScopeValue | null>(null)
  const [tenantId, setTenantId] = useState<string | null>(null)
  const [signedIn, setSignedIn] = useState(true)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<ScopeFailure | null>(null)
  const calls = useRef(new Map<string, AbortController>())
  const scoped = (endpoint: string): boolean => endpoint === 'platformScope' || endpoint === 'setPlatformScope'

  const call = useCallback((
    endpoint: string, payload: unknown, target: string, apply: (value: unknown) => void,
  ): Promise<void> => {
    calls.current.get(endpoint)?.abort()
    const controller = new AbortController()
    calls.current.set(endpoint, controller)
    if (scoped(endpoint)) {
      setBusy(true)
      setError(null)
    }
    return connection.rpc.call(IAM_CHANNEL, endpoint, payload, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        if (result.ok) apply(result.value)
        else if (scoped(endpoint)) setError(scopeFailureFrom(result, target))
      },
      (reason: unknown) => {
        if (controller.signal.aborted || !scoped(endpoint)) return
        setError(transportFailure(target, reason))
      },
    ).finally(() => {
      if (!controller.signal.aborted && scoped(endpoint)) setBusy(false)
    })
  }, [connection])

  const readScope = useCallback(
    () => call('platformScope', {}, 'cluster', (value) => { setScope(value as PlatformScopeValue) }),
    [call],
  )
  useEffect(() => {
    const applyIdentity = (active: boolean, tenant: string | undefined): void => {
      for (const controller of calls.current.values()) controller.abort()
      setScope(null)
      setError(null)
      setSignedIn(active)
      setTenantId(tenant ?? null)
      if (tenant === undefined) setBusy(false)
      else void readScope()
    }
    const desktop = desktopBridge()
    const receive = (identity: DesktopIdentity | undefined): void => {
      applyIdentity(identity !== undefined, identity?.tenant?.id)
    }
    const dispose = desktop?.subscribeXiaoshiIdentity?.(receive)
    if (dispose === undefined) {
      void call('status', {}, 'tenant', (value) => {
        const status = value as IamStatus
        applyIdentity(status.signedIn === true, status.tenant?.id)
      })
    } else {
      receive(desktop?.xiaoshiIdentity?.())
    }
    return () => {
      dispose?.()
      for (const controller of calls.current.values()) controller.abort()
    }
  }, [call, readScope])

  if (!signedIn) return <SettingsState>{t('signedOut')}</SettingsState>
  if (!busy && tenantId === null) return <SettingsState>{t('selectTenantInAccount')}</SettingsState>
  const failure = scopeFailureLabel(t, error?.scope === 'workspace' ? error : scope?.workspaceError ?? error)
  return <div className="xs-content">
    <ScopeSelect
      label={t('cluster')}
      value={scope?.cluster}
      options={scope?.clusters ?? []}
      emptyLabel={t('noClusters')}
      disabled={busy}
      onChange={(cluster) => {
        void call('setPlatformScope', cluster === '' ? {} : { cluster }, 'cluster', (value) => {
          setScope(value as PlatformScopeValue)
        })
      }}
    />
    <ScopeSelect
      label={t('workspace')}
      value={scope?.workspace}
      options={scope?.workspaces ?? []}
      emptyLabel={scope?.cluster === undefined ? t('pickClusterFirst') : t('noWorkspaces')}
      disabled={busy || scope?.cluster === undefined}
      onChange={(workspace) => {
        void call(
          'setPlatformScope',
          { cluster: scope?.cluster, ...(workspace === '' ? {} : { workspace }) },
          'workspace',
          (value) => { setScope(value as PlatformScopeValue) },
        )
      }}
    />
    {busy ? <p role="status" className="xs-subtext">{t('loading')}</p> : null}
    {failure === undefined ? null : <p role="alert" style={accountErrorStyle}>{failure}</p>}
  </div>
}

/** Props of {@link GatewaySettings}. */
export interface GatewaySettingsProps {
  /** Translate function of the platform namespace. */
  readonly t: Translate
  /** Connection whose RPC carrier reaches the platform channel. */
  readonly connection: ChannelConnection
  /** The overview read this group belongs to. */
  readonly overview: ChannelState<PlatformOverview>
  /** Reload the overview. */
  readonly refresh: () => void
}

/**
 * Display the active APIServer, its connection probe, and the Desktop settings entry.
 * @param props - translate function, connection, overview state and reload.
 * @returns the group element.
 */
export function GatewaySettings({ t, connection, overview, refresh }: GatewaySettingsProps): JSX.Element {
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
    } catch (caught) {
      setProbe({ ok: false, error: caught instanceof Error ? caught.message : t('failed') })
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
    <div className="xs-box xs-panel">
      {url ? <div className="xs-inline">
        <span className="xs-panel-value">{url}</span>
        <Tag>{sourceLabel(overview.data?.apiserverSource)}</Tag>
      </div> : null}
      <div className="xs-inline">
        {openSettings === undefined ? null : action(t('gatewaySettings'), () => { void open() }, {
          primary: true, disabled: opening,
        })}
        {action(probing ? t('checking') : t('check'), () => { void run() }, {
          primary: openSettings === undefined, disabled: probing || overview.data === undefined,
        })}
        {action(t('refresh'), refresh, { disabled: overview.loading })}
      </div>
      {settingsFailed ? <p role="alert" style={accountErrorStyle}>{t('gatewaySettingsFailed')}</p> : null}
      {probe === null ? null : <div className="xs-content" style={{ gap: 4 }}>
        <Detail label={t('health')}>
          <span className="xs-inline">
            <Tag tone={probe.ok === true ? 'positive' : 'negative'}>
              {t(probe.ok === true ? 'reachable' : 'unreachable')}
            </Tag>
            <span>{healthLine}</span>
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
    <div className="xs-box xs-state">
      <label className="xs-inline">
        <input
          type="checkbox"
          checked={enabled}
          disabled={!writable || saving}
          onChange={(event) => { void change(event.target.checked) }}
        />
        <span>{t('writes')}</span>
      </label>
      <p className="xs-subtext">{t('writesHint')}</p>
      {writable ? null : <p className="xs-subtext">{t('writesReadonly')}</p>}
      {failed ? <p role="alert" style={accountErrorStyle}>{t('writesFailed')}</p> : null}
    </div>
  </SettingsGroup>
}

/**
 * Platform connection: gateway, scope, write switch, capabilities and tools.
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
    controls={action(t('refresh'), reload, { disabled: overview.loading })}
  >
    {loadStatus(t, overview, reload)}
    {overview.data === undefined && desktopBridge()?.openStartupSettings === undefined ? null
      : <GatewaySettings t={t} connection={connection} overview={overview} refresh={reload} />}
    <SettingsGroup title={t('scope')} note={t('scopeHint')}>
      <ScopeSettings t={t} connection={connection} />
    </SettingsGroup>
    {overview.data === undefined ? null : <WriteSettings t={t} forms={forms} overview={overview} refresh={reload} />}
    <SettingsGroup title={t('capabilities')} note={t('capabilitiesHint')}>
      {loadStatus(t, coverageState, reload)}
      {services.length === 0
        ? coverageState.data?.signedIn === false ? <SettingsState>{t('capabilitiesSignedOut')}</SettingsState> : null
        : <div className="xs-content">
          <p className="xs-capability-summary">
            <b>{String(published.length)}</b><span>{t('capabilitiesUnit')}</span>
            <i className="xs-capability-sep" aria-hidden={true}>·</i>
            <b>{formatNumber(total)}</b><span>{t('operationsUnit')}</span>
          </p>
          {billing?.error === undefined || billing.error === ''
            ? null
            : <p role="alert" className="xs-subtext xs-failure">{t('billingFallback')}</p>}
          <div className="xs-box xs-capability-list">
            {services.map(row => <div className="xs-capability" key={row.service}>
              <div className="xs-capability-main">
                <span className="xs-capability-name">{t(`svc_${row.service}`)}</span>
                <span className="xs-subtext">{t(`svc_${row.service}_hint`)}</span>
              </div>
              <div className="xs-capability-meta">
                {row.operations > 0
                  ? <>
                    <span className="xs-capability-count">{formatNumber(row.operations)}</span>
                    <span className="xs-capability-unit">
                      {row.executable < row.operations ? t('partiallyLimited') : t('operationsUnit')}
                    </span>
                  </>
                  : <Tag tone={row.via === true ? undefined : 'negative'}>
                    {t(row.via === true ? 'viaApps' : 'notPublished')}
                  </Tag>}
              </div>
            </div>)}
          </div>
        </div>}
    </SettingsGroup>
    {overview.data === undefined ? null : <SettingsGroup title={t('toolGuide')} note={t('toolGuideHint')}>
      <div className="xs-tool-list">
        {PLATFORM_TOOLS.map(tool => <div className="xs-box xs-tool" key={tool.id}>
          <span className="xs-cell-title">{t(tool.titleKey)}</span>
          <span className="xs-subtext">{t(tool.hintKey)}</span>
          <span className="xs-tool-id">{tool.id}</span>
        </div>)}
      </div>
      <div className="xs-inline">
        <span className="xs-subtext">{t('workflows')}</span>
        {(overview.data.workflows ?? []).map(item => <Tag key={item.id}>
          {PLATFORM_WORKFLOWS[item.id] === undefined ? item.title : t(PLATFORM_WORKFLOWS[item.id] ?? item.id)}
        </Tag>)}
      </div>
    </SettingsGroup>}
  </SettingsPage>
}
