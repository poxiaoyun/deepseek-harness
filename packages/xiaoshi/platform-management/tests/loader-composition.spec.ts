/** Exercise Desktop Settings, model inference, and a confirmed deployment with a fixture APIServer. */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import Include from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Agents, { type Agent } from '@deepseek-ai/dsh-agent'
import AgentDefaultModel from '@deepseek-ai/dsh-agent-default-model'
import { brandString } from '@deepseek-ai/dsh-brand'
import * as Connection from '@deepseek-ai/dsh-client-connection'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import Llm, { createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import { Session, SESSION_FORMAT_VERSION, type SessionId } from '@deepseek-ai/dsh-session'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as NativeRegistry from '@deepseek-ai/dsh-tool-registry-native'
import Tools from '@deepseek-ai/dsh-tools'
import UserQuestions from '@deepseek-ai/dsh-user-questions'
import * as Airouter from '@xiaoshiai/dsh-airouter'
import { isBusinessOperation } from '@xiaoshiai/dsh-gateway'
import * as IAM from '@xiaoshiai/dsh-iam-auth'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as Platform from '../src/index.ts'

it('uses the selected tenant for inference, monitoring and confirmed deployment', async () => {
  const ctx = new Context()
  const profileDir = await mkdtemp(join(tmpdir(), 'rune-tenant-profile-'))
  ctx.provide('profileContext', {
    name: 'desktop', dir: profileDir, home: profileDir, cwd: profileDir,
    patchPath: join(profileDir, 'cordis.patch.yml'), installAnchor: join(profileDir, 'package.json'),
    startedBundles: [], overlayPaths: [], telemetryDisabledEnv: undefined,
  })
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    await rm(profileDir, { recursive: true, force: true })
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  vi.stubEnv('XIAOSHI_APISERVER_URL', undefined)
  const fetchHttp = globalThis.fetch
  const anyArray: unknown = expect.any(Array)
  const writes: unknown[] = []
  const inferenceKeys: (string | null)[] = []
  let primaryEnabled = true
  let backupEnabled = true
  const instancePath = '/api/apps/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/instances'
  let gpuOffline = false
  let pagedFlavors = false
  const clusterPath = '/api/cloud/tenants/{tenant}/clustermetadatas'
  const flavorPath = '/api/cloud/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/flavors'
  const lab = '/api/cloud/tenants/team/clusters/develop/workspaces/lab'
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
    if (url.pathname === '/api/cloud/tenants/team/clustermetadatas') {
      return reply({ items: [
        { id: 'develop', name: '开发集群', status: { ready: true, phase: 'Connected' } },
        { id: 'gpu', name: '显卡集群', status: gpuOffline ? { phase: 'Disconnected' } : { connected: true } },
        ...(gpuOffline ? [
          { id: 'disabled', status: { ready: false } }, { id: 'legacy', status: { connected: false } },
          { id: 'pending', status: { phase: 'Pending' } }, { id: 'empty', status: {} },
        ] : []),
      ] })
    }
    if (url.pathname === '/api/cloud/tenants/member/clustermetadatas') return reply({ items: [{ id: 'personal-cluster' }] })
    if (url.pathname === '/api/cloud/tenants/team/clusters/develop/workspaces') {
      return reply({ items: [{ id: 'lab', name: '研发空间' }] })
    }
    if (url.pathname === '/api/cloud/tenants/team/clusters/gpu/workspaces') {
      return reply({ items: [{ id: 'gpu-lab', name: 'GPU 工作空间' }, { id: 'gpu-batch' }] })
    }
    if (url.pathname === '/api/cloud/tenants/member/clusters/personal-cluster/workspaces') {
      return reply({ items: [{ id: 'personal-lab' }] })
    }
    if (url.pathname.startsWith(lab + '/') && url.pathname.includes('/metrics/')) {
      expect(init?.method).toBe('GET')
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture')
      expect([...url.searchParams.keys()]).toEqual(['start', 'end', 'step', 'aggregate'])
      expect(Date.parse(url.searchParams.get('end') ?? '')).toBeGreaterThan(Date.parse(url.searchParams.get('start') ?? ''))
      if (url.pathname === lab + '/metrics/pod_cpu_used_percentage') {
        expect(url.searchParams.get('aggregate')).toBe('avg')
        expect(url.searchParams.get('step')).toBe('900s')
        return reply({ resultType: 'matrix', result: [{
          values: Array.from({ length: 97 }, (_, index) => [1700000000 + index * 60, String(index)]),
        }] })
      }
      if (url.pathname === lab + '/metrics/pod_memory_used_percentage') return reply({ resultType: 'matrix', result: [] })
      if (url.pathname === lab + '/metrics/accelerator_core_utilization_percentage') return new Response(null, { status: 503 })
      if (url.pathname === lab + '/apis/ai.xiaoshiai.cn/v1/storagevolumes/metrics/storage_volume_used_bytes') {
        expect(url.searchParams.get('aggregate')).toBe('sum')
        return reply({ resultType: 'matrix', result: [{ values: [[1700000000, '0'], [1700000060, 'NaN']] }] })
      }
      if (url.pathname === lab + '/instances/go-demo/metrics/pod_cpu_used_cores') {
        expect(url.searchParams.get('aggregate')).toBe('sum')
        return reply({ resultType: 'matrix', result: [{ values: [[1700000000, '1.25']] }] })
      }
    }
    const billingPath = '/api/airouter/v2/tenants/team/me/'
    if (url.pathname === '/api/billing/organizations/team/packages') {
      expect(url.searchParams.get('service')).toBe('airouter')
      expect(url.searchParams.get('limit')).toBe('100')
      return reply({ items: [] })
    }
    if (url.pathname === billingPath + 'account') return new Response(null, { status: 503 })
    if (url.pathname === billingPath + 'subscription') return reply({ planName: 'Starter', status: 'active' })
    if (url.pathname === billingPath + 'quota') return reply({ creditLimit: '4000', creditRemaining: '1800' })
    if (url.pathname === billingPath + 'usages') {
      expect(url.searchParams.toString()).toBe('page=2&size=20')
      return reply({ total: 21, items: [{ id: '21', pricingStatus: 'calculated', costAmount: '0.0123', currency: 'CNY' }] })
    }
    if (url.pathname === '/api/airouter/v2/tenants/team/me/models') return reply({ models: [
      { id: 'fixture-model', metadata: {
        visibility: 'internal', channel: 'fixture-channel', routingPreferred: true,
        description: 'Fixture model description', vendor: 'fixture-vendor', contextTokens: 131072, maxOutputTokens: 4096, vision: true,
        thinking: { supported: true, defaultEffort: 'high' }, capabilities: { tools: true },
        effectivePrice: { pricingSource: 'rate_plan', currency: 'CNY', inputPrice: '0.650000', completionPrice: '1.8', cacheReadPrice: '0.00' },
      } },
      { id: 'public-model', metadata: {
        visibility: 'public', effectivePrice: { pricingSource: 'price-missing', currency: 'CNY', inputPrice: '0' },
      } },
      { id: 'private-model', metadata: { visibility: 'private' } },
    ] })
    const keysPath = '/api/airouter/v2/tenants/team/me/tokens'
    if (url.pathname.startsWith(keysPath)) {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture')
      if (url.pathname === keysPath) return reply({ tokens: [
        { id: 'expired', enabled: true, expiresAt: 1 },
        { id: 'masked', enabled: true },
        { id: 7, name: 'Primary', enabled: primaryEnabled, apiKey: 'test-provider-primary' },
        { id: 'backup', name: 'Backup', enabled: backupEnabled, apiKey: 'test-provider-backup' },
      ], totalPages: 1 })
      if (url.pathname === keysPath + '/masked/secret') return reply({ apiKey: '****' })
      if (url.pathname === keysPath + '/7/secret') return reply({ apiKey: 'test-provider-primary' })
      if (url.pathname === keysPath + '/backup/secret') return reply({ apiKey: 'test-provider-backup' })
      if (url.pathname === keysPath + '/7/disable' && init?.method === 'PATCH') {
        primaryEnabled = false
        return reply(null)
      }
      if (url.pathname === keysPath + '/backup/disable' && init?.method === 'PATCH') {
        backupEnabled = false
        return reply(null)
      }
    }
    if (url.pathname === '/api/airouter-data/v1/chat/completions') {
      const headers = new Headers(input instanceof Request ? input.headers : init?.headers)
      inferenceKeys.push(headers.get('authorization'))
      return new Response([
        'data: {"choices":[{"delta":{"role":"assistant","content":"hello"},"index":0,"finish_reason":null}]}',
        'data: {"choices":[{"delta":{},"index":0,"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":1}}',
        'data: [DONE]',
      ].join('\n\n') + '\n\n', { headers: { 'content-type': 'text/event-stream' } })
    }
    if (url.pathname === '/openapi/openapi.json') return reply({ openapi: '3.1.0', paths: {
      '/api/moha/models': { get: {} },
      [instancePath]: { get: {}, post: { requestBody: { required: true, content: {
        'application/json': { schema: { type: 'object', required: ['id', 'application', 'values'] } },
      } } } },
      [instancePath + '/{instance}']: { get: {} },
      [instancePath.replace('/apps/', '/alerting/') + '/{instance}/alertrules']: { get: {} },
      [clusterPath]: { get: {} },
      [flavorPath]: { get: {
        parameters: ['page', 'size'].map(name => ({ in: 'query', name, schema: { type: 'string' } })),
      } },
    } })
    if (url.pathname === '/api/apps/tenants/system/applications') {
      if (url.searchParams.get('search') === 'sglang-pd') return reply({ items: [{ id: 'sglang-pd', latestVersion: { version: '1' } }] })
      expect(url.searchParams.get('search')).toBe('golang')
      expect(url.searchParams.get('view')).toBe('catalog')
      return reply({ items: [
        { id: 'restricted', labels: { 'app.xiaoshiai.cn/domain': 'system' } },
        { id: 'golang', latestVersion: { version: '1.4.1', displayName: 'Go 开发环境' } },
      ] })
    }
    if (url.pathname === '/api/apps/tenants/team/applications' || url.pathname === '/api/apps/applications') return reply({ items: [] })
    if (url.pathname === '/api/moha/models') return reply({ items: [{ name: 'Qwen', organization: 'team' }] })
    if (url.pathname === '/api/iam/public-configurations/global') return reply({ mohaAddress: 'https://moha.test' })
    if (url.pathname === '/api/apps/tenants/system/applications/sglang-pd/versions') return reply({ items: [{ id: '1' }] })
    if (url.pathname === '/api/apps/tenants/system/applications/sglang-pd/versions/1') {
      const model = {
        properties: { modelSource: { enum: ['moha', 'local'] }, name: { type: 'string' } },
        allOf: [{
          if: { properties: { modelSource: { const: 'moha' } } },
          then: { properties: {
            mohaAddress: { type: 'string' },
            modelAccessToken: { type: 'string', format: 'password', writeOnly: true, 'x-platform-default': 'mohaToken' },
          } },
        }],
      }
      return reply({ reference: 'system/sglang-pd:1', schema: Buffer.from(JSON.stringify({ properties: { model } })).toString('base64') })
    }
    if (url.pathname === '/api/apps/tenants/system/applications/golang/versions') return reply({ items: [{ id: '1.4.1' }] })
    if (url.pathname === '/api/apps/tenants/system/applications/golang/versions/1.4.1') {
      return reply({ reference: 'system/golang:1.4.1', schema })
    }
    if (url.pathname === '/api/moha/organizations/team/datasets') {
      return reply({ items: [{ name: 'Corpus', visibility: 'private', metadata: { token: 'hidden-credential' } }] })
    }
    if (url.pathname === '/api/cloud/tenants/team/clusters/develop/workspaces/lab/flavors') {
      if (!url.searchParams.has('type')) {
        return reply({ items: [{ id: 'tiny', enabled: false, resources: { limits: { cpu: '2', memory: '4Gi' } } }] })
      }
      expect(url.searchParams.get('type')).toBe('cpu,gpu')
      if (pagedFlavors) {
        const page = url.searchParams.get('page')
        return reply({ total: 2, size: 1, items: page === '1'
          ? [{ id: 'small', name: '小型', resources: { limits: { cpu: '2', memory: '8Gi' } } }]
          : [{ id: 'large', name: '大型', config: { resources: [
            { type: 'CPU', dimensions: [{ name: 'quantity', value: '8' }] },
            { type: 'Memory', dimensions: [{ name: 'bytes', value: '32Gi' }] },
            { type: 'DCU', name: 'vDCU 15c-8g', dimensions: [{ name: 'quantity', value: '1' }] },
          ] } }] })
      }
      expect(url.searchParams.get('page')).toBe('1')
      expect(url.searchParams.get('size')).toBe('50')
      return reply({ items: [{ id: 'cpu-small', name: '小型 CPU' }] })
    }
    if (url.pathname === '/api/alerting/tenants/team/clusters/develop/workspaces/lab/instances/go-demo/alertrules') {
      return reply({ items: [{ name: 'CPU', enabled: true, templateRef: 'cpu' }] })
    }
    if (url.pathname === '/api/apps/tenants/team/clusters/develop/workspaces/lab/instances' && init?.method === 'POST') {
      const payload = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as { id: string }
      writes.push(payload)
      if (payload.id === 'pd-demo') return reply({ ...payload, echo: init.body })
      if (payload.id === 'broken') return new Response(null, { status: 409 })
      if (payload.id === 'uncertain') throw new Error('timeout')
      return reply({ id: payload.id })
    }
    if (url.pathname === '/api/apps/tenants/team/clusters/develop/workspaces/lab/instances/go-demo/events') {
      expect(url.searchParams.get('sort')).toBe('-lastTimestamp')
      return reply({ items: [{ reason: 'BackOff', type: 'Warning', message: 'hidden-message', involvedObject: { name: 'pod' } }] })
    }
    if (url.pathname === '/api/batch/tenants/team/clusters/develop/workspaces/lab/jobs') {
      return reply({ items: [{ id: 'job-1', status: { phase: 'Running' } }], total: 21 })
    }
    if (url.pathname === '/api/apps/tenants/team/clusters/develop/workspaces/lab/instances') {
      return reply({ items: [{ id: 'go-demo', name: 'Go Demo', status: { phase: 'Running' } }] })
    }
    if (url.pathname === '/api/apps/tenants/team/clusters/gpu/workspaces/gpu-lab/instances'
      || url.pathname === '/api/apps/tenants/member/clusters/personal-cluster/workspaces/personal-lab/instances') {
      return reply({ items: [] })
    }
    if (['go-demo', 'first', 'uncertain'].some(id => url.pathname ===
      '/api/apps/tenants/team/clusters/develop/workspaces/lab/instances/' + id)) {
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

  await expect(ctx.llm.prepareCall({ provider: 'xiaoshi-airouter', model: 'fixture-model' })).rejects.toMatchObject({
    code: 'XIAOSHI_SIGN_IN_REQUIRED',
  })
  expect(await rpc('/xiaoshi-platform', 'billing.quotas', { tenantId: 'team' })).toMatchObject({
    result: { ok: false, error: { code: 'xiaoshi-platform/billing-login' } },
  })

  expect(await rpc('/xiaoshi-iam', 'browserLoginOrigin')).toMatchObject({
    result: { ok: true, value: 'https://rune.fixture.test' },
  })
  expect(await rpc('/xiaoshi-iam', 'browserLogin', { token: 'fixture', tenant: 'disabled' })).toMatchObject({
    result: { ok: true, value: { signedIn: true, tenant: { id: 'member' } } },
  })
  expect(await rpc('/xiaoshi-iam', 'selectTenant', { tenantId: 'disabled' })).toMatchObject({
    result: { ok: false, error: { code: 'xiaoshi-iam/tenant-unavailable' } },
  })
  expect(await rpc('/xiaoshi-iam', 'selectTenant', { tenantId: 'team' })).toMatchObject({
    result: { ok: true, value: { signedIn: true, tenant: { id: 'team' } } },
  })
  expect(await rpc('/xiaoshi-platform', 'billing.quotas', { tenantId: 'team' })).toMatchObject({
    result: { ok: true, value: { tenantId: 'team', packages: [], refreshAfterMs: 30_000 } },
  })
  const preferences = join(profileDir, 'rune-tenants')
  const files = await readdir(preferences)
  expect(files).toHaveLength(1)
  expect(await readFile(join(preferences, files[0]!), 'utf8')).toBe('team\n')
  expect(await rpc('/xiaoshi-iam', 'logout')).toMatchObject({ result: { ok: true, value: { signedIn: false } } })
  expect(await rpc('/xiaoshi-iam', 'browserLogin', { token: 'fixture', tenant: 'member' })).toMatchObject({
    result: { ok: true, value: { signedIn: true, tenant: { id: 'team' } } },
  })
  expect(await rpc('/xiaoshi-airouter', 'account.scope')).toMatchObject({
    result: { ok: true, value: { tenantId: 'team', consoleOrigin: 'https://rune.fixture.test' } },
  })
  expect(await rpc('/xiaoshi-airouter', 'account.overview', { tenantId: 'team' })).toMatchObject({ result: { ok: true, value: {
    incomplete: true, subscription: { planName: 'Starter' }, quota: { creditLimit: '4000', creditRemaining: '1800' },
  } } })
  expect(await rpc('/xiaoshi-airouter', 'account.usage', { tenantId: 'team', page: 2 })).toMatchObject({
    result: { ok: true, value: { total: 21, items: [{ costAmount: '0.0123', currency: 'CNY' }] } },
  })
  for (const method of ['account.purchase', 'account.upgrade', 'account.reset', 'account.cancel', 'account.autoRenew']) {
    expect(await rpc('/xiaoshi-airouter', method, { tenantId: 'team' })).toMatchObject({
      result: { ok: false, error: { code: 'xiaoshi-airouter/invalid-input', message: 'Unknown AIRouter account operation.' } },
    })
  }
  const picker = await ctx.llm.listModels('xiaoshi-airouter')
  expect(picker.map(model => model.name)).toEqual(['fixture-model', 'public-model', 'private-model'])
  expect(picker[0]).toMatchObject({
    description: 'Fixture model description', inputModalities: ['text', 'image'],
    details: {
      vendor: 'fixture-vendor', channel: 'fixture-channel', recommended: true, contextWindow: 131072, maxOutputTokens: 4096,
      thinking: { supported: true, defaultEffort: 'high' }, tools: true,
      price: { currency: 'CNY', input: '0.65', output: '1.8', cacheRead: '0' },
    },
  })
  expect(picker[1]?.details).not.toHaveProperty('price')
  expect(await rpc('/xiaoshi-airouter', 'models')).toMatchObject({ result: { ok: true, value: [
    { id: picker[0]?.id, wireId: 'fixture-model', preferred: true, channel: 'fixture-channel', badge: { tone: 'info' } },
    { id: picker[1]?.id, wireId: 'public-model', badge: { tone: 'success' } },
    { id: picker[2]?.id, wireId: 'private-model', badge: { tone: 'neutral' } },
  ] } })

  const listKeys = () => rpc('/xiaoshi-airouter', 'keys.list', { tenantId: 'team' })
  const infer = async () => {
    let finishReason: string | undefined
    for await (const chunk of ctx.llm.stream({ provider: 'xiaoshi-airouter', model: picker[0]!.id, messages: [] })) {
      if (chunk.type === 'finish') finishReason = chunk.reason.kind
    }
    expect(finishReason).toBe('stop')
  }
  const firstKeys = await listKeys()
  expect(firstKeys).toMatchObject({ result: { ok: true, value: { currentKey: { id: '7', name: 'Primary' } } } })
  expect(JSON.stringify(firstKeys)).not.toContain('test-provider-')
  await infer()
  expect(inferenceKeys).toEqual(['Bearer test-provider-primary'])
  for (const method of ['keys.create', 'keys.delete']) {
    expect(await rpc('/xiaoshi-airouter', method, { tenantId: 'team', id: 7 })).toMatchObject({
      result: { ok: false, error: { message: 'Unknown AIRouter account operation.' } },
    })
  }
  expect(await rpc('/xiaoshi-airouter', 'keys.disable', { tenantId: 'team', id: 7 })).toMatchObject({ result: { ok: true } })
  expect(await listKeys()).toMatchObject({ result: { ok: true, value: { currentKey: { id: 'backup', name: 'Backup' } } } })
  await infer()
  expect(inferenceKeys).toEqual(['Bearer test-provider-primary', 'Bearer test-provider-backup'])
  expect(await rpc('/xiaoshi-airouter', 'keys.disable', { tenantId: 'team', id: 'backup' })).toMatchObject({ result: { ok: true } })
  expect(await listKeys()).toMatchObject({ result: { ok: true, value: { currentKey: null } } })

  const id = brandString<SessionId>('fixture-deploy')
  const agent = { ctx, id, session: Session.create(id, undefined, {
    id, version: SESSION_FORMAT_VERSION, createdAt: 0, isSeeded: false,
  }) } as Agent
  ctx.agents.enter(agent)
  const prompts: string[] = []
  const flavorHeaders: string[] = []
  let approve = false
  let revise = false
  ctx.on('user-questions/request', async ({ questions }) => ({
    answers: questions.map((question) => {
      prompts.push(question.id)
      if (pagedFlavors && question.id === 'values/flavor') {
        flavorHeaders.push(question.header ?? '')
        expect(question.form?.table?.rows).toEqual([
          ['小型（small）', '2', '8Gi', '—'], ['大型（large）', '8', '32Gi', 'vDCU 15c-8g × 1'],
        ])
        return { id: question.id, selected: [flavorHeaders.length === 1 ? '小型（small）' : '大型（large）'] }
      }
      if (gpuOffline && question.id === 'cluster') {
        expect(question.options).toEqual([{ label: '开发集群（develop）' }])
      }
      if (question.intent?.kind === 'plan-review') {
        if (question.detail?.includes('system/sglang-pd:1')) {
          expect(question.detail).toContain('Moha 鉴权')
          expect(question.detail).not.toContain('fixture')
          return { id: question.id, selected: [approve ? '批准并部署' : '取消操作'] }
        }
        if (question.intent.approve.startsWith('批准全部')) return { id: question.id, selected: [question.intent.approve] }
        expect(writes).toHaveLength(0)
        expect(question.intent).toMatchObject({ presentation: 'inline' })
        expect(question.detail).toContain('Go Demo')
        expect(question.detail).toContain('小型 CPU')
        expect(question.detail).toContain('工作空间')
        expect(question.detail).not.toContain('```')
        expect(question.detail).toContain('system/golang:1.4.1')
        if (revise) {
          revise = false
          return { id: question.id, selected: ['修改配置'] }
        }
        return { id: question.id, selected: [approve ? '批准并部署' : '取消操作'] }
      }
      if (question.id === 'displayName') return { id: question.id, selected: [], custom: 'Go Demo' }
      if (question.id === 'instance') return { id: question.id, selected: [], custom: 'go-demo' }
      if (question.id === 'cluster' && question.options?.[0]?.label === '开发集群（develop）') {
        return { id: question.id, selected: [], custom: 'develop' }
      }
      if (question.id === 'workspace') return { id: question.id, selected: [], custom: 'GPU 工作空间' }
      return { id: question.id, selected: [question.options?.[0]?.label ?? ''] }
    }),
  }))
  const callTool = async (name: string, call: string, args: Record<string, unknown>): Promise<unknown> => {
    const batch = await ctx.tools.execute({ calls: [{
      type: 'tool-call', id: brandString<ToolCallId>(call), name,
      arguments: JSON.stringify(args),
    }], signal: new AbortController().signal, agent })
    const result = batch.results[0]?.result
    expect(result?.isError, JSON.stringify(result?.content)).toBe(false)
    if (name === 'xiaoshi_call' && args.action) {
      expect(result?.meta).toMatchObject({ kind: 'rune-business-result' })
    }
    if (name === 'xiaoshi_monitor') {
      expect(result?.meta).toMatchObject({ kind: 'rune-resource-monitoring', report: { metrics: anyArray } })
      if (args.includeTrend !== true) expect(JSON.stringify(result?.content)).not.toContain('trend')
    }
    return result?.value
  }
  function userPrompt(text: string) {
    agent.session.append('user/message', createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }), { surfaceOp: 'append' })
  }
  userPrompt('帮我查询一下 AI 网关的监控信息')
  for (const [name, args] of [
    ['xiaoshi_monitor', {}],
    ['xiaoshi_call', { action: 'apps.instance.list' }],
    ['xiaoshi_catalog', { service: 'airouter' }],
  ] as const) {
    const batch = await ctx.tools.execute({ calls: [{
      type: 'tool-call', id: brandString<ToolCallId>('gateway-' + name + JSON.stringify(args)), name, arguments: JSON.stringify(args),
    }], signal: new AbortController().signal, agent })
    expect(batch.results[0]?.result.value).toMatchObject({ outcome: 'unavailable' })
    expect(batch.results[0]?.result.meta).toBeFalsy()
    expect(prompts).toEqual([])
  }
  const auth = ctx.get('xiaoshiAuth')
  const signedIn = auth?.currentSession()
  const monitor = ctx.tools.get('xiaoshi_monitor', agent)
  if (!auth || !signedIn || !monitor) throw new Error('Missing test login or monitor')
  const login = vi.spyOn(auth, 'currentSession').mockReturnValue({ ...signedIn, user: { ...signedIn.user, name: 'admin' } })
  const redirect = async (call: string) => {
    const batch = await ctx.tools.execute({ calls: [{
      type: 'tool-call', id: brandString<ToolCallId>(call), name: 'xiaoshi_monitor', arguments: '{}',
    }], signal: new AbortController().signal, agent })
    return batch.results[0]?.result.value
  }
  expect(await redirect('admin-no-boss')).toMatchObject({ outcome: 'unavailable' })
  const detach = ['rune_boss_catalog', 'rune_boss_call'].map(name => ctx.tools.register({ ...monitor, name }))
  try {
    expect(await redirect('admin-boss')).toMatchObject({ tool: 'rune_boss_catalog', search: 'airouter.channelDashboard' })
    userPrompt('查看模型网关运营看板')
    expect(await redirect('admin-ops')).toMatchObject({ search: 'airouter.operations' })
    userPrompt('查看我的 AIRouter 用量')
    expect(await redirect('personal')).toMatchObject({ tool: 'airouter_usage' })
    expect(prompts).toEqual([])
  } finally {
    for (const dispose of detach) dispose()
    login.mockRestore()
  }
  userPrompt('查看工作空间的资源监控')
  const workspaceMonitoring = await callTool('xiaoshi_monitor', 'monitor-workspace', { includeTrend: true })
  expect(workspaceMonitoring).toMatchObject({
    scope: { tenant: 'team', cluster: 'develop', workspace: 'lab' },
    metrics: [
      { name: 'cpu', unit: 'percent', status: 'ok', latest: 96, min: 0, max: 96, average: 48, sampleCount: 97 },
      { name: 'memory', status: 'no_data', sampleCount: 0 },
      { name: 'accelerator', status: 'unavailable', httpStatus: 503 },
      { name: 'storage', unit: 'bytes', status: 'ok', latest: 0, sampleCount: 1 },
    ],
  })
  const monitoringOutput = workspaceMonitoring as { metrics: { trend?: [string, number][] }[] }
  const trend = monitoringOutput.metrics[0]?.trend ?? []
  expect(trend.length).toBeLessThanOrEqual(32)
  expect(trend[0]?.[1]).toBe(0)
  expect(trend.at(-1)?.[1]).toBe(96)
  expect(prompts).toEqual(['cluster'])
  expect(await rpc('/xiaoshi-iam', 'platformScope', { tenantId: 'team' })).toMatchObject({
    result: { ok: true, value: { cluster: 'develop', workspace: 'lab' } },
  })
  prompts.length = 0
  const panel = { owner: 'member', tenantId: 'team', origin: 'https://rune.fixture.test' }
  const location = { cluster: 'develop', workspace: 'lab' }
  const query = { ...panel, ...location, page: 1 }
  const readPanel = (endpoint: string, data: Record<string, unknown>) => rpc('/xiaoshi-platform', endpoint, data)
  expect(await readPanel('resource.scope', panel)).toMatchObject({ result: { ok: true, value: location } })
  for (const wrong of [{ tenantId: 'member' }, { origin: 'https://other.test' }, { owner: 'other' },
    { cluster: 'unavailable' }, { workspace: 'gpu-lab' }, { page: -1 }]) {
    expect(await readPanel('resource.instances', { ...query, ...wrong })).toMatchObject({ result: { ok: false } })
  }
  expect(await readPanel('resource.instances', query)).toMatchObject({
    result: { ok: true, value: { scope: location, rows: [{ instance: 'go-demo' }] } },
  })
  expect(await readPanel('resource.jobs', query)).toMatchObject({
    result: { ok: true, value: { more: true, rows: [{ name: 'job-1' }] } },
  })
  expect(await readPanel('resource.flavors', query)).toMatchObject({
    result: { ok: true, value: { rows: [{ state: '已停用', detail: 'CPU 2 · 内存 4Gi · 加速卡 —' }] } },
  })
  const datasets = await readPanel('resource.datasets', { ...panel, page: 1 })
  expect(datasets).toMatchObject({ result: { ok: true, value: { rows: [{ name: 'Corpus', state: '私有' }] } } })
  expect(JSON.stringify(datasets)).not.toContain('hidden-credential')
  const events = await readPanel('resource.events', { ...query, instance: 'go-demo' })
  expect(events).toMatchObject({ result: { ok: true, value: { items: [{ reason: 'BackOff', object: 'pod', warning: true }] } } })
  expect(JSON.stringify(events)).not.toContain('hidden-message')
  const instances = (call: string, pathParams?: Record<string, unknown>) =>
    callTool('xiaoshi_call', call, { method: 'GET', path: instancePath, pathParams })
  expect(await instances('list-instances')).toMatchObject({ status: 200 })
  expect(await instances('list-instances-by-name', { cluster: '开发集群', workspace: '研发空间' })).toMatchObject({ status: 200 })
  expect(await instances('list-instances-by-workspace-name', { workspace: '研发空间（lab）' })).toMatchObject({ status: 200 })
  expect(prompts).toEqual([])
  expect(writes).toHaveLength(0)
  prompts.length = 0
  const workflow = (call: string, args: Record<string, unknown>): Promise<unknown> => callTool('xiaoshi_workflow', call, args)
  const deploy = (call: string): Promise<unknown> => workflow(call, {
    action: 'start', id: 'apps.instance.create',
    fields: { application: 'system/golang', name: 'Go Demo',
      ...(call === 'confirm' ? { monitorAfter: true, cluster: '开发集群', workspace: '研发空间' } : {}) },
  })
  expect(await callTool('xiaoshi_call', 'list-card', { action: 'apps.instance.list' })).toMatchObject({
    report: { kind: 'list', rows: [{ instance: 'go-demo', state: 'Running' }] },
  })
  expect(await callTool('xiaoshi_call', 'quota-card', { action: 'billing.quota.read' })).toMatchObject({
    report: { kind: 'quota', rows: [] },
  })
  expect(await callTool('xiaoshi_call', 'alert-card', { action: 'alerting.rule.list' })).toMatchObject({
    report: { kind: 'list', rows: [{ name: 'CPU', state: '已启用' }] },
  })
  const preview = await workflow('preview', { action: 'preview', id: 'apps.instance.create', fields: { application: 'system/golang' } })
  expect(preview).toMatchObject({ outcome: 'preview', report: { kind: 'preview' } })
  expect(prompts).toEqual([])
  expect(writes).toHaveLength(0)
  pagedFlavors = true
  const flavorPreview = await workflow('choose-flavors', {
    action: 'preview',
    steps: ['one', 'two'].map(name => ({ id: 'apps.instance.create', fields: { application: 'system/golang', name } })),
  })
  expect(flavorHeaders).toEqual(['任务 1/2 · one · system/golang:1.4.1', '任务 2/2 · two · system/golang:1.4.1'])
  const plan: unknown = expect.stringMatching(/one[\s\S]*小型[\s\S]*two[\s\S]*大型/)
  expect(flavorPreview).toMatchObject({ outcome: 'preview', report: { plan } })
  expect(writes).toHaveLength(0)
  pagedFlavors = false
  prompts.length = 0
  expect(await deploy('cancel')).toMatchObject({ outcome: 'cancelled' })
  expect(prompts).toEqual(['confirm-platform-operation'])
  expect(writes).toHaveLength(0)
  approve = true
  prompts.length = 0
  revise = true
  const submitted = await deploy('confirm')
  const reference = { workflow: 'apps.instance.create', tenant: 'team', cluster: 'develop', workspace: 'lab', instanceId: 'go-demo' }
  expect(submitted).toMatchObject({
    outcome: 'submitted', reference, report: {
      scope: { cluster: 'develop', workspace: 'lab' }, monitorAfter: true,
      rows: [{ state: 'submitted', phase: 'Running', instance: 'go-demo' }],
    },
  })
  expect(prompts).toEqual(['confirm-platform-operation', 'displayName', 'values/flavor', 'values/runtime/version', 'confirm-platform-operation'])
  const taskId = (submitted as { report: { taskId: string } }).report.taskId
  expect(await readPanel('task.recent', panel)).toMatchObject({ result: { ok: true, value: [{ taskId, states: ['submitted'] }] } })
  expect(await readPanel('task.recent', { ...panel, tenantId: 'member' })).toMatchObject({ result: { ok: false } })
  expect(await workflow('recent', { action: 'recent' })).toMatchObject({ tasks: [{ taskId }] })
  expect(await rpc('/xiaoshi-platform', 'task.observe', { taskId, tenantId: 'team' })).toMatchObject({
    result: { ok: true, value: { rows: [{ state: 'submitted', phase: 'Running' }] } },
  })
  expect(writes).toEqual([{
    id: 'go-demo', name: 'Go Demo', application: 'system/golang:1.4.1',
    values: { flavor: { id: 'cpu-small', name: '小型 CPU' }, runtime: { version: '1.24' } },
  }])
  prompts.length = 0
  expect(await workflow('status', { action: 'status', reference })).toMatchObject({
    status: { status: { phase: 'Running' } },
  })
  expect(await workflow('single-target', { action: 'status', id: 'apps.instance.create' })).toMatchObject({
    report: { kind: 'detail', rows: [{ instance: 'go-demo', state: 'Running' }] },
  })
  expect(prompts).toEqual([])
  expect(await workflow('missing', { action: 'status', reference: { ...reference, instanceId: 'missing' } }))
    .toMatchObject({ status: { phase: 'not_found' } })
  expect(await callTool('xiaoshi_monitor', 'monitor-instance', { instance: 'go-demo', metrics: ['cpuCores'], rangeMinutes: 30 }))
    .toMatchObject({ scope: { tenant: 'team', cluster: 'develop', workspace: 'lab', instance: 'go-demo' },
      metrics: [{ name: 'cpuCores', unit: 'cores', status: 'ok', latest: 1.25 }] })
  expect(prompts).toEqual([])
  expect(await callTool('xiaoshi_monitor', 'choose-instance', { scope: 'instance', metrics: ['cpuCores'] }))
    .toMatchObject({ scope: { instance: 'go-demo' }, metrics: [{ status: 'ok' }] })
  expect(prompts).toEqual([])
  prompts.length = 0
  const scope = { tenant: 'team', cluster: 'develop', workspace: 'lab', instance: 'go-demo' }
  expect(await rpc('/xiaoshi-platform', 'monitoring', { scope, metrics: ['cpuCores'], rangeMinutes: 60 })).toMatchObject({
    result: { ok: true, value: { scope, window: { minutes: 60 }, metrics: [{ status: 'ok', trend: anyArray }] } },
  })
  expect(await instances('switch-cluster', { cluster: '显卡集群', workspace: 'GPU 工作空间' }))
    .toMatchObject({ status: 200, data: { items: [] } })
  expect(prompts).toEqual([])
  prompts.length = 0
  expect(await workflow('status-original-cluster', { action: 'status', reference })).toMatchObject({
    status: { status: { phase: 'Running' } },
  })
  expect(await instances('keep-new-workspace', { workspace: 'GPU 工作空间' }))
    .toMatchObject({ status: 200, data: { items: [] } })
  expect(prompts).toEqual([])
  gpuOffline = true
  expect(await instances('switch-offline')).toMatchObject({ status: 200 })
  expect(prompts).toEqual(['cluster'])
  prompts.length = 0
  gpuOffline = false
  expect(await instances('switch-back', { cluster: 'develop' })).toMatchObject({ status: 200 })
  expect(prompts).toEqual([])
  prompts.length = 0

  const combined = (...names: string[]) => ({
    action: 'start', steps: names.map(name => ({ id: 'apps.instance.create', fields: { application: 'system/golang', name } })),
  })
  expect(await workflow('partial', combined('first', 'broken', 'unused'))).toMatchObject({
    outcome: 'partial', report: { rows: [{ state: 'submitted', phase: 'Running' }, { state: 'failed' }, { state: 'pending' }] },
  })
  expect(prompts).toEqual(['confirm-platform-operation'])
  const unknown = await workflow('lost', combined('uncertain', 'unused'))
  expect(unknown).toMatchObject({
    outcome: 'unknown', report: { rows: [{ state: 'unknown', phase: 'Running' }, { state: 'pending' }] },
  })
  const lostId = (unknown as { report: { taskId: string } }).report.taskId
  expect(await workflow('recover-lost', { action: 'status', taskId: lostId })).toMatchObject({
    report: { rows: [{ state: 'unknown', phase: 'Running' }, { state: 'pending' }] },
  })
  const replay = await ctx.tools.execute({ calls: [{
    type: 'tool-call', id: brandString<ToolCallId>('lost'), name: 'xiaoshi_workflow',
    arguments: JSON.stringify(combined('uncertain', 'unused')),
  }], signal: new AbortController().signal, agent })
  expect(replay.results[0]?.result.isError).toBe(true)
  expect(writes).toMatchObject([{ id: 'go-demo' }, { id: 'first' }, { id: 'broken' }, { id: 'uncertain' }])
  prompts.length = 0

  const unauthorized = combined('other', 'unused')
  const cross = await ctx.tools.execute({ calls: [{
    type: 'tool-call', id: brandString<ToolCallId>('cross'), name: 'xiaoshi_workflow',
    arguments: JSON.stringify({ ...unauthorized, steps: [
      unauthorized.steps[0], { id: 'apps.instance.create', fields: { tenant: 'other' } },
    ] }),
  }], signal: new AbortController().signal, agent })
  expect(cross.results[0]?.result.isError).toBe(true)
  expect(prompts).toEqual([])
  expect(writes).toHaveLength(4)
  userPrompt('帮我部署一个 SGLang PD 分离推理服务')
  const pd = { id: 'apps.instance.create', fields: { application: 'sglang', instanceId: 'pd-demo' } }
  const pdPreview = await workflow('pd-preview', { action: 'preview', ...pd })
  expect(pdPreview).toMatchObject({ outcome: 'preview' })
  expect(JSON.stringify(pdPreview)).not.toContain('modelAccessToken')
  approve = false
  expect(await workflow('pd-cancel', { action: 'start', ...pd })).toMatchObject({ outcome: 'cancelled' })
  expect(writes).toHaveLength(4)
  approve = true
  const pdResult = await workflow('pd-submit', { action: 'start', ...pd })
  expect(pdResult).toMatchObject({ outcome: 'submitted', steps: [{ data: { id: 'pd-demo' } }] })
  expect(JSON.stringify(pdResult)).not.toContain('modelAccessToken')
  expect(writes[4]).toMatchObject({
    application: 'system/sglang-pd:1',
    values: { model: { modelSource: 'moha', name: 'team/Qwen', mohaAddress: 'https://moha.test', modelAccessToken: 'fixture' } },
  })
  expect(prompts).not.toContain('values/model/modelAccessToken')
  prompts.length = 0
  const readClusters = (call: string) => callTool('xiaoshi_call', call, { method: 'GET', path: clusterPath })
  expect(await readClusters('team-clusters')).toMatchObject({ data: { items: [{ id: 'develop' }, { id: 'gpu' }] } })
  expect(await rpc('/xiaoshi-iam', 'selectTenant', { tenantId: 'member' })).toMatchObject({
    result: { ok: true, value: { tenant: { id: 'member' } } },
  })
  expect(await rpc('/xiaoshi-platform', 'monitoring', { scope, metrics: ['cpuCores'], rangeMinutes: 60 })).toMatchObject({
    result: { ok: false, error: { code: 'xiaoshi-platform/monitoring-tenant' } },
  })
  expect(await rpc('/xiaoshi-platform', 'billing.quotas', { tenantId: 'team' })).toMatchObject({
    result: { ok: false, error: { code: 'xiaoshi-platform/billing-tenant' } },
  })
  expect(await readClusters('personal-clusters')).toMatchObject({ data: { items: [{ id: 'personal-cluster' }] } })
  expect(await instances('personal-instances')).toMatchObject({ status: 200, data: { items: [] } })
  expect(prompts).toEqual([])
  expect(await rpc('/xiaoshi-iam', 'clearPlatformScope', { tenantId: 'team' })).toMatchObject({ result: { ok: false } })
  expect(await rpc('/xiaoshi-iam', 'clearPlatformScope', { tenantId: 'member' })).toMatchObject({ result: { ok: true } })
  expect(await rpc('/xiaoshi-platform', 'task.observe', { taskId, tenantId: 'team' })).toMatchObject({ result: { ok: false } })
  const cleared = await rpc('/xiaoshi-iam', 'platformScope', { tenantId: 'member' })
  expect(cleared).toMatchObject({ result: { ok: true, value: { clusters: [{ id: 'personal-cluster' }], workspaces: [] } } })
  expect(cleared).not.toHaveProperty('result.value.cluster')
  expect(await rpc('/xiaoshi-iam', 'setPlatformScope', { tenantId: 'member', cluster: 'personal-cluster' })).toMatchObject({
    result: { ok: true, value: { cluster: 'personal-cluster', workspace: 'personal-lab' } },
  })
})

it('only permits named read-only metrics within the selected business tenant', () => {
  const session = { token: 'test', signal: new AbortController().signal, tenant: { id: 'team' } }
  const workspace = '/api/cloud/tenants/team/clusters/develop/workspaces/lab'
  const cpu = workspace + '/metrics/pod_cpu_used_percentage'
  expect(isBusinessOperation({ method: 'GET', path: cpu }, { session })).toBe(true)
  expect(isBusinessOperation({ method: 'POST', path: cpu }, { session })).toBe(false)
  expect(isBusinessOperation({ method: 'GET', path: cpu.replace('/team/', '/other/') }, { session })).toBe(false)
  expect(isBusinessOperation({ method: 'GET', path: workspace + '/metrics/node_cpu_used_percentage' }, { session })).toBe(false)
  expect(isBusinessOperation({ method: 'GET', path: '/api/cloud/clusters/develop/prometheus/api/v1/query_range' }, { session })).toBe(false)
})
