/**
 * OpenAPI catalogue for the Rune gateway: indexing, request preparation, and
 * the per-session route cache.
 *
 * A catalogue is built from the gateway's published document, filtered to the
 * Console business surface, and validated against the operation schemas before
 * a call leaves the process.
 */

import { createHash } from 'node:crypto'
import Ajv2020 from 'ajv/dist/2020.js'
import { billingSupplement, components } from './sources.ts'
import { gatewayPath, isObject, segment, type GatewayCall, type GatewaySession } from './transport.ts'
import { isBusinessOperation } from './business-routes.ts'

const methods = ['get', 'head', 'options', 'post', 'put', 'patch', 'delete']
const ajv = new Ajv2020({ strict: false, validateFormats: false, addUsedSchema: false })

/** One OpenAPI document as far as this catalogue reads it. */
export type OpenApiDocument = Record<string, unknown>

/** One indexed operation. */
export interface CatalogRoute {
  /** Upper-case HTTP method. */
  readonly method: string
  /** Mounted path template, as the gateway serves it. */
  readonly path: string
  /** Path template as published by the source document. */
  readonly template: string
  /** Service segment used by the capability table. */
  readonly service: string
  /** Which document this route came from. */
  readonly source: string
  /** Published operation ID, when the document declares one. */
  readonly operationId?: string | undefined
  /** Published summary, or an empty string. */
  readonly summary: string
  /** Document this route was indexed from; reference resolution needs it. */
  readonly document: OpenApiDocument
  /** Operation object of this route. */
  readonly operation: Record<string, unknown>
  /** Path-item level parameters. */
  readonly pathParameters: readonly unknown[]
  /** Why this route cannot be called, when the transport cannot carry it. */
  unsupported?: string | undefined
}

/** One OpenAPI parameter object after reference resolution. */
export interface OpenApiParameter {
  /** Where the parameter travels: `path`, `query`, `header`, or `cookie`. */
  readonly in?: string | undefined
  /** Parameter name as published. */
  readonly name?: string | undefined
  /** Whether the operation refuses to run without it. */
  readonly required?: boolean | undefined
  /** Human-readable description. */
  readonly description?: string | undefined
  /** Value schema; `undefined` accepts anything. */
  readonly schema?: unknown
}

/** How one document is indexed. */
export interface IndexOptions {
  /** Source label recorded on every route; defaults to `gateway`. */
  readonly source?: string | undefined
  /** Prefix mounted in front of every published path. */
  readonly prefix?: string | undefined
  /** Service label; defaults to the second path segment. */
  readonly service?: string | undefined
  /** Only index paths that start with this prefix. */
  readonly onlyPrefix?: string | undefined
}

/** One route as the model and the settings page see it. */
export interface PublicRoute {
  /** Upper-case HTTP method. */
  readonly method: string
  /** Mounted path template. */
  readonly path: string
  /** Published operation ID, when the document declares one. */
  readonly operationId?: string | undefined
  /** Service segment. */
  readonly service: string
  /** Published summary. */
  readonly summary: string
  /** Source document label. */
  readonly source: string
  /** Why the route cannot be called, when it cannot. */
  readonly unavailable?: string | undefined
  /** Resolved parameters; present in detail mode only. */
  readonly parameters?: readonly OpenApiParameter[] | undefined
  /** Resolved request body definition; present in detail mode only. */
  readonly requestBody?: unknown
  /** Declared response status codes; present in detail mode only. */
  readonly responseStatuses?: readonly string[] | undefined
  /** Every referenced schema, keyed by `$ref`; present in detail mode only. */
  readonly references?: Record<string, unknown> | undefined
}

/** Caller-supplied values for one operation. */
export interface OperationInput {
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
}

/** One validated request, ready for the transport. */
export interface PreparedRequest {
  /** Upper-case HTTP method. */
  readonly method: string
  /** Concrete path with every placeholder substituted. */
  readonly path: string
  /** Query parameters, unchanged. */
  readonly query: Record<string, unknown>
  /** Request body, or `undefined` for a read. */
  readonly body?: unknown
  /** Request body content type. */
  readonly mediaType: string
  /** Validated request headers. */
  readonly headers: Record<string, string>
}

/** How a route is addressed in a catalogue. */
export interface RouteSelector {
  /** Operation ID, alone or combined with the other fields. */
  readonly operationId?: string | undefined
  /** Upper-case HTTP method. */
  readonly method?: string | undefined
  /** Exact path template, braces included. */
  readonly path?: string | undefined
}

/** One row of the capability table. */
export interface CoverageRow {
  /** Service segment. */
  readonly service: string
  /** Published operations in the catalogue. */
  readonly operations: number
  /** Operations the transport can actually carry. */
  readonly executable: number
  /** Which documents contributed routes. */
  readonly sources: readonly string[]
  /** Set when this group is served through another service's routes. */
  readonly via?: string | undefined
  /** Human-readable note for a group served through another service. */
  readonly scope?: string | undefined
}

/** How the Billing routes were obtained. */
export interface BillingStatus {
  /** Configured document path, when one is configured. */
  readonly path: string | null
  /** Source label of the routes in use. */
  readonly source: string | null
  /** Why the configured document could not be used, when it could not. */
  readonly error: string | null
}

/** Deployment facts the catalogue needs. */
export interface CatalogConfig {
  /** How long an indexed document stays valid, in milliseconds. */
  readonly catalogTtlMs: number
  /** Optional path of a separate Billing OpenAPI document. */
  readonly billingOpenApiPath?: string | undefined
}

/** One catalogue read, with the Billing status attached. */
export interface Catalog {
  /**
   * Read the routes this session may call.
   * @param session - authenticated caller; the cache keys on `identity`.
   * @param options - `force` bypasses the per-session cache.
   * @returns every allowed route, keyed by `METHOD path`.
   */
  (session: GatewaySession, options?: { readonly force?: boolean | undefined }): Promise<Map<string, CatalogRoute>>
  /**
   * How the Billing routes were obtained.
   * @returns the configured path, the source in use, and the last failure.
   */
  billing(): BillingStatus
}

/**
 * Whether a method may change platform state.
 * @param method - upper-case HTTP method.
 * @returns true for every method outside `GET`, `HEAD`, and `OPTIONS`.
 */
export function isWrite(method: string): boolean {
  return !['GET', 'HEAD', 'OPTIONS'].includes(method)
}

/**
 * Resolve one local JSON pointer.
 * @param document - document the reference belongs to.
 * @param ref - reference string; only `#/...` pointers are supported.
 * @returns the referenced value.
 * @throws When the reference is not local or does not resolve.
 */
export function resolveRef(document: OpenApiDocument, ref: unknown): unknown {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) throw new Error('只支持 OpenAPI 文档内的引用')
  let value: unknown = document
  for (const part of ref.slice(2).split('/')) {
    const key = decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~')
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) throw new Error(`OpenAPI 引用缺失 ${ref}`)
    value = (value as Record<string, unknown>)[key]
  }
  return value
}

/**
 * Follow a chain of local references to the value it names.
 * @param document - document the references belong to.
 * @param value - value that may be a reference.
 * @returns the resolved value, or `value` itself when it is not a reference.
 * @throws When the chain forms a cycle or does not resolve.
 */
export function dereference(document: OpenApiDocument, value: unknown): unknown {
  const seen = new Set<unknown>()
  let current = value
  while (isObject(current) && current.$ref !== undefined) {
    if (seen.has(current.$ref)) throw new Error('OpenAPI 对象引用形成循环')
    seen.add(current.$ref)
    current = resolveRef(document, current.$ref)
  }
  return current
}

/**
 * Index one OpenAPI document into the Console business routes it publishes.
 * @param document - parsed OpenAPI 3 document.
 * @param options - source label, mount prefix, service label, and path filter.
 * @returns the allowed routes, keyed by `METHOD path`.
 * @throws When the value is not an OpenAPI 3 document.
 */
export function indexOpenApi(document: unknown, options: IndexOptions = {}): Map<string, CatalogRoute> {
  const { source = 'gateway', prefix = '', service, onlyPrefix } = options
  if (!isObject(document) || typeof document.openapi !== 'string' || !document.openapi.startsWith('3.') || !isObject(document.paths)) {
    throw new Error('APIServer 未返回 OpenAPI 3 接口目录')
  }
  const routes = new Map<string, CatalogRoute>()
  for (const [path, item] of Object.entries(document.paths)) {
    const resolved = dereference(document, item)
    if (!isObject(resolved) || (onlyPrefix && !path.startsWith(onlyPrefix))) continue
    const mounted = prefix + path
    if (!/^\/(api\/|healthz$|version$)/.test(mounted) || /[?#\\]/.test(mounted)) continue
    for (const verb of methods) {
      const operation = resolved[verb]
      if (!isObject(operation)) continue
      const method = verb.toUpperCase()
      if (!isBusinessOperation({ method, path: mounted }, { template: true })) continue
      const entry: CatalogRoute = {
        method,
        path: mounted,
        template: path,
        service: service ?? mounted.split('/')[2] ?? 'apiserver',
        source,
        ...(typeof operation.operationId === 'string' ? { operationId: operation.operationId } : {}),
        summary: typeof operation.summary === 'string' ? operation.summary : '',
        document,
        operation,
        pathParameters: Array.isArray(resolved.parameters) ? resolved.parameters : [],
      }
      if (/\/(?:proxy(?:\/|$)|[^/]+:exec(?:\/|$)|exec$|attach$|portforward$)|\{[^}]*\.\.\.\}/i.test(path) && source === 'gateway') {
        entry.unsupported = '流式连接或通用代理需要组件专用适配'
      }
      routes.set(`${method} ${mounted}`, entry)
    }
  }
  return routes
}

/**
 * Every parameter one route declares, with path-item and operation levels merged.
 * @param route - indexed route.
 * @returns the parameters, deduplicated by location and name.
 */
export function parametersOf(route: CatalogRoute): OpenApiParameter[] {
  const entries = new Map<string, OpenApiParameter>()
  const declared = Array.isArray(route.operation.parameters) ? route.operation.parameters : []
  for (const raw of [...route.pathParameters, ...declared]) {
    const parameter = dereference(route.document, raw)
    if (!isObject(parameter) || typeof parameter.in !== 'string' || typeof parameter.name !== 'string') continue
    entries.set(`${parameter.in}:${parameter.name}`, parameter as OpenApiParameter)
  }
  return [...entries.values()]
}

/**
 * Project one route for the model and the settings page.
 * @param route - indexed route.
 * @param detail - whether to include parameters, request body, and referenced schemas.
 * @returns the projected route.
 */
export function publicRoute(route: CatalogRoute, detail = false): PublicRoute {
  const result: PublicRoute = {
    method: route.method,
    path: route.path,
    ...(route.operationId === undefined ? {} : { operationId: route.operationId }),
    service: route.service,
    summary: route.summary,
    source: route.source,
    ...(route.unsupported === undefined ? {} : { unavailable: route.unsupported }),
  }
  if (!detail) return result
  const parameters = parametersOf(route)
  const requestBody = dereference(route.document, route.operation.requestBody)
  const responses = isObject(route.operation.responses) ? route.operation.responses : {}
  const references: Record<string, unknown> = {}
  collectRefs({ parameters, requestBody }, route.document, references)
  return { ...result, parameters, requestBody, responseStatuses: Object.keys(responses), references }
}

/**
 * Collect every local reference reachable from a value.
 * @param value - value to walk.
 * @param document - document the references belong to.
 * @param refs - accumulator keyed by reference string.
 */
function collectRefs(value: unknown, document: OpenApiDocument, refs: Record<string, unknown>): void {
  if (value === null || typeof value !== 'object') return
  const record = value as Record<string, unknown>
  const ref = record.$ref
  if (typeof ref === 'string' && !Object.hasOwn(refs, ref)) {
    const target = resolveRef(document, ref)
    refs[ref] = target
    collectRefs(target, document, refs)
  }
  for (const child of Object.values(record)) collectRefs(child, document, refs)
}

/**
 * Sort object keys so a contract hash does not depend on key order.
 * @param value - value to normalize.
 * @returns a structurally equal value with sorted object keys.
 */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (!isObject(value)) return value
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])]))
}

/**
 * Hash the contract of one route, so a plan can detect a change before it submits.
 * @param route - indexed route.
 * @returns the SHA-256 of the method, path, parameters, request body, and responses.
 */
export function contractHash(route: CatalogRoute): string {
  const requestBody = dereference(route.document, route.operation.requestBody)
  const responses = isObject(route.operation.responses) ? route.operation.responses : {}
  const contract = {
    method: route.method,
    path: route.path,
    source: route.source,
    operationId: route.operationId,
    parameters: parametersOf(route),
    requestBody,
    responseStatuses: Object.keys(responses).sort(),
  }
  const references: Record<string, unknown> = {}
  collectRefs(contract, route.document, references)
  // Preserve all schema keys, including business properties named description/title.
  return createHash('sha256').update(JSON.stringify(sorted({ contract, references }))).digest('hex')
}

/**
 * Validate one value against one schema of a route.
 * @param value - caller-supplied value.
 * @param schema - schema as published; `undefined` accepts anything.
 * @param document - document the schema's references belong to.
 * @param label - what is being validated, used in the refusal message.
 * @throws When the schema cannot compile or the value does not match.
 */
function assertSchema(value: unknown, schema: unknown, document: OpenApiDocument, label: string): void {
  if (schema === undefined) return
  const refs: Record<string, unknown> = {}
  collectRefs(schema, document, refs)
  const wrapper: Record<string, unknown> = { allOf: [schema] }
  for (const [ref, target] of Object.entries(refs)) {
    const parts = ref.slice(2).split('/').map(part => decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~'))
    if (parts[0] !== 'components' && parts[0] !== '$defs') throw new Error('请求 schema 包含不支持的引用位置')
    let parent: Record<string, unknown> = wrapper
    for (const part of parts.slice(0, -1)) {
      if (!Object.hasOwn(parent, part)) {
        Object.defineProperty(parent, part, { value: Object.create(null) as Record<string, unknown>, enumerable: true })
      }
      parent = parent[part] as Record<string, unknown>
    }
    const leaf = parts.at(-1)
    if (leaf !== undefined) Object.defineProperty(parent, leaf, { value: target, enumerable: true })
  }
  let validate
  try {
    validate = ajv.compile(wrapper)
  } catch {
    throw new Error(`${label} 的 OpenAPI schema 无法校验`)
  } finally {
    ajv.removeSchema(wrapper)
  }
  if (!validate(value)) {
    const issue = validate.errors?.[0]
    const missing = issue?.params?.missingProperty
    const detail = issue === undefined ? '' : `${issue.instancePath} ${issue.message ?? ''}${missing ? ` (${String(missing)})` : ''}`
    throw new Error(`${label}${detail}`)
  }
}

/**
 * Validate caller values against one route and build the request.
 * @param route - indexed route.
 * @param input - path parameters, query, body, and the two guarded headers.
 * @returns the validated request.
 * @throws When the route is unsupported, a required value is missing, or a value does not match the schema.
 */
export function prepareRequest(route: CatalogRoute, input: OperationInput = {}): PreparedRequest {
  if (route.unsupported) throw new Error(route.unsupported)
  const pathParams = input.pathParams ?? {}
  const inputQuery = input.query ?? {}
  for (const [label, value] of Object.entries({ pathParams, query: inputQuery })) {
    if (!isObject(value)) throw new Error(`${label} 必须是对象`)
  }
  const query = { ...inputQuery }
  const headers: Record<string, string> = {}
  for (const parameter of parametersOf(route)) {
    const key = parameter.name ?? ''
    const header = key.toLowerCase()
    const source = parameter.in === 'path' ? pathParams : parameter.in === 'query' ? query : undefined
    let value = source !== undefined
      ? (Object.hasOwn(source, key) ? source[key] : undefined)
      : parameter.in === 'header' && header === 'if-match' ? input.ifMatch
        : parameter.in === 'header' && header === 'idempotency-key' ? input.idempotencyKey
          : undefined
    // Rune's pagination travels as URL text even when the caller supplies a number.
    if (parameter.in === 'query' && ['page', 'size', 'limit'].includes(key) && typeof value === 'number'
      && Number.isSafeInteger(value)) {
      const schema = dereference(route.document, parameter.schema)
      if (isObject(schema) && schema.type === 'string') {
        value = String(value)
        query[key] = value
      }
    }
    if (value === undefined && parameter.required) throw new Error(`缺少 ${parameter.in ?? ''} 参数 ${key}`)
    if (value !== undefined) assertSchema(value, parameter.schema, route.document, key)
  }
  for (const [key, value] of Object.entries({ 'if-match': input.ifMatch, 'idempotency-key': input.idempotencyKey })) {
    if (value !== undefined) {
      if (typeof value !== 'string' || !value || value.length > 512 || /[\r\n]/.test(value)) throw new Error(`无效请求头 ${key}`)
      headers[key] = value
    }
  }
  const used = new Set<string>()
  const path = route.path.replace(/\{([^{}]+)\}/g, (_, name: string) => {
    if (!Object.hasOwn(pathParams, name)) throw new Error(`缺少路径参数 ${name}`)
    used.add(name)
    return segment(pathParams[name])
  })
  if (Object.keys(pathParams).some(key => !used.has(key))) throw new Error('包含接口未使用的路径参数')
  gatewayPath(path)
  const body = input.body
  const definition = dereference(route.document, route.operation.requestBody)
  if (body === undefined && isObject(definition) && definition.required) throw new Error('缺少请求体')
  const mediaType = requestMediaType(definition, input.mediaType)
  if (body !== undefined) {
    if (!isWrite(route.method)) throw new Error('查询操作不能携带请求体')
    const content = isObject(definition) && isObject(definition.content) ? definition.content : undefined
    const media = content !== undefined && isObject(content[mediaType]) ? content[mediaType] : undefined
    assertSchema(body, media?.schema, route.document, '请求体')
  }
  return {
    method: route.method,
    path,
    query,
    ...(body === undefined ? {} : { body }),
    mediaType,
    headers,
  }
}

/**
 * Pick the JSON content type one request body is sent as.
 * @param definition - resolved request body definition, or `undefined`.
 * @param requested - content type the caller asked for.
 * @returns the content type to send.
 * @throws When the operation accepts no JSON body, or the caller asked for something else.
 */
export function requestMediaType(definition: unknown, requested?: string | undefined): string {
  const content = isObject(definition) && isObject(definition.content) ? definition.content : undefined
  const jsonMediaTypes = Object.keys(content ?? {}).filter(key => /^application\/(?:[a-z0-9.+-]+\+)?json$/i.test(key))
  if (content !== undefined && Object.keys(content).length && !jsonMediaTypes.length) throw new Error('该接口需要专用文件、表单或流式传输适配')
  const mediaType = requested ?? (jsonMediaTypes.includes('application/json') ? 'application/json' : jsonMediaTypes[0] ?? 'application/json')
  if (!/^application\/(?:[a-z0-9.+-]+\+)?json$/i.test(mediaType) || (jsonMediaTypes.length && !jsonMediaTypes.includes(mediaType))) {
    throw new Error('请求体类型不符合 OpenAPI 契约')
  }
  return mediaType
}

/**
 * Find the one route a selector addresses.
 * @param routes - indexed routes.
 * @param selector - operation ID, method, and path in any combination.
 * @returns the single matching route.
 * @throws When nothing matches or the selector is ambiguous.
 */
export function findRoute(routes: Map<string, CatalogRoute>, selector: RouteSelector): CatalogRoute {
  const { operationId, method, path } = selector
  const matches = [...routes.values()].filter(route =>
    (operationId === undefined || route.operationId === operationId) &&
    (method === undefined || route.method === method) &&
    (path === undefined || route.path === path))
  const match = matches[0]
  if (matches.length !== 1 || match === undefined) throw new Error(matches.length
    ? '匹配多个接口，请指定完整 method 和目录中的路径模板'
    : '当前目录中没有该接口，刷新目录并核对服务覆盖情况')
  return match
}

/**
 * Summarize a catalogue per capability group.
 * @param routes - indexed routes.
 * @returns one row per declared capability, plus any service the catalogue publishes beyond it.
 */
export function coverage(routes: Map<string, CatalogRoute>): CoverageRow[] {
  const summary = new Map<string, { service: string; operations: number; executable: number; sources: Set<string> }>()
  for (const service of components) summary.set(service, { service, operations: 0, executable: 0, sources: new Set() })
  for (const route of routes.values()) {
    let entry = summary.get(route.service)
    if (entry === undefined) {
      entry = { service: route.service, operations: 0, executable: 0, sources: new Set() }
      summary.set(route.service, entry)
    }
    entry.operations += 1
    if (!route.unsupported) entry.executable += 1
    entry.sources.add(route.source)
  }
  return [...summary.values()].map(entry => ({
    service: entry.service,
    operations: entry.operations,
    executable: entry.executable,
    sources: [...entry.sources],
    ...(entry.service === 'installer' && entry.operations === 0 ? { via: 'apps', scope: 'Apps 实例安装与运维' } : {}),
  }))
}

/**
 * Build the per-session catalogue reader.
 *
 * Billing may live in a separate document, or not be published at all. A
 * gateway that fronts a single-page application answers an unknown path with
 * 200 and HTML, so the Billing document is loaded on its own and a failure
 * falls back to the built-in business supplement instead of taking the whole
 * catalogue down.
 * @param config - cache lifetime and the optional Billing document path.
 * @param request - gateway call used to read the documents.
 * @returns the catalogue reader.
 */
export function createCatalog(config: CatalogConfig, request: GatewayCall): Catalog {
  const sessions = new WeakMap<object, Map<string, { until: number; routes: Map<string, CatalogRoute> }>>()
  /** How the Billing routes were obtained, for the settings page. */
  const billing: { path: string | null; source: string | null; error: string | null } = {
    path: config.billingOpenApiPath ?? null,
    source: null,
    error: null,
  }

  async function load(
    cache: Map<string, { until: number; routes: Map<string, CatalogRoute> }>,
    key: string,
    loader: () => Promise<Map<string, CatalogRoute>>,
    force: boolean,
  ): Promise<Map<string, CatalogRoute>> {
    const previous = cache.get(key)
    if (!force && previous !== undefined && previous.until > Date.now()) return previous.routes
    const routes = await loader()
    cache.set(key, { until: Date.now() + config.catalogTtlMs, routes })
    return routes
  }

  /**
   * Billing routes. A separate document is optional: when it is missing, not
   * published, or answers with something that is not OpenAPI, the built-in
   * business supplement keeps the rest of the catalogue usable.
   */
  async function billingRoutes(
    session: GatewaySession,
    cache: Map<string, { until: number; routes: Map<string, CatalogRoute> }>,
    force: boolean,
  ): Promise<Map<string, CatalogRoute>> {
    const billingPath = config.billingOpenApiPath
    if (billingPath) {
      try {
        const routes = await load(cache, 'billing', async () => {
          const response = await request(session, { path: billingPath }, { limit: 8_000_000 })
          const data = isObject(response.data) ? response.data : undefined
          const paths = data !== undefined && isObject(data.paths) ? data.paths : {}
          const sourcePrefix = Object.keys(paths).some(path => path.startsWith('/api/billing/')) ? '' : '/api/billing'
          const document = sourcePrefix && Object.keys(paths).some(path => path.startsWith('/v1/'))
            ? {
              ...data,
              paths: Object.fromEntries(Object.entries(paths)
                .filter(([path]) => path.startsWith('/v1/'))
                .map(([path, item]) => [path.slice(3), item])),
            }
            : data
          return indexOpenApi(document, {
            source: 'billing-openapi',
            service: 'billing',
            prefix: sourcePrefix,
            onlyPrefix: sourcePrefix ? undefined : '/api/billing/',
          })
        }, force)
        if (routes.size) {
          billing.source = 'billing-openapi'
          billing.error = null
          return routes
        }
        billing.error = 'Billing 目录未发布已允许的接口'
      } catch (error) {
        billing.error = error instanceof Error ? error.message : String(error)
      }
    }
    billing.source = 'billing-supplement'
    return indexOpenApi(billingSupplement, { source: 'billing-supplement', service: 'billing' })
  }

  const catalog = (async (session: GatewaySession, { force = false }: { readonly force?: boolean | undefined } = {}) => {
    // WeakMap keys must be objects; a session without `identity` still works,
    // but a missing session must fail with a readable message.
    const key: unknown = session?.identity ?? session
    if (!isObject(key)) throw new Error('平台会话缺少登录身份，请重新登录后重试')
    let cache = sessions.get(key)
    if (cache === undefined) {
      cache = new Map()
      sessions.set(key, cache)
    }
    const routes = new Map(await load(cache, 'gateway', async () => {
      const response = await request(session, { path: '/openapi/openapi.json' }, { limit: 20_000_000 })
      return indexOpenApi(response.data)
    }, force))
    if (![...routes.values()].some(route => route.service === 'billing')) {
      const supplement = await billingRoutes(session, cache, force)
      for (const [routeKey, route] of supplement) routes.set(routeKey, route)
    } else {
      billing.source = 'gateway'
      billing.error = null
    }
    return routes
  }) as Catalog
  catalog.billing = () => ({ ...billing })
  return catalog
}
