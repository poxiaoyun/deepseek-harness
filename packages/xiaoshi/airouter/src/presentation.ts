/** Builders turning tool arguments and projected results into recorded card reports. */

import { isObject } from '@xiaoshiai/dsh-gateway'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { AirouterConfig } from './config.ts'
import { channelWindow, operationsMonth, pickChannels, pickOperations } from './dashboards.ts'
import {
  AIROUTER_PRESENTATION,
  type AirouterAuditRow,
  type AirouterReport,
  type AirouterUsageSummary,
} from './report.ts'
import { windowQuery } from './usage.ts'

function numberAt(value: Record<string, unknown>, key: string): number | undefined {
  const entry = value[key]
  return typeof entry === 'number' && Number.isFinite(entry) ? entry : undefined
}

function usageSummaryOf(value: unknown): AirouterUsageSummary | undefined {
  if (!isObject(value)) return undefined
  if (typeof value.requestCount !== 'number' && typeof value.totalTokens !== 'number') return undefined
  return {
    requestCount: numberAt(value, 'requestCount'),
    successCount: numberAt(value, 'successCount'),
    failureCount: numberAt(value, 'failureCount'),
    totalTokens: numberAt(value, 'totalTokens'),
    promptTokens: numberAt(value, 'promptTokens'),
    completionTokens: numberAt(value, 'completionTokens'),
    costAmount: numberAt(value, 'costAmount'),
    costCurrency: typeof value.costCurrency === 'string' ? value.costCurrency : 'CNY',
    errorRate: numberAt(value, 'errorRate'),
    averageLatencyMillis: numberAt(value, 'averageLatencyMillis'),
    p95LatencyMillis: numberAt(value, 'p95LatencyMillis'),
  }
}

/**
 * Build the usage card report from one `airouter_usage` result.
 * @param cfg - effective configuration.
 * @param args - tool arguments that selected the interval.
 * @param value - projected usage summary returned by the tool.
 * @returns the report, or undefined when the result is not a usage summary.
 */
export function usageReport(cfg: AirouterConfig, args: unknown, value: unknown): AirouterReport | undefined {
  const summary = usageSummaryOf(value)
  if (summary === undefined) return undefined
  const input = isObject(args) ? args : {}
  const interval = typeof input.interval === 'string' ? input.interval : cfg.interval
  let window
  try {
    const query = windowQuery(interval)
    window = { start: query.start, end: query.end }
  } catch {
    window = undefined
  }
  return {
    kind: 'usage',
    at: Date.now(),
    interval,
    ...(window === undefined ? {} : { window }),
    summary,
  }
}

function auditRowOf(value: unknown): AirouterAuditRow | undefined {
  if (!isObject(value)) return undefined
  const id = typeof value.id === 'string' || typeof value.id === 'number' ? value.id : undefined
  return {
    ...(id === undefined ? {} : { id }),
    ...(typeof value.createdAt === 'string' ? { createdAt: value.createdAt } : {}),
    ...(typeof value.model === 'string' ? { model: value.model } : {}),
    ...(typeof value.provider === 'string' ? { provider: value.provider } : {}),
    ...(typeof value.result === 'string' ? { result: value.result } : {}),
    ...(numberAt(value, 'statusCode') === undefined ? {} : { statusCode: numberAt(value, 'statusCode') }),
    ...(numberAt(value, 'totalTokens') === undefined ? {} : { totalTokens: numberAt(value, 'totalTokens') }),
    ...(numberAt(value, 'promptTokens') === undefined ? {} : { promptTokens: numberAt(value, 'promptTokens') }),
    ...(numberAt(value, 'completionTokens') === undefined ? {} : { completionTokens: numberAt(value, 'completionTokens') }),
    ...(numberAt(value, 'costAmount') === undefined ? {} : { costAmount: numberAt(value, 'costAmount') }),
    ...(typeof value.costCurrency === 'string' ? { costCurrency: value.costCurrency } : {}),
    ...(numberAt(value, 'latencyMillis') === undefined ? {} : { latencyMillis: numberAt(value, 'latencyMillis') }),
    ...(typeof value.tokenName === 'string' ? { tokenName: value.tokenName } : {}),
    ...(typeof value.username === 'string' ? { username: value.username } : {}),
  }
}

/**
 * Build the audit card report from one `airouter_audit` result.
 * @param args - tool arguments selecting the page.
 * @param value - projected audit page returned by the tool.
 * @returns the report, or undefined when the result carries no record list.
 */
export function auditReport(args: unknown, value: unknown): AirouterReport | undefined {
  if (!isObject(value) || !Array.isArray(value.items)) return undefined
  const input = isObject(args) ? args : {}
  const page = typeof input.page === 'number' && Number.isInteger(input.page) && input.page > 0 ? input.page : 1
  const requested = input.pageSize
  const pageSize = typeof requested === 'number' && Number.isInteger(requested) && requested > 0 ? Math.min(requested, 50) : 20
  const items = value.items.slice(0, 50).map(auditRowOf).filter((item): item is AirouterAuditRow => item !== undefined)
  const total = numberAt(value, 'total') ?? items.length
  return { kind: 'audit', at: Date.now(), page, pageSize, total, items }
}

/**
 * Build the balance card report from one `airouter_balance` result.
 * @param value - projected balance result returned by the tool.
 * @returns the report, or undefined when availability is missing.
 */
export function balanceReport(value: unknown): AirouterReport | undefined {
  if (!isObject(value) || typeof value.available !== 'boolean') return undefined
  return {
    kind: 'balance',
    at: Date.now(),
    available: value.available,
    ...(typeof value.reason === 'string' ? { reason: value.reason } : {}),
    ...(typeof value.organization === 'string' ? { organization: value.organization } : {}),
    ...(typeof value.currency === 'string' ? { currency: value.currency } : {}),
    ...(numberAt(value, 'prepaidMicros') === undefined ? {} : { prepaidMicros: numberAt(value, 'prepaidMicros') }),
    ...(numberAt(value, 'availableMicros') === undefined ? {} : { availableMicros: numberAt(value, 'availableMicros') }),
    ...(numberAt(value, 'outstandingMicros') === undefined ? {} : { outstandingMicros: numberAt(value, 'outstandingMicros') }),
  }
}

/**
 * Build the operations card report from one Boss read.
 * @param value - projected operations payload returned by the tool.
 * @returns the report, or undefined when the result carries no month.
 */
export function operationsReport(value: unknown): AirouterReport | undefined {
  if (!isObject(value)) return undefined
  const month = typeof value.month === 'string' ? value.month : ''
  const data = pickOperations(value, month)
  return data === undefined ? undefined : { kind: 'operations', at: Date.now(), ...data }
}

/**
 * Build the channel card report from one Boss read.
 * @param value - projected channel dashboard payload returned by the tool.
 * @returns the report, or undefined when the payload cannot be projected.
 */
export function channelsReport(value: unknown): AirouterReport | undefined {
  if (!isObject(value)) return undefined
  const from = typeof value.from === 'string' ? value.from : ''
  const to = typeof value.to === 'string' ? value.to : ''
  const model = typeof value.model === 'string' ? value.model : undefined
  const data = pickChannels(value, { from, to, ...(model === undefined ? {} : { model }) })
  return data === undefined ? undefined : { kind: 'channels', at: Date.now(), ...data }
}

/**
 * Wrap one report as the tool presentation metadata recorded on the result event.
 * @param report - card report, when the result is displayable.
 * @returns metadata for the conversation event, or null for unprojectable results.
 */
export function presentation(report: AirouterReport | undefined): JsonValue {
  return report === undefined ? null : { kind: AIROUTER_PRESENTATION, report: report as unknown as JsonValue }
}

/** Pure formatting for the optional Boss plugin. No requests or credentials. */
export const bossCards = {
  prepare(action: string, args: unknown) {
    if (action === 'airouter.operations') {
      const month = operationsMonth(args)
      return { query: { month }, project: (data: unknown) => pickOperations(data, month) }
    }
    if (action === 'airouter.channelDashboard') {
      const window = channelWindow(args)
      return { query: window, project: (data: unknown) => pickChannels(data, window) }
    }
    return undefined
  },
  present(action: string, data: unknown) {
    if (action === 'airouter.operations') return presentation(operationsReport(data))
    if (action === 'airouter.channelDashboard') return presentation(channelsReport(data))
    return null
  },
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Query formatting and bounded card projections for Rune Boss. */
    runeAirouterCards: typeof bossCards
  }
}
