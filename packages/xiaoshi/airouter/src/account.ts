/** Personal AIRouter operations. The caller pins each operation to its IAM tenant session. */

import { isObject } from '@xiaoshiai/dsh-gateway'
import type { DesktopSession, IamTenant } from '@xiaoshiai/dsh-iam-auth'

/** Tenant-scoped root of the AIRouter v2 personal API. */
const root = '/api/airouter/v2/tenants/'

/** Key fields the console renders; the secret itself is never in this list. */
const keyFields = ['id', 'name', 'enabled', 'disabledBy', 'expiresAt', 'createdAt', 'rateLimitRPM', 'rateLimitTPM',
  'rateLimitQPS', 'rateLimitRPH', 'rateLimitRPD', 'rateLimitConcurrency', 'weeklyTokenQuota', 'weeklyQuotaDays', 'allowedIPs'] as const

/** Reject invalid inputs before an upstream operation. */
export class AccountInputError extends Error {}

/** A Desktop login whose tenant has already been selected. */
export type TenantSession = DesktopSession & { readonly tenant: IamTenant }

/** Options of one tenant-scoped personal request. */
export interface AccountRequestOptions {
  /** HTTP method; omitted for a read. */
  readonly method?: string | undefined
  /** JSON body. */
  readonly body?: unknown
}

/** One tenant-scoped personal request, already carrying the caller's credential. */
export type AccountRequest = (path: string, options?: AccountRequestOptions) => Promise<unknown>

/**
 * Match only the account endpoints supported by the Desktop UI.
 * @param endpoint - RPC endpoint name.
 * @returns true when the endpoint is an account or key operation.
 */
export function isAccountEndpoint(endpoint: string): boolean {
  return endpoint.startsWith('account.') || endpoint.startsWith('keys.')
}

/**
 * Validate one resource identifier.
 * @param value - caller-supplied identifier.
 * @returns the identifier as a path-safe string.
 * @throws AccountInputError when the identifier is not a safe path segment.
 */
function identifier(value: unknown): string {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new AccountInputError('Invalid resource ID.')
  return id
}

/**
 * Validate one boolean setting.
 * @param value - caller-supplied value.
 * @returns the boolean.
 * @throws AccountInputError when the value is not a boolean.
 */
function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new AccountInputError('A boolean setting is required.')
  return value
}

/**
 * Validate one order idempotency key.
 * @param value - caller-supplied key.
 * @returns the key.
 * @throws AccountInputError when the key is not a UUID.
 */
function orderKey(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) {
    throw new AccountInputError('An order idempotency key is required.')
  }
  return value
}

/**
 * Build one bounded page query.
 * @param input - caller-supplied arguments.
 * @param sizeField - name of the upstream page-size parameter.
 * @param size - page size.
 * @returns the page query.
 */
function paginate(input: Record<string, unknown>, sizeField: string, size = 20): URLSearchParams {
  const page = typeof input.page === 'number' && Number.isSafeInteger(input.page) && input.page > 0 && input.page <= 10000
    ? input.page
    : 1
  return new URLSearchParams({ page: String(page), [sizeField]: String(size) })
}

/**
 * Project one API key onto its public fields.
 * @param data - upstream key record.
 * @returns only the fields the console renders.
 */
function publicKey(data: unknown): Record<string, unknown> {
  const record = isObject(data) ? data : {}
  return Object.fromEntries(keyFields.filter(field => Object.hasOwn(record, field)).map(field => [field, record[field]]))
}

/**
 * Validate the options of one new API key.
 * @param input - caller-supplied arguments.
 * @returns the upstream request body.
 * @throws AccountInputError when any option is out of range.
 */
function keyOptions(input: Record<string, unknown>): Record<string, unknown> {
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 100) throw new AccountInputError('Key names must be 1–100 characters.')
  const options: Record<string, unknown> = { name }
  for (const field of keyFields.filter(entry => entry.startsWith('rateLimit') || entry.startsWith('weekly'))) {
    const value = input[field]
    if (value === undefined) continue
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
      throw new AccountInputError('Invalid key limit.')
    }
    options[field] = value
  }
  if (input.expiresAt !== undefined) {
    const expiresAt = input.expiresAt
    if (typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() / 1000) {
      throw new AccountInputError('The key expiration must be in the future.')
    }
    options.expiresAt = expiresAt
  }
  if (input.allowedIPs !== undefined) {
    const allowed = input.allowedIPs
    if (!Array.isArray(allowed) || allowed.length > 32
      || allowed.some(value => typeof value !== 'string' || !/^[a-f0-9.:/]{1,64}$/i.test(value))) {
      throw new AccountInputError('Invalid IP allowlist.')
    }
    options.allowedIPs = allowed
  }
  return options
}

/**
 * Read the HTTP status of a rejected upstream value.
 * @param error - rejected value.
 * @returns the status, or undefined when the value carries none.
 */
function statusOf(error: unknown): number | undefined {
  return isObject(error) && typeof error.status === 'number' ? error.status : undefined
}

/**
 * Execute a fixed, tenant-scoped personal operation and omit key secrets from every response.
 * @param session - the live Desktop login the operation is pinned to.
 * @param endpoint - RPC endpoint name.
 * @param input - caller-supplied arguments.
 * @param request - the tenant-scoped requester.
 * @returns the operation result, with every key secret omitted.
 * @throws AccountInputError for an unknown endpoint or an invalid argument.
 */
export async function runAccountOperation(
  session: TenantSession,
  endpoint: string,
  input: Record<string, unknown> | undefined,
  request: AccountRequest,
): Promise<unknown> {
  const params = input ?? {}
  const tenantId = session.tenant.id
  const tenant = `${root}${encodeURIComponent(tenantId)}`
  const me = `${tenant}/me/`
  const read = (suffix: string): Promise<unknown> => request(me + suffix)
  const subscription = (suffix: string): string => `subscriptions/${identifier(params.id)}${suffix}`
  const key = (suffix: string): string => `tokens/${identifier(params.id)}${suffix}`
  const write = (suffix: string, method: string, body?: unknown): Promise<unknown> => {
    if (params.tenantId !== tenantId) throw new AccountInputError('The selected tenant changed. Reload before continuing.')
    session.signal.throwIfAborted()
    return request(me + suffix, { method, body })
  }

  switch (endpoint) {
    case 'account.scope':
      return { tenantId, tenantName: session.tenant.displayName || session.tenant.name || tenantId, username: session.user?.name }
    case 'account.overview': {
      const [account, current, quota] = await Promise.all([
        read('account'),
        read('subscription').catch((error) => {
          if (statusOf(error) === 404) return null
          throw error
        }),
        read('quota'),
      ])
      return { account, subscription: current, quota }
    }
    case 'account.plans':
      return request(`${tenant}/plans`)
    case 'account.prices':
      return read('prices')
    case 'account.purchases':
      return read(`purchases?${paginate(params, 'size')}`)
    case 'account.purchaseDetail':
      return read(`purchases/${identifier(params.id)}`)
    case 'account.usage':
      return read(`usages?${paginate(params, 'size')}`)
    case 'account.upgradeQuote':
      return read(`${subscription('/upgrade')}?${new URLSearchParams({ planId: identifier(params.planId) })}`)
    case 'account.purchase':
      return write('subscriptions:purchase', 'POST', {
        planId: identifier(params.planId), idempotencyKey: orderKey(params.orderKey),
        autoRenew: flag(params.autoRenew), allowOverageCharge: flag(params.allowOverageCharge),
      })
    case 'account.upgrade':
      return write(subscription('/upgrade'), 'POST', { planId: identifier(params.planId), externalId: orderKey(params.orderKey) })
    case 'account.reset':
      return write(subscription(':reset'), 'POST', { idempotencyKey: orderKey(params.orderKey) })
    case 'account.resetQuota':
      await write(subscription(':reset-quota'), 'POST', { idempotencyKey: orderKey(params.orderKey) })
      return null
    case 'account.cancel':
      await write(subscription(':cancel'), 'POST')
      return null
    case 'account.autoRenew':
      await write(subscription(''), 'PATCH', { autoRenew: flag(params.value) })
      return null
    case 'account.overage':
      await write('account', 'PATCH', { allowOverageCharge: flag(params.value) })
      return null
    case 'keys.list': {
      const result = await read(`tokens?${paginate(params, 'limit')}`)
      const tokens = isObject(result) ? result.tokens : undefined
      if (!Array.isArray(tokens)) throw new Error('AIRouter returned an invalid API key list.')
      return { items: tokens.map(publicKey), totalPages: isObject(result) ? result.totalPages : undefined }
    }
    case 'keys.create':
      return publicKey(await write('tokens', 'POST', keyOptions(params)))
    case 'keys.enable':
    case 'keys.disable':
      await write(key(endpoint === 'keys.enable' ? '/enable' : '/disable'), 'PATCH')
      return null
    case 'keys.delete':
      await write(key(''), 'DELETE')
      return null
    default:
      throw new AccountInputError('Unknown AIRouter account operation.')
  }
}
