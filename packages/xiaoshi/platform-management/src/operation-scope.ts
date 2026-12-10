/** Scope resolution: the tenant, Moha organization, cluster, and workspace one operation runs in. */

import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  isBusinessTenant,
  isObject,
  scopeParameters,
  type CatalogRoute,
} from '@xiaoshiai/dsh-gateway'
import type { DesktopSession, ScopeOption, XiaoShiAuth } from '@xiaoshiai/dsh-iam-auth'
import type { Collect, CollectedInput } from './questions.ts'
import type { PlatformSession } from './session.ts'
import { isUnset } from './values.ts'

/** One scope choice offered by a question card. */
interface ScopeChoice {
  id: string
  name: string
}

/** How one scope question is asked. */
interface ChooseOptions {
  id: 'organization' | 'cluster' | 'workspace'
  question: string
  choices: readonly ScopeChoice[]
  preferred?: string | undefined
}

/**
 * Ask the user to pick one scope identifier.
 * @param collect - the question collector.
 * @param options - question id, wording, choices, and the preferred choice.
 * @returns the selected identifier.
 * @throws When there is nothing to choose from, or the answer names no offered choice.
 */
async function choose(collect: Collect, { id, question, choices, preferred }: ChooseOptions): Promise<string> {
  if (!choices.length) throw new Error(id === 'cluster' ? '当前租户没有可用集群' : '当前集群没有可用工作空间')
  const options = choices.map(item => ({
    id: item.id,
    label: item.name === item.id ? item.id : `${item.name}（${item.id}）`,
  }))
  const first = options.findIndex(option => option.id === preferred)
  if (first > 0) options.unshift(...options.splice(first, 1))
  const answers = await collect([{ id, question, options: options.map(({ label }) => ({ label })) }])
  const answer = options.find(option => option.label === answers[id])
  if (!answer) {
    throw new Error(`未选择有效的${id === 'cluster' ? '集群' : id === 'workspace' ? '工作空间' : '组织'}，操作已停止`)
  }
  return answer.id
}

/** One scope answer the user already confirmed for this identity. */
interface ConfirmedScope {
  configured: { cluster?: string | undefined; workspace?: string | undefined }
  cluster: string | undefined
  workspace: string | undefined
}

/** Options of one scope resolution. */
export interface ScopeInputOptions {
  /** Keep a reference value the configured scope no longer contains instead of asking again. */
  readonly preserveReference?: boolean | undefined
  /** Guided deployment uses the configured scope or last human-confirmed target before considering hints. */
  readonly preferActiveScope?: boolean | undefined
}

/** Resolve the tenant, organization, cluster, and workspace one operation runs in. */
export type ScopeInput = (
  entry: Pick<CatalogRoute, 'method' | 'path'>,
  input: CollectedInput,
  session: PlatformSession,
  agent: Agent | undefined,
  collect: Collect,
  options?: ScopeInputOptions,
) => Promise<CollectedInput>

/**
 * Build the scope resolver of one mounted row.
 * @param auth - the IAM credential and platform scope service.
 * @returns the resolver every operation input passes through.
 */
export function createScopeInput(auth: XiaoShiAuth): ScopeInput {
  // The answer belongs to the signed-in identity, not to one tool call: parallel
  // calls, follow-up turns and freshly created agents all reuse it.
  const confirmed = new WeakMap<object, ConfirmedScope>()
  const inflight = new WeakMap<object, Map<string, Promise<string>>>()

  function listOptions(session: PlatformSession, agent: Agent | undefined, cluster?: string | undefined): Promise<ScopeOption[]> {
    if (agent === undefined) throw new Error('请从已登录的主会话发起需要交互的操作')
    return auth.scopeOptions(identityOf(session), cluster, session.signal)
  }

  /** WeakMap keys must be objects, so a raw session without `identity` still resolves. */
  function identityOf(session: PlatformSession): DesktopSession {
    const identity = session.identity
    if (!isObject(identity)) throw new Error('平台会话缺少登录身份，请重新登录后重试')
    return identity
  }

  /** Ask once per identity and question kind; concurrent callers share the answer. */
  function askOnce(session: PlatformSession, key: string, ask: () => Promise<string>): Promise<string> {
    const identity = identityOf(session)
    const slots = inflight.get(identity) ?? new Map<string, Promise<string>>()
    inflight.set(identity, slots)
    const existing = slots.get(key)
    if (existing !== undefined) return existing
    const pending: Promise<string> = ask().finally(() => {
      if (slots.get(key) === pending) slots.delete(key)
    })
    slots.set(key, pending)
    return pending
  }

  return async function scopeInput(
    entry: Pick<CatalogRoute, 'method' | 'path'>,
    input: CollectedInput,
    session: PlatformSession,
    agent: Agent | undefined,
    collect: Collect,
    options: ScopeInputOptions = {},
  ): Promise<CollectedInput> {
    const { preserveReference = false, preferActiveScope = false } = options
    if (input.pathParams !== undefined && !isObject(input.pathParams)) throw new Error('pathParams 必须是对象')
    const identity = identityOf(session)
    const names = scopeParameters(entry)
    const params = new Map(Object.entries(input.pathParams ?? {}).filter(([, value]) => !isUnset(value)))
    const tenant = identity.tenant?.id
    if (tenant === undefined) throw new Error('请先选择 Rune 业务租户')
    if (names.tenant !== undefined) {
      const submitted = params.get(names.tenant)
      if (submitted !== undefined && submitted !== tenant) throw new Error('请先切换到目标业务租户')
      params.set(names.tenant, tenant)
    }
    if (names.mohaOrganization !== undefined) {
      const choices = [...new Set([tenant, identity.user?.name].filter(isBusinessTenant))]
      const submitted = params.get(names.mohaOrganization)
      if (submitted === undefined) {
        const organization = await askOnce(session, 'organization', async () =>
          choose(collect, { id: 'organization', question: '选择 Moha 组织', choices: choices.map(id => ({ id, name: id })) }))
        params.set(names.mohaOrganization, organization)
      } else if (typeof submitted !== 'string' || !choices.includes(submitted)) {
        throw new Error('该操作超出当前租户的 Rune 业务权限范围')
      }
    }
    if (names.cluster === undefined && names.workspace === undefined) {
      return { ...input, pathParams: Object.fromEntries(params) }
    }

    const configured: { cluster?: string | undefined; workspace?: string | undefined } = auth.currentScope() ?? {}
    const saved = confirmed.get(identity)
    const prior = saved !== undefined
      && saved.configured.cluster === configured.cluster && saved.configured.workspace === configured.workspace
      ? saved
      : undefined
    const clusterDefault = configured.cluster ?? prior?.cluster
    const submittedCluster = names.cluster === undefined ? undefined : params.get(names.cluster)
    let cluster: unknown = (preferActiveScope ? clusterDefault : undefined) ?? submittedCluster ?? clusterDefault
    const remember = (workspace?: string): void => {
      if (agent === undefined || preserveReference) return
      session.signal.throwIfAborted()
      confirmed.set(identity, { configured, cluster: typeof cluster === 'string' ? cluster : undefined, workspace })
    }
    const needsCluster = names.cluster !== undefined && (cluster === undefined
      || (!preserveReference && agent !== undefined && configured.cluster === undefined && cluster !== prior?.cluster))
    if (needsCluster) {
      cluster = await askOnce(session, 'cluster', async () => {
        const choices = await listOptions(session, agent)
        return choose(collect, {
          id: 'cluster',
          question: '选择集群',
          choices,
          ...(typeof cluster === 'string' ? { preferred: cluster } : {}),
        })
      })
      if (prior?.workspace === undefined && configured.workspace === undefined) remember()
    }
    if (names.cluster !== undefined) params.set(names.cluster, cluster)

    const configuredWorkspace = configured.cluster === cluster ? configured.workspace : undefined
    const priorWorkspace = prior?.cluster === cluster ? prior?.workspace : undefined
    const defaultWorkspace = configuredWorkspace ?? priorWorkspace
    const submittedWorkspace = names.workspace === undefined ? undefined : params.get(names.workspace)
    // A workspace hint only applies to the cluster it came with.
    const workspaceHint = submittedCluster === undefined || submittedCluster === cluster ? submittedWorkspace : undefined
    let workspace: unknown = (preferActiveScope ? defaultWorkspace : undefined) ?? workspaceHint ?? defaultWorkspace
    if (workspace !== undefined && !isBusinessTenant(workspace)) throw new Error('该操作超出当前租户的 Rune 业务权限范围')
    if (names.workspace !== undefined) {
      const needsWorkspace = workspace === undefined
        || (!preserveReference && agent !== undefined && configuredWorkspace === undefined && workspace !== priorWorkspace)
      if (needsWorkspace) {
        workspace = await askOnce(session, `workspace:${String(cluster)}`, async () => {
          const choices = await listOptions(session, agent, typeof cluster === 'string' ? cluster : undefined)
          return choose(collect, {
            id: 'workspace',
            question: '选择工作空间',
            choices: choices.filter(item => isBusinessTenant(item.id)),
            ...(typeof workspace === 'string' ? { preferred: workspace } : {}),
          })
        })
        if (typeof workspace === 'string') remember(workspace)
      }
      params.set(names.workspace, workspace)
    }
    session.signal.throwIfAborted()
    return { ...input, pathParams: Object.fromEntries(params) }
  }
}
