import { expect, it } from 'vitest'
import {
  assertBusinessOperation, createCatalog, prepareRequest, type GatewayCall, type GatewaySession,
} from '@xiaoshiai/dsh-gateway'

const session: GatewaySession = {
  token: 'fixture', signal: new AbortController().signal, tenant: { id: 'team' }, user: { name: 'member' },
}

it('discovers tenant package windows and summaries when Billing publishes no OpenAPI', async () => {
  const request: GatewayCall = async () => ({ status: 200, etag: undefined, data: { openapi: '3.1.0', paths: {} } })
  const catalog = createCatalog({ catalogTtlMs: 0 }, request)
  const routes = await catalog(session)
  for (const suffix of ['/packages', '/packages/{package}', '/summary', '/period-summaries', '/catalog', '/plans']) {
    expect(routes.has('GET /api/billing/organizations/{organization}' + suffix)).toBe(true)
  }
  const route = routes.get('GET /api/billing/organizations/{organization}/packages')!
  expect(prepareRequest(route, { pathParams: { organization: 'team' }, query: { service: 'airouter', limit: 100 } }))
    .toMatchObject({ path: '/api/billing/organizations/team/packages', query: { service: 'airouter', limit: 100 } })
})

it('keeps management operations and another tenant outside the executor business boundary', () => {
  for (const [method, path] of [
    ['GET', '/api/billing/billingaccounts'],
    ['POST', '/api/billing/billingaccounts/account/transactions:credit'],
    ['GET', '/api/billing/packages'],
    ['POST', '/api/billing/organizations/team/packages/pkg:reset'],
    ['POST', '/api/billing/organizations/team/packages/pkg:revoke'],
    ['POST', '/api/billing/organizations/team/services/airouter/orders:create-priced'],
    ['POST', '/api/billing/organizations/team/orders/order:retry-fulfillment'],
    ['POST', '/api/billing/promotions'],
    ['GET', '/api/billing/organizations/other/packages'],
  ]) {
    expect(() => assertBusinessOperation({ method: method!, path: path! }, session)).toThrow(/业务权限/)
  }
  expect(() => assertBusinessOperation({ method: 'GET', path: '/api/billing/organizations/team/packages' }, session)).not.toThrow()
})

it('validates subscription SKU subjects against the Billing business request contract', async () => {
  const request: GatewayCall = async () => ({ status: 200, etag: undefined, data: { openapi: '3.1.0', paths: {} } })
  const routes = await createCatalog({ catalogTtlMs: 0 }, request)(session)
  const route = routes.get('POST /api/billing/organizations/{organization}/subscriptions')!
  expect(prepareRequest(route, {
    pathParams: { organization: 'team' }, body: { externalId: 'purchase', service: 'airouter', items: [{ subject: 'sku', quantity: '1' }] },
  }).body).toMatchObject({ items: [{ subject: 'sku', quantity: '1' }] })
  expect(() => prepareRequest(route, {
    pathParams: { organization: 'team' }, body: { externalId: 'purchase', items: [{ sku: 'sku', quantity: '1' }] },
  })).toThrow()
  expect([...routes.values()].some(item => item.path.includes('/offers'))).toBe(false)
})
