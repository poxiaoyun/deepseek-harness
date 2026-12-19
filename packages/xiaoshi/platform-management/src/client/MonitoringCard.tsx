/** Interactive resource trend shown alongside an assistant reply. */
import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  isMonitoringReport, MONITORING_PRESENTATION, trendStride, type MonitoringReading, type MonitoringReport,
} from '../monitoring-report.ts'
import { PLATFORM_CHANNEL, useChannel, type ChannelConnection } from './wire.ts'
import css from './MonitoringCard.module.css'

/** RPC carrier used when the reader changes the chart. */
export interface MonitoringCardInjected {
  /** Connection to the owning Host. */
  readonly connection: ChannelConnection
}

const defaultMetrics = ['cpu', 'memory', 'accelerator', 'acceleratorMemory']
const extraMetrics = ['cpuCores', 'memoryBytes', 'networkRx', 'networkTx', 'storage']
const presetMinutes = [15, 60, 360, 1440, 10_080]

function rangeLabel(minutes: number, t: Translate): string {
  if (minutes > 1440 && minutes % 1440 === 0) return t('days', { count: minutes / 1440 })
  if (minutes % 60 === 0) return t('hours', { count: minutes / 60 })
  return t('minutes', { count: minutes })
}

const byteUnits = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB']

function formatValue(value: number, unit: string, t: Translate, scale = Math.abs(value)): string {
  const locale = t('formatLocale')
  if (unit === 'percent') return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(value / 100)
  if (unit === 'bytes' || unit === 'bytes/s') {
    let index = 0
    while (index < byteUnits.length - 1 && scale >= 1024 ** (index + 1)) index++
    const scaled = value / 1024 ** index
    const precision = scaled !== 0 && Math.abs(scaled) < 0.01 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 }
    const quantity = new Intl.NumberFormat(locale, precision).format(scaled)
    return `${quantity} ${byteUnits[index]}${unit === 'bytes/s' ? '/s' : ''}`
  }
  const formatted = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 2 }).format(value)
  if (unit === 'cores') return t('cores', { value: formatted })
  return formatted
}

/** The fixed chart viewport scales horizontally with the conversation column. */
const width = 1000
const height = 148
const inset = 6
const ticks = [1, 0.75, 0.5, 0.25, 0]

function MonitoringPlot({ metric, window, t, follow }: {
  follow: ((at: string) => void) | undefined
  metric: Extract<MonitoringReading, { status: 'ok' }>
  window: MonitoringReport['window']
  t: Translate
}) {
  const gradientBase = useId().replace(/[^\w-]/g, '')
  const areaGradId = `rune-area-${gradientBase}`
  const lineGradId = `rune-line-${gradientBase}`
  const [selected, select] = useState<number | undefined>()
  const start = Date.parse(window.start)
  const end = Date.parse(window.end)
  const span = end - start
  const minimum = Math.min(0, metric.min)
  const maximum = Math.max(metric.unit === 'percent' ? 100 : 1, metric.max)
  const axisScale = Math.max(Math.abs(minimum), maximum)
  const y = (value: number): number => height - inset - (value - minimum) / (maximum - minimum) * (height - 2 * inset)
  const points = (metric.trend ?? []).map(([at, value]) => ({
    at, value, x: inset + Math.max(0, Math.min(1, (Date.parse(at) - start) / span)) * (width - 2 * inset), y: y(value),
  }))
  const first = points[0]
  const last = points.at(-1)
  if (first === undefined || last === undefined) return <p className={css.state}>{t('empty')}</p>
  const active = selected === undefined ? last : points[selected] ?? last
  const time = new Intl.DateTimeFormat(t('formatLocale'), { dateStyle: 'short', timeStyle: 'short' })
  const axisTime = span < 24 * 60 * 60_000
    ? new Intl.DateTimeFormat(t('formatLocale'), { hour: '2-digit', minute: '2-digit' }) : time
  const stepMs = Number(window.step.replace(/s$/, '')) * 1000
  const stride = trendStride(metric.sampleCount)
  const segments: (typeof points)[] = []
  for (const [index, point] of points.entries()) {
    const previous = points[index - 1]
    const intervals = point === last ? (metric.sampleCount - 1) % stride || stride : stride
    const segment = segments.at(-1)
    if (!previous || !segment || Date.parse(point.at) - Date.parse(previous.at) > (intervals + 0.5) * stepMs) {
      segments.push([point])
    } else segment.push(point)
  }
  const inspect = (event: PointerEvent<HTMLDivElement>): void => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - bounds.left) / bounds.width * width
    const nearest = points.reduce((best, point, index) =>
      Math.abs(point.x - x) < Math.abs((points[best]?.x ?? x) - x) ? index : best, 0)
    select(nearest)
  }
  const navigate = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = selected ?? points.length - 1
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? points.length - 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? index - 1
        : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? index + 1 : undefined
    if (next === undefined) return
    event.preventDefault()
    select(Math.max(0, Math.min(points.length - 1, next)))
  }
  return <>
    <div className={css.chart}>
      <div className={css.axisY} aria-hidden="true">
        {ticks.map(fraction => <span key={fraction}>
          {formatValue(minimum + fraction * (maximum - minimum), metric.unit, t, axisScale)}
        </span>)}
      </div>
      <div
        className={css.plot}
        role="slider" tabIndex={0} aria-label={t('plot', { metric: t(metric.name) })}
        aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={(selected ?? points.length - 1) + 1}
        aria-valuetext={time.format(new Date(active.at)) + ' · ' + formatValue(active.value, metric.unit, t)}
        onPointerMove={inspect} onPointerDown={inspect} onKeyDown={navigate}
      >
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={lineGradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#00D8F5" />
              <stop offset="55%" stopColor="#3B82F6" />
              <stop offset="100%" stopColor="#5548F9" />
            </linearGradient>
            <linearGradient id={areaGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#00D8F5" stopOpacity="0.22" />
              <stop offset="60%" stopColor="#5548F9" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#5548F9" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {ticks.map((fraction) => {
            const at = y(minimum + fraction * (maximum - minimum))
            return <line key={fraction} className={css.gridLine} x1={0} x2={width} y1={at} y2={at} vectorEffect="non-scaling-stroke" />
          })}
          {segments.map((segment, index) => {
            const left = segment[0]
            const right = segment.at(-1)
            if (!left || !right) return null
            if (left === right) return <circle key={index} cx={left.x} cy={left.y} r={3} fill="var(--rune-accent)" />
            const coordinates = segment.map(point => [point.x, point.y].join(',')).join(' ')
            return <g key={index}>
              <polygon className={css.area} style={{ fill: 'url(#' + areaGradId + ')', opacity: 1 }}
                points={[[left.x, y(minimum)], coordinates, [right.x, y(minimum)]].join(' ')} />
              <polyline className={css.trace} style={{ stroke: 'url(#' + lineGradId + ')' }} points={coordinates}
                vectorEffect="non-scaling-stroke" />
            </g>
          })}
          <line className={css.cursor} x1={active.x} x2={active.x} y1={inset} y2={height - inset} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className={css.dot} style={{ left: `${active.x / width * 100}%`, top: `${active.y / height * 100}%` }} />
        <div
          className={css.sample}
          data-below={active.y / height < 0.3 ? '' : undefined}
          style={{
            left: `${active.x / width * 100}%`,
            top: `${active.y / height * 100}%`,
            '--sample-x': String(active.x / width),
          } as import('react').CSSProperties}
        >
          <time dateTime={active.at}>{time.format(new Date(active.at))}</time>
          <span aria-hidden="true">·</span>
          <strong>{formatValue(active.value, metric.unit, t)}</strong>
        </div>
      </div>
      <div className={css.axisX} aria-hidden="true">
        {[start, start + span / 2, end].map(at => <span key={at}>{axisTime.format(at)}</span>)}
      </div>
    </div>
    {follow && <Button size="sm" variant="outline" onClick={() => { follow(active.at) }}>{t('follow')}</Button>}
  </>
}

/** Render and update one monitoring result in Chat. */
export function MonitoringCard({ node, connection, t }:
PropsRuntime<'conversation.chat.node', typeof MONITORING_PRESENTATION> & PropsLocale<'xiaoshiMonitoring'> & InjectFace<MonitoringCardInjected>) {
  return <MonitoringView initial={node.data} connection={connection} t={t} />
}

export function MonitoringView({ initial, connection, t, ask, revision = 0 }: MonitoringCardInjected & PropsLocale<'xiaoshiMonitoring'>
  & { initial: MonitoringReport; ask?: (draft: string) => void; revision?: number }) {
  const { scope } = initial
  const metrics = [...defaultMetrics, ...extraMetrics.filter(name => name !== 'storage' || scope.instance === undefined)]
  const initialMetric = initial.metrics[0]?.name ?? 'cpu'
  const [metric, selectMetric] = useState(metrics.includes(initialMetric) ? initialMetric : 'cpu')
  const [range, selectRange] = useState({ minutes: initial.window.minutes, fromHistory: true })
  const { minutes } = range
  const [retry, setRetry] = useState<{ key: string; revision: number }>()
  const key = `${minutes}:${metric}`
  const recorded = !range.fromHistory || retry?.key === key ? undefined
    : initial.metrics.find(value => value.name === metric)
  const fresh = useChannel<unknown>(connection, PLATFORM_CHANNEL, recorded === undefined ? 'monitoring' : null,
    JSON.stringify({ scope, rangeMinutes: minutes, metrics: [metric] }), revision + (retry?.key === key ? retry.revision : 0), t('failed'))
  const report = recorded !== undefined ? initial : !fresh.error && isMonitoringReport(fresh.data) ? fresh.data : undefined
  const reading = recorded ?? report?.metrics.find(value => value.name === metric)
  const available = reading?.status === 'ok' && report !== undefined
  const identityError = fresh.error?.code === 'xiaoshi-platform/monitoring-login' ? 'login'
    : fresh.error?.code === 'xiaoshi-platform/monitoring-tenant' ? 'tenant' : undefined
  const ranges = [...new Set([...presetMinutes, initial.window.minutes])].sort((a, b) => a - b)

  return <section className={css.card} aria-label={t('title')} data-rune-monitoring>
    <header className={css.header}>
      <div className={css.titleGroup}>
        <h3>{t('title')}</h3>
        <p>{[scope.tenant, scope.cluster, scope.workspace, scope.instance].filter(Boolean).join(' / ')}</p>
      </div>
      <select className={css.range} aria-label={t('range')} value={minutes}
        onChange={(event) => { selectRange({ minutes: Number(event.target.value), fromHistory: false }) }}>
        {ranges.map(range => <option key={range} value={range}>{rangeLabel(range, t)}</option>)}
      </select>
    </header>
    <div className={css.metrics} role="group" aria-label={t('metrics')}>
      {metrics.map(name => <Button key={name} size="sm" variant={name === metric ? 'primary' : 'ghost'}
        aria-pressed={name === metric} onClick={() => { selectMetric(name) }}>{t(name)}</Button>)}
    </div>
    {available ? <div className={css.body}>
      <dl className={css.stats}>
        {([['latest', reading.latest], ['average', reading.average], ['peak', reading.max]] as const).map(([label, value]) =>
          <div key={label}><dt>{t(label)}</dt><dd>{formatValue(value, reading.unit, t)}</dd></div>)}
      </dl>
      <MonitoringPlot key={metric + report.window.end} metric={reading} window={report.window} t={t}
        follow={ask && scope.instance ? (at) => {
          ask(t('draft', { ...scope, instance: scope.instance ?? '', metric: t(metric), minutes, at }))
        } : undefined} />
    </div> : fresh.loading && recorded === undefined ? <p className={css.state} role="status">{t('loading')}</p>
      : reading?.status === 'no_data' ? <p className={css.state}>{t('empty')}</p>
        : <div className={css.state} role="alert">
          <span>{t(identityError ?? 'failed')}</span>
          <Button variant="outline" size="sm"
            onClick={() => { setRetry(current => ({ key, revision: (current?.revision ?? 0) + 1 })) }}>{t('retry')}</Button>
        </div>}
  </section>
}
