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

/** The selected key's public fields, safe to return to Settings. */
export interface InferenceKeyIdentity {
  readonly id: string
  readonly name: string | undefined
}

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
 * @param apiserverUrl - Rune gateway URL used to resolve Console links.
 * @param endpoint - RPC endpoint name.
 * @param input - caller-supplied arguments.
 * @param request - the tenant-scoped requester.
 * @param currentKey - public key selection for inference, or undefined when selection could not be checked.
 * @returns the operation result, with every key secret omitted.
 * @throws AccountInputError for an unknown endpoint or an invalid argument.
 */
export async function runAccountOperation(
  session: TenantSession,
  apiserverUrl: string,
  endpoint: string,
  input: Record<string, unknown> | undefined,
  request: AccountRequest,
  currentKey: () => Promise<InferenceKeyIdentity | null | undefined>,
): Promise<unknown> {
  const params = input ?? {}
  const tenantId = session.tenant.id
  const tenant = `${root}${encodeURIComponent(tenantId)}`
  const me = `${tenant}/me/`
  const read = (suffix: string): Promise<unknown> => request(me + suffix)
  switch (endpoint) {
    case 'account.scope':
      return {
        tenantId, tenantName: session.tenant.displayName || session.tenant.name || tenantId,
        username: session.user.name, consoleOrigin: new URL(apiserverUrl).origin,
      }
    case 'account.overview': {
      const [account, subscription, quota] = await Promise.allSettled([
        read('account'),
        read('subscription').catch((error) => {
          if (statusOf(error) === 404) return null
          throw error
        }),
        read('quota'),
      ])
      session.signal.throwIfAborted()
      if (account.status === 'rejected' && subscription.status === 'rejected' && quota.status === 'rejected') {
        throw account.reason
      }
      return {
        ...(account.status === 'fulfilled' ? { account: account.value } : {}),
        ...(subscription.status === 'fulfilled' ? { subscription: subscription.value } : {}),
        ...(quota.status === 'fulfilled' ? { quota: quota.value } : {}),
        incomplete: [account, subscription, quota].some(result => result.status === 'rejected'),
      }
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
    case 'keys.list': {
      const [result, selected] = await Promise.all([read(`tokens?${paginate(params, 'limit')}`), currentKey()])
      const tokens = isObject(result) ? result.tokens : undefined
      if (!Array.isArray(tokens)) throw new Error('AIRouter returned an invalid API key list.')
      return { items: tokens.map(publicKey), totalPages: isObject(result) ? result.totalPages : undefined, currentKey: selected }
    }
    case 'keys.enable':
    case 'keys.disable': {
      if (params.tenantId !== tenantId) throw new AccountInputError('The selected tenant changed. Reload before continuing.')
      session.signal.throwIfAborted()
      const action = endpoint === 'keys.enable' ? 'enable' : 'disable'
      await request(`${me}tokens/${identifier(params.id)}/${action}`, { method: 'PATCH' })
      return null
    }
    default:
      throw new AccountInputError('Unknown AIRouter account operation.')
  }
}
