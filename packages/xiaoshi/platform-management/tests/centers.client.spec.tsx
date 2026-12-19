// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { DesktopIdentity } from '../src/client/desktop.ts'
import { Workbench } from '../src/client/Workbench.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const origin = 'https://rune.test'
const identity = { tenant: { id: 'team' }, user: { name: 'member' } }
const scope = { cluster: 'dev', workspace: 'lab' }
const report = { tenant: 'team', owner: 'member', origin, at: 1, scope, title: 'Report' }
const start = '2026-12-18T10:00:00Z'
const end = '2026-12-18T11:00:00Z'
const endpoints: Record<string, unknown> = {
  overview: { apiserverUrl: origin },
  'resource.scope': { ...scope, clusters: [{ id: 'dev' }], workspaces: [{ id: 'lab' }] },
  'resource.instances': { ...report, kind: 'list', rows: [{ instance: 'go', name: 'Go', state: 'Running' }] },
  'resource.jobs': { ...report, kind: 'list', rows: [{ name: 'Training', state: 'Pending' }], more: true },
  'resource.datasets': { ...report, kind: 'list', rows: [{ name: 'Corpus', state: 'private' }] },
  'resource.events': { items: [{ reason: 'Started', count: 1, at: end, object: 'pod-1', warning: false }] },
  'task.recent': [{ title: 'Deploy', at: 1, taskId: 'receipt', states: ['submitted', 'failed'] }],
  'task.observe': { ...report, kind: 'task', taskId: 'receipt', rows: [{ name: 'Service', state: 'submitted', phase: 'Running' }] },
  monitoring: {
    scope: { ...scope, tenant: 'team', instance: 'go' }, window: { start, end, step: '60s', minutes: 60 },
    metrics: [{ name: 'cpu', unit: 'percent', aggregation: 'avg', status: 'ok', sampleCount: 2,
      min: 10, max: 30, average: 20, latest: 30, latestAt: end, trend: [[start, 10], [end, 30]] }],
  },
}

function mount(view: 'tasks' | 'resources', guest = false) {
  let change: ((user: DesktopIdentity | undefined) => void) | undefined
  vi.stubGlobal('dshDesktop', {
    xiaoshiIdentity: () => guest ? undefined : identity,
    subscribeXiaoshiIdentity: (listener: typeof change) => { change = listener },
    xiaoshiSignIn: vi.fn(),
  })
  const values = { ...endpoints }
  const call = vi.fn((_channel: string, endpoint: string, payload: { tenantId?: string }) =>
    Promise.resolve(payload.tenantId === 'other' || !values[endpoint]
      ? { ok: false, error: { message: 'internal data', details: {} } }
      : { ok: true, value: values[endpoint] }))
  const ask = vi.fn()
  const openLocalSession = vi.fn()
  const props = {
    view, connection: { rpc: { call } }, ask, openLocalSession,
    useSessions: () => ({ ids: ['one'], byId: { one: { id: 'one', title: 'Local review' } } }),
    useWorkspaces: (select: (value: unknown) => unknown) => select({ items: [], archivedSessionIds: [] }),
    useSessionStatus: () => new Map([['one', { pendingInteraction: { kind: 'plan-review' } }]]),
    localT: (key: string) => key,
    t: (key: string, params: unknown) => key === 'formatLocale' ? 'en' : key === 'draft' ? JSON.stringify(params) : key,
  } as unknown as Parameters<typeof Workbench>[0]
  render(<Workbench {...props} />)
  return { call, values, ask, openLocalSession, switchTenant: () => { change?.({ ...identity, tenant: { id: 'other' } }) } }
}

it('opens the original local review without reading tenant data while signed out', () => {
  const { call, openLocalSession } = mount('tasks', true)
  fireEvent.click(screen.getByText('Local review'))
  expect(openLocalSession).toHaveBeenCalledWith('one')
  expect(screen.getByText('quickSignIn')).toBeTruthy()
  expect(call).not.toHaveBeenCalled()
})

it('only reads a receipt on demand and clears it on tenant change', async () => {
  const { call, switchTenant } = mount('tasks')
  expect(await screen.findByText('partial')).toBeTruthy()
  fireEvent.click(screen.getByText('check'))
  expect(await screen.findByText('Service')).toBeTruthy()
  expect(call.mock.calls.map(args => args[1])).toEqual(['overview', 'task.recent', 'task.observe'])
  act(switchTenant)
  expect(screen.queryByText('Service')).toBeNull()
  expect(screen.queryByText('Deploy')).toBeNull()
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.queryByText('internal data')).toBeNull()
})

it('keeps the selected sample and object in a draft, breaks missing data and pages jobs', async () => {
  const { call, ask } = mount('resources')
  fireEvent.click(await screen.findByText('detail'))
  expect(await screen.findByText('pod-1')).toBeTruthy()
  const slider = await screen.findByRole('slider')
  expect(slider.querySelector('polyline')).toBeNull()
  fireEvent.keyDown(slider, { key: 'Home' })
  fireEvent.click(screen.getByText('follow'))
  expect(JSON.parse(String(ask.mock.calls[0]?.[0]))).toMatchObject({ ...scope, tenant: 'team', instance: 'go', at: start, metric: 'cpu' })
  fireEvent.click(screen.getByText('back'))
  fireEvent.click(screen.getByText('jobs'))
  expect(await screen.findByText('Training')).toBeTruthy()
  fireEvent.click(screen.getByText('next'))
  expect(call.mock.calls.at(-1)?.slice(1, 3)).toMatchObject(['resource.jobs', { ...scope, page: 2, tenantId: 'team' }])
  fireEvent.click(screen.getByText('datasets'))
  expect(await screen.findByText('Corpus')).toBeTruthy()
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(call.mock.calls.at(-1)?.[2]).toEqual({ tenantId: 'team', owner: 'member', origin, page: 1 })
})

it('closes stale detail when an instance is no longer on the refreshed page', async () => {
  const { values } = mount('resources')
  fireEvent.click(await screen.findByText('detail'))
  expect(await screen.findByText('pod-1')).toBeTruthy()
  values['resource.instances'] = { ...report, kind: 'list', rows: [] }
  fireEvent.click(screen.getByText('refreshReport'))
  expect(await screen.findByText('missingRow')).toBeTruthy()
  expect(screen.queryByText('pod-1')).toBeNull()
  expect(screen.queryByRole('slider')).toBeNull()
})
