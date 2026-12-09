/** Fork-only XiaoShi IAM identity for the sidebar account launcher. */
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'

/** IAM profile fields the launcher displays. */
export interface XiaoshiIamUser {
  readonly name?: string
  readonly displayName?: string
  readonly email?: string
}

/** The identifier used in Rune routes and its display name. */
export interface XiaoshiIamTenant {
  readonly id: string
  readonly name: string
}

/** Launcher-visible IAM session facts. */
export interface XiaoshiIamState {
  readonly signedIn: boolean
  readonly user?: XiaoshiIamUser
  readonly avatar?: string
  readonly tenant?: XiaoshiIamTenant
}

/** Observable IAM session backed by the Host's XiaoShi plugin RPC channel. */
export interface XiaoshiIam {
  /** @param listener - called after a session refresh. @returns subscription cleanup. */
  subscribe(listener: () => void): () => void
  /** @returns the latest Host-owned session snapshot. */
  getSnapshot(): XiaoshiIamState
  /** @param signal - lifetime of the account menu. @returns selectable business tenants for the signed-in account. */
  loadTenants(signal: AbortSignal): Promise<readonly XiaoshiIamTenant[]>
  /** @param tenantId - IAM tenant to activate. @returns after the Desktop shell publishes the updated identity. */
  selectTenant(tenantId: string): Promise<void>
  /** @returns after opening the Rune authorization page. */
  signIn(): Promise<void>
  /** @returns after the Host forgets the IAM session and the snapshot refreshes. */
  signOut(): Promise<void>
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readTenant(value: unknown): XiaoshiIamTenant | undefined {
  if (!record(value) || typeof value.id !== 'string' || value.id === '' || value.enabled !== true) return undefined
  const name = typeof value.displayName === 'string' && value.displayName !== '' ? value.displayName : value.name
  return { id: value.id, name: typeof name === 'string' && name !== '' ? name : value.id }
}

/**
 * Poll the Host's `/xiaoshi-iam` channel only while the launcher is subscribed.
 * @param connection - Client connection carrying the RPC transport.
 * @returns observable IAM identity for the sidebar account launcher.
 */
export function createXiaoshiIam(connection: Pick<ConnectionHandle, 'rpc'>): XiaoshiIam {
  const desktop = (globalThis as { dshDesktop?: {
    xiaoshiIdentity?: () => XiaoshiIamState | undefined
    subscribeXiaoshiIdentity?: (listener: (identity: XiaoshiIamState | undefined) => void) => () => void
    xiaoshiSignOut?: () => Promise<void>
    xiaoshiSignIn?: () => Promise<void>
    xiaoshiSelectTenant?: (tenantId: string) => Promise<void>
  } }).dshDesktop
  let snapshot: XiaoshiIamState = desktop?.xiaoshiIdentity?.() ?? { signedIn: false }
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setInterval> | undefined
  let unsubscribeDesktop: (() => void) | undefined
  let inflight = false
  let refreshPending = false
  let revision = 0

  const publish = (next: XiaoshiIamState): void => {
    snapshot = next
    for (const listener of listeners) listener()
  }

  const readOnce = async (observed: number): Promise<void> => {
    const result = await connection.rpc.call('/xiaoshi-iam', 'status', {})
    if (revision !== observed || !result.ok) return
    const value = result.value
    if (!record(value) || value.signedIn !== true) {
      publish({ signedIn: false })
      return
    }
    const user = record(value.user)
      ? {
        ...(typeof value.user.name === 'string' ? { name: value.user.name } : {}),
        ...(typeof value.user.displayName === 'string' ? { displayName: value.user.displayName } : {}),
        ...(typeof value.user.email === 'string' ? { email: value.user.email } : {}),
      }
      : undefined
    const tenant = readTenant(value.tenant)
    publish({
      signedIn: true,
      ...(user === undefined ? {} : { user }),
      ...(typeof value.avatar === 'string' && value.avatar !== '' ? { avatar: value.avatar } : {}),
      ...(tenant === undefined ? {} : { tenant }),
    })
  }

  const refresh = async (): Promise<void> => {
    if (inflight) return
    inflight = true
    const observed = revision
    try {
      await readOnce(observed)
    } catch (_error) {
      // Keep the last verified identity through transient connection failures.
    } finally {
      inflight = false
      if (refreshPending && listeners.size > 0) {
        refreshPending = false
        void refresh()
      }
    }
  }

  const refreshProfile = (): void => {
    revision += 1
    if (inflight) refreshPending = true
    else void refresh()
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      if (timer === undefined) {
        unsubscribeDesktop = desktop?.subscribeXiaoshiIdentity?.((identity) => {
          revision += 1
          publish(identity ?? { signedIn: false })
        })
        const identity = desktop?.xiaoshiIdentity?.()
        if (identity !== undefined) publish(identity)
        globalThis.addEventListener?.('xiaoshi-iam/profile-updated', refreshProfile)
        void refresh()
        timer = setInterval(() => { void refresh() }, 15_000)
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && timer !== undefined) {
          clearInterval(timer)
          timer = undefined
          refreshPending = false
          globalThis.removeEventListener?.('xiaoshi-iam/profile-updated', refreshProfile)
          unsubscribeDesktop?.()
          unsubscribeDesktop = undefined
        }
      }
    },
    getSnapshot: () => snapshot,
    async loadTenants(signal) {
      const result = await connection.rpc.call('/xiaoshi-iam', 'tenants', {}, signal)
      if (!result.ok || !record(result.value) || !Array.isArray(result.value.tenants)) throw new Error('Could not load Rune tenants')
      const tenants: XiaoshiIamTenant[] = []
      for (const entry of result.value.tenants) {
        const tenant = readTenant(entry)
        if (tenant !== undefined) tenants.push(tenant)
      }
      return tenants
    },
    async selectTenant(tenantId) {
      if (desktop?.xiaoshiSelectTenant === undefined) throw new Error('Rune tenant selection is unavailable')
      await desktop.xiaoshiSelectTenant(tenantId)
    },
    async signIn() {
      if (desktop?.xiaoshiSignIn === undefined) throw new Error('Rune sign-in is unavailable')
      await desktop.xiaoshiSignIn()
    },
    async signOut() {
      if (desktop?.xiaoshiSignOut !== undefined) {
        await desktop.xiaoshiSignOut()
      } else {
        const result = await connection.rpc.call('/xiaoshi-iam', 'logout', {})
        if (!result.ok) throw new Error(result.error.message)
      }
      revision += 1
      publish({ signedIn: false })
    },
  }
}
