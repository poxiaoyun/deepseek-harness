/** The AIRouter usage page and the tenant model catalogue page. */
import { useState } from 'react'
import type { JSX } from 'react'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  CellTitle, Failure, Metrics, Records, SearchField, SettingsGroup, SettingsPage, SettingsState, Tag, action,
  loadStatus, type MetricRow,
} from './primitives.tsx'
import { activityNumber, formatMoney, formatNumber, formatTokens, modelVendor, timestamp } from './format.ts'
import { AIROUTER_CHANNEL, useChannel, type AccountScope, type AirouterSummary, type ChannelConnection, type ModelRow } from './wire.ts'

/** Props every AIRouter page receives from the account scope wrapper. */
export interface AirouterViewProps {
  /** Translate function of the AIRouter namespace. */
  readonly t: Translate
  /** Tenant-scoped connection. */
  readonly connection: ChannelConnection
  /** Tenant and identity the page acts within. */
  readonly scope: AccountScope
}

/** Props of {@link AirouterModelsSection}. */
export interface AirouterModelsProps extends AirouterViewProps {
  /** Resolve one catalogue text through the active language. */
  readonly resolveText: (text: LocalizedText) => string
}

/** The visibility filters offered above the model grid, as `[tone, key]` pairs. */
const VISIBILITY_OPTIONS: readonly (readonly [string, string])[] = [
  ['all', 'allModels'], ['neutral', 'privateModels'], ['info', 'tenantModels'], ['success', 'publicModels'],
]

/**
 * The AIRouter usage overview: aggregate metrics and recent requests.
 * @param props - translate function, tenant-scoped connection and scope.
 * @returns the page element.
 */
export function AirouterSection({ t, connection, scope }: AirouterViewProps): JSX.Element {
  const [revision, refresh] = useState(0)
  const state = useChannel<AirouterSummary>(
    connection, AIROUTER_CHANNEL, 'summary',
    JSON.stringify({ interval: '24h', includeBalance: false }), revision, t('failed'),
  )
  const retry = (): void => { refresh(value => value + 1) }
  const usage = state.data?.usage
  const rows = state.data?.audit?.items ?? []
  const metrics: MetricRow[] = usage === undefined ? [] : [
    [t('requests'), activityNumber(usage.requestCount)],
    [t('tokens'), activityNumber(usage.totalTokens)],
    [t('cost'), formatMoney(usage.costAmount, usage.costCurrency)],
    [t('errorRate'), usage.errorRate !== undefined && Number.isFinite(usage.errorRate)
      ? `${(usage.errorRate * 100).toFixed(2)}%` : '—'],
    [t('latency'), usage.averageLatencyMillis !== undefined && Number.isFinite(usage.averageLatencyMillis)
      ? `${(usage.averageLatencyMillis / 1000).toFixed(2)} ${t('seconds')}` : '—'],
  ]
  return <SettingsPage
    title={t('title')}
    subtitle={[scope.tenantName === '' ? undefined : `${t('tenant')} · ${scope.tenantName}`, t('range24h')]
      .filter(Boolean).join(' · ')}
    controls={action(t('refresh'), retry, { disabled: state.loading })}
  >
    {loadStatus(t, state, retry)}
    {state.data?.error === undefined
      ? null
      : <Failure
        t={t}
        retry={retry}
        message={state.data.timedOut === true ? t('usageTimeout') : state.data.error}
      />}
    {metrics.length === 0 ? null : <SettingsGroup title={t('usage')}><Metrics items={metrics} /></SettingsGroup>}
    <SettingsGroup title={t('audit')}>
      {rows.length > 0
        ? <Records
          label={t('audit')}
          columns={[
            { label: t('model'), width: '30%' },
            { label: t('result'), width: '15%' },
            { label: t('tokens'), width: '14%', align: 'xs-number' },
            { label: t('cost'), width: '18%', align: 'xs-number' },
            { label: t('time'), width: '23%' },
          ]}
          rows={rows.map((row, index) => ({
            key: row.id ?? `${String(row.createdAt)}:${String(row.model)}:${String(index)}`,
            cells: [
              <CellTitle key="model" title={row.model} detail={row.provider} />,
              row.result === undefined || row.result === ''
                ? '—'
                : <Tag key="result" tone={row.result === 'success' ? 'positive' : 'negative'}>
                  {row.result === 'success' ? t('success') : t('failure')}
                </Tag>,
              activityNumber(row.totalTokens),
              formatMoney(row.costAmount, row.costCurrency),
              timestamp(row.createdAt),
            ],
          }))}
        />
        : !state.loading && state.data?.audit !== undefined
          ? <SettingsState>{t('auditEmpty')}</SettingsState>
          : null}
    </SettingsGroup>
  </SettingsPage>
}

/**
 * The tenant model catalogue, grouped by vendor family.
 * @param props - translate function, tenant-scoped connection, scope and text resolver.
 * @returns the page element.
 */
export function AirouterModelsSection({ t, connection, scope, resolveText }: AirouterModelsProps): JSX.Element {
  const [revision, refresh] = useState(0)
  const [filter, setFilter] = useState('')
  const [visibility, setVisibility] = useState('all')
  const state = useChannel<readonly ModelRow[]>(connection, AIROUTER_CHANNEL, 'models', '', revision, t('failed'))
  const allModels = state.data ?? []
  const needle = filter.trim().toLocaleLowerCase()
  const rows = allModels.filter(model =>
    (visibility === 'all' || model.badge?.tone === visibility)
    && model.name.toLocaleLowerCase().includes(needle))
  const countTone = (tone: string): number => allModels.filter(model => model.badge?.tone === tone).length
  const metrics: MetricRow[] = [
    [t('modelTotal'), formatNumber(allModels.length)],
    [t('publicModels'), formatNumber(countTone('success'))],
    [t('tenantModels'), formatNumber(countTone('info'))],
    [t('privateModels'), formatNumber(countTone('neutral'))],
    [t('visionModels'), formatNumber(allModels.filter(model => model.inputModalities?.includes('image') === true).length)],
  ]
  const groups = new Map<string, ModelRow[]>()
  for (const row of rows) {
    const vendor = modelVendor(row.name) ?? t('vendorOther')
    const bucket = groups.get(vendor)
    if (bucket === undefined) {
      const next: ModelRow[] = [row]
      groups.set(vendor, next)
    } else {
      bucket.push(row)
    }
  }
  const card = (row: ModelRow): JSX.Element => <article className="xs-box xs-model" key={row.id}>
    <div className="xs-toolbar">
      <span className="xs-model-name">{row.name}</span>
      {row.preferred === true ? <Tag tone="positive">{t('recommended')}</Tag> : null}
    </div>
    <div className="xs-chip-row">
      {row.badge === undefined
        ? null
        : <Tag tone={row.badge.tone === 'success' ? 'positive' : undefined}>{resolveText(row.badge.text)}</Tag>}
      <Tag>{row.inputModalities?.includes('image') === true ? t('vision') : t('textOnly')}</Tag>
      {Number.isSafeInteger(row.contextWindow)
        ? <Tag>{`${t('contextWindow')} ${formatTokens(row.contextWindow)}`}</Tag> : null}
      {Number.isSafeInteger(row.maxTokens) ? <Tag>{`${t('maxOutput')} ${formatTokens(row.maxTokens)}`}</Tag> : null}
      {row.channel === undefined || row.channel === '' ? null : <Tag>{`${t('channel')} ${row.channel}`}</Tag>}
    </div>
    {row.wireId === undefined || row.wireId === row.name ? null : <span className="xs-tool-id">{row.wireId}</span>}
  </article>
  return <SettingsPage
    title={t('models')}
    subtitle={scope.tenantName === '' ? undefined : `${t('tenant')} · ${scope.tenantName}`}
    controls={action(t('refresh'), () => { refresh(value => value + 1) }, { disabled: state.loading })}
  >
    <div className="xs-content">
      {loadStatus(t, state, () => { refresh(value => value + 1) })}
      {allModels.length === 0 ? null : <Metrics items={metrics} />}
      {allModels.length === 0 ? null : <div className="xs-toolbar">
        <SearchField label={t('findModel')} value={filter} change={setFilter} />
        <div className="xs-choice" role="group" aria-label={t('visibility')}>
          {VISIBILITY_OPTIONS.map(([key, label]) => <button
            key={key}
            type="button"
            aria-pressed={visibility === key}
            onClick={() => { setVisibility(key) }}
          >{t(label)}</button>)}
        </div>
      </div>}
      {rows.length > 0
        ? [...groups].map(([vendor, items]) => <section className="xs-group" key={vendor}>
          <h3>{`${vendor} · ${String(items.length)}`}</h3>
          <div className="xs-model-grid">{items.map(card)}</div>
        </section>)
        : !state.loading && state.error === null
          ? <SettingsState>{t(allModels.length > 0 ? 'noMatches' : 'modelsEmpty')}</SettingsState>
          : null}
    </div>
  </SettingsPage>
}
