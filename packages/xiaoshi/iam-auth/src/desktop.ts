/** Desktop account state and the Host side of browser authorization. */

import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionRpcHandlerResult, PeerScope } from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-llm'
import {
  asRecord,
  CloudScopeError,
  desktopScopeOptions,
  fetchAvatarDataUrl,
  fetchDesktopTenants,
  fetchProfile,
  iamRequest,
  LoginError,
  loginWithApiKey,
  loginWithPassword,
  upstreamMessage,
  type AttemptLimiter,
  type IamConfig,
} from './iam.ts'
import { loginErrorMessage } from './login-page.ts'
import type { IamTenant, IamUser, ScopeOption } from './service.ts'
import type { DesktopSessionStore } from './session.ts'
import { createTenantPreference } from './tenant-preference.ts'

/** What the welcome and settings pages read about the current login. */
export interface DesktopStatus {
  /** Whether a credential is held. */
  readonly signedIn: boolean
  /** IAM profile of the signed-in user. */
  readonly user?: IamUser | undefined
  /** When the credential stops being usable, in milliseconds. */
  readonly expiresAt?: number | undefined
  /** Selected tenant, when one has been chosen. */
  readonly tenant?: IamTenant | undefined
  /** Avatar inlined as a data URL, when IAM served one. */
  readonly avatar?: string | undefined
}

/**
 * One RPC refusal.
 * @param code - stable refusal code.
 * @param message - human-readable refusal.
 * @param details - structured facts the page may read.
 * @returns the RPC failure result.
 */
function deny(code: string, message: string, details: object = {}): ConnectionRpcHandlerResult {
  return { ok: false, error: { code, message, details } }
}

/**
 * Mount the Desktop sign-in RPC channel.
 * @param ctx - Host Cordis context.
 * @param cfg - effective configuration.
 * @param desktopSession - the process-wide credential store.
 * @param limiter - password attempt budget.
 */
export function mountDesktop(
  ctx: Context,
  cfg: IamConfig,
  desktopSession: DesktopSessionStore,
  limiter: AttemptLimiter,
): void {
  const profile = ctx.get('profileContext') as { dir?: string } | undefined
  const preference = createTenantPreference(profile?.dir, cfg.apiserverUrl)
  const status = (): DesktopStatus => {
    const session = desktopSession.get()
    if (session === undefined) return { signedIn: false }
    return {
      signedIn: true,
      user: session.user,
      expiresAt: session.expiresAt,
      ...(session.tenant === undefined ? {} : { tenant: session.tenant }),
      ...(session.avatar === undefined ? {} : { avatar: session.avatar }),
    }
  }

  const handler = async (
    endpoint: string,
    payload: unknown,
    signal: AbortSignal | undefined,
    peer: PeerScope,
  ): Promise<ConnectionRpcHandlerResult> => {
    try {
      switch (endpoint) {
        case 'status':
          return { ok: true, value: status() }
        case 'browserLoginOrigin':
          if (peer.principal.kind !== 'owner') return deny('xiaoshi-iam/forbidden', 'An owner session is required.')
          return { ok: true, value: new URL(cfg.apiserverUrl).origin }
        case 'browserLogin': {
          if (peer.principal.kind !== 'owner') return deny('xiaoshi-iam/forbidden', 'An owner session is required.')
          const input = asRecord(payload)
          const token = input?.token
          if (typeof token !== 'string' || !/^[\x21-\x7e]{1,16000}$/.test(token)) {
            return deny('xiaoshi-iam/bad-request', loginErrorMessage('bad_request'))
          }
          const browserSignal = signal ?? AbortSignal.timeout(cfg.requestTimeoutMs * 2)
          const previous = desktopSession.get()
          const [user, tenants] = await Promise.all([
            fetchProfile(cfg, { token, signal: browserSignal }),
            fetchDesktopTenants(cfg, { token, signal: browserSignal }),
          ])
          if (user.name === '') throw new LoginError('upstream_error')
          const [avatar, lastTenant] = await Promise.all([fetchAvatarDataUrl(cfg, token, user.name), preference.read(user.name)])
          const enabled = tenants.filter(tenant => tenant.enabled)
          const tenant = enabled.find(item => item.id === lastTenant)
            ?? enabled.find(item => item.id === input?.tenant)
            ?? enabled.find(item => item.id === user.name) ?? enabled[0]
          browserSignal.throwIfAborted()
          if (desktopSession.get() !== previous) return deny('xiaoshi-iam/session-changed', loginErrorMessage('invalid_credentials'))
          const admitted = desktopSession.set({ token, user, avatar, tenant, ttlSeconds: cfg.sessionTtlSeconds })
          ctx.emit('llm/models-updated', 'xiaoshi-airouter')
          if (tenant !== undefined) await preference.remember(user.name, tenant.id)
          if (desktopSession.get() !== admitted) return deny('xiaoshi-iam/session-changed', loginErrorMessage('invalid_credentials'))
          return { ok: true, value: status() }
        }
        case 'updateProfile': {
          if (peer.principal.kind !== 'owner') return deny('xiaoshi-iam/forbidden', 'An owner session is required.')
          const session = desktopSession.get()
          if (session === undefined) return deny('xiaoshi-iam/session-changed', loginErrorMessage('invalid_credentials'))
          const input = asRecord(payload)
          const displayName = typeof input?.displayName === 'string' ? input.displayName.trim() : ''
          if (displayName.length === 0 || displayName.length > 100) {
            return deny('xiaoshi-iam/invalid-profile', 'Display names must be 1–100 characters.')
          }
          const { response, json } = await iamRequest(cfg, '/current/profile', {
            method: 'PATCH',
            headers: { authorization: `Bearer ${session.token}` },
            body: { nickname: displayName },
            signal: signal === undefined ? session.signal : AbortSignal.any([session.signal, signal]),
          })
          if (!response.ok) return deny('xiaoshi-iam/profile-update', upstreamMessage(json, 'IAM rejected the profile update.'))
          if (desktopSession.get() !== session) return deny('xiaoshi-iam/session-changed', loginErrorMessage('invalid_credentials'))
          session.user = { ...session.user, displayName }
          return { ok: true, value: status() }
        }
        case 'tenants': {
          const session = desktopSession.get()
          if (session === undefined) return { ok: true, value: { signedIn: false, tenants: [] } }
          const tenants = await fetchDesktopTenants(cfg, session, { signal })
          if (desktopSession.get() !== session) return deny('xiaoshi-iam/session-changed', loginErrorMessage('invalid_credentials'))
          return { ok: true, value: { signedIn: true, tenants } }
        }
        case 'selectTenant': {
          if (peer.principal.kind !== 'owner') return deny('xiaoshi-iam/forbidden', 'An owner session is required.')
          const session = desktopSession.get()
          if (session === undefined) return deny('xiaoshi-iam/session-changed', loginErrorMessage('invalid_credentials'))
          const tenants = await fetchDesktopTenants(cfg, session, { signal })
          const input = asRecord(payload)
          const tenant = tenants.find(item => item.enabled && item.id === input?.tenantId)
          if (tenant === undefined || !desktopSession.selectTenant(session, tenant)) {
            return deny('xiaoshi-iam/tenant-unavailable', 'The selected tenant is unavailable.')
          }
          const selected = desktopSession.get()
          ctx.emit('llm/models-updated', 'xiaoshi-airouter')
          await preference.remember(session.user.name, tenant.id)
          if (desktopSession.get() !== selected) return deny('xiaoshi-iam/session-changed', loginErrorMessage('invalid_credentials'))
          return { ok: true, value: status() }
        }
        case 'clearPlatformScope': {
          const session = desktopSession.get()
          const tenant = session?.tenant
          if (session === undefined || tenant === undefined || asRecord(payload)?.tenantId !== tenant.id
            || !desktopSession.clearLocation(session)) {
            return deny('xiaoshi-iam/no-tenant', 'Select an IAM tenant first.')
          }
          return { ok: true, value: null }
        }
        case 'platformScope':
        case 'setPlatformScope': {
          const session = desktopSession.get()
          if (session?.tenant === undefined) return deny('xiaoshi-iam/no-tenant', 'Select an IAM tenant first.')
          const previous = desktopSession.location()
          const set = endpoint === 'setPlatformScope'
          const input = asRecord(payload)
          if (input?.tenantId !== undefined && input.tenantId !== session.tenant.id) {
            return deny('xiaoshi-iam/scope-changed', 'The active tenant changed.')
          }
          const requestedCluster: unknown = set ? input?.cluster : previous?.cluster
          const requestedWorkspace: unknown = set ? input?.workspace : previous?.workspace
          const clusters = await desktopScopeOptions(cfg, session, undefined, signal)
          const cluster = clusters.find(item => item.id === requestedCluster)?.id
          if (set && requestedCluster !== undefined && cluster === undefined) {
            return deny('xiaoshi-iam/cluster-unavailable', 'The cluster is unavailable in the selected tenant.')
          }
          let workspaces: ScopeOption[] = []
          let workspaceError: { code: string; status?: number } | undefined
          if (cluster !== undefined) {
            try {
              workspaces = await desktopScopeOptions(cfg, session, cluster, signal)
            } catch (error) {
              if (!(error instanceof CloudScopeError)) throw error
              if (set && requestedWorkspace !== undefined) {
                return deny(error.code, error.message, { ...error.publicError(), scope: 'workspace' })
              }
              workspaceError = error.publicError()
            }
          }
          let workspace = workspaces.find(item => item.id === requestedWorkspace)?.id
          if (set && requestedWorkspace === undefined && cluster !== undefined) {
            const remembered = desktopSession.workspace(cluster)
            if (input?.clearWorkspace !== true) {
              workspace = workspaces.find(item => item.id === remembered)?.id ?? (workspaces.length === 1 ? workspaces[0]?.id : undefined)
            }
          }
          if (workspaceError !== undefined && !set) workspace = previous?.workspace
          if (set && requestedWorkspace !== undefined && workspace === undefined) {
            return deny('xiaoshi-iam/workspace-unavailable', 'The workspace is unavailable in the selected cluster.')
          }
          const location = { ...(cluster === undefined ? {} : { cluster }), ...(workspace === undefined ? {} : { workspace }) }
          const changed = cluster !== previous?.cluster || workspace !== previous?.workspace
          if (set || changed ? !desktopSession.selectLocation(session, previous, location)
            : desktopSession.get() !== session || desktopSession.location() !== previous) {
            return deny('xiaoshi-iam/scope-changed', 'The platform scope changed. Reload the selectors.')
          }
          return {
            ok: true,
            value: { ...location, clusters, workspaces, ...(workspaceError === undefined ? {} : { workspaceError }) },
          }
        }
        case 'login': {
          const input = asRecord(payload)
          const mode = input?.mode === 'apikey' ? 'apikey' : 'password'
          if ((mode === 'password' && !cfg.allowPassword) || (mode === 'apikey' && !cfg.allowApiKey)) {
            return deny('xiaoshi-iam/bad-request', loginErrorMessage('bad_request'))
          }
          if (mode === 'password' && !limiter.take('desktop')) {
            return deny('xiaoshi-iam/rate-limited', loginErrorMessage('rate_limited'))
          }
          const result = mode === 'password'
            ? await loginWithPassword(cfg, {
              username: typeof input?.username === 'string' ? input.username : '',
              password: typeof input?.password === 'string' ? input.password : '',
              signal,
            })
            : await loginWithApiKey(cfg, {
              apikey: typeof input?.apikey === 'string' ? input.apikey : '',
              signal,
            })
          const ttlSeconds = Math.max(1, Math.min(cfg.sessionTtlSeconds, result.expiresInSeconds))
          const avatar = await fetchAvatarDataUrl(cfg, result.token, result.user.name)
          desktopSession.set({ token: result.token, user: result.user, ttlSeconds, avatar })
          return { ok: true, value: status() }
        }
        case 'logout':
          desktopSession.clear()
          ctx.emit('llm/models-updated', 'xiaoshi-airouter')
          return { ok: true, value: status() }
        default:
          return deny('xiaoshi-iam/unknown-endpoint', `Unknown IAM endpoint "${String(endpoint)}".`)
      }
    } catch (error) {
      if (error instanceof CloudScopeError) return deny(error.code, error.message, { ...error.publicError(), scope: 'cluster' })
      const code = error instanceof LoginError ? error.code : 'upstream_error'
      return deny(`xiaoshi-iam/${code}`, loginErrorMessage(code))
    }
  }

  ctx.inject(['connection', 'webServer'], (scope) => {
    scope.effect(() => {
      const dispose = scope.connection.rpc.handle('/xiaoshi-iam', handler)
      return () => {
        void dispose().catch(() => {})
      }
    }, 'xiaoshi-iam-auth: desktop rpc')
  })
}
