/** The browser RPC channel behind the platform connection settings page. */

import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionRpcHandlerResult, PeerScope } from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-client-connection'
import {
  components,
  coverage,
  createCatalog,
  createTransport,
  gatewayPath,
  isBusinessTenant,
  isObject,
  type BillingStatus,
} from '@xiaoshiai/dsh-gateway'
import type {} from '@xiaoshiai/dsh-iam-auth'
import type { PlatformConfig } from './config.ts'
import { refreshResourceMonitoring } from './monitoring.ts'
import { wrapSession } from './session.ts'
import { workflowList } from './workflows.ts'
import { readWorkbench } from './workbench.ts'
import { quotaReport } from './reports.ts'
import { taskStore } from './tasks.ts'
import { readBillingQuotas } from './billing.ts'

/**
 * Facts the settings page shows about this row, without contacting the platform.
 * @param config - effective configuration.
 * @param billing - Billing catalogue status, when one has been read.
 * @returns the settings-page overview.
 */
export function platformOverview(config: PlatformConfig, billing: BillingStatus | null = null): Record<string, unknown> {
  return {
    apiserverUrl: config.apiserverUrl,
    apiserverSource: config.apiserverSource,
    allowWrites: config.allowWrites(),
    settingsForm: config.settingsForm,
    catalogTtlMs: config.catalogTtlMs,
    requestTimeoutMs: config.requestTimeoutMs,
    billingOpenApiPath: config.billingOpenApiPath ?? null,
    billing,
    components,
    tools: ['xiaoshi_catalog', 'xiaoshi_call', 'xiaoshi_monitor', 'xiaoshi_workflow'],
    workflows: workflowList,
  }
}

/**
 * A gateway fronts a single-page application, so an unknown path answers 200
 * with HTML. Only a real APIServer response counts as reachable.
 * @param text - the response body.
 * @returns true when the body is an HTML document.
 */
function looksLikeHtml(text: string): boolean {
  return /^\s*<(?:!doctype|html)\b/i.test(text)
}

/**
 * Probe the gateway without a credential. `/healthz` and `/version` are public,
 * so the check works before sign-in and reports reachability, latency and the
 * deployed APIServer version.
 * @param config - effective configuration.
 * @param fetchImpl - fetch implementation, for tests.
 * @param signal - caller-owned cancellation.
 * @returns the probe result; a failure is reported, never thrown.
 */
export async function probeGateway(
  config: PlatformConfig,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const base = new URL(config.apiserverUrl)
  const timeout = AbortSignal.timeout(Math.min(config.requestTimeoutMs || 10_000, 10_000))
  const lifetime = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  const started = Date.now()
  const read = async (path: string): Promise<{ status: number; text: string }> => {
    const response = await fetchImpl(new URL(gatewayPath(path), base), {
      method: 'GET',
      redirect: 'manual',
      signal: lifetime,
      headers: { accept: 'application/json' },
    })
    const text = await response.text().catch(() => '')
    return { status: response.status, text: text.slice(0, 512) }
  }
  try {
    const health = await read('/healthz')
    const reachable = health.status >= 200 && health.status < 400 && !looksLikeHtml(health.text)
    const version = reachable ? await read('/version') : undefined
    let gitVersion: unknown
    if (version !== undefined) {
      let parsed: unknown
      try {
        parsed = JSON.parse(version.text)
      } catch (_error) {
        // A proxy may answer with HTML.
      }
      if (parsed !== null && typeof parsed === 'object' && 'gitVersion' in parsed) {
        gitVersion = parsed.gitVersion
      }
    }
    const notGateway = version !== undefined && looksLikeHtml(version.text)
    return {
      ok: reachable && !notGateway,
      latencyMs: Date.now() - started,
      health: { status: health.status, body: health.text.trim().slice(0, 120) },
      ...(version === undefined ? {} : { version: { status: version.status, gitVersion } }),
      ...(notGateway ? { error: 'not-an-apiserver' } : {}),
    }
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: error instanceof Error && error.name === 'TimeoutError'
        ? 'timeout'
        : error instanceof Error ? error.message : String(error),
    }
  }
}

/** The platform RPC channel handler. */
export type PlatformRpcHandler = (
  endpoint: string,
  payload: unknown,
  signal: AbortSignal | undefined,
  peer: PeerScope | undefined,
) => Promise<ConnectionRpcHandlerResult>

/**
 * Build the browser RPC channel behind the platform connection settings page.
 * @param ctx - Host Cordis context.
 * @param config - effective configuration.
 * @param fetchImpl - fetch implementation, for tests.
 * @returns the channel handler.
 */
export function createPlatformRpc(ctx: Context, config: PlatformConfig, fetchImpl: typeof fetch = fetch): PlatformRpcHandler {
  const request = createTransport(config, fetchImpl)
  const catalog = createCatalog(config, request)
  return async function handlePlatformRpc(endpoint, payload, signal, peer): Promise<ConnectionRpcHandlerResult> {
    try {
      switch (endpoint) {
        case 'overview':
          return { ok: true, value: platformOverview(config, catalog.billing()) }
        case 'coverage': {
          const session = ctx.get('xiaoshiAuth')?.currentSession()
          if (!session?.token || session.signal.aborted || !isBusinessTenant(session.tenant?.id)) {
            return { ok: true, value: { signedIn: false } }
          }
          const services = coverage(await catalog(wrapSession(session), { force: isObject(payload) && payload.refresh === true }))
          return {
            ok: true,
            value: {
              signedIn: true,
              tenant: session.tenant.id,
              total: services.reduce((sum, row) => sum + row.operations, 0),
              services,
              billing: catalog.billing(),
            },
          }
        }
        case 'check':
          return { ok: true, value: await probeGateway(config, fetchImpl, signal) }
        case 'task.recent':
        case 'resource.scope':
        case 'resource.instances':
        case 'resource.jobs':
        case 'resource.flavors':
        case 'resource.datasets':
        case 'resource.events':
          return { ok: true, value: await readWorkbench(ctx, config.apiserverUrl, request, endpoint, payload, signal, peer) }
        case 'task.observe': {
          const current = ctx.get('xiaoshiAuth')?.currentSession()
          if (!current?.tenant || peer?.principal.kind !== 'owner' || !isObject(payload)
            || payload.tenantId !== current.tenant.id || typeof payload.taskId !== 'string') throw new Error('请切换至任务所属账号及租户')
          if ((payload.owner !== undefined && payload.owner !== current.user.name)
            || (payload.origin !== undefined && payload.origin !== new URL(config.apiserverUrl).origin)) throw new Error('账号或平台已变化')
          const tasks = taskStore(ctx, wrapSession(current, signal), config.apiserverUrl, request)
          return { ok: true, value: await tasks.refresh(payload.taskId) }
        }
        case 'quota.observe':
        case 'billing.quotas': {
          const auth = ctx.get('xiaoshiAuth')
          const session = auth?.surface === 'desktop' ? auth.currentSession() : undefined
          if (peer?.principal.kind !== 'owner' || !session?.token || !isBusinessTenant(session.tenant?.id)) {
            return { ok: false, error: { code: 'xiaoshi-platform/billing-login', message: 'Rune owner session required.', details: {} } }
          }
          if (!isObject(payload) || payload.tenantId !== session.tenant.id) {
            return { ok: false, error: { code: 'xiaoshi-platform/billing-tenant', message: 'Rune tenant changed.', details: {} } }
          }
          const active = { ...wrapSession(session, signal), tenant: session.tenant }
          if (endpoint === 'quota.observe' && (payload.owner !== session.user.name || payload.origin !== new URL(config.apiserverUrl).origin)) {
            throw new Error('账号或平台已变化')
          }
          const value = await readBillingQuotas(active, request, config.billingRefreshIntervalMs)
          return { ok: true, value: endpoint === 'quota.observe' ? quotaReport(active, config.apiserverUrl, value) : value }
        }
        case 'monitoring': {
          const auth = ctx.get('xiaoshiAuth')
          const session = auth?.surface === 'desktop' ? auth.currentSession() : undefined
          if (peer?.principal.kind !== 'owner' || !session?.token || !isBusinessTenant(session.tenant?.id)) {
            return { ok: false, error: { code: 'xiaoshi-platform/monitoring-login', message: 'Rune owner session required.', details: {} } }
          }
          const args = isObject(payload) ? payload : {}
          if (isObject(args.scope) && args.scope.tenant !== session.tenant.id) {
            return { ok: false, error: { code: 'xiaoshi-platform/monitoring-tenant', message: 'Rune tenant changed.', details: {} } }
          }
          return { ok: true, value: await refreshResourceMonitoring(args, wrapSession(session, signal), request) }
        }
        default:
          return {
            ok: false,
            error: {
              code: 'xiaoshi-platform/unknown-endpoint',
              message: `Unknown platform endpoint "${endpoint}".`,
              details: { endpoint: endpoint },
            },
          }
      }
    } catch (error) {
      // The connection contract requires `details`; a failure without it is
      // rejected as an invalid server response instead of reaching the page.
      return {
        ok: false,
        error: {
          code: 'xiaoshi-platform/failed',
          message: error instanceof Error ? error.message : String(error),
          details: { endpoint: endpoint },
        },
      }
    }
  }
}
