/** IAM calls through the APIServer: sign-in, profile, tenants, and the Cloud scope lists. */

import { isBusinessTenant } from '@xiaoshiai/dsh-gateway'
import type { DesktopSession, IamTenant, IamUser, ScopeOption } from './service.ts'
import type { LoginErrorCode } from './login-page.ts'

/** Sign-in surface configuration; the bundle row and environment variables override it. */
export interface IamConfig {
  /** `auto` picks Desktop when the profile is `desktop`, Web otherwise. */
  mode: 'auto' | 'web' | 'desktop'
  /** APIServer root, which proxies IAM under `iamPrefix`. */
  apiserverUrl: string
  /** Prefix the APIServer rewrites onto IAM's `/v1` API. */
  iamPrefix: string
  /** Path of the sign-in endpoint (also the login page). */
  loginPath: string
  /** Path that ends the current session. */
  logoutPath: string
  /** Cookie carrying the opaque DSH session id. */
  cookieName: string
  /** Upper bound for one DSH session; an IAM expiry shortens it. */
  sessionTtlSeconds: number
  /** Product name shown on the login page. */
  brandTitle: string
  /** Offer username/password sign-in. */
  allowPassword: boolean
  /** Offer IAM API key sign-in. */
  allowApiKey: boolean
  /** Per-client-attempt budget for password sign-in. */
  maxAttemptsPerMinute: number
  /** Upstream call timeout. */
  requestTimeoutMs: number
}

/** Defaults; the bundle patch row and environment variables override them. */
export const DEFAULT_CONFIG: Readonly<IamConfig> = Object.freeze({
  mode: 'auto',
  apiserverUrl: 'https://rune.exp.xiaoshiai.cn',
  iamPrefix: '/api/iam',
  loginPath: '/__xiaoshi/iam/login',
  logoutPath: '/__xiaoshi/iam/logout',
  cookieName: 'xiaoshi_dsh_session',
  sessionTtlSeconds: 43200,
  brandTitle: 'Rune Harness',
  allowPassword: true,
  allowApiKey: true,
  maxAttemptsPerMinute: 10,
  requestTimeoutMs: 10000,
})

/**
 * Merge defaults, row configuration, and the deployment environment.
 * @param config - bundle row configuration.
 * @param env - deployment environment.
 * @returns the effective configuration.
 */
export function resolveConfig(config: Partial<IamConfig> = {}, env: NodeJS.ProcessEnv = process.env): IamConfig {
  const cfg: IamConfig = { ...DEFAULT_CONFIG, ...config }
  if (env.XIAOSHI_APISERVER_URL) cfg.apiserverUrl = env.XIAOSHI_APISERVER_URL
  if (env.XIAOSHI_SESSION_TTL_SECONDS) cfg.sessionTtlSeconds = Number(env.XIAOSHI_SESSION_TTL_SECONDS)
  if (!Number.isFinite(cfg.sessionTtlSeconds) || cfg.sessionTtlSeconds <= 0) cfg.sessionTtlSeconds = DEFAULT_CONFIG.sessionTtlSeconds
  cfg.apiserverUrl = String(cfg.apiserverUrl).replace(/\/+$/, '')
  cfg.iamPrefix = `/${String(cfg.iamPrefix).replace(/^\/+|\/+$/g, '')}`
  return cfg
}

/**
 * Read a JSON object out of an untyped upstream body.
 * @param value - parsed JSON value.
 * @returns the value as a property record, or undefined for a scalar or null.
 */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined
}

/**
 * Build an absolute IAM URL from the configured APIServer root.
 * @param cfg - effective configuration.
 * @param path - path below the IAM prefix.
 * @returns the absolute URL.
 */
export function iamUrl(cfg: IamConfig, path: string): string {
  return `${cfg.apiserverUrl}${cfg.iamPrefix}${path}`
}

/** One JSON request against IAM through APIServer. */
export interface IamRequestOptions {
  /** HTTP method; defaults to `GET`. */
  readonly method?: string | undefined
  /** Additional request headers. */
  readonly headers?: Record<string, string> | undefined
  /** JSON request body. */
  readonly body?: unknown
  /** Cancellation of the caller's own lifetime. */
  readonly signal?: AbortSignal | undefined
  /** Fetch implementation; defaults to the global one. */
  readonly fetchImpl?: typeof fetch | undefined
}

/** One IAM response, with the body parsed when it is JSON. */
export interface IamResponse {
  /** The raw fetch response. */
  readonly response: Response
  /** Parsed JSON body, or undefined when the body was empty or not JSON. */
  readonly json: unknown
  /** Raw response text. */
  readonly text: string
}

/**
 * Call one IAM path through the APIServer.
 * @param cfg - effective configuration.
 * @param path - path below the IAM prefix.
 * @param options - method, headers, body, cancellation, and fetch override.
 * @returns the response, its parsed body, and its raw text.
 */
export async function iamRequest(cfg: IamConfig, path: string, options: IamRequestOptions = {}): Promise<IamResponse> {
  const { method = 'GET', headers = {}, body, signal, fetchImpl = fetch } = options
  const timeout = AbortSignal.timeout(cfg.requestTimeoutMs)
  const composed = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  const requestHeaders: Record<string, string> = { accept: 'application/json', ...headers }
  if (body !== undefined) requestHeaders['content-type'] = 'application/json'
  const response = await fetchImpl(iamUrl(cfg, path), {
    method,
    headers: requestHeaders,
    signal: composed,
    redirect: 'error',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  let json: unknown
  try {
    json = text === '' ? undefined : JSON.parse(text)
  } catch {
    json = undefined
  }
  return { response, json, text }
}

/** Thrown for a sign-in failure with a stable login-page code. */
export class LoginError extends Error {
  /** Stable refusal code the login page and the settings page translate. */
  readonly code: LoginErrorCode

  /**
   * @param code - stable refusal code.
   * @param message - upstream detail, when one is safe to show.
   */
  constructor(code: LoginErrorCode, message: string = code) {
    super(message)
    this.name = 'LoginError'
    this.code = code
  }
}

/**
 * Read an IAM human-readable error message without reflecting raw HTML.
 * @param json - parsed upstream body.
 * @param fallback - message used when the body carries none.
 * @returns a bounded message.
 */
export function upstreamMessage(json: unknown, fallback: string): string {
  const record = asRecord(json)
  if (record === undefined) return fallback
  const candidate = record.message ?? record.error ?? record.reason
  return typeof candidate === 'string' && candidate.length < 300 ? candidate : fallback
}

/** One successful sign-in. */
export interface LoginResult {
  /** IAM bearer credential. */
  readonly token: string
  /** How long the credential stays valid, in seconds. */
  readonly expiresInSeconds: number
  /** IAM profile of the signed-in user. */
  readonly user: IamUser
}

/** Options of one username-and-password sign-in. */
export interface PasswordLoginOptions {
  /** IAM username. */
  readonly username?: string | undefined
  /** IAM password, sent in plaintext over the TLS channel IAM requires. */
  readonly password?: string | undefined
  /** Caller-owned cancellation. */
  readonly signal?: AbortSignal | undefined
  /** Fetch implementation, for tests. */
  readonly fetchImpl?: typeof fetch | undefined
}

/** Options of one API-key sign-in. */
export interface ApiKeyLoginOptions {
  /** IAM API key, validated by reading the profile it belongs to. */
  readonly apikey?: string | undefined
  /** Caller-owned cancellation. */
  readonly signal?: AbortSignal | undefined
  /** Fetch implementation, for tests. */
  readonly fetchImpl?: typeof fetch | undefined
}

/** Options of one profile read. */
export interface ProfileOptions {
  /** User credential to present. */
  readonly token?: string | undefined
  /** Caller-owned cancellation. */
  readonly signal?: AbortSignal | undefined
  /** Fetch implementation, for tests. */
  readonly fetchImpl?: typeof fetch | undefined
}

/** Options of one tenant-list read. */
export interface TenantListOptions {
  /** Caller-owned cancellation, fused with the session's own signal. */
  readonly signal?: AbortSignal | undefined
  /** Fetch implementation, for tests. */
  readonly fetchImpl?: typeof fetch | undefined
}

/**
 * Sign in with an IAM username and password.
 * @param cfg - effective configuration.
 * @param options - credentials, cancellation, and fetch override.
 * @returns the credential, its lifetime, and the profile.
 * @throws {LoginError} When the credentials are refused or IAM answers an MFA challenge.
 */
export async function loginWithPassword(
  cfg: IamConfig,
  options: PasswordLoginOptions = {},
): Promise<LoginResult> {
  const { username, password, signal, fetchImpl } = options
  if (typeof username !== 'string' || username === '' || typeof password !== 'string' || password === '') {
    throw new LoginError('bad_request')
  }
  const { response, json } = await iamRequest(cfg, '/login', {
    method: 'POST',
    signal,
    fetchImpl,
    body: { type: 'Password', username, password: { value: password, algorithm: 'PlainText' } },
  })
  if (response.status === 429) throw new LoginError('rate_limited')
  if (response.status === 401 || response.status === 403) throw new LoginError('invalid_credentials')
  if (!response.ok) throw new LoginError('invalid_credentials', upstreamMessage(json, 'sign-in failed'))
  const body = asRecord(json)
  if (body === undefined) throw new LoginError('upstream_error', 'sign-in returned no body')
  // An MFA challenge is a successful first factor without a token; report it
  // before requiring the token so the page explains the real obstacle.
  if (typeof body.next === 'string' && body.next !== '') throw new LoginError('mfa_unsupported')
  const token = body.token
  if (typeof token !== 'string' || token === '') throw new LoginError('upstream_error', 'sign-in returned no token')
  const lifetime = body.tokenExpiresIn
  const expiresInSeconds = typeof lifetime === 'number' && Number.isFinite(lifetime) && lifetime > 0
    ? lifetime
    : cfg.sessionTtlSeconds
  const user = await fetchProfile(cfg, { token, signal, fetchImpl }).catch(() => ({ name: username }))
  return { token, expiresInSeconds, user }
}

/**
 * Validate an IAM API key and read its profile.
 * @param cfg - effective configuration.
 * @param options - the API key, cancellation, and fetch override.
 * @returns the credential, the configured lifetime, and the profile.
 * @throws {LoginError} When the key is empty or IAM rejects it.
 */
export async function loginWithApiKey(
  cfg: IamConfig,
  options: ApiKeyLoginOptions = {},
): Promise<LoginResult> {
  const { apikey, signal, fetchImpl } = options
  if (typeof apikey !== 'string' || apikey.trim() === '') throw new LoginError('bad_request')
  const token = apikey.trim()
  const user = await fetchProfile(cfg, { token, signal, fetchImpl })
  return { token, expiresInSeconds: cfg.sessionTtlSeconds, user }
}

/**
 * Read the current IAM profile with one user credential.
 * @param cfg - effective configuration.
 * @param options - the credential, cancellation, and fetch override.
 * @returns the profile; unknown fields read as empty strings.
 * @throws {LoginError} When IAM rejects the credential or the call fails.
 */
export async function fetchProfile(
  cfg: IamConfig,
  options: ProfileOptions = {},
): Promise<IamUser> {
  const { token, signal, fetchImpl } = options
  const { response, json, text } = await iamRequest(cfg, '/current/profile', {
    signal,
    fetchImpl,
    headers: { authorization: `Bearer ${token ?? ''}` },
  })
  // IAM answers an unusable bearer with 400 (`status: Failure`, 401 in the
  // body) as well as 401/403; all of them mean the credential was rejected.
  if (response.status === 400 || response.status === 401 || response.status === 403) {
    throw new LoginError('invalid_credentials')
  }
  if (!response.ok) {
    throw new LoginError('upstream_error', upstreamMessage(json, text.slice(0, 200) || 'profile request failed'))
  }
  const body = asRecord(json)
  const data = body !== undefined ? asRecord(body.data) : undefined
  const source = data ?? body
  if (source === undefined) return { name: '' }
  const text2 = (key: string): string => (typeof source[key] === 'string' ? source[key] as string : '')
  const name = text2('name')
  return {
    name,
    displayName: typeof source.displayName === 'string' && source.displayName !== ''
      ? source.displayName
      : (typeof source.nickname === 'string' ? source.nickname : name),
    email: text2('email'),
    picture: text2('picture'),
  }
}

/** Fixed-window attempt budget keyed by one client address. */
export interface AttemptLimiter {
  /**
   * Record one attempt.
   * @param key - client address or surface name.
   * @returns false when the caller is over budget.
   */
  take(key: string): boolean
  /** Forget every recorded attempt. */
  reset(): void
}

/**
 * Build the attempt budget.
 * @param maxPerMinute - attempts one key may spend per minute.
 * @param options - clock override for tests.
 * @returns the limiter.
 */
export function createAttemptLimiter(maxPerMinute: number, options: { now?: (() => number) | undefined } = {}): AttemptLimiter {
  const { now = Date.now } = options
  const buckets = new Map<string, { count: number; resetAt: number }>()
  return {
    take(key) {
      const stamp = now()
      const bucket = buckets.get(key)
      if (bucket === undefined || bucket.resetAt <= stamp) {
        buckets.set(key, { count: 1, resetAt: stamp + 60000 })
        return true
      }
      if (bucket.count >= maxPerMinute) return false
      bucket.count += 1
      return true
    },
    reset() {
      buckets.clear()
    },
  }
}

/**
 * Read a request body with a hard cap.
 * @param request - incoming request body stream.
 * @param limit - maximum number of bytes accepted.
 * @returns the decoded body.
 * @throws When the body exceeds `limit`.
 */
export async function readBody(request: AsyncIterable<Uint8Array>, limit = 64 * 1024): Promise<string> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Fetch the signed-in user's IAM avatar and inline it for the settings page.
 *
 * IAM serves avatars at `/api/iam/avatars/user/<name>`; the desktop cannot use
 * the browser cookie from the platform origin, so the Host sends its bearer token.
 * @param cfg - effective configuration.
 * @param token - IAM credential of the signed-in user.
 * @param name - IAM account name.
 * @returns a data URL, or undefined when IAM has no usable image.
 */
export async function fetchAvatarDataUrl(cfg: IamConfig, token: string, name: string): Promise<string | undefined> {
  if (typeof name !== 'string' || name === '') return undefined
  try {
    const response = await fetch(new URL(`/api/iam/avatars/user/${encodeURIComponent(name)}`, cfg.apiserverUrl), {
      headers: { authorization: `Bearer ${token}`, accept: 'image/*' },
      signal: AbortSignal.timeout(5000),
    })
    const type = response.headers.get('content-type') ?? ''
    if (!response.ok || !type.startsWith('image/')) return undefined
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.byteLength === 0 || bytes.byteLength > 512 * 1024) return undefined
    return `data:${type.split(';')[0]};base64,${bytes.toString('base64')}`
  } catch {
    return undefined
  }
}

/**
 * Read the enabled state and display name from the same membership API as the Console.
 * @param cfg - effective configuration.
 * @param session - live Desktop login whose credential and lifetime are used.
 * @param options - cancellation and fetch override.
 * @returns the business tenants the user may select.
 * @throws {LoginError} When the credential is rejected or IAM answers an unusable body.
 */
export async function fetchDesktopTenants(
  cfg: IamConfig,
  session: Pick<DesktopSession, 'token' | 'signal'>,
  options: TenantListOptions = {},
): Promise<IamTenant[]> {
  const { signal, fetchImpl } = options
  const { response, json } = await iamRequest(cfg, '/current/tenants', {
    signal: signal === undefined ? session.signal : AbortSignal.any([signal, session.signal]),
    fetchImpl,
    headers: { authorization: `Bearer ${session.token}` },
  })
  if (response.status === 401) throw new LoginError('invalid_credentials')
  const record = asRecord(json)
  const tenants = Array.isArray(json) ? json : record?.data
  if (!response.ok || !Array.isArray(tenants)) throw new LoginError('upstream_error')
  const result: IamTenant[] = []
  for (const tenant of tenants) {
    const entry = asRecord(tenant)
    if (entry === undefined || !isBusinessTenant(entry.id)) continue
    result.push({
      id: entry.id,
      name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.id,
      ...(typeof entry.displayName === 'string' && entry.displayName.trim() !== '' ? { displayName: entry.displayName } : {}),
      enabled: entry.enabled === true,
    })
  }
  return result
}

/** A Cloud scope list that could not be read; the code names the obstacle. */
export class CloudScopeError extends Error {
  /** Stable refusal code, already namespaced for the RPC result. */
  readonly code: string
  /** HTTP status, when the gateway answered. */
  readonly status: number | undefined

  /**
   * @param code - obstacle name, without the `xiaoshi-iam/` prefix.
   * @param status - HTTP status, when the gateway answered.
   */
  constructor(code: string, status?: number | undefined) {
    super('Could not read the selected Cloud scope.')
    this.name = 'CloudScopeError'
    this.code = `xiaoshi-iam/${code}`
    this.status = status
  }

  /**
   * The refusal facts the settings page reads.
   * @returns the code, plus the HTTP status when the gateway answered.
   */
  publicError(): { code: string; status?: number } {
    return { code: this.code, ...(this.status === undefined ? {} : { status: this.status }) }
  }
}

// Cloud omits ready=false. Older gateways sent connected instead, or only id/name.
function selectableCluster(entry: Record<string, unknown>): boolean {
  if (entry.published === false || entry.enabled === false) return false
  if (entry.status === undefined) return true
  const status = asRecord(entry.status)
  if (!status || status.ready === false || status.connected === false) return false
  const phase = typeof status.phase === 'string' ? status.phase.toLowerCase() : ''
  if (phase && !['connected', 'ready', 'online'].includes(phase)) return false
  return status.ready === true || status.connected === true || phase !== ''
}

/**
 * Read the authorized clusters of the selected tenant, or the workspaces of one cluster.
 * @param cfg - effective configuration.
 * @param session - live Desktop login whose credential and lifetime are used.
 * @param cluster - cluster whose workspaces are read; omit for the cluster list.
 * @param signal - cancellation of the caller's own lifetime.
 * @returns the choices the signed-in user may select.
 * @throws {CloudScopeError} When the Cloud API refuses or answers an unusable body.
 */
export async function desktopScopeOptions(
  cfg: IamConfig,
  session: DesktopSession,
  cluster?: string | undefined,
  signal?: AbortSignal | undefined,
): Promise<ScopeOption[]> {
  const tenant = session.tenant
  if (tenant === undefined) throw new Error('请先选择 Rune 业务租户')
  const root = `/tenants/${encodeURIComponent(tenant.id)}`
  const path = cluster === undefined ? `${root}/clustermetadatas`
    : `${root}/clusters/${encodeURIComponent(cluster)}/workspaces`
  return listCloudScope(cfg, session, path, signal)
}

/**
 * Read one tenant-scoped Cloud collection with the signed-in IAM credential.
 * @param cfg - effective configuration.
 * @param session - live Desktop login whose credential and lifetime are used.
 * @param path - Cloud path below the `/api/cloud` prefix.
 * @param signal - cancellation of the caller's own lifetime.
 * @returns every entry of the collection, deduplicated by id.
 * @throws {CloudScopeError} When the Cloud API refuses or answers an unusable body.
 */
async function listCloudScope(
  cfg: IamConfig,
  session: DesktopSession,
  path: string,
  signal: AbortSignal | undefined,
): Promise<ScopeOption[]> {
  const auth = {
    signal: signal === undefined ? session.signal : AbortSignal.any([signal, session.signal]),
    headers: { authorization: `Bearer ${session.token}` },
  }
  const values = new Map<string, ScopeOption>()
  let cursor: string | undefined
  const size = 100
  for (let page = 1; page <= 50; page++) {
    const query = new URLSearchParams(cursor === undefined
      ? { page: String(page), size: String(size) }
      : { continue: cursor, limit: String(size) })
    const { response, json } = await iamRequest({ ...cfg, iamPrefix: '/api/cloud' }, `${path}?${query}`, auth).catch(() => {
      auth.signal.throwIfAborted()
      throw new CloudScopeError('cloud-unreachable')
    })
    if (!response.ok) {
      const code = response.status === 401 ? 'cloud-authentication'
        : response.status === 403 ? 'cloud-permission' : 'cloud-http'
      throw new CloudScopeError(code, response.status)
    }
    const body = asRecord(json)
    const list: unknown = body !== undefined && body.data !== undefined && body.data !== null ? body.data : json
    const page1 = asRecord(list)
    const items = page1 !== undefined ? (page1.items === null ? [] : page1.items) : undefined
    if (!Array.isArray(items)) throw new CloudScopeError('cloud-response')
    for (const item of items) {
      const entry = asRecord(item)
      if (entry !== undefined && typeof entry.id === 'string' && entry.id !== '') {
        if (path.endsWith('/clustermetadatas') && !selectableCluster(entry)) {
          values.delete(entry.id)
          continue
        }
        values.set(entry.id, { id: entry.id, name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.id })
      }
    }
    const next = page1?.continue
    if (typeof next === 'string' && next !== '') {
      if (next === cursor) break
      cursor = next
      continue
    }
    const total = page1?.total
    const pageSize = page1 !== undefined && typeof page1.size === 'number' && page1.size > 0 ? page1.size : size
    if (cursor !== undefined || items.length === 0 || typeof total !== 'number' || !Number.isSafeInteger(total) || page * pageSize >= total) {
      return [...values.values()]
    }
  }
  throw new CloudScopeError('cloud-response')
}
