/** Durable receipts contain target identifiers, never request bodies, credentials or executable plans. */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import {
  assertBusinessOperation, GatewayError, isBusinessTenant, isObject, segment,
  type GatewayCall, type PreparedRequest,
} from '@xiaoshiai/dsh-gateway'
import { isBusinessReport, type BusinessReport, type BusinessRow } from './business-report.ts'
import type { PlatformSession } from './session.ts'

type Receipt = BusinessReport & {
  taskId: string
  targets: (string | null)[]
  stopping: boolean[]
  revision: string
  deadline: number
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function reportIdentity(session: PlatformSession, url: string) {
  return { tenant: session.identity.tenant?.id ?? '', owner: session.identity.user.name, origin: new URL(url).origin }
}

function targetOf(operation: PreparedRequest, returned?: unknown): string | null {
  const path = operation.path
  if (operation.method === 'POST' && /\/(instances|jobs|datasets)$/.test(path)) {
    const body = isObject(operation.body) ? operation.body : {}
    const id = path.endsWith('/datasets') ? body.name : isObject(returned) && returned.id !== undefined ? returned.id : body.id
    return isBusinessTenant(id) ? path + '/' + segment(id) : null
  }
  if (/\/instances\/[^/]+:(start|stop|retry)$/.test(path)) return path.replace(/:[^:]+$/, '')
  if (path.endsWith('/mirror:sync')) return path.slice(0, -5)
  if (path.endsWith('/scale')) return path
  if (path.endsWith('/alertrules') && isObject(operation.body) && isBusinessTenant(operation.body.name)) {
    return path + '/' + segment(operation.body.name)
  }
  if (operation.method === 'PUT' && /\/alertrules\/[^/]+$/.test(path)) return path
  if (/\/jobs\/[^/]+:(resume|cancel)$/.test(path)) return path.replace(/:[^:]+$/, '')
  return null
}

function withoutTargets(receipt: Receipt): BusinessReport {
  const { targets: _targets, stopping: _stopping, deadline: _deadline, revision: _revision, ...report } = receipt
  return report
}

/** One profile, IAM identity and tenant own each receipt directory. Observation can only issue business GETs. */
export function taskStore(ctx: Context, session: PlatformSession, url: string, request: GatewayCall) {
  const identity = reportIdentity(session, url)
  const profile = ctx.get('profileContext') as { dir?: string } | undefined
  const dir = profile?.dir && join(profile.dir, 'rune-tasks', hash(identity))
  function path(id: string) {
    if (!dir || !/^[a-f0-9]{64}$/.test(id)) throw new Error('无法读取当前账号的任务记录')
    return join(dir, id + '.json')
  }
  async function save(receipt: Receipt, first = false) {
    const file = path(receipt.taskId)
    const temp = first ? file : file + '.' + randomUUID()
    await writeFile(temp, JSON.stringify(receipt), { flag: 'wx', mode: 0o600 })
    if (!first) await rename(temp, file)
  }
  async function observe(receipt: Receipt): Promise<BusinessReport> {
    const report = withoutTargets(receipt)
    report.at = Date.now()
    report.tracking = false
    report.rows = await Promise.all(receipt.rows.map(async (row, index): Promise<BusinessRow> => {
      const target = receipt.targets[index]
      if (!target || !['submitted', 'unknown'].includes(row.state)) return row
      const match = /^\/api\/apps\/tenants\/[^/]+\/clusters\/([^/]+)\/workspaces\/([^/]+)\/instances\/([^/]+)$/.exec(target)
      if (match && receipt.rows.length === 1 && match[1] && match[2] && match[3]) {
        report.scope = { cluster: decodeURIComponent(match[1]), workspace: decodeURIComponent(match[2]) }
        row = { ...row, instance: decodeURIComponent(match[3]) }
      }
      const op = { method: 'GET', path: target }
      assertBusinessOperation(op, session.identity)
      let phase = 'unavailable'
      try {
        const { data } = await request(session, op)
        const status = isObject(data) && isObject(data.status) ? data.status : data
        phase = isObject(status) && typeof status.phase === 'string' ? status.phase.slice(0, 64) : 'observed'
        if (target.endsWith('/mirror') && isObject(data) && data.syncGeneration !== data.observedSyncGeneration) phase = 'pending'
      } catch (error) {
        session.signal.throwIfAborted()
        if (error instanceof GatewayError && error.status === 404) phase = 'not_found'
        if (error instanceof GatewayError && [401, 403, 429].includes(error.status ?? 0)) return { ...row, phase }
      }
      const done = receipt.stopping[index] ? /^(stopped|failed)$/i : /^(running|ready|succeeded|completed|failed|cancelled|observed)$/i
      if (!done.test(phase)) report.tracking = true
      return { ...row, phase }
    }))
    session.signal.throwIfAborted()
    return report
  }
  return {
    async recent() {
      if (!dir) return []
      const files = await readdir(dir).catch(() => [] as string[])
      const receipts = []
      for (const file of files.filter(item => /^[a-f0-9]{64}\.json$/.test(item))) {
        const record = await readFile(join(dir, file), 'utf8').then((data): unknown => JSON.parse(data)).catch(() => undefined)
        if (isBusinessReport(record) && record.kind === 'task' && record.taskId === file.slice(0, -5)
          && record.tenant === identity.tenant && record.owner === identity.owner
          && record.origin === identity.origin) {
          receipts.push({ taskId: record.taskId, title: record.title, at: record.at, states: record.rows.map(row => row.state) })
        }
      }
      return receipts.sort((a, b) => b.at - a.at).slice(0, 10)
    },
    async refresh(id: string) {
      const record: unknown = JSON.parse(await readFile(path(id), 'utf8'))
      if (!isBusinessReport(record) || record.taskId !== id || record.owner !== identity.owner || record.tenant !== identity.tenant
        || record.origin !== identity.origin || !('targets' in record) || !Array.isArray(record.targets)
        || !('stopping' in record) || !Array.isArray(record.stopping) || record.targets.length !== record.rows.length) throw new Error('任务已失效')
      return observe(record as Receipt)
    },
    async begin(
      key: string[], title: string, steps: { name: string; request: PreparedRequest; monitorAfter?: boolean }[], deadline: number,
    ) {
      if (!dir) throw new Error('当前环境无法保存任务记录，未执行写入')
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const receipt: Receipt = {
        ...identity, kind: 'task', taskId: hash(key), title, at: Date.now(),
        revision: hash(steps.map(step => step.request)), deadline,
        ...(steps.length === 1 && steps[0]?.monitorAfter ? { monitorAfter: true } : {}),
        stopping: steps.map(step => step.request.path.endsWith(':stop')),
        targets: steps.map(step => targetOf(step.request)),
        rows: steps.map(step => ({ name: step.name, detail: decodeURIComponent(step.request.path).split('/').slice(3)
          .filter(part => !['tenants', 'organizations', 'clusters', 'workspaces', 'instances'].includes(part)).join(' / '),
        state: 'pending' })),
      }
      try {
        await save(receipt, true)
      } catch (error) {
        if (isObject(error) && error.code === 'EEXIST') throw new Error('该任务已记录，请核对任务状态，避免重复提交')
        throw new Error('无法保存任务，未执行写入')
      }
      return {
        async discardDraft() {
          if (receipt.rows.every(row => row.state === 'pending')) await unlink(path(receipt.taskId))
        },
        async mark(index: number, state: 'unknown' | 'submitted' | 'failed', data?: unknown) {
          const row = receipt.rows[index]
          const step = steps[index]
          if (!row || !step) throw new Error('操作步骤无效')
          row.state = state
          if (state === 'submitted') receipt.targets[index] = targetOf(step.request, data)
          if (state === 'unknown' && step.request.path.endsWith('/instances') && isObject(step.request.body)) {
            row.detail = (row.detail ?? '') + ' / ' + String(step.request.body.id)
          }
          try {
            await save(receipt)
          } catch {
            throw new Error(state === 'unknown' ? '无法保存任务进度，已停止后续操作' : '执行结果保存失败，请核对原目标，切勿重复提交')
          }
        },
        report: () => observe(receipt),
      }
    },
  }
}
