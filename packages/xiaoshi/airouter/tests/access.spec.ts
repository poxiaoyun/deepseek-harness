import { expect, it } from 'vitest'
import { isBusinessOperation } from '@xiaoshiai/dsh-gateway'
import { apply } from '../src/index.ts'

it('exposes only personal tools without Boss, even with a deployment credential', () => {
  const names: string[] = []
  const scope = {
    tools: { register: ({ name }: { name: string }) => names.push(name) },
    effect: (run: () => void) => { run() },
    provide: () => () => {},
    inject(keys: string[], run: (ctx: object) => void) {
      if (keys.includes('tools')) run(this)
    },
  }
  apply(scope as never, { serviceToken: 'deployment' } as never)
  expect(names.sort()).toEqual(['airouter_audit', 'airouter_balance', 'airouter_usage'])
})

it('requires both a registered Boss tool and an active admin session for recorded dashboards', async () => {
  const controller = new AbortController()
  const session = { user: { name: 'admin' }, token: 'sample', expiresAt: Date.now() + 60000, signal: controller.signal }
  let installed = false
  const auth = { surface: 'desktop', currentSession: () => session }
  const tools = { get: (key: string) => installed && key === 'rune_boss_call' ? {} : undefined }
  let rpc!: (...args: unknown[]) => Promise<unknown>
  const scope = {
    get: (key: string) => key === 'tools' ? tools : auth,
    connection: { rpc: { handle: (_path: string, handler: typeof rpc) => { rpc = handler } } },
    effect: (run: () => void) => { run() },
    provide: () => () => {},
    inject(keys: string[], run: (ctx: object) => void) {
      if (keys.includes('connection')) run(this)
    },
  }
  apply(scope as never, {} as never)
  const check = () => rpc('boss.access', {}, undefined, { principal: { kind: 'owner' } })
  expect(await check()).toEqual({ ok: true, value: false })
  installed = true
  expect(await check()).toEqual({ ok: true, value: true })
  session.user.name = 'member'
  expect(await check()).toEqual({ ok: true, value: false })
  session.user.name = 'admin'
  controller.abort()
  expect(await check()).toEqual({ ok: true, value: false })
})

it('excludes management dashboards from business API calls and discovery', () => {
  for (const path of ['/api/airouter/v1/operations/dashboard', '/api/airouter/v1/channel-dashboard',
    '/api/airouter/v1/usage/dashboard', '/api/airouter/v1/performance/dashboard']) {
    expect(isBusinessOperation({ method: 'GET', path })).toBe(false)
    expect(isBusinessOperation({ method: 'GET', path }, { template: true })).toBe(false)
  }
  expect(isBusinessOperation({ method: 'GET', path: '/api/airouter/v1/me/usage/dashboard' })).toBe(true)
})
