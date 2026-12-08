/** Read projections: compact instance summaries and the default page size. */

import {
  isObject,
  parametersOf,
  workspaceInstancesRoute,
  type CatalogRoute,
  type GatewayResponse,
} from '@xiaoshiai/dsh-gateway'

/** Fields kept from every instance of a workspace instance list. */
const instanceFields = ['id', 'name', 'application', 'creationTimestamp']

/** Page size applied to an unbounded instance list. */
const pageSize = 25

/**
 * Whether one route is the workspace instance collection.
 * @param entry - indexed route.
 * @returns true for `GET` on the instance collection.
 */
function isInstanceList(entry: CatalogRoute): boolean {
  return entry.method === 'GET' && entry.path === workspaceInstancesRoute
}

/**
 * Keep only the named fields of one record.
 * @param item - one record.
 * @param fields - field names to keep.
 * @returns the projected record, or the value itself when it is not an object.
 */
function fieldsOf(item: unknown, fields: readonly string[]): unknown {
  return isObject(item)
    ? Object.fromEntries(fields.filter(field => Object.hasOwn(item, field)).map(field => [field, item[field]]))
    : item
}

/**
 * Project one instance onto the compact summary the console renders.
 * @param instance - one instance record.
 * @returns the summary, or the value itself when it is not an object.
 */
function instanceSummary(instance: unknown): unknown {
  if (!isObject(instance)) return instance
  const labels = isObject(instance.labels) ? instance.labels : undefined
  const category = labels?.['app.xiaoshiai.cn/category']
  const status = isObject(instance.status) ? instance.status : undefined
  const phase = status?.phase
  const base = fieldsOf(instance, instanceFields)
  return {
    ...(isObject(base) ? base : {}),
    ...(typeof category === 'string' ? { category } : {}),
    ...(typeof phase === 'string' ? { status: { phase } } : {}),
  }
}

/** One caller-supplied read input, with the optional field projection. */
export interface ReadInput {
  /** Values for the path template placeholders. */
  readonly pathParams?: Record<string, unknown> | undefined
  /** Query parameters. */
  readonly query?: Record<string, unknown> | undefined
  /** JSON request body. */
  readonly body?: unknown
  /** Request body content type. */
  readonly mediaType?: string | undefined
  /** Resource ETag for an `If-Match` header. */
  readonly ifMatch?: string | undefined
  /** Client-generated key for an `Idempotency-Key` header. */
  readonly idempotencyKey?: string | undefined
  /** Top-level fields to keep from each record of a read result. */
  readonly resultFields?: readonly string[] | undefined
}

/**
 * Apply the default page size to an unbounded instance list read.
 * @param entry - indexed route.
 * @param input - caller-supplied read input.
 * @returns the input, with the page size added when the route supports it.
 */
export function prepareRead(entry: CatalogRoute, input: ReadInput): ReadInput {
  if (!isInstanceList(entry)) return input
  const query = input.query
  if (query?.size !== undefined || query?.limit !== undefined) return input
  const count = query?.continue !== undefined ? 'limit' : 'size'
  const parameter = parametersOf(entry).find(item => item.in === 'query' && item.name === count)
  const schema = isObject(parameter?.schema) ? parameter.schema : undefined
  const type = schema?.type
  if (typeof type !== 'string' || !['string', 'integer', 'number'].includes(type)) return input
  return { ...input, query: { ...query, [count]: type === 'string' ? String(pageSize) : pageSize } }
}

/**
 * Whether one read result is projected before it is recorded.
 * @param entry - indexed route.
 * @param fields - caller-requested field projection.
 * @returns true when a projection applies.
 */
export function hasReadProjection(entry: CatalogRoute, fields?: readonly string[] | undefined): boolean {
  return Boolean(fields?.length) || isInstanceList(entry)
}

/**
 * Project one read response onto its compact form.
 * @param entry - indexed route.
 * @param response - the gateway response, already redacted.
 * @param fields - caller-requested field projection.
 * @returns the projected response.
 */
export function projectRead(entry: CatalogRoute, response: GatewayResponse, fields?: readonly string[] | undefined): GatewayResponse {
  const { data } = response
  const project = fields?.length ? (item: unknown): unknown => fieldsOf(item, fields) : instanceSummary
  const summary = isInstanceList(entry) && !fields?.length ? { summary: true } : {}
  const items: unknown[] | undefined = isObject(data) && Array.isArray(data.items) ? data.items : undefined
  if (isObject(data) && items !== undefined) {
    return { ...response, ...summary, data: { ...data, items: items.map(project) } }
  }
  if (Array.isArray(data)) return { ...response, data: data.map(project) }
  return { ...response, data: project(data) }
}
