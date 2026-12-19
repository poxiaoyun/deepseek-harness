/** Read all workspace flavor pages before auto-selecting or presenting one stable choice list. */
import { isObject } from '@xiaoshiai/dsh-gateway'
import type { WorkflowRuntime } from './workflows.ts'

const flavors = {
  method: 'GET',
  path: '/api/cloud/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/flavors',
}

interface Flavor {
  id: string
  name: string
  cells: string[]
}

function quantity(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

/**
 * Project one flavor into CPU, memory and accelerator display cells.
 * @param item - Gateway flavor.
 * @returns Display values in table order.
 */
export function resourceCells(item: Record<string, unknown>): string[] {
  const config = isObject(item.config) ? item.config : {}
  const resources = isObject(item.resources) ? item.resources : {}
  const limits = isObject(resources.limits) ? resources.limits : {}
  const requests = isObject(resources.requests) ? resources.requests : {}
  const cpu: string[] = []
  const memory: string[] = []
  const accelerators: string[] = []
  function visit(entries: unknown) {
    if (!Array.isArray(entries)) return
    for (const entry of entries) {
      if (!isObject(entry)) continue
      const kind = quantity(entry.type || entry.name).toLowerCase()
      const raw: unknown[] = Array.isArray(entry.dimensions) ? entry.dimensions : []
      const dimensions = raw.filter(isObject)
      const main = dimensions.find(d => ['count', 'quantity', 'bytes'].includes(String(d.name)) && quantity(d.value))
      const value = quantity(main?.value)
      if (kind === 'cpu' && value) cpu.push(value)
      if (kind === 'memory' && value) memory.push(value)
      if (['accelerator', 'gpu', 'npu', 'dcu', 'ppu'].includes(kind)) {
        const model = quantity(entry.model) || quantity(entry.name) || quantity(entry.type)
        const vram = quantity(dimensions.find(d => d.name === 'memory')?.value)
        const label = [model, value && '× ' + value, vram].filter(Boolean).join(' ')
        if (label) accelerators.push(label)
      }
      visit(entry.children)
    }
  }
  visit(config.resources)
  if (!accelerators.length) {
    for (const [key, value] of Object.entries({ ...requests, ...limits })) {
      if (/(?:^|\/)(?:gpu|npu|dcu|ppu|dcu-share-[\w-]+)$/i.test(key) && quantity(value)) accelerators.push(key + ' × ' + quantity(value))
    }
  }
  return [
    cpu.join(' + ') || quantity(limits.cpu ?? requests.cpu) || '—',
    memory.join(' + ') || quantity(limits.memory ?? requests.memory) || '—',
    accelerators.join(' · ') || '—',
  ]
}

/**
 * Read pages for one scope and Chart resource filter. Fail closed on an incomplete catalog.
 * @param runtime - authenticated workflow reads.
 * @param scope - tenant, cluster and workspace.
 * @param type - optional Chart flavor type filter.
 * @returns schedulable flavors in catalog order.
 */
export async function readFlavors(runtime: WorkflowRuntime, scope: Record<string, unknown>, type: string): Promise<Flavor[]> {
  const size = 50
  const seen = new Set<string>()
  const available: Flavor[] = []
  const cursors = new Set<string>()
  let cursor: string | undefined
  for (let page = 1; page <= 100; page++) {
    const paging = cursor ? { limit: size, continue: cursor } : { page, size }
    const { data } = await runtime.read(flavors, { pathParams: scope, query: { ...paging, ...(type && { type }) } })
    if (!isObject(data) || !(data.items === null || Array.isArray(data.items))) throw new Error('无法读取工作空间的规格列表')
    const items: unknown[] = data.items ?? []
    const before = seen.size
    for (const item of items) {
      if (!isObject(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue
      seen.add(item.id)
      if (item.enabled === false || (isObject(item.status) && item.status.schedulable === false)) continue
      const name = typeof item.name === 'string' && item.name ? item.name : item.id
      available.push({ id: item.id, name, cells: resourceCells(item) })
    }
    if (typeof data.continue === 'string' && data.continue) {
      if (cursors.has(data.continue)) break
      cursor = data.continue
      cursors.add(cursor)
      continue
    }
    if (cursor || data.limit) return available
    const pageSize = typeof data.size === 'number' && data.size > 0 ? data.size : size
    const more = Boolean(data.hasMore || data.next)
      || (data.total !== undefined ? Number(data.total) > seen.size : data.hasMore !== false && items.length >= pageSize)
    if (page > 1 && items.length && seen.size === before) break
    if (!more) return available
    if (seen.size === before) break
  }
  throw new Error('规格列表分页不完整，请刷新后重试')
}
