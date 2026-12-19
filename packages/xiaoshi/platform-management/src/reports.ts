/** Bounded, display-safe projections of resource queries and periodic allowances. */
import { isBusinessTenant, isObject, workspaceInstancesRoute } from '@xiaoshiai/dsh-gateway'
import type { BusinessReport, BusinessRow } from './business-report.ts'
import type { readBillingQuotas } from './billing.ts'
import { resourceCells } from './flavors.ts'
import { reportIdentity } from './tasks.ts'
import type { PlatformSession } from './session.ts'

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, 120) : ''
}

export function resourceReport(session: PlatformSession, origin: string, path: string, params: Record<string, unknown>, data: unknown,
  query: Record<string, unknown> = {}): BusinessReport | undefined {
  const names = new Map([
    ['instances', '应用实例'], ['jobs', '批处理任务'], ['alertrules', '告警规则'], ['datasets', '数据集'],
    ['flavors', '资源规格'], ['clustermetadatas', '集群'], ['workspaces', '工作空间'], ['applications', '应用目录'],
    ['orders', '订单'], ['subscriptions', '订阅'], ['transactions', '账单流水'], ['balance', '账户余额'],
  ])
  const parts = path.split('/')
  const kind = parts.at(-1)?.startsWith('{') ? parts.at(-2) : parts.at(-1)
  const title = names.get(kind ?? '')
  if (!title || !isObject(data)) return undefined
  const items = Array.isArray(data.items) ? data.items : [data]
  const { cluster, workspace } = params
  const scope = isBusinessTenant(cluster) && isBusinessTenant(workspace) ? { cluster, workspace } : undefined
  const rows: BusinessRow[] = []
  for (const item of items.slice(0, 25)) {
    if (!isObject(item)) continue
    const id = text(item.id) || (kind === 'instances' && !Array.isArray(data.items) ? text(params.instance) : '')
    const name = text(item.name) || text(item.displayName) || id
    if (!name) continue
    if (kind === 'datasets') {
      const visibility = new Map([['public', '公开'], ['internal', '租户内公开'], ['private', '私有']])
      rows.push({ name, detail: [text(item.alias), text(item.modified)].filter(Boolean).join(' · '),
        state: visibility.get(text(item.visibility)) ?? '—' })
      continue
    }
    if (kind === 'flavors') {
      const [cpu, memory, accelerator] = resourceCells(item)
      const schedulable = isObject(item.status) ? item.status.schedulable : undefined
      const state = item.enabled === false ? '已停用' : schedulable === false ? '不可调度' : schedulable === true ? '可调度' : '—'
      rows.push({ name, state, detail: `CPU ${cpu} · 内存 ${memory} · 加速卡 ${accelerator}` })
      continue
    }
    const status = kind === 'alertrules' && typeof item.enabled === 'boolean' ? (item.enabled ? '已启用' : '已停用')
      : isObject(item.status) ? item.status.phase : item.status
    const detail = [name !== id ? id : '', text(item.application).replace(/@sha256:[a-f0-9]{64}$/i, ''), text(item.category), text(item.templateRef),
      text(item.creationTimestamp)].filter(Boolean)
    rows.push({ name, state: text(status) || text(item.state) || text(item.phase) || '—', detail: detail.join(' · '),
      ...((path === workspaceInstancesRoute || path === workspaceInstancesRoute + '/{instance}')
        && isBusinessTenant(id) && id === (item.id ?? params.instance) ? { instance: id } : {}) })
  }
  if (!rows.length && items.length) return undefined
  const count = Number(query.size ?? query.limit ?? 25)
  const more = Boolean(data.continue || data.hasMore || data.next || items.length > rows.length
    || Number(data.total) > Number(query.page ?? 1) * count)
  return { ...reportIdentity(session, origin), kind: Array.isArray(data.items) ? 'list' : 'detail',
    title, at: Date.now(), rows, more, ...(scope ? { scope } : {}) }
}

export function quotaReport(
  session: PlatformSession, origin: string, value: Awaited<ReturnType<typeof readBillingQuotas>>,
): BusinessReport {
  const rows = value.packages.flatMap(pkg => pkg.windows.map((window) => {
    const label = /^5h(?:0m)?(?:0s)?$/.test(window.interval) ? '5 小时'
      : /^168h(?:0m)?(?:0s)?$/.test(window.interval) ? '每周' : text(window.name)
    const total = Number(window.limit)
    return { name: label + ' · ' + text(pkg.id), state: window.remaining + ' / ' + window.limit + ' ' + text(pkg.currency),
      detail: window.nextResetTimestamp ? '下次重置 · ' + window.nextResetTimestamp : window.mode === 'from-first-use' ? '首次使用后开始计时' : '',
      ...(total > 0 ? { progress: Math.min(1, Number(window.remaining) / total) } : {}) }
  }))
  return { ...reportIdentity(session, origin), at: Date.now(), title: '租户周期剩余额度', kind: 'quota',
    rows: rows.slice(0, 25), more: value.more || rows.length > 25, interval: value.refreshAfterMs }
}
