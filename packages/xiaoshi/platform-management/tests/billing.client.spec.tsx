// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import { afterEach, expect, it, vi } from 'vitest'
import { BillingSettings } from '../src/client/billing.tsx'
import { registerDictionaries } from '../src/client/locales.ts'
import type { ChannelConnection } from '../src/client/wire.ts'

let labels: Record<string, string> = {}
registerDictionaries((namespace, locale, dictionary) => {
  if (namespace === 'xiaoshiAirouterAccount' && locale === 'zh') labels = dictionary
  return () => {}
})
const t: Translate = (key, args) => (labels[key] ?? key).replace(/\{(\w+)\}/g, (_template, name: string) => String(args?.[name] ?? ''))
const scope = { tenantId: 'tenant-a', tenantName: '测试租户', username: 'member', consoleOrigin: 'https://rune.fixture.test' }

afterEach(cleanup)

it('renders actual subscription credits, quotas, and money and sends plan decisions to the Console', async () => {
  const data: Record<string, unknown> = {
    'account.overview': {
      subscription: { planId: '8', productId: 'standard', planLevel: 1, status: 'active', endTimestamp: '2026-12-17T12:00:00Z' },
      quota: { creditRemaining: '1800', creditLimit: '4000', limits: [{ planId: '101', metric: 'requests', remaining: '20', limit: '100' }] },
      account: { billingOpened: true, availableBalance: '120.40', currency: 'CNY' },
    },
    'account.plans': { items: [
      { id: '8', name: 'Plus', productId: 'standard', level: 1 },
      { id: '9', name: 'ultra', productId: 'standard', level: 2 },
    ] },
    'account.usage': { size: 20, total: 21, items: [
      { id: '1', model: 'model-a', totalTokens: '1250', pricingStatus: 'calculated', costAmount: '0.0123', currency: 'CNY' },
      { id: '2', model: 'model-b', pricingStatus: 'price-missing', costAmount: '99.99', currency: 'CNY' },
    ] },
    'account.purchases': { size: 20, total: 1, items: [{ id: 'order-1', kind: 'renew', amount: '25.00', paymentState: 'paid' }] },
  }
  const call = vi.fn<ChannelConnection['rpc']['call']>(async (_channel, endpoint) => ({ ok: true, value: data[endpoint] }))
  render(<BillingSettings t={t} scope={scope} connection={{ rpc: { call } }} />)

  const upgrade = await screen.findByRole('link', { name: '升级套餐' })
  expect(upgrade.getAttribute('href')).toBe('https://rune.fixture.test/console/chatapp/tenants/tenant-a/subscribe/standard')
  expect(upgrade.getAttribute('target')).toBe('_blank')
  expect(upgrade.getAttribute('rel')).toBe('noopener noreferrer')
  expect(screen.getAllByRole('link')).toEqual([upgrade])
  expect(screen.getByRole('heading', { name: 'Plus' })).toBeTruthy()
  expect(screen.getByText('1,800')).toBeTruthy()
  expect(screen.getByText('120.40 CNY')).toBeTruthy()
  expect(screen.getByRole('progressbar', { name: '订阅点数' })).toHaveProperty('value', 0.45)
  expect(screen.getByRole('progressbar', { name: '请求次数' })).toHaveProperty('value', 0.2)
  expect(call.mock.calls.filter(([channel]) => channel === '/xiaoshi-airouter').map(([, endpoint]) => endpoint))
    .toEqual(['account.overview', 'account.plans'])

  fireEvent.click(screen.getByRole('tab', { name: '消耗明细' }))
  const usage = await screen.findByRole('table', { name: '消耗明细' })
  expect(within(usage).getByText('0.0123 CNY')).toBeTruthy()
  expect(within(usage).getByText('缺少费率')).toBeTruthy()
  expect(within(usage).queryByText('99.99 CNY')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '下一页' }))
  expect(call.mock.calls.at(-1)?.slice(1, 3)).toEqual(['account.usage', { page: 2 }])

  fireEvent.click(screen.getByRole('tab', { name: '购买记录' }))
  const orders = await screen.findByRole('table', { name: '购买记录' })
  expect(within(orders).getByText('25.00 CNY')).toBeTruthy()
  expect(within(orders).getAllByRole('columnheader')).toHaveLength(4)
  expect(within(orders).queryByRole('button')).toBeNull()
  expect(call.mock.calls.filter(([channel]) => channel === '/xiaoshi-airouter').map(([, endpoint]) => endpoint)).toEqual([
    'account.overview', 'account.plans', 'account.usage', 'account.usage', 'account.purchases',
  ])
})

it('refreshes separate package windows and retains dated data when a refresh fails', async () => {
  vi.useFakeTimers()
  try {
    let remaining = '600'
    let fail = false
    const call = vi.fn<ChannelConnection['rpc']['call']>(async (_channel, endpoint) => {
      if (endpoint !== 'billing.quotas') return { ok: true, value: {} }
      if (fail) throw new Error('upstream disconnected')
      return { ok: true, value: {
        tenantId: scope.tenantId, observedAt: '2026-12-11T09:30:00Z', refreshAfterMs: 30_000, more: false,
        packages: [{
          id: 'pkg-a', currency: 'CREDITS', windows: [
            { name: 'short', interval: '5h0m0s', mode: 'from-first-use', limit: '1000', used: '400',
              reserved: '0', remaining, nextResetTimestamp: '2026-12-11T14:00:00Z' },
            { name: 'week', interval: '168h0m0s', mode: 'fixed', limit: '8000', used: '2000',
              reserved: '0', remaining: '6000', nextResetTimestamp: '2026-12-17T09:30:00Z' },
          ],
        }],
      } }
    })
    const view = render(<BillingSettings t={t} scope={scope} connection={{ rpc: { call } }} />)
    await act(async () => {})
    expect(screen.getByRole('progressbar', { name: '5 小时额度' })).toHaveProperty('value', 0.6)
    expect(screen.getByRole('progressbar', { name: '每周额度' })).toHaveProperty('value', 0.75)
    remaining = '500'
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(screen.getByRole('progressbar', { name: '5 小时额度' })).toHaveProperty('value', 0.5)
    expect(call.mock.calls.filter(([, endpoint]) => endpoint === 'billing.quotas')).toHaveLength(2)
    fail = true
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(screen.getByRole('progressbar', { name: '5 小时额度' })).toHaveProperty('value', 0.5)
    expect(screen.getByText(/^刷新失败，当前展示/)).toBeTruthy()
    expect(screen.queryByText('upstream disconnected')).toBeNull()
    view.unmount()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it('opens the deployed Rune Console path with the current tenant ID and product ID', async () => {
  const call = vi.fn<ChannelConnection['rpc']['call']>(async (_channel, endpoint) => ({
    ok: true,
    value: endpoint === 'account.overview'
      ? { subscription: { planName: 'plus', planId: '8', productId: '1', status: 'active' } }
      : { items: [] },
  }))
  const demoScope = { ...scope, tenantId: 'demo', consoleOrigin: 'https://rune.exp.xiaoshiai.cn' }
  render(<BillingSettings t={t} scope={demoScope} connection={{ rpc: { call } }} />)

  const upgrade = await screen.findByRole('link', { name: '升级套餐' })
  expect(upgrade.getAttribute('href')).toBe('https://rune.exp.xiaoshiai.cn/console/chatapp/tenants/demo/subscribe/1')
})

it('omits unavailable amounts and upgrade actions when account data is partial', async () => {
  const call = vi.fn<ChannelConnection['rpc']['call']>(async () => ({
    ok: true, value: { subscription: null, quota: { limits: [] }, incomplete: true },
  }))
  render(<BillingSettings t={t} scope={scope} connection={{ rpc: { call } }} />)

  expect(await screen.findByText('部分账单数据暂未加载，请刷新重试。')).toBeTruthy()
  expect(screen.getByRole('heading', { name: '当前没有生效的订阅' })).toBeTruthy()
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.queryByRole('heading', { name: '订阅剩余点数' })).toBeNull()
  expect(screen.queryByRole('heading', { name: '租户可用余额' })).toBeNull()
  expect(screen.queryByText('当前账号暂无额度数据。')).toBeNull()
})

it('shows no upgrade or management action for Ultra', async () => {
  const call = vi.fn<ChannelConnection['rpc']['call']>(async (_channel, endpoint) => ({
    ok: true,
    value: endpoint === 'account.overview'
      ? { subscription: { planId: '9', planName: 'ultra', productId: 'standard', status: 'active', planLevel: 2 } }
      : { items: [{ id: '10', name: 'other', productId: 'standard', level: 3 }] },
  }))
  render(<BillingSettings t={t} scope={scope} connection={{ rpc: { call } }} />)

  expect(await screen.findByRole('heading', { name: 'ultra' })).toBeTruthy()
  expect(screen.queryByRole('link')).toBeNull()
})
