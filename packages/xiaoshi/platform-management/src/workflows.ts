/** Guided Rune business workflows: dataset creation, application deployment, and batch submission. */

import { randomUUID } from 'node:crypto'
import {
  GatewayError,
  isBusinessTenant,
  isObject,
  segment,
  workspaceInstancesRoute,
  type GatewayResponse,
} from '@xiaoshiai/dsh-gateway'
import type { CollectedInput, CollectOptions, QuestionCard } from './questions.ts'
import { planDeployment, type DeploymentChartRead } from './deployment.ts'
import type { MohaSession } from './moha-session.ts'
import { isUnset } from './values.ts'

/** How one route is addressed by a workflow step. */
export interface RouteBinding {
  /** Upper-case HTTP method. */
  readonly method: string
  /** Path template, braces included. */
  readonly path: string
  /** Published operation ID, when the workflow pins one. */
  readonly operationId?: string | undefined
}

/** One step of a planned write. */
export interface PlannedStep {
  /** Optional Host-selected Moha credential destination, without the token. */
  readonly mohaSession?: MohaSession | undefined
  /** The route this step calls. */
  readonly route: RouteBinding
  /** The completed input of this step. */
  readonly input: CollectedInput
  /** Step name shown in the confirmation card. */
  readonly name: string
  readonly monitorAfter?: boolean
}

/** One executed step, with the gateway response attached. */
export type SubmittedStep = { readonly step: string } & GatewayResponse

/** The outcome of one submitted plan. */
export interface SubmitResult {
  /** Whether every step ran, the user cancelled, or a step failed. */
  readonly outcome: 'preview' | 'revise' | 'failed' | 'submitted' | 'cancelled' | 'partial' | 'unknown'
  readonly report?: import('./business-report.ts').BusinessReport
  /** Steps that completed. */
  readonly steps: readonly SubmittedStep[]
  /** Name of the step that failed. */
  readonly failedStep?: string | undefined
  /** Failure message of the failed step. */
  readonly message?: string | undefined
}

/** The runtime a workflow plans and submits through. */
export interface WorkflowRuntime {
  /** Original user text, to distinguish explicit deployment choices from model guesses. */
  readonly userRequest?: string
  /** Position in the original combined request, including tasks that need no questions. */
  readonly task?: { index: number; total: number }
  /** Ask the user one batch of question cards. */
  collect(questions: QuestionCard[]): Promise<Record<string, string | undefined>>
  /** Read platform data through one bound route. */
  read(binding: RouteBinding, input?: CollectedInput): Promise<GatewayResponse>
  /** Complete one bound route's input, asking for scope and missing values. */
  input(binding: RouteBinding, args: CollectedInput, options?: CollectOptions): Promise<CollectedInput>
  /** List the configured mirror endpoints; internal to the dataset wizard. */
  readMirrorEndpoints(): Promise<GatewayResponse>
  /** Read published platform addresses (`mohaAddress`, `kmsAddress`) when available. */
  readPlatformDefaults?(): Promise<Record<string, unknown>>
  /** Read Apps catalog and version data for the deployment wizard. */
  readDeploymentChart(read: DeploymentChartRead): Promise<GatewayResponse>
  /** Confirm and submit one write plan. */
  submit(planned: readonly PlannedStep[], title: string, options?: { preview?: boolean; editable?: boolean }): Promise<SubmitResult>
}

/** One field a workflow fills, either from the model's input or from a question card. */
interface FillField {
  readonly id: string
  readonly question: string
  readonly options?: { label: string }[]
  readonly acceptCustom?: boolean
}

/** One planned workflow, ready to submit. */
interface WorkflowPlan {
  title: string
  steps: PlannedStep[]
  reference: Record<string, unknown>
}

/** One indexed catalogue route a workflow is matched against. */
interface CatalogEntry {
  /** Upper-case HTTP method. */
  readonly method: string
  /** Concrete path, or the template as published. */
  readonly path: string
  /** Published operation ID, when the route names one. */
  readonly operationId?: string | undefined
}

/** One registered workflow. */
interface WorkflowDefinition {
  id: string
  service: string
  title: string
  plan(runtime: WorkflowRuntime, input: Record<string, unknown>, organizations: readonly string[]): Promise<WorkflowPlan>
  matches(entry: CatalogEntry, input: { readonly pathParams?: unknown }): boolean
  status(runtime: WorkflowRuntime, reference: Record<string, unknown>): Promise<{ reference: Record<string, unknown>; status: unknown }>
}

const repositories = '/api/moha/organizations/{organization}/{type}'
const repo = repositories + '/{repository}'
const batch = '/api/batch/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/jobs'
const scope = ['tenant', 'cluster', 'workspace']

/**
 * Build one route binding.
 * @param method - upper-case HTTP method.
 * @param path - path template, braces included.
 * @param operationId - published operation ID.
 * @returns the binding.
 */
function route(method: string, path: string, operationId: string): RouteBinding {
  return { method, path, operationId }
}

const createRepo = route('POST', repositories, 'post_v1_organizations_by_organization_by_type')
const checkRepo = route('HEAD', repo, 'head_v1_organizations_by_organization_by_type_by_repository')
const startMirror = route('POST', repo + '/mirror:sync', 'post_v1_organizations_by_organization_by_type_by_repository_mirror_sync')
const readMirror = route('GET', repo + '/mirror', 'get_v1_organizations_by_organization_by_type_by_repository_mirror')
const createApp = route('POST', workspaceInstancesRoute, 'post_v1_tenants_by_tenant_clusters_by_cluster_workspaces_by_workspace_instances')
const submitJob = route('POST', batch, 'post_v1_tenants_by_tenant_clusters_by_cluster_workspaces_by_workspace_jobs')
const readApp = route('GET', workspaceInstancesRoute + '/{instance}', 'get_v1_tenants_by_tenant_clusters_by_cluster_workspaces_by_workspace_instances_by_instance')
const readJob = route('GET', batch + '/{job}', 'get_v1_tenants_by_tenant_clusters_by_cluster_workspaces_by_workspace_jobs_by_job')

/**
 * Build one free-text field.
 * @param id - field id.
 * @param question - question wording.
 * @returns the field.
 */
function textField<T extends string>(id: T, question: string): FillField & { readonly id: T } {
  return { id, question }
}

/**
 * Build one option from its label.
 * @param label - option label.
 * @returns the option.
 */
function option(label: string): { label: string } {
  return { label }
}

/**
 * Fill every field of one step, asking only for what the model left unset.
 * @param runtime - the workflow runtime.
 * @param input - values the model supplied.
 * @param fields - the fields this step needs.
 * @returns the filled values, trimmed.
 * @throws When a value is missing or names no offered option.
 */
async function fill<T extends string>(
  runtime: WorkflowRuntime,
  input: Record<string, unknown>,
  fields: readonly (FillField & { readonly id: T })[],
): Promise<Record<T, string>> {
  const resolved = { ...input }
  for (const field of fields) {
    if (isUnset(resolved[field.id]) && field.options?.length === 1) resolved[field.id] = field.options[0]?.label
  }
  input = resolved
  const missing = fields.filter(field => isUnset(input[field.id]))
  const answers = missing.length ? await runtime.collect(missing) : {}
  const filled = Object.fromEntries(fields.map((field) => {
    const value = isUnset(input[field.id]) ? answers[field.id] : input[field.id]
    if (typeof value !== 'string') throw new Error(`缺少 ${field.question}，操作已停止`)
    const trimmed = value.trim()
    if (!trimmed || (field.options && !field.acceptCustom && !field.options.some(choice => choice.label === trimmed))) {
      throw new Error(`无效选项 ${field.question}，操作已停止`)
    }
    return [field.id, trimmed]
  }))
  return filled as Record<T, string>
}

/**
 * Read the decoded body of one executed step.
 * @param step - the executed step.
 * @returns the body record, or undefined when the step carried none.
 */
function stepData(step: SubmittedStep | undefined): Record<string, unknown> | undefined {
  return step !== undefined && isObject(step.data) ? step.data : undefined
}

/**
 * Plan the creation of one dataset, optionally synced from a configured mirror.
 * @param runtime - the workflow runtime.
 * @param input - values the model supplied.
 * @param organizations - Moha organizations the signed-in identity may use.
 * @returns the plan.
 */
async function datasetPlan(
  runtime: WorkflowRuntime,
  input: Record<string, unknown>,
  organizations: readonly string[],
): Promise<WorkflowPlan> {
  const empty = '创建空数据集'
  const mirror = '从已配置的镜像站同步'
  const sourceChoices = [empty, mirror].map(option)
  const preferred = input.source === 'empty' ? empty : input.source === 'mirror' || input.sourceRepository ? mirror : undefined
  const sourceName = typeof input.sourceRepository === 'string' ? input.sourceRepository.split('/')[1] : undefined
  const { source, organization, name, visibility } = await fill(runtime, {
    ...input, source: preferred, visibility: input.visibility ?? 'private',
    name: input.name ?? (preferred === mirror ? sourceName : undefined),
    organization: input.organization ?? organizations[0],
  }, [
    { id: 'source', question: '选择数据集来源', options: sourceChoices },
    { id: 'organization', question: '选择当前租户或个人的 Moha 组织', options: organizations.map(option) },
    textField('name', '输入数据集名称'),
    { id: 'visibility', question: '选择可见性', options: ['private', 'internal', 'public'].map(option) },
  ])
  const validName = /^[a-zA-Z0-9]+(?:[._-][a-zA-Z0-9]+)*$/
  if (!validName.test(name) || !validName.test(organization)) {
    throw new Error('组织和数据集名称必须是单段标识符')
  }
  const pathParams = { organization, type: 'datasets' }
  const resourceParams = { ...pathParams, repository: name }
  try {
    await runtime.read(checkRepo, { pathParams: resourceParams })
    throw new Error(`数据集 ${organization}/${name} 已存在`)
  } catch (error) {
    if (!(error instanceof GatewayError) || error.status !== 404) throw error
  }
  const body: Record<string, unknown> = { name, visibility }
  let steps: PlannedStep[] = [{ route: createRepo, input: { pathParams, body }, name: '创建数据集' }]
  const reference: Record<string, unknown> = { workflow: 'moha.dataset.create', organization, name }
  if (source === mirror) {
    const listed = await runtime.readMirrorEndpoints()
    const listedData = isObject(listed.data) ? listed.data : undefined
    const rawItems: unknown[] = listedData !== undefined && Array.isArray(listedData.items) ? listedData.items : []
    const endpoints = new Map<string, string>()
    for (const item of rawItems) {
      if (!isObject(item)) continue
      const label = item.name
      const endpoint = item.endpoint
      if (typeof label !== 'string' || label === '' || typeof endpoint !== 'string') continue
      try {
        const url = new URL(endpoint)
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) continue
      } catch {
        continue
      }
      endpoints.set(label, endpoint)
    }
    if (!endpoints.size) throw new Error('平台没有返回可用的镜像站，请检查镜像站配置和 IAM 权限')
    const { endpoint, sourceRepository } = await fill(runtime, input, [
      { id: 'endpoint', question: '选择平台镜像站', options: [...endpoints.keys()].slice(0, 30).map(option) },
      textField('sourceRepository', '输入镜像源仓库（组织/数据集）'),
    ])
    const parts = sourceRepository.split('/')
    if (parts.length !== 2) throw new Error('镜像源仓库须使用「组织/数据集」格式')
    const cloneId = parts.map(segment).join('/')
    body.mirror = { url: new URL('datasets/' + cloneId + '.git', String(endpoints.get(endpoint)).replace(/\/+$/, '') + '/').href }
    steps = [...steps, { route: startMirror, input: { pathParams: resourceParams }, name: '提交镜像同步' }]
    reference.mirror = true
  }
  return { title: `创建数据集 ${organization}/${name}`, steps, reference }
}

/**
 * Plan one Batch submission.
 * @param runtime - the workflow runtime.
 * @param input - the task settings and requested scope.
 * @returns the approved operation's draft and status reference.
 */
async function batchPlan(runtime: WorkflowRuntime, input: Record<string, unknown>): Promise<WorkflowPlan> {
  const requestedScope = Object.fromEntries(scope.filter(key => input[key] !== undefined).map(key => [key, input[key]]))
  const idempotencyKey = typeof input.idempotencyKey === 'string' ? input.idempotencyKey : randomUUID()
  const operation = await runtime.input(submitJob, {
    pathParams: requestedScope,
    ...(isObject(input.query) ? { query: input.query } : {}),
    body: input.body,
    idempotencyKey,
  }, { requireBody: true, workflowBodyFields: { name: { type: 'string', minLength: 1 } } })
  const { pathParams, body } = operation
  if (!isObject(body)) throw new Error('请求体必须是一个 JSON 对象')
  const name = body.name
  if (typeof name !== 'string' || !name.trim()) throw new Error('请求体必须包含可用于查询状态的名称')
  return {
    title: `提交批任务 ${name}`,
    steps: [{ route: submitJob, input: operation, name: '提交批任务' }],
    reference: { ...pathParams, name, idempotencyKey },
  }
}

/**
 * Read the status of one created workload.
 * @param runtime - the workflow runtime.
 * @param reference - the reference the creation returned.
 * @param selector - the status route.
 * @param key - path parameter that names the resource.
 * @returns the updated reference and the upstream status.
 */
async function resourceStatus(
  runtime: WorkflowRuntime,
  reference: Record<string, unknown>,
  selector: RouteBinding,
  key: 'instance' | 'job',
): Promise<{ reference: Record<string, unknown>; status: unknown }> {
  const referenceKey = key === 'job' ? 'jobId' : 'name'
  const input = await runtime.input(selector, {
    pathParams: {
      ...Object.fromEntries(scope.map(field => [field, reference[field]])),
      [key]: key === 'instance' ? reference.instanceId ?? reference.name : reference[referenceKey],
    },
  }, { preserveReference: true })
  const pathParams = input.pathParams ?? {}
  const identifier = pathParams[key]
  const selectedScope = Object.fromEntries(Object.entries(pathParams).filter(([field]) => field !== key))
  const resolved = {
    ...reference, ...selectedScope, [referenceKey]: identifier,
    ...(key === 'instance' ? { instanceId: identifier } : {}),
  }
  try {
    return { reference: resolved, status: (await runtime.read(selector, input)).data }
  } catch (error) {
    if (key !== 'instance' || !(error instanceof GatewayError) || error.status !== 404) throw error
    return { reference: resolved, status: {
      phase: 'not_found', message: '指定工作空间未找到该实例。部署成功后，请使用返回的实例引用查询。',
    } }
  }
}

/**
 * Whether one catalogue route is the same operation a binding names.
 * @param entry - indexed route.
 * @param binding - the workflow binding.
 * @returns true when method and path or operation ID agree.
 */
function sameOperation(entry: CatalogEntry, binding: RouteBinding): boolean {
  return entry.method === binding.method && (entry.path === binding.path || entry.operationId === binding.operationId)
}

export async function resolveInstance(
  runtime: WorkflowRuntime, pathParams: CollectedInput['pathParams'], requested: unknown, name: unknown, verb: string,
): Promise<string> {
  let instance = requested
  if (instance === undefined) {
    const { data } = await runtime.read({ method: 'GET', path: workspaceInstancesRoute }, { pathParams })
    const items = isObject(data) && Array.isArray(data.items) ? data.items.filter(isObject) : []
    const choices = new Map<string, string>()
    for (const item of items) {
      if (isBusinessTenant(item.id) && (!name || name === item.name || name === item.id)) {
        choices.set((typeof item.name === 'string' ? item.name : item.id) + '（' + item.id + '）', item.id)
      }
    }
    if (!choices.size) throw new Error('当前列表中没有匹配的实例，请核对目标后再试')
    if (choices.size === 1 && isObject(data) && !data.continue && !data.hasMore && !data.next && items.length < 25
      && (data.total === undefined || Number(data.total) === items.length)) {
      instance = [...choices.values()][0]
    } else {
      const answer = await runtime.collect([{ id: 'instance', question: '选择要' + verb + '的实例',
        options: [...choices.keys()].map(option) }])
      instance = choices.get(answer.instance ?? '')
    }
  }
  if (!isBusinessTenant(instance)) throw new Error('请核对目标实例')
  return instance
}

function instanceAction(action: 'start' | 'stop'): WorkflowDefinition {
  const verb = action === 'start' ? '启动' : '停止'
  const binding = { method: 'PUT', path: readApp.path + ':' + action }
  return {
    id: 'apps.instance.' + action, service: 'apps', title: verb + '应用实例',
    matches: entry => entry.method === binding.method && entry.path === binding.path,
    async plan(runtime, fields) {
      const params = Object.fromEntries(scope.map(key => [key, fields[key]]))
      const resolved = await runtime.input(readApp, { pathParams: params }, { scopeOnly: true })
      const instance = await resolveInstance(runtime, resolved.pathParams, fields.instanceId, fields.name, verb)
      const pathParams = { ...resolved.pathParams, instance }
      const { data } = await runtime.read(readApp, { pathParams })
      if (!isObject(data) || (fields.name && fields.name !== instance && fields.name !== data.name)) {
        throw new Error('实例名称与目标不符，请重新选择')
      }
      const phase = isObject(data.status) && typeof data.status.phase === 'string' ? data.status.phase : undefined
      if ((phase === 'Running' && action === 'start') || (phase === 'Stopped' && action === 'stop')) {
        throw new Error('目标实例已处于请求的状态，无需重复操作')
      }
      const title = verb + '实例 · ' + instance
      const input = await runtime.input(binding, { pathParams }, { preserveReference: true })
      return { title, steps: [{ route: binding, input, name: title + (phase ? '（当前 ' + phase + '）' : '') }],
        reference: { ...resolved.pathParams, instanceId: instance } }
    },
    status: (runtime, reference) => resourceStatus(runtime, reference, readApp, 'instance'),
  }
}

const definitions: WorkflowDefinition[] = [
  instanceAction('start'),
  instanceAction('stop'),
  {
    id: 'moha.dataset.create',
    service: 'moha',
    title: '创建数据集或从镜像站同步',
    plan: datasetPlan,
    matches: (entry, input) => {
      if (entry.method !== 'POST') return false
      const match = /^\/api\/moha\/organizations\/\{[^}]+\}\/(datasets|\{([^}]+)\})$/.exec(entry.path)
      if (match === null) return false
      const params = isObject(input.pathParams) ? input.pathParams : {}
      return match[1] === 'datasets' || params[match[2] ?? ''] === 'datasets'
    },
    async status(runtime, reference) {
      const pathParams = { organization: reference.organization, type: 'datasets', repository: reference.name }
      const selector = reference.mirror ? readMirror : route('GET', repo, '')
      const input = await runtime.input(selector, { pathParams }, { preserveReference: true })
      const completed = input.pathParams ?? {}
      const next: Record<string, unknown> = { ...reference, organization: completed.organization, name: completed.repository }
      const { data } = await runtime.read(selector, input)
      if (!next.mirror) {
        return { reference: next, status: { phase: 'created', resource: data } }
      }
      const record = isObject(data) ? data : {}
      const generation = next.generation ?? record.syncGeneration
      const observedGeneration = typeof record.observedSyncGeneration === 'number' ? record.observedSyncGeneration : 0
      const phase = record.paused
        ? 'paused'
        : generation === undefined || (typeof generation === 'number' && observedGeneration < generation)
          ? 'pending'
          : isObject(record.status) && typeof record.status.phase === 'string' ? record.status.phase : 'unknown'
      return { reference: next, status: { phase, generation, observedGeneration, status: record.status } }
    },
  },
  {
    id: 'apps.instance.create',
    service: 'apps',
    title: '创建应用实例并查询 Installer 状态',
    plan: (runtime, input) => planDeployment(runtime, input, createApp),
    matches: entry => sameOperation(entry, createApp),
    status: (runtime, reference) => resourceStatus(runtime, reference, readApp, 'instance'),
  },
  {
    id: 'batch.job.submit',
    service: 'batch',
    title: '提交批任务并查询状态',
    plan: batchPlan,
    matches: entry => sameOperation(entry, submitJob),
    status: (runtime, reference) => resourceStatus(runtime, reference, readJob, 'job'),
  },
]

/** Every registered workflow, for the catalogue and the settings page. */
export const workflowList = definitions.map(({ id, service, title }) => ({ id, service, title }))

/**
 * The workflow that governs one catalogue route, when one does.
 * @param entry - indexed route.
 * @param input - the caller-supplied or completed input.
 * @returns the workflow id, or undefined when no workflow owns the route.
 */
export function governedWorkflow(
  entry: CatalogEntry,
  input: { readonly pathParams?: unknown },
): string | undefined {
  return definitions.find(item => item.matches(entry, input))?.id
}

/**
 * Resolve the workflow a call names, or ask the user to pick one.
 * @param runtime - the workflow runtime.
 * @param id - workflow id, when the caller named one.
 * @param question - wording of the selection card.
 * @returns the registered workflow.
 * @throws When the id names no registered workflow.
 */
async function selectWorkflow(runtime: WorkflowRuntime, id: unknown, question: string): Promise<WorkflowDefinition> {
  if (!isUnset(id)) {
    const definition = definitions.find(item => item.id === id)
    if (!definition) throw new Error('未注册该业务流程，请先查询平台目录')
    return definition
  }
  const choices = definitions.map(item => option(item.title))
  const { workflow } = await fill(runtime, {}, [{ id: 'workflow', question, options: choices }])
  const definition = definitions.find(item => item.title === workflow)
  if (!definition) throw new Error('未注册该业务流程，请先查询平台目录')
  return definition
}

/**
 * Plan, confirm, and submit one guided workflow.
 * @param runtime - the workflow runtime.
 * @param input - workflow id and the fields the model supplied.
 * @param organizations - Moha organizations the signed-in identity may use.
 * @returns the submission outcome, with the reference of the created resource.
 */
export async function runWorkflow(
  runtime: WorkflowRuntime,
  input: { readonly id?: unknown; readonly fields?: Record<string, unknown> | undefined; preview?: boolean },
  organizations: readonly string[],
): Promise<SubmitResult & { reference?: Record<string, unknown> }> {
  const definition = await selectWorkflow(runtime, input.id, '选择要发起的 Rune 业务流程')
  let plan = await definition.plan(runtime, input.fields ?? {}, organizations)
  let result: SubmitResult
  for (;;) {
    const editable = definition.id === 'apps.instance.create'
    const monitor = input.fields?.monitorAfter === true && (editable || definition.id === 'apps.instance.start')
    const steps = monitor ? plan.steps.map(step => ({ ...step, monitorAfter: true })) : plan.steps
    result = await runtime.submit(steps, plan.title, { preview: input.preview === true, editable })
    if (result.outcome !== 'revise') break
    const previous = plan.steps[0]?.input
    if (!previous || !isObject(previous.body)) throw new Error('部署草稿已失效')
    plan = await planDeployment(runtime, { ...previous.pathParams, body: previous.body, query: previous.query }, createApp, true)
  }
  if (result.outcome === 'cancelled' || result.outcome === 'preview') return result
  const reference: Record<string, unknown> = { ...plan.reference, workflow: definition.id }
  const generation = stepData(result.steps[1])?.syncGeneration
  if (typeof generation === 'number' && Number.isSafeInteger(generation)) reference.generation = generation
  if (definition.id === 'batch.job.submit') {
    const jobId = stepData(result.steps[0])?.id
    if (typeof jobId === 'string') reference.jobId = jobId
  }
  return { ...result, reference }
}

/**
 * Read the status of one resource a workflow created.
 * @param runtime - the workflow runtime.
 * @param reference - the reference the creation returned.
 * @returns the updated reference and the upstream status.
 */
export async function workflowStatus(runtime: WorkflowRuntime, reference: Record<string, unknown> = {}) {
  const definition = await selectWorkflow(runtime, reference.workflow, '选择要查询状态的 Rune 业务流程')
  return definition.status(runtime, { ...reference, workflow: definition.id })
}

/** Prepare every independent task before asking once. A failed step stops all subsequent writes. */
export async function runCombinedWorkflow(
  runtime: WorkflowRuntime, items: unknown[], organizations: readonly string[], preview: boolean,
) {
  if (items.length < 2 || items.length > 5) throw new Error('组合任务一次支持 2 至 5 项业务操作')
  const entries = items.map((item) => {
    if (!isObject(item) || typeof item.id !== 'string' || !isObject(item.fields)) throw new Error('组合任务缺少业务参数')
    const definition = definitions.find(entry => entry.id === item.id)
    if (!definition) throw new Error('组合任务包含未支持的操作')
    const { tenant, organization } = item.fields
    if (tenant !== undefined && tenant !== organizations[0]) throw new Error('组合任务不能跨租户执行')
    if (organization !== undefined && (typeof organization !== 'string' || !organizations.includes(organization))) {
      throw new Error('请选择当前租户或个人组织')
    }
    return { definition, fields: item.fields }
  })
  const steps: PlannedStep[] = []
  const references: Record<string, unknown>[] = []
  const targets = new Set<string>()
  for (const [index, { definition, fields }] of entries.entries()) {
    const task = { index: index + 1, total: entries.length }
    const plan = await definition.plan({ ...runtime, task }, fields, organizations)
    const ref = plan.reference
    const key = JSON.stringify([definition.service, ref.cluster, ref.workspace, ref.organization, ref.instanceId ?? ref.name])
    if (targets.has(key)) throw new Error('同一目标有重复或冲突操作，请合并后重试')
    targets.add(key)
    references.push({ ...ref, workflow: definition.id })
    for (const step of plan.steps) steps.push({ ...step, name: plan.title + ' · ' + step.name })
  }
  const result = await runtime.submit(steps, `组合计划 · ${entries.length} 项任务，失败时停止后续操作`, { preview })
  return result.outcome === 'submitted' ? { ...result, references } : result
}
