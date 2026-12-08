/** APIServer transport: request allowlist, credential redaction, and bounded JSON reads. */

const sensitiveKey = new RegExp('^(' + [
  'password', 'passwd', '.*token', '.*apikey', '.*privatekey', 'clientsecret', 'secret',
  'authorization', 'setcookie', 'cookie', 'accesskey', 'secretkey', 'credential', 'credentials',
  'kubeconfig', 'sshkey',
].join('|') + ')$', 'i')

/**
 * Whether a value is a plain JSON object rather than an array or a scalar.
 * @param value - any structured value.
 * @returns true when `value` is a non-null, non-array object.
 */
export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Materialize the JSON DTO that the Harness tool executor records.
 * @param value - any structured value, including `undefined` and class instances.
 * @returns the JSON round-trip of `value`, so no live reference reaches the session log.
 */
export function toolJsonValue(value: unknown): unknown {
  const text: string | undefined = JSON.stringify(value)
  if (text === undefined) return undefined
  const parsed: unknown = JSON.parse(text)
  return parsed
}

/**
 * Whether a property name carries a credential and must not be logged.
 * @param key - property name as it appears in a request or response body.
 * @returns true when the value has to be replaced before it is recorded.
 */
export function secretField(key: string): boolean {
  const normalized = key.replace(/[-_]/g, '')
  return !/^(next|nextpage|page|continuation)token$/i.test(normalized) && sensitiveKey.test(normalized)
}

/**
 * Replace credential-bearing properties in a value that is about to be recorded.
 * @param value - response or request payload of any JSON type.
 * @param depth - current nesting depth; recursion stops past 30 levels.
 * @returns a copy with secret properties replaced by a fixed marker.
 */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 30) return '[深度超限]'
  if (Array.isArray(value)) return value.map(item => redact(item, depth + 1))
  if (!isObject(value)) return value
  if (value.kind === 'Secret' || value.kind === 'Config') return '[敏感对象]'
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    key, secretField(key) ? '[已隐藏]' : redact(entry, depth + 1),
  ]))
}

/**
 * Encode one path parameter as a single safe path segment.
 * @param value - scalar parameter value supplied by the caller.
 * @returns the percent-encoded segment.
 * @throws When the value is not a scalar, is empty, is over 512 characters, or carries a separator.
 */
export function segment(value: unknown): string {
  if (!['string', 'number', 'boolean'].includes(typeof value) || String(value).length > 512 ||
      !String(value) || /^\.{1,2}$|[/%\\\u0000-\u001f\u007f]/u.test(String(value))) {
    throw new Error('路径参数必须是单个安全的路径段')
  }
  return encodeURIComponent(String(value))
}

/**
 * Validate that a request path stays inside the APIServer surface this plugin may call.
 * @param path - absolute request path, without query or fragment.
 * @returns the same path.
 * @throws When the path leaves `/api/`, `/openapi/`, `/healthz`, or `/version`, or carries an encoded separator.
 */
export function gatewayPath(path: unknown): string {
  if (typeof path !== 'string' || !/^\/(?:api\/|openapi\/|healthz$|version$)/.test(path) ||
      /[?#\\\u0000-\u001f\u007f]/u.test(path) ||
      path.split('/').some((part) => {
        const decoded = decodeURIComponent(part)
        return /^\.{1,2}$|[/%\\\u0000-\u001f\u007f]/u.test(decoded)
      })) throw new Error('请求路径超出 APIServer 允许的范围')
  return path
}

/** A failed APIServer call; `outcomeUnknown` marks writes whose effect has to be verified. */
export class GatewayError extends Error {
  /** HTTP status, or undefined when the request never reached the gateway. */
  readonly status: number | undefined
  /** Whether a write may have taken effect even though the call failed. */
  readonly outcomeUnknown: boolean

  /**
   * @param status - HTTP status, or undefined for a transport failure.
   * @param method - HTTP method of the failed request.
   * @param path - request path of the failed request.
   * @param outcomeUnknown - whether the caller must verify the target before retrying.
   */
  constructor(status: number | undefined, method: string, path: string, outcomeUnknown = false) {
    super(`${method} ${path} ${status ? `返回 HTTP ${status}` : '传输失败'}${outcomeUnknown ? '，执行结果待核对，请查询目标后再重试' : ''}`)
    this.status = status
    this.outcomeUnknown = outcomeUnknown
  }
}

class ResponseTooLarge extends Error {}

/**
 * Read a response body as text while enforcing a byte ceiling.
 * @param response - the fetch response to drain.
 * @param limit - maximum number of bytes accepted before the read fails.
 * @returns the decoded body.
 * @throws ResponseTooLarge when the body exceeds `limit`.
 */
async function readBody(response: Response, limit: number): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let result = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) return result + decoder.decode()
      bytes += value.byteLength
      if (bytes > limit) {
        await reader.cancel().catch(() => {})
        throw new ResponseTooLarge()
      }
      result += decoder.decode(value, { stream: true })
    }
  } finally {
    reader.releaseLock()
  }
}

/** One request against the APIServer. */
export interface GatewayRequest {
  /** HTTP method; defaults to `GET`. */
  readonly method?: string
  /** Absolute path inside the gateway allowlist. */
  readonly path: string
  /** Query parameters; each value is a scalar or an array of scalars. */
  readonly query?: Record<string, unknown>
  /** JSON request body; omitted for reads. */
  readonly body?: unknown
  /** Request body content type; defaults to `application/json`. */
  readonly mediaType?: string
  /** Additional request headers, applied before the credential header. */
  readonly headers?: Record<string, string>
}

/** One gateway response, with the body decoded only when the gateway answers JSON. */
export interface GatewayResponse {
  /** HTTP status of the response. */
  readonly status: number
  /** Response ETag, when the gateway sent one. */
  readonly etag: string | undefined
  /** Decoded JSON body, the raw text of `/healthz` and `/version`, or undefined. */
  readonly data: unknown
  /** Content type of an omitted body. */
  readonly contentType?: string
  /** Whether a body was received but not decoded or recorded. */
  readonly bodyOmitted?: boolean
}

/** The authenticated caller one request runs as. */
export interface GatewaySession {
  /** Bearer credential the APIServer accepts for this caller. */
  readonly token: string
  /** Cancellation signal of the surrounding tool or RPC call. */
  readonly signal: AbortSignal
  /** Stable object identity the catalogue cache keys on; the session itself when omitted. */
  readonly identity?: object | undefined
  /** Selected tenant, when the caller has chosen one. */
  readonly tenant?: { readonly id: string } | undefined
  /** Signed-in user, used for Moha organization ownership. */
  readonly user?: { readonly name?: string | undefined } | undefined
}

/** Deployment facts the transport needs. */
export interface TransportConfig {
  /** APIServer origin; must be an HTTP(S) origin without credentials, query, or path. */
  readonly apiserverUrl: string
  /** Per-request timeout in milliseconds. */
  readonly requestTimeoutMs: number
}

/** Per-call read limits. */
export interface TransportOptions {
  /** Maximum response body size in bytes; defaults to 512000. */
  readonly limit?: number
  /** Additional request headers for this call. */
  readonly headers?: Record<string, string>
}

/** One gateway call, bound to a session. */
export type GatewayCall = (
  session: GatewaySession,
  request: GatewayRequest,
  options?: TransportOptions,
) => Promise<GatewayResponse>

/**
 * Build the APIServer call used by every XiaoShi host plugin.
 * @param config - gateway origin and request timeout.
 * @param fetchImpl - fetch implementation; defaults to the global one.
 * @returns the call, which validates the path, redacts nothing itself, and bounds every body.
 * @throws When `apiserverUrl` is not a bare HTTP(S) origin.
 */
export function createTransport(config: TransportConfig, fetchImpl: typeof fetch = fetch): GatewayCall {
  const base = new URL(config.apiserverUrl)
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash || base.pathname !== '/') {
    throw new Error('apiserverUrl 必须是 HTTP(S) 源地址')
  }
  return async (session, request, { limit = 512_000, headers: extra = {} } = {}) => {
    const { method = 'GET', path, query, body, mediaType, headers = {} } = request
    const url = new URL(gatewayPath(path), base)
    for (const [key, value] of Object.entries(query ?? {})) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') url.searchParams.append(key, String(item))
        else throw new Error(`查询参数 ${key} 需要标量或标量数组`)
      }
    }
    const serialized = body === undefined ? undefined : JSON.stringify(body)
    if (serialized && Buffer.byteLength(serialized) > 512_000) throw new Error('请求体超过允许大小')
    const signal = AbortSignal.any([session.signal, AbortSignal.timeout(config.requestTimeoutMs)])
    session.signal.throwIfAborted()
    const uncertain = !['GET', 'HEAD', 'OPTIONS'].includes(method)
    const requestHeaders = {
      accept: 'application/json',
      ...headers,
      ...extra,
      authorization: `Bearer ${session.token}`,
      ...(serialized !== undefined ? { 'content-type': mediaType ?? 'application/json' } : {}),
    }
    let response
    try {
      response = await fetchImpl(url, {
        method, signal, redirect: 'manual', headers: requestHeaders,
        ...(serialized === undefined ? {} : { body: serialized }),
      })
    } catch {
      throw new GatewayError(undefined, method, path, uncertain)
    }
    if (response.status === 304) return { status: 304, etag: undefined, data: undefined }
    if (!response.ok) {
      if (response.body) await response.body.cancel().catch(() => {})
      throw new GatewayError(response.status, method, path, uncertain && (response.status >= 500 || response.status === 408))
    }
    try {
      const contentType = response.headers.get('content-type') ?? ''
      const text = await readBody(response, limit)
      const data: unknown = !text ? undefined : /json/i.test(contentType) ? JSON.parse(text)
        : ['/healthz', '/version'].includes(path) ? text : undefined
      return { status: response.status, etag: response.headers.get('etag') ?? undefined, data,
        ...(text && data === undefined ? { contentType, bodyOmitted: true } : {}) }
    } catch (error) {
      if (uncertain) return { status: response.status, etag: undefined, data: undefined, bodyOmitted: true }
      if (error instanceof ResponseTooLarge) {
        throw new Error(`APIServer 返回的 ${method} ${path} 响应过大，请缩小查询范围或减少每页记录数`)
      }
      throw new Error(`读取 ${method} ${path} 的响应失败`)
    }
  }
}
