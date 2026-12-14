/** Show and clear the remembered Rune scope on the account page. */
import { useState } from 'react'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import { IAM_CHANNEL, callChannel, useChannel, type ChannelConnection, type ChannelState } from './wire.ts'

interface ScopeOption {
  readonly id: string
  readonly name: string
}

interface ScopeView {
  readonly cluster?: string
  readonly workspace?: string
  readonly clusters: readonly ScopeOption[]
  readonly workspaces: readonly ScopeOption[]
}

interface PlatformScopeState extends ChannelState<ScopeView> {
  readonly busy: boolean
  readonly saveFailed: boolean
  readonly refresh: () => void
  readonly clear: () => Promise<void>
}

/**
 * Observe the active Rune scope and manage changes against the selected tenant.
 * @param connection - The authenticated IAM channel connection.
 * @param tenantId - The effective tenant, or undefined when signed out.
 * @param t - Account locale strings.
 * @returns The current read state and actions for the tenant.
 */
export function usePlatformScope(
  connection: ChannelConnection, tenantId: string | undefined, t: Translate,
): PlatformScopeState {
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failedTenant, setFailedTenant] = useState<string>()
  const refresh = () => {
    setFailedTenant(undefined)
    setRevision(value => value + 1)
  }
  const state = useChannel<ScopeView>(connection, IAM_CHANNEL,
    tenantId === undefined ? null : 'platformScope',
    JSON.stringify({ tenantId }), revision, t('scopeLoadFailed'))
  const clear = async () => {
    if (tenantId === undefined || busy) return
    setBusy(true)
    setFailedTenant(undefined)
    try {
      await callChannel(connection, IAM_CHANNEL, 'clearPlatformScope', { tenantId }, undefined, t('scopeSaveFailed'))
      refresh()
    } catch {
      setFailedTenant(tenantId)
      setRevision(value => value + 1)
    } finally {
      setBusy(false)
    }
  }
  return { ...state, busy, saveFailed: tenantId !== undefined && failedTenant === tenantId, refresh, clear }
}
