/** APIServer calls for AIRouter: one JSON reader, the envelope unwrapper, and the deployment credential. */

import { isObject } from '@xiaoshiai/dsh-gateway'
import type { AirouterConfig } from './config.ts'

/** An upstream refusal carrying its HTTP status and a bounded message. */
export class UpstreamError extends Error {
  /** HTTP status observed at the APIServer boundary. */
  readonly status: number

  /**
   * @param status - HTTP status of the refusal.
   * @param message - bounded human-readable refusal.
   */
  constructor(status: number, message: string) {
    super(message)
    this.name = 'UpstreamError'
    this.status = status
  }
}

/**
 * Read one bounded error message out of a parsed body or its raw text.
 * @param body - parsed JSON body, when the response carried one.
 * @param text - raw response text.
 * @returns a message of at most 300 characters.
 */
function messageOf(body: unknown, text: string): string {
  if (isObject(body)) {
    for (const key of ['message', 'error', 'reason']) {
      const value = body[key]
      if (typeof value === 'string' && value !== '' && value.length <= 300) return value
    }
  }
  const raw = typeof text === 'string' ? text.trim() : ''
  return raw === '' ? 'upstream request failed' : raw.slice(0, 300)
}

/**
 * Unwrap the `{ success, data }` envelope AIRouter control responses use.
 * @param body - parsed JSON body.
 * @returns the payload, or the body itself when it carries no envelope.
 */
export function unwrap(body: unknown): unknown {
  if (isObject(body) && typeof body.success === 'boolean' && Object.hasOwn(body, 'data')) return body.data
  return body
}

/** Per-call options of one APIServer read. */
export interface GetJsonOptions {
  /** Bearer credential for the call. */
  readonly token?: string | undefined
  /** Caller-owned cancellation, fused with the configured timeout. */
  readonly signal?: AbortSignal | undefined
  /** Fetch implementation, for tests and for callers that own a client. */
  readonly fetchImpl?: typeof fetch | undefined
  /** HTTP method; omitted for a read. */
  readonly method?: string | undefined
  /** JSON body, which also selects `content-type: application/json`. */
  readonly body?: unknown
}

/** One APIServer reader; every AIRouter module shares this signature. */
export type GetJson = (cfg: AirouterConfig, path: string, options?: GetJsonOptions) => Promise<unknown>

/**
 * Call one APIServer path with a bearer credential and an optional JSON body.
 * @param cfg - effective configuration.
 * @param path - absolute path, or an absolute URL to call directly.
 * @param options - credential, cancellation, method, and body.
 * @returns the unwrapped JSON payload, or null for an empty `204`.
 * @throws UpstreamError when the upstream refuses or reports `success: false`.
 */
export async function getJson(
  cfg: AirouterConfig,
  path: string,
  options: GetJsonOptions = {},
): Promise<unknown> {
  const { token, signal, fetchImpl = fetch, method, body: input } = options
  const url = path.startsWith('http://') || path.startsWith('https://')
    ? path
    : `${cfg.apiserverUrl}${path}`
  const timeout = AbortSignal.timeout(cfg.timeoutMs)
  const composed = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  const headers: Record<string, string> = { accept: 'application/json' }
  if (typeof token === 'string' && token !== '') headers.authorization = `Bearer ${token}`
  if (input !== undefined) headers['content-type'] = 'application/json'
  const response = await fetchImpl(url, {
    headers,
    signal: composed,
    redirect: 'error',
    ...(method === undefined ? {} : { method }),
    ...(input === undefined ? {} : { body: JSON.stringify(input) }),
  })
  if (response.status === 204) return null
  const text = await response.text()
  let body: unknown
  try {
    body = text === '' ? undefined : JSON.parse(text)
  } catch {
    body = undefined
  }
  if (!response.ok || (isObject(body) && body.success === false)) {
    throw new UpstreamError(response.status, messageOf(body, text))
  }
  if (body === undefined) throw new Error('AIRouter did not return JSON')
  return unwrap(body)
}

/**
 * Encode `id:secret` for HTTP Basic.
 * @param id - client identifier.
 * @param secret - client secret.
 * @returns the `Authorization` header value.
 */
function basicAuth(id: string, secret: string): string {
  return `Basic ${Buffer.from(`${id}:${secret}`, 'utf8').toString('base64')}`
}

/** Options of one deployment-credential resolution. */
export interface ServiceTokenOptions {
  /** Caller-owned cancellation. */
  readonly signal?: AbortSignal | undefined
}

/** Resolver of the deployment credential used by callers without a browser Peer. */
export type ServiceToken = (options?: ServiceTokenOptions) => Promise<string | undefined>

/** Construction options of the deployment credential. */
export interface ServiceCredentialOptions {
  /** Fetch implementation, for tests. */
  readonly fetchImpl?: typeof fetch | undefined
}

/**
 * Deployment credential for callers without a browser Peer.
 *
 * Order: an explicit token, then `XIAOSHI_DSH_SERVICE_TOKEN` /
 * `XIAOSHI_AIROUTER_TOKEN`, then IAM client credentials cached until shortly
 * before they expire.
 * @param cfg - effective configuration.
 * @param env - deployment environment.
 * @param options - fetch implementation for tests.
 * @returns the credential resolver.
 */
export function createServiceCredential(
  cfg: AirouterConfig,
  env: NodeJS.ProcessEnv = process.env,
  options: ServiceCredentialOptions = {},
): ServiceToken {
  const { fetchImpl } = options
  let cached: { value: string; expiresAt: number } | undefined
  return async function serviceToken({ signal }: ServiceTokenOptions = {}): Promise<string | undefined> {
    if (typeof cfg.serviceToken === 'string' && cfg.serviceToken !== '') return cfg.serviceToken
    const envToken = env.XIAOSHI_DSH_SERVICE_TOKEN ?? env.XIAOSHI_AIROUTER_TOKEN
    if (typeof envToken === 'string' && envToken !== '') return envToken
    const id = cfg.clientId ?? env.XIAOSHI_DSH_CLIENT_ID
    const secret = cfg.clientSecret ?? env.XIAOSHI_DSH_CLIENT_SECRET
    if (typeof id !== 'string' || id === '' || typeof secret !== 'string' || secret === '') return undefined
    if (cached !== undefined && cached.expiresAt > Date.now() + 30000) return cached.value
    const form = new URLSearchParams({ grant_type: 'client_credentials' })
    if (cfg.resource) form.set('resource', cfg.resource)
    if (typeof cfg.scope === 'string' && cfg.scope !== '') form.set('scope', cfg.scope)
    const timeout = AbortSignal.timeout(cfg.timeoutMs)
    const composed = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
    const doFetch = fetchImpl ?? fetch
    const response = await doFetch(`${cfg.apiserverUrl}${cfg.tokenUrlPath}`, {
      method: 'POST',
      headers: {
        authorization: basicAuth(id, secret),
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: form,
      signal: composed,
    })
    const text = await response.text()
    let body: unknown
    try {
      body = text === '' ? undefined : JSON.parse(text)
    } catch {
      body = undefined
    }
    const accessToken = isObject(body) ? body.access_token : undefined
    if (!response.ok || typeof accessToken !== 'string') {
      throw new UpstreamError(response.status, messageOf(body, text))
    }
    const expiresIn = isObject(body) ? body.expires_in : undefined
    const lifetimeSeconds = typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 300
    cached = { value: accessToken, expiresAt: Date.now() + lifetimeSeconds * 1000 }
    return cached.value
  }
}
