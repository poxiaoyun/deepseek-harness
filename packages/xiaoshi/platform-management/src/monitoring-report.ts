/** Serializable snapshot shared by the monitoring tool, RPC and conversation card. */

/** The target returned by the initial monitoring tool call. */
export interface MonitoringScope {
  readonly tenant: string
  readonly cluster: string
  readonly workspace: string
  readonly instance?: string | undefined
}

/** A UTC timestamp and its measured value. */
export type MonitoringPoint = readonly [string, number]

/** The latest value, window statistics and optional chart samples of one metric. */
export type MonitoringReading = { readonly name: string; readonly unit: string; readonly aggregation: 'avg' | 'sum' } & (
  | {
    readonly status: 'ok'
    readonly sampleCount: number
    readonly latest: number
    readonly latestAt: string
    readonly min: number
    readonly max: number
    readonly average: number
    readonly trend?: readonly MonitoringPoint[] | undefined
  }
  | { readonly status: 'no_data'; readonly sampleCount: 0 }
  | { readonly status: 'unavailable'; readonly httpStatus?: number | undefined }
)

/** One completed resource monitoring query. */
export interface MonitoringReport {
  readonly scope: MonitoringScope
  readonly window: { readonly start: string; readonly end: string; readonly step: string; readonly minutes: number }
  readonly metrics: readonly MonitoringReading[]
}

/** Tool presentation discriminator persisted with the tool result. */
export const MONITORING_PRESENTATION = 'rune-resource-monitoring'

/** Maximum chart samples stored per metric. */
export const MAX_TREND_POINTS = 32

/**
 * Get the number of raw sampling intervals between regular chart points.
 * @param count - Number of valid raw samples.
 * @returns Sampling stride, excluding the shortened final interval.
 */
export function trendStride(count: number): number {
  return Math.max(1, Math.ceil((count - 1) / (MAX_TREND_POINTS - 1)))
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function timestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function reading(value: unknown): value is MonitoringReading {
  if (!object(value) || typeof value.name !== 'string' || typeof value.unit !== 'string'
    || (value.aggregation !== 'avg' && value.aggregation !== 'sum')) return false
  if (value.status === 'no_data') return value.sampleCount === 0
  if (value.status === 'unavailable') return value.httpStatus === undefined || finite(value.httpStatus)
  return value.status === 'ok' && finite(value.sampleCount) && finite(value.latest) && timestamp(value.latestAt)
    && finite(value.min) && finite(value.max) && finite(value.average)
    && (value.trend === undefined || (Array.isArray(value.trend) && value.trend.length <= MAX_TREND_POINTS
      && value.trend.every(point => Array.isArray(point) && timestamp(point[0]) && finite(point[1]))))
}

/**
 * Read chart data from a recorded event or the monitoring RPC boundary.
 * @param value - untrusted persisted or wire value.
 * @returns The validated report when the payload matches this contract.
 */
export function isMonitoringReport(value: unknown): value is MonitoringReport {
  if (!object(value) || !object(value.scope) || !object(value.window)) return false
  const { scope, window, metrics } = value
  return typeof scope.tenant === 'string' && typeof scope.cluster === 'string' && typeof scope.workspace === 'string'
    && (scope.instance === undefined || typeof scope.instance === 'string')
    && timestamp(window.start) && timestamp(window.end) && Date.parse(window.start) < Date.parse(window.end)
    && typeof window.step === 'string' && finite(window.minutes) && window.minutes > 0
    && Array.isArray(metrics) && metrics.length > 0 && metrics.length <= 9 && metrics.every(reading)
}
