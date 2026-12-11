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
import { resolveConfig, type Config } from './config.ts'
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
  runWorkflow,
  workflowList,
  workflowStatus,
  type PlannedStep,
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
  pathParams: jsonObject,
  query: jsonObject,
  body: {},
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
      render: (_args, result) => [{ type: 'text', text: JSON.stringify(result) }],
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
export function createTools(ctx: Context, rawConfig?: Config | undefined, fetchImpl?: typeof fetch | undefined): ToolDefinition[] {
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
    const client: WorkflowRuntime = {
      async collect(questions: QuestionCard[]): Promise<Record<string, string | undefined>> {
        const { answers } = await ask(questions.map(({ acceptCustom: _acceptCustom, ...question }) => question))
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
        const scoped = await scopeInput(entry, args, session, exec.agent, client.collect, options)
        return options?.scopeOnly === true ? scoped : collectRequired(client, entry, scoped, options)
      },
      // Keep mirror endpoint discovery internal to the dataset wizard.
      readMirrorEndpoints: () => request(session, { path: '/api/moha/mirror-endpoints' }),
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
      async submit(planned: readonly PlannedStep[], title: string): Promise<SubmitResult> {
        if (!config.allowWrites()) throw new Error('该插件配置已禁用写入')
        const initial = await load()
        const steps = planned.map((step) => {
          const entry = select(initial, step.route)
          if (!isWrite(entry.method)) throw new Error('执行计划必须由写操作组成')
          assertNoSecrets(step.input.body)
          assertNoSecrets(step.input.query)
          const prepared = prepare(entry, step.input)
          return { ...step, request: structuredClone(prepared), hash: contractHash(entry) }
        })
        const deploy = steps.length === 1 && steps[0]?.route.path === workspaceInstancesRoute && steps[0].request.method === 'POST'
        const approve = deploy ? '批准并部署' : '确认执行'
        const { answers } = await ask([{
          id: 'confirm-platform-operation',
          header: '平台操作',
          question: title,
          options: [{ label: approve }, { label: '取消操作' }],
          detail: approvalDetails(title, steps),
          intent: { kind: 'plan-review', approve, presentation: 'inline' },
        }])
        const answer = answers.find(item => item.id === 'confirm-platform-operation')
        if (answer?.custom !== undefined || answer?.selected?.length !== 1 || answer.selected[0] !== approve) {
          return { outcome: 'cancelled', steps: [] }
        }
        const refreshed = await catalog(session, { force: true })
        for (const step of steps) {
          if (contractHash(select(refreshed, step.route)) !== step.hash) {
            throw new Error('确认期间接口契约已变更，请刷新目录并重新发起操作')
          }
        }
        const results: SubmittedStep[] = []
        for (const step of steps) {
          try {
            if (!config.allowWrites()) throw new Error('该插件配置已禁用写入')
            assertBusinessOperation(step.request, session.identity)
            const response = await request(session, step.request)
            results.push({ step: step.name, ...response })
          } catch (error) {
            if ((error instanceof GatewayError && error.outcomeUnknown) || results.length) {
              return {
                outcome: error instanceof GatewayError && error.outcomeUnknown ? 'unknown' : 'partial',
                failedStep: step.name,
                message: error instanceof Error ? error.message : String(error),
                steps: results,
              }
            }
            throw error
          }
        }
        return { outcome: 'submitted', steps: results }
      },
    }
    return client
  }

  return [
    registeredTool('xiaoshi_monitor',
      'Read CPU, memory, accelerator, network, or workspace storage monitoring in the current Rune tenant. '
      + 'Returns the latest, average and peak measurements with units and optional trend points. '
      + 'Use this for resource utilization questions. Omit unknown scope IDs so the Host can ask the user.',
      monitoringParameters, [], async (args, exec) => {
        const session = sessionFor(ctx, exec)
        return readResourceMonitoring(args, {
          session, agent: exec.agent, resolveScope: scopeInput, collect: runtime(session, exec).collect, request,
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
      'Read or start a user-confirmed Rune business JSON operation from xiaoshi_catalog. Call with the known parameters; the Host fills selected scope and asks the user in a choice card for missing scope or required inputs. Instance lists use compact paginated summaries. Use resultFields to narrow unusually large reads. Use xiaoshi_workflow for dataset creation, app deployment, and batch submission.',
      inputProperties, [], async (args, exec) => {
        if (!args.operationId && (!args.method || !args.path)) throw new Error('请指定 operationId，或同时指定 method 和目录路径')
        const session = sessionFor(ctx, exec)
        const routes = await catalog(session)
        const entry = findRoute(routes, selectorOf(args))
        const client = runtime(session, exec)
        const binding: RouteBinding = { method: entry.method, path: entry.path }
        if (!isWrite(entry.method)) return client.read(binding, await client.input(binding, toInput(args)))
        if (!config.allowWrites()) throw new Error('该插件配置已禁用写入')
        if (entry.unsupported) throw new Error(entry.unsupported)
        const knownWorkflow = governedWorkflow(entry, args)
        if (knownWorkflow) throw new Error(`该写操作由业务流程接管，请调用 xiaoshi_workflow，id=${knownWorkflow}`)
        const input = await client.input(binding, toInput(args))
        const workflow = governedWorkflow(entry, input)
        if (workflow) throw new Error(`该写操作由业务流程接管，请调用 xiaoshi_workflow，id=${workflow}`)
        return client.submit([{ route: binding, input, name: `${entry.method} ${entry.path}` }],
          `确认 ${entry.method} ${entry.path}`)
      }),
    registeredTool('xiaoshi_workflow',
      'Start a guided Rune workflow. For an app, call start with id apps.instance.create and pass the requested chart name or reference (for example ubuntu or system/golang) in fields.application. Set fields.name only when the user named the instance. The workflow collects scope and required settings, shows an inline plan, and submits after the user approves. For status, use the returned reference after submission or a known existing resource. Also supports datasets and batch jobs.',
      {
        action: { type: 'string', enum: ['start', 'status'] },
        id: str('Workflow ID, such as moha.dataset.create, apps.instance.create, batch.job.submit.'),
        fields: jsonObject,
        reference: jsonObject,
      }, ['action'], async (args, exec) => {
        const session = sessionFor(ctx, exec)
        const client = runtime(session, exec)
        if (args.action === 'status') {
          return workflowStatus(client, { workflow: args.id, ...(isObject(args.reference) ? args.reference : {}) })
        }
        if (args.action !== 'start') throw new Error('无效流程动作')
        if (!config.allowWrites()) throw new Error('该插件配置已禁用写入')
        const fields = isObject(args.fields) ? args.fields : {}
        const tenant = session.identity.tenant?.id
        if (tenant === undefined) throw new Error('请先选择 Rune 业务租户')
        if (!isUnset(fields.tenant) && fields.tenant !== tenant) throw new Error('请先切换到目标业务租户')
        const organizations = [...new Set([tenant, session.identity.user?.name].filter(isBusinessTenant))]
        if (!isUnset(fields.organization)
          && (typeof fields.organization !== 'string' || !organizations.includes(fields.organization))) {
          throw new Error('请使用当前租户或个人的 Moha 组织')
        }
        return runWorkflow(client, { id: args.id, fields }, organizations)
      }),
  ]
}
