/**
 * The IAM credential and platform scope other XiaoShi host plugins read.
 *
 * The Desktop shell and the Web surface both publish this one service, so
 * AIRouter and the platform tools never learn which surface signed the user in.
 */

/** IAM profile of one signed-in user. */
export interface IamUser {
  /** IAM account name; the stable identifier behind the profile. */
  name: string
  /** Name shown in the UI, when IAM publishes one. */
  displayName?: string | undefined
  /** Contact address, when IAM publishes one. */
  email?: string | undefined
  /** Avatar URL, when IAM publishes one. */
  picture?: string | undefined
}

/** One tenant the signed-in user may select. */
export interface IamTenant {
  /** Tenant identifier used as the `tenant` path parameter. */
  id: string
  /** Human-readable tenant name. */
  name: string
  /** Alternative display name, when the Console publishes one. */
  displayName?: string | undefined
  /** Whether the tenant may be selected. */
  enabled: boolean
}

/** Platform location of the current login, inside the selected tenant. */
export interface PlatformLocation {
  /** Selected cluster. */
  cluster?: string | undefined
  /** Selected workspace. */
  workspace?: string | undefined
}

/** One cluster or workspace choice for the active tenant. */
export interface ScopeOption {
  /** Cluster or workspace identifier. */
  id: string
  /** Human-readable name. */
  name: string
}

/** The single Desktop credential, held in Host memory for this process. */
export interface DesktopSession {
  /** IAM bearer credential. */
  readonly token: string
  /** Aborted when the login ends or the tenant changes. */
  readonly signal: AbortSignal
  /** IAM profile; the display name may be updated in place. */
  user: IamUser
  /** Tenant selected for this login, when one has been chosen. */
  readonly tenant?: IamTenant | undefined
  /** Avatar inlined as a data URL, when IAM served one. */
  readonly avatar?: string | undefined
  /** When the credential was stored, in milliseconds. */
  readonly createdAt: number
  /** When the credential stops being usable, in milliseconds. */
  readonly expiresAt: number
}

/** IAM credentials and platform scope of the signed-in XiaoShi user. */
export interface XiaoShiAuth {
  /** Service contract version. */
  readonly version: 1
  /** Whether this service is mounted. */
  readonly enabled: true
  /** Which surface owns the credential. */
  readonly surface: 'desktop' | 'web'
  /**
   * The IAM profile of one Peer, if that Peer signed in through this plugin.
   * @param peerId - identifier of the Peer that asked.
   * @returns the profile, or undefined when that Peer is not signed in.
   */
  userForPeer(peerId: string): IamUser | undefined
  /**
   * The IAM credential of one Peer; Host-only, never sent to a browser.
   * @param peerId - identifier of the Peer that asked.
   * @returns the credential, or undefined when that Peer is not signed in.
   */
  tokenForPeer(peerId: string): string | undefined
  /**
   * The credential a caller without a browser Peer may use.
   * @returns the Desktop credential, or undefined on the Web surface.
   */
  currentToken(): string | undefined
  /**
   * The live Desktop login, so a Host operation can be pinned to its lifetime.
   * @returns the session, or undefined when nobody is signed in.
   */
  currentSession(): DesktopSession | undefined
  /**
   * Scope for platform operations, without exposing credentials.
   * @returns the selected tenant and location, or undefined before a tenant is chosen.
   */
  currentScope(): ({ tenant: string } & PlatformLocation) | undefined
  /**
   * Read the selected location for a pinned login.
   * @param session - The login captured by the caller.
   * @returns The location snapshot used to guard an update.
   */
  scopeLocation(session: DesktopSession): PlatformLocation | undefined
  /**
   * Read the workspace previously selected in a cluster.
   * @param session - The login captured by the caller.
   * @param cluster - The cluster identifier.
   * @returns The remembered workspace for this cluster.
   */
  scopeWorkspace(session: DesktopSession, cluster: string): string | undefined
  /**
   * Store a resolved location while the login and its observed selection are still current.
   * @param session - The login captured by the caller.
   * @param previous - The scope snapshot seen before selection.
   * @param next - The location resolved from the tenant's authorized options.
   * @returns Whether the selection was accepted.
   */
  rememberScope(session: DesktopSession, previous: PlatformLocation | undefined, next: PlatformLocation): boolean
  /**
   * Authorized clusters, or the workspaces of one cluster.
   * @param session - the live Desktop login the caller pinned.
   * @param cluster - cluster whose workspaces are read; omit for the cluster list.
   * @param signal - cancellation of the caller's own lifetime.
   * @returns the choices the signed-in user may select.
   * @throws When the login is no longer current or no tenant is selected.
   */
  scopeOptions(session: DesktopSession, cluster?: string | undefined, signal?: AbortSignal | undefined): Promise<ScopeOption[]>
  /** Whether a user credential is currently held. */
  readonly signedIn: boolean
  /** Live-session count, for diagnostics. */
  readonly activeSessions: number
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** IAM credentials and platform scope of the signed-in XiaoShi user. */
    xiaoshiAuth: XiaoShiAuth
  }
}
