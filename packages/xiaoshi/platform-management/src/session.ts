/** The authenticated caller one platform tool or RPC call runs as. */

import type { Context } from '@deepseek-ai/cordis'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-tools'
import { isBusinessTenant, type GatewaySession } from '@xiaoshiai/dsh-gateway'
import type { DesktopSession } from '@xiaoshiai/dsh-iam-auth'
import type {} from '@xiaoshiai/dsh-iam-auth'

/**
 * One tool or RPC call, pinned to the signed-in IAM login.
 *
 * Host callers pass the raw IAM session; catalogue and scope caches key on
 * `identity`, so every entry point wraps it the same way.
 */
export interface PlatformSession extends GatewaySession {
  /** The raw IAM login; the catalogue and scope caches key on this object. */
  readonly identity: DesktopSession
}

/**
 * Wrap the current login for one call.
 * @param current - the live Desktop login.
 * @param signal - cancellation of the surrounding tool or RPC call.
 * @returns the session every gateway call and scope question runs under.
 */
export function wrapSession(current: DesktopSession, signal?: AbortSignal | undefined): PlatformSession {
  return {
    identity: current,
    token: current.token,
    signal: signal === undefined ? current.signal : AbortSignal.any([signal, current.signal]),
  }
}

/**
 * Resolve the session of one tool call, or refuse when no business tenant is selected.
 * @param ctx - Host Cordis context.
 * @param exec - the tool execution whose cancellation bounds the call.
 * @returns the session this call runs as.
 * @throws When nobody is signed in, or the selected tenant is not a Rune business tenant.
 */
export function sessionFor(ctx: Context, exec: ToolRunContext): PlatformSession {
  const current = ctx.get('xiaoshiAuth')?.currentSession()
  if (!current?.token || !current.signal) throw new Error('请先在 Rune Harness 桌面版登录 Rune IAM')
  if (!isBusinessTenant(current.tenant?.id)) throw new Error('请先选择 Rune 业务租户')
  return wrapSession(current, exec.signal)
}
