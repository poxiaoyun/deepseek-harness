import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { indexOpenApi, isBusinessOperation, prepareRequest, workspaceInstancesRoute } from '@xiaoshiai/dsh-gateway'
import { planMohaSession, withMohaSession } from '../src/moha-session.ts'
import { planDeployment } from '../src/deployment.ts'
import { approvalDetails } from '../src/results.ts'
import { chartValues } from '../src/deployment-values.ts'
import type { WorkflowRuntime } from '../src/workflows.ts'

const sources = ['moha', 'modelscope', 'huggingface', 'local']
const schema = {
  required: ['registry'],
  properties: {
    registry: { allOf: [
      { required: ['name'], properties: { name: { type: 'string', enum: sources, default: 'moha' } } },
      ...sources.map(source => ({
        if: { properties: { name: { const: source } }, required: ['name'] },
        then: { required: ['model'], properties: { model: { type: 'string' } } },
      })),
    ] },
    api: { required: ['modelName'], properties: { modelName: { type: 'string' } } },
  },
}
const scope = { tenant: 'demo', cluster: 'develop', workspace: 'lab' }
const identity = { name: 'vLLM', reference: 'system/vllm:1.0.37', editing: false, update: vi.fn() }
function setup(source: string, model?: string) {
  const collect = vi.fn<WorkflowRuntime['collect']>(async questions => Object.fromEntries(questions.map(q => [
    q.id, q.id === 'values/registry/name' ? q.options?.[sources.indexOf(source)]?.label : model ?? q.options?.[0]?.label,
  ])))
  const read = vi.fn<WorkflowRuntime['read']>(async () => ({ status: 200, etag: undefined, data: { items: source === 'local'
    ? [{ name: 'dataset', labels: { 'ai.xiaoshiai.cn/volume-type': 'datasets' } },
      { name: 'llama-pvc', labels: { 'ai.xiaoshiai.cn/volume-type': 'models' } }]
    : [{ organization: 'team', name: 'Qwen' }] } }))
  return { collect, read, submit: vi.fn(), input: vi.fn(), readDeploymentChart: vi.fn(), readMirrorEndpoints: vi.fn() }
}

it.each(sources)('collects the %s source and actual model before building a plan', async (source) => {
  const external = source === 'huggingface' || source === 'modelscope'
  const runtime = setup(source, external ? 'org/MyModel' : undefined)
  const values = await chartValues(runtime, schema, scope, undefined, identity)
  expect(runtime.collect.mock.calls.flatMap(([cards]) => cards.map(card => card.id))).toEqual(['values/registry/name', 'values/registry/model'])
  const model = external ? 'org/MyModel' : source === 'local' ? 'llama-pvc' : 'team/Qwen'
  expect(values).toMatchObject({ registry: { name: source, model }, api: { modelName: model.split('/').at(-1) } })
  const plan = approvalDetails('部署计划', [{
    name: '创建应用实例', route: { method: 'POST', path: workspaceInstancesRoute }, input: { pathParams: scope },
    request: { method: 'POST', path: '/instances', query: {}, headers: {}, mediaType: 'application/json', body: { values } },
  }])
  expect(plan).toContain('模型来源')
  expect(plan).toContain(model)
  expect(plan).toContain('对外模型名称')
  expect(plan).not.toContain('应用配置 / registry')
  if (external) expect(runtime.read).not.toHaveBeenCalled()
  if (source === 'local') expect(runtime.read.mock.calls[0]?.[1]?.pathParams).toEqual(scope)
})

it('does not use an API alias as a model or allow a skipped repository', async () => {
  await expect(chartValues(setup('modelscope', ''), schema, scope, { api: { modelName: 'alias' } }, identity)).rejects.toThrow()
})

it('preserves explicit source, repository and alias without asking twice', async () => {
  const supplied = { registry: { name: 'huggingface', model: 'org/model' }, api: { modelName: 'alias' } }
  const runtime = { ...setup('huggingface'), userRequest: '从 Hugging Face 部署 org/model，别名 alias' }
  expect(await chartValues(runtime, schema, scope, supplied, identity)).toEqual(supplied)
  expect(runtime.collect).not.toHaveBeenCalled()
})

it('asks about the source and model when a tool call guesses both', async () => {
  const runtime = { ...setup('modelscope', 'team/Qwen'), userRequest: '帮我部署一个 vllm 推理服务', task: { index: 2, total: 3 } }
  const guessed = { registry: { name: 'moha', model: 'team/guessed' }, api: { modelName: 'dddd' } }
  expect(await chartValues(runtime, schema, scope, guessed, identity)).toEqual({
    registry: { name: 'modelscope', model: 'team/Qwen' }, api: { modelName: 'Qwen' },
  })
  expect(runtime.collect.mock.calls.map(([cards]) => cards[0]?.header)).toEqual(['任务 2/3 · vLLM · system/vllm:1.0.37', '任务 2/3 · vLLM · system/vllm:1.0.37'])
  expect(runtime.read).not.toHaveBeenCalled()
})

it('drops the previous model and endpoint when revising the source', async () => {
  const previous = { registry: { name: 'huggingface', model: 'old/oldmodel', endpoint: 'https://mirror.test' }, api: { modelName: 'oldmodel' } }
  const runtime = setup('local')
  runtime.collect.mockImplementation(async cards => Object.fromEntries(cards.map(card => [
    card.id, card.options?.at(-1)?.label ?? card.form?.value,
  ])))
  expect(await chartValues(runtime, schema, scope, previous, { ...identity, editing: true })).toEqual({
    registry: { name: 'local', model: 'llama-pvc' }, api: { modelName: 'llama-pvc' },
  })
  expect(previous.registry.model).toBe('old/oldmodel')
})

it('reads subsequent PVC pages and rejects non-model volumes and missing schemas', async () => {
  const runtime = setup('local', 'dataset')
  runtime.read.mockResolvedValueOnce({ status: 200, etag: undefined, data: { size: 1, total: 2, items: [{ name: 'unrelated' }] } })
  await expect(chartValues(runtime, schema, scope, undefined, identity)).rejects.toThrow('模型存储卷')
  expect(runtime.read.mock.calls[1]?.[1]?.query).toMatchObject({ page: 2 })
  await expect(chartValues(runtime, {}, scope, undefined, identity)).rejects.toThrow('模型来源')
  await expect(chartValues(runtime, schema, scope, { registry: { token: 'secret' } }, identity)).rejects.toThrow('凭据')
})

it('only allows volume reads in the active tenant', () => {
  const path = '/api/cloud/tenants/demo/clusters/develop/workspaces/lab/storagevolumes'
  const session = { token: 'fixture', signal: new AbortController().signal, tenant: { id: 'demo' }, user: { name: 'member' } }
  expect(isBusinessOperation({ method: 'GET', path }, { session })).toBe(true)
  expect(isBusinessOperation({ method: 'POST', path }, { session })).toBe(false)
  expect(isBusinessOperation({ method: 'GET', path: path.replace('/demo/', '/other/') }, { session })).toBe(false)
})

const flavor = { type: 'object', title: '资源规格', 'x-resource-enum': { resource: 'flavors', type: 'gpu' } }
const role = { type: 'object', required: ['flavor'], properties: { flavor } }
const volume = { type: 'string', 'x-resource-enum': { resource: 'storagevolumes', type: 'model' } }

it('recognizes a shared SGLang model field even when only the selector has a default', async () => {
  const registry = { properties: { name: { enum: sources, default: 'moha' }, model: { type: 'string' } } }
  const runtime = setup('huggingface', 'team/model')
  const values = await chartValues(runtime, { properties: { registry } }, scope, undefined, {
    ...identity, reference: 'system/sglang:1',
  })
  expect(values).toEqual({ registry: { name: 'huggingface', model: 'team/model' } })
})

it('chooses one shared SGLang PD model, distinguishes roles and fills hidden scheduling defaults', async () => {
  const runtime = setup('moha')
  runtime.read.mockImplementation(async route => ({
    status: 200, etag: undefined, data: { items: route.path.endsWith('/models')
      ? [{ organization: 'team', name: 'Qwen' }] : [{ id: 'small' }, { id: 'large' }] },
  }))
  const model = { allOf: [
    { properties: { modelSource: { enum: sources, default: 'moha' } }, required: ['modelSource'] },
    ...sources.map(source => ({
      if: { properties: { modelSource: { const: source } } },
      then: { properties: { name: { type: 'string' } }, required: ['name'] },
    })),
  ] }
  const scheduling = { 'x-hidden': true, properties: { minMember: { default: 2 } }, required: ['minMember'] }
  const pd = { required: ['model', 'prefill', 'decode', 'scheduling'], properties: { model, prefill: role, decode: role, router: role, scheduling } }
  const values = await chartValues(runtime, pd, scope, undefined, { ...identity, reference: 'system/sglang-pd:1' })
  expect(values).toMatchObject({ model: { modelSource: 'moha', name: 'team/Qwen' }, scheduling: { minMember: 2 } })
  expect(runtime.collect.mock.calls.flatMap(([cards]) => cards.map(card => card.question))).toEqual([
    '选择模型来源', '选择 Moha 模型', 'Prefill 预填充 · 资源规格', 'Decode 解码 · 资源规格', 'Router 路由 · 资源规格',
  ])
})

it('uses the vLLM Ascend PD path contract and never silently deploys the example repository', async () => {
  const model = { properties: { path: { type: 'string', default: 'Qwen/example' }, existingClaim: volume }, required: ['path'] }
  const pd = { required: ['model'], properties: { model } }
  const runtime = setup('local')
  const target = { ...identity, reference: 'system/vllm-ascend-pd:1' }
  const remote = await chartValues(runtime, pd, scope, { model: { path: 'org/name' } }, target)
  expect(remote).toEqual({ model: { path: 'org/name' } })
  expect(runtime.collect).not.toHaveBeenCalled()
  runtime.collect.mockImplementation(async cards => Object.fromEntries(cards.map(q => [q.id, q.options?.at(-1)?.label ?? '/models/weights'])))
  expect(await chartValues(runtime, pd, scope, undefined, target)).toEqual({
    model: { existingClaim: 'llama-pvc', path: '/models/weights' },
  })
  await expect(chartValues(runtime, pd, scope, { model: { existingClaim: 'llama-pvc', path: '/models/../etc' } }, target))
    .rejects.toThrow('模型文件路径')
})

it('preserves the additional Xinference task type and model name questions', async () => {
  const registry = {
    required: ['modelType', 'name', 'model', 'modelName'],
    properties: { name: { enum: sources }, model: { type: 'string' }, modelType: { enum: ['LLM', 'audio'] }, modelName: { type: 'string' } },
  }
  const runtime = setup('moha')
  runtime.collect.mockImplementation(async cards => Object.fromEntries(cards.map(q => [q.id, q.options?.[0]?.label ?? 'engine-name'])))
  const values = await chartValues(runtime, { properties: { registry } }, scope, undefined, { ...identity, reference: 'system/xinference:1' })
  expect(values).toEqual({ registry: { name: 'moha', model: 'team/Qwen', modelType: 'LLM', modelName: 'engine-name' } })
})

it('fills platform Moha and KMS addresses for encrypted Moha models and prompts when Moha URL is required', async () => {
  const strictMohaSchema = {
    required: ['registry'],
    properties: {
      registry: { allOf: [
        { required: ['name'], properties: { name: { type: 'string', enum: sources } } },
        {
          if: { properties: { name: { const: 'moha' } }, required: ['name'] },
          then: { required: ['model'], properties: { model: { type: 'string' }, mohaAddress: { type: 'string', format: 'uri' } } },
        },
      ] },
      encryption: { properties: { modelEncrypted: { type: 'boolean' }, kmsAddress: { type: 'string' } } },
    },
    allOf: [{
      if: { properties: { registry: { properties: { name: { const: 'moha' } }, required: ['name'] } }, required: ['registry'] },
      then: { properties: { registry: { properties: { mohaAddress: { minLength: 1 } }, required: ['mohaAddress'] } } },
    }],
  }
  const withGlobals = {
    ...setup('moha'),
    readPlatformDefaults: vi.fn(async () => ({ mohaAddress: 'https://moha.rune.test', kmsAddress: 'https://kms.rune.test' })),
  }
  withGlobals.read.mockResolvedValue({
    status: 200, etag: undefined, data: { items: [{ organization: 'team', name: 'EncryptedQwen', annotations: { encryption: 'true' } }] },
  })
  expect(await chartValues(withGlobals, strictMohaSchema, scope, undefined, { ...identity, reference: 'system/vllm-dcu:1' })).toEqual({
    registry: { name: 'moha', model: 'team/EncryptedQwen', mohaAddress: 'https://moha.rune.test' },
    encryption: { modelEncrypted: true, kmsAddress: 'https://kms.rune.test' },
  })

  withGlobals.readPlatformDefaults.mockResolvedValueOnce({ mohaAddress: 'https://moha.rune.test', kmsAddress: '' })
  await expect(chartValues(withGlobals, strictMohaSchema, scope, undefined, identity)).rejects.toThrow('KMS')
  const withoutGlobals = setup('moha')
  withoutGlobals.collect.mockImplementation(async cards => Object.fromEntries(cards.map(q => [
    q.id, q.id === 'values/registry/mohaAddress' ? 'https://manual-moha.test' : q.options?.[0]?.label,
  ])))
  expect(await chartValues(withoutGlobals, strictMohaSchema, scope, undefined, { ...identity, reference: 'system/sglang-dcu:1' })).toEqual({
    registry: { name: 'moha', model: 'team/Qwen', mohaAddress: 'https://manual-moha.test' },
    encryption: { modelEncrypted: false },
  })
})

it('discovers both PD disaggregated Charts when the user asks for PD分离 without naming an engine', async () => {
  const simplePd = {
    required: ['model'],
    properties: { model: { properties: { path: { type: 'string' }, existingClaim: volume }, required: ['path'] } },
  }
  const base = setup('path', 'Qwen/Qwen3-8B')
  base.collect.mockImplementation(async cards => Object.fromEntries(cards.map(q => [
    q.id,
    q.id === 'chart'
      ? (q.options?.find(opt => opt.label.includes('vllm-ascend-pd'))?.label ?? '')
      : q.options?.[0]?.label ?? 'Qwen/Qwen3-8B',
  ])))
  const runtime: WorkflowRuntime = {
    ...base,
    input: vi.fn<WorkflowRuntime['input']>(async (_route, input) => ({ ...input, pathParams: scope })),
    readDeploymentChart: vi.fn<WorkflowRuntime['readDeploymentChart']>(async (req) => {
      if (req.version !== undefined) {
        return {
          status: 200, etag: undefined,
          data: { reference: `${req.owner}/${req.application}:${req.version}`, schema: Buffer.from(JSON.stringify(simplePd)).toString('base64') },
        }
      }
      if (req.application !== undefined) return { status: 200, etag: undefined, data: { items: [{ id: '0.1.0' }] } }
      const matches = req.owner === 'system' && req.search === 'pd'
        ? [
          { id: 'sglang-pd', latestVersion: { version: '0.1.22', displayName: 'SGLang PD 分离推理' } },
          { id: 'vllm-ascend-pd', latestVersion: { version: '0.1.0', displayName: 'vLLM Ascend PD 分离推理' } },
        ]
        : []
      return { status: 200, etag: undefined, data: { items: matches } }
    }),
  }
  const plan = await planDeployment(runtime, { application: 'PD分离' }, { method: 'POST', path: workspaceInstancesRoute })
  expect(plan.steps[0]?.input.body).toMatchObject({
    application: 'system/vllm-ascend-pd:0.1.0',
    values: { model: { path: 'Qwen/Qwen3-8B' } },
  })
})

const realChartsDir = join(import.meta.dirname, '../../../../../plugins/charts/default')
const realInferenceCharts = [
  'llamacpp', 'mindie',
  'sglang', 'sglang-ascend', 'sglang-dcu', 'sglang-iluvatar', 'sglang-pd',
  'vllm', 'vllm-ascend', 'vllm-ascend-enx', 'vllm-ascend-pd', 'vllm-dcu',
  'vllm-enx', 'vllm-iluvatar', 'vllm-omni', 'vllm-omni-ascend', 'xinference',
]

it.runIf(existsSync(realChartsDir))('validates all 17 real inference Charts and 63 source combinations against their schemas', async () => {
  let combinations = 0
  let bindings = 0
  for (const chartName of realInferenceCharts) {
    const dir = join(realChartsDir, chartName)
    const rawSchema = JSON.parse(readFileSync(join(dir, 'values.schema.json'), 'utf8')) as Record<string, unknown>
    const { $schema: _draft, ...chartSchema } = rawSchema
    const routes = indexOpenApi({
      openapi: '3.1.0',
      paths: {
        [workspaceInstancesRoute]: {
          post: {
            parameters: ['tenant', 'cluster', 'workspace'].map(name => ({ in: 'path', name, required: true, schema: { type: 'string' } })),
            requestBody: { required: true, content: { 'application/json': { schema: chartSchema } } },
          },
        },
      },
    })
    const route = routes.get(`POST ${workspaceInstancesRoute}`)
    if (!route) throw new Error(`Missing test route for ${chartName}`)
    const maxSources = chartName === 'llamacpp' ? 1 : chartName === 'vllm-ascend-pd' ? 2 : 4

    for (let index = 0; index < maxSources; index += 1) {
      const runtime: WorkflowRuntime = {
        ...setup('moha'),
        userRequest: `帮我部署 ${chartName}`,
        readPlatformDefaults: async () => ({ mohaAddress: 'https://moha.rune.test', kmsAddress: 'https://kms.rune.test' }),
        collect: async cards => Object.fromEntries(cards.map((card) => {
          const isSource = (card.id.endsWith('/name') && card.id.includes('registry'))
            || card.id.endsWith('/modelSource') || card.id.endsWith('/source')
          if (isSource) return [card.id, card.options?.[index]?.label]
          if (card.options?.length) return [card.id, card.options[0]?.label]
          if (card.question.includes('GGUF')) return [card.id, 'qwen2.5-7b.gguf']
          if (card.question.includes('权重路径')) return [card.id, '/models/Qwen3-8B']
          return [card.id, 'Qwen/Qwen2.5-7B-Instruct']
        })),
        read: async (targetRoute) => {
          if (targetRoute.path.endsWith('/models')) {
            return { status: 200, etag: undefined, data: { items: [{ organization: 'demo', name: 'Qwen2.5-7B', annotations: { encryption: 'true' } }] } }
          }
          if (targetRoute.path.endsWith('/storagevolumes')) {
            return { status: 200, etag: undefined, data: { items: [{ name: 'models-pvc', labels: { 'ai.xiaoshiai.cn/volume-type': 'models' } }] } }
          }
          return { status: 200, etag: undefined, data: { items: [{ id: 'gpu-1', name: 'GPU Small' }] } }
        },
      }
      const values = await chartValues(runtime, rawSchema, scope, undefined, {
        name: chartName, reference: `system/${chartName}:1.0.0`, editing: false, update: vi.fn(),
      })
      const application = 'system/' + chartName + ':1.0.0'
      const binding = planMohaSession(application, rawSchema, values, 'https://moha.rune.test')
      const optedIn = JSON.stringify(rawSchema).includes('"mohaToken"')
      expect(Boolean(binding), application).toBe(index === 0 && optedIn)
      if (binding) {
        bindings++
        const pd = chartName === 'sglang-pd'
        expect(binding).toMatchObject(pd ? { group: 'model', field: 'modelAccessToken' } : { group: 'registry', field: 'token' })
        const request = {
          method: 'POST', path: '/instances', query: {}, headers: {}, mediaType: 'application/json', body: { application, values },
        }
        const wire = withMohaSession(request, binding, 'test-session-secret')
        expect(wire.body).toMatchObject({ values: { [binding.group]: { [binding.field]: 'test-session-secret' } } })
        expect(JSON.stringify(request)).not.toContain('test-session-secret')
        expect(planMohaSession(application, rawSchema, values, 'https://other.test')).toBeUndefined()
        expect(planMohaSession(application.replace('system/', 'team/'), rawSchema, values, binding.address)).toBeUndefined()
        expect(planMohaSession(application, rawSchema, { ...values, imageSettings: { registry: 'other.test' } }, binding.address))
          .toBeUndefined()
      }
      expect(prepareRequest(route, { pathParams: scope, body: values })).toMatchObject({ method: 'POST' })
      const detail = approvalDetails(`部署计划 · ${chartName}`, [{
        name: '创建应用实例',
        route: { method: 'POST', path: workspaceInstancesRoute },
        input: { pathParams: scope },
        request: {
          method: 'POST', path: '/instances', query: {}, headers: {}, mediaType: 'application/json',
          body: { id: `${chartName}-1`, name: chartName, application: `system/${chartName}:1.0.0`, values },
        },
      }])
      expect(detail).toContain('模型来源')
      expect(detail).not.toContain('应用配置 /')
      combinations += 1
    }
  }
  expect(combinations).toBe(63)
  expect(bindings).toBe(12)
})
