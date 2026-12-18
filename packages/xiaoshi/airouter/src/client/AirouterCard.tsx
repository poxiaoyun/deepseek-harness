/** Conversation card for recorded AIRouter usage, audit and balance reads. */
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  AIROUTER_PRESENTATION,
  type AirouterAuditReport,
  type AirouterAuditRow,
  type AirouterBalanceReport,
  type AirouterChannelsReport,
  type AirouterOperationsReport,
  type AirouterReport,
  type AirouterUsageReport,
} from '../report.ts'
import css from './AirouterCard.module.css'

/** Props of the AIRouter conversation card. */
type CardProps = PropsRuntime<'conversation.chat.node', typeof AIROUTER_PRESENTATION>
  & PropsLocale<'xiaoshiAirouter'>

function numberFormat(locale: string, digits = 0): Intl.NumberFormat {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits })
}

function formatPercent(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(value)
}

function formatCurrency(value: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)
  } catch {
    return `${numberFormat(locale, 2).format(value)} ${currency}`
  }
}

function formatMicros(value: number, currency: string, locale: string): string {
  return formatCurrency(value / 1_000_000, currency, locale)
}

function formatLatency(value: number, locale: string): string {
  if (value >= 1000) return `${numberFormat(locale, 2).format(value / 1000)} s`
  return `${numberFormat(locale, 0).format(value)} ms`
}

function formatTime(value: string, locale: string): string {
  const at = Date.parse(value)
  if (!Number.isFinite(at)) return value
  return new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(at)
}

function formatGenerated(at: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(at)
}

interface Tile {
  readonly key: string
  readonly label: string
  readonly value: string
  readonly hint?: string | undefined
}

function TileGrid({ tiles }: { readonly tiles: readonly Tile[] }) {
  return <dl className={css.tiles}>
    {tiles.map(tile => <div className={css.tile} key={tile.key} title={tile.hint}>
      <dt>{tile.label}</dt>
      <dd>{tile.value}</dd>
    </div>)}
  </dl>
}

function usageValues(report: AirouterUsageReport, locale: string, t: CardProps['t']) {
  const { summary } = report
  const minutes = report.window === undefined
    ? undefined
    : Math.max(0, (Date.parse(report.window.end) - Date.parse(report.window.start)) / 60_000)
  const requests = summary.requestCount
  const tokens = summary.totalTokens
  const successRate = requests !== undefined && requests > 0 && summary.successCount !== undefined
    ? summary.successCount / requests
    : summary.errorRate === undefined ? undefined : 1 - summary.errorRate
  const rpm = requests !== undefined && minutes !== undefined && minutes > 0 ? requests / minutes : undefined
  const tpm = tokens !== undefined && minutes !== undefined && minutes > 0 ? tokens / minutes : undefined
  const number = (value: number | undefined, digits = 0): string =>
    value === undefined ? '—' : numberFormat(locale, digits).format(value)
  const latency = (value: number | undefined): string => value === undefined ? '—' : formatLatency(value, locale)
  const currency = summary.costCurrency
  const cost = (value: number | undefined): string =>
    value === undefined ? '—' : formatCurrency(value, currency, locale)
  return {
    tiles: [
      { key: 'requests', label: t('requests'), value: number(requests) },
      { key: 'rpm', label: t('rpm'), value: number(rpm, 1) },
      { key: 'tpm', label: t('tpm'), value: number(tpm, 1) },
      { key: 'success', label: t('successRate'), value: successRate === undefined ? '—' : formatPercent(successRate, locale) },
      { key: 'avgLatency', label: t('avgLatency'), value: latency(summary.averageLatencyMillis) },
      { key: 'p95Latency', label: t('p95Latency'), value: latency(summary.p95LatencyMillis) },
      { key: 'cost', label: t('cost'), value: cost(summary.costAmount) },
    ] satisfies readonly Tile[],
    rows: [
      { key: 'requests', label: t('requests'), value: number(requests) },
      {
        key: 'failedPair', label: t('failedPair'),
        value: `${number(summary.successCount)} / ${number(summary.failureCount)}`,
      },
      {
        key: 'success', label: t('successRate'),
        value: successRate === undefined ? '—' : formatPercent(successRate, locale),
      },
      { key: 'tokens', label: t('tokens'), value: number(tokens) },
      {
        key: 'tokenBreakdown', label: t('tokenBreakdown'),
        value: `${number(summary.promptTokens)} / ${number(summary.completionTokens)}`,
      },
      { key: 'avgLatency', label: t('avgLatency'), value: latency(summary.averageLatencyMillis) },
      { key: 'p95Latency', label: t('p95Latency'), value: latency(summary.p95LatencyMillis) },
      { key: 'cost', label: t('cost'), value: cost(summary.costAmount) },
    ],
  }
}

function UsageCard({ report, locale, t }: { readonly report: AirouterUsageReport; readonly locale: string; readonly t: CardProps['t'] }) {
  const { tiles, rows } = usageValues(report, locale, t)
  const rangeKey = `range_${report.interval}`
  const range = report.interval === '24h' || report.interval === '7d' || report.interval === '30d'
    ? t(rangeKey) : report.interval
  return <>
    <TileGrid tiles={tiles} />
    <div className={css.section}>
      <h4>{t('summaryTable')}</h4>
      <table className={css.table}>
        <thead>
          <tr><th scope="col">{t('metric')}</th><th scope="col">{t('value')}</th></tr>
        </thead>
        <tbody>
          {rows.map(row => <tr key={row.key}>
            <th scope="row">{row.label}</th>
            <td>{row.value}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <footer>
      <small>{range} · {t('updatedAt', { time: formatGenerated(report.at, locale) })}</small>
    </footer>
  </>
}

function auditTokens(row: AirouterAuditRow, locale: string): string {
  const values = [row.promptTokens, row.completionTokens, row.totalTokens]
  if (values.every(value => value === undefined)) return '—'
  const format = (value: number | undefined): string => value === undefined ? '—' : numberFormat(locale).format(value)
  return `${format(row.promptTokens)} / ${format(row.completionTokens)} / ${format(row.totalTokens)}`
}

function AuditCard({ report, locale, t }: { readonly report: AirouterAuditReport; readonly locale: string; readonly t: CardProps['t'] }) {
  return <>
    <div className={css.tableScroll}>
      {report.items.length === 0 ? <small>{t('empty')}</small> : <table className={css.table}>
        <thead>
          <tr>
            <th scope="col">{t('time')}</th>
            <th scope="col">{t('model')}</th>
            <th scope="col">{t('result')}</th>
            <th scope="col">{t('status')}</th>
            <th scope="col">{t('tokens')}</th>
            <th scope="col">{t('cost')}</th>
            <th scope="col">{t('latency')}</th>
          </tr>
        </thead>
        <tbody>
          {report.items.map((row, index) => <tr key={String(row.id ?? index)} data-result={row.result}>
            <td>{row.createdAt === undefined ? '—' : formatTime(row.createdAt, locale)}</td>
            <td>
              {row.model ?? '—'}
              {row.provider !== undefined && <small className={css.subtle}>{row.provider}</small>}
            </td>
            <td className={css.result} data-result={row.result}>{row.result ?? '—'}</td>
            <td>{row.statusCode === undefined ? '—' : numberFormat(locale).format(row.statusCode)}</td>
            <td>{auditTokens(row, locale)}</td>
            <td>{row.costAmount === undefined ? '—' : formatCurrency(row.costAmount, row.costCurrency ?? 'CNY', locale)}</td>
            <td>{row.latencyMillis === undefined ? '—' : formatLatency(row.latencyMillis, locale)}</td>
          </tr>)}
        </tbody>
      </table>}
    </div>
    <footer>
      <small>{t('totalRecords', { total: numberFormat(locale).format(report.total), page: report.page, size: report.pageSize })}</small>
    </footer>
  </>
}

function BalanceCard({ report, locale, t }: { readonly report: AirouterBalanceReport; readonly locale: string; readonly t: CardProps['t'] }) {
  if (!report.available) {
    return <p className={css.empty}>{t(report.reason === 'not-configured' ? 'unavailable' : 'unavailableUnsupported')}</p>
  }
  const currency = report.currency ?? 'CNY'
  const amount = (value: number | undefined): string => value === undefined ? '—' : formatMicros(value, currency, locale)
  const tiles: readonly Tile[] = [
    { key: 'available', label: t('available'), value: amount(report.availableMicros) },
    { key: 'prepaid', label: t('prepaid'), value: amount(report.prepaidMicros) },
    { key: 'outstanding', label: t('outstanding'), value: amount(report.outstandingMicros) },
  ]
  return <>
    <TileGrid tiles={tiles} />
    <footer>
      <small>
        {report.organization === undefined ? '' : `${t('organization')} · ${report.organization} · `}
        {t('updatedAt', { time: formatGenerated(report.at, locale) })}
      </small>
    </footer>
  </>
}

function operationsNumber(value: number | undefined, locale: string, ready = true): string {
  return !ready || value === undefined ? '—' : numberFormat(locale).format(value)
}

function operationsMoney(value: number | undefined, locale: string, ready: boolean): string {
  return !ready || value === undefined ? '—' : formatMicros(value, 'CNY', locale)
}

function OperationsCard({ report, locale, t }: {
  readonly report: AirouterOperationsReport
  readonly locale: string
  readonly t: CardProps['t']
}) {
  const ready = report.ready
  const tiles: readonly Tile[] = [
    { key: 'totalUsers', label: t('totalUsers'), value: operationsNumber(report.totalUsers, locale) },
    { key: 'activeUsers', label: t('activeUsers'), value: operationsNumber(report.activeUsers, locale, ready) },
    { key: 'totalTokens', label: t('tokens'), value: operationsNumber(report.totalTokens, locale, ready) },
    { key: 'payable', label: t('payable'), value: operationsMoney(report.payableMicros, locale, ready) },
    { key: 'recharge', label: t('recharge'), value: operationsMoney(report.rechargeMicros, locale, ready) },
    { key: 'subscribers', label: t('subscribers'), value: operationsNumber(report.subscriberCount, locale, ready) },
  ]
  const days = report.days ?? []
  const topModels = report.topModels ?? []
  const toolRanking = report.toolRanking ?? []
  const appRanking = report.appRanking ?? []
  return <>
    <TileGrid tiles={tiles} />
    {!ready ? <p className={css.empty}>{t('operationsNotReady')}</p> : <>
      {topModels.length > 0 && <div className={css.section}>
        <h4>{t('modelRanking')}</h4>
        <div className={css.tableScroll}>
          <table className={css.table}>
            <thead>
              <tr><th scope="col">{t('model')}</th><th scope="col">{t('tokens')}</th></tr>
            </thead>
            <tbody>
              {topModels.map(row => <tr key={row.model}>
                <td>{row.model}</td>
                <td>{operationsNumber(row.totalTokens, locale)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </div>}
      {toolRanking.length > 0 && <div className={css.section}>
        <h4>{t('toolRanking')}</h4>
        <div className={css.tableScroll}>
          <table className={css.table}>
            <thead>
              <tr>
                <th scope="col">{t('tool')}</th>
                <th scope="col">{t('calls')}</th>
                <th scope="col">{t('requests')}</th>
              </tr>
            </thead>
            <tbody>
              {toolRanking.map(row => <tr key={row.name}>
                <td>{row.name}</td>
                <td>{operationsNumber(row.callCount, locale)}</td>
                <td>{operationsNumber(row.requestCount, locale)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </div>}
      {appRanking.length > 0 && <div className={css.section}>
        <h4>{t('appRanking')}</h4>
        <div className={css.tableScroll}>
          <table className={css.table}>
            <thead>
              <tr>
                <th scope="col">{t('app')}</th>
                <th scope="col">{t('requests')}</th>
                <th scope="col">{t('tokens')}</th>
              </tr>
            </thead>
            <tbody>
              {appRanking.map(row => <tr key={row.name}>
                <td>{row.name}</td>
                <td>{operationsNumber(row.requestCount, locale)}</td>
                <td>{operationsNumber(row.totalTokens, locale)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </div>}
      {days.length > 0 && <div className={css.section}>
        <h4>{t('dailyTrend')}</h4>
        <div className={css.tableScroll}>
          <table className={css.table}>
            <thead>
              <tr>
                <th scope="col">{t('date')}</th>
                <th scope="col">{t('tokens')}</th>
                <th scope="col">{t('payable')}</th>
                <th scope="col">{t('recharge')}</th>
                <th scope="col">{t('subscribers')}</th>
              </tr>
            </thead>
            <tbody>
              {days.map(row => <tr key={row.date}>
                <td>{row.date}</td>
                <td>{operationsNumber(row.totalTokens, locale)}</td>
                <td>{operationsMoney(row.payableMicros, locale, true)}</td>
                <td>{operationsMoney(row.rechargeMicros, locale, true)}</td>
                <td>{operationsNumber(row.subscriberCount, locale)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </div>}
    </>}
    <footer>
      <small>{t('operationsMonth', { month: report.month })}</small>
    </footer>
  </>
}

function channelStatusKey(status: string): string {
  switch (status) {
    case 'healthy': return 'statusHealthy'
    case 'degraded': return 'statusDegraded'
    case 'circuit-open': return 'statusCircuitOpen'
    case 'half-open': return 'statusHalfOpen'
    case 'idle': return 'statusIdle'
    case 'disabled': return 'statusDisabled'
    default: return 'statusUnknown'
  }
}

function ChannelsCard({ report, locale, t }: {
  readonly report: AirouterChannelsReport
  readonly locale: string
  readonly t: CardProps['t']
}) {
  const { summary, routing } = report
  const count = (value: number | undefined): string => value === undefined ? '—' : numberFormat(locale).format(value)
  const ratio = (value: number | undefined): string => value === undefined ? '—' : formatPercent(value, locale)
  const millis = (value: number | undefined): string => value === undefined ? '—' : formatLatency(value, locale)
  const tiles: readonly Tile[] = [
    { key: 'totalChannels', label: t('channelsTotal'), value: count(summary.totalChannels) },
    { key: 'healthyChannels', label: t('healthy'), value: count(summary.healthyChannels) },
    { key: 'degradedChannels', label: t('degraded'), value: count(summary.degradedChannels) },
    { key: 'circuitOpenChannels', label: t('circuitOpen'), value: count(summary.circuitOpenChannels) },
    { key: 'halfOpenChannels', label: t('halfOpen'), value: count(summary.halfOpenChannels) },
    { key: 'idleChannels', label: t('idle'), value: count(summary.idleChannels) },
    { key: 'disabledChannels', label: t('disabled'), value: count(summary.disabledChannels) },
    { key: 'multiChannelModels', label: t('multiChannelModels'), value: count(summary.multiChannelModels) },
  ]
  const routingBits = [
    `${t('routing')}: ${routing.effectiveSelector === '' ? '—' : routing.effectiveSelector}`,
    `${t('sessionAffinity')}: ${routing.routingSessionAffinity ? t('on') : t('off')}`,
  ]
  if (routing.preferredProviders !== undefined && routing.preferredProviders.length > 0) {
    routingBits.push(`${t('preferredProviders')}: ${routing.preferredProviders.join(', ')}`)
  }
  if (routing.blockedProviders !== undefined && routing.blockedProviders.length > 0) {
    routingBits.push(`${t('blockedProviders')}: ${routing.blockedProviders.join(', ')}`)
  }
  const models = report.models ?? []
  const totalChannels = report.channelTotal ?? report.channels.length
  return <>
    <TileGrid tiles={tiles} />
    <p className={css.meta}>{routingBits.join(' · ')}</p>
    {!report.metricsAvailable && <p className={css.empty}>{t('metricsUnavailable')}</p>}
    {models.length > 0 && <div className={css.section}>
      <h4>{t('models')}</h4>
      <div className={css.tableScroll}>
        <table className={css.table}>
          <thead>
            <tr>
              <th scope="col">{t('model')}</th>
              <th scope="col">{t('channelsTotal')}</th>
              <th scope="col">{t('healthy')}</th>
              <th scope="col">{t('requests')}</th>
            </tr>
          </thead>
          <tbody>
            {models.map(row => <tr key={row.model}>
              <td>{row.model}</td>
              <td>{count(row.channelCount)}</td>
              <td>{count(row.activeChannelCount)}</td>
              <td>{count(row.requests)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>}
    <div className={css.section}>
      <h4>{t('channelList')}</h4>
      {report.channels.length === 0 ? <p className={css.empty}>{t('empty')}</p> : <div className={css.tableScroll}>
        <table className={css.table}>
          <thead>
            <tr>
              <th scope="col">{t('channel')}</th>
              <th scope="col">{t('status')}</th>
              <th scope="col">{t('priority')}</th>
              <th scope="col">{t('requests')}</th>
              <th scope="col">{t('rpm')}</th>
              <th scope="col">{t('successRate')}</th>
              <th scope="col">{t('errorRate')}</th>
              <th scope="col">{t('p95Latency')}</th>
              <th scope="col">{t('ttft')}</th>
              <th scope="col">{t('tokens')}</th>
            </tr>
          </thead>
          <tbody>
            {report.channels.map(row => <tr key={row.id}>
              <td>
                {row.name}
                {row.provider !== undefined && <small className={css.subtle}>
                  {row.provider}{row.tenantName === undefined ? '' : ` · ${row.tenantName}`}
                </small>}
              </td>
              <td>
                <span className={css.status} data-status={row.connectionStatus}>
                  {t(channelStatusKey(row.connectionStatus))}
                </span>
              </td>
              <td>{numberFormat(locale).format(row.priority)}</td>
              <td>{count(row.requests)}</td>
              <td>{row.rpm === undefined ? '—' : numberFormat(locale, 1).format(row.rpm)}</td>
              <td>{ratio(row.successRate)}</td>
              <td>{ratio(row.errorRate)}</td>
              <td>{millis(row.latencyP95Millis)}</td>
              <td>{millis(row.ttftP95Millis)}</td>
              <td>{count(row.totalTokens)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>}
    </div>
    <footer>
      <small>
        {report.model === undefined ? '' : `${t('model')}: ${report.model} · `}
        {t('channelCount', { shown: report.channels.length, total: totalChannels })}
      </small>
    </footer>
  </>
}

function titleOf(report: AirouterReport, t: CardProps['t']): string {
  if (report.kind === 'usage') return t('usageTitle')
  if (report.kind === 'audit') return t('auditTitle')
  if (report.kind === 'balance') return t('balanceTitle')
  if (report.kind === 'operations') return t('operationsTitle')
  return t('channelsTitle')
}

/** Render one recorded AIRouter result as a dashboard-style table card. */
export function AirouterCard({ node, t }: CardProps) {
  const report = node.data
  const locale = t('formatLocale')
  const title = titleOf(report, t)
  return <section className={css.card} aria-label={title} data-rune-airouter={report.kind}>
    <header className={css.header}>
      <div className={css.titleGroup}>
        <h3>{title}</h3>
        <p>{t('updatedAt', { time: formatGenerated(report.at, locale) })}</p>
      </div>
    </header>
    {report.kind === 'usage' && <UsageCard report={report} locale={locale} t={t} />}
    {report.kind === 'audit' && <AuditCard report={report} locale={locale} t={t} />}
    {report.kind === 'balance' && <BalanceCard report={report} locale={locale} t={t} />}
    {report.kind === 'operations' && <OperationsCard report={report} locale={locale} t={t} />}
    {report.kind === 'channels' && <ChannelsCard report={report} locale={locale} t={t} />}
  </section>
}
