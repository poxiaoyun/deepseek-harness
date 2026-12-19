/** Rune business tools: catalogue discovery, guarded calls, resource monitoring, and guided workflows. */

import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-tools'
import type { AskUserQuestionAnswer, AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions'
import type {} from '@deepseek-ai/dsh-user-questions'
import {
  assertBusinessOperation,
  contractHash,
  coverage,
  createCatalog,
  createTransport,
  findRoute,
  GatewayError,
  isBusinessOperation,
  isBusinessTenant,
  isObject,
  isWrite,
  prepareRequest,
  publicRoute,
  redact,
  segment,
  toolJsonValue,
  workspaceInstancesRoute,
  type CatalogRoute,
  type GatewayResponse,
  type PreparedRequest,
  type RouteSelector,
} from '@xiaoshiai/dsh-gateway'
import { resourceReport, quotaReport } from './reports.ts'
import { readBillingQuotas } from './billing.ts'
import { BUSINESS_PRESENTATION, isBusinessReport } from './business-report.ts'
import { reportIdentity, taskStore } from './tasks.ts'
import { resolveConfig, type Config } from './config.ts'
import { withMohaSession } from './moha-session.ts'
import { monitoringParameters, readResourceMonitoring } from './monitoring.ts'
import { isMonitoringReport, MONITORING_PRESENTATION } from './monitoring-report.ts'
import { createScopeInput } from './operation-scope.ts'
import { collectRequired, type CollectOptions, type CollectedInput, type QuestionCard } from './questions.ts'
import { hasReadProjection, prepareRead, projectRead } from './read-results.ts'
import { approvalDetails, assertNoSecrets, safeResult } from './results.ts'
import { sessionFor, type PlatformSession } from './session.ts'
import { isUnset } from './values.ts'
import {
  governedWorkflow,
  resolveInstance,
  runWorkflow,
  runCombinedWorkflow,
  workflowList,
  workflowStatus,
  type RouteBinding,
  type SubmittedStep,
  type SubmitResult,
  type WorkflowRuntime,
} from './workflows.ts'

const str = (description: string): Record<string, unknown> => ({ type: 'string', description })
const jsonObject = { type: 'object', additionalProperties: true } as const
const methodSchema = { type: 'string', enum: ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'] }
const selectorProperties = {
  operationId: str('OpenAPI operationId. If ambiguous, also specify method and path.'),
  method: methodSchema,
  path: str('Exact route template from the catalogue, with braces.'),
}
const inputProperties = {
  ...selectorProperties,
  action: { type: 'string', enum: ['billing.quota.read', 'apps.instance.list', 'alerting.rule.list'],
    description: 'Use a named read directly for 5-hour and weekly package windows, workspace instances, or an instance’s alerts (pathParams.instance or omit to resolve).' },
  pathParams: jsonObject,
  query: jsonObject,
  body: {},
  preview: { type: 'boolean', description: 'Only prepare a read-only plan. No approval or submission.' },
  mediaType: str('JSON content type from the operation definition.'),
  ifMatch: str('Resource ETag when the operation requires If-Match.'),
  idempotencyKey: str('A client-generated key only for endpoints that support this header.'),
  resultFields: {
    type: 'array',
    minItems: 1,
    maxItems: 24,
    items: { type: 'string', minLength: 1, maxLength: 128 },
    description: 'Optional top-level fields to keep from each record in a read result. Omit for the default instance list summary.',
  },
}

/**
 * Project model arguments onto a route selector.
 * @param args - model-supplied arguments.
 * @returns the selector the catalogue resolves.
 */
function selectorOf(args: Record<string, unknown>): RouteSelector {
  return {
    ...(typeof args.operationId === 'string' ? { operationId: args.operationId } : {}),
    ...(typeof args.method === 'string' ? { method: args.method } : {}),
    ...(typeof args.path === 'string' ? { path: args.path } : {}),
  }
}

/**
 * Project model arguments onto one operation input.
 * @param args - model-supplied arguments.
 * @returns the input, with every field the model did not supply omitted.
 */
function toInput(args: Record<string, unknown>): CollectedInput {
  return {
    ...(isObject(args.pathParams) ? { pathParams: args.pathParams } : {}),
    ...(isObject(args.query) ? { query: args.query } : {}),
    ...(args.body === undefined ? {} : { body: args.body }),
    ...(typeof args.mediaType === 'string' ? { mediaType: args.mediaType } : {}),
    ...(typeof args.ifMatch === 'string' ? { ifMatch: args.ifMatch } : {}),
    ...(typeof args.idempotencyKey === 'string' ? { idempotencyKey: args.idempotencyKey } : {}),
    ...(Array.isArray(args.resultFields)
      ? { resultFields: args.resultFields.filter((field): field is string => typeof field === 'string') }
      : {}),
  }
}

/**
 * Resolve the one route a binding addresses.
 * @param routes - indexed routes.
 * @param binding - method, path, and optional operation ID.
 * @returns the matching route.
 */
function select(routes: Map<string, CatalogRoute>, binding: RouteBinding): CatalogRoute {
  // A workflow can follow a route relocation when the server preserves the
  // operation ID, but it must remain within the same published service.
  if (binding.operationId !== undefined && binding.operationId !== '' && binding.path) {
    const service = binding.path.split('/')[2]
    const same = [...routes.values()].filter(entry => entry.operationId === binding.operationId
      && entry.method === binding.method && entry.service === service)
    const only = same[0]
    if (same.length === 1 && only !== undefined) return only
  }
  return findRoute(routes, { method: binding.method, path: binding.path })
}

/**
 * Wrap one tool body so its result is bounded and a cancelled question reads as a cancelled outcome.
 * @param name - tool name.
 * @param description - model-facing description.
 * @param properties - JSON Schema properties.
 * @param required - required property names.
 * @param execute - the tool body.
 * @param presentation - specialized model and Client output projections, when needed.
 * @returns the registered tool definition.
 */
function registeredTool(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  execute: (args: Record<string, unknown>, exec: ToolRunContext) => Promise<unknown>,
  presentation?: Omit<ToolDefinition['output'], 'schema'>,
): ToolDefinition {
  return {
    name,
    description,
    parameters: { type: 'object', properties, required, additionalProperties: false },
    output: {
      schema: jsonObject,
      render: (_args, result) => {
        if (isObject(result) && isBusinessReport(result.report) && ['list', 'detail'].includes(result.report.kind)) {
          const { report, ...response } = result
          return [{ type: 'text', text: JSON.stringify({ ...response, scope: report.scope, more: report.more }) }]
        }
        return [{ type: 'text', text: JSON.stringify(result) }]
      },
      presentationMeta: (_args, value) => isObject(value) && isBusinessReport(value.report)
        ? { kind: BUSINESS_PRESENTATION, report: value.report } : null,
      ...presentation,
    },
    async execute(args: unknown, exec: ToolRunContext): Promise<unknown> {
      try {
        return toolJsonValue(safeResult(await execute(isObject(args) ? args : {}, exec)))
      } catch (error) {
        if (isObject(error) && error.code === 'ASK_CANCELLED') return { outcome: 'cancelled', steps: [] }
        throw error
      }
    },
  }
}

/**
 * Build the Rune business tools of one mounted row.
 * @param ctx - Host Cordis context carrying `xiaoshiAuth` and `userQuestions`.
 * @param rawConfig - bundle row configuration.
 * @param fetchImpl - fetch implementation, for tests.
 * @returns the tool definitions.
 */
export function createTools(ctx: Context, rawConfig?: Config, fetchImpl?: typeof fetch): ToolDefinition[] {
  const config = resolveConfig(rawConfig)
  const request = createTransport(config, fetchImpl)
  const catalog = createCatalog(config, request)
  const auth = ctx.get('xiaoshiAuth')
  const questionService = ctx.get('userQuestions')
  if (auth === undefined || questionService === undefined) {
    throw new Error('xiaoshi-platform-management requires the xiaoshiAuth and userQuestions services')
  }
  const userQuestions = questionService
  const scopeInput = createScopeInput(auth)
  const alerts = '/api/alerting/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/instances/{instance}/alertrules'

  function userRequest(exec: ToolRunContext): string {
    const user = exec.agent?.session.deriveMessages().findLast(m => m.role === 'user' && m.source.kind === 'user')
    if (!user || user.role !== 'user') return ''
    return user.content.map(part => part.type === 'text' ? part.text : '').join('\n')
  }

  // Check the actual user message before resolving scope or listing instances.
  function gatewayHint(session: PlatformSession, exec: ToolRunContext) {
    const text = userRequest(exec)
    const gatewayMetric = /监控|看板|指标|性能|健康|运营|用量|延迟|成功率|错误率|吞吐|状态|情况|概览|流量|负载|渠道/i.test(text)
      || /monitor|dashboard|latency|metrics|usage|status|health|traffic|channel/i.test(text)
    if (!/(?:ai|模型|大模型)\s*(?:网关|gateway)|airouter/i.test(text) || !gatewayMetric
      || /实例|工作空间|部署|内存|显存|网络流量|\b(?:cpu|gpu|pod|instance|workspace)\b/i.test(text)) return
    if (/我的用量|个人用量|我的.{0,12}(?:用量|消耗)|my usage/i.test(text)) {
      return { outcome: 'redirect', tool: 'airouter_usage', message: '请查询个人网关用量，无需查询应用实例。' }
    }
    const tools = ctx.get('tools')
    if (session.identity.user.name !== 'admin' || !tools?.get('rune_boss_catalog', exec.agent)
      || !tools.get('rune_boss_call', exec.agent)) {
      return { outcome: 'unavailable', message: 'AI 网关监控需要安装 Boss 插件并以 admin 登录。请告知用户，不要改查应用实例或个人用量。' }
    }
    const search = /运营/.test(text) ? 'airouter.operations' : /性能/.test(text) ? 'chat.getPerformanceDashboard'
      : /用量|usage/i.test(text) ? 'airouter.usage' : 'airouter.channelDashboard'
    return { outcome: 'redirect', tool: 'rune_boss_catalog', search, message: '请查询该看板目录，再用 rune_boss_call 获取网关数据。无需选择集群或实例。' }
  }

  function runtime(session: PlatformSession, exec: ToolRunContext): WorkflowRuntime {
    let routes: Map<string, CatalogRoute> | undefined
    const load = async (): Promise<Map<string, CatalogRoute>> => routes ??= await catalog(session)
    function prepare(entry: CatalogRoute, input: CollectedInput): PreparedRequest {
      const operation = prepareRequest(entry, input)
      assertBusinessOperation(operation, session.identity)
      return operation
    }
    async function ask(questions: AskUserQuestionItem[]): Promise<AskUserQuestionAnswer> {
      if (!exec.agent) throw new Error('请从已登录的主会话发起需要交互的操作')
      session.signal.throwIfAborted()
      return userQuestions.ask({ questions, agent: exec.agent, signal: session.signal })
    }
    let defaults: Record<string, unknown> | undefined
    const client: WorkflowRuntime = {
      get userRequest() { return userRequest(exec) },
      async collect(questions: QuestionCard[]): Promise<Record<string, string | undefined>> {
        const { answers } = await ask(questions.map(({ acceptCustom, ...question }) => ({
          ...question, header: question.header ?? 'Rune · 补充信息',
          form: { ...question.form, ...(acceptCustom ? { allowCustom: true } : {}) },
        })))
        return Object.fromEntries(answers.map(answer => [answer.id,
          typeof answer.custom === 'string' ? answer.custom : answer.selected.length === 1 ? answer.selected[0] : undefined]))
      },
      async read(binding: RouteBinding, input?: CollectedInput): Promise<GatewayResponse> {
        const entry = select(await load(), binding)
        if (isWrite(entry.method)) throw new Error('引导步骤只能读取平台数据')
        const projection = hasReadProjection(entry, input?.resultFields)
        const response = await request(session, prepare(entry, prepareRead(entry, input ?? {})),
          projection ? { limit: 4_000_000 } : undefined)
        return projection ? projectRead(entry, redact(response) as GatewayResponse, input?.resultFields) : response
      },
      async input(binding: RouteBinding, args: CollectedInput, options?: CollectOptions): Promise<CollectedInput> {
        const entry = select(await load(), binding)
        const candidate = {
          method: entry.method,
          path: entry.path,
          ...(args.query === undefined ? {} : { query: args.query }),
        }
        if (!isBusinessOperation(candidate, { template: true })) {
          throw new Error('该操作超出当前租户的 Rune 业务权限范围')
        }
        const scoped = await scopeInput(entry, args, session, exec.agent, questions => client.collect(questions), options)
        const instanceRoute = entry.path.startsWith(workspaceInstancesRoute + '/{instance}') || entry.path.startsWith(alerts)
        if (instanceRoute && !options?.scopeOnly && scoped.pathParams && isUnset(scoped.pathParams.instance)) {
          const { tenant, cluster, workspace } = scoped.pathParams
          const action = isWrite(entry.method) ? '操作' : '查询'
          scoped.pathParams.instance = await resolveInstance(client, { tenant, cluster, workspace }, undefined, undefined, action)
        }
        if (entry.path.startsWith(alerts) && ['POST', 'PUT'].includes(entry.method)
          && (!isObject(scoped.body) || !isBusinessTenant(scoped.body.templateRef))) {
          throw new Error('请在 Rune Console 的实例告警中选择告警模板和通知渠道')
        }
        return options?.scopeOnly === true ? scoped : collectRequired(client, entry, scoped, options)
      },
      // Keep mirror endpoint discovery internal to the dataset wizard.
      readMirrorEndpoints: () => request(session, { path: '/api/moha/mirror-endpoints' }),
      async readPlatformDefaults(): Promise<Record<string, unknown>> {
        try {
          if (defaults) return defaults
          const { data } = await request(session, { path: '/api/iam/public-configurations/global' })
          defaults = isObject(data) ? { mohaAddress: data.mohaAddress, kmsAddress: data.kmsAddress } : {}
        } catch {
          session.signal.throwIfAborted()
          defaults = {}
        }
        return defaults
      },
      readDeploymentChart({ owner, application, version, search }): Promise<GatewayResponse> {
        // Only the deployment flow calls this. A foreign owner/version comes from
        // a user-selected catalog row, and every read stays in Apps' catalog view.
        const path = '/api/apps' + (owner === undefined ? '' : `/tenants/${segment(owner)}`) + '/applications'
          + (application === undefined ? '' : `/${segment(application)}/versions`)
          + (version === undefined ? '' : `/${segment(version)}`)
        const query = version === undefined
          ? { view: 'catalog', page: 1, size: application === undefined ? 20 : 25, ...(search === undefined ? {} : { search }) }
          : { view: 'catalog' }
        return request(session, { path, query }, { limit: 4_000_000 })
      },
      async submit(planned, title, options = {}): Promise<SubmitResult> {
        if (!options.preview && !config.allowWrites()) throw new Error('该插件配置已禁用写入')
        if (!planned.length || planned.length > 10) throw new Error('一次计划最多包含 10 个操作')
        const initial = await load()
        const steps = planned.map((step) => {
          const entry = select(initial, step.route)
          if (entry.unsupported) throw new Error(entry.unsupported)
          if (entry.service === 'billing' && !entry.path.endsWith(':quote')) throw new Error('请前往 Rune Console 办理账单和订阅变更')
          if (!isWrite(entry.method)) throw new Error('执行计划必须由写操作组成')
          assertNoSecrets(step.input.body)
          assertNoSecrets(step.input.query)
          const prepared = prepare(entry, step.input)
          return { ...step, request: structuredClone(prepared), hash: contractHash(entry) }
        })
        const deploy = steps.length === 1 && steps[0]?.route.path === workspaceInstancesRoute && steps[0].request.method === 'POST'
        const detail = approvalDetails(title, steps)
        if (options.preview) return {
          outcome: 'preview', steps: [], report: { ...reportIdentity(session, config.apiserverUrl),
            kind: 'preview', title, at: Date.now(), rows: [], plan: detail },
        }
        const power = steps.length === 1 && steps[0]?.request.path.endsWith(':stop') ? '确认停止实例'
          : steps.length === 1 && steps[0]?.request.path.endsWith(':start') ? '确认启动实例' : undefined
        const approve = deploy ? '批准并部署' : power ? power : steps.some(step => step.request.method === 'DELETE') ? '确认删除'
          : steps.length > 1 ? `批准全部 ${steps.length} 项操作` : '确认执行'
        const revise = '修改配置'
        const deadline = Date.now() + 300_000
        if (!exec.agent) throw new Error('请从已登录的主会话发起操作')
        const tasks = taskStore(ctx, session, config.apiserverUrl, request)
        const task = await tasks.begin([exec.agent.id, exec.callId], title, steps, deadline)
        let approved = false
        try {
          const { answers } = await ask([{
            id: 'confirm-platform-operation',
            header: '平台操作',
            question: title,
            options: [{ label: approve }, { label: '取消操作' }, ...(options.editable ? [{ label: revise }] : [])],
            detail,
            intent: { kind: 'plan-review', approve, presentation: 'inline', ...(options.editable ? { revise } : {}) },
          }])
          const answer = answers.find(item => item.id === 'confirm-platform-operation')
          if (!answer || answer.custom !== undefined || !Array.isArray(answer.selected) || answer.selected.length !== 1) {
            return { outcome: 'cancelled', steps: [] }
          }
          if (options.editable && answer.selected[0] === revise) {
            return { outcome: 'revise', steps: [] }
          }
          if (answer.selected[0] !== approve) {
            return { outcome: 'cancelled', steps: [] }
          }
          const refreshed = await catalog(session, { force: true })
          for (const step of steps) {
            if (contractHash(select(refreshed, step.route)) !== step.hash) {
              throw new Error('确认期间接口契约已变更，请刷新目录并重新发起操作')
            }
          }
          if (!auth || auth.currentSession() !== session.identity || Date.now() >= deadline) {
            throw new Error('本次审批已过期，请重新核对计划')
          }
          approved = true
        } finally {
          if (!approved) await task.discardDraft()
        }
        const results: SubmittedStep[] = []
        for (const [index, step] of steps.entries()) {
          await task.mark(index, 'unknown')
          try {
            session.signal.throwIfAborted()
            if (!config.allowWrites() || auth.currentSession() !== session.identity || Date.now() >= deadline) {
              throw new Error('写入权限或审批已失效')
            }
            assertBusinessOperation(step.request, session.identity)
            if (step.mohaSession) {
              if (step.route.path !== workspaceInstancesRoute || session.identity.expiresAt <= Date.now()) throw new Error('请重新登录')
              const response = await request(session, withMohaSession(step.request, step.mohaSession, session.token))
              // Apps can echo the entire instance, including values and rendered resources.
              const id = isObject(step.request.body) ? step.request.body.id : undefined
              results.push({ step: step.name, status: response.status, etag: undefined, data: { id } })
            } else {
              const response = await request(session, step.request)
              results.push({ step: step.name, ...response })
            }
          } catch (error) {
            const unknown = error instanceof GatewayError && error.outcomeUnknown
            if (!unknown) await task.mark(index, 'failed')
            return {
              outcome: unknown ? 'unknown' : results.length ? 'partial' : 'failed',
              failedStep: step.name, report: await task.report(),
              message: unknown ? '执行结果待核对，请勿重复提交' : '操作未成功，请核对目标、权限和参数',
              steps: results,
            }
          }
          await task.mark(index, 'submitted', results[index]?.data)
        }
        return { outcome: 'submitted', steps: results, report: await task.report() }
      },
    }
    return client
  }

  return [
    registeredTool('xiaoshi_monitor',
      'Read CPU, memory, accelerator, network, or workspace storage monitoring in the current Rune tenant. '
      + 'Returns the latest, average and peak measurements with units and optional trend points. '
      + 'For workspace or application resources only. Never use for AI 网关, 模型网关 or AIRouter dashboards. Omit unknown scope IDs so the Host can ask the user.',
      monitoringParameters, [], async (args, exec) => {
        const session = sessionFor(ctx, exec)
        return gatewayHint(session, exec) ?? readResourceMonitoring(args, {
          session, agent: exec.agent, resolveScope: scopeInput, collect: questions => runtime(session, exec).collect(questions), request,
        })
      }, {
        render: (args, result) => {
          const value = isMonitoringReport(result) && !(isObject(args) && args.includeTrend === true)
            ? { scope: result.scope, window: result.window, metrics: result.metrics.map((metric) => {
              if (metric.status !== 'ok') return metric
              const { trend: _trend, ...summary } = metric
              return summary
            }) }
            : result
          return [{ type: 'text', text: JSON.stringify(value) }]
        },
        presentationMeta: (_args, report) => isMonitoringReport(report) ? { kind: MONITORING_PRESENTATION, report } : null,
      }),
    registeredTool('xiaoshi_catalog',
      'Discover Console business operations and guided workflows for the Rune platform. Use service/search to browse or method+path for schemas. Use service installer to find Apps instance operations.',
      {
        ...selectorProperties,
        service: str('Business service name or installer'),
        search: str('Filter by path, summary, or operationId'),
        offset: { type: 'integer', minimum: 0 },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
        refresh: { type: 'boolean' },
      }, [], async (args, exec) => {
        const session = sessionFor(ctx, exec)
        const hint = gatewayHint(session, exec)
        if (hint && (!args.service || args.service === 'cloud' || args.service === 'apps' || args.service === 'installer'
          || (args.service === 'airouter' && hint.tool !== 'airouter_usage'))) return hint
        const routes = await catalog(session, { force: args.refresh === true })
        if (args.path !== undefined || args.operationId !== undefined) return publicRoute(findRoute(routes, selectorOf(args)), true)
        const available = coverage(routes)
        const workflows = workflowList.filter(item => !args.service || item.service === args.service || (args.service === 'installer' && item.service === 'apps'))
        if (!args.service && !args.search && !args.method && args.offset === undefined && args.limit === undefined) {
          return { services: available, workflows }
        }
        const terms = (typeof args.search === 'string' ? args.search : '').toLowerCase().split(/\s+/).filter(Boolean)
        const entries = [...routes.values()].filter((entry) => {
          const matchesService = !args.service || args.service === entry.service
            || (args.service === 'installer' && entry.service === 'apps' && /\/instances(?:[/:]|$)/.test(entry.path))
          const searchText = `${entry.path} ${entry.operationId ?? ''} ${entry.summary}`.toLowerCase()
          return matchesService && (!args.method || args.method === entry.method) && terms.every(term => searchText.includes(term))
        })
        const offset = Math.max(0, typeof args.offset === 'number' ? args.offset : 0)
        const limit = Math.min(50, Math.max(1, typeof args.limit === 'number' ? args.limit : 20))
        return {
          total: entries.length,
          nextOffset: offset + limit < entries.length ? offset + limit : undefined,
          services: args.service ? available.filter(entry => entry.service === args.service) : undefined,
          workflows,
          operations: entries.slice(offset, offset + limit).map(entry => publicRoute(entry)),
        }
      }),
    registeredTool('xiaoshi_call',
      'Read or start a user-confirmed Rune business JSON operation from xiaoshi_catalog. Call with the known parameters; the Host fills selected scope and asks the user in a choice card for missing scope or required inputs. Never list instances for AI gateway monitoring. Instance lists use compact paginated summaries. Use resultFields to narrow unusually large reads. Use xiaoshi_workflow for dataset creation, app deployment, and batch submission.',
      inputProperties, [], async (args, exec) => {
        const session = sessionFor(ctx, exec)
        if (args.action !== undefined && (args.method || args.path || args.operationId || args.body !== undefined)) {
          throw new Error('指定业务查询时请勿同时指定接口')
        }
        if (args.action === 'billing.quota.read') {
          const quotas = await readBillingQuotas({ ...session, tenant: session.identity.tenant }, request, config.billingRefreshIntervalMs)
          return { report: quotaReport(session, config.apiserverUrl, quotas) }
        }
        if (args.action === 'alerting.rule.list') args = { ...args, method: 'GET', path: alerts }
        if (args.action === 'apps.instance.list') args = { ...args, method: 'GET', path: workspaceInstancesRoute }
        const hint = gatewayHint(session, exec)
        const blockedRead = hint?.tool === 'airouter_usage' ? /^\/api\/(apps|cloud)\// : /^\/api\/(apps|cloud|airouter)\//
        if (hint && args.method === 'GET' && typeof args.path === 'string' && blockedRead.test(args.path)) return hint
        if (!args.operationId && (!args.method || !args.path)) throw new Error('请指定 operationId，或同时指定 method 和目录路径')
        const routes = await catalog(session)
        const entry = findRoute(routes, selectorOf(args))
        const blockedServices = hint?.tool === 'airouter_usage' ? ['apps', 'cloud'] : ['apps', 'cloud', 'airouter']
        if (hint && entry.method === 'GET' && blockedServices.includes(entry.service)) return hint
        const client = runtime(session, exec)
        const binding: RouteBinding = { method: entry.method, path: entry.path }
        if (!isWrite(entry.method)) {
          const input = await client.input(binding, toInput(args))
          const result = await client.read(binding, input)
          const report = resourceReport(session, config.apiserverUrl, entry.path, input.pathParams ?? {}, redact(result.data), input.query)
          return report ? { ...result, report } : result
        }
        if (!config.allowWrites() && args.preview !== true) throw new Error('该插件配置已禁用写入')
        if (entry.service === 'billing' && !entry.path.endsWith(':quote')) throw new Error('请在 Rune Console 中办理账单和订阅变更')
        if (entry.unsupported) throw new Error(entry.unsupported)
        const knownWorkflow = governedWorkflow(entry, args)
        if (knownWorkflow) throw new Error(`该写操作由业务流程接管，请调用 xiaoshi_workflow，id=${knownWorkflow}`)
        const input = await client.input(binding, toInput(args))
        const workflow = governedWorkflow(entry, input)
        if (workflow) throw new Error(`该写操作由业务流程接管，请调用 xiaoshi_workflow，id=${workflow}`)
        const verb = entry.method === 'DELETE' ? '删除' : entry.method === 'POST' ? '提交' : '更新'
        const name = entry.summary || entry.path.split('/').filter(part => part && !part.startsWith('{')).slice(-1)[0] || entry.service
        return client.submit([{ route: binding, input, name }], verb + ' · ' + name, { preview: args.preview === true })
      }),
    registeredTool('xiaoshi_workflow',
      'Start a guided Rune workflow. For an app, call start with id apps.instance.create and pass the requested chart name or reference (for example ubuntu or system/golang) in fields.application. Set fields.monitorAfter only if monitoring is requested after a single deployment or start. Set fields.name only when the user named the instance. For inference services including vLLM, SGLang and PD disaggregation, omit model settings unless the user specified them. The workflow collects model source, scope and required settings, shows an inline plan, and submits after the user approves. For status, use the returned reference after submission or a known existing resource. Also supports datasets and batch jobs.',
      {
        action: { type: 'string', enum: ['start', 'preview', 'status', 'recent'] },
        taskId: str('Receipt ID to verify with status. Use recent to find interrupted tasks.'),
        id: str('Workflow ID. Use apps.instance.start or apps.instance.stop with fields.instanceId or fields.name for power changes.'),
        steps: {
          type: 'array', minItems: 2, maxItems: 5,
          description: 'Independent actions in one plan. Use with start or preview instead of id and fields. Let the Host show a separate flavor table for each deployment. Only set values.flavor when the user specified it.',
          items: { type: 'object', required: ['id', 'fields'], additionalProperties: false,
            properties: { id: { type: 'string', enum: workflowList.map(item => item.id) }, fields: jsonObject } },
        },
        fields: jsonObject,
        reference: jsonObject,
      }, ['action'], async (args, exec) => {
        const session = sessionFor(ctx, exec)
        if (args.action === 'status' && typeof args.id === 'string' && args.id.startsWith('apps.instance.')) {
          const hint = gatewayHint(session, exec)
          if (hint) return hint
        }
        const client = runtime(session, exec)
        const tasks = taskStore(ctx, session, config.apiserverUrl, request)
        if (args.action === 'recent') return { tasks: await tasks.recent() }
        if (args.action === 'status' && typeof args.taskId === 'string') return { report: await tasks.refresh(args.taskId) }
        if (args.action === 'status') {
          const result = await workflowStatus(client, { workflow: args.id, ...(isObject(args.reference) ? args.reference : {}) })
          const ref = result.reference
          if (typeof ref.workflow !== 'string' || !ref.workflow.startsWith('apps.instance.')
            || !isBusinessTenant(ref.instanceId) || !isObject(result.status) || result.status.phase === 'not_found') return result
          const report = resourceReport(session, config.apiserverUrl, workspaceInstancesRoute + '/{instance}',
            { ...ref, instance: ref.instanceId }, redact(result.status))
          return report ? { ...result, report } : result
        }
        const preview = args.action === 'preview'
        if (!preview && args.action !== 'start') throw new Error('无效流程动作')
        if (!preview && !config.allowWrites()) throw new Error('该插件配置已禁用写入')
        const fields = isObject(args.fields) ? args.fields : {}
        const tenant = session.identity.tenant?.id
        if (tenant === undefined) throw new Error('请先选择 Rune 业务租户')
        if (!isUnset(fields.tenant) && fields.tenant !== tenant) throw new Error('请先切换到目标业务租户')
        const organizations = [...new Set([tenant, session.identity.user.name].filter(isBusinessTenant))]
        if (!isUnset(fields.organization)
          && (typeof fields.organization !== 'string' || !organizations.includes(fields.organization))) {
          throw new Error('请使用当前租户或个人的 Moha 组织')
        }
        if (Array.isArray(args.steps)) {
          if (args.id !== undefined || args.fields !== undefined) throw new Error('请仅通过 steps 指定组合任务')
          return runCombinedWorkflow(client, args.steps, organizations, preview)
        }
        return runWorkflow(client, { id: args.id, fields, preview }, organizations)
      }),
  ]
}
