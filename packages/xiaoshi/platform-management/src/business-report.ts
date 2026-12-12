/** Serializable, read-only business views carried by conversation events. */
export const BUSINESS_PRESENTATION = 'rune-business-result'

export interface BusinessRow {
  name: string
  state: string
  detail?: string
  phase?: string
  progress?: number
  instance?: string
}

export interface BusinessReport {
  kind: 'task' | 'list' | 'quota' | 'preview' | 'detail'
  title: string
  tenant: string
  owner: string
  origin: string
  at: number
  rows: BusinessRow[]
  taskId?: string
  scope?: { cluster: string; workspace: string }
  more?: boolean
  plan?: string
  monitorAfter?: boolean
  tracking?: boolean
  interval?: number
}

/** Validate cached events before rendering them. */
export function isBusinessReport(data: unknown): data is BusinessReport {
  if (!data || typeof data !== 'object') return false
  const value = data as Partial<BusinessReport>
  return ['task', 'list', 'quota', 'preview', 'detail'].includes(value.kind ?? '') && typeof value.title === 'string'
    && typeof value.tenant === 'string' && typeof value.owner === 'string' && typeof value.origin === 'string'
    && (value.monitorAfter === undefined || typeof value.monitorAfter === 'boolean')
    && (value.tracking === undefined || typeof value.tracking === 'boolean')
    && (value.interval === undefined || Number.isFinite(value.interval))
    && typeof value.at === 'number' && (value.plan === undefined || typeof value.plan === 'string')
    && (value.taskId === undefined || typeof value.taskId === 'string')
    && (value.scope === undefined || (typeof value.scope === 'object' && Boolean(value.scope)
      && typeof value.scope.cluster === 'string' && typeof value.scope.workspace === 'string'))
    && Array.isArray(value.rows) && value.rows.length <= 50 && value.rows.every(row => Boolean(row) && typeof row.name === 'string'
      && typeof row.state === 'string' && (row.detail === undefined || typeof row.detail === 'string')
      && (row.instance === undefined || typeof row.instance === 'string')
      && (row.progress === undefined || Number.isFinite(row.progress)) && (row.phase === undefined || typeof row.phase === 'string'))
}
