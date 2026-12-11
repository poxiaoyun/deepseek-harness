/** The Rune console operations this plugin may call, and the scope each one carries. */

import { gatewayPath, type GatewaySession } from './transport.ts'

const apps = '/api/apps'
const cloud = '/api/cloud/tenants/{tenant}'
const workspace = '/clusters/{cluster}/workspaces'
const cloudWorkspace = cloud + workspace + '/{workspace}'
const instances = apps + '/tenants/{tenant}' + workspace + '/{workspace}/instances'
const alerts = '/api/alerting/tenants/{tenant}' + workspace + '/{workspace}/instances/{instance}/alertrules'
const jobs = '/api/batch/tenants/{tenant}' + workspace + '/{workspace}/jobs'
const moha = '/api/moha/organizations/{mohaOrganization}/{repositoryType}'
const account = '/api/airouter/v2/tenants/{tenant}/me'
const billing = '/api/billing/organizations/{tenant}'

/** The workspace instance collection route, shared with the workflow and read projections. */
export const workspaceInstancesRoute = instances

/** Cloud's workspace dashboard scope, also used to resolve monitoring queries. */
export const workspaceOverviewRoute = cloudWorkspace + '/overview'

/** The tenant-scoped Cloud routes available to the resource monitoring tool. */
export const resourceMonitoringRoutes = {
  workspace: cloudWorkspace + '/metrics/',
  instance: cloudWorkspace + '/instances/{instance}/metrics/',
  storage: cloudWorkspace + '/apis/ai.xiaoshiai.cn/v1/storagevolumes/metrics/',
}

/** Resource metric names, units and aggregation from the Cloud business API. */
export const resourceMonitoringMetrics = {
  cpu: { id: 'pod_cpu_used_percentage', unit: 'percent', aggregate: 'avg' },
  cpuCores: { id: 'pod_cpu_used_cores', unit: 'cores', aggregate: 'sum' },
  memory: { id: 'pod_memory_used_percentage', unit: 'percent', aggregate: 'avg' },
  memoryBytes: { id: 'pod_memory_used_bytes', unit: 'bytes', aggregate: 'sum' },
  accelerator: { id: 'accelerator_core_utilization_percentage', unit: 'percent', aggregate: 'avg' },
  acceleratorMemory: { id: 'accelerator_memory_utilization_percentage', unit: 'percent', aggregate: 'avg' },
  networkRx: { id: 'pod_network_receive_bytes_per_second', unit: 'bytes/s', aggregate: 'sum' },
  networkTx: { id: 'pod_network_send_bytes_per_second', unit: 'bytes/s', aggregate: 'sum' },
  storage: { id: 'storage_volume_used_bytes', unit: 'bytes', aggregate: 'sum', workspaceStorage: true },
} satisfies Record<string, { id: string; unit: string; aggregate: 'avg' | 'sum'; workspaceStorage?: true }>

const monitoringPaths = Object.values(resourceMonitoringMetrics).flatMap(metric =>
  'workspaceStorage' in metric
    ? [resourceMonitoringRoutes.storage + metric.id]
    : [resourceMonitoringRoutes.workspace + metric.id, resourceMonitoringRoutes.instance + metric.id])

/** Billing Console reads, used to build the supplement for deployments without a published catalogue. */
export const billingReadPaths = [
  '/billing-status', '/balance', '/transactions', '/transactions/{transaction}', '/summaries',
  '/usages', '/usages/{usage}', '/usages:resolve',
  '/orders', '/orders/{order}', '/orders:resolve', '/orders/{order}/refunds', '/refunds/{refund}', '/refunds:resolve',
  '/subscriptions', '/subscriptions/{subscription}', '/subscriptions:resolve',
  '/summaries:breakdown', '/summary', '/period-summaries',
  '/catalog', '/plans', '/plans/{plan}', '/plans:resolve',
  '/subscriptions/{subscription}/termination:quote',
  '/packages', '/packages/{package}', '/packages/{package}/allocations',
  '/vouchers', '/vouchers/{voucher}',
].map(path => billing + path)

// Console business endpoints only. Shared service names and OpenAPI publication
// do not grant access to a route or to additional methods on that route.
const operations = [
  ['GET', '/api/iam/current/profile', '/api/iam/current/tenants'],
  ['GET', cloud + '/clustermetadatas', cloud + '/clustermetadatas/{cluster}'],
  ['GET', cloud + workspace, cloudWorkspace, workspaceOverviewRoute,
    cloud + workspace + '/{workspace}/flavor-selector', cloud + workspace + '/{workspace}/flavors',
    cloud + workspace + '/{workspace}/quotaresources'],
  ['GET', ...monitoringPaths],
  ['GET', apps + '/applications', apps + '/applications:summary',
    apps + '/tenants/{tenant}/applications', apps + '/tenants/{tenant}/applications/{application}',
    apps + '/tenants/{tenant}/applications/{application}/versions',
    apps + '/tenants/{tenant}/applications/{application}/versions/{version}'],
  ['GET POST', instances],
  ['GET PUT PATCH DELETE', instances + '/{instance}'],
  ['PUT', instances + '/{instance}:start', instances + '/{instance}:stop', instances + '/{instance}:retry'],
  ['GET PUT', instances + '/{instance}/scale'],
  ['GET', instances + '/{instance}/events', instances + '/{instance}/resource-graph',
    apps + '/tenants/{tenant}' + workspace + '/{workspace}/overview'],
  ['GET', '/api/moha/models', '/api/moha/datasets', '/api/moha/spaces'],
  ['GET POST', moha],
  ['GET HEAD PUT DELETE', moha + '/{repository}'],
  ['GET', moha + '/{repository}/mirror'],
  ['POST', moha + '/{repository}/mirror:sync'],
  ['GET', '/api/batch/task-types', jobs + '/{job}/attempts', jobs + '/{job}/attempts/{attempt}'],
  ['GET POST', jobs],
  ['GET DELETE', jobs + '/{job}'],
  ['POST', jobs + '/{job}:cancel', jobs + '/{job}:resume'],
  ['GET POST', alerts],
  ['GET PUT DELETE', alerts + '/{rule}'],
  ['GET', alerts + '/alert-history'],
  ['GET', '/api/airouter/v1/me/profile', '/api/airouter/v1/me/usage/dashboard',
    '/api/airouter/v2/tenants/{tenant}/plans', account + '/models', account + '/account',
    account + '/subscription', account + '/quota', account + '/prices', account + '/usages',
    account + '/purchases', account + '/purchases/{purchase}'],
  ['GET', ...billingReadPaths],
  ['POST', billing + '/billing-opening', billing + '/usage-prices:quote',
    billing + '/orders', billing + '/orders:quote', billing + '/orders/{order}:pay',
    billing + '/orders/{order}:retry-payment', billing + '/orders/{order}:close',
    billing + '/subscriptions', billing + '/subscriptions/{subscription}:terminate',
    billing + '/vouchers:use', billing + '/vouchers/{voucher}:use'],
  ['PUT', billing + '/subscriptions/{subscription}:cancel', billing + '/subscriptions/{subscription}:resume'],
] as const

/** One allowed path template: its matcher and the parameter names it captures. */
interface RouteRule {
  readonly path: RegExp
  readonly fields: readonly string[]
}

const rulesByMethod = new Map<string, RouteRule[]>()
for (const [methods, ...paths] of operations) {
  for (const method of methods.split(' ')) {
    const rules = rulesByMethod.get(method) ?? []
    for (const path of paths) {
      const fields: string[] = []
      const pattern = path.split(/(\{[^{}]+\})/).map((part) => {
        if (!part.startsWith('{')) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        fields.push(part.slice(1, -1))
        return '([^/:]+)'
      }).join('')
      rules.push({ path: new RegExp(`^${pattern}$`, 'u'), fields })
    }
    rulesByMethod.set(method, rules)
  }
}

const placeholder = /^\{[a-zA-Z_][a-zA-Z0-9_.-]*\}$/
const identifier = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u
const repositoryTypes = new Set(['models', 'datasets', 'spaces'])

/** The scope roles one allowed route template names. */
export type ScopeRole = 'tenant' | 'cluster' | 'workspace' | 'mohaOrganization'

const scopeRoles: readonly string[] = ['tenant', 'cluster', 'workspace', 'mohaOrganization']

/**
 * Whether an identifier may be used as a tenant, workspace or Moha organization.
 * `system` and its `rune-system` workspace are ordinary scopes; the route
 * allowlist, not the name, keeps platform administration out of reach.
 * @param id - candidate identifier from a path parameter or a picker.
 * @returns true when the identifier is a plain business name.
 */
export function isBusinessTenant(id: unknown): id is string {
  return typeof id === 'string' && identifier.test(id)
}

/**
 * Map an allowed OpenAPI template's parameter names to their scope roles.
 * @param route - method and path template as published by the gateway.
 * @returns the scope roles the template declares, keyed by role.
 */
export function scopeParameters(route: { readonly method: string; readonly path: string }): Partial<Record<ScopeRole, string>> {
  const decoded = decodeURIComponent(route.path)
  for (const rule of rulesByMethod.get(route.method) ?? []) {
    const match = rule.path.exec(decoded)
    if (!match) continue
    const entries: [ScopeRole, string][] = []
    rule.fields.forEach((field, index) => {
      const parameter = match[index + 1]
      if (scopeRoles.includes(field) && parameter !== undefined && placeholder.test(parameter)) {
        entries.push([field as ScopeRole, parameter.slice(1, -1)])
      }
    })
    return Object.fromEntries(entries) as Partial<Record<ScopeRole, string>>
  }
  return {}
}

/** One candidate operation, either a concrete call or a published template. */
export interface OperationCandidate {
  /** Upper-case HTTP method. */
  readonly method: string
  /** Concrete path, or the template as published. */
  readonly path: string
  /** Query parameters the caller intends to send. */
  readonly query?: Record<string, unknown>
}

/** How an operation candidate is checked. */
export interface OperationCheck {
  /** Whether placeholders are accepted in place of real identifiers. */
  readonly template?: boolean
  /** The caller whose tenant bounds the concrete identifiers. */
  readonly session?: GatewaySession | undefined
}

/**
 * Whether one operation stays inside the Rune console surface of the caller's tenant.
 * @param candidate - method, path, and the query the caller intends to send.
 * @param check - template mode and the session whose tenant bounds identifiers.
 * @returns true when the operation is allowed.
 */
export function isBusinessOperation(candidate: OperationCandidate, check: OperationCheck = {}): boolean {
  const { template = false, session } = check
  const { method, path, query } = candidate
  let decoded
  try {
    decoded = decodeURIComponent(gatewayPath(path))
  } catch {
    return false
  }
  // Console and BOSS share these catalog routes. Exclude the management view.
  if (decoded.startsWith(apps + '/') && query &&
      (Object.hasOwn(query, 'pendingPublication') ||
        Object.hasOwn(query, 'view') && !['', 'catalog'].includes(String(query.view)))) return false

  return (rulesByMethod.get(method) ?? []).some((rule) => {
    const match = rule.path.exec(decoded)
    if (!match) return false
    return rule.fields.every((field, index) => {
      const value = match[index + 1]
      if (value === undefined) return false
      if (field === 'repositoryType' && repositoryTypes.has(value)) return true
      if (template) return placeholder.test(value)
      if (field === 'repositoryType') return false
      if (field === 'tenant') return isBusinessTenant(value) && value === session?.tenant?.id
      if (field === 'mohaOrganization') {
        return isBusinessTenant(value) && (value === session?.tenant?.id || value === session?.user?.name)
      }
      if (field === 'workspace') return isBusinessTenant(value)
      if (field === 'rule' && value === 'alert-history') return false
      return identifier.test(value)
    })
  })
}

/**
 * Reject an operation that leaves the caller's Rune business scope.
 * @param candidate - method, path, and the query the caller intends to send.
 * @param session - the caller whose tenant bounds identifiers.
 * @throws When the operation is not allowed.
 */
export function assertBusinessOperation(candidate: OperationCandidate, session: GatewaySession): void {
  if (!isBusinessOperation(candidate, { session })) {
    throw new Error('该操作超出当前租户的 Rune 业务权限范围')
  }
}
