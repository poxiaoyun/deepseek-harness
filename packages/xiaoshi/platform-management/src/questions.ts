/** Question cards: the missing-value collector that fills one operation before it is prepared. */

import { randomUUID } from 'node:crypto'
import type { AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions'
import {
  dereference,
  isObject,
  isWrite,
  parametersOf,
  requestMediaType,
  secretField,
  type CatalogRoute,
  type OpenApiDocument,
} from '@xiaoshiai/dsh-gateway'
import { isUnset, list } from './values.ts'

/**
 * One question card the Host shows.
 *
 * `acceptCustom` is internal to the guided workflows: it is stripped before the
 * card reaches `ctx.userQuestions`, so a UI never has to interpret it.
 */
export interface QuestionCard extends AskUserQuestionItem {
  /** Whether an answer outside `options` is acceptable. */
  acceptCustom?: boolean | undefined
}

/** One batch of question cards, answered by id. */
export type Collect = (questions: QuestionCard[]) => Promise<Record<string, string | undefined>>

/** The caller-supplied values one operation is prepared from. */
export type CollectedInput = {
  /** Values for the path template placeholders. */
  pathParams?: Record<string, unknown> | undefined
  /** Query parameters. */
  query?: Record<string, unknown> | undefined
  /** JSON request body. */
  body?: unknown
  /** Request body content type. */
  mediaType?: string | undefined
  /** Resource ETag for an `If-Match` header. */
  ifMatch?: string | undefined
  /** Client-generated key for an `Idempotency-Key` header. */
  idempotencyKey?: string | undefined
  /** Top-level fields to keep from each record of a read result. */
  resultFields?: readonly string[] | undefined
}

/** How one operation collects its missing values. */
export interface CollectOptions {
  /** Resolve the target first, before a guided deployment builds its body. */
  readonly scopeOnly?: boolean
  /** Whether a write must carry a JSON body even when the schema declares none. */
  readonly requireBody?: boolean | undefined
  /** Extra body fields a guided workflow requires. */
  readonly workflowBodyFields?: Record<string, unknown> | undefined
  /** Whether an already-confirmed scope is reused instead of re-asked. */
  readonly preserveReference?: boolean | undefined
}

/** One question card plus the mutation that applies its answer. */
interface FieldCard {
  card: QuestionCard
  apply(text: string | undefined): void
}

/** The required fields, declared properties, and item schemas of one body schema. */
interface BodyFields {
  required: Set<string>
  properties: Map<string, unknown>
  items: unknown[]
}

/**
 * Collect the required names, properties, and item schemas one body schema declares.
 * @param document - document the references belong to.
 * @param root - the body schema, possibly a reference.
 * @returns the flattened declarations.
 */
export function bodyFields(document: OpenApiDocument, root: unknown): BodyFields {
  const required = new Set<string>()
  const properties = new Map<string, unknown>()
  const items: unknown[] = []
  const visited = new Set<object>()
  function visit(node: unknown): void {
    const schema = dereference(document, node)
    if (!isObject(schema) || visited.has(schema)) return
    visited.add(schema)
    for (const name of list(schema.required)) {
      if (typeof name === 'string') required.add(name)
    }
    if (isObject(schema.properties)) {
      for (const [name, property] of Object.entries(schema.properties)) properties.set(name, property)
    }
    if (schema.items !== undefined) items.push(schema.items)
    for (const branch of list(schema.allOf)) visit(branch)
    const alternatives = list(schema.anyOf ?? schema.oneOf).filter(branch => isObject(branch) && branch.type !== 'null')
    if (alternatives.length === 1) visit(alternatives[0])
  }
  visit(root)
  return { required, properties, items }
}

/** One field the collector may ask for. */
interface AddField {
  id: string
  name: string
  question: string
  target: Record<string, unknown>
  key?: string
  schema?: unknown
  description?: string | undefined
}

/**
 * Ask for every required value one operation still lacks, and fill it in place.
 * @param client - the question collector.
 * @param entry - indexed route.
 * @param args - caller-supplied values.
 * @param options - body requirements of the caller.
 * @returns the completed input; every value is copied, so the caller's object is untouched.
 * @throws When a required value stays missing, an option is invalid, or a credential would be asked for.
 */
export async function collectRequired(
  client: { collect: Collect },
  entry: CatalogRoute,
  args: CollectedInput,
  options: CollectOptions = {},
): Promise<CollectedInput> {
  const { requireBody = false, workflowBodyFields = {} } = options
  if (args.query !== undefined && !isObject(args.query)) throw new Error('query 必须是对象')
  const pathParams: Record<string, unknown> = { ...args.pathParams }
  const query: Record<string, unknown> = { ...args.query }
  const input: CollectedInput = { ...args, pathParams, query }
  const inputRecord: Record<string, unknown> = input
  const fields = new Map<string, FieldCard>()

  function add({ id, name, question, target, key = name, schema: rawSchema, description }: AddField): void {
    const resolved = dereference(entry.document, rawSchema)
    const schema = isObject(resolved) ? resolved : {}
    const alternatives = list(schema.anyOf ?? schema.oneOf)
    const types: unknown[] = [schema.type, ...alternatives.map((branch) => {
      const candidate = dereference(entry.document, branch)
      return isObject(candidate) ? candidate.type : undefined
    })].flat()
    const value = Object.hasOwn(target, key) ? target[key] : undefined
    const enumValues = list(schema.enum)
    const nullable = types.includes('null') || schema.nullable === true || enumValues.includes(null)
    const nonempty = id.startsWith('path-') || (typeof schema.minLength === 'number' && schema.minLength > 0)
    const missing = value === undefined || (value === null && !nullable) || (nonempty && isUnset(value))
    if (fields.has(id) || !missing) return
    if (secretField(key)) throw new Error('请在平台专用凭据界面提供所需凭据')
    const values = enumValues.filter(entry => ['string', 'number', 'boolean'].includes(typeof entry))
    const choices: Map<string, unknown> | undefined = values.length
      ? new Map(values.map(entry => [String(entry), entry]))
      : types.includes('boolean') ? new Map<string, unknown>([['true', true], ['false', false]]) : undefined
    if (choices?.size === 1) {
      Object.defineProperty(target, key, { value: [...choices.values()][0], enumerable: true, writable: true, configurable: true })
      return
    }
    const parseJson = schema.properties !== undefined || schema.additionalProperties !== undefined
      || types.some(type => ['integer', 'number', 'array', 'object'].includes(String(type)))
    const schemaDescription = typeof schema.description === 'string' ? schema.description : undefined
    if (parseJson && !choices && !types.some(type => type === 'integer' || type === 'number')) {
      throw new Error('这项配置需要复杂参数，请在 Rune Console 中完成配置')
    }
    const detail = description ?? schemaDescription
    fields.set(id, {
      card: {
        id,
        question,
        ...(detail === undefined ? {} : { detail }),
        ...(choices ? { options: [...choices.keys()].map(label => ({ label })) } : {}),
      },
      apply(text: string | undefined): void {
        if (typeof text !== 'string' || !text.trim()) throw new Error(`必填参数 ${name} 未填写，操作已停止`)
        if (choices && !choices.has(text)) throw new Error(`无效选项 ${name}`)
        const parsed: unknown = choices ? choices.get(text) : parseJson ? Number(text) : text
        if (parseJson && !choices && !Number.isFinite(parsed)) throw new Error('请输入有效的数字')
        if ((parsed === null && !nullable) || (nonempty && isUnset(parsed))) {
          throw new Error(`必填参数 ${name} 未填写，操作已停止`)
        }
        Object.defineProperty(target, key, { value: parsed, enumerable: true, writable: true, configurable: true })
      },
    })
  }

  const headers = new Map([['if-match', 'ifMatch'], ['idempotency-key', 'idempotencyKey']])
  const labels: Record<string, string> = { name: '名称', description: '描述', replicas: '副本数', instance: '实例', job: '任务' }
  for (const { name, in: location, required, schema, description } of parametersOf(entry)) {
    if (!required || name === undefined) continue
    const header = location === 'header' ? headers.get(name.toLowerCase()) : undefined
    const target = location === 'path' ? pathParams : location === 'query' ? query : header ? inputRecord : undefined
    if (target === undefined) continue
    if (header === 'idempotencyKey' && !inputRecord[header]) inputRecord[header] = randomUUID()
    if (header && !inputRecord[header]) throw new Error('缺少平台版本或请求标识，请重新获取资源后再试')
    add({ id: `${location}-${name}`, name, question: labels[name] ?? name, target, key: header ?? name, schema, description })
  }
  for (const match of entry.path.matchAll(/\{([^{}]+)\}/g)) {
    const name = match[1]
    if (name === undefined) continue
    add({ id: `path-${name}`, name, question: labels[name] ?? name, target: pathParams })
  }

  async function collectFields(): Promise<void> {
    if (!fields.size) return
    const answers = await client.collect([...fields.values()].map(field => field.card))
    for (const [id, field] of fields) field.apply(answers[id])
    fields.clear()
  }

  if (!isWrite(entry.method)) {
    await collectFields()
    return input
  }

  const definition = dereference(entry.document, entry.operation.requestBody)
  const definitionRecord = isObject(definition) ? definition : undefined
  const media = requestMediaType(definition, input.mediaType)
  const content = definitionRecord !== undefined && isObject(definitionRecord.content) ? definitionRecord.content : undefined
  const mediaEntry = content !== undefined && isObject(content[media]) ? content[media] : undefined
  const bodySchema = mediaEntry?.schema
  const workflowSchema = { properties: workflowBodyFields, required: Object.keys(workflowBodyFields) }
  const requiredSchema = bodySchema === undefined ? workflowSchema : { allOf: [bodySchema, workflowSchema] }

  function addBodyFields(schema: unknown, value: unknown, path: string[] = []): void {
    if (path.length > 16) throw new Error('配置层级过深，请在 Rune Console 中完成')
    const { required, properties, items } = bodyFields(entry.document, schema)
    if (Array.isArray(value)) {
      value.forEach((child, index) => {
        for (const item of items) addBodyFields(item, child, [...path, String(index)])
      })
    } else if (isObject(value)) {
      for (const key of required) {
        const child = dereference(entry.document, properties.get(key))
        if (!Object.hasOwn(value, key) && isObject(child) && child.type === 'object' && !secretField(key)
          && bodyFields(entry.document, child).required.size > 0) {
          Object.defineProperty(value, key, { value: {}, enumerable: true, writable: true, configurable: true })
          continue
        }
        const field = [...path, key]
        const id = field.map(part => part.replaceAll('~', '~0').replaceAll('/', '~1')).join('/')
        add({
          id: `body-${id}`,
          name: field.join('.'),
          question: labels[key] ?? field.join(' · '),
          target: value,
          key,
          schema: properties.get(key),
        })
      }
      for (const [key, child] of properties) {
        const existing = value[key]
        if (Object.hasOwn(value, key) && typeof existing === 'object' && existing !== null) {
          addBodyFields(child, existing, [...path, key])
        }
      }
    }
  }

  input.body = structuredClone(input.body)
  if ((input.body === undefined || (input.body === null && requireBody)) && (requireBody || definitionRecord?.required)) {
    if (bodyFields(entry.document, requiredSchema).required.size) input.body = {}
    else throw new Error('平台没有声明可填写的必填项，请在 Rune Console 中完成参数配置')
  }
  addBodyFields(requiredSchema, input.body)
  while (fields.size) {
    await collectFields()
    addBodyFields(requiredSchema, input.body)
  }
  return input
}
