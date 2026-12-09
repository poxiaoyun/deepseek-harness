/** Exercise the Desktop Settings RPC and a confirmed deployment with a fixture APIServer. */
import { Context } from '@deepseek-ai/cordis'
import Include from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Agents, { type Agent } from '@deepseek-ai/dsh-agent'
import AgentDefaultModel from '@deepseek-ai/dsh-agent-default-model'
import { brandString } from '@deepseek-ai/dsh-brand'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import Llm, { type ToolCallId } from '@deepseek-ai/dsh-llm'
import { Session, SESSION_FORMAT_VERSION, type SessionId } from '@deepseek-ai/dsh-session'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as NativeRegistry from '@deepseek-ai/dsh-tool-registry-native'
import Tools from '@deepseek-ai/dsh-tools'
import UserQuestions from '@deepseek-ai/dsh-user-questions'
import * as Airouter from '@xiaoshiai/dsh-airouter'
import * as IAM from '@xiaoshiai/dsh-iam-auth'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as Platform from '../src/index.ts'

it('serves the tenant model catalog and submits Chart values only after confirmation', async () => {
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  vi.stubEnv('XIAOSHI_APISERVER_URL', undefined)
  const fetchHttp = globalThis.fetch
  const writes: unknown[] = []
  const instancePath = '/api/apps/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/instances'
  const flavorPath = '/api/cloud/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/flavors'
  const schema = Buffer.from(JSON.stringify({
    type: 'object',
    required: ['flavor'],
    properties: {
      flavor: { type: 'object', title: '资源规格', 'x-resource-enum': { resource: 'flavors', type: 'cpu,gpu' } },
      runtime: { type: 'object', required: ['version'], properties: {
        version: { type: 'string', default: '1.24', 'x-enum': [{ name: 'Go 1.24', value: '1.24' }] },
      } },
      rootfs: { type: 'object', required: ['size'], properties: { size: { type: 'string', default: '20Gi' } } },
    },
  })).toString('base64')
  const reply = (value: unknown): Response => Response.json(value)
  vi.stubGlobal('fetch', (async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.hostname !== 'rune.fixture.test') return fetchHttp(input, init)
    if (url.pathname === '/api/iam/current/profile') return reply({ name: 'member' })
    if (url.pathname === '/api/iam/current/tenants') return reply([
      { id: 'disabled', enabled: false }, { id: 'member', enabled: true }, { id: 'team', enabled: true },
    ])
    if (url.pathname === '/api/iam/avatars/user/member') return new Response(null, { status: 404 })
    if (url.pathname === '/api/cloud/tenants/team/clustermetadatas') return reply({ items: [{ id: 'develop' }] })
    if (url.pathname === '/api/cloud/tenants/team/clusters/develop/workspaces') return reply({ items: [{ id: 'lab' }] })
    if (url.pathname === '/api/airouter/v2/tenants/team/me/models') return reply({ models: [
      { id: 'fixture-model', metadata: { visibility: 'internal', channel: 'fixture-channel', routingPreferred: true } },
      { id: 'public-model', metadata: { visibility: 'public' } },
      { id: 'private-model', metadata: { visibility: 'private' } },
    ] })
    if (url.pathname === '/openapi/openapi.json') return reply({ openapi: '3.1.0', paths: {
      [instancePath]: { post: { requestBody: { required: true, content: {
        'application/json': { schema: { type: 'object', required: ['id', 'application', 'values'] } },
      } } } },
      [instancePath + '/{instance}']: { get: {} },
      [flavorPath]: { get: {
        parameters: ['page', 'size'].map(name => ({ in: 'query', name, schema: { type: 'string' } })),
      } },
    } })
    if (url.pathname === '/api/apps/tenants/system/applications') {
      expect(url.searchParams.get('search')).toBe('golang')
      expect(url.searchParams.get('view')).toBe('catalog')
      return reply({ items: [
        { id: 'restricted', labels: { 'app.xiaoshiai.cn/domain': 'system' } },
        { id: 'golang', latestVersion: { version: '1.4.1', displayName: 'Go 开发环境' } },
      ] })
    }
    if (url.pathname === '/api/apps/tenants/team/applications' || url.pathname === '/api/apps/applications') return reply({ items: [] })
    if (url.pathname === '/api/apps/tenants/system/applications/golang/versions') return reply({ items: [{ id: '1.4.1' }] })
    if (url.pathname === '/api/apps/tenants/system/applications/golang/versions/1.4.1') {
      return reply({ reference: 'system/golang:1.4.1', schema })
    }
    if (url.pathname === '/api/cloud/tenants/team/clusters/develop/workspaces/lab/flavors') {
      expect(url.searchParams.get('type')).toBe('cpu,gpu')
      expect(url.searchParams.get('page')).toBe('1')
      expect(url.searchParams.get('size')).toBe('50')
      return reply({ items: [{ id: 'cpu-small', name: '小型 CPU' }] })
    }
    if (url.pathname === '/api/apps/tenants/team/clusters/develop/workspaces/lab/instances' && init?.method === 'POST') {
      writes.push(JSON.parse(String(init.body)) as unknown)
      return reply({ id: 'go-demo' })
    }
    if (url.pathname === '/api/apps/tenants/team/clusters/develop/workspaces/lab/instances/go-demo') {
      return reply({ status: { phase: 'Running' } })
    }
    if (url.pathname === '/api/apps/tenants/team/clusters/develop/workspaces/lab/instances/missing') {
      return new Response(null, { status: 404 })
    }
    throw new Error(`Unexpected fixture route ${url.pathname}`)
  }) satisfies typeof fetch)

  ctx.baseUrl = new URL('./fixtures/', import.meta.url).href
  await ctx.plugin(Loader)
  Object.assign(ctx.loader.builtins, {
    include: Include, 'web-server': WebServer, connection: Connection, llm: Llm, 'agent-default-model': AgentDefaultModel,
    'session-projection': SessionProjection, agents: Agents, 'system-prompt': SystemPrompt, tools: Tools,
    'native-registry': NativeRegistry, 'user-questions': UserQuestions, iam: IAM, airouter: Airouter, platform: Platform,
  })
  await ctx.loader.create({ name: 'cordis:include', config: { path: new URL('./fixtures/cordis.yml', import.meta.url).href } })
  await ctx.loader.await()
  const peer = ctx.connection.createPeer({ principal: { kind: 'owner' } })
  ctx.connection.authentication.register({ authenticate: () => peer })
  const rpc = async (channel: string, method: string, payload: Record<string, unknown> = {}): Promise<unknown> => {
    const response = await fetchHttp(`${ctx.webServer.getOrigin()}${channel}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: 'fixture', method, payload }),
    })
    expect(response.status).toBe(200)
    return response.json()
  }

  expect(await rpc('/xiaoshi-iam', 'browserLoginOrigin')).toMatchObject({
    result: { ok: true, value: 'https://rune.fixture.test' },
  })
  expect(await rpc('/xiaoshi-iam', 'browserLogin', { token: 'fixture', tenant: 'disabled' })).toMatchObject({
    result: { ok: true, value: { signedIn: true, tenant: { id: 'member' } } },
  })
  expect(await rpc('/xiaoshi-iam', 'browserLogin', { token: 'fixture', tenant: 'team' })).toMatchObject({
    result: { ok: true, value: { signedIn: true, tenant: { id: 'team' } } },
  })
  const picker = await ctx.llm.listModels('xiaoshi-airouter')
  expect(picker.map(model => model.name)).toEqual(['fixture-model', 'public-model', 'private-model'])
  expect(await rpc('/xiaoshi-airouter', 'models')).toMatchObject({ result: { ok: true, value: [
    { id: picker[0]?.id, wireId: 'fixture-model', preferred: true, channel: 'fixture-channel', badge: { tone: 'info' } },
    { id: picker[1]?.id, wireId: 'public-model', badge: { tone: 'success' } },
    { id: picker[2]?.id, wireId: 'private-model', badge: { tone: 'neutral' } },
  ] } })

  const id = brandString<SessionId>('fixture-deploy')
  const agent = { ctx, id, session: Session.create(id, undefined, {
    id, version: SESSION_FORMAT_VERSION, createdAt: 0, isSeeded: false,
  }) } as Agent
  ctx.agents.enter(agent)
  const prompts: string[] = []
  let approve = false
  ctx.on('user-questions/request', async ({ questions }) => ({
    answers: questions.map((question) => {
      prompts.push(question.id)
      if (question.intent?.kind === 'plan-review') {
        expect(writes).toHaveLength(0)
        expect(question.detail).toContain('system/golang:1.4.1')
        return { id: question.id, selected: [approve ? '确认执行' : '取消操作'] }
      }
      return { id: question.id, selected: [question.options?.[0]?.label ?? ''] }
    }),
  }))
  const workflow = async (call: string, args: Record<string, unknown>): Promise<unknown> => {
    const batch = await ctx.tools.execute({ calls: [{
      type: 'tool-call', id: brandString<ToolCallId>(call), name: 'xiaoshi_workflow',
      arguments: JSON.stringify(args),
    }], signal: new AbortController().signal, agent })
    const result = batch.results[0]?.result
    expect(result?.isError, JSON.stringify(result?.content)).toBe(false)
    return result?.value
  }
  const deploy = (call: string): Promise<unknown> => workflow(call, {
    action: 'start', id: 'apps.instance.create',
    fields: { application: 'system/golang', name: 'Go Demo',
      ...(call === 'confirm' ? { cluster: '开发集群', workspace: '工作区名称' } : {}) },
  })
  expect(await deploy('cancel')).toMatchObject({ outcome: 'cancelled' })
  expect(prompts).toEqual(['cluster', 'workspace', 'chart', 'chart-version', 'values/flavor', 'values/runtime/version', 'confirm-platform-operation'])
  expect(writes).toHaveLength(0)
  approve = true
  prompts.length = 0
  const submitted = await deploy('confirm')
  const reference = { workflow: 'apps.instance.create', tenant: 'team', cluster: 'develop', workspace: 'lab', instanceId: 'go-demo' }
  expect(submitted).toMatchObject({ outcome: 'submitted', reference })
  expect(prompts).toEqual(['chart', 'chart-version', 'values/flavor', 'values/runtime/version', 'confirm-platform-operation'])
  expect(writes).toEqual([{
    id: 'go-demo', name: 'Go Demo', application: 'system/golang:1.4.1',
    values: { flavor: { id: 'cpu-small', name: '小型 CPU' }, runtime: { version: '1.24' } },
  }])
  prompts.length = 0
  expect(await workflow('status', { action: 'status', reference })).toMatchObject({
    status: { status: { phase: 'Running' } },
  })
  expect(await workflow('missing', { action: 'status', reference: { ...reference, instanceId: 'missing' } }))
    .toMatchObject({ status: { phase: 'not_found' } })
  expect(prompts).toEqual([])
})
