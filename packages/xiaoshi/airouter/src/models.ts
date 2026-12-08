/** AIRouter model discovery and routing for the selected Desktop tenant. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-attachment'
import type { ImageAttachmentRef, ImageRequestTarget } from '@deepseek-ai/dsh-attachment'
import type { LlmAdapter, LlmModelBadge, LlmModelInfo } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm'
import { createCatalogAdapter } from '@deepseek-ai/dsh-llm-pi-ai/catalog-adapter'
import type { PiAiAdapter, PiAiModality, PiAiModelProfile, PiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import { isObject } from '@xiaoshiai/dsh-gateway'
import type {} from '@xiaoshiai/dsh-iam-auth'
import type { AirouterConfig } from './config.ts'
import type { TenantSession } from './account.ts'
import type { GetJson } from './http.ts'

/** Provider route this plugin owns. */
export const AIROUTER_PROVIDER = 'xiaoshi-airouter'

/** Display name of the provider route. */
const DISPLAY_NAME = 'AIRouter'

/** Selector labels for each model visibility the tenant catalog publishes. */
const visibilityBadges = {
  private: { text: { en: 'Private', zh: '私有' }, tone: 'neutral' },
  tenant: { text: { en: 'Tenant', zh: '租户内公开' }, tone: 'info' },
  public: { text: { en: 'Public', zh: '公开' }, tone: 'success' },
} satisfies Record<string, LlmModelBadge>

/** Visibility of one tenant model route. */
type Visibility = keyof typeof visibilityBadges

/**
 * Read one non-empty trimmed string.
 * @param value - candidate value.
 * @returns the trimmed string, or undefined when it is empty or not a string.
 */
function nonempty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/** One routable model the selected tenant may call. */
export interface ModelRoute {
  /** Opaque route id the model picker and every request use. */
  id: string
  /** Model id the AIRouter data plane expects. */
  wireId: string
  /** Channel the route is pinned to, when the catalog names one. */
  channel?: string | undefined
  /** Visibility the selector labels the route with. */
  visibility: Visibility
  /** Whether the catalog prefers this route for default selection. */
  preferred: boolean
  /** Data-plane routing headers for this exact route. */
  headers: Record<string, string>
  /** pi-ai profile of the route's wire model. */
  profile: PiAiModelProfile & { name: string; input: PiAiModality[] }
}

/**
 * Project one catalog record onto a routable model.
 * @param record - one tenant catalog record.
 * @param tenantId - the selected tenant, which owns every non-public route.
 * @returns the route, or undefined when the record is not a routable generation model.
 */
export function modelRoute(record: unknown, tenantId: string): ModelRoute | undefined {
  const metadata = isObject(record) && isObject(record.metadata) ? record.metadata : {}
  const wireId = nonempty(isObject(record) ? record.id : undefined)
  const rawVisibility = metadata.visibility
  const visibility = rawVisibility === 'internal' ? 'tenant' : rawVisibility
  const task = nonempty(metadata.task)
  if (wireId === undefined || typeof visibility !== 'string' || !Object.hasOwn(visibilityBadges, visibility)
    || (task !== undefined && metadata.task !== 'generate')) return undefined
  const channel = nonempty(metadata.channel)
  const cluster = nonempty(metadata.clusterId)
  const workspace = nonempty(metadata.workspace)
  const channelId = nonempty(metadata.channelId)
  const owner = visibility === 'public' ? undefined : tenantId
  const identity = JSON.stringify([wireId, visibility, owner, channelId, channel, cluster, workspace])
  const id = 'route:' + Buffer.from(identity).toString('base64url')
  const contextWindow = metadata.contextWindow ?? metadata.maxContextTokens
  const maxTokens = metadata.maxOutputTokens
  const vision = metadata.visionInput === true || metadata.vision === true
  const input: PiAiModality[] = vision ? ['text', 'image'] : ['text']
  return {
    id,
    wireId,
    ...(channel === undefined ? {} : { channel }),
    visibility: visibility as Visibility,
    preferred: metadata.routingPreferred === true,
    headers: Object.fromEntries(Object.entries({ 'X-Channel': channel, 'X-Cluster': cluster, 'X-Workspace': workspace })
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([header, value]) => [header, encodeURIComponent(value)])),
    profile: {
      id: wireId,
      name: nonempty(metadata.displayName) ?? wireId,
      input,
      ...(typeof contextWindow === 'number' && Number.isSafeInteger(contextWindow) && contextWindow > 0 ? { contextWindow } : {}),
      ...(typeof maxTokens === 'number' && Number.isSafeInteger(maxTokens) && maxTokens > 0 ? { maxTokens } : {}),
    },
  }
}

/**
 * Build one tenant-scoped AIRouter v2 personal path.
 * @param tenantId - the selected tenant.
 * @param suffix - path below `/me/`.
 * @returns the absolute path.
 */
export function tenantAirouterPath(tenantId: string, suffix: string): string {
  return `/api/airouter/v2/tenants/${encodeURIComponent(tenantId)}/me/${suffix}`
}

/**
 * Whether one tenant key is enabled, owned by the tenant, and unexpired.
 * @param token - one upstream key record.
 * @param tenantId - the selected tenant.
 * @param now - current time in milliseconds.
 * @returns true when the key may serve inference.
 */
function usableToken(token: unknown, tenantId: string, now: number): boolean {
  if (!isObject(token) || token.enabled !== true) return false
  if (token.tenantId !== undefined && token.tenantId !== tenantId) return false
  const expiresAt = token.expiresAt
  if (!expiresAt || expiresAt === '0') return true
  const expiry = typeof expiresAt === 'number' ? expiresAt * 1000 : Date.parse(String(expiresAt))
  return expiry > now
}

/**
 * Resolve an enabled, unexpired key owned by the signed-in tenant member.
 * @param cfg - effective configuration.
 * @param session - the live Desktop login the key is read under.
 * @param getJson - the APIServer reader.
 * @returns the data-plane key.
 * @throws When the tenant has no usable key.
 */
export async function readTenantKey(cfg: AirouterConfig, session: TenantSession, getJson: GetJson): Promise<string> {
  const tenantId = session.tenant.id
  const path = (suffix: string): string => tenantAirouterPath(tenantId, suffix)
  const auth = { token: session.token, signal: session.signal }
  let page = 1
  let totalPages = 1
  while (page <= Math.min(totalPages, 10)) {
    const response = await getJson(cfg, path(`tokens?page=${page}&limit=100`), auth)
    const tokens = isObject(response) ? response.tokens : undefined
    if (!Array.isArray(tokens)) throw new Error('AIRouter returned an invalid tenant key list.')
    const reported = isObject(response) ? response.totalPages : undefined
    totalPages = typeof reported === 'number' && Number.isSafeInteger(reported) ? reported : 1
    for (const token of tokens) {
      const tokenId = isObject(token) ? token.id : undefined
      if (!usableToken(token, tenantId, Date.now())) continue
      if (!(typeof tokenId === 'number' && Number.isSafeInteger(tokenId)) && nonempty(tokenId) === undefined) continue
      const secret = await getJson(cfg, path(`tokens/${encodeURIComponent(String(tokenId))}/secret`), auth)
      const key = nonempty(isObject(secret) ? secret.apiKey : undefined)
      if (key !== undefined && !/\s|\*/.test(key)) return key
    }
    page++
  }
  throw new Error('No enabled AIRouter API key for this tenant. Create or enable one in Settings → API keys.')
}

/** One model entry this adapter advertises, with the settings-page detail the picker omits. */
export interface AirouterModelInfo extends LlmModelInfo {
  /** Model id the AIRouter data plane expects. */
  wireId: string
  /** Channel the route is pinned to. */
  channel?: string | undefined
  /** Whether the catalog prefers this route for default selection. */
  preferred: boolean
  /** Context capacity, when the catalog publishes one. */
  contextWindow?: number | undefined
  /** Output capacity, when the catalog publishes one. */
  maxTokens?: number | undefined
}

/**
 * Whether one registry model carries this plugin's routing detail.
 *
 * The registry types the neutral `LlmModelInfo` fields; the settings page also
 * reads the wire id, pinned channel, and capacities this plugin publishes.
 * @param model - one model the LLM registry lists for this provider.
 * @returns true when the model came from this plugin's own adapter.
 */
export function isAirouterModelInfo(model: LlmModelInfo): model is AirouterModelInfo {
  const candidate: Partial<AirouterModelInfo> = model
  return typeof candidate.wireId === 'string' && typeof candidate.preferred === 'boolean'
}

/** One resolved tenant catalog generation. */
interface TenantCatalog {
  /** The login this generation was read under. */
  session: TenantSession
  /** Routable models by route id. */
  models: Map<string, ModelRoute>
  /** Resolve the pi-ai adapter of one route. */
  innerAdapter(route: ModelRoute): PiAiAdapter
  /** When this generation stops being fresh. */
  expiresAt: number
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * The selected tenant's AIRouter API keys changed; the model catalog drops its cached data-plane key.
     * @mode emit
     */
    'xiaoshi-airouter/keys-updated'(): void
  }
}

/**
 * Register the live tenant catalog and resolve its data-plane key only for inference.
 * @param ctx - Host context carrying `llm`, `agentDefaultModel`, and `xiaoshiAuth`.
 * @param cfg - effective configuration.
 * @param options - the APIServer reader.
 */
export function mountAirouterModels(ctx: Context, cfg: AirouterConfig, options: { getJson: GetJson }): void {
  const { getJson } = options
  const auth = ctx.get('xiaoshiAuth')
  const llm = ctx.get('llm')
  const defaults = ctx.get('agentDefaultModel')
  if (auth === undefined || llm === undefined || defaults === undefined) return

  let cached: TenantCatalog | undefined
  let pending: { session: TenantSession; done: Promise<TenantCatalog> } | undefined
  let watchedSession: TenantSession | undefined

  const getSession = (): TenantSession | undefined => {
    const session = auth.currentSession()
    return session?.tenant === undefined ? undefined : session as TenantSession
  }

  const readCatalog = async (session: TenantSession): Promise<TenantCatalog> => {
    const { signal, tenant } = session
    const response = await getJson(cfg, tenantAirouterPath(tenant.id, 'models'), { token: session.token, signal })
    const records: unknown[] | undefined = Array.isArray(response)
      ? response
      : isObject(response) && Array.isArray(response.models) ? response.models : undefined
    if (records === undefined) throw new Error('AIRouter returned an invalid tenant model catalog.')
    const models = new Map<string, ModelRoute>()
    for (const record of records) {
      const route = modelRoute(record, tenant.id)
      if (route !== undefined) models.set(route.id, route)
    }
    const variants = new Map<string, number>()
    for (const route of models.values()) {
      const variantsKey = JSON.stringify([route.wireId, route.visibility])
      variants.set(variantsKey, (variants.get(variantsKey) ?? 0) + 1)
    }
    for (const route of models.values()) {
      if ((variants.get(JSON.stringify([route.wireId, route.visibility])) ?? 0) > 1 && route.channel !== undefined) {
        route.profile.name += ` · ${route.channel}`
      }
    }
    let pendingKey: Promise<string> | undefined
    const resolveApiKey = (): Promise<string> => {
      signal.throwIfAborted()
      pendingKey ??= readTenantKey(cfg, session, getJson).catch((error) => {
        pendingKey = undefined
        throw error
      })
      return pendingKey
    }
    const adapters = new Map<string, PiAiAdapter>()
    const innerAdapter = (route: ModelRoute): PiAiAdapter => {
      const existing = adapters.get(route.id)
      if (existing !== undefined) return existing
      const profiles: Record<string, PiAiProviderProfile> = {
        [AIROUTER_PROVIDER]: {
          displayName: DISPLAY_NAME,
          api: 'openai-completions',
          baseURL: cfg.modelBaseUrl,
          headers: route.headers,
          models: [route.profile],
        },
      }
      const created = createCatalogAdapter(ctx, { profiles, resolveApiKey })
      adapters.set(route.id, created)
      return created
    }
    signal.throwIfAborted()
    return { session, models, innerAdapter, expiresAt: Date.now() + cfg.catalogTtlMs }
  }

  const snapshot = async (): Promise<TenantCatalog | undefined> => {
    const session = getSession()
    if (session === undefined) return undefined
    if (watchedSession !== session) {
      watchedSession = session
      session.signal.addEventListener('abort', () => {
        if (cached?.session === session) cached = undefined
        if (watchedSession === session) watchedSession = undefined
      }, { once: true })
    }
    if (cached?.session === session && cached.expiresAt > Date.now()) return cached
    if (pending?.session !== session) {
      const request = { session, done: readCatalog(session) }
      pending = request
      try {
        const next = await request.done
        if (getSession() !== session) return undefined
        cached = next
        return next
      } finally {
        if (pending === request) pending = undefined
      }
    }
    const result = await pending.done
    return getSession() === session ? result : undefined
  }

  function lookup(catalog: TenantCatalog | undefined, model: string): ModelRoute | undefined {
    const exact = catalog?.models.get(model)
    if (exact !== undefined) return exact
    // Old sessions store a wire model name. Only resolve a legacy name when
    // there is exactly one possible route in the current tenant.
    const candidates = [...(catalog?.models.values() ?? [])].filter(route => route.wireId === model)
    return candidates.length === 1 ? candidates[0] : undefined
  }

  const requireModel = async (
    model: string,
    signal?: AbortSignal,
  ): Promise<{ catalog: TenantCatalog; route: ModelRoute; inner: PiAiAdapter }> => {
    const catalog = await snapshot()
    signal?.throwIfAborted()
    const route = lookup(catalog, model)
    if (catalog === undefined || route === undefined) {
      throw new Error('This model route is unavailable in the selected tenant. Select a model in the AIRouter list.')
    }
    return { catalog, route, inner: catalog.innerAdapter(route) }
  }

  const adapter: LlmAdapter = {
    providerInfo: () => ({ id: AIROUTER_PROVIDER, name: DISPLAY_NAME }),
    providerRetryPolicy: () => undefined,
    async listModels(): Promise<readonly AirouterModelInfo[]> {
      const catalog = await snapshot()
      return [...(catalog?.models.values() ?? [])].map(route => ({
        provider: AIROUTER_PROVIDER,
        id: route.id,
        name: route.profile.name,
        inputModalities: route.profile.input,
        badge: visibilityBadges[route.visibility],
        // Settings page detail; the model picker only reads the fields above.
        wireId: route.wireId,
        ...(route.channel === undefined ? {} : { channel: route.channel }),
        preferred: route.preferred,
        ...(route.profile.contextWindow === undefined ? {} : { contextWindow: route.profile.contextWindow }),
        ...(route.profile.maxTokens === undefined ? {} : { maxTokens: route.profile.maxTokens }),
      }))
    },
    async resolveModel(provider, model, signal) {
      const { route, inner } = await requireModel(model, signal)
      const result = await inner.resolveModel(provider, route.wireId, signal)
      return { ...result, id: model }
    },
    async prepareCall(provider, model, signal) {
      const { catalog, route, inner } = await requireModel(model, signal)
      const prepared = await inner.prepareCall(provider, route.wireId, signal)
      return {
        model: { ...prepared.model, id: model },
        stream: options => prepared.stream({
          ...options,
          model: route.wireId,
          signal: options.signal === undefined
            ? catalog.session.signal
            : AbortSignal.any([options.signal, catalog.session.signal]),
        }),
      }
    },
    async *stream(options) {
      const prepared = await adapter.prepareCall(options.provider, options.model, options.signal)
      yield* prepared.stream(options)
    },
    imageRequestTarget(provider, model, image: ImageAttachmentRef): ImageRequestTarget {
      const active = cached?.session === getSession() ? cached : undefined
      const route = lookup(active, model)
      if (active === undefined || route === undefined) {
        return { width: image.width, height: image.height, maxImageBytes: image.bytes, imageTargetBytes: image.bytes }
      }
      return active.innerAdapter(route).imageRequestTarget(provider, route.wireId, image)
    },
    imageRequestPricing: () => undefined,
  }

  ctx.effect(() => {
    const dispose = llm.registerAdapter([AIROUTER_PROVIDER], adapter)
    return () => {
      cached = undefined
      pending = undefined
      dispose()
    }
  }, 'xiaoshi-airouter: model catalog')

  ctx.on('xiaoshi-airouter/keys-updated', () => {
    cached = undefined
  }, { global: true })

  ctx.effect(() => defaults.registerResolver((configured) => {
    const catalog = cached?.session === getSession() ? cached : undefined
    if (configured.provider === AIROUTER_PROVIDER) {
      const selected = lookup(catalog, configured.model)
      if (selected !== undefined) return { ...configured, model: selected.id }
    }
    const routes = [...(catalog?.models.values() ?? [])]
    const selected = routes.find(route => route.preferred) ?? routes[0]
    return { provider: AIROUTER_PROVIDER, model: selected?.id ?? '' }
  }), 'xiaoshi-airouter: default model')

  ctx.on('agent/created', async ({ agent }): Promise<undefined> => {
    const current = agent.model.current()
    if (current?.provider === AIROUTER_PROVIDER && current.model !== '') {
      if (current.model.startsWith('route:')) return undefined
      const catalog = await snapshot().catch(() => undefined)
      const selected = lookup(catalog, current.model)
      if (selected !== undefined) agent.model.select({ ...current, model: selected.id })
      return undefined
    }
    const catalog = await snapshot().catch(() => undefined)
    const next = defaults.currentSelection()
    if (catalog?.models.has(next.model) === true) agent.model.select(next)
    return undefined
  }, { global: true })
}
