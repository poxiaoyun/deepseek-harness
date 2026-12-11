import { expect, it, vi } from 'vitest'
import type { GatewayCall, GatewaySession } from '@xiaoshiai/dsh-gateway'
import { readBillingQuotas } from '../src/billing.ts'

const session: GatewaySession = {
  token: 'fixture', signal: new AbortController().signal, tenant: { id: 'team' },
}

it('reads only the tenant package business route and preserves Billing window projections', async () => {
  const item = {
    id: 'pkg', organization: 'team', service: 'airouter', state: 'active', value: { currency: 'CREDITS' },
    windows: [{
      name: '5h', interval: '5h0m0s', mode: 'from-first-use',
      limit: '1500', used: '1400', reserved: '100', nextResetTimestamp: '2026-12-11T18:00:00Z',
    }],
  }
  const request = vi.fn<GatewayCall>(async () => ({
    status: 200, etag: undefined, data: { items: [item], continue: 'next' },
  }))
  const result = await readBillingQuotas(session, request, 30_000)
  expect(request).toHaveBeenCalledWith(session, {
    method: 'GET', path: '/api/billing/organizations/team/packages', query: { service: 'airouter', limit: 100 },
  })
  expect(result).toMatchObject({
    tenantId: 'team', more: true, refreshAfterMs: 30_000,
    packages: [{ id: 'pkg', currency: 'CREDITS', windows: [{ remaining: '0', reserved: '100' }] }],
  })
  expect(result.observedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
})

it('rejects cross-tenant results and propagates unavailable Billing without inventing balances', async () => {
  const request: GatewayCall = async () => ({
    status: 200, etag: undefined, data: { items: [{ organization: 'other', service: 'airouter' }] },
  })
  await expect(readBillingQuotas(session, request, 30_000)).rejects.toThrow(/outside the selected scope/)
  const offline: GatewayCall = async () => { throw new Error('unavailable') }
  await expect(readBillingQuotas(session, offline, 30_000)).rejects.toThrow('unavailable')
})
