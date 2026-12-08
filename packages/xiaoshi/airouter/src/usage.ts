/** Usage, audit, and balance readers shared by the browser surface and the model-facing tools. */

import { isObject } from '@xiaoshiai/dsh-gateway'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { AirouterConfig } from './config.ts'
import { getJson, UpstreamError, type GetJsonOptions } from './http.ts'

/** Hours covered by each supported reporting window. */
const WINDOW_HOURS = new Map<string, number>([['24h', 24], ['1d', 24], ['7d', 168], ['30d', 720]])

/** One shared time cut, so the dashboard and audit reads agree. */
export type WindowQuery = {
  /** Inclusive start of the window, as an ISO timestamp. */
  start: string
  /** Inclusive end of the window, as an ISO timestamp. */
  end: string
  /** Bucket size the upstream should aggregate by. */
  interval: string
}

/**
 * Share one time cut between the dashboard and audit requests.
 * @param window - reporting window name.
 * @param now - current time in milliseconds.
 * @returns the start, end, and bucket of the window.
 * @throws When the window is not one AIRouter supports.
 */
export function windowQuery(window: string, now: number = Date.now()): WindowQuery {
  const hours = WINDOW_HOURS.get(window)
  if (hours === undefined) throw new Error('Unsupported AIRouter usage window')
  return {
    start: new Date(now - hours * 3600_000).toISOString(),
    end: new Date(now).toISOString(),
    interval: hours === 24 ? 'hour' : 'day',
  }
}

/**
 * Select existing, enabled AIRouter tokens that have not expired.
 * @param profile - the signed-in profile body.
 * @param now - current time in milliseconds.
 * @returns the usable key records.
 */
export function enabledKeys(profile: unknown, now: number = Date.now()): Record<string, unknown>[] {
  const keys = isObject(profile) && Array.isArray(profile.apiKeys) ? profile.apiKeys : []
  return keys.filter((key): key is Record<string, unknown> => {
    if (!isObject(key)) return false
    const apiKey = key.apiKey
    if (typeof apiKey !== 'string' || !apiKey.startsWith('sk-')) return false
    if (key.enabled !== true) return false
    const expiresAt = key.expiresAt
    return !(typeof expiresAt === 'number' && expiresAt > 0) || expiresAt * 1000 > now
  })
}

/**
 * Resolve a billing tenant only when the user has a single eligible tenant.
 * @param profile - the signed-in profile body.
 * @returns the tenant id, or undefined when the choice is ambiguous.
 */
export function billingOrganization(profile: unknown): string | undefined {
  const tenants = new Set(enabledKeys(profile).map(key => key.tenantId).filter((id): id is string => typeof id === 'string' && id !== ''))
  const only = tenants.values().next().value
  return tenants.size === 1 && typeof only === 'string' ? only : undefined
}

/** The subset of a usage dashboard the console renders. */
export interface UsageSummary {
  /** Bucket size the upstream aggregated by. */
  interval?: string | undefined
  /** Requests in the window. */
  requestCount?: number | undefined
  /** Successful requests. */
  successCount?: number | undefined
  /** Failed requests. */
  failureCount?: number | undefined
  /** Total tokens across the window. */
  totalTokens?: number | undefined
  /** Prompt tokens. */
  promptTokens?: number | undefined
  /** Completion tokens. */
  completionTokens?: number | undefined
  /** Billed amount. */
  costAmount?: number | undefined
  /** Currency of {@link costAmount}. */
  costCurrency: string
  /** Failure ratio in the window. */
  errorRate?: number | undefined
  /** Mean latency in milliseconds. */
  averageLatencyMillis?: number | undefined
  /** 95th-percentile latency in milliseconds. */
  p95LatencyMillis?: number | undefined
}

/**
 * Project a usage dashboard onto the fields the console renders.
 * @param value - the dashboard body.
 * @returns the projected summary.
 * @throws When the upstream returned no countable summary.
 */
export function pickUsage(value: unknown): UsageSummary {
  const summary = isObject(value) ? value.summary : undefined
  if (!isObject(summary) || !Number.isFinite(summary.requestCount)) {
    throw new Error('AIRouter returned an invalid usage dashboard')
  }
  const number = (key: string): number | undefined => {
    const entry = summary[key]
    return typeof entry === 'number' && Number.isFinite(entry) ? entry : undefined
  }
  return {
    interval: isObject(value) && typeof value.interval === 'string' ? value.interval : undefined,
    requestCount: number('requestCount'),
    successCount: number('successCount'),
    failureCount: number('failureCount'),
    totalTokens: number('totalTokens'),
    promptTokens: number('promptTokens'),
    completionTokens: number('completionTokens'),
    costAmount: number('costAmount'),
    costCurrency: typeof summary.costCurrency === 'string' ? summary.costCurrency : 'CNY',
    errorRate: number('errorRate'),
    averageLatencyMillis: number('averageLatencyMillis'),
    p95LatencyMillis: number('p95LatencyMillis'),
  }
}

/** One projected audit record. */
export type AuditItem = Record<string, unknown>

/** The subset of one audit page the console renders. */
export interface AuditSummary {
  /** Total records the upstream reports for the window. */
  total: number
  /** At most the first 50 records of the page. */
  items: AuditItem[]
}

/**
 * Project one audit page onto the fields the console renders.
 * @param value - the audit page body.
 * @returns the projected page.
 */
export function pickAudit(value: unknown): AuditSummary {
  const items: unknown[] = isObject(value) && Array.isArray(value.items) ? value.items : []
  const total = isObject(value) && typeof value.total === 'number' && Number.isFinite(value.total)
    ? value.total
    : items.length
  return {
    total,
    items: items.slice(0, 50).map((item) => {
      const record = isObject(item) ? item : {}
      return {
        id: record.id,
        createdAt: record.createdAt,
        model: record.model,
        provider: record.provider,
        result: record.result,
        statusCode: record.statusCode,
        totalTokens: record.totalTokens,
        promptTokens: record.promptTokens,
        completionTokens: record.completionTokens,
        costAmount: record.costAmount,
        costCurrency: record.costCurrency,
        latencyMillis: record.latencyMillis,
        tokenName: record.tokenName,
        username: record.username,
      }
    }),
  }
}

/** One balance reader result; an unconfigured organization is not an error. */
export interface BalanceResult {
  /** Whether a billing account answered. */
  available: boolean
  /** Why no balance is available. */
  reason?: string | undefined
  /** Billing organization that answered. */
  organization?: string | undefined
  /** Currency the amounts are denominated in. */
  currency?: unknown
  /** Prepaid balance in micro-units. */
  prepaidMicros?: number | undefined
  /** Spendable balance in micro-units. */
  availableMicros?: number | undefined
  /** Outstanding amount in micro-units. */
  outstandingMicros?: number | undefined
}

/**
 * Parse one decimal amount into micro-units.
 * @param amount - upstream decimal string.
 * @returns the amount in micro-units, or undefined when the string is not a bounded decimal.
 */
function toMicros(amount: unknown): number | undefined {
  return typeof amount === 'string' && /^-?\d+(?:\.\d{1,6})?$/.test(amount)
    ? Math.round(Number(amount) * 1_000_000)
    : undefined
}

/** Options of one balance read. */
export interface ReadBalanceOptions extends GetJsonOptions {
  /** Billing tenant to read; omitted resolves the single eligible tenant. */
  readonly tenantId?: string | undefined
}

/**
 * Read the billing balance of one tenant.
 * @param cfg - effective configuration.
 * @param options - credential, cancellation, and tenant.
 * @returns the balance, or an unavailable result when billing is not configured.
 */
export async function readBalance(cfg: AirouterConfig, options: ReadBalanceOptions = {}): Promise<BalanceResult> {
  const { tenantId, token, signal, fetchImpl = fetch } = options
  const organization = tenantId ?? billingOrganization(await getJson(cfg, cfg.profilePath, { token, signal, fetchImpl }))
  if (organization === undefined) return { available: false, reason: 'not-configured' }
  const path = cfg.balancePath.replace('{organization}', encodeURIComponent(organization))
  try {
    const value = await getJson(cfg, path, { token, signal, fetchImpl })
    if (!isObject(value)) throw new Error('AIRouter returned an invalid billing balance')
    if (value.billingOpened === false) return { available: false, reason: 'not-configured' }
    const availableMicros = toMicros(value.availableBalance)
    if (availableMicros === undefined || !Number.isSafeInteger(availableMicros)) {
      throw new Error('AIRouter returned an invalid billing balance')
    }
    return {
      available: true,
      organization,
      currency: value.currency,
      prepaidMicros: toMicros(value.balance),
      availableMicros,
      outstandingMicros: toMicros(value.outstanding),
    }
  } catch (error) {
    if (error instanceof UpstreamError && (error.status === 404 || error.status === 501)) {
      return { available: false, reason: 'unsupported' }
    }
    throw error
  }
}

/**
 * One bounded upstream error string.
 * @param error - rejected value from an upstream call.
 * @returns a message that never carries a stack.
 */
export function errorOf(error: unknown): string {
  if (error instanceof UpstreamError) return `${error.status}: ${error.message}`
  return error instanceof Error ? error.message : 'upstream request failed'
}

/** One independent section of the summary read. */
interface Section<T> {
  value?: T | undefined
  error?: string | undefined
  timeout?: boolean | undefined
}

/**
 * Settle one section into a value or a bounded failure.
 * @param promise - the section read.
 * @returns the section result; one failure never hides the others.
 */
async function section<T>(promise: Promise<T>): Promise<Section<T>> {
  try {
    return { value: await promise }
  } catch (error) {
    return { error: errorOf(error), timeout: error instanceof Error && error.name === 'TimeoutError' }
  }
}

/** Options of one summary read. */
export interface ReadSummaryOptions {
  /** Bearer credential for the reads. */
  readonly token?: string | undefined
  /** Reporting window; defaults to the configured one. */
  readonly interval?: string | undefined
  /** Caller-owned cancellation. */
  readonly signal?: AbortSignal | undefined
  /** Fetch implementation, for tests. */
  readonly fetchImpl?: typeof fetch | undefined
  /** IAM profile of the signed-in user, shown beside the numbers. */
  readonly user?: unknown
  /** Billing tenant to read. */
  readonly tenantId?: string | undefined
  /** Whether the balance section is read at all. */
  readonly includeBalance?: boolean | undefined
}

/** One combined AIRouter summary. */
export interface SummaryResult {
  /** Reporting window the sections were read over. */
  interval: string
  /** IAM profile of the signed-in user, when the caller supplied one. */
  user: unknown
  /** Usage dashboard, or null when that section failed. */
  usage: UsageSummary | null
  /** Audit page, or null when that section failed. */
  audit: AuditSummary | null
  /** Balance, or null when that section failed or was skipped. */
  balance: BalanceResult | null
  /** Distinct section failures joined into one string. */
  error: string | null
  /** Whether every failed section timed out. */
  timedOut?: boolean | undefined
}

/**
 * Read independent AIRouter usage, audit, and optional balance sections.
 * @param _ctx - Host context; unused, kept so callers can pass one uniformly.
 * @param cfg - effective configuration.
 * @param options - credential, window, tenant, and section selection.
 * @returns the combined summary; one failed section never fails the others.
 */
export async function readSummary(_ctx: unknown, cfg: AirouterConfig, options: ReadSummaryOptions = {}): Promise<SummaryResult> {
  const {
    token, interval = cfg.interval, signal, fetchImpl = fetch, user = null, tenantId, includeBalance = true,
  } = options
  const { start, end, interval: bucket } = windowQuery(interval)
  const tenant = tenantId === undefined ? {} : { tenantId }
  const analytics: AirouterConfig = { ...cfg, timeoutMs: cfg.usageTimeoutMs }
  const emptyBalance: Section<BalanceResult> = {}
  const [usage, audit, balance] = await Promise.all([
    section(getJson(analytics, `${cfg.usagePath}?${new URLSearchParams({ start, end, interval: bucket, ...tenant })}`, { token, signal, fetchImpl })
      .then(raw => ({ ...pickUsage(raw), interval }))),
    section(getJson(analytics, `${cfg.auditPath}?${new URLSearchParams({ start, end, page: '1', pageSize: '10', ...tenant })}`, { token, signal, fetchImpl })
      .then(pickAudit)),
    includeBalance ? section(readBalance(cfg, { tenantId, token, signal, fetchImpl })) : Promise.resolve(emptyBalance),
  ])
  signal?.throwIfAborted()
  const failures = [usage, audit, balance].filter(entry => entry.error !== undefined)
  return {
    interval,
    user,
    usage: usage.value ?? null,
    audit: audit.value ?? null,
    balance: balance.value ?? null,
    error: [...new Set(failures.map(entry => entry.error))].join(' · ') || null,
    ...(failures.length > 0 && failures.every(entry => entry.timeout === true) ? { timedOut: true } : {}),
  }
}

/**
 * Render a JSON result as one bounded text block.
 * @param _args - the tool arguments; unused.
 * @param value - the canonical tool value.
 * @returns one text block, truncated past 20,000 characters.
 */
export function renderJson(_args: unknown, value: JsonValue): ContentBlock[] {
  const text = JSON.stringify(value, null, 2)
  return [{ type: 'text', text: text.length > 20000 ? `${text.slice(0, 20000)}\n… (truncated)` : text }]
}
