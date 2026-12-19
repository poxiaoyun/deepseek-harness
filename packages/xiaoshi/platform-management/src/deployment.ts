/** Resolve a Console application and collect its Chart values before planning an instance create. */

import { createHash, randomUUID } from 'node:crypto'
import { GatewayError, isBusinessTenant, isObject } from '@xiaoshiai/dsh-gateway'
import { pinyin } from 'pinyin-pro'
import { planMohaSession } from './moha-session.ts'
import { chartValues } from './deployment-values.ts'
import type { RouteBinding, WorkflowRuntime } from './workflows.ts'

/** One internal read of the Apps deployment catalog. */
export interface DeploymentChartRead {
  readonly owner?: string | undefined
  readonly application?: string | undefined
  readonly version?: string | undefined
  readonly search?: string | undefined
}

interface Chart {
  owner: string
  id: string
  name: string
  latest?: string | undefined
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

function instanceIdFor(name: string): string {
  const slug = name.replace(/[\u4e00-\u9fa5]+/g, word => pinyin(word, { toneType: 'none' }))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .slice(0, 63)
    .replace(/-+$/, '')
  return slug || `app-${createHash('sha256').update(name).digest('hex').slice(0, 12)}`
}

function rows(data: unknown): Record<string, unknown>[] {
  const items: unknown[] = isObject(data) && Array.isArray(data.items) ? data.items : []
  return items.filter(isObject)
}

/** Ask for a value drawn from the supplied catalog rows. */
async function choose<T>(runtime: WorkflowRuntime, id: string, question: string, options: Map<string, T>): Promise<T> {
  const answers = await runtime.collect([{ id, question, options: [...options.keys()].map(label => ({ label })) }])
  const value = options.get(answers[id] ?? '')
  if (value === undefined) throw new Error(`请选择有效的${question}选项`)
  return value
}

function completePage(data: unknown, limit: number): boolean {
  if (!isObject(data) || data.continue || data.next || data.hasMore) return false
  const count = rows(data).length
  return data.total === undefined ? count < limit : Number(data.total) === count
}

async function findChart(runtime: WorkflowRuntime, tenant: string, hint: string | undefined): Promise<Chart> {
  const qualified = /^([^/]+)\/([^/:@]+)/.exec(hint ?? '')
  const preferredOwner = qualified?.[1]
  let search = qualified?.[2] ?? hint
  const prompt = runtime.task ? '' : runtime.userRequest ?? ''
  if (!hint?.includes(':') && /pd\s*分离|prefill.{0,12}decode|预填充.{0,12}解码/i.test(prompt)
    && !/(?:不要|无需|不使用|非)\s*pd/i.test(prompt) && (!search || /^(sglang|vllm|vllm-ascend|pd分离|pd)$/i.test(search))) {
    if (/sglang/i.test(prompt) && !/vllm/i.test(prompt)) search = 'sglang-pd'
    else if (/vllm/i.test(prompt) && !/sglang/i.test(prompt)) search = 'vllm-ascend-pd'
    else search = 'pd'
  }
  let retriedPd = false
  while (true) {
    const sources = [...new Set([tenant, 'system', undefined])]
    const catalogs = await Promise.all(sources.map(async (owner) => {
      try {
        const { data } = await runtime.readDeploymentChart({ owner, search })
        return { owner, items: rows(data), complete: completePage(data, 20) }
      } catch (error) {
        if (error instanceof GatewayError && [403, 404].includes(error.status ?? 0)) return { owner, items: [] }
        throw error
      }
    }))
    const charts = new Map<string, Chart>()
    for (const { owner, items } of catalogs) {
      for (const row of items) {
        const chartOwner = row.tenant ?? owner
        const labels = isObject(row.labels) ? row.labels : {}
        if (!isBusinessTenant(chartOwner) || !isBusinessTenant(row.id)
          || labels['app.xiaoshiai.cn/domain'] === 'system') continue
        const latest = isObject(row.latestVersion) ? row.latestVersion : {}
        const key = `${chartOwner}/${row.id}`
        charts.set(key, {
          owner: chartOwner, id: row.id,
          name: text(latest.displayName) ?? text(row.name) ?? row.id, latest: text(latest.version),
        })
      }
    }
    if (charts.size === 0 && !retriedPd && search !== undefined && search.toLowerCase() !== 'pd' && /pd|预填充.*解码/i.test(search)) {
      retriedPd = true
      search = 'pd'
      continue
    }
    if (charts.size > 0) {
      const ordered = [...charts.values()].sort((a, b) => {
        const rank = (chart: Chart): number => Number(chart.id === search) + Number(chart.owner === preferredOwner)
        return rank(b) - rank(a)
      })
      const exact = ordered.filter(chart => (chart.id === search || chart.name === search)
        && (preferredOwner === undefined || preferredOwner === chart.owner))
      if (exact.length === 1 && exact[0] && catalogs.every(page => page.complete !== false)) return exact[0]
      const options = new Map<string, Chart | 'search'>(ordered.map(chart => [
        `${chart.name}（${chart.owner}/${chart.id}）${chart.latest ? ' · ' + chart.latest : ''}`, chart,
      ]))
      options.set('按名称重新搜索', 'search')
      const selected = await choose(runtime, 'chart', '选择要部署的应用', options)
      if (selected !== 'search') return selected
    }
    const answer = await runtime.collect([{
      id: 'chart-search',
      question: charts.size === 0 ? '没有找到匹配的应用，输入应用名称重新搜索' : '输入要搜索的应用名称',
    }])
    search = text(answer['chart-search'])
    if (search === undefined) throw new Error('请输入要搜索的应用名称')
  }
}

async function readVersion(
  runtime: WorkflowRuntime,
  chart: Chart,
  requested: string | undefined,
  hint: string | undefined,
  editing: boolean,
): Promise<{ reference: string; schema: Record<string, unknown> }> {
  const base = { owner: chart.owner, application: chart.id }
  const qualifiedPrefix = `${chart.owner}/${chart.id}:`
  const hintedVersion = hint?.startsWith(qualifiedPrefix) === true ? hint.slice(qualifiedPrefix.length).split('@')[0] : undefined
  const preferredVersion = requested ?? hintedVersion
  // Console lists the visible versions first and reads the full artifact only for the selected version.
  const { data } = await runtime.readDeploymentChart(base)
  const listed = rows(data)
  const options = new Map<string, string>()
  for (const item of listed) {
    if (typeof item.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9.+_-]*$/.test(item.id)) continue
    options.set(item.deprecated === true ? `${item.id}（已弃用）` : item.id, item.id)
  }
  const preferred = [...options].find(([, version]) => version === (preferredVersion ?? chart.latest))
  if (options.size === 0) throw new Error('所选应用没有可部署的版本')
  if (preferred !== undefined) options.delete(preferred[0])
  const ordered = preferred === undefined ? options : new Map([preferred, ...options])
  const recommended = preferred?.[1] ?? (preferredVersion === undefined && options.size === 1 && completePage(data, 25)
    ? [...options.values()][0] : undefined)
  const version = !(editing && ordered.size > 1) && recommended && listed.some(item => item.id === recommended && item.deprecated !== true)
    ? recommended : await choose(runtime, 'chart-version', '选择应用版本', ordered)
  const selected = await chartVersion(runtime, base, version)
  if (hint?.startsWith(`${qualifiedPrefix}${version}@`) === true && selected.reference !== hint) {
    throw new Error('所选应用版本的内容已变化，请重新选择部署版本')
  }
  return selected
}

async function chartVersion(runtime: WorkflowRuntime, base: { owner: string; application: string }, version: string) {
  const { data } = await runtime.readDeploymentChart({ ...base, version })
  const canonical = `${base.owner}/${base.application}:${version}`
  if (!isObject(data) || typeof data.reference !== 'string' || data.reference.split('@')[0] !== canonical
    || (data.reference !== canonical && !/^sha256:[a-f0-9]{64}$/.test(data.reference.slice(canonical.length + 1)))) {
    throw new Error('应用版本缺少有效的部署引用，请重新选择版本')
  }
  let schema: unknown = {}
  if (typeof data.schema === 'string' && data.schema !== '') {
    try {
      schema = JSON.parse(Buffer.from(data.schema, 'base64').toString('utf8'))
    } catch {
      throw new Error('所选应用版本的配置 Schema 无法读取')
    }
  }
  if (!isObject(schema)) throw new Error('所选应用版本的配置 Schema 无法读取')
  return { reference: data.reference, schema }
}

/**
 * Use the Console catalog, version, and Chart schema to build a workspace instance.
 * @param runtime - signed-in reads and question cards for this operation.
 * @param input - user-provided scope, chart hint, and known settings.
 * @param create - bound workspace instance creation route.
 * @param editing - reopen the previous plan with the same target and instance ID.
 * @returns the plan and the reference used to query deployment status.
 */
export async function planDeployment(runtime: WorkflowRuntime, input: Record<string, unknown>, create: RouteBinding, editing = false) {
  const requestedScope = { tenant: input.tenant, cluster: input.cluster, workspace: input.workspace }
  const operation = await runtime.input(create, {
    pathParams: requestedScope,
    ...(isObject(input.query) ? { query: input.query } : {}),
  }, { scopeOnly: true })
  const { pathParams } = operation
  if (typeof pathParams?.tenant !== 'string') throw new Error('请先选择 Rune 业务租户')
  const known = isObject(input.body) ? input.body : {}
  const hint = text(input.application ?? known.application)
  const chart = await findChart(runtime, pathParams.tenant, hint)
  const { reference, schema } = await readVersion(runtime, chart, text(input.version), hint, editing)
  const suppliedId = text(input.instanceId) ?? text(known.id)
  const suppliedName = text(input.name) ?? text(known.name)
  let name = suppliedName ?? suppliedId ?? chart.name
  const slug = instanceIdFor(name)
  const id = suppliedId ?? (suppliedName === undefined
    ? `${slug.slice(0, 54).replace(/-+$/, '')}-${randomUUID().slice(0, 8)}`
    : slug)
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(id)) throw new Error('实例 ID 格式无效')
  const description = text(input.description ?? known.description)
  const values = await chartValues(runtime, schema, pathParams, input.values ?? known.values, {
    name, reference, editing, update(value) { name = value },
  })
  const moha = (isObject(values.registry) && values.registry.name === 'moha')
    || (isObject(values.model) && values.model.modelSource === 'moha')
  const published = moha ? (await runtime.readPlatformDefaults?.())?.mohaAddress : undefined
  const mohaSession = planMohaSession(reference, schema, values, published)
  const body = { ...known, id, name, ...(description === undefined ? {} : { description }), application: reference, values }
  return {
    title: `部署计划 · ${name}`,
    steps: [{ route: create, input: { ...operation, body }, name: '创建应用实例', mohaSession }],
    reference: { ...pathParams, name: id, instanceId: id },
  }
}
