/** Project the important fields in values.schema.json onto the interactive deployment form. */

import { dereference, isObject, secretField } from '@xiaoshiai/dsh-gateway'
import { bodyFields, type QuestionCard } from './questions.ts'
import type { WorkflowRuntime } from './workflows.ts'

const flavors = {
  method: 'GET',
  path: '/api/cloud/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/flavors',
}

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
    if (isObject(option) && typeof option.name === 'string' && scalar(option.value)) options.set(option.name, option.value)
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

function flavorRows(data: unknown, stringValue: boolean): Map<string, unknown> {
  const items: unknown[] = isObject(data) && Array.isArray(data.items) ? data.items : []
  const options = new Map<string, unknown>()
  for (const item of items) {
    if (!isObject(item) || typeof item.id !== 'string' || item.id === '' || item.enabled === false
      || (isObject(item.status) && item.status.schedulable === false)) continue
    const name = typeof item.name === 'string' && item.name !== '' ? item.name : item.id
    const label = name === item.id ? name : `${name}（${item.id}）`
    options.set(label, stringValue ? name : { id: item.id, name })
  }
  return options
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
 * @param editing - expose previously resolved choices when revising a plan.
 * @param identity - editable display name on an existing plan.
 * @returns the values override sent with the instance.
 */
export async function chartValues(
  runtime: WorkflowRuntime,
  schema: Record<string, unknown>,
  scope: Record<string, unknown>,
  supplied: unknown,
  editing = false,
  identity?: { name: string; update(value: string): void },
): Promise<Record<string, unknown>> {
  const values = isObject(supplied) ? structuredClone(supplied) : {}
  const fields: FormField[] = []
  if (identity) fields.push({
    card: { id: 'displayName', question: '实例名称', form: { value: identity.name } },
    apply(answer) {
      if (!answer?.trim()) throw new Error('请填写实例名称')
      identity.update(answer.trim())
    },
  })
  const flavorLists = new Map<string, Promise<unknown>>()

  async function visit(
    raw: unknown, target: Record<string, unknown>, path: string[], ancestors: Set<unknown>, optionalGroup = false,
  ): Promise<void> {
    const node = dereference(schema, raw)
    if (ancestors.has(node)) throw new Error('应用配置包含递归字段，请在 Rune Console 中完成部署')
    const visitNext = new Set([...ancestors, node])
    const { properties, required } = bodyFields(schema, node)
    for (const key of required) {
      if (!properties.has(key) && !Object.hasOwn(target, key)) {
        throw new Error(`应用配置缺少 ${key} 的字段定义，请在 Rune Console 中完成部署`)
      }
    }
    for (const [key, rawProperty] of properties) {
      const property = dereference(schema, rawProperty)
      if (!isObject(property)) continue
      const mandatory = required.has(key)
      const suppliedValue = Object.hasOwn(target, key) ? target[key] : undefined
      const parts = [...path, key]
      const title = typeof property.title === 'string' ? property.title : parts.join(' · ')
      const id = 'values/' + parts.map(part => part.replaceAll('~', '~0').replaceAll('/', '~1')).join('/')
      const detail = typeof property.description === 'string' ? property.description : undefined
      if (suppliedValue !== undefined && (secretField(key) || property.format === 'password')) {
        throw new Error('敏感字段请在 Rune Console 中配置')
      }
      if (property['x-hidden'] === true || property.readOnly === true || secretField(key) || property.format === 'password') {
        if (mandatory && suppliedValue === undefined) throw new Error(`${title}需要在 Rune Console 中配置`)
        continue
      }
      if (property['x-collapse'] === true && !mandatory && suppliedValue === undefined) continue
      const resource = isObject(property['x-resource-enum']) ? property['x-resource-enum'] : {}
      let options = choicesOf(property)
      let allowCustom = false
      if (resource.resource === 'flavors' && (mandatory || suppliedValue !== undefined || path.length === 0)) {
        const type = typeof resource.type === 'string' ? resource.type : ''
        let result = flavorLists.get(type)
        if (result === undefined) {
          result = runtime.read(flavors, {
            pathParams: scope, query: { page: 1, size: 50, ...(type === '' ? {} : { type }) },
          }).then(response => response.data)
          flavorLists.set(type, result)
        }
        const page = await result
        options = flavorRows(page, property.type === 'string')
        const wanted = isObject(suppliedValue) ? suppliedValue.id ?? suppliedValue.name : suppliedValue
        const matches = [...options].filter(([label, value]) => label === wanted || value === wanted ||
          (isObject(value) && (value.id === wanted || value.name === wanted)))
        const unique = options.size === 1 && isObject(page) && Array.isArray(page.items) && page.items.length < 50
          && !page.continue && !page.hasMore && !page.next && (page.total === undefined || Number(page.total) === page.items.length)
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
          form: { value: current?.[0] ?? (scalar(suppliedValue) && (!options.size || allowCustom) ? String(suppliedValue) : '') },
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
    const answers = await runtime.collect(fields.map(field => field.card))
    for (const field of fields) field.apply(answers[field.card.id])
  }
  return values
}
