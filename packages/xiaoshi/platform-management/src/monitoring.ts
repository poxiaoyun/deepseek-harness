/** Read and summarize Cloud's tenant-scoped resource metrics. */

import {
  assertBusinessOperation,
  GatewayError,
  isBusinessTenant,
  isObject,
  resourceMonitoringMetrics,
  resourceMonitoringRoutes,
  segment,
  workspaceOverviewRoute,
  workspaceInstancesRoute,
  type GatewayCall,
} from '@xiaoshiai/dsh-gateway'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { MAX_TREND_POINTS, type MonitoringPoint, type MonitoringReading, type MonitoringReport, type MonitoringScope } from './monitoring-report.ts'
import type { ScopeInput } from './operation-scope.ts'
import type { Collect } from './questions.ts'
import type { PlatformSession } from './session.ts'

const defaultRangeMinutes = 24 * 60
const maxRangeMinutes = 7 * 24 * 60
const defaultMetrics = ['cpu', 'memory', 'accelerator']
const monitoringMetrics = new Map(Object.entries(resourceMonitoringMetrics))

/** Parameters exposed by the read-only resource monitoring tool. */
export const monitoringParameters = {
  scope: {
    type: 'string', enum: ['workspace', 'instance'], description: 'Defaults to workspace, or instance when instance is provided.',
  },
  cluster: { type: 'string', description: 'Known cluster ID. Omit to reuse the confirmed scope or ask the user.' },
  workspace: { type: 'string', description: 'Known workspace ID. Omit to reuse the confirmed scope or ask the user.' },
  instance: { type: 'string', description: 'Known instance ID. If given only a display name, resolve it from the Apps instance list.' },
  metrics: {
    type: 'array', minItems: 1, maxItems: monitoringMetrics.size, uniqueItems: true,
    items: { type: 'string', enum: [...monitoringMetrics.keys()] },
    description: 'Defaults to CPU, memory and accelerator utilization, plus storage for a workspace. Storage is workspace-only.',
  },
  rangeMinutes: {
    type: 'integer', minimum: 1, maximum: maxRangeMinutes, default: defaultRangeMinutes,
    description: 'Look back this many minutes from now. Defaults to 24 hours.',
  },
  includeTrend: { type: 'boolean', description: 'Include up to 32 timestamp/value points per metric for trend questions.' },
}

interface MonitoringContext {
  readonly session: PlatformSession
  readonly agent: Agent | undefined
  readonly resolveScope: ScopeInput
  readonly collect: Collect
  readonly request: GatewayCall
}

interface Measurement {
  readonly at: number
  readonly value: number
}

/** Keep only finite samples from Cloud's Prometheus range result. */
function metricSamples(data: unknown): Measurement[] {
  if (!isObject(data) || data.resultType !== 'matrix' || !Array.isArray(data.result) || data.result.length > 1) {
    throw new Error('监控接口未返回汇总时间序列')
  }
  if (data.result.length === 0) return []
  const series: unknown = data.result[0]
  if (!isObject(series) || !Array.isArray(series.values)) throw new Error('监控时间序列缺少采样值')
  const samples: Measurement[] = []
  for (const point of series.values) {
    if (!Array.isArray(point) || typeof point[0] !== 'number' || !Number.isFinite(point[0])) continue
    const at = point[0] * 1000
    if (Math.abs(at) > 8.64e15) continue
    const raw: unknown = point[1]
    const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN
    if (Number.isFinite(value)) samples.push({ at, value })
  }
  return samples.sort((left, right) => left.at - right.at)
}

/** Compute a summary from the full range and sample the optional graph data evenly. */
function summarize(data: unknown) {
  const samples = metricSamples(data)
  const last = samples.at(-1)
  if (last === undefined) return { status: 'no_data', sampleCount: 0 } as const
  let sum = 0
  let min = last.value
  let max = last.value
  for (const { value } of samples) {
    sum += value
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  const lastIndex = samples.length - 1
  const stride = Math.max(1, Math.ceil(lastIndex / (MAX_TREND_POINTS - 1)))
  const trend = samples.filter((_sample, index) => index % stride === 0 || index === lastIndex)
  return {
    status: 'ok' as const, sampleCount: samples.length,
    latest: last.value, latestAt: new Date(last.at).toISOString(), min, max, average: sum / samples.length,
    trend: trend.map(({ at, value }): MonitoringPoint => [new Date(at).toISOString(), value]),
  }
}

function monitoringQuery(args: Record<string, unknown>, target: 'workspace' | 'instance') {
  const names = args.metrics ?? (target === 'workspace' ? [...defaultMetrics, 'storage'] : defaultMetrics)
  if (!Array.isArray(names) || names.length === 0 || names.length > monitoringMetrics.size) throw new Error('请选择要查询的资源指标')
  const metrics = [...new Set<unknown>(names)].map((name) => {
    if (typeof name !== 'string') throw new Error('包含不受支持的资源指标')
    const metric = monitoringMetrics.get(name)
    if (metric === undefined) throw new Error('包含不受支持的资源指标')
    const route: keyof typeof resourceMonitoringRoutes = 'workspaceStorage' in metric ? 'storage' : target
    if (target === 'instance' && route === 'storage') throw new Error('存储用量仅支持按工作空间查询')
    return { name, metric, route }
  })
  const minutes = args.rangeMinutes ?? defaultRangeMinutes
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > maxRangeMinutes) {
    throw new Error('监控时间范围必须是 1 分钟至 7 天')
  }
  return { metrics, minutes }
}

async function queryMonitoring(
  scope: MonitoringScope, { metrics, minutes }: ReturnType<typeof monitoringQuery>, session: PlatformSession, request: GatewayCall,
): Promise<MonitoringReport> {
  session.signal.throwIfAborted()
  const endTime = Date.now()
  const end = new Date(endTime).toISOString()
  const start = new Date(endTime - minutes * 60_000).toISOString()
  const step = `${Math.max(15, Math.ceil(minutes * 60 / 96))}s`
  const params: Record<string, string | undefined> = { ...scope }
  const readings = await Promise.all(metrics.map(async ({ name, metric, route }): Promise<MonitoringReading> => {
    const path = resourceMonitoringRoutes[route].replace(/\{(\w+)\}/gu, (_match, field: string) => segment(params[field])) + metric.id
    const operation = { method: 'GET', path, query: { start, end, step, aggregate: metric.aggregate } }
    assertBusinessOperation(operation, session.identity)
    const metadata = { name, unit: metric.unit, aggregation: metric.aggregate }
    try {
      const response = await request(session, operation)
      return { ...metadata, ...summarize(response.data) }
    } catch (error) {
      session.signal.throwIfAborted()
      return { ...metadata, status: 'unavailable', ...(error instanceof GatewayError ? { httpStatus: error.status } : {}) }
    }
  }))
  return { scope, window: { start, end, step, minutes }, metrics: readings }
}

/**
 * Requery a conversation card's fixed scope without modifying the user's confirmed tool scope.
 * @param args - RPC payload containing the original scope, the metric and the selected time window.
 * @param session - active owner session, whose tenant governs the lookup.
 * @param request - authenticated APIServer transport.
 * @returns A fresh report for that scope.
 */
export function refreshResourceMonitoring(
  args: Record<string, unknown>, session: PlatformSession, request: GatewayCall,
): Promise<MonitoringReport> {
  const { scope } = args
  if (!isObject(scope)) throw new Error('监控目标无效')
  const { tenant, cluster, workspace, instance } = scope
  if (!isBusinessTenant(tenant) || !isBusinessTenant(cluster) || !isBusinessTenant(workspace)
    || (instance !== undefined && !isBusinessTenant(instance))) throw new Error('监控目标无效')
  if (tenant !== session.identity.tenant?.id) throw new Error('请切换到此监控卡片所属的租户')
  return queryMonitoring({ tenant, cluster, workspace, instance },
    monitoringQuery(args, instance === undefined ? 'workspace' : 'instance'), session, request)
}

/**
 * Query a bounded set of Cloud metrics, keeping the selected IAM tenant and business scope.
 * @param args - validated or model-supplied monitoring arguments.
 * @param context - authenticated transport and the same scope/question mechanisms used by business calls.
 * @returns The scoped query window and one summary or explicit status per metric.
 */
export async function readResourceMonitoring(args: Record<string, unknown>, context: MonitoringContext): Promise<MonitoringReport> {
  const { session, agent, resolveScope, collect, request } = context
  const target = args.scope ?? (args.instance === undefined ? 'workspace' : 'instance')
  if (target !== 'workspace' && target !== 'instance') throw new Error('监控范围必须是工作空间或实例')
  if (target === 'workspace' && args.instance !== undefined) throw new Error('查询实例时请选择实例监控范围')
  const query = monitoringQuery(args, target)

  const scoped = await resolveScope({ method: 'GET', path: workspaceOverviewRoute }, {
    pathParams: { cluster: args.cluster, workspace: args.workspace },
  }, session, agent, collect)
  const { tenant, cluster, workspace } = scoped.pathParams ?? {}
  if (!isBusinessTenant(tenant) || !isBusinessTenant(cluster) || !isBusinessTenant(workspace)) {
    throw new Error('请选择有效的租户、集群和工作空间')
  }
  let instance: string | undefined
  if (target === 'instance') {
    let id = args.instance
    if (id === undefined) {
      const path = workspaceInstancesRoute.replace('{tenant}', segment(tenant)).replace('{cluster}', segment(cluster))
        .replace('{workspace}', segment(workspace))
      const operation = { method: 'GET', path, query: { page: 1, size: 50 } }
      assertBusinessOperation(operation, session.identity)
      const { data } = await request(session, operation, { limit: 4_000_000 })
      const choices = new Map<string, string>()
      if (isObject(data) && Array.isArray(data.items)) {
        for (const item of data.items) {
          if (isObject(item) && isBusinessTenant(item.id)) {
            choices.set(typeof item.name === 'string' ? item.name + '（' + item.id + '）' : item.id, item.id)
          }
        }
      }
      if (!choices.size) throw new Error('当前工作空间没有可监控的实例')
      if (choices.size === 1 && isObject(data) && !data.continue && !data.hasMore && !data.next
        && Array.isArray(data.items) && data.items.length === 1 && (data.total === undefined || Number(data.total) === 1)) {
        id = [...choices.values()][0]
      } else {
        const answer = await collect([{ id: 'instance', question: '选择要监控的实例',
          options: [...choices.keys()].map(label => ({ label })) }])
        id = choices.get(answer.instance ?? '')
      }
    }
    if (!isBusinessTenant(id)) throw new Error('请输入有效的实例 ID')
    instance = id
  }
  return queryMonitoring({ tenant, cluster, workspace, instance }, query, session, request)
}
