/**
 * IAM sign-in, Host half.
 *
 * Two surfaces share one authentication core:
 *
 * - **Web** (`mode: 'web'`, or a profile that is not Desktop): a login page
 *   answered by a `webserver/request` listener, a session cookie, and a
 *   `ConnectionAuthentication` provider. Each browser session owns one Peer
 *   and the IAM credential for that Peer.
 * - **Desktop** (`mode: 'desktop'`, or the `desktop` profile): the Electron
 *   shell has already authenticated the local user, so the plugin exposes a
 *   settings-page sign-in over its own RPC channel instead of a browser
 *   login page, and keeps the single desktop credential in Host memory.
 *
 * Both surfaces expose the same `xiaoshiAuth` service, which AIRouter and the
 * platform tools use as the user credential.
 *
 * @module @xiaoshiai/dsh-iam-auth
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ServerResponse } from 'node:http'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { mountDesktop } from './desktop.ts'
import {
  createAttemptLimiter,
  desktopScopeOptions,
  loginWithApiKey,
  loginWithPassword,
  readBody,
  resolveConfig,
  LoginError,
  type AttemptLimiter,
  type IamConfig,
} from './iam.ts'
import { isLoginErrorCode, renderLoginPage } from './login-page.ts'
import {
  clearSessionCookie,
  createDesktopSession,
  createSessionStore,
  requestCookies,
  sessionCookie,
  type SessionStore,
} from './session.ts'
import type { XiaoShiAuth } from './service.ts'

/** Cordis plugin name. */
export const name = 'xiaoshi-iam-auth'

/** The Connection services this plugin needs before it can register a Provider. */
export const inject = ['connection', 'connection.authentication']

/** Sign-in surface configuration; every field is overridable from the bundle patch row. */
export const Config = z.object({
  mode: z.union([z.const('auto'), z.const('web'), z.const('desktop')]).default('auto'),
  apiserverUrl: z.string().default('https://rune.exp.xiaoshiai.cn'),
  iamPrefix: z.string().default('/api/iam'),
  loginPath: z.string().default('/__xiaoshi/iam/login'),
  logoutPath: z.string().default('/__xiaoshi/iam/logout'),
  cookieName: z.string().default('xiaoshi_dsh_session'),
  sessionTtlSeconds: z.number().default(43200),
  brandTitle: z.string().default('Rune Harness'),
  allowPassword: z.boolean().default(true),
  allowApiKey: z.boolean().default(true),
  maxAttemptsPerMinute: z.number().default(10),
  requestTimeoutMs: z.number().default(10000),
})

/** Validated row configuration. */
export type Config = IamConfig

/** How one HTML response is written. */
interface HtmlResponseOptions {
  /** HTTP status; defaults to 200. */
  readonly status?: number | undefined
  /** Keep the headers and drop the body, for a HEAD request. */
  readonly headOnly?: boolean | undefined
  /** Additional response headers. */
  readonly headers?: Record<string, string> | undefined
}

/**
 * Write a small HTML response.
 * @param response - response owned by this route.
 * @param body - complete HTML document.
 * @param options - status, HEAD handling, and extra headers.
 */
function respondHtml(
  response: ServerResponse,
  body: string,
  { status = 200, headOnly = false, headers = {} }: HtmlResponseOptions = {},
): void {
  const payload = Buffer.from(body, 'utf8')
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': String(payload.byteLength),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    // A `no-referrer` policy makes Chromium send `Origin: null` on the form
    // POST, which Connection's same-origin trust check refuses; keep the
    // referrer same-origin so the browser reports its real origin.
    'referrer-policy': 'same-origin',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'",
    ...headers,
  })
  response.end(headOnly ? undefined : payload)
}

/**
 * Whether this profile is the Desktop profile managed by the Electron shell.
 * @param ctx - Host Cordis context.
 * @param cfg - effective configuration.
 * @returns true when the Desktop surface owns the credential.
 */
function isDesktopProfile(ctx: Context, cfg: IamConfig): boolean {
  if (cfg.mode === 'desktop') return true
  if (cfg.mode === 'web') return false
  const profile = ctx.get('profileContext') as { name?: string } | undefined
  return profile?.name === 'desktop'
}

/**
 * Mount the IAM sign-in surface for either profile.
 * @param ctx - Host Cordis context.
 * @param config - bundle row configuration.
 */
export function apply(ctx: Context, config: Config): void {
  const cfg = resolveConfig(config)
  const desktop = isDesktopProfile(ctx, cfg)
  const webSessions = createSessionStore()
  const desktopSession = createDesktopSession()
  const limiter = createAttemptLimiter(cfg.maxAttemptsPerMinute)
  const secure = (): boolean => ctx.get('webServer')?.protocol === 'https:'
  const loginPath = cfg.loginPath.startsWith('/') ? cfg.loginPath : `/${cfg.loginPath}`
  const logoutPath = cfg.logoutPath.startsWith('/') ? cfg.logoutPath : `/${cfg.logoutPath}`
  /** Form action relative to the document root, mount-prefix safe. */
  const formActionFromRoot = loginPath.slice(1)

  const hasSession = (request: { headers: unknown }): boolean => {
    const cookie = requestCookies(request.headers).get(cfg.cookieName)
    return cookie !== undefined && webSessions.get(cookie) !== undefined
  }
  const page = (
    options: { readonly error?: string | undefined; readonly formAction?: string | undefined } = {},
  ): string => renderLoginPage({
    title: cfg.brandTitle,
    allowPassword: cfg.allowPassword,
    allowApiKey: cfg.allowApiKey,
    ...options,
  })

  // The pairing other Host plugins read. Desktop keeps one process-wide
  // credential; Web keeps one per browser session.
  ctx.effect(() => {
    const auth: XiaoShiAuth = {
      version: 1,
      enabled: true,
      surface: desktop ? 'desktop' : 'web',
      userForPeer(peerId) {
        return desktop ? desktopSession.get()?.user : webSessions.byPeer(peerId)?.user
      },
      tokenForPeer(peerId) {
        return desktop ? desktopSession.get()?.token : webSessions.byPeer(peerId)?.token
      },
      currentToken() {
        return desktop ? desktopSession.get()?.token : undefined
      },
      currentSession() {
        return desktop ? desktopSession.get() : undefined
      },
      currentScope() {
        const tenant = desktop ? desktopSession.get()?.tenant : undefined
        return tenant === undefined ? undefined : { tenant: tenant.id, ...desktopSession.location() }
      },
      scopeLocation(session) {
        return desktopSession.get() === session ? desktopSession.location() : undefined
      },
      scopeWorkspace(session, cluster) {
        return desktopSession.get() === session ? desktopSession.workspace(cluster) : undefined
      },
      rememberScope(session, previous, next) {
        return desktopSession.selectLocation(session, previous, next)
      },
      scopeOptions(session, cluster, signal) {
        if (!desktop || session !== desktopSession.get() || !session.tenant) {
          throw new Error('请先选择 Rune 业务租户')
        }
        return desktopScopeOptions(cfg, session, cluster, signal)
      },
      get signedIn() {
        return desktop ? desktopSession.get() !== undefined : webSessions.size > 0
      },
      get activeSessions() {
        return desktop ? (desktopSession.get() === undefined ? 0 : 1) : webSessions.size
      },
    }
    return ctx.provide('xiaoshiAuth', auth)
  }, 'xiaoshi-iam-auth: xiaoshiAuth service')

  ctx.effect(() => {
    const timer = setInterval(() => {
      try {
        if (desktop) desktopSession.get()
        else webSessions.sweep()
      } catch (_error) {
        // A sweep failure must not stop the service.
      }
    }, 60000)
    timer.unref()
    return () => {
      clearInterval(timer)
      webSessions.clear()
      desktopSession.clear()
    }
  }, 'xiaoshi-iam-auth: session lifetime')

  if (desktop) {
    mountDesktop(ctx, cfg, desktopSession, limiter)
    ctx.inject(['systemPrompt'], (scope) => {
      scope.effect(() => scope.systemPrompt.section({
        name: 'xiaoshi:platform-scope',
        order: 150,
        interpolate: false,
        text: () => {
          const tenant = desktopSession.get()?.tenant
          if (tenant === undefined) return ''
          const current = JSON.stringify({ tenant: tenant.id, ...desktopSession.location() })
          return `The user selected this XiaoShi platform scope: ${current}. Use these IDs as defaults for platform operations. Omit missing scope fields. The platform tool resolves them. Never override a target explicitly named by the user.`
        },
      }), 'xiaoshi-iam-auth: platform scope')
    })
    return
  }

  mountWeb(ctx, cfg, webSessions, limiter, { loginPath, logoutPath, formActionFromRoot, hasSession, page, secure })
}

/** What the Web surface needs from the shared configuration. */
interface WebMountOptions {
  /** Absolute path of the sign-in endpoint. */
  readonly loginPath: string
  /** Absolute path that ends the session. */
  readonly logoutPath: string
  /** Form action relative to the document root. */
  readonly formActionFromRoot: string
  /** Whether one request already carries a live session. */
  readonly hasSession: (request: { headers: unknown }) => boolean
  /** Render the login document. */
  readonly page: (options?: { readonly error?: string | undefined; readonly formAction?: string | undefined }) => string
  /** Whether the listener speaks HTTPS. */
  readonly secure: () => boolean
}

/**
 * Mount the Web sign-in surface: login page, routes, and the credential provider.
 * @param ctx - Host Cordis context.
 * @param cfg - effective configuration.
 * @param webSessions - browser session table.
 * @param limiter - password attempt budget.
 * @param options - paths, page renderer, and listener facts.
 */
function mountWeb(
  ctx: Context,
  cfg: IamConfig,
  webSessions: SessionStore,
  limiter: AttemptLimiter,
  { loginPath, logoutPath, formActionFromRoot, hasSession, page, secure }: WebMountOptions,
): void {
  ctx.effect(() => {
    const dispose = ctx.connection.authentication.register({
      authenticate(request) {
        const cookie = requestCookies(request.headers).get(cfg.cookieName)
        if (cookie === undefined) return undefined
        return webSessions.get(cookie)?.peer
      },
    })
    return () => {
      void dispose().catch(() => {})
    }
  }, 'xiaoshi-iam-auth: authentication provider')

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.on('webserver/request', async (request, response, next) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') return next()
      const url = new URL(request.url ?? '/', 'http://dsh.invalid')
      const path = url.pathname
      if (path !== '/' && !path.endsWith('/index.html')) return next()
      // Token launch URLs and QR sign-in links keep their own flows.
      if (url.searchParams.has('token') || url.searchParams.has('login')) return next()
      if (hasSession(request)) return next()
      if (response.destroyed || request.socket.destroyed) return
      respondHtml(response, page({ formAction: formActionFromRoot }), {
        headOnly: request.method === 'HEAD',
      })
    })

    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: loginPath,
      auth: 'anonymous',
      handler: async (request, response) => {
        const url = new URL(request.url ?? '/', 'http://dsh.invalid')
        if (request.method === 'GET' || request.method === 'HEAD') {
          const error = url.searchParams.get('e') ?? undefined
          respondHtml(response, page({
            formAction: '',
            error: error !== undefined && isLoginErrorCode(error) ? error : undefined,
          }), { headOnly: request.method === 'HEAD' })
          return
        }
        if (request.method !== 'POST') {
          response.writeHead(405, { allow: 'GET, HEAD, POST', 'cache-control': 'no-store' })
          response.end()
          return
        }
        const client = request.socket.remoteAddress ?? 'unknown'
        let form: URLSearchParams
        try {
          form = new URLSearchParams(await readBody(request))
        } catch {
          respondHtml(response, page({ formAction: '', error: 'bad_request' }), { status: 400 })
          return
        }
        const mode = form.get('mode') === 'apikey' ? 'apikey' : 'password'
        if ((mode === 'password' && !cfg.allowPassword) || (mode === 'apikey' && !cfg.allowApiKey)) {
          respondHtml(response, page({ formAction: '', error: 'bad_request' }), { status: 400 })
          return
        }
        if (mode === 'password' && !limiter.take(client)) {
          respondHtml(response, page({ formAction: '', error: 'rate_limited' }), { status: 429 })
          return
        }
        try {
          const result = mode === 'password'
            ? await loginWithPassword(cfg, {
              username: form.get('username') ?? '',
              password: form.get('password') ?? '',
            })
            : await loginWithApiKey(cfg, { apikey: form.get('apikey') ?? '' })
          const ttlSeconds = Math.max(1, Math.min(cfg.sessionTtlSeconds, result.expiresInSeconds))
          const peer = ctx.connection.createPeer({ principal: { kind: 'owner' }, interactions: 'answer' })
          const session = webSessions.create({ token: result.token, user: result.user, ttlSeconds, peer })
          response.writeHead(303, {
            location: '../../',
            'cache-control': 'no-store',
            'set-cookie': sessionCookie(cfg, session.id, { maxAge: ttlSeconds, secure: secure() }),
          })
          response.end()
        } catch (error) {
          const code = error instanceof LoginError ? error.code : 'upstream_error'
          const status = code === 'rate_limited' ? 429 : (code === 'invalid_credentials' ? 401 : 400)
          respondHtml(response, page({ formAction: '', error: code }), { status })
        }
      },
    }), 'xiaoshi-iam-auth: login route')

    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: logoutPath,
      auth: 'anonymous',
      handler: (request, response) => {
        const cookie = requestCookies(request.headers).get(cfg.cookieName)
        if (cookie !== undefined) webSessions.end(cookie)
        response.writeHead(303, {
          location: '../../',
          'cache-control': 'no-store',
          'set-cookie': clearSessionCookie(cfg, { secure: secure() }),
        })
        response.end()
      },
    }), 'xiaoshi-iam-auth: logout route')
  })
}

export type {
  DesktopSession,
  IamTenant,
  IamUser,
  PlatformLocation,
  ScopeOption,
  XiaoShiAuth,
} from './service.ts'
export type { DesktopStatus } from './desktop.ts'
export type { IamConfig, LoginResult } from './iam.ts'
export { LoginError } from './iam.ts'
export type { LoginErrorCode } from './login-page.ts'
export type { DesktopSessionStore, SessionStore, WebSession } from './session.ts'
