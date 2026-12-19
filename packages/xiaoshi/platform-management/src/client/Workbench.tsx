/** Desktop main panels for local conversations, tenant receipts and live resource reads. */
import { useEffect, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { isBusinessReport, type BusinessReport, type BusinessRow } from '../business-report.ts'
import { isMonitoringReport } from '../monitoring-report.ts'
import { BusinessView } from './BusinessCard.tsx'
import { GuestActions, LocalSessions } from './HeroQuickStart.tsx'
import { MonitoringView } from './MonitoringCard.tsx'
import { desktopBridge } from './desktop.ts'
import { action } from './primitives.tsx'
import { PLATFORM_CHANNEL, useChannel, type ChannelConnection } from './wire.ts'
import css from './Workbench.module.css'

type LocalProps = Parameters<typeof LocalSessions>[0]
type PanelProps = PropsRuntime<'main'> & PropsLocale<'xiaoshiMonitoring'> & {
  connection: ChannelConnection
  view: 'tasks' | 'resources'
  localT: LocalProps['t']
  openLocalSession: LocalProps['openLocalSession']
  ask: (draft: string) => void
}
type Context = Pick<PanelProps, 'connection' | 't' | 'ask'> & {
  identity: { tenantId: string; owner: string; origin: string }
  revision: number
}
type Receipt = { title: string; taskId: string; at: number; states: string[] }
type Option = { id: string; name: string }
type Location = { cluster?: string; workspace?: string }
type Choices = Location & { clusters: Option[]; workspaces: Option[] }
type EventRow = { at: string; reason: string; object: string; count: number; warning: boolean }

function receiptLabel(states: string[]) {
  if (states.includes('unknown')) return 'unknown'
  if (states.includes('submitted')) return states.every(state => state === 'submitted') ? 'fresh' : 'partial'
  return states.includes('failed') ? 'taskFailed' : 'pending'
}

function Receipts({ connection, t, identity, revision }: Context) {
  const [selected, select] = useState('')
  const list = useChannel<Receipt[]>(connection, PLATFORM_CHANNEL, 'task.recent', JSON.stringify(identity), revision)
  const taskId = !list.error && list.data?.find(item => item.taskId === selected)?.taskId
  const detail = useChannel<BusinessReport>(connection, PLATFORM_CHANNEL, taskId ? 'task.observe' : null,
    JSON.stringify({ ...identity, taskId }), revision)
  return <section className={css.section}>
    <h3>{t('recent')}</h3>
    {list.error ? <p role="alert">{t('problem')}</p> : list.loading && <p role="status">{t('reading')}</p>}
    {list.data?.length === 0 && <p>{t('emptyTasks')}</p>}
    {!list.error && list.data?.map(item => <div className={css.receipt} key={item.taskId}>
      <div className={css.line}>
        <div className={css.name}>{item.title}<small>{new Date(item.at).toLocaleString()}</small></div>
        <span className={css.state} data-status={receiptLabel(item.states)}>{t(receiptLabel(item.states))}</span>
        {action(t(taskId === item.taskId ? 'hideSteps' : 'check'), () => {
          select(taskId === item.taskId ? '' : item.taskId)
        }, { compact: true })}
      </div>
      {taskId === item.taskId && (detail.error ? <p role="alert">{t('problem')}</p>
        : detail.loading ? <p role="status">{t('tracking')}</p>
          : isBusinessReport(detail.data) && detail.data.taskId === taskId
            && <BusinessView initial={detail.data} connection={connection} t={t} />)}
    </div>)}
  </section>
}

function Pager({ page, more, go, t }: Pick<Context, 't'> & { page: number; more: boolean; go: (page: number) => void }) {
  if (!more && page === 1) return null
  return <div className={css.pager}>
    {action(t('previous'), () => { go(page - 1) }, { compact: true, disabled: page === 1 })}
    <span aria-live="polite">{page}</span>
    {action(t('next'), () => { go(page + 1) }, { compact: true, disabled: !more })}
  </div>
}

type Target = { cluster: string; workspace: string; instance: string }
function Instance({ connection, t, identity, ask, revision, target, row, back }: Context & {
  target: Target
  row: BusinessRow
  back: () => void
}) {
  const [page, go] = useState(1)
  const scope = { tenant: identity.tenantId, ...target }
  const metrics = useChannel<unknown>(connection, PLATFORM_CHANNEL, 'monitoring',
    JSON.stringify({ scope, rangeMinutes: 60, metrics: ['cpu'] }), revision)
  const events = useChannel<{ items: EventRow[]; more: boolean }>(connection, PLATFORM_CHANNEL, 'resource.events',
    JSON.stringify({ ...identity, ...target, page }), revision)
  return <>
    <div className={css.line}>
      {action(t('back'), back, { compact: true })}
      <div className={css.name}>{row.name}<small>{row.detail || target.instance}</small></div>
      <span className={css.state}>{row.state}</span>
    </div>
    {metrics.loading && <p role="status">{t('reading')}</p>}
    {metrics.error ? <p role="alert">{t('failed')}</p> : isMonitoringReport(metrics.data) &&
      <MonitoringView initial={metrics.data} connection={connection} t={t} ask={ask} revision={revision} />}
    <section className={css.section}>
      <h3>{t('events')}</h3>
      {events.error ? <p role="alert">{t('problem')}</p> : events.loading && <p role="status">{t('reading')}</p>}
      {events.data?.items.length === 0 && <p>{t('noRows')}</p>}
      {!events.error && events.data?.items.map((item, index) => <div key={index} className={css.line}>
        <div className={css.name} data-warning={item.warning}>{item.reason} × {item.count}<small>{item.object}</small></div>
        <small>{Number.isFinite(Date.parse(item.at)) ? new Date(item.at).toLocaleString() : '—'}</small>
      </div>)}
      <Pager page={page} more={events.data?.more === true} go={go} t={t} />
    </section>
  </>
}

function Resources(props: Context) {
  const { connection, t, identity, revision } = props
  const [attempt, retry] = useState(0)
  const [location, choose] = useState<Location>({})
  const kinds = ['instances', 'jobs', 'flavors', 'datasets'] as const
  const [kind, change] = useState<typeof kinds[number]>('instances')
  const datasets = kind === 'datasets'
  const [page, go] = useState(1)
  const [selected, inspect] = useState<Target>()
  const scope = useChannel<Choices>(connection, PLATFORM_CHANNEL, datasets ? null : 'resource.scope',
    JSON.stringify({ ...identity, ...location }), revision + attempt)
  const { cluster, workspace, clusters, workspaces } = scope.data ?? {}
  const ready = datasets || (cluster && workspace && !scope.error)
  const report = useChannel<BusinessReport>(connection, PLATFORM_CHANNEL, ready ? 'resource.' + kind : null,
    JSON.stringify({ ...identity, cluster, workspace, page }), revision)
  const picker = (field: keyof Location, value: string | undefined, options: Option[]) =>
    <label>{t(field)}
      <select value={value ?? ''} disabled={!options.length} onChange={(event) => {
        const id = event.target.value
        inspect(undefined)
        choose(field === 'cluster' || !cluster ? { cluster: id } : { cluster, workspace: id })
        go(1)
      }}>
        {!value && <option value="" disabled>{t(options.length ? 'choose' : 'none')}</option>}
        {options.map(option => <option key={option.id} value={option.id}>
          {option.name && option.name !== option.id ? option.name + ' · ' : ''}{option.id}
        </option>)}
      </select>
    </label>
  const current = selected && !report.error && isBusinessReport(report.data)
    && cluster === selected.cluster && workspace === selected.workspace
    ? report.data.rows.find(row => row.instance === selected.instance) : undefined
  if (selected && current) {
    return <Instance {...props} row={current} target={selected} back={() => { inspect(undefined) }} />
  }
  return <>
    <div className={css.line}>
      {kinds.map(id => <button type="button" key={id} aria-pressed={id === kind}
        onClick={() => { inspect(undefined); change(id); go(1) }}>{t(id)}</button>)}
    </div>
    {!datasets && (scope.error ? <div role="alert">{t('problem')} {action(t('retry'), () => {
      choose({})
      inspect(undefined)
      go(1)
      retry(value => value + 1)
    })}</div>
      : scope.data && <div className={css.filters}>
        {picker('cluster', cluster, clusters ?? [])}
        {cluster && picker('workspace', workspace, workspaces ?? [])}
      </div>)}
    {(scope.loading || report.loading) && <p role="status">{t('reading')}</p>}
    {report.error && <p role="alert">{t('problem')}</p>}
    {selected && !current && report.data && !report.loading && !report.error &&
      <div role="status">{t('missingRow')} {action(t('back'), () => { inspect(undefined) }, { compact: true })}</div>}
    {!report.error && isBusinessReport(report.data) && <>
      <BusinessView key={JSON.stringify([kind, cluster, workspace, page])} initial={report.data}
        connection={connection} t={t} inspect={(id) => {
          if (cluster && workspace) inspect({ cluster, workspace, instance: id })
        }} />
      <Pager page={page} more={report.data.more === true} go={go} t={t} />
    </>}
  </>
}

/**
 * Render the selected Rune panel and discard tenant data immediately on an identity change.
 * @param props - Desktop navigation, locale, local Session hooks and the read-only RPC carrier.
 * @returns A task or resource panel.
 */
export function Workbench(props: PanelProps) {
  const { t, view, connection, ask } = props
  const [identity, update] = useState(() => desktopBridge()?.xiaoshiIdentity?.())
  const [revision, refresh] = useState(0)
  useEffect(() => desktopBridge()?.subscribeXiaoshiIdentity?.(update), [])
  const tenantId = identity?.tenant?.id
  const owner = identity?.user?.name
  const overview = useChannel<{ apiserverUrl: string }>(connection, PLATFORM_CHANNEL, tenantId && owner ? 'overview' : null, '', revision)
  const url = !overview.error && overview.data?.apiserverUrl
  const origin = url && URL.canParse(url) ? new URL(url).origin : undefined
  const context = tenantId && owner && origin ? { identity: { tenantId, owner, origin }, connection, revision, t, ask } : undefined
  const Panel = view === 'tasks' ? Receipts : Resources
  return <div className={css.page}>
    <div className={css.content}>
      <header className={css.line}>
        <h2 className={css.name}>{t(view)}</h2>
        {tenantId && <span className={css.state}>{identity.tenant.name ?? tenantId}</span>}
        {tenantId && action(t('refreshReport'), () => { refresh(value => value + 1) }, { compact: true })}
      </header>
      {view === 'tasks' && <LocalSessions {...props} t={props.localT} />}
      {context ? <Panel key={JSON.stringify(context.identity)} {...context} />
        : !owner || !tenantId ? <section className={css.guest}>
          <p>{t('loginPanel')}</p>
          <GuestActions t={props.localT} />
        </section> : <p>{t(overview.loading ? 'reading' : 'problem')}</p>}
    </div>
  </div>
}

/**
 * Draw the launcher glyph for a Rune panel.
 * @param props - Sidebar icon size and registered destination.
 * @returns The decorative SVG.
 */
export function WorkbenchIcon({ size, view }: PropsRuntime<'sidebar.panellist'> & Pick<PanelProps, 'view'>) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {view === 'tasks' ? <path d="m3 6 2 2 4-5M12 6h9M3 13l2 2 4-5M12 13h9M3 20h6m3 0h9" />
      : <path d="M12 2 2 7v10l10 5 10-5V7L12 2ZM2 7l10 5 10-5M12 12v10" />}
  </svg>
}
