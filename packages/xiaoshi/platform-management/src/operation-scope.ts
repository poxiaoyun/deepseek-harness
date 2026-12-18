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

/** How one scope question is asked. */
interface ChooseOptions {
  id: 'organization' | 'cluster' | 'workspace'
  question: string
  choices: readonly ScopeOption[]
  preferred?: string | undefined
}

function choiceLabel({ id, name }: ScopeOption): string {
  return name === id ? id : `${name}（${id}）`
}

function matchesLabel(choice: ScopeOption, hint: unknown): boolean {
  if (typeof hint !== 'string') return false
  const value = hint.trim()
  return value === choice.id || value === choice.name || value === choiceLabel(choice)
}

function findChoice(choices: readonly ScopeOption[], hint: unknown): ScopeOption | undefined {
  const id = typeof hint === 'string' ? hint.trim() : undefined
  const exact = choices.find(choice => choice.id === id)
  if (exact !== undefined) return exact
  const labels = choices.filter(choice => matchesLabel(choice, hint))
  return labels.length === 1 ? labels[0] : undefined
}

/**
 * Ask the user to pick one scope identifier.
 * @param collect - the question collector.
 * @param options - question id, wording, choices, and the preferred choice.
 * @returns the selected option.
 * @throws When there is nothing to choose from, or the answer names no offered choice.
 */
async function choose(collect: Collect, { id, question, choices, preferred }: ChooseOptions): Promise<ScopeOption> {
  if (!choices.length) throw new Error(id === 'cluster' ? '当前租户没有可用集群' : '当前集群没有可用工作空间')
  const ordered = [...choices]
  const first = ordered.findIndex(option => option.id === preferred)
  if (first > 0) ordered.unshift(...ordered.splice(first, 1))
  const answers = await collect([{ id, question, options: ordered.map(option => ({ label: choiceLabel(option) })) }])
  const answer = findChoice(ordered, answers[id])
  if (!answer) {
    throw new Error(`未选择有效的${id === 'cluster' ? '集群' : id === 'workspace' ? '工作空间' : '组织'}，操作已停止`)
  }
  return answer
}

/** Options of one scope resolution. */
export interface ScopeInputOptions {
  /** Keep a reference value the configured scope no longer contains instead of asking again. */
  readonly preserveReference?: boolean | undefined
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
  const inflight = new WeakMap<DesktopSession, Map<string, Promise<ScopeOption>>>()

  function listOptions(session: PlatformSession, agent: Agent | undefined, cluster?: string): Promise<ScopeOption[]> {
    if (agent === undefined) throw new Error('请从已登录的主会话发起需要交互的操作')
    return auth.scopeOptions(identityOf(session), cluster, session.signal)
  }

  /** Scope selections belong to the IAM session captured by the tool call. */
  function identityOf(session: PlatformSession): DesktopSession {
    const identity = session.identity
    if (!isObject(identity)) throw new Error('平台会话缺少登录身份，请重新登录后重试')
    return identity
  }

  /** Concurrent calls asking for the same target share the answer. */
  function askOnce(session: PlatformSession, key: string, ask: () => Promise<ScopeOption>): Promise<ScopeOption> {
    const identity = identityOf(session)
    const slots = inflight.get(identity) ?? new Map<string, Promise<ScopeOption>>()
    inflight.set(identity, slots)
    const existing = slots.get(key)
    if (existing !== undefined) return existing
    const pending: Promise<ScopeOption> = ask().finally(() => {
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
    const { preserveReference = false } = options
    if (input.pathParams !== undefined && !isObject(input.pathParams)) throw new Error('pathParams 必须是对象')
    session.signal.throwIfAborted()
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
      const choices = [...new Set([tenant, identity.user.name].filter(isBusinessTenant))]
      const submitted = params.get(names.mohaOrganization)
      if (submitted === undefined) {
        const organization = choices.length === 1 ? { id: tenant } : await askOnce(session, 'organization', async () =>
          choose(collect, { id: 'organization', question: '选择 Moha 组织', choices: choices.map(id => ({ id, name: id })) }))
        params.set(names.mohaOrganization, organization.id)
      } else if (typeof submitted !== 'string' || !choices.includes(submitted)) {
        throw new Error('该操作超出当前租户的 Rune 业务权限范围')
      }
    }
    if (names.cluster === undefined && names.workspace === undefined) {
      return { ...input, pathParams: Object.fromEntries(params) }
    }

    let observed = auth.scopeLocation(identity)

    async function resolveLocation(
      id: 'cluster' | 'workspace', hint: unknown, cluster?: string,
    ): Promise<ScopeOption> {
      if (hint !== undefined && (preserveReference || agent === undefined)) {
        if (!isBusinessTenant(hint)) throw new Error('该操作超出当前租户的 Rune 业务权限范围')
        return { id: hint, name: hint }
      }
      const activeLocation = () => cluster === undefined
        ? auth.scopeLocation(identity)?.cluster
        : auth.scopeWorkspace(identity, cluster)
      const active = activeLocation()
      if (active !== undefined && (id === 'workspace' || agent === undefined) && (hint === undefined || hint === active)) {
        return { id: active, name: active }
      }
      const choices = (await listOptions(session, agent, cluster)).filter(item => isBusinessTenant(item.id))
      session.signal.throwIfAborted()
      const suggested = findChoice(choices, hint)
      const latest = activeLocation()
      const remembered = choices.find(choice => choice.id === latest)
      if (remembered && (hint === undefined || suggested?.id === latest)) return remembered
      // Never silently move an operation to a different cluster when the saved one goes offline.
      const unavailable = id === 'cluster' && latest !== undefined && !remembered
      const key = JSON.stringify([id, cluster, hint, choices.map(choice => choice.id)])
      const automatic = suggested ?? (hint === undefined && !unavailable && choices.length === 1 ? choices[0] : undefined)
      const prompt = unavailable && hint === undefined ? '原集群已不可用，请重新' : hint === undefined ? '' : '指定目标无法唯一匹配，请重新'
      const selected = automatic ?? await askOnce(session, key, () => choose(collect, {
        id, question: prompt + (id === 'cluster' ? '选择集群' : '选择工作空间'),
        choices, preferred: latest,
      }))
      session.signal.throwIfAborted()
      if (!preserveReference) {
        const location = cluster === undefined
          ? { cluster: selected.id, workspace: auth.scopeWorkspace(identity, selected.id) }
          : { cluster, workspace: selected.id }
        if (auth.rememberScope(identity, observed, location)) observed = auth.scopeLocation(identity)
        else if (cluster === undefined) {
          const current = auth.scopeLocation(identity)
          if (current?.cluster === selected.id) observed = current
        }
      }
      return selected
    }

    const submittedCluster = names.cluster === undefined ? undefined : params.get(names.cluster)
    const cluster = await resolveLocation('cluster', submittedCluster)
    if (names.cluster !== undefined) params.set(names.cluster, cluster.id)
    if (names.workspace !== undefined) {
      const workspace = await resolveLocation('workspace', params.get(names.workspace), cluster.id)
      params.set(names.workspace, workspace.id)
    }
    session.signal.throwIfAborted()
    return { ...input, pathParams: Object.fromEntries(params) }
  }
}
