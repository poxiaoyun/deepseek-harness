// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import { afterEach, expect, it, vi } from 'vitest'
import { BusinessView } from '../src/client/BusinessCard.tsx'
import type { ChannelConnection } from '../src/client/wire.ts'
import type { BusinessReport } from '../src/business-report.ts'

const t: Translate = key => key
function setup(monitorAfter = false) {
  vi.useFakeTimers()
  const initial: BusinessReport = {
    kind: 'task', title: '部署计划', owner: 'member', origin: 'https://rune.fixture.test', tenant: 'team',
    at: Date.now(), tracking: true, taskId: 'task', scope: { cluster: 'develop', workspace: 'lab' }, monitorAfter,
    rows: [{ name: 'Go Demo', state: 'submitted', phase: 'Starting', instance: 'go-demo' }],
  }
  const call = vi.fn<ChannelConnection['rpc']['call']>(async () => ({ ok: true, value: {
    ...initial, tracking: false, rows: [{ ...initial.rows[0], phase: 'Running' }],
  } }))
  render(<BusinessView initial={initial} connection={{ rpc: { call } }} t={t} />)
  return call
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('distinguishes an accepted operation awaiting processing from unsent steps', () => {
  const call = vi.fn<ChannelConnection['rpc']['call']>()
  render(<BusinessView initial={{
    kind: 'task', title: '同步计划', owner: 'member', origin: 'https://rune.fixture.test', tenant: 'team',
    at: Date.now(), rows: [{ name: 'Mirror', state: 'submitted', phase: 'pending' }, { name: 'Next', state: 'pending' }],
  }} connection={{ rpc: { call } }} t={t} />)
  expect(screen.getByText('submitted · waitingStatus')).toBeDefined()
  expect(screen.getByText('pending')).toBeDefined()
})

it('polls only the approved receipt and stops when its target is running', async () => {
  const call = setup()
  expect(screen.getByText('submitted · Starting')).toBeDefined()
  await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
  expect(screen.getByText('submitted · Running')).toBeDefined()
  await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
  expect(call).toHaveBeenCalledTimes(1)
  expect(call.mock.calls[0]?.slice(0, 3)).toMatchObject(['/xiaoshi-platform', 'task.observe', { taskId: 'task', tenantId: 'team' }])
})

it('stops local tracking without attempting to stop a remote resource', async () => {
  const call = setup()
  fireEvent.click(screen.getByRole('button', { name: 'stopTracking' }))
  await act(async () => { await vi.advanceTimersByTimeAsync(60000) })
  expect(call).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'refreshReport' }))
  await act(async () => { await vi.advanceTimersByTimeAsync(1) })
  expect(screen.getByText('submitted · Running')).toBeDefined()
})

it('opens the requested monitoring view only after observing the original deployment running', async () => {
  const call = setup(true)
  expect(call).not.toHaveBeenCalled()
  await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
  expect(call.mock.calls[1]?.slice(0, 3)).toMatchObject(['/xiaoshi-platform', 'monitoring', {
    scope: { tenant: 'team', cluster: 'develop', workspace: 'lab', instance: 'go-demo' },
  }])
  expect(call).toHaveBeenCalledTimes(2)
})

it('links Plus owners to their own Console product and keeps quota windows separate', async () => {
  const call = vi.fn<ChannelConnection['rpc']['call']>(async (_channel, endpoint) => ({
    ok: true, value: endpoint === 'account.overview'
      ? { subscription: { status: 'active', planId: 'plus-id' } }
      : { items: [{ name: 'Plus', id: 'plus-id', productId: '1' }] },
  }))
  render(<BusinessView initial={{
    kind: 'quota', title: '额度', owner: 'member', origin: 'https://rune.fixture.test', tenant: 'team',
    at: Date.now(), rows: [{ name: '5 小时', state: '0 / 100', progress: 0 }, { name: '每周', state: '50 / 100', progress: 0.5 }],
  }} connection={{ rpc: { call } }} t={t} />)
  const link = await screen.findByRole('link', { name: 'upgradePlan' })
  expect(link.getAttribute('href')).toBe('https://rune.fixture.test/console/chatapp/tenants/team/subscribe/1')
  expect(screen.getAllByRole('progressbar')).toHaveLength(2)
})
