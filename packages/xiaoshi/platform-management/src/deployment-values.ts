/** Project the important fields in values.schema.json onto the interactive deployment form. */

import { dereference, isObject, secretField } from '@xiaoshiai/dsh-gateway'
import { bodyFields, type QuestionCard } from './questions.ts'
import { collectModelSource } from './model-source.ts'
import { readFlavors } from './flavors.ts'
import { list } from './values.ts'
import type { WorkflowRuntime } from './workflows.ts'

interface FormField {
  card: QuestionCard
  apply(answer: string | undefined): void
}

function scalar(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}

function choicesOf(schema: Record<string, unknown>): Map<string, unknown> {
  const options = new Map<string, unknown>()
  const labels: unknown[] = Array.isArray(schema['x-enum']) ? schema['x-enum'] : []
  for (const option of labels) {
    if (!isObject(option) || !scalar(option.value)) continue
    const label = option.name ?? option.label
    if (typeof label === 'string') options.set(label, option.value)
  }
  if (options.size === 0 && Array.isArray(schema.enum)) {
    for (const value of schema.enum as unknown[]) {
      if (scalar(value)) options.set(String(value) || '留空', value)
    }
  }
  if (options.size === 0 && schema.type === 'boolean') {
    options.set('启用', true)
    options.set('关闭', false)
  }
  return options
}

function setValue(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

function applyConditionalFields(
  root: Record<string, unknown>,
  node: unknown,
  target: Record<string, unknown>,
  properties: Map<string, unknown>,
  required: Set<string>,
): void {
  const schema = dereference(root, node)
  if (!isObject(schema)) return
  for (const candidate of [schema, ...list(schema.allOf)]) {
    const branch = dereference(root, candidate)
    if (!isObject(branch) || !isObject(branch.if)) continue
    const condition = dereference(root, branch.if)
    if (!isObject(condition) || !isObject(condition.properties)
      || condition.anyOf !== undefined || condition.oneOf !== undefined
      || condition.allOf !== undefined || condition.not !== undefined) continue
    const checks = Object.entries(condition.properties)
    if (checks.length === 0) continue
    let matched: boolean | undefined = true
    for (const [key, rawRule] of checks) {
      const rule = dereference(root, rawRule)
      if (!isObject(rule) || !Object.hasOwn(rule, 'const')) {
        matched = undefined
        break
      }
      const declared = dereference(root, properties.get(key))
      const effective = Object.hasOwn(target, key) ? target[key] : (isObject(declared) ? declared.default : undefined)
      if (effective !== rule.const) matched = false
    }
    if (matched === undefined) continue
    const active = matched ? branch.then : branch.else
    if (active === undefined) continue
    const extra = bodyFields(root, active)
    for (const name of extra.required) required.add(name)
    for (const [name, prop] of extra.properties) {
      if (!properties.has(name)) properties.set(name, prop)
    }
  }
}

function parseAnswer(answer: string, schema: Record<string, unknown>, title: string): unknown {
  if (schema.type === 'integer' || schema.type === 'number') {
    const value = Number(answer)
    if (!Number.isFinite(value) || (schema.type === 'integer' && !Number.isSafeInteger(value))
      || (typeof schema.minimum === 'number' && value < schema.minimum)
      || (typeof schema.maximum === 'number' && value > schema.maximum)) throw new Error(`${title}的数值无效`)
    return value
  }
  if (schema.type === 'array' && isObject(schema.items) && schema.items.type === 'string') {
    return answer.split(/[\r\n,，]+/).map(value => value.trim()).filter(Boolean)
  }
  if ((typeof schema.minLength === 'number' && answer.length < schema.minLength)
    || (typeof schema.maxLength === 'number' && answer.length > schema.maxLength)) throw new Error(`${title}的长度无效`)
  return answer
}

/**
 * Fill Chart values using typed questions. Untouched optional settings use the Chart's defaults.
 * @param runtime - workspace reads and dialog renderer.
 * @param schema - published values schema and local reference root.
 * @param scope - selected deployment target.
 * @param supplied - values the user explicitly supplied.
 * @param identity - current deployment target and revision controls.
 * @returns the values override sent with the instance.
 */
export async function chartValues(
  runtime: WorkflowRuntime,
  schema: Record<string, unknown>,
  scope: Record<string, unknown>,
  supplied: unknown,
  identity: { name: string; reference: string; editing: boolean; update(value: string): void },
): Promise<Record<string, unknown>> {
  const values = isObject(supplied) ? structuredClone(supplied) : {}
  const fields: FormField[] = []
  const { editing } = identity
  if (editing) fields.push({
    card: { id: 'displayName', question: '实例名称', form: { value: identity.name } },
    apply(answer) {
      if (!answer?.trim()) throw new Error('请填写实例名称')
      identity.update(answer.trim())
    },
  })
  const task = runtime.task
  const prefix = task ? `任务 ${task.index}/${task.total}` : '部署配置'
  const header = `${prefix} · ${identity.name} · ${identity.reference.split('@')[0]}`
  const modelFields = await collectModelSource(runtime, schema, scope, values, header, editing)
  if (!modelFields.size && /(?:^|\/)(?:(?:vllm(?!-compressor)|sglang)[\w-]*|mindie|xinference|llamacpp):/i.test(identity.reference)) {
    throw new Error('该推理服务版本未提供可识别的模型来源配置，请在 Rune Console 中确认模型后部署')
  }
  const root = bodyFields(schema, schema).properties
  const disaggregated = modelFields.size > 0 && root.has('prefill') && root.has('decode')
  const flavorLists = new Map<string, ReturnType<typeof readFlavors>>()

  async function visit(
    raw: unknown, target: Record<string, unknown>, path: string[], ancestors: Set<unknown>, optionalGroup = false,
  ): Promise<void> {
    const node = dereference(schema, raw)
    if (ancestors.has(node)) throw new Error('应用配置包含递归字段，请在 Rune Console 中完成部署')
    const visitNext = new Set([...ancestors, node])
    const { properties, required } = bodyFields(schema, node)
    applyConditionalFields(schema, node, target, properties, required)
    for (const key of required) {
      if (!properties.has(key) && !Object.hasOwn(target, key)) {
        throw new Error(`应用配置缺少 ${key} 的字段定义，请在 Rune Console 中完成部署`)
      }
    }
    for (const [key, rawProperty] of properties) {
      if (path.length === 1 && modelFields.has([...path, key].join('/'))) continue
      const property = dereference(schema, rawProperty)
      if (!isObject(property)) continue
      const role = path.length === 1 && disaggregated ? path[0] : undefined
      const roleName = role === 'prefill' ? 'Prefill 预填充' : role === 'decode' ? 'Decode 解码' : role === 'router' ? 'Router 路由' : ''
      const mandatory = required.has(key) || (!!roleName && key === 'flavor' && role !== 'router')
      const suppliedValue = Object.hasOwn(target, key) ? target[key] : undefined
      const parts = [...path, key]
      const title = (roleName ? roleName + ' · ' : '') + (typeof property.title === 'string' ? property.title : parts.join(' · '))
      const id = 'values/' + parts.map(part => part.replaceAll('~', '~0').replaceAll('/', '~1')).join('/')
      const detail = typeof property.description === 'string' ? property.description : undefined
      if (suppliedValue !== undefined && (secretField(key) || property.format === 'password')) {
        throw new Error('敏感字段请在 Rune Console 中配置')
      }
      if (disaggregated && !path.length && key === 'scheduling' && suppliedValue === undefined && property['x-hidden'] === true) {
        const scheduling = bodyFields(schema, property)
        const minimum = scheduling.properties.get('minMember')
        if (scheduling.required.size === 1 && scheduling.required.has('minMember') && isObject(minimum)
          && typeof minimum.default === 'number' && Number.isSafeInteger(minimum.default) && minimum.default > 0) {
          setValue(target, key, { minMember: minimum.default })
          continue
        }
      }
      if (property['x-hidden'] === true || property.readOnly === true || secretField(key) || property.format === 'password') {
        if (mandatory && suppliedValue === undefined) throw new Error(`${title}需要在 Rune Console 中配置`)
        continue
      }
      if (property['x-collapse'] === true && !mandatory && suppliedValue === undefined) continue
      const resource = isObject(property['x-resource-enum']) ? property['x-resource-enum'] : {}
      let options = choicesOf(property)
      let cells: Map<string, string[]> | undefined
      let allowCustom = false
      if (resource.resource === 'flavors' && (mandatory || suppliedValue !== undefined || path.length === 0)) {
        const type = typeof resource.type === 'string' ? resource.type : ''
        let result = flavorLists.get(type)
        if (!result) {
          result = readFlavors(runtime, scope, type)
          flavorLists.set(type, result)
        }
        options = new Map()
        cells = new Map()
        for (const row of await result) {
          const label = row.name === row.id ? row.name : `${row.name}（${row.id}）`
          options.set(label, property.type === 'string' ? row.name : { id: row.id, name: row.name })
          cells.set(label, [label, ...row.cells])
        }
        const wanted = isObject(suppliedValue) ? suppliedValue.id ?? suppliedValue.name : suppliedValue
        const matches = [...options].filter(([label, value]) => label === wanted || value === wanted ||
          (isObject(value) && (value.id === wanted || value.name === wanted)))
        const unique = options.size === 1
        if (!editing && (matches.length === 1 || (wanted === undefined && mandatory && unique))) {
          setValue(target, key, matches[0]?.[1] ?? [...options.values()][0])
          continue
        }
        if (!editing && !mandatory && wanted === undefined) continue
        if (options.size === 0) {
          if (!mandatory && suppliedValue === undefined) continue
          throw new Error(`当前集群和工作空间没有可用的${title}`)
        }
      } else if (options.size === 0 && bodyFields(schema, property).properties.size > 0) {
        if (suppliedValue !== undefined && !isObject(suppliedValue)) continue
        const child = isObject(suppliedValue) ? suppliedValue : {}
        const previous = fields.length
        await visit(property, child, parts, visitNext, optionalGroup || (!mandatory && suppliedValue === undefined))
        if (mandatory || suppliedValue !== undefined || fields.length > previous || Object.keys(child).length > 0) {
          setValue(target, key, child)
        }
        continue
      } else {
        if (editing && suppliedValue !== undefined && !options.size && !scalar(suppliedValue)) continue
        if (suppliedValue !== undefined && !editing && (options.size === 0 || [...options.values()].includes(suppliedValue))) continue
        const keyChoice = Array.isArray(property['x-enum']) || resource.resource === 'images'
        if (!keyChoice && suppliedValue === undefined && (!mandatory || (optionalGroup && property.default !== undefined))) continue
        if (!editing && suppliedValue === undefined && scalar(property.default)
          && (!options.size || [...options.values()].includes(property.default))) {
          setValue(target, key, property.default)
          continue
        }
        if (!editing && mandatory && suppliedValue === undefined && options.size === 1) {
          setValue(target, key, [...options.values()][0])
          continue
        }
        if (resource.resource !== undefined && resource.resource !== 'images' && options.size === 0) {
          throw new Error(`${title}需要在 Rune Console 中选择平台资源`)
        }
        const supported = ['string', 'integer', 'number'].includes(String(property.type))
          || (property.type === 'array' && isObject(property.items) && property.items.type === 'string')
        if (options.size === 0 && !supported) {
          if (property.default !== undefined) {
            setValue(target, key, structuredClone(property.default))
            continue
          }
          throw new Error(`${title}需要在 Rune Console 中配置`)
        }
        if (options.size === 0 && scalar(property.default)) {
          options.set(`使用默认值（${property.default}）`, property.default)
          allowCustom = true
        }
      }
      const current = [...options].find(([, value]) => value === suppliedValue
        || (isObject(suppliedValue) && isObject(value) && suppliedValue.id !== undefined && suppliedValue.id === value.id))
      const optional = !mandatory && suppliedValue === undefined
      const skip = '沿用应用默认值'
      const ordered = [...options].sort(([, a], [, b]) => Number(b === property.default) - Number(a === property.default))
      if (optional && ordered.length > 0 && resource.resource === 'flavors') ordered.push([skip, undefined])
      fields.push({
        card: {
          id, question: title, acceptCustom: allowCustom,
          form: {
            value: current?.[0] ?? (scalar(suppliedValue) && (!options.size || allowCustom) ? String(suppliedValue) : ''),
            ...(cells && { table: {
              columns: ['规格名称', 'CPU', '内存', '加速卡'],
              rows: ordered.map(([label]) => cells.get(label) ?? [label, '—', '—', '—']),
            } }),
          },
          ...(detail === undefined ? {} : { detail }),
          ...(ordered.length === 0 ? {} : { options: ordered.map(([label]) => ({ label })) }),
        },
        apply(answer) {
          if (answer === undefined || answer.trim() === '') throw new Error(`请填写${title}`)
          if (optional && answer === skip && resource.resource === 'flavors') return
          if (options.has(answer)) {
            setValue(target, key, options.get(answer))
            return
          }
          if (options.size > 0 && !allowCustom) throw new Error(`请选择有效的${title}`)
          setValue(target, key, parseAnswer(answer.trim(), property, title))
        },
      })
    }
  }

  await visit(schema, values, [], new Set())
  if (fields.length > 0) {
    const answers = await runtime.collect(fields.map(({ card }) => ({ ...card, header })))
    for (const field of fields) field.apply(answers[field.card.id])
  }
  return values
}
