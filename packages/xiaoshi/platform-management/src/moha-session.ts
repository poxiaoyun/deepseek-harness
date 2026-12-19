/** Bind a signed-in Moha download to a reviewed system Chart without storing its credential. */

import { dereference, isObject, type PreparedRequest } from '@xiaoshiai/dsh-gateway'
import { bodyFields } from './questions.ts'

/** Non-secret approval metadata. Only the deployment planner can add this to a step. */
export interface MohaSession {
  readonly group: 'registry' | 'model'
  readonly field: 'token' | 'modelAccessToken'
  readonly reference: string
  readonly address: string
}

function addressOf(reference: string, values: Record<string, unknown>, group: Record<string, unknown>): unknown {
  if (reference.startsWith('system/vllm-enx:')) return isObject(values.encryption) ? values.encryption.mohaAddress : undefined
  return group.mohaAddress
}

/**
 * Match the Console's mohaToken extension on the active model source only.
 * @param reference - exact published application version.
 * @param schema - schema read from that version by the Host.
 * @param values - reviewed overrides, without credentials.
 * @param published - public IAM configuration for the active platform.
 * @returns a session binding if the platform owns both the Chart and the download endpoint.
 */
export function planMohaSession(
  reference: string, schema: Record<string, unknown>, values: Record<string, unknown>, published: unknown,
): MohaSession | undefined {
  const supported = /^system\/(?:vllm(?:-omni(?:-ascend)?|-enx|-dcu|-iluvatar)?|sglang(?:-ascend|-dcu|-iluvatar|-pd)?|xinference):/
  if (!supported.test(reference)) return
  const pd = reference.startsWith('system/sglang-pd:')
  const group = pd ? 'model' : 'registry'
  const selector = pd ? 'modelSource' : 'name'
  const field = pd ? 'modelAccessToken' : 'token'
  const source = values[group]
  if (!isObject(source) || source[selector] !== 'moha' || !source[pd ? 'name' : 'model']) return
  const node = dereference(schema, bodyFields(schema, schema).properties.get(group))
  if (!isObject(node) || !Array.isArray(node.allOf)) return
  const declared = (node.allOf as unknown[]).some((branch) => {
    if (!isObject(branch) || !isObject(branch.if) || !isObject(branch.then)) return false
    const when = bodyFields(schema, branch.if).properties.get(selector)
    const secret = bodyFields(schema, branch.then).properties.get(field)
    return isObject(when) && when.const === 'moha' && isObject(secret) && secret.format === 'password'
      && secret.writeOnly === true && secret['x-platform-default'] === 'mohaToken'
  })
  if (!declared || typeof published !== 'string' || !published.trim()) return
  const address = published.trim()
  if (addressOf(reference, values, source) !== address || !URL.canParse(address)) return
  const url = new URL(address)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return
  if (values.imageSettings || values.image || values.modelTool || source.endpoint || source.hfEndpoint) return
  return { group, field, reference, address }
}

/**
 * Copy the request just before transport. Never attach the token to the plan or receipt.
 * @param request - approved instance create request.
 * @param binding - Host-derived destination.
 * @param token - current IAM session token.
 * @returns a short-lived wire request.
 */
export function withMohaSession(request: PreparedRequest, binding: MohaSession, token: string): PreparedRequest {
  const { group, field, reference, address } = binding
  const body = request.body
  if (!token || request.method !== 'POST' || !isObject(body) || body.application !== reference || !isObject(body.values)) {
    throw new Error('Moha 部署计划已失效，请重新确认')
  }
  const values = body.values
  const source = values[group]
  if (!isObject(source) || source[group === 'registry' ? 'name' : 'modelSource'] !== 'moha'
    || addressOf(reference, values, source) !== address || Object.hasOwn(source, field)) throw new Error('模型来源已变化，请重新确认')
  return { ...request, body: { ...body, values: { ...values, [group]: { ...source, [field]: token } } } }
}
