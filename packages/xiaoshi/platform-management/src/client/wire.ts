/**
 * Wire contracts and the read hook every XiaoShi page shares: one Host RPC
 * channel call, its failure shape, and the typed views of the payloads the
 * gateway, AIRouter and IAM channels answer with.
 */
import { useEffect, useState } from 'react'
import type { ConnectionHandle, ConnectionRpcResult } from '@deepseek-ai/dsh-client-connection/client'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'

/** Absolute logical channel of the IAM service. */
export const IAM_CHANNEL = '/xiaoshi-iam'
/** Absolute logical channel of the AIRouter service. */
export const AIROUTER_CHANNEL = '/xiaoshi-airouter'
/** Absolute logical channel of the platform-management service. */
export const PLATFORM_CHANNEL = '/xiaoshi-platform'

/** The slice of a Connection this surface calls through. */
export interface ChannelConnection {
  /** Generic unary RPC caller. */
  readonly rpc: Pick<ConnectionHandle['rpc'], 'call'>
}

/** A failed channel call, carrying the upstream HTTP status when the gateway reported one. */
export class ChannelError extends Error {
  /** Upstream status the gateway attached to the failure, when it reported one. */
  readonly status: number | undefined
  /** Stable code reported by the Host. */
  readonly code: string | undefined

  /**
   * @param message - failure text shown to the reader.
   * @param status - upstream HTTP status, when known.
   * @param code - stable Host error code, when available.
   */
  constructor(message: string, status: number | undefined, code?: string) {
    super(message)
    this.name = 'ChannelError'
    this.status = status
    this.code = code
  }
}

/**
 * Read the numeric status one failure detail object carries.
 * @param details - the `error.details` object of a failed result.
 * @returns the status, or undefined when the details carry none.
 */
function detailStatus(details: object): number | undefined {
  const status = (details as Record<string, unknown>)['status']
  return typeof status === 'number' ? status : undefined
}

/**
 * Unwrap one logical RPC result, turning a failure into a {@link ChannelError}.
 * @param result - the caller's result envelope.
 * @param fallback - message used when the failure carries none.
 * @returns the endpoint's value.
 * @throws {ChannelError} when the endpoint reported a failure.
 */
export function unwrap<T>(result: ConnectionRpcResult<unknown>, fallback: string): T {
  if (result.ok) return result.value as T
  const { message, details, code } = result.error
  throw new ChannelError(message === '' ? fallback : message, detailStatus(details), code)
}

/**
 * Call one endpoint of a logical channel.
 * @param connection - connection whose RPC carrier is used.
 * @param channel - absolute logical channel.
 * @param endpoint - channel-relative endpoint.
 * @param payload - channel-owned request payload.
 * @param signal - optional caller cancellation.
 * @param fallback - message used when a failure carries none.
 * @returns the endpoint's value.
 */
export async function callChannel<T>(
  connection: ChannelConnection,
  channel: string,
  endpoint: string,
  payload: unknown,
  signal: AbortSignal | undefined,
  fallback: string,
): Promise<T> {
  return unwrap<T>(await connection.rpc.call(channel, endpoint, payload, signal), fallback)
}

/** One in-flight or settled channel read. */
export interface ChannelState<T> {
  /** Whether a read is in flight. */
  readonly loading: boolean
  /** Last accepted value, or undefined before the first success. */
  readonly data: T | undefined
  /** Last failure, or null. */
  readonly error: ChannelError | null
}

/**
 * Read one channel endpoint, cancelling the previous request whenever the
 * endpoint, its parameters, or the revision changes.
 * @param connection - connection whose RPC carrier is used.
 * @param channel - absolute logical channel.
 * @param endpoint - channel-relative endpoint, or null to stay idle.
 * @param params - JSON text of the request payload; empty for none.
 * @param revision - caller-owned refresh counter.
 * @param fallback - message used when a failure carries none.
 * @returns the current read state.
 */
export function useChannel<T>(
  connection: ChannelConnection,
  channel: string,
  endpoint: string | null,
  params = '',
  revision = 0,
  fallback = 'Request failed.',
): ChannelState<T> {
  const idle: ChannelState<T> = { loading: endpoint !== null, data: undefined, error: null }
  const key = JSON.stringify([channel, endpoint, params])
  const [state, setState] = useState<ChannelState<T> & { readonly key: string }>({ ...idle, key })
  useEffect(() => {
    if (endpoint === null) {
      setState({ loading: false, data: undefined, error: null, key })
      return
    }
    const controller = new AbortController()
    setState(current => ({ key, loading: true, data: current.key === key ? current.data : undefined, error: null }))
    const payload: unknown = params === '' ? {} : JSON.parse(params)
    void callChannel<T>(connection, channel, endpoint, payload, controller.signal, fallback).then(
      (data) => {
        if (!controller.signal.aborted) setState({ loading: false, data, error: null, key })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        const failure = error instanceof ChannelError ? error : new ChannelError(fallback, undefined)
        setState(current => ({ ...current, loading: false, error: failure }))
      },
    )
    return () => { controller.abort() }
  }, [connection, channel, endpoint, params, key, revision, fallback])
  return state.key === key ? state : idle
}

/** Tenant and identity the AIRouter account pages act within. */
export interface AccountScope {
  /** Tenant the account belongs to. */
  readonly tenantId: string
  /** Signed-in user name. */
  readonly username: string
  /** Display name of the tenant. */
  readonly tenantName: string
  /** Origin of the Rune Console served by the configured gateway. */
  readonly consoleOrigin?: string
}

/** One row of the recent-request audit list. */
export interface AuditRow {
  /** Row identity, when the gateway supplied one. */
  readonly id?: string
  /** Model that served the request. */
  readonly model?: string
  /** Upstream provider that served the request. */
  readonly provider?: string
  /** `success`, `failure`, `error`, or another wire value. */
  readonly result?: string
  /** Tokens the request consumed. */
  readonly totalTokens?: number
  /** Cost of the request. */
  readonly costAmount?: number
  /** Currency of {@link costAmount}. */
  readonly costCurrency?: string
  /** ISO timestamp of the request. */
  readonly createdAt?: string
}

/** Aggregate usage of one interval. */
export interface UsageSummary {
  /** Number of requests. */
  readonly requestCount?: number
  /** Tokens consumed. */
  readonly totalTokens?: number
  /** Cost of the interval. */
  readonly costAmount?: number
  /** Currency of {@link costAmount}. */
  readonly costCurrency?: string
  /** Fraction of failed requests. */
  readonly errorRate?: number
  /** Mean latency in milliseconds. */
  readonly averageLatencyMillis?: number
}

/** Answer of the `summary` endpoint. */
export interface AirouterSummary {
  /** Aggregate usage, when the gateway could read it. */
  readonly usage?: UsageSummary
  /** Recent requests, when the gateway could read them. */
  readonly audit?: { readonly items?: readonly AuditRow[] }
  /** Failure text, when part of the answer could not be read. */
  readonly error?: string
  /** Whether the gateway gave up on the usage read. */
  readonly timedOut?: boolean
}

/** One model the tenant may call. */
export interface ModelRow {
  /** Catalogue identity. */
  readonly id: string
  /** Display name. */
  readonly name: string
  /** Wire model id, when it differs from the display name. */
  readonly wireId?: string
  /** Whether the catalogue recommends this model. */
  readonly preferred?: boolean
  /** Visibility badge and its tone. */
  readonly badge?: { readonly tone: string; readonly text: LocalizedText }
  /** Accepted input modalities. */
  readonly inputModalities?: readonly string[]
  /** Context window in tokens. */
  readonly contextWindow?: number
  /** Maximum output tokens. */
  readonly maxTokens?: number
  /** Route that serves the model. */
  readonly channel?: string
}

/** One quota limit assigned to the member. */
export interface QuotaLimit {
  /** Metric the limit applies to. */
  readonly metric: string
  /** Remaining amount. */
  readonly remaining: number | string
  /** Limit amount. */
  readonly limit: number | string
  /** Plan the limit belongs to. */
  readonly planId?: string
}

/** Billing account of the tenant. */
export interface BillingAccount {
  /** Balance available for charges. */
  readonly availableBalance?: string
  /** Reserved amount in the same currency as the available balance. */
  readonly frozenAmount?: string
  /** Outstanding amount in the same currency as the available balance. */
  readonly outstanding?: string
  /** Currency of the balance. */
  readonly currency?: string
  /** Whether Billing has been opened for the tenant. */
  readonly billingOpened?: boolean
  /** Whether usage above the quota may be charged. */
  readonly allowOverageCharge?: boolean
}

/** Quota state of the active subscription. */
export interface QuotaState {
  /** Whether usage above the quota may be charged. */
  readonly allowOverageCharge?: boolean
  /** Per-metric limits. */
  readonly limits?: readonly QuotaLimit[]
  /** Credit limit of the subscription. */
  readonly creditLimit?: number | string
  /** Credits still available. */
  readonly creditRemaining?: number | string
}

/** The tenant's subscription. */
export interface Subscription {
  /** Subscription identity. */
  readonly id: string
  /** Plan the subscription carries. */
  readonly planId?: string
  /** Plan display name. */
  readonly planName?: string
  /** Product display name. */
  readonly productName?: string
  /** Product the plan belongs to. */
  readonly productId?: string
  /** Level used to order plans of one product. */
  readonly planLevel?: number
  /** Wire status of the subscription. */
  readonly status?: string
  /** Whether the subscription renews automatically. */
  readonly autoRenew?: boolean
  /** ISO timestamp the subscription ends at, or Unix seconds. */
  readonly endTimestamp?: string | number
  /** Credits available at the start of the current period. */
  readonly totalCredits?: string
  /** Credits still available in the current period. */
  readonly remainingCredits?: string
  /** Reset coupons still available. */
  readonly quotaResetCoupons?: number | string
}

/** Answer of the `account.overview` endpoint. */
export interface AccountOverview {
  /** Billing account, when Billing is open. */
  readonly account?: BillingAccount | null
  /** Quota state of the active subscription. */
  readonly quota?: QuotaState | null
  /** The member's subscription, or null when IAM has none in this tenant. */
  readonly subscription?: Subscription | null
  /** Whether at least one upstream read failed. */
  readonly incomplete?: boolean
}

/** One purchasable plan. */
export interface Plan {
  /** Plan identity. */
  readonly id: string
  /** Plan display name. */
  readonly name: string
  /** Product the plan belongs to. */
  readonly productId?: string
  /** Product display name. */
  readonly productName?: string
  /** Level used to order plans of one product. */
  readonly level?: number
}

/** One purchase order. */
export interface Order {
  /** Order identity. */
  readonly id: string
  /** Wire order kind. */
  readonly kind?: string
  /** Charged amount. */
  readonly amount?: string
  /** Payment state. */
  readonly paymentState?: string
  /** Activation state. */
  readonly fulfillmentState?: string
  /** ISO order creation time, or Unix seconds. */
  readonly creationTimestamp?: string | number
  /** Gateway-supplied order number. */
  readonly orderId?: string
  /** Failure text, when the order failed. */
  readonly error?: string
}

/** Answer of the `account.purchases` endpoint. */
export interface PurchasePage {
  /** Orders of the requested page. */
  readonly items?: readonly Order[]
  /** Total number of orders. */
  readonly total?: number
  /** Page size reported by AIRouter. */
  readonly size?: number
}

/** One locally priced inference request from the member's billing ledger. */
export interface BillingUsage {
  /** AIRouter record identity. */
  readonly id: string
  /** Usage identifier shown in the Console. */
  readonly usageId?: string
  /** Model that served the request. */
  readonly model?: string
  /** The number of tokens recorded by AIRouter. */
  readonly totalTokens?: string | number
  /** Whether a payable cost has been calculated. */
  readonly pricingStatus?: string
  /** Payable amount in currency units when priced. */
  readonly costAmount?: string
  /** Currency of the payable amount. */
  readonly currency?: string
  /** ISO request timestamp, or Unix seconds. */
  readonly creationTimestamp?: string | number
}

/** Page returned by `account.usage`. */
export interface BillingUsagePage {
  /** Inference records in the current page. */
  readonly items?: readonly BillingUsage[]
  /** Total number of matching usage records. */
  readonly total?: number
  /** Page size reported by AIRouter. */
  readonly size?: number
}

/** One model price row. */
export interface PriceRow {
  /** Row identity. */
  readonly id: string
  /** Model pattern the row prices. */
  readonly modelPattern?: string
  /** Channel scope of the row. */
  readonly channelScope?: string
  /** Channel identity of the row. */
  readonly channelId?: string
  /** Unix timestamp the row takes effect at. */
  readonly effectiveFromTimestamp?: number
  /** Unix timestamp the row stops being effective at. */
  readonly effectiveToTimestamp?: number
  /** Input token price. */
  readonly inputPrice?: string
  /** Output token price. */
  readonly outputPrice?: string
  /** Cache read price. */
  readonly cacheReadPrice?: string
  /** Cache write price. */
  readonly cacheWritePrice?: string
  /** Per-request price. */
  readonly requestPrice?: string
}

/** Answer of the `account.prices` endpoint. */
export interface PricePage {
  /** Price rows. */
  readonly items?: readonly PriceRow[]
  /** Whether the account has associated pricing at all. */
  readonly associated?: boolean
}

/** One inference API key. */
export interface KeyRow {
  /** Key identity. */
  readonly id: string | number
  /** Display name. */
  readonly name?: string
  /** Whether the key is enabled. */
  readonly enabled?: boolean
  /** Who disabled the key, when it was not the owner. */
  readonly disabledBy?: string
  /** Unix timestamp the key expires at; zero or absent for none. */
  readonly expiresAt?: number
  /** Allowed source addresses. */
  readonly allowedIPs?: readonly string[]
  /** Requests-per-minute limit. */
  readonly rateLimitRPM?: number
  /** Tokens-per-minute limit. */
  readonly rateLimitTPM?: number
  /** Queries-per-second limit. */
  readonly rateLimitQPS?: number
  /** Requests-per-hour limit. */
  readonly rateLimitRPH?: number
  /** Requests-per-day limit. */
  readonly rateLimitRPD?: number
  /** Concurrent request limit. */
  readonly rateLimitConcurrency?: number
  /** Weekly token quota. */
  readonly weeklyTokenQuota?: number
  /** Days one quota period spans. */
  readonly weeklyQuotaDays?: number
}

/** Answer of the `keys.list` endpoint. */
export interface KeyPage {
  /** Keys of the requested page. */
  readonly items?: readonly KeyRow[]
  /** Total number of pages. */
  readonly totalPages?: number
  /** The key chosen for inference, null if none, or absent if the selection could not be checked. */
  readonly currentKey?: { readonly id: string; readonly name?: string } | null
}

/** One voice-capable model. */
export interface VoiceModel {
  /** Catalogue identity. */
  readonly id: string
  /** Display name. */
  readonly name?: string
  /** Route that serves the model. */
  readonly channel?: string
  /** Whether the model transcribes audio. */
  readonly transcription?: boolean
  /** Whether the model reads text aloud. */
  readonly speech?: boolean
}

/** Answer of the `voice.transcribe` and `voice.speech` endpoints. */
export interface VoiceResult {
  /** Transcript of the submitted audio. */
  readonly text?: string
  /** Base64 audio returned by a speech request. */
  readonly data?: string
  /** Media type of {@link data}. */
  readonly mime?: string
}

/** One tenant the signed-in user may act in. */
export interface TenantOption {
  /** Tenant identity. */
  readonly id: string
  /** Display name. */
  readonly name?: string
  /** Console display name, when distinct from the resource name. */
  readonly displayName?: string
  /** Whether the tenant is selectable. */
  readonly enabled?: boolean
}

/** Answer of the IAM `tenants` endpoint. */
export interface TenantPage {
  /** Tenants the user may act in. */
  readonly tenants?: readonly TenantOption[]
  /** Whether a user is signed in. */
  readonly signedIn?: boolean
}

/** One cluster or workspace the platform tools may scope to. */
export interface ScopeOption {
  /** Resource identity. */
  readonly id: string
  /** Display name. */
  readonly name?: string
}

/** A failure the scope read attached to one level. */
export interface ScopeFailure {
  /** Failure code. */
  readonly code?: string | undefined
  /** Failure details, carrying the upstream status. */
  readonly details?: { readonly status?: number } | undefined
  /** Upstream status of a transport failure. */
  readonly status?: string | undefined
  /** Level the failure belongs to. */
  readonly scope?: string | undefined
}

/** Answer of the IAM `platformScope` and `setPlatformScope` endpoints. */
export interface PlatformScopeValue {
  /** Selected cluster, when one is selected. */
  readonly cluster?: string
  /** Selected workspace, when one is selected. */
  readonly workspace?: string
  /** Clusters the tenant may scope to. */
  readonly clusters?: readonly ScopeOption[]
  /** Workspaces of the selected cluster. */
  readonly workspaces?: readonly ScopeOption[]
  /** Failure of the workspace level, when it could not be read. */
  readonly workspaceError?: ScopeFailure
}

/** Answer of the IAM `status`, `login`, `logout` and `updateProfile` endpoints. */
export interface IamStatus {
  /** Whether a user is signed in. */
  readonly signedIn?: boolean
  /** Signed-in user profile. */
  readonly user?: { readonly name?: string; readonly displayName?: string; readonly email?: string }
  /** Inline avatar, when the Host could read one. */
  readonly avatar?: string
  /** Millisecond timestamp the session expires at. */
  readonly expiresAt?: number
  /** Tenant the session acts in. */
  readonly tenant?: TenantOption
}

/** One declared capability of the gateway catalogue. */
export interface CoverageRow {
  /** Service the row describes. */
  readonly service: string
  /** Operations the gateway publishes. */
  readonly operations: number
  /** Operations the caller may actually execute. */
  readonly executable: number
  /** Whether the capability is provided through app instances. */
  readonly via?: boolean
}

/** Answer of the platform `coverage` endpoint. */
export interface Coverage {
  /** Every declared capability. */
  readonly services?: readonly CoverageRow[]
  /** Billing catalogue read state. */
  readonly billing?: { readonly error?: string }
  /** Whether a user is signed in. */
  readonly signedIn?: boolean
}

/** One guided workflow the gateway publishes. */
export interface WorkflowRow {
  /** Workflow identity. */
  readonly id: string
  /** Gateway-supplied title. */
  readonly title: string
}

/** Answer of the platform `overview` endpoint. */
export interface PlatformOverview {
  /** APIServer address the Host uses. */
  readonly apiserverUrl?: string
  /** Where the address came from. */
  readonly apiserverSource?: string
  /** Whether platform writes are allowed. */
  readonly allowWrites?: boolean
  /** Guided workflows the gateway publishes. */
  readonly workflows?: readonly WorkflowRow[]
}

/** Answer of the platform `check` endpoint. */
export interface GatewayProbe {
  /** Whether the address answered as an APIServer. */
  readonly ok?: boolean
  /** Health response of the address. */
  readonly health?: { readonly status: number; readonly body: string }
  /** Failure code, when the probe failed. */
  readonly error?: string
  /** Round-trip latency in milliseconds. */
  readonly latencyMs?: number
  /** Version the APIServer reported. */
  readonly version?: { readonly gitVersion?: string }
}
