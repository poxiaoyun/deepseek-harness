/** Query windows and bounded projections for the AIRouter operations and channel dashboards. */

import { isObject } from '@xiaoshiai/dsh-gateway'
import type {
  AirouterChannelModel,
  AirouterChannelsData,
  AirouterChannelRow,
  AirouterChannelRouting,
  AirouterChannelSummary,
  AirouterOperationsApp,
  AirouterOperationsData,
  AirouterOperationsDay,
  AirouterOperationsModel,
  AirouterOperationsTool,
} from './report.ts'

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
const MONTH_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])$/
const RANGE_MS = new Map<string, number>([
  ['1h', 60 * 60 * 1000],
  ['6h', 6 * 60 * 60 * 1000],
  ['24h', 24 * 60 * 60 * 1000],
  ['7d', 7 * 24 * 60 * 60 * 1000],
])
const MAX_CHANNEL_SPAN_MS = 7 * 24 * 60 * 60 * 1000
const MAX_OPERATIONS_DAYS = 62
const MAX_RANKING_ROWS = 10
const MAX_CHANNEL_ROWS = 50
const MAX_MODEL_ROWS = 50

/** Resolved window for one channel dashboard read. */
export interface ChannelWindow {
  /** Inclusive start of the window, as an ISO timestamp. */
  readonly from: string
  /** Inclusive end of the window, as an ISO timestamp. */
  readonly to: string
  /** Model id the dashboard is filtered to, when requested. */
  readonly model?: string | undefined
}

function stringAt(value: Record<string, unknown>, key: string): string | undefined {
  const entry = value[key]
  return typeof entry === 'string' && entry !== '' ? entry : undefined
}

function numberAt(value: Record<string, unknown>, key: string): number | undefined {
  const entry = value[key]
  return typeof entry === 'number' && Number.isFinite(entry) ? entry : undefined
}

function stringsAt(value: Record<string, unknown>, key: string): string[] | undefined {
  const entry = value[key]
  if (!Array.isArray(entry)) return undefined
  const items = entry.filter((item): item is string => typeof item === 'string' && item !== '')
  return items.length === 0 ? undefined : items
}

function isoAt(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${field} must be an ISO datetime string`)
  }
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) throw new Error(`${field} must be an ISO datetime string`)
  return new Date(parsed).toISOString()
}

/**
 * Resolve the calendar month an operations dashboard read should request.
 * @param args - tool arguments.
 * @param now - current time in milliseconds.
 * @returns a validated `YYYY-MM` month.
 * @throws When `month` is malformed or missing while another non-string value is supplied.
 */
export function operationsMonth(args: unknown, now: number = Date.now()): string {
  const input = isObject(args) ? args : {}
  if (input.month !== undefined) {
    if (typeof input.month !== 'string' || !MONTH_PATTERN.test(input.month)) {
      throw new Error('month must be formatted as YYYY-MM')
    }
    return input.month
  }
  const shifted = new Date(now + SHANGHAI_OFFSET_MS)
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * Resolve the time window a channel dashboard read should request.
 * @param args - tool arguments with an optional sliding range or custom from/to bounds.
 * @param now - current time in milliseconds.
 * @returns normalized ISO bounds and optional model filter.
 * @throws When a bound is malformed, only one bound is given, or the span exceeds 7 days.
 */
export function channelWindow(args: unknown, now: number = Date.now()): ChannelWindow {
  const input = isObject(args) ? args : {}
  const from = isoAt(input.from, 'from')
  const to = isoAt(input.to, 'to')
  let resolvedFrom: string
  let resolvedTo: string
  if (from === undefined && to === undefined) {
    const range = input.range === undefined ? '1h' : input.range
    const span = typeof range === 'string' ? RANGE_MS.get(range) : undefined
    if (span === undefined) throw new Error('range must be one of 1h, 6h, 24h, or 7d')
    resolvedFrom = new Date(now - span).toISOString()
    resolvedTo = new Date(now).toISOString()
  } else if (from === undefined || to === undefined) {
    throw new Error('from and to must be provided together')
  } else {
    if (Date.parse(to) <= Date.parse(from)) throw new Error('to must be later than from')
    if (Date.parse(to) - Date.parse(from) > MAX_CHANNEL_SPAN_MS) {
      throw new Error('channel dashboard windows are limited to 7 days')
    }
    resolvedFrom = from
    resolvedTo = to
  }
  const model = typeof input.model === 'string' && input.model.trim() !== '' ? input.model.trim() : undefined
  return { from: resolvedFrom, to: resolvedTo, ...(model === undefined ? {} : { model }) }
}

function operationsDayOf(value: unknown): AirouterOperationsDay | undefined {
  if (!isObject(value)) return undefined
  const date = stringAt(value, 'date')
  if (date === undefined) return undefined
  return {
    date,
    ...(numberAt(value, 'totalTokens') === undefined ? {} : { totalTokens: numberAt(value, 'totalTokens') }),
    ...(numberAt(value, 'payableMicros') === undefined ? {} : { payableMicros: numberAt(value, 'payableMicros') }),
    ...(numberAt(value, 'rechargeMicros') === undefined ? {} : { rechargeMicros: numberAt(value, 'rechargeMicros') }),
    ...(numberAt(value, 'subscriberCount') === undefined ? {} : { subscriberCount: numberAt(value, 'subscriberCount') }),
  }
}

function operationsModelOf(value: unknown): AirouterOperationsModel | undefined {
  if (!isObject(value)) return undefined
  const model = stringAt(value, 'model')
  if (model === undefined) return undefined
  const totalTokens = numberAt(value, 'totalTokens')
  return { model, ...(totalTokens === undefined ? {} : { totalTokens }) }
}

function operationsAppOf(value: unknown): AirouterOperationsApp | undefined {
  if (!isObject(value)) return undefined
  const name = stringAt(value, 'name')
  if (name === undefined) return undefined
  return {
    name,
    ...(numberAt(value, 'requestCount') === undefined ? {} : { requestCount: numberAt(value, 'requestCount') }),
    ...(numberAt(value, 'totalTokens') === undefined ? {} : { totalTokens: numberAt(value, 'totalTokens') }),
  }
}

function operationsToolOf(value: unknown): AirouterOperationsTool | undefined {
  if (!isObject(value)) return undefined
  const name = stringAt(value, 'name')
  if (name === undefined) return undefined
  return {
    name,
    ...(numberAt(value, 'callCount') === undefined ? {} : { callCount: numberAt(value, 'callCount') }),
    ...(numberAt(value, 'requestCount') === undefined ? {} : { requestCount: numberAt(value, 'requestCount') }),
  }
}

function rowsOf<T>(value: unknown, limit: number, parse: (entry: unknown) => T | undefined): T[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, limit).map(parse).filter((entry): entry is T => entry !== undefined)
}

/**
 * Project an operations dashboard response onto the bounded card payload.
 * @param value - upstream response body.
 * @param fallbackMonth - requested month when the response omits it.
 * @returns the projected payload, or undefined when the body is not an operations dashboard.
 */
export function pickOperations(value: unknown, fallbackMonth: string): AirouterOperationsData | undefined {
  if (!isObject(value)) return undefined
  const month = stringAt(value, 'month') ?? fallbackMonth
  if (month === '') return undefined
  const from = stringAt(value, 'from')
  const to = stringAt(value, 'to')
  return {
    month,
    ready: value.ready === true,
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    ...(numberAt(value, 'totalUsers') === undefined ? {} : { totalUsers: numberAt(value, 'totalUsers') }),
    ...(numberAt(value, 'activeUsers') === undefined ? {} : { activeUsers: numberAt(value, 'activeUsers') }),
    ...(numberAt(value, 'totalTokens') === undefined ? {} : { totalTokens: numberAt(value, 'totalTokens') }),
    ...(numberAt(value, 'payableMicros') === undefined ? {} : { payableMicros: numberAt(value, 'payableMicros') }),
    ...(numberAt(value, 'rechargeMicros') === undefined ? {} : { rechargeMicros: numberAt(value, 'rechargeMicros') }),
    ...(numberAt(value, 'subscriberCount') === undefined ? {} : { subscriberCount: numberAt(value, 'subscriberCount') }),
    ...(Array.isArray(value.days)
      ? { days: rowsOf(value.days, MAX_OPERATIONS_DAYS, operationsDayOf) }
      : {}),
    ...(Array.isArray(value.topModels)
      ? { topModels: rowsOf(value.topModels, MAX_RANKING_ROWS, operationsModelOf) }
      : {}),
    ...(Array.isArray(value.appRanking)
      ? { appRanking: rowsOf(value.appRanking, MAX_RANKING_ROWS, operationsAppOf) }
      : {}),
    ...(Array.isArray(value.toolRanking)
      ? { toolRanking: rowsOf(value.toolRanking, MAX_RANKING_ROWS, operationsToolOf) }
      : {}),
  }
}

function routingOf(value: unknown): AirouterChannelRouting {
  if (!isObject(value)) return { effectiveSelector: '', routingSessionAffinity: false }
  const preferred = stringsAt(value, 'preferredProviders')
  const blocked = stringsAt(value, 'blockedProviders')
  return {
    effectiveSelector: stringAt(value, 'effectiveSelector') ?? '',
    routingSessionAffinity: value.routingSessionAffinity === true,
    ...(preferred === undefined ? {} : { preferredProviders: preferred }),
    ...(blocked === undefined ? {} : { blockedProviders: blocked }),
  }
}

function summaryOf(value: unknown): AirouterChannelSummary {
  if (!isObject(value)) return {}
  const keys = [
    'totalChannels', 'healthyChannels', 'degradedChannels', 'circuitOpenChannels',
    'halfOpenChannels', 'idleChannels', 'disabledChannels', 'unknownChannels', 'multiChannelModels',
  ] as const
  const summary: Record<string, number> = {}
  for (const key of keys) {
    const count = numberAt(value, key)
    if (count !== undefined) summary[key] = count
  }
  return summary
}

function modelOf(value: unknown): AirouterChannelModel | undefined {
  if (!isObject(value)) return undefined
  const model = stringAt(value, 'model')
  if (model === undefined) return undefined
  return {
    model,
    ...(numberAt(value, 'channelCount') === undefined ? {} : { channelCount: numberAt(value, 'channelCount') }),
    ...(numberAt(value, 'activeChannelCount') === undefined ? {} : { activeChannelCount: numberAt(value, 'activeChannelCount') }),
    ...(numberAt(value, 'requests') === undefined ? {} : { requests: numberAt(value, 'requests') }),
  }
}

function channelRowOf(value: unknown): AirouterChannelRow | undefined {
  if (!isObject(value)) return undefined
  const id = stringAt(value, 'id')
  const name = stringAt(value, 'name')
  if (id === undefined || name === undefined) return undefined
  const optionalNumbers = [
    'supportedModelCount', 'requests', 'rpm', 'successRate', 'errorRate',
    'rateLimitedCount', 'fallbackOutCount', 'fallbackInCount',
    'latencyP95Millis', 'ttftP95Millis', 'totalTokens',
  ] as const
  const numbers: Record<string, number> = {}
  for (const key of optionalNumbers) {
    const entry = numberAt(value, key)
    if (entry !== undefined) numbers[key] = entry
  }
  return {
    id,
    name,
    ...(stringAt(value, 'provider') === undefined ? {} : { provider: stringAt(value, 'provider') }),
    ...(stringAt(value, 'tenantName') === undefined ? {} : { tenantName: stringAt(value, 'tenantName') }),
    ...(stringAt(value, 'workspace') === undefined ? {} : { workspace: stringAt(value, 'workspace') }),
    enabled: value.enabled === true,
    ...(stringAt(value, 'status') === undefined ? {} : { status: stringAt(value, 'status') }),
    priority: numberAt(value, 'priority') ?? 0,
    connectionStatus: stringAt(value, 'connectionStatus') ?? 'unknown',
    ...numbers,
  }
}

/**
 * Project a channel dashboard response onto the bounded card payload.
 * @param value - upstream response body.
 * @param window - requested window used when the response omits its bounds.
 * @returns the projected payload, or undefined when the body is not a channel dashboard.
 */
export function pickChannels(value: unknown, window: ChannelWindow): AirouterChannelsData | undefined {
  if (!isObject(value)) return undefined
  const from = stringAt(value, 'from') ?? window.from
  const to = stringAt(value, 'to') ?? window.to
  const models = rowsOf(value.models, MAX_MODEL_ROWS, modelOf)
  const rows = Array.isArray(value.channels) ? value.channels : []
  const channels = rowsOf(rows, MAX_CHANNEL_ROWS, channelRowOf)
  const model = window.model ?? stringAt(value, 'model')
  return {
    from,
    to,
    metricsAvailable: value.metricsAvailable === true,
    ...(model === undefined ? {} : { model }),
    routing: routingOf(value.routing),
    summary: summaryOf(value.summary),
    ...(models.length === 0 ? {} : { models }),
    channels,
    channelTotal: Array.isArray(value.channels) ? value.channels.length : channels.length,
  }
}
