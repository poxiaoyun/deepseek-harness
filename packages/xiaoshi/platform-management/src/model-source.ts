/** Model repositories and workspace volumes used by inference Charts. */

import { dereference, isObject } from '@xiaoshiai/dsh-gateway'
import { bodyFields, type QuestionCard } from './questions.ts'
import { assertNoSecrets } from './results.ts'
import type { WorkflowRuntime } from './workflows.ts'

const sources = new Map([
  ['moha', 'Moha · 平台模型库'],
  ['modelscope', 'ModelScope'],
  ['huggingface', 'Hugging Face'],
  ['local', '本地存储卷（PVC）'],
  ['path', '模型 ID 或容器内绝对路径'],
])

interface ModelFields {
  group: string
  selector: string
  model: string
  choices: string[]
  file?: string
}

function modelFields(schema: Record<string, unknown>): ModelFields | undefined {
  const root = bodyFields(schema, schema).properties
  const model = bodyFields(schema, root.get('model')).properties
  const inference = bodyFields(schema, root.get('inference')).properties
  function isVolume(field: unknown): boolean {
    return isObject(field) && isObject(field['x-resource-enum']) && field['x-resource-enum'].resource === 'storagevolumes'
  }
  if (isVolume(model.get('existingClaim')) && model.has('path')) {
    return { group: 'model', selector: '', model: 'existingClaim', file: 'path', choices: ['path', 'local'] }
  }
  if (isVolume(inference.get('model')) && inference.has('file')) {
    return { group: 'inference', selector: '', model: 'model', file: 'file', choices: ['local'] }
  }

  // Some Charts define the model on the group, others only in the selected then branch.
  for (const [group, selector, field] of [
    ['registry', 'name', 'model'], ['model', 'modelSource', 'name'], ['model', 'source', 'name'],
  ] as const) {
    const node = dereference(schema, root.get(group))
    if (!isObject(node)) continue
    const properties = bodyFields(schema, node).properties
    const selection = dereference(schema, properties.get(selector))
    if (!isObject(selection) || !Array.isArray(selection.enum)) continue
    const conditional = new Set<string>()
    const branches: unknown[] = Array.isArray(node.allOf) ? node.allOf : []
    for (const branch of branches) {
      if (!isObject(branch) || !isObject(branch.if) || !isObject(branch.then)) continue
      const when = bodyFields(schema, branch.if).properties.get(selector)
      if (isObject(when) && typeof when.const === 'string' && bodyFields(schema, branch.then).properties.has(field)) {
        conditional.add(when.const)
      }
    }
    const declared: unknown[] = selection.enum
    const choices = ['moha', 'modelscope', 'huggingface', 'local'].filter(key =>
      declared.includes(key) && (properties.has(field) || conditional.has(key)))
    if (choices.length) return { group, selector, model: field, choices }
  }
}

const volumes = '/api/cloud/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/storagevolumes'

async function availableModels(runtime: WorkflowRuntime, scope: Record<string, unknown>, local: boolean): Promise<Map<string, boolean>> {
  const ids = new Map<string, boolean>()
  const size = 50
  for (let page = 1; page <= 100; page++) {
    const { data } = await runtime.read({ method: 'GET', path: local ? volumes : '/api/moha/models' },
      { ...(local && { pathParams: scope }), query: { page, size } })
    if (!isObject(data) || !(data.items === null || Array.isArray(data.items))) throw new Error('无法读取模型列表')
    const items: unknown[] = data.items ?? []
    for (const item of items) {
      if (!isObject(item) || typeof item.name !== 'string' || !item.name) continue
      if (local && (!isObject(item.labels) || item.labels['ai.xiaoshiai.cn/volume-type'] !== 'models')) continue
      const org = !local && typeof item.organization === 'string' && item.organization
      ids.set(org ? org + '/' + item.name : item.name, isObject(item.annotations) && (item.annotations.encryption === 'true' || item.annotations.encryption === true))
    }
    const count = typeof data.size === 'number' && data.size > 0 ? data.size : size
    if (!items.length || data.hasMore === false || (typeof data.total === 'number'
      ? page * count >= data.total : items.length < count && !data.hasMore)) return ids
  }
  throw new Error('模型列表分页不完整，请在 Rune Console 中选择模型')
}

function mentioned(source: string, text: string): boolean {
  if (source === 'local') return /本地|存储卷|pvc/i.test(text)
  if (source === 'moha') return /moha|平台模型库/i.test(text)
  if (source === 'modelscope') return /model\s*scope|魔搭/i.test(text)
  return source === 'huggingface' && /hugging\s*face|\bhf\b/i.test(text)
}

function alias(model: string): string {
  return model.slice(model.lastIndexOf('/') + 1)
}

function validPath(value: string): boolean {
  return !!value && !/[\r\n\0]/.test(value) && !value.split('/').includes('..')
}

function validHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password && !parsed.search && !parsed.hash
  } catch {
    return false
  }
}

function mohaAddressPolicy(schema: Record<string, unknown>, group: string, selector: string): { supported: boolean; required: boolean } {
  if (!selector) return { supported: false, required: false }
  const root = bodyFields(schema, schema).properties
  const node = dereference(schema, root.get(group))
  let supported = isObject(node) && bodyFields(schema, node).properties.has('mohaAddress')
  let required = isObject(node) && bodyFields(schema, node).required.has('mohaAddress')
  const groupBranches: unknown[] = isObject(node) && Array.isArray(node.allOf) ? node.allOf : []
  for (const branch of groupBranches) {
    if (!isObject(branch) || !isObject(branch.if) || !isObject(branch.then)) continue
    const when = bodyFields(schema, branch.if).properties.get(selector)
    if (!isObject(when) || when.const !== 'moha') continue
    const thenFields = bodyFields(schema, branch.then)
    if (thenFields.properties.has('mohaAddress')) supported = true
    if (thenFields.required.has('mohaAddress')) required = true
  }
  const rootBranches: unknown[] = Array.isArray(schema.allOf) ? schema.allOf : []
  for (const branch of rootBranches) {
    if (!isObject(branch) || !isObject(branch.if) || !isObject(branch.then)) continue
    const ifGroup = bodyFields(schema, branch.if).properties.get(group)
    const when = isObject(ifGroup) ? bodyFields(schema, ifGroup).properties.get(selector) : undefined
    if (!isObject(when) || when.const !== 'moha') continue
    const thenGroup = bodyFields(schema, branch.then).properties.get(group)
    if (!isObject(thenGroup)) continue
    const thenFields = bodyFields(schema, thenGroup)
    if (thenFields.properties.has('mohaAddress')) supported = true
    if (thenFields.required.has('mohaAddress')) required = true
  }
  return { supported, required }
}

/**
 * Resolve the source and model shared by all roles of an inference Chart.
 * @param runtime - scoped reads and user questions.
 * @param schema - published Chart schema.
 * @param scope - deployment workspace.
 * @param values - overrides to complete before collecting general Chart fields.
 * @param header - deployment and task identity.
 * @param editing - reopen the previous selection for revision.
 * @returns paths already handled, so generic input collection preserves other required fields.
 */
export async function collectModelSource(
  runtime: WorkflowRuntime, schema: Record<string, unknown>, scope: Record<string, unknown>,
  values: Record<string, unknown>, header: string, editing: boolean,
): Promise<Set<string>> {
  const fields = modelFields(schema)
  const handled = new Set<string>()
  if (!fields) return handled
  const { group, selector, model, choices, file } = fields
  const raw = values[group]
  const settings = isObject(raw) ? raw : {}
  assertNoSecrets(settings)
  const prompt = editing ? undefined : runtime.userRequest
  function supplied(key: string): string {
    const value = settings[key]
    return typeof value === 'string' && (prompt === undefined || prompt.includes(value.trim())) ? value.trim() : ''
  }
  async function ask(card: QuestionCard): Promise<string> {
    const answers = await runtime.collect([{ ...card, header }])
    return answers[card.id]?.trim() ?? ''
  }
  const previous = supplied(model)
  const current = selector ? settings[selector] : previous ? 'local' : supplied('path') ? 'path' : ''
  let source = typeof current === 'string' && choices.includes(current)
    && (!selector || prompt === undefined || mentioned(current, prompt)) ? current : ''
  if (choices.length === 1) source = choices[0] ?? ''
  else if (editing || !source) {
    const answer = await ask({
      id: 'values/' + group + '/' + (selector || 'source'), question: '选择模型来源',
      options: choices.map(key => ({ label: sources.get(key) ?? key })), form: { value: sources.get(source) ?? '' },
    })
    source = choices.find(key => sources.get(key) === answer) ?? ''
    if (!source) throw new Error('请选择模型来源')
  }
  if (selector) {
    handled.add(group + '/' + selector)
    if (source !== current) {
      delete settings.mohaAddress
      delete settings.endpoint
      delete settings.hfEndpoint
      delete settings.subPath
    }
    settings[selector] = source
  }
  handled.add(group + '/' + model)
  const local = source === 'local'
  const catalog = local || source === 'moha' ? await availableModels(runtime, scope, local) : undefined
  if (catalog?.size === 0) throw new Error(local ? '当前工作空间没有模型存储卷，请先准备模型卷或改用其他来源' : 'Moha 中没有可用模型，请更换来源')
  let selected = source === current || !current ? previous : ''
  if (source === 'path') {
    delete settings.existingClaim
  } else {
    if (editing || !selected || (catalog && !catalog.has(selected))) {
      const ids = catalog && [...catalog.keys()]
      selected = await ask({
        id: 'values/' + group + '/' + model,
        question: local ? '选择模型存储卷（PVC）' : ids ? '选择 Moha 模型' : (sources.get(source) ?? source) + ' 模型 ID',
        ...(ids ? { options: ids.map(label => ({ label })) } : { detail: '请填写组织或用户名和仓库名，例如 Qwen/Qwen2.5-7B-Instruct' }),
        form: {
          value: catalog && !catalog.has(selected) ? '' : selected,
          ...(ids && { table: { columns: [local ? '模型存储卷' : '模型仓库'], rows: ids.map(label => [label]) } }),
        },
      })
    }
    if (!selected || (catalog ? !catalog.has(selected) : !/^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(selected))) {
      throw new Error(local ? '请选择当前工作空间的模型存储卷' : '请选择有效模型或填写完整的模型 ID（组织/仓库）')
    }
    settings[model] = selected
  }
  let defaults: Record<string, unknown> | undefined
  const readDefaults = async (): Promise<Record<string, unknown>> => defaults ??= await runtime.readPlatformDefaults?.() ?? {}
  const mohaPolicy = mohaAddressPolicy(schema, group, selector)
  if (source === 'moha' && mohaPolicy.supported) {
    handled.add(group + '/mohaAddress')
    let address = source === current || !current ? supplied('mohaAddress') : ''
    if (!address) {
      const candidate = (await readDefaults()).mohaAddress
      if (typeof candidate === 'string' && validHttpUrl(candidate.trim())) {
        address = candidate.trim()
      }
    }
    if (mohaPolicy.required && !address) {
      address = await ask({
        id: 'values/' + group + '/mohaAddress',
        question: 'Moha 服务地址',
        detail: '请填写完整的 Moha 服务地址，例如 https://moha.example.com',
        form: { value: address },
      })
    }
    if (address) {
      if (!validHttpUrl(address)) throw new Error('请填写有效的 Moha 服务地址（http:// 或 https://）')
      settings.mohaAddress = address
    } else if (mohaPolicy.required) {
      throw new Error('请填写有效的 Moha 服务地址（http:// 或 https://）')
    } else {
      delete settings.mohaAddress
    }
  }
  if (file) {
    handled.add(group + '/' + file)
    const gguf = file === 'file'
    let path = editing && current !== source ? '' : supplied(file)
    if (editing || !path) {
      path = await ask({
        id: 'values/' + group + '/' + file,
        question: gguf ? '卷内 GGUF 模型文件名' : local ? '模型权重路径（存储卷挂载在 /models）' : '模型 ID 或容器内绝对路径',
        form: { value: path || (local && !gguf ? '/models' : '') },
      })
    }
    const valid = gguf ? /^[\w.-]+(?:\/[\w.-]+)*\.gguf$/i.test(path)
      : local ? /^\/models(?:\/|$)/.test(path) : /^(?:\/\S+|[\w-][\w.-]*\/[\w-][\w.-]*)$/.test(path)
    if (!valid || !validPath(path)) throw new Error('请检查模型文件路径或模型 ID')
    settings[file] = path
  }
  values[group] = settings
  const root = bodyFields(schema, schema).properties
  const encryptionFields = bodyFields(schema, root.get('encryption')).properties
  if (encryptionFields.has('modelEncrypted')) {
    const modelEncrypted = catalog?.get(selected) ?? false
    const encryption: Record<string, unknown> = isObject(values.encryption) ? { ...values.encryption, modelEncrypted } : { modelEncrypted }
    if (source === 'moha' && !mohaPolicy.supported) {
      const address = (await readDefaults()).mohaAddress
      if (typeof address === 'string' && validHttpUrl(address.trim())) encryption.mohaAddress = address.trim()
    } else delete encryption.mohaAddress
    if (modelEncrypted && encryptionFields.has('kmsAddress')) {
      const kms = (await readDefaults()).kmsAddress
      if (typeof kms !== 'string' || !validHttpUrl(kms.trim())) {
        throw new Error('该加密模型需要 KMS 服务地址，请先在 Rune Console 中检查平台配置')
      }
      encryption.kmsAddress = kms.trim()
      handled.add('encryption/kmsAddress')
    } else delete encryption.kmsAddress
    values.encryption = encryption
  }
  if (selected && bodyFields(schema, root.get('api')).properties.has('modelName')) {
    const api = isObject(values.api) ? values.api : {}
    if (typeof api.modelName !== 'string' || !api.modelName.trim() || (editing && api.modelName === alias(previous))
      || (prompt !== undefined && !prompt.includes(api.modelName))) {
      values.api = { ...api, modelName: alias(selected) }
    }
  }
  return handled
}
