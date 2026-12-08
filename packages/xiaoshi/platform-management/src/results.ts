/** Result bounding and the plan-review card text. */

import { isObject, redact, secretField, type PreparedRequest } from '@xiaoshiai/dsh-gateway'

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
  const size = Buffer.byteLength(JSON.stringify(redacted) ?? '')
  if (size <= 42_000) return redacted
  const result = isObject(redacted) ? redacted : undefined
  const data = result !== undefined && isObject(result.data) ? result.data : undefined
  const items: unknown[] | undefined = data !== undefined && Array.isArray(data.items) ? data.items : undefined
  if (result !== undefined && data !== undefined && items !== undefined) {
    const { items: _items, continue: _cursor, ...page } = data
    const sample: unknown[] = []
    const pageBytes = Buffer.byteLength(JSON.stringify(page) ?? '')
    let totalBytes = pageBytes
    for (const item of items) {
      totalBytes += 1 + Buffer.byteLength(JSON.stringify(item) ?? '')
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
    if (Object.keys(metadata).length && Buffer.byteLength(JSON.stringify(metadata) ?? '') <= 38_000) {
      return { ...metadata, truncated: true, message: '响应过大，请缩小查询范围或分页。' }
    }
  }
  return { truncated: true, message: '响应过大，请缩小查询范围或分页。' }
}

/** One planned step of a write plan shown in the confirmation card. */
export interface ApprovalStep {
  /** Step name shown to the user. */
  readonly name: string
  /** The exact request this step will send. */
  readonly request: PreparedRequest
}

/**
 * Render the plan-review detail of one write plan.
 * @param title - plan title.
 * @param steps - the planned steps.
 * @returns the markdown detail shown in the confirmation card.
 * @throws When the plan is too large to confirm in a conversation.
 */
export function approvalDetails(title: string, steps: readonly ApprovalStep[]): string {
  const plan = steps.map(({ request, name }) => ({
    step: name,
    method: request.method,
    target: request.path,
    query: request.query,
    headers: request.headers,
    body: request.body,
    ...(request.body !== undefined ? { mediaType: request.mediaType } : {}),
  }))
  const json = JSON.stringify(plan, null, 2)
  if (Buffer.byteLength(json) > 18_000) throw new Error('操作计划过大，无法在对话中完整确认')
  const fence = '`'.repeat(Math.max(3, 1 + Math.max(0, ...(json.match(/`+/g) ?? []).map(value => value.length))))
  const heading = title.replace(/[\r\n]/g, ' ').replace(/[<>`[\]*_]/g, '\\$&')
  return `${heading}\n\n${fence}json\n${json}\n${fence}`
}
