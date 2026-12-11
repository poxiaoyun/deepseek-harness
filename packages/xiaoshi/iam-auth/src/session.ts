/** Session cookies and the two credential stores: one per browser session, one per Desktop process. */

import { randomBytes } from 'node:crypto'
import type { PeerScope } from '@deepseek-ai/dsh-typert-protocol'
import type { DesktopSession, IamTenant, IamUser, PlatformLocation } from './service.ts'

/**
 * Read one header value from a Fetch `Headers` or a node header record.
 * @param headers - header carrier, in either representation.
 * @param name - header name; matching is case-insensitive.
 * @returns the value, or an empty string when the header is absent.
 */
export function headerValue(headers: unknown, name: string): string {
  if (headers === undefined || headers === null || typeof headers !== 'object') return ''
  const getter = (headers as { get?: unknown }).get
  if (typeof getter === 'function') {
    const value = (getter as (key: string) => string | null).call(headers, name)
    return value ?? ''
  }
  const record = headers as Readonly<Record<string, unknown>>
  const key = Object.keys(record).find(candidate => candidate.toLowerCase() === name.toLowerCase())
  if (key === undefined) return ''
  const value = record[key]
  if (Array.isArray(value)) return value.join('; ')
  return typeof value === 'string' ? value : ''
}

/**
 * Cookies carried by one request, whichever header representation it uses.
 * @param headers - header carrier of the request.
 * @returns the cookies, keyed by name.
 */
export function requestCookies(headers: unknown): Map<string, string> {
  return parseCookies(headerValue(headers, 'cookie'))
}

/**
 * Parse one `Cookie` header into a case-sensitive name map.
 * @param header - raw `Cookie` header value.
 * @returns the cookies, keyed by name.
 */
export function parseCookies(header: string): Map<string, string> {
  const out = new Map<string, string>()
  if (typeof header !== 'string' || header === '') return out
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const key = part.slice(0, eq).trim()
    if (key === '') continue
    let value = part.slice(eq + 1).trim()
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    try {
      out.set(key, decodeURIComponent(value))
    } catch {
      out.set(key, value)
    }
  }
  return out
}

/** Cookie attributes this plugin needs to write. */
export interface SessionCookieConfig {
  /** Cookie carrying the opaque DSH session id. */
  readonly cookieName: string
  /** Upper bound for one DSH session, in seconds. */
  readonly sessionTtlSeconds: number
}

/**
 * Serialize a session cookie.
 * @param config - cookie name and the default lifetime.
 * @param value - opaque session id.
 * @param options - lifetime override and whether the listener speaks HTTPS.
 * @returns the `Set-Cookie` value.
 */
export function sessionCookie(
  config: SessionCookieConfig,
  value: string,
  options: { maxAge?: number | undefined; secure?: boolean | undefined } = {},
): string {
  const { maxAge = config.sessionTtlSeconds, secure = false } = options
  const parts = [
    `${config.cookieName}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

/**
 * The expired form of the session cookie.
 * @param config - cookie name.
 * @param options - whether the listener speaks HTTPS.
 * @returns the `Set-Cookie` value that ends the session.
 */
export function clearSessionCookie(config: SessionCookieConfig, options: { secure?: boolean | undefined } = {}): string {
  const { secure = false } = options
  const parts = [`${config.cookieName}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

/** One live browser session. */
export interface WebSession {
  /** Opaque session id carried by the cookie. */
  readonly id: string
  /** IAM credential of this session. */
  readonly token: string
  /** IAM profile of this session. */
  readonly user: IamUser
  /** Peer every request of this session speaks for. */
  readonly peer: PeerScope
  /** When the session was created, in milliseconds. */
  readonly createdAt: number
  /** When the session stops being usable, in milliseconds. */
  readonly expiresAt: number
}

/** In-memory session table; peers are disposed when their session ends. */
export interface SessionStore {
  /**
   * Create one session for a freshly authenticated peer.
   * @param input - credential, profile, lifetime, and the Peer to adopt.
   * @returns the stored session.
   */
  create(input: { token: string; user: IamUser; ttlSeconds: number; peer: PeerScope }): WebSession
  /**
   * Read one live session, dropping it when expired.
   * @param id - session id from the cookie.
   * @returns the session, or undefined when it is absent or expired.
   */
  get(id: string): WebSession | undefined
  /**
   * Read the session a Peer speaks for.
   * @param peerId - identifier of the Peer.
   * @returns the session, or undefined when that Peer is not signed in.
   */
  byPeer(peerId: string): WebSession | undefined
  /**
   * End one session by its cookie id.
   * @param id - session id from the cookie.
   * @returns the ended session, or undefined when it was already gone.
   */
  end(id: string): WebSession | undefined
  /**
   * Drop every expired session.
   * @returns how many sessions were removed.
   */
  sweep(): number
  /** End every session, used when the plugin unloads. */
  clear(): void
  /** Number of live sessions. */
  readonly size: number
}

/**
 * Build the browser session table.
 * @param options - clock override for tests.
 * @returns the session table.
 */
export function createSessionStore(options: { now?: (() => number) | undefined } = {}): SessionStore {
  const { now = Date.now } = options
  const sessions = new Map<string, WebSession>()
  const peers = new Map<string, WebSession>()
  const drop = (id: string): WebSession | undefined => {
    const session = sessions.get(id)
    if (session === undefined) return undefined
    sessions.delete(id)
    peers.delete(session.peer.id)
    try {
      Promise.resolve(session.peer.dispose()).catch(() => {})
    } catch (_error) {
      // A peer that was already disposed must not break logout.
    }
    return session
  }
  return {
    create({ token, user, ttlSeconds, peer }) {
      const id = randomBytes(32).toString('base64url')
      const session: WebSession = {
        id,
        token,
        user,
        peer,
        createdAt: now(),
        expiresAt: now() + Math.max(1, Math.floor(ttlSeconds)) * 1000,
      }
      sessions.set(id, session)
      peers.set(peer.id, session)
      return session
    },
    get(id) {
      const session = sessions.get(id)
      if (session === undefined) return undefined
      if (session.expiresAt <= now()) {
        drop(id)
        return undefined
      }
      return session
    },
    byPeer(peerId) {
      return peers.get(peerId)
    },
    end(id) {
      return drop(id)
    },
    sweep() {
      let removed = 0
      for (const [id, session] of sessions) {
        if (session.expiresAt <= now()) {
          drop(id)
          removed += 1
        }
      }
      return removed
    },
    clear() {
      for (const id of [...sessions.keys()]) drop(id)
    },
    get size() {
      return sessions.size
    },
  }
}

/** The single Desktop credential, kept in Host memory for this process. */
export interface DesktopSessionStore {
  /**
   * Read the live credential, clearing it once expired.
   * @returns the session, or undefined when nobody is signed in.
   */
  get(): DesktopSession | undefined
  /**
   * Store a freshly authenticated credential.
   * @param input - credential, profile, lifetime, and any verified tenant and avatar.
   * @returns the stored session.
   */
  set(input: {
    token: string
    user: IamUser
    ttlSeconds: number
    avatar?: string | undefined
    tenant?: IamTenant | undefined
  }): DesktopSession
  /**
   * Bind the current login to a verified tenant and retire its previous routing lifetime.
   * @param session - the login observed by the caller.
   * @param tenant - verified tenant to select.
   * @returns false when the observed login is no longer current.
   */
  selectTenant(session: DesktopSession, tenant: IamTenant): boolean
  /**
   * Read the platform location of the current login.
   * @returns the selected cluster and workspace, or undefined.
   */
  location(): PlatformLocation | undefined
  /**
   * Read the saved workspace for this login.
   * @param cluster - The workspace's parent cluster.
   * @returns The last selected workspace in that cluster, when present.
   */
  workspace(cluster: string): string | undefined
  /**
   * Apply a location only while the observed login and previous value are current.
   * @param session - the login observed by the caller.
   * @param previous - the location the caller read before deciding.
   * @param next - the location to apply.
   * @returns false when the login or the previous location changed meanwhile.
   */
  selectLocation(session: DesktopSession, previous: PlatformLocation | undefined, next: PlatformLocation): boolean
  /**
   * Clear the active scope and all remembered workspaces.
   * @param session - The login observed by the caller.
   * @returns Whether the login is still current.
   */
  clearLocation(session: DesktopSession): boolean
  /** Forget the credential. */
  clear(): void
}

/**
 * Build the Desktop credential store.
 * @param options - clock override for tests.
 * @returns the credential store.
 */
export function createDesktopSession(options: { now?: (() => number) | undefined } = {}): DesktopSessionStore {
  const { now = Date.now } = options
  let current: DesktopSession | undefined
  let lifetime: AbortController | undefined
  let selected: PlatformLocation | undefined
  const workspaces = new Map<string, string>()
  const clear = (): void => {
    const previous = lifetime
    current = undefined
    lifetime = undefined
    selected = undefined
    workspaces.clear()
    previous?.abort(new Error('IAM session ended'))
  }
  return {
    get() {
      if (current === undefined) return undefined
      if (current.expiresAt <= now()) {
        clear()
        return undefined
      }
      return current
    },
    set({ token, user, ttlSeconds, avatar, tenant }) {
      clear()
      lifetime = new AbortController()
      current = {
        token,
        signal: lifetime.signal,
        user,
        ...(tenant === undefined ? {} : { tenant }),
        ...(typeof avatar === 'string' && avatar !== '' ? { avatar } : {}),
        createdAt: now(),
        expiresAt: now() + Math.max(1, Math.floor(ttlSeconds)) * 1000,
      }
      return current
    },
    selectTenant(session, tenant) {
      if (this.get() !== session) return false
      if (session.tenant?.id === tenant.id) return true
      const previous = lifetime
      lifetime = new AbortController()
      current = { ...session, tenant, signal: lifetime.signal }
      selected = undefined
      workspaces.clear()
      previous?.abort(new Error('IAM tenant selected'))
      return true
    },
    location() {
      return selected
    },
    workspace(cluster) {
      return workspaces.get(cluster)
    },
    selectLocation(session, previous, next) {
      if (this.get() !== session || selected !== previous) return false
      if (next.cluster !== undefined) {
        if (next.workspace !== undefined) workspaces.set(next.cluster, next.workspace)
        else workspaces.delete(next.cluster)
      }
      selected = next
      return true
    },
    clearLocation(session) {
      if (this.get() !== session) return false
      selected = {}
      workspaces.clear()
      return true
    },
    clear,
  }
}
