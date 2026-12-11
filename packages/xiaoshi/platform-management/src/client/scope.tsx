/** Read and update the active Rune scope from the composer and account page. */
import { useEffect, useRef, useState, type JSX } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { desktopBridge } from './desktop.ts'
import { IAM_CHANNEL, callChannel, useChannel, type ChannelConnection, type ChannelState } from './wire.ts'
import type { IAM_NS } from './locales.ts'

const SCOPE_UPDATED = 'rune:platform-scope-updated'

interface ScopeOption {
  readonly id: string
  readonly name: string
}

interface ScopeView {
  readonly cluster?: string
  readonly workspace?: string
  readonly clusters: readonly ScopeOption[]
  readonly workspaces: readonly ScopeOption[]
  readonly workspaceError?: object
}

interface PlatformScopeState extends ChannelState<ScopeView> {
  readonly busy: boolean
  readonly saveFailed: boolean
  refresh(): void
  update(endpoint: 'setPlatformScope' | 'clearPlatformScope', values: Record<string, unknown>): Promise<void>
}

/**
 * Observe the active Rune scope and manage changes against the selected tenant.
 * @param connection - The authenticated IAM channel connection.
 * @param tenantId - The effective tenant, or undefined when signed out.
 * @param running - Whether the conversation is running and may change scope.
 * @param t - Account locale strings.
 * @returns The current read state and actions for the tenant.
 */
export function usePlatformScope(
  connection: ChannelConnection, tenantId: string | undefined, running: boolean, t: Translate,
): PlatformScopeState {
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failedTenant, setFailedTenant] = useState<string>()
  const wasRunning = useRef(running)
  const refresh = () => {
    setFailedTenant(undefined)
    setRevision(value => value + 1)
  }
  useEffect(() => {
    window.addEventListener(SCOPE_UPDATED, refresh)
    return () => { window.removeEventListener(SCOPE_UPDATED, refresh) }
  }, [])
  useEffect(() => {
    if (!running && wasRunning.current) setRevision(value => value + 1)
    wasRunning.current = running
  }, [running])
  const state = useChannel<ScopeView>(connection, IAM_CHANNEL,
    tenantId === undefined ? null : 'platformScope',
    JSON.stringify({ tenantId }), revision, t('scopeLoadFailed'))
  const update = async (endpoint: 'setPlatformScope' | 'clearPlatformScope', values: Record<string, unknown>) => {
    if (tenantId === undefined || busy) return
    setBusy(true)
    setFailedTenant(undefined)
    try {
      await callChannel(connection, IAM_CHANNEL, endpoint, { ...values, tenantId }, undefined, t('scopeSaveFailed'))
      window.dispatchEvent(new Event(SCOPE_UPDATED))
    } catch {
      setFailedTenant(tenantId)
      setRevision(value => value + 1)
    } finally {
      setBusy(false)
    }
  }
  return { ...state, busy, saveFailed: tenantId !== undefined && failedTenant === tenantId, refresh, update }
}

type ComposerScopeProps = PropsRuntime<'conversation.composer.scope'> & PropsLocale<typeof IAM_NS>
  & InjectFace<{ connection: ChannelConnection }>

/**
 * Let a signed-in user pick the default cluster and workspace from the composer.
 * @param props - The composer-owned control, locale and authenticated connection.
 * @returns The platform scope picker for the active tenant.
 */
export function ComposerRuneScope({ control: Control, locked, useSession, t, connection }: ComposerScopeProps): JSX.Element | null {
  const [tenantId, setTenantId] = useState(() => desktopBridge()?.xiaoshiIdentity?.()?.tenant?.id)
  useEffect(() => desktopBridge()?.subscribeXiaoshiIdentity?.((identity) => { setTenantId(identity?.tenant?.id) }), [])
  const running = useSession(session => session.running) ?? false
  const state = usePlatformScope(connection, tenantId, running, t)
  if (tenantId === undefined) return null
  const { data } = state
  const error = state.saveFailed ? t('scopeSaveFailed') : state.error === null ? undefined : t('scopeLoadFailed')
  return <Control label={t('scopeChoose')} disabled={locked} busy={state.busy || state.loading}
    clearLabel={t('scopeClear')} retryLabel={t('retry')} onRetry={state.refresh}
    levels={[
      {
        kind: 'cluster', label: t('scopeCluster'), emptyLabel: t('scopeNoClusters'),
        options: data?.clusters ?? [],
        ...(data?.cluster === undefined ? {} : { value: data.cluster }),
        ...(error === undefined ? {} : { error }),
        onSelect: (cluster) => { void state.update(cluster === '' ? 'clearPlatformScope' : 'setPlatformScope', { cluster }) },
      },
      {
        kind: 'workspace', label: t('scopeWorkspace'),
        emptyLabel: data?.cluster === undefined ? t('scopeChooseCluster') : t('scopeNoWorkspaces'),
        ...(error === undefined && data?.workspaceError !== undefined ? { error: t('scopeLoadFailed') } : {}),
        options: data?.workspaces ?? [],
        ...(data?.workspace === undefined ? {} : { value: data.workspace }),
        onSelect: (workspace) => {
          void state.update('setPlatformScope', {
            cluster: data?.cluster, ...(workspace === '' ? { clearWorkspace: true } : { workspace }),
          })
        },
      },
    ]}
  />
}
