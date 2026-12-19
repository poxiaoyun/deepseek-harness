/** Result bounding and the plan-review card text. */

import { isObject, redact, secretField, workspaceInstancesRoute, type PreparedRequest } from '@xiaoshiai/dsh-gateway'
import type { PlannedStep } from './workflows.ts'

/**
 * Refuse a value that carries a plaintext credential.
 * @param value - a request body, query, or nested value.
 * @throws When any property name looks like a credential, or the value is a platform secret object.
 */
export function assertNoSecrets(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) assertNoSecrets(item)
  } else if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (child !== undefined && secretField(key)) throw new Error('对话工具不接收明文凭据，请使用平台已有的 Secret 引用或专用凭据界面')
      assertNoSecrets(child)
    }
    if (value.kind === 'Secret' || value.kind === 'Config') throw new Error('请在平台凭据界面管理敏感对象')
  }
}

/**
 * Bound one recorded tool result.
 * @param value - the raw gateway response or workflow outcome.
 * @returns the redacted value, truncated with an explanation when it is too large to record.
 */
export function safeResult(value: unknown): unknown {
  const redacted = redact(value)
  if (redacted === undefined) return undefined
  const size = Buffer.byteLength(JSON.stringify(redacted))
  if (size <= 42_000) return redacted
  const result = isObject(redacted) ? redacted : undefined
  if (result && Array.isArray(result.steps) && isObject(result.report)) {
    const compact = { ...result, truncated: true, steps: result.steps.filter(isObject).map(({ step, status }) => ({ step, status })) }
    if (Buffer.byteLength(JSON.stringify(compact)) <= 42_000) return compact
  }
  const data = result !== undefined && isObject(result.data) ? result.data : undefined
  const items: unknown[] | undefined = data !== undefined && Array.isArray(data.items) ? data.items : undefined
  if (result !== undefined && data !== undefined && items !== undefined) {
    const { items: _items, continue: _cursor, ...page } = data
    const sample: unknown[] = []
    const pageBytes = Buffer.byteLength(JSON.stringify({ ...result, data: page }))
    let totalBytes = pageBytes
    for (const item of items) {
      totalBytes += 1 + Buffer.byteLength(JSON.stringify(item))
      if (totalBytes > 37_000) break
      sample.push(item)
    }
    if (pageBytes <= 37_000) {
      return {
        ...result,
        data: { ...page, items: sample },
        truncated: true,
        returnedItems: sample.length,
        pageItems: items.length,
        message: '当前页有记录未返回，请用 resultFields 缩小字段后重新查询同一页。',
      }
    }
  }
  if (result !== undefined) {
    const { data: _data, ...metadata } = result
    if (Object.keys(metadata).length && Buffer.byteLength(JSON.stringify(metadata)) <= 38_000) {
      return { ...metadata, truncated: true, message: '响应过大，请缩小查询范围或分页。' }
    }
  }
  return { truncated: true, message: '响应过大，请缩小查询范围或分页。' }
}

/** One planned step of a write plan shown in the confirmation card. */
export interface ApprovalStep extends PlannedStep {
  /** The exact request this step will send. */
  readonly request: PreparedRequest
}

const scopeLabels = new Map([['tenant', '租户'], ['cluster', '集群'], ['workspace', '工作空间']])
const deploymentLabels = new Map([
  ['id', '实例 ID'], ['name', '实例名称'], ['application', '应用版本'], ['description', '描述'], ['values', '应用配置'],
])

function inlineText(value: string): string {
  return value.replace(/[\r\n\t]/g, char => JSON.stringify(char).slice(1, -1))
    .replace(/[\\&<>`\[\]*_~|$]/g, '\\$&')
}

function appendField(lines: string[], label: string, value: unknown): void {
  if (value === undefined) return
  if (isObject(value) || Array.isArray(value)) {
    const entries: [string, unknown][] = Object.entries(value)
    if (entries.length > 0) {
      for (const [key, child] of entries) appendField(lines, `${label} / ${key}`, child)
      return
    }
  }
  const display = typeof value === 'string' && value !== '' ? value : JSON.stringify(value)
  lines.push(`- **${inlineText(label)}** · ${inlineText(display)}`)
}

function appendFlavor(lines: string[], label: string, flavor: unknown): void {
  if (isObject(flavor) && typeof flavor.name === 'string' && typeof flavor.id === 'string') {
    const { name, id, ...details } = flavor
    appendField(lines, label, name + '（' + id + '）')
    if (Object.keys(details).length) appendField(lines, label, details)
  } else appendField(lines, label, flavor)
}

const sourceLabels = new Map([
  ['moha', 'Moha · 平台模型库'],
  ['modelscope', 'ModelScope'],
  ['huggingface', 'Hugging Face'],
  ['local', '本地存储卷（PVC）'],
])
const roleFieldLabels = new Map([
  ['replicas', '副本数'],
  ['replicaCount', '节点数'],
  ['workloadKind', '工作负载类型'],
  ['tensorParallelSize', '张量并行度'],
  ['dataParallelSize', '数据并行度'],
  ['httpPort', '起始 HTTP 端口'],
  ['dpRpcPort', '数据并行 RPC 端口'],
  ['kvPort', '起始 KV 端口'],
  ['port', '服务端口'],
  ['prefillPolicy', 'Prefill 路由策略'],
  ['decodePolicy', 'Decode 路由策略'],
])

function appendSettings(lines: string[], values: Record<string, unknown>): void {
  const labels = new Map<string, string>([
    ['encryption/mohaAddress', 'Moha 服务地址'],
    ['scheduling/minMember', '最小协同调度节点数'],
    ['encryption/modelEncrypted', '加密模型'],
    ['encryption/kmsAddress', 'KMS 服务地址'],
    ['encryption/modelDir', '模型目录'],
    ['ascend/product', '昇腾硬件型号'],
    ['ascend/resourceName', 'NPU 资源名'],
    ['ascend/logicalDevicesPerResource', '单资源逻辑 NPU 数'],
    ['kvTransfer/connector', 'KV 传输连接器'],
    ['runtime/version', '运行时版本'],
    ['runtime/sharedMemory', '共享内存大小'],
    ['runtime/hostIPC', '使用宿主机 IPC'],
    ['runtime/startupProbeFailures', '启动探测次数上限'],
  ])
  const sourcePaths = new Set<string>()
  const { registry, model, inference } = values
  if (isObject(registry) && typeof registry.model === 'string') {
    labels.set('registry/name', '模型来源')
    sourcePaths.add('registry/name')
    labels.set('registry/model', registry.name === 'local' ? '模型存储卷（PVC）' : '模型 ID')
    labels.set('registry/mohaAddress', 'Moha 服务地址')
    labels.set('registry/endpoint', '镜像源地址')
    labels.set('registry/modelName', 'Xinference 模型名称')
    labels.set('registry/modelType', '任务类型')
  } else if (isObject(model) && (model.modelSource || model.source)) {
    labels.set('model/modelSource', '模型来源')
    labels.set('model/source', '模型来源')
    sourcePaths.add('model/modelSource')
    sourcePaths.add('model/source')
    labels.set('model/name', (model.modelSource ?? model.source) === 'local' ? '模型存储卷（PVC）' : '模型 ID')
    labels.set('model/mohaAddress', 'Moha 服务地址')
    labels.set('model/hfEndpoint', 'Hugging Face 镜像地址')
  } else if (isObject(model) && typeof model.path === 'string') {
    appendField(lines, '模型来源', model.existingClaim ? '本地存储卷（PVC）' : model.path.startsWith('/') ? '容器内路径' : '模型 ID')
    labels.set('model/existingClaim', '模型存储卷')
    labels.set('model/path', '模型 ID 或权重路径')
    labels.set('model/servedName', '对外模型名称')
  } else if (isObject(inference) && typeof inference.file === 'string' && typeof inference.model === 'string') {
    appendField(lines, '模型来源', '本地存储卷（PVC）')
    labels.set('inference/model', '模型存储卷')
    labels.set('inference/file', 'GGUF 模型文件')
  }
  if (labels.size) labels.set('api/modelName', '对外模型名称')
  const roles = new Map([['prefill', 'Prefill 预填充'], ['decode', 'Decode 解码'], ['router', 'Router 路由']])
  for (const [group, settings] of Object.entries(values)) {
    if (group === 'flavor') appendFlavor(lines, '资源规格', settings)
    else if (isObject(settings) && Object.keys(settings).length) {
      for (const [field, value] of Object.entries(settings)) {
        const role = roles.get(group)
        const path = group + '/' + field
        if (role && field === 'flavor') appendFlavor(lines, role + '规格', value)
        else if (role && roleFieldLabels.has(field)) appendField(lines, `${role} · ${roleFieldLabels.get(field)}`, value)
        else if (sourcePaths.has(path) && typeof value === 'string') appendField(lines, '模型来源', sourceLabels.get(value) ?? value)
        else appendField(lines, labels.get(path) ?? '应用配置 / ' + group + ' / ' + field, value)
      }
    } else appendField(lines, '应用配置 / ' + group, settings)
  }
}

function appendDeployment(lines: string[], body: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(body)) {
    if (key === 'values' && isObject(value)) appendSettings(lines, value)
    else appendField(lines, deploymentLabels.get(key) ?? key, value)
  }
}

/**
 * Render the plan-review detail of one write plan.
 * @param title - plan title.
 * @param steps - the planned steps.
 * @returns the markdown detail shown in the confirmation card.
 * @throws When the plan is too large to confirm in a conversation.
 */
export function approvalDetails(title: string, steps: readonly ApprovalStep[]): string {
  const lines = [`**${inlineText(title)}**`]
  if (steps.length > 1) {
    lines.push('', `共 ${steps.length} 项操作，按以下顺序执行。失败或结果不确定时停止，已完成的操作不会自动撤销。`)
  }
  steps.forEach(({ request, input, name, route, monitorAfter, mohaSession }, index) => {
    lines.push('', `**${index + 1}. ${inlineText(name)}**`, '')
    for (const [key, value] of Object.entries(input.pathParams ?? {})) {
      appendField(lines, scopeLabels.get(key) ?? key, value)
    }
    if (route.path === workspaceInstancesRoute && request.method === 'POST' && isObject(request.body)) {
      appendDeployment(lines, request.body)
      if (mohaSession) appendField(lines, 'Moha 鉴权', '批准后将当前 Rune 登录令牌写入实例配置，用于拉取模型')
      else if (isObject(request.body.values)) {
        const { registry, model } = request.body.values
        if ((isObject(registry) && registry.name === 'moha') || (isObject(model) && (model.modelSource ?? model.source) === 'moha')) {
          appendField(lines, 'Moha 鉴权', '不传递登录令牌，仅可拉取无需鉴权的模型')
        }
      }
    } else {
      if (request.path.endsWith(':stop')) lines.push('停止后，当前连接和正在运行的服务可能中断。')
      if (request.method === 'DELETE') lines.push('删除后资源可能无法恢复，请核对目标。')
      if (isObject(request.body) && request.body.visibility === 'public') lines.push('公开后，其他用户将能访问该资源。')
      if (!request.path.endsWith(':start') && !request.path.endsWith(':stop')) appendField(lines, '操作目标', request.path)
      appendField(lines, '操作参数', request.body)
    }
    if (monitorAfter) lines.push('实例运行后自动展示资源监控。')
    if (Object.keys(request.query).length) appendField(lines, '查询参数', request.query)
    if (request.headers['if-match']) appendField(lines, '资源版本', request.headers['if-match'])
  })
  const plan = lines.join('\n')
  if (Buffer.byteLength(plan) > 18_000) throw new Error('操作计划过大，无法在对话中完整确认')
  return plan
}
