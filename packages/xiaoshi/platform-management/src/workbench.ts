/** Fixed read-only destinations for the desktop workbench. */
import type { Context } from '@deepseek-ai/cordis'
import type { PeerScope } from '@deepseek-ai/dsh-client-connection'
import {
  assertBusinessOperation, isBusinessTenant, isObject, segment, workspaceInstancesRoute, type GatewayCall,
} from '@xiaoshiai/dsh-gateway'
import { wrapSession } from './session.ts'
import { taskStore } from './tasks.ts'
import { resourceReport } from './reports.ts'

const routes = {
  'resource.instances': workspaceInstancesRoute,
  'resource.events': workspaceInstancesRoute,
  'resource.jobs': '/api/batch/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/jobs',
  'resource.flavors': '/api/cloud/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/flavors',
  'resource.datasets': '/api/moha/organizations/{tenant}/datasets',
}
type Endpoint = keyof typeof routes | 'resource.scope' | 'task.recent'

/**
 * Resolve reads against the current desktop owner without changing the active conversation scope.
 * @param ctx - Host services.
 * @param url - Configured gateway.
 * @param request - Authenticated transport.
 * @param endpoint - Registered read operation.
 * @param payload - Expected identity and selection.
 * @param signal - Connection cancellation.
 * @param peer - Calling peer.
 * @returns A bounded summary for the selected resource or current tenant.
 */
export async function readWorkbench(
  ctx: Context, url: string, request: GatewayCall, endpoint: Endpoint, payload: unknown,
  signal: AbortSignal | undefined, peer: PeerScope | undefined,
) {
  const auth = ctx.get('xiaoshiAuth')
  const current = auth?.currentSession()
  if (auth?.surface !== 'desktop' || peer?.principal.kind !== 'owner' || !current?.token || current.signal.aborted
    || !isBusinessTenant(current.tenant?.id) || !isObject(payload) || payload.tenantId !== current.tenant.id
    || payload.owner !== current.user.name || payload.origin !== new URL(url).origin) {
    throw new Error('请核对平台、账号和当前租户')
  }
  const session = wrapSession(current, signal)
  if (endpoint === 'task.recent') {
    const receipts = await taskStore(ctx, session, url, request).recent()
    session.signal.throwIfAborted()
    return receipts
  }
  const params: Record<string, string> = { tenant: current.tenant.id }
  if (endpoint !== 'resource.datasets') {
    const clusters = await auth.scopeOptions(current, undefined, session.signal)
    const preferred = payload.cluster ?? auth.scopeLocation(current)?.cluster
    const cluster = clusters.find(item => item.id === preferred)?.id ?? (clusters.length === 1 ? clusters[0]?.id : undefined)
    if (payload.cluster !== undefined && cluster !== payload.cluster) throw new Error('集群不可用')
    const workspaces = cluster ? await auth.scopeOptions(current, cluster, session.signal) : []
    const saved = cluster ? auth.scopeWorkspace(current, cluster) : undefined
    const workspace = workspaces.find(item => item.id === (payload.workspace ?? saved))?.id
      ?? (workspaces.length === 1 ? workspaces[0]?.id : undefined)
    session.signal.throwIfAborted()
    if (payload.workspace !== undefined && workspace !== payload.workspace) throw new Error('工作空间不可用')
    if (endpoint === 'resource.scope') return { clusters, cluster, workspaces, workspace }
    if (!cluster || cluster !== payload.cluster || !workspace || workspace !== payload.workspace) throw new Error('请核对工作空间')
    Object.assign(params, { cluster, workspace })
  }
  const page = payload.page
  if (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error('页码无效')
  const events = endpoint === 'resource.events'
  const route = routes[endpoint]
  let path: string = route
  for (const [key, value] of Object.entries(params)) path = path.replace('{' + key + '}', segment(value))
  if (events) {
    if (!isBusinessTenant(payload.instance)) throw new Error('实例无效')
    path += '/' + segment(payload.instance) + '/events'
  }
  const query = { page, size: 20, ...(events ? { sort: '-lastTimestamp' } : {}) }
  const operation = { method: 'GET', path, query }
  assertBusinessOperation(operation, current)
  const { data } = await request(session, operation)
  session.signal.throwIfAborted()
  if (!isObject(data) || !(data.items === null || Array.isArray(data.items))) throw new Error('资源列表不可用')
  const pageData = { ...data, items: data.items ?? [] }
  if (events) {
    const items = pageData.items.filter(isObject).slice(0, 20).map((event) => {
      const time = event.lastTimestamp ?? event.eventTime ?? (isObject(event.metadata) ? event.metadata.creationTimestamp : '')
      return {
        at: typeof time === 'string' ? time.slice(0, 40) : '',
        reason: typeof event.reason === 'string' ? event.reason.slice(0, 100) : '',
        warning: event.type === 'Warning',
        count: typeof event.count === 'number' ? event.count : 1,
        object: isObject(event.involvedObject) && typeof event.involvedObject.name === 'string'
          ? event.involvedObject.name.slice(0, 160) : '',
      }
    })
    return { items, more: Number(data.total) > page * query.size || Boolean(data.hasMore || data.next) }
  }
  const report = resourceReport(session, url, route, params, pageData, query)
  if (!report) throw new Error('资源列表格式无效')
  return report
}
