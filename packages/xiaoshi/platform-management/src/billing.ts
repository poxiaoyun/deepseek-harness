/** Tenant-owned Billing package windows, read through the APIServer business boundary. */
import {
  assertBusinessOperation, isObject, segment, type GatewayCall, type GatewaySession,
} from '@xiaoshiai/dsh-gateway'

function decimal(value: unknown): string {
  if (typeof value !== 'string' || !/^\d+(?:\.\d{1,6})?$/.test(value)) throw new Error('Billing returned an invalid quota amount.')
  return value
}

function quotaWindow(value: unknown) {
  if (!isObject(value) || typeof value.name !== 'string' || typeof value.interval !== 'string'
    || !['fixed', 'from-first-use'].includes(String(value.mode))) throw new Error('Billing returned an invalid quota window.')
  const reset = value.nextResetTimestamp
  if (reset !== undefined && (typeof reset !== 'string' || !Number.isFinite(Date.parse(reset)))) {
    throw new Error('Billing returned an invalid reset time.')
  }
  return {
    name: value.name, interval: value.interval, mode: value.mode,
    limit: decimal(value.limit), used: decimal(value.used), reserved: decimal(value.reserved),
    // Billing omits remaining when the read-time projection is zero.
    remaining: decimal(value.remaining ?? '0'),
    ...(reset === undefined ? {} : { nextResetTimestamp: reset }),
  }
}

/**
 * Read a bounded page of the selected tenant's AIRouter entitlement windows.
 * @param session - Current authenticated tenant and operation lifetime.
 * @param request - APIServer transport carrying the same credential.
 * @param refreshAfterMs - Configured refresh interval for the visible quota view.
 * @returns Tenant package windows with their currency and authoritative observation time.
 */
export async function readBillingQuotas(session: GatewaySession, request: GatewayCall, refreshAfterMs: number) {
  const tenant = session.tenant?.id
  if (tenant === undefined) throw new Error('Rune tenant required.')
  const operation = {
    method: 'GET', path: `/api/billing/organizations/${segment(tenant)}/packages`,
    query: { service: 'airouter', limit: 100 },
  }
  assertBusinessOperation(operation, session)
  const response = await request(session, operation)
  session.signal.throwIfAborted()
  if (!isObject(response.data) || !Array.isArray(response.data.items)) throw new Error('Billing returned an invalid package list.')
  const packages = response.data.items.flatMap((item) => {
    if (!isObject(item) || item.organization !== tenant || item.service !== 'airouter') {
      throw new Error('Billing returned a package outside the selected scope.')
    }
    if (!['active', 'exhausted'].includes(String(item.state)) || !Array.isArray(item.windows) || item.windows.length === 0) return []
    if (typeof item.id !== 'string' || !isObject(item.value) || typeof item.value.currency !== 'string') {
      throw new Error('Billing returned an invalid quota package.')
    }
    return [{
      id: item.id, currency: item.value.currency,
      windows: item.windows.map(quotaWindow),
    }]
  })
  return {
    tenantId: tenant, packages, more: Boolean(response.data.continue),
    observedAt: new Date().toISOString(), refreshAfterMs,
  }
}
