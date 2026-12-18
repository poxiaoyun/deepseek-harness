/** Serializable AIRouter result cards carried by conversation events. */

/** Tool presentation discriminator persisted with the AIRouter tool results. */
export const AIROUTER_PRESENTATION = 'rune-airouter-report'

/** Usage totals one dashboard read reports over its window. */
export interface AirouterUsageSummary {
  /** Requests observed in the window. */
  readonly requestCount?: number | undefined
  /** Successful requests. */
  readonly successCount?: number | undefined
  /** Failed requests. */
  readonly failureCount?: number | undefined
  /** Tokens over prompt and completion. */
  readonly totalTokens?: number | undefined
  /** Prompt tokens. */
  readonly promptTokens?: number | undefined
  /** Completion tokens. */
  readonly completionTokens?: number | undefined
  /** Billed amount in {@link costCurrency}. */
  readonly costAmount?: number | undefined
  /** Currency of {@link costAmount}. */
  readonly costCurrency: string
  /** Failure ratio in the window. */
  readonly errorRate?: number | undefined
  /** Mean latency in milliseconds. */
  readonly averageLatencyMillis?: number | undefined
  /** 95th-percentile latency in milliseconds. */
  readonly p95LatencyMillis?: number | undefined
}

/** One projected audit record row. */
export interface AirouterAuditRow {
  /** Record identifier. */
  readonly id?: string | number | undefined
  /** Record timestamp. */
  readonly createdAt?: string | undefined
  /** Model identifier. */
  readonly model?: string | undefined
  /** Upstream provider. */
  readonly provider?: string | undefined
  /** Reported result label. */
  readonly result?: string | undefined
  /** HTTP status code. */
  readonly statusCode?: number | undefined
  /** Total tokens. */
  readonly totalTokens?: number | undefined
  /** Prompt tokens. */
  readonly promptTokens?: number | undefined
  /** Completion tokens. */
  readonly completionTokens?: number | undefined
  /** Cost amount. */
  readonly costAmount?: number | undefined
  /** Cost currency. */
  readonly costCurrency?: string | undefined
  /** Request latency in milliseconds. */
  readonly latencyMillis?: number | undefined
  /** API key name, when recorded. */
  readonly tokenName?: string | undefined
  /** Username, when recorded. */
  readonly username?: string | undefined
}

/** Usage summary recorded by the `airouter_usage` tool. */
export interface AirouterUsageReport {
  readonly kind: 'usage'
  /** Time the report was projected, in milliseconds. */
  readonly at: number
  /** Requested window label such as `24h` or `7d`. */
  readonly interval: string
  /** Start and end of the requested window. */
  readonly window?: { readonly start: string; readonly end: string } | undefined
  readonly summary: AirouterUsageSummary
}

/** Audit page recorded by the `airouter_audit` tool. */
export interface AirouterAuditReport {
  readonly kind: 'audit'
  /** Time the report was projected, in milliseconds. */
  readonly at: number
  /** One-based page number. */
  readonly page: number
  /** Requested page size. */
  readonly pageSize: number
  /** Total records the upstream reports. */
  readonly total: number
  /** Records on this page, capped at 50. */
  readonly items: readonly AirouterAuditRow[]
}

/** Billing balance recorded by the `airouter_balance` tool. */
export interface AirouterBalanceReport {
  readonly kind: 'balance'
  /** Time the report was projected, in milliseconds. */
  readonly at: number
  /** Whether a billing account answered. */
  readonly available: boolean
  /** Why no balance is available. */
  readonly reason?: string | undefined
  /** Billing organization that answered. */
  readonly organization?: string | undefined
  /** Currency the amounts are denominated in. */
  readonly currency?: string | undefined
  /** Prepaid balance in micro-units. */
  readonly prepaidMicros?: number | undefined
  /** Spendable balance in micro-units. */
  readonly availableMicros?: number | undefined
  /** Outstanding amount in micro-units. */
  readonly outstandingMicros?: number | undefined
}

/** One day of the operations dashboard monthly trend. */
export interface AirouterOperationsDay {
  /** Calendar date in `YYYY-MM-DD`. */
  readonly date: string
  /** Total tokens consumed that day. */
  readonly totalTokens?: number | undefined
  /** Payable amount in micro-units of CNY. */
  readonly payableMicros?: number | undefined
  /** Recharge amount in micro-units of CNY. */
  readonly rechargeMicros?: number | undefined
  /** Subscribers counted that day. */
  readonly subscriberCount?: number | undefined
}

/** One model in the operations dashboard top-model list. */
export interface AirouterOperationsModel {
  /** Model identifier. */
  readonly model: string
  /** Total tokens consumed by the model. */
  readonly totalTokens?: number | undefined
}

/** One application in the operations dashboard ranking. */
export interface AirouterOperationsApp {
  /** Application name. */
  readonly name: string
  /** Requests attributed to the application. */
  readonly requestCount?: number | undefined
  /** Total tokens consumed by the application. */
  readonly totalTokens?: number | undefined
}

/** One tool in the operations dashboard ranking. */
export interface AirouterOperationsTool {
  /** Tool name. */
  readonly name: string
  /** Calls attributed to the tool. */
  readonly callCount?: number | undefined
  /** Requests attributed to the tool. */
  readonly requestCount?: number | undefined
}

/** Operations dashboard payload projected from `airouter_operations`. */
export interface AirouterOperationsData {
  /** Requested calendar month in `YYYY-MM`. */
  readonly month: string
  /** Whether the month has finished aggregating. */
  readonly ready: boolean
  /** Inclusive start of the month window. */
  readonly from?: string | undefined
  /** Inclusive end of the month window. */
  readonly to?: string | undefined
  /** Users registered in the tenant. */
  readonly totalUsers?: number | undefined
  /** Users active during the month. */
  readonly activeUsers?: number | undefined
  /** Total tokens consumed in the month. */
  readonly totalTokens?: number | undefined
  /** Payable amount in micro-units of CNY. */
  readonly payableMicros?: number | undefined
  /** Recharge amount in micro-units of CNY. */
  readonly rechargeMicros?: number | undefined
  /** Subscribers counted in the month. */
  readonly subscriberCount?: number | undefined
  /** Daily trend, capped at 62 rows. */
  readonly days?: readonly AirouterOperationsDay[] | undefined
  /** Leading models, capped at 10 rows. */
  readonly topModels?: readonly AirouterOperationsModel[] | undefined
  /** Leading applications, capped at 10 rows. */
  readonly appRanking?: readonly AirouterOperationsApp[] | undefined
  /** Leading tools, capped at 10 rows. */
  readonly toolRanking?: readonly AirouterOperationsTool[] | undefined
}

/** Operations dashboard recorded by the `airouter_operations` tool. */
export interface AirouterOperationsReport extends AirouterOperationsData {
  readonly kind: 'operations'
  /** Time the report was projected, in milliseconds. */
  readonly at: number
}

/** Channel connection counts from the channel dashboard summary. */
export interface AirouterChannelSummary {
  readonly totalChannels?: number | undefined
  readonly healthyChannels?: number | undefined
  readonly degradedChannels?: number | undefined
  readonly circuitOpenChannels?: number | undefined
  readonly halfOpenChannels?: number | undefined
  readonly idleChannels?: number | undefined
  readonly disabledChannels?: number | undefined
  readonly unknownChannels?: number | undefined
  readonly multiChannelModels?: number | undefined
}

/** Routing selector and provider preferences of the channel dashboard. */
export interface AirouterChannelRouting {
  /** Effective routing selector expression. */
  readonly effectiveSelector: string
  /** Whether routing keeps session affinity. */
  readonly routingSessionAffinity: boolean
  /** Preferred upstream providers. */
  readonly preferredProviders?: readonly string[] | undefined
  /** Blocked upstream providers. */
  readonly blockedProviders?: readonly string[] | undefined
}

/** One model option reported by the channel dashboard. */
export interface AirouterChannelModel {
  /** Model identifier. */
  readonly model: string
  /** Channels serving the model. */
  readonly channelCount?: number | undefined
  /** Active channels serving the model. */
  readonly activeChannelCount?: number | undefined
  /** Requests routed to the model. */
  readonly requests?: number | undefined
}

/** One channel row reported by the channel dashboard. */
export interface AirouterChannelRow {
  /** Channel identifier. */
  readonly id: string
  /** Channel name. */
  readonly name: string
  /** Upstream provider name. */
  readonly provider?: string | undefined
  /** Tenant that owns the channel. */
  readonly tenantName?: string | undefined
  /** Workspace that owns the channel. */
  readonly workspace?: string | undefined
  /** Whether the channel is enabled. */
  readonly enabled: boolean
  /** Raw status label from the upstream. */
  readonly status?: string | undefined
  /** Routing priority. */
  readonly priority: number
  /** Number of supported models. */
  readonly supportedModelCount?: number | undefined
  /** Connection status: healthy, degraded, circuit-open, half-open, idle, disabled, or unknown. */
  readonly connectionStatus: string
  /** Requests observed in the window. */
  readonly requests?: number | undefined
  /** Requests per minute in the window. */
  readonly rpm?: number | undefined
  /** Successful request ratio. */
  readonly successRate?: number | undefined
  /** Failed request ratio. */
  readonly errorRate?: number | undefined
  /** Requests rejected by the rate limiter. */
  readonly rateLimitedCount?: number | undefined
  /** Requests routed away from the channel. */
  readonly fallbackOutCount?: number | undefined
  /** Requests routed to the channel as fallback. */
  readonly fallbackInCount?: number | undefined
  /** 95th-percentile request latency in milliseconds. */
  readonly latencyP95Millis?: number | undefined
  /** 95th-percentile time to first token in milliseconds. */
  readonly ttftP95Millis?: number | undefined
  /** Total tokens processed by the channel. */
  readonly totalTokens?: number | undefined
}

/** Channel dashboard payload projected from `airouter_channels`. */
export interface AirouterChannelsData {
  /** Inclusive start of the requested window. */
  readonly from: string
  /** Inclusive end of the requested window. */
  readonly to: string
  /** Whether traffic metrics were available for the window. */
  readonly metricsAvailable: boolean
  /** Model filter applied to the dashboard, when requested. */
  readonly model?: string | undefined
  /** Routing configuration of the gateway. */
  readonly routing: AirouterChannelRouting
  /** Channel connection-status counts. */
  readonly summary: AirouterChannelSummary
  /** Model options, capped at 50 rows. */
  readonly models?: readonly AirouterChannelModel[] | undefined
  /** Channel rows, capped at 50 rows. */
  readonly channels: readonly AirouterChannelRow[]
  /** Total channel rows the upstream reported. */
  readonly channelTotal?: number | undefined
}

/** Channel dashboard recorded by the `airouter_channels` tool. */
export interface AirouterChannelsReport extends AirouterChannelsData {
  readonly kind: 'channels'
  /** Time the report was projected, in milliseconds. */
  readonly at: number
}

/** One AIRouter tool result card. */
export type AirouterReport =
  | AirouterUsageReport
  | AirouterAuditReport
  | AirouterBalanceReport
  | AirouterOperationsReport
  | AirouterChannelsReport

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function optionalFinite(value: unknown): boolean {
  return value === undefined || finite(value)
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function stringList(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.every(entry => typeof entry === 'string'))
}

function summary(value: unknown): value is AirouterUsageSummary {
  if (!object(value) || typeof value.costCurrency !== 'string') return false
  return optionalFinite(value.requestCount) && optionalFinite(value.successCount)
    && optionalFinite(value.failureCount) && optionalFinite(value.totalTokens)
    && optionalFinite(value.promptTokens) && optionalFinite(value.completionTokens)
    && optionalFinite(value.costAmount) && optionalFinite(value.errorRate)
    && optionalFinite(value.averageLatencyMillis) && optionalFinite(value.p95LatencyMillis)
}

function windowOf(value: unknown): boolean {
  return value === undefined
    || (object(value) && typeof value.start === 'string' && typeof value.end === 'string')
}

function auditRow(value: unknown): value is AirouterAuditRow {
  if (!object(value)) return false
  return (value.id === undefined || typeof value.id === 'string' || finite(value.id))
    && (value.createdAt === undefined || typeof value.createdAt === 'string')
    && (value.model === undefined || typeof value.model === 'string')
    && (value.provider === undefined || typeof value.provider === 'string')
    && (value.result === undefined || typeof value.result === 'string')
    && (value.statusCode === undefined || finite(value.statusCode))
    && optionalFinite(value.totalTokens) && optionalFinite(value.promptTokens)
    && optionalFinite(value.completionTokens) && optionalFinite(value.costAmount)
    && (value.costCurrency === undefined || typeof value.costCurrency === 'string')
    && optionalFinite(value.latencyMillis)
    && (value.tokenName === undefined || typeof value.tokenName === 'string')
    && (value.username === undefined || typeof value.username === 'string')
}

function operationsDay(value: unknown): boolean {
  return object(value) && typeof value.date === 'string'
    && optionalFinite(value.totalTokens) && optionalFinite(value.payableMicros)
    && optionalFinite(value.rechargeMicros) && optionalFinite(value.subscriberCount)
}

function operationsModel(value: unknown): boolean {
  return object(value) && typeof value.model === 'string' && optionalFinite(value.totalTokens)
}

function operationsApp(value: unknown): boolean {
  return object(value) && typeof value.name === 'string'
    && optionalFinite(value.requestCount) && optionalFinite(value.totalTokens)
}

function operationsTool(value: unknown): boolean {
  return object(value) && typeof value.name === 'string'
    && optionalFinite(value.callCount) && optionalFinite(value.requestCount)
}

function operationsData(value: unknown): boolean {
  if (!object(value) || typeof value.month !== 'string' || typeof value.ready !== 'boolean') return false
  return optionalString(value.from) && optionalString(value.to)
    && optionalFinite(value.totalUsers) && optionalFinite(value.activeUsers)
    && optionalFinite(value.totalTokens) && optionalFinite(value.payableMicros)
    && optionalFinite(value.rechargeMicros) && optionalFinite(value.subscriberCount)
    && (value.days === undefined
      || (Array.isArray(value.days) && value.days.length <= 62 && value.days.every(operationsDay)))
    && (value.topModels === undefined
      || (Array.isArray(value.topModels) && value.topModels.length <= 10 && value.topModels.every(operationsModel)))
    && (value.appRanking === undefined
      || (Array.isArray(value.appRanking) && value.appRanking.length <= 10 && value.appRanking.every(operationsApp)))
    && (value.toolRanking === undefined
      || (Array.isArray(value.toolRanking) && value.toolRanking.length <= 10 && value.toolRanking.every(operationsTool)))
}

function channelSummary(value: unknown): boolean {
  if (!object(value)) return false
  return optionalFinite(value.totalChannels) && optionalFinite(value.healthyChannels)
    && optionalFinite(value.degradedChannels) && optionalFinite(value.circuitOpenChannels)
    && optionalFinite(value.halfOpenChannels) && optionalFinite(value.idleChannels)
    && optionalFinite(value.disabledChannels) && optionalFinite(value.unknownChannels)
    && optionalFinite(value.multiChannelModels)
}

function channelRouting(value: unknown): boolean {
  if (!object(value) || typeof value.effectiveSelector !== 'string' || typeof value.routingSessionAffinity !== 'boolean') return false
  return stringList(value.preferredProviders) && stringList(value.blockedProviders)
}

function channelModel(value: unknown): boolean {
  return object(value) && typeof value.model === 'string'
    && optionalFinite(value.channelCount) && optionalFinite(value.activeChannelCount)
    && optionalFinite(value.requests)
}

function channelRow(value: unknown): boolean {
  if (!object(value) || typeof value.id !== 'string' || typeof value.name !== 'string') return false
  return optionalString(value.provider) && optionalString(value.tenantName) && optionalString(value.workspace)
    && typeof value.enabled === 'boolean' && optionalString(value.status) && finite(value.priority)
    && optionalFinite(value.supportedModelCount) && typeof value.connectionStatus === 'string'
    && optionalFinite(value.requests) && optionalFinite(value.rpm)
    && optionalFinite(value.successRate) && optionalFinite(value.errorRate)
    && optionalFinite(value.rateLimitedCount) && optionalFinite(value.fallbackOutCount)
    && optionalFinite(value.fallbackInCount) && optionalFinite(value.latencyP95Millis)
    && optionalFinite(value.ttftP95Millis) && optionalFinite(value.totalTokens)
}

function channelsData(value: unknown): boolean {
  if (!object(value) || typeof value.from !== 'string' || typeof value.to !== 'string') return false
  return typeof value.metricsAvailable === 'boolean' && optionalString(value.model)
    && channelRouting(value.routing) && channelSummary(value.summary)
    && (value.models === undefined || (Array.isArray(value.models) && value.models.length <= 50 && value.models.every(channelModel)))
    && Array.isArray(value.channels) && value.channels.length <= 50 && value.channels.every(channelRow)
    && optionalFinite(value.channelTotal)
}

/**
 * Read card data from a recorded event or the tool projection boundary.
 * @param value - untrusted persisted or wire value.
 * @returns true when the payload matches the card contract.
 */
export function isAirouterReport(value: unknown): value is AirouterReport {
  if (!object(value) || !finite(value.at)) return false
  if (value.kind === 'usage') {
    return typeof value.interval === 'string' && windowOf(value.window) && summary(value.summary)
  }
  if (value.kind === 'audit') {
    return finite(value.page) && finite(value.pageSize) && finite(value.total)
      && Array.isArray(value.items) && value.items.length <= 50 && value.items.every(auditRow)
  }
  if (value.kind === 'balance') {
    return typeof value.available === 'boolean'
      && (value.reason === undefined || typeof value.reason === 'string')
      && (value.organization === undefined || typeof value.organization === 'string')
      && (value.currency === undefined || typeof value.currency === 'string')
      && optionalFinite(value.prepaidMicros) && optionalFinite(value.availableMicros)
      && optionalFinite(value.outstandingMicros)
  }
  if (value.kind === 'operations') return operationsData(value)
  if (value.kind === 'channels') return channelsData(value)
  return false
}
