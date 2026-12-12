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

function appendDeployment(lines: string[], body: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(body)) {
    if (key !== 'values' || !isObject(value) || !Object.hasOwn(value, 'flavor')) {
      appendField(lines, deploymentLabels.get(key) ?? key, value)
      continue
    }
    const { flavor, ...settings } = value
    if (isObject(flavor) && typeof flavor.name === 'string' && typeof flavor.id === 'string') {
      const { name, id, ...details } = flavor
      appendField(lines, '资源规格', `${name}（${id}）`)
      if (Object.keys(details).length) appendField(lines, '资源规格', details)
    } else {
      appendField(lines, '资源规格', flavor)
    }
    if (Object.keys(settings).length) appendField(lines, '应用配置', settings)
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
  steps.forEach(({ request, input, name, route, monitorAfter }, index) => {
    lines.push('', `**${index + 1}. ${inlineText(name)}**`, '')
    for (const [key, value] of Object.entries(input.pathParams ?? {})) {
      appendField(lines, scopeLabels.get(key) ?? key, value)
    }
    if (route.path === workspaceInstancesRoute && request.method === 'POST' && isObject(request.body)) {
      appendDeployment(lines, request.body)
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
