/**
 * AIRouter usage, account, and audio operations, Host half.
 *
 * The AIRouter admin API is not the model wire protocol: usage, balance, and
 * audit live under `/api/airouter/v1/...` and are authenticated by IAM. This
 * plugin therefore calls them through the APIServer, which authenticates the
 * caller with IAM and forwards the verified `X-User-ID` to AIRouter.
 *
 * Two consumers share the same readers:
 *
 * - a browser surface, over this plugin's own RPC channel, so the settings page
 *   can show the signed-in user's own numbers;
 * - model-facing tools, which run without a browser Peer and fall back to the
 *   deployment's service credential.
 *
 * @module @xiaoshiai/dsh-airouter
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { ConnectionRpcHandlerResult, PeerScope } from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-tools'
import type { JsonSchemaNode } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import { isObject, toolJsonValue } from '@xiaoshiai/dsh-gateway'
import type { DesktopSession } from '@xiaoshiai/dsh-iam-auth'
import type {} from '@xiaoshiai/dsh-iam-auth'
import { AccountInputError, isAccountEndpoint, runAccountOperation, type TenantSession } from './account.ts'
import { resolveConfig, type AirouterConfig } from './config.ts'
import { createServiceCredential, getJson, type ServiceToken } from './http.ts'
import { mountAirouterModels, type TenantModelAccess } from './models.ts'
import { errorOf, pickAudit, pickUsage, readBalance, readSummary, renderJson, windowQuery } from './usage.ts'
import { channelWindow, operationsMonth, pickChannels, pickOperations } from './dashboards.ts'
import {
  auditReport, balanceReport, channelsReport, operationsReport, presentation, usageReport,
} from './presentation.ts'
import { runVoiceOperation } from './voice.ts'

/** Cordis plugin name. */
export const name = 'xiaoshi-airouter'

/** The Host Connection service provides the RPC carrier the browser half uses. */
export const inject = ['connection']

/** AIRouter configuration; every field is overridable from the bundle patch row. */
export const Config = z.object({
  apiserverUrl: z.string().default('https://rune.exp.xiaoshiai.cn'),
  channel: z.string().default('/xiaoshi-airouter'),
  interval: z.string().default('7d'),
  usagePath: z.string().default('/api/airouter/v1/me/usage/dashboard'),
  auditPath: z.string().default('/api/airouter/v1/me/audit/records'),
  profilePath: z.string().default('/api/airouter/v1/me/profile'),
  balancePath: z.string().default('/api/airouter/v2/tenants/{organization}/me/account'),
  operationsPath: z.string().default('/api/airouter/v1/operations/dashboard'),
  channelDashboardPath: z.string().default('/api/airouter/v1/channel-dashboard'),
  tokenUrlPath: z.string().default('/iam/oauth2/token'),
  scope: z.string().default(''),
  timeoutMs: z.number().default(10000),
  usageTimeoutMs: z.number().default(20000),
  catalogTtlMs: z.number().default(30000),
  serviceToken: z.string(),
  resource: z.string(),
  clientId: z.string(),
  clientSecret: z.string(),
})

/** Validated row configuration; the data-plane base URL is derived, never configured. */
export type Config = Omit<AirouterConfig, 'modelBaseUrl'>

/** JSON tool output schema shared by the three tools. */
const JSON_OUTPUT: JsonSchemaNode = { type: 'object', additionalProperties: true }

/** Credential sources the tools read before falling back to the deployment credential. */
export interface ToolAccessOptions {
  /** Fetch implementation, for tests. */
  readonly fetchImpl?: typeof fetch | undefined
  /** The signed-in user's credential, when a surface holds one. */
  readonly userToken?: (() => string | undefined) | undefined
  /** The live Desktop login, which pins a tool call to its tenant. */
  readonly userSession?: (() => DesktopSession | undefined) | undefined
}

/** One resolved credential for a tool call. */
interface ToolAccess {
  /** Bearer credential, or undefined when no source holds one. */
  token: string | undefined
  /** Tenant the call is pinned to. */
  tenantId?: string | undefined
  /** Cancellation fused with the login lifetime. */
  signal: AbortSignal | undefined
}

/**
 * Tool definitions; they share the readers with the browser surface.
 * @param cfg - effective configuration.
 * @param serviceToken - deployment credential resolver.
 * @param options - fetch implementation and the signed-in credential sources.
 * @returns the AIRouter tools.
 */
function createTools(cfg: AirouterConfig, serviceToken: ServiceToken, {
  fetchImpl, userToken = () => undefined, userSession = () => undefined,
}: ToolAccessOptions = {}): ToolDefinition[] {
  // Prefer the signed-in user's IAM credential (Desktop keeps one per
  // process); a tool call has no browser Peer to look it up by.
  const access = async (signal: AbortSignal | undefined): Promise<ToolAccess> => {
    const session = userSession()
    if (session !== undefined) {
      return {
        token: session.token,
        ...(session.tenant === undefined ? {} : { tenantId: session.tenant.id }),
        signal: signal === undefined ? session.signal : AbortSignal.any([signal, session.signal]),
      }
    }
    return { token: await userToken() ?? await serviceToken({ signal }), signal }
  }

  return [
    {
      name: 'airouter_usage',
      description: 'Read the AIRouter usage summary for the current deployment credential over a 1d/7d/30d window.',
      parameters: {
        type: 'object',
        properties: {
          interval: {
            type: 'string',
            enum: ['24h', '7d', '30d'],
            description: 'Reporting window; defaults to the plugin configuration.',
          },
        },
        additionalProperties: false,
      },
      output: {
        schema: JSON_OUTPUT, render: renderJson,
        presentationMeta: (args, value) => presentation(usageReport(cfg, args, value)),
      },
      async execute(args: unknown, exec: ToolRunContext): Promise<unknown> {
        const input = isObject(args) ? args : {}
        const interval = typeof input.interval === 'string' ? input.interval : cfg.interval
        const { token: credential, tenantId, signal } = await access(exec.signal)
        if (credential === undefined) throw new Error('AIRouter requires XIAOSHI_DSH_SERVICE_TOKEN or IAM client credentials')
        const query = new URLSearchParams(windowQuery(interval))
        if (tenantId !== undefined) query.set('tenantId', tenantId)
        const usage = await getJson(cfg, `${cfg.usagePath}?${query}`, {
          token: credential, signal, fetchImpl,
        })
        return toolJsonValue(pickUsage(usage))
      },
    },
    {
      name: 'airouter_balance',
      description: 'Read the AIRouter billing balance for the selected tenant.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        schema: JSON_OUTPUT, render: renderJson,
        presentationMeta: (_args, value) => presentation(balanceReport(value)),
      },
      async execute(_args: unknown, exec: ToolRunContext): Promise<unknown> {
        const { token: credential, tenantId, signal } = await access(exec.signal)
        if (credential === undefined) throw new Error('AIRouter requires XIAOSHI_DSH_SERVICE_TOKEN or IAM client credentials')
        const balance = await readBalance(cfg, { tenantId, token: credential, signal, fetchImpl })
        if (balance.available === false && balance.reason === 'not-configured') {
          throw new Error('No AIRouter billing account is available. Select a tenant with billing enabled.')
        }
        return toolJsonValue(balance)
      },
    },
    {
      name: 'airouter_audit',
      description: 'List recent AIRouter audit records (model, result, tokens, cost) for the deployment credential.',
      parameters: {
        type: 'object',
        properties: {
          page: { type: 'integer', description: 'One-based page number; defaults to 1.' },
          pageSize: { type: 'integer', description: 'Records per page, at most 50; defaults to 20.' },
          model: { type: 'string', description: 'Only records for this model id.' },
        },
        additionalProperties: false,
      },
      output: {
        schema: JSON_OUTPUT, render: renderJson,
        presentationMeta: (args, value) => presentation(auditReport(args, value)),
      },
      async execute(args: unknown, exec: ToolRunContext): Promise<unknown> {
        const input = isObject(args) ? args : {}
        const { token: credential, tenantId, signal } = await access(exec.signal)
        if (credential === undefined) throw new Error('AIRouter requires XIAOSHI_DSH_SERVICE_TOKEN or IAM client credentials')
        const page = typeof input.page === 'number' && Number.isInteger(input.page) && input.page > 0 ? input.page : 1
        const requested = input.pageSize
        const pageSize = typeof requested === 'number' && Number.isInteger(requested) && requested > 0
          ? Math.min(requested, 50)
          : 20
        const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
        if (tenantId !== undefined) query.set('tenantId', tenantId)
        if (typeof input.model === 'string' && input.model !== '') query.set('model', input.model)
        const audit = await getJson(cfg, `${cfg.auditPath}?${query}`, {
          token: credential, signal, fetchImpl,
        })
        return toolJsonValue(pickAudit(audit))
      },
    },
    {
      name: 'airouter_operations',
      description: 'Read the AIRouter operations dashboard for one calendar month: users, tokens, payable and recharge amounts, subscribers, daily trend, and top models, apps, and tools.',
      parameters: {
        type: 'object',
        properties: {
          month: {
            type: 'string',
            pattern: '^\\d{4}-(?:0[1-9]|1[0-2])$',
            description: 'Calendar month in YYYY-MM; defaults to the current month in UTC+8.',
          },
        },
        additionalProperties: false,
      },
      output: {
        schema: JSON_OUTPUT, render: renderJson,
        presentationMeta: (_args, value) => presentation(operationsReport(value)),
      },
      async execute(args: unknown, exec: ToolRunContext): Promise<unknown> {
        const input = isObject(args) ? args : {}
        const month = operationsMonth(input)
        const { token: credential, signal } = await access(exec.signal)
        if (credential === undefined) throw new Error('AIRouter requires XIAOSHI_DSH_SERVICE_TOKEN or IAM client credentials')
        const query = new URLSearchParams({ month })
        const dashboard = await getJson(cfg, `${cfg.operationsPath}?${query}`, {
          token: credential, signal, fetchImpl,
        })
        const projected = pickOperations(dashboard, month)
        if (projected === undefined) throw new Error('AIRouter returned an invalid operations dashboard')
        return toolJsonValue(projected)
      },
    },
    {
      name: 'airouter_channels',
      description: 'Read the AIRouter channel dashboard for a time window up to 7 days: channel status counts, routing, per-model options, and per-channel traffic, success, latency, and token metrics.',
      parameters: {
        type: 'object',
        properties: {
          range: {
            type: 'string',
            enum: ['1h', '6h', '24h', '7d'],
            description: 'Sliding window when from and to are omitted; defaults to 1h.',
          },
          from: {
            type: 'string',
            description: 'Inclusive ISO datetime start; requires to and must be within 7 days of it.',
          },
          to: {
            type: 'string',
            description: 'Inclusive ISO datetime end; requires from.',
          },
          model: {
            type: 'string',
            description: 'Only report metrics for this model id.',
          },
        },
        additionalProperties: false,
      },
      output: {
        schema: JSON_OUTPUT, render: renderJson,
        presentationMeta: (_args, value) => presentation(channelsReport(value)),
      },
      async execute(args: unknown, exec: ToolRunContext): Promise<unknown> {
        const input = isObject(args) ? args : {}
        const window = channelWindow(input)
        const { token: credential, signal } = await access(exec.signal)
        if (credential === undefined) throw new Error('AIRouter requires XIAOSHI_DSH_SERVICE_TOKEN or IAM client credentials')
        const query = new URLSearchParams({ from: window.from, to: window.to })
        if (window.model !== undefined) query.set('model', window.model)
        const dashboard = await getJson(cfg, `${cfg.channelDashboardPath}?${query}`, {
          token: credential, signal, fetchImpl,
        })
        const projected = pickChannels(dashboard, window)
        if (projected === undefined) throw new Error('AIRouter returned an invalid channel dashboard')
        return toolJsonValue(projected)
      },
    },
  ]
}

/**
 * One RPC reply for a refused request.
 * @param code - stable refusal code.
 * @param message - human-readable refusal.
 * @returns the RPC failure result.
 */
function deny(code: string, message: string): ConnectionRpcHandlerResult {
  return { ok: false, error: { code, message, details: {} } }
}

/**
 * Read the HTTP status of a rejected upstream value.
 * @param error - rejected value.
 * @returns the status, or undefined when the value carries none.
 */
function statusOf(error: unknown): number | undefined {
  return isObject(error) && typeof error.status === 'number' ? error.status : undefined
}

/** Construction options of the browser RPC handler. */
export interface RpcHandlerOptions {
  /** Fetch implementation, for tests. */
  readonly fetchImpl?: typeof fetch | undefined
  /** Read the mounted AIRouter models and current key for Settings. */
  readonly modelAccess: () => TenantModelAccess | undefined
}

/** The browser RPC channel handler. */
export type AirouterRpcHandler = (
  endpoint: string,
  payload: unknown,
  signal: AbortSignal | undefined,
  peer: PeerScope | undefined,
) => Promise<ConnectionRpcHandlerResult>

/**
 * Build the browser RPC channel handler.
 * @param ctx - Host Cordis context.
 * @param cfg - effective configuration.
 * @param options - detailed tenant catalog reader and optional fetch override.
 * @returns the channel handler.
 */
function createRpcHandler(
  ctx: Context,
  cfg: AirouterConfig,
  { fetchImpl, modelAccess }: RpcHandlerOptions,
): AirouterRpcHandler {
  return async function handleRpc(endpoint, payload, signal, peer): Promise<ConnectionRpcHandlerResult> {
    if (peer === undefined || peer.principal?.kind !== 'owner') {
      return deny('xiaoshi-airouter/forbidden', 'AIRouter requests require a signed-in owner session.')
    }
    const auth = ctx.get('xiaoshiAuth')
    const session = auth?.surface === 'desktop' ? auth.currentSession() : undefined
    const token = session?.token ?? auth?.tokenForPeer(peer.id)
    const tenantId = session?.tenant?.id
    if (session !== undefined) signal = signal === undefined ? session.signal : AbortSignal.any([signal, session.signal])
    if (token === undefined) {
      return deny('xiaoshi-airouter/no-credential', 'No IAM credential is available for this request.')
    }
    const params = isObject(payload) ? payload : {}
    const voice = ['voice.models', 'voice.speech', 'voice.transcribe'].includes(endpoint)
    try {
      if (isAccountEndpoint(endpoint) || voice) {
        if (session === undefined || tenantId === undefined) {
          return deny('xiaoshi-airouter/no-tenant', 'Select a tenant to use AIRouter account settings.')
        }
        if (params.tenantId !== undefined && params.tenantId !== tenantId) {
          return deny('xiaoshi-airouter/scope-changed', 'The selected tenant changed. Reopen Settings and try again.')
        }
        const tenantSession = session as TenantSession
        const value = voice
          ? await runVoiceOperation(cfg, tenantSession, endpoint, params, signal,
            (config, path, options) => getJson(config, path, { ...options, fetchImpl }), fetchImpl)
          : await runAccountOperation(tenantSession, cfg.apiserverUrl, endpoint, params,
            (path, options) => getJson(cfg, path, { ...options, token: tenantSession.token, signal, fetchImpl }),
            async () => modelAccess()?.currentKey(tenantSession).catch(() => undefined))
        signal?.throwIfAborted()
        if (endpoint === 'keys.enable' || endpoint === 'keys.disable') {
          ctx.emit('xiaoshi-airouter/keys-updated')
        }
        return { ok: true, value }
      }
      switch (endpoint) {
        case 'summary': {
          const interval = typeof params.interval === 'string' ? params.interval : cfg.interval
          const user = ctx.get('xiaoshiAuth')?.userForPeer(peer.id) ?? null
          return {
            ok: true,
            value: await readSummary(ctx, cfg, {
              token, interval, signal, fetchImpl, user, tenantId, includeBalance: params.includeBalance !== false,
            }),
          }
        }
        case 'usage': {
          const interval = typeof params.interval === 'string' ? params.interval : cfg.interval
          const query = new URLSearchParams(windowQuery(interval))
          if (tenantId !== undefined) query.set('tenantId', tenantId)
          return {
            ok: true,
            value: pickUsage(await getJson(cfg, `${cfg.usagePath}?${query}`, { token, signal, fetchImpl })),
          }
        }
        case 'audit': {
          const page = typeof params.page === 'number' && Number.isInteger(params.page) && params.page > 0 ? params.page : 1
          const requested = params.pageSize
          const pageSize = typeof requested === 'number' && Number.isInteger(requested) && requested > 0
            ? Math.min(requested, 50)
            : 20
          const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
          if (tenantId !== undefined) query.set('tenantId', tenantId)
          return {
            ok: true,
            value: pickAudit(await getJson(cfg, `${cfg.auditPath}?${query}`, { token, signal, fetchImpl })),
          }
        }
        case 'balance':
          return { ok: true, value: await readBalance(cfg, { tenantId, token, signal, fetchImpl }) }
        case 'models': {
          if (session === undefined || tenantId === undefined) {
            return deny('xiaoshi-airouter/no-tenant', 'Select a tenant to list AIRouter models.')
          }
          const access = modelAccess()
          if (access === undefined) throw new Error('The AIRouter model catalog is unavailable.')
          const models = await access.listModels(session as TenantSession, signal)
          return {
            ok: true,
            value: models.map(
              ({ id, name, inputModalities, badge, wireId, channel, preferred, contextWindow, maxTokens }) =>
                ({ id, name, inputModalities, badge, wireId, channel, preferred, contextWindow, maxTokens })),
          }
        }
        case 'profile':
          return { ok: true, value: { user: ctx.get('xiaoshiAuth')?.userForPeer(peer.id) ?? null } }
        default:
          return deny('xiaoshi-airouter/unknown-endpoint', `Unknown AIRouter endpoint "${String(endpoint)}".`)
      }
    } catch (error) {
      if (error instanceof AccountInputError) return deny('xiaoshi-airouter/invalid-input', error.message)
      const status = statusOf(error)
      if ((isAccountEndpoint(endpoint) || voice) && status !== undefined && Number.isInteger(status)) {
        return {
          ok: false,
          error: { code: 'xiaoshi-airouter/upstream', message: errorOf(error), details: { status } },
        }
      }
      return deny('xiaoshi-airouter/upstream', errorOf(error))
    }
  }
}

/**
 * Mount the AIRouter console.
 * @param ctx - Host Cordis context.
 * @param config - bundle row configuration.
 */
export function apply(ctx: Context, config: Config): void {
  const cfg = resolveConfig(config)
  const serviceToken = createServiceCredential(cfg)
  let modelAccess: TenantModelAccess | undefined
  const rpc = createRpcHandler(ctx, cfg, { modelAccess: () => modelAccess })

  // The RPC carrier registers its route on the WebServer, so the channel is
  // opened in a scope that injects it; a profile without a WebServer keeps the
  // tools but has no browser surface.
  ctx.inject(['connection', 'webServer'], (scope) => {
    scope.effect(() => {
      const dispose = scope.connection.rpc.handle(cfg.channel, rpc)
      return () => {
        void dispose().catch(() => {})
      }
    }, 'xiaoshi-airouter: rpc channel')
  })

  ctx.inject(['llm', 'agentDefaultModel', 'xiaoshiAuth'], (scope) => {
    if (scope.xiaoshiAuth.surface !== 'desktop') return
    modelAccess = mountAirouterModels(scope, cfg, { getJson })
    return () => { modelAccess = undefined }
  })

  ctx.inject(['tools'], (toolsCtx) => {
    for (const definition of createTools(cfg, serviceToken, {
      userToken: () => ctx.get('xiaoshiAuth')?.currentToken(),
      userSession: () => ctx.get('xiaoshiAuth')?.currentSession(),
    })) {
      toolsCtx.effect(() => toolsCtx.tools.register(definition), `xiaoshi-airouter: ${definition.name}`)
    }
  })
}

export { AccountInputError } from './account.ts'
export type { TenantSession } from './account.ts'
export type { AirouterConfig } from './config.ts'
export { UpstreamError } from './http.ts'
export type { GetJson, GetJsonOptions, ServiceToken } from './http.ts'
export type { AirouterModelInfo, ModelRoute } from './models.ts'
export type { AuditSummary, BalanceResult, SummaryResult, UsageSummary } from './usage.ts'
export { VoiceUpstreamError } from './voice.ts'
export type { VoiceRoute } from './voice.ts'
