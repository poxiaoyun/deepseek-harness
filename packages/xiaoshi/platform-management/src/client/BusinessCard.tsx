/** Conversation results refresh against the recorded resource, without another model turn. */
import { useEffect, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { BUSINESS_PRESENTATION, isBusinessReport, type BusinessReport } from '../business-report.ts'
import { isMonitoringReport, type MonitoringReport } from '../monitoring-report.ts'
import { desktopBridge } from './desktop.ts'
import { MonitoringView, type MonitoringCardInjected } from './MonitoringCard.tsx'
import { upgradePath } from './billing.tsx'
import { consoleAccountLink } from './console-link.ts'
import { AIROUTER_CHANNEL, PLATFORM_CHANNEL, useChannel, type AccountOverview, type Plan } from './wire.ts'
import css from './BusinessCard.module.css'

type CardProps = PropsLocale<'xiaoshiMonitoring'> & InjectFace<MonitoringCardInjected>

export function BusinessCard({ node, connection, t }: PropsRuntime<'conversation.chat.node', typeof BUSINESS_PRESENTATION> & CardProps) {
  const [identity, update] = useState(() => desktopBridge()?.xiaoshiIdentity?.())
  useEffect(() => desktopBridge()?.subscribeXiaoshiIdentity?.(update), [])
  const report = node.data
  const config = useChannel<{ apiserverUrl: string }>(connection, PLATFORM_CHANNEL, 'overview', '', 0, t('failed'))
  const origin = config.data?.apiserverUrl
  if (config.loading) return null
  if (!origin || !URL.canParse(origin) || new URL(origin).origin !== report.origin
    || identity?.tenant?.id !== report.tenant || identity.user?.name !== report.owner) {
    return <div className={css.card}>{t('hiddenReport')}</div>
  }
  return <BusinessView key={node.key} initial={report} connection={connection} t={t} />
}

function UpgradeLink({ initial, connection, t }: CardProps & { initial: BusinessReport }) {
  const overview = useChannel<AccountOverview>(connection, AIROUTER_CHANNEL, 'account.overview', '', 0, t('failed'))
  const sub = overview.data?.subscription
  const plans = useChannel<{ items?: Plan[] }>(connection, AIROUTER_CHANNEL,
    sub?.status === 'active' && sub.planId ? 'account.plans' : null, '', 0, t('failed'))
  const path = upgradePath(sub, plans.data?.items?.find(plan => plan.id === sub?.planId))
  if (!path) return null
  const href = consoleAccountLink({
    tenantId: initial.tenant, tenantName: initial.tenant, username: initial.owner, consoleOrigin: initial.origin,
  }, path)
  return href ? <a className={css.link} href={href} target="_blank" rel="noopener noreferrer">{t('upgradePlan')}</a> : null
}

const checks = [2000, 3000, 5000, 10000, 20000, 20000]

export function BusinessView({ initial, connection, t, inspect }: CardProps & {
  initial: BusinessReport
  inspect?: (instance: string) => void
}) {
  const [revision, refresh] = useState(0)
  const [paused, pause] = useState(false)
  const [chosen, select] = useState<string | null>()
  const root = useRef<HTMLElement>(null)
  const [visible, show] = useState(true)
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => { show(entries.some(entry => entry.isIntersecting)) })
    observer.observe(root.current)
    return () => { observer.disconnect() }
  }, [])
  const endpoint = initial.taskId ? 'task.observe' : initial.kind === 'quota' ? 'quota.observe' : null
  const state = useChannel<BusinessReport>(connection, PLATFORM_CHANNEL, revision > 0 ? endpoint : null, JSON.stringify({
    taskId: initial.taskId, tenantId: initial.tenant, origin: initial.origin, owner: initial.owner,
  }), revision, t('failed'))
  const report = isBusinessReport(state.data) && state.data.tenant === initial.tenant && state.data.owner === initial.owner
    && state.data.origin === initial.origin && state.data.taskId === initial.taskId ? state.data : initial
  const delay = report.kind === 'quota' ? Math.max(5000, Number(report.interval) || 30000)
    : report.tracking && Date.now() - initial.at < 90_000 ? checks[revision] : undefined
  useEffect(() => {
    if (!delay || !visible || paused || state.loading || state.error) return
    const timer = window.setTimeout(() => { if (!document.hidden) refresh(value => value + 1) }, delay)
    const resume = () => { if (!document.hidden) refresh(value => value + 1) }
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [delay, visible, paused, state.loading, state.error, revision])
  const first = report.rows[0]
  const automatic = report.monitorAfter && Date.now() - initial.at < 90_000 && first?.state === 'submitted'
    && /^(running|ready)$/i.test(first.phase ?? '') ? first.instance : undefined
  const selected = chosen === undefined ? automatic : chosen
  const monitoring = useChannel<MonitoringReport>(connection, PLATFORM_CHANNEL, selected ? 'monitoring' : null,
    JSON.stringify({ scope: { ...report.scope, tenant: report.tenant, instance: selected }, rangeMinutes: 60 }), 0, t('failed'))
  const labels = new Map([
    ['submitted', t('submitted')], ['pending', t('pending')], ['unknown', t('unknown')], ['failed', t('taskFailed')],
  ])
  const phases = new Map([
    ['pending', t('waitingStatus')], ['failed', t('taskFailed')],
    ['unavailable', t('verifyLater')], ['not_found', t('notFound')], ['observed', t('observed')],
  ])
  return <section ref={root} className={css.card} aria-label={report.title}>
    <header>
      <div>
        <strong>{report.title}</strong>
        <small>{[report.tenant, report.scope?.cluster, report.scope?.workspace].filter(Boolean).join(' / ')}</small>
      </div>
      {endpoint && <Button size="sm" variant="outline" disabled={state.loading}
        onClick={() => { refresh(value => value + 1) }}>{t('refreshReport')}</Button>}
    </header>
    {report.kind === 'preview' ? <div><small>{t('preview')}</small><pre>{report.plan?.replaceAll('**', '')}</pre></div>
      : report.rows.length === 0 && <small>{t('noRows')}</small>}
    <div className={css.rows}>
      {report.rows.map((row, index) => <div className={css.row} key={index}>
        <div className={css.main}>{row.name}{row.detail && <small>{row.detail}</small>}</div>
        <span className={css.status} data-state={row.state} data-phase={row.phase?.toLowerCase() ?? row.state.toLowerCase()}>
          {report.kind === 'task' ? labels.get(row.state) ?? row.state : row.state}
          {row.phase && ' · ' + (phases.get(row.phase) ?? row.phase)}
        </span>
        {row.progress !== undefined && <progress value={row.progress} max={1} aria-label={row.name} />}
        {row.instance && report.scope && <Button variant="outline" size="sm"
          onClick={() => {
            if (inspect && row.instance) inspect(row.instance)
            else select(selected === row.instance ? null : row.instance)
          }}>
          {inspect ? t('detail') : selected === row.instance ? t('hidePlot') : t('inspect')}
        </Button>}
      </div>)}
    </div>
    {!inspect && report.more && <small>{t('moreRows')}</small>}
    {selected && isMonitoringReport(monitoring.data) &&
      <MonitoringView key={selected} initial={monitoring.data} connection={connection} t={t} />}
    {state.error && <small role="alert">{t('resultFailed')}</small>}
    {monitoring.error && <small role="alert">{t('failed')}</small>}
    <footer>
      <small role="status">{new Date(report.at).toLocaleString()}{(state.loading || monitoring.loading) && ' · ' + t('tracking')}</small>
      {report.kind === 'quota' && visible && <UpgradeLink initial={initial} connection={connection} t={t} />}
      {report.taskId && delay && !paused && !state.error && <Button variant="ghost" size="sm"
        onClick={() => { pause(true) }}>{t('stopTracking')}</Button>}
    </footer>
  </section>
}
