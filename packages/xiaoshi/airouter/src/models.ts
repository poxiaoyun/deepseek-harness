/** AIRouter model discovery and routing for the selected Desktop tenant. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-attachment'
import type { ImageAttachmentRef, ImageRequestTarget } from '@deepseek-ai/dsh-attachment'
import type { LlmAdapter, LlmModelBadge, LlmModelCatalogDetails, LlmModelCatalogPrice, LlmModelInfo } from '@deepseek-ai/dsh-llm'
import { LlmError } from '@deepseek-ai/dsh-llm'
import { createCatalogAdapter } from '@deepseek-ai/dsh-llm-pi-ai/catalog-adapter'
import type { PiAiAdapter, PiAiModality, PiAiModelProfile, PiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import { isObject } from '@xiaoshiai/dsh-gateway'
import type {} from '@xiaoshiai/dsh-iam-auth'
import type { AirouterConfig } from './config.ts'
import type { InferenceKeyIdentity, TenantSession } from './account.ts'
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
  /** Provider-published display information for the exact route. */
  description?: string | undefined
  details: LlmModelCatalogDetails
  /** Data-plane routing headers for this exact route. */
  headers: Record<string, string>
  /** pi-ai profile of the route's wire model. */
  profile: PiAiModelProfile & { name: string; input: PiAiModality[] }
}

function decimalPrice(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return String(value)
  const text = nonempty(value)
  if (text === undefined || !/^\d{1,16}(?:\.\d{1,12})?$/.test(text)) return undefined
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text
}

function effectivePrice(value: unknown): LlmModelCatalogPrice | undefined {
  if (!isObject(value) || value.pricingSource === 'price-missing' || value.pricingSource === 'price_missing') return undefined
  const currency = nonempty(value.currency)
  if (currency === undefined || !/^[A-Z]{3}$/.test(currency)) return undefined
  const input = decimalPrice(value.inputPrice)
  const output = decimalPrice(value.completionPrice)
  const cacheRead = decimalPrice(value.cacheReadPrice)
  const cacheWrite = decimalPrice(value.cacheWritePrice)
  const request = decimalPrice(value.requestPrice)
  if (input === undefined && output === undefined && cacheRead === undefined && cacheWrite === undefined && request === undefined) {
    return undefined
  }
  return {
    currency,
    ...input === undefined ? {} : { input },
    ...output === undefined ? {} : { output },
    ...cacheRead === undefined ? {} : { cacheRead },
    ...cacheWrite === undefined ? {} : { cacheWrite },
    ...request === undefined ? {} : { request },
  }
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

/** Keep only bounded catalog-supplied raster icons in the shared model directory. */
function catalogIcon(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= 16_384
    && /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : undefined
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
  const contextWindow = positiveInteger(metadata.contextWindow) ?? positiveInteger(metadata.maxContextTokens)
    ?? positiveInteger(metadata.contextTokens)
  const maxTokens = positiveInteger(metadata.maxOutputTokens)
  const vendor = nonempty(metadata.vendor) ?? nonempty(metadata.provider)
  const iconUrl = catalogIcon(metadata.iconUrl)
  const price = effectivePrice(metadata.effectivePrice)
  const preferred = metadata.routingPreferred === true
  const thinking = isObject(metadata.thinking) ? metadata.thinking : undefined
  const capabilities = isObject(metadata.capabilities) ? metadata.capabilities : undefined
  const thinkingSupported = thinking?.supported ?? metadata.supportsThinking ?? capabilities?.thinking ?? capabilities?.reasoning
  const defaultEffort = thinkingSupported === true ? nonempty(thinking?.defaultEffort) : undefined
  const vision = metadata.visionInput === true || metadata.vision === true || capabilities?.visionInput === true
  const input: PiAiModality[] = vision ? ['text', 'image'] : ['text']
  return {
    id,
    wireId,
    ...(channel === undefined ? {} : { channel }),
    visibility: visibility as Visibility,
    preferred,
    description: nonempty(metadata.description)?.slice(0, 1200),
    details: {
      ...channel === undefined ? {} : { channel },
      ...vendor === undefined ? {} : { vendor },
      ...iconUrl === undefined ? {} : { iconUrl },
      ...contextWindow === undefined ? {} : { contextWindow },
      ...maxTokens === undefined ? {} : { maxOutputTokens: maxTokens },
      ...price === undefined ? {} : { price },
      ...preferred ? { recommended: true } : {},
      ...typeof capabilities?.tools === 'boolean' ? { tools: capabilities.tools } : {},
      ...typeof thinkingSupported === 'boolean' ? {
        thinking: { supported: thinkingSupported, ...defaultEffort === undefined ? {} : { defaultEffort } },
      } : {},
    },
    headers: Object.fromEntries(Object.entries({ 'X-Channel': channel, 'X-Cluster': cluster, 'X-Workspace': workspace })
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([header, value]) => [header, encodeURIComponent(value)])),
    profile: {
      id: wireId,
      name: nonempty(metadata.displayName) ?? wireId,
      input,
      ...(contextWindow === undefined ? {} : { contextWindow }),
      ...(maxTokens === undefined ? {} : { maxTokens }),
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

/** The chosen key and its secret, confined to the Host. */
interface InferenceKey extends InferenceKeyIdentity {
  readonly apiKey: string
  readonly expiresAt: number
}

function keyExpiry(expiresAt: unknown): number {
  if (!expiresAt || expiresAt === '0') return Infinity
  return typeof expiresAt === 'number' ? expiresAt * 1000 : Date.parse(String(expiresAt))
}

/**
 * Resolve an enabled, unexpired key owned by the signed-in tenant member.
 * @param cfg - effective configuration.
 * @param session - the live Desktop login the key is read under.
 * @param getJson - the APIServer reader.
 * @returns the first usable key, or undefined when no key can serve inference.
 */
async function findTenantKey(cfg: AirouterConfig, session: TenantSession, getJson: GetJson): Promise<InferenceKey | undefined> {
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
      if (!isObject(token) || token.enabled !== true || (token.tenantId !== undefined && token.tenantId !== tenantId)) continue
      const expiresAt = keyExpiry(token.expiresAt)
      if (!(expiresAt > Date.now())) continue
      const id = typeof token.id === 'number' && Number.isSafeInteger(token.id) ? String(token.id) : nonempty(token.id)
      if (id === undefined) continue
      const secret = await getJson(cfg, path(`tokens/${encodeURIComponent(id)}/secret`), auth)
      const apiKey = nonempty(isObject(secret) ? secret.apiKey : undefined)
      if (apiKey !== undefined && !/\s|\*/.test(apiKey) && expiresAt > Date.now()) {
        return { id, name: nonempty(token.name), apiKey, expiresAt }
      }
    }
    page++
  }
  return undefined
}

function requireApiKey(key: InferenceKey | undefined): string {
  if (key === undefined) {
    throw new Error('No usable AIRouter API key for this tenant. Enable a key in Settings or manage keys in the Rune Console.')
  }
  return key.apiKey
}

/** Read the key for a voice request using its own cancellation signal. */
export async function readTenantKey(cfg: AirouterConfig, session: TenantSession, getJson: GetJson): Promise<string> {
  return requireApiKey(await findTenantKey(cfg, session, getJson))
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

/** Settings reads from the same tenant and key selection as model inference. */
export interface TenantModelAccess {
  /** List the model catalog for the login that opened Settings. */
  listModels(session: TenantSession, signal?: AbortSignal): Promise<readonly AirouterModelInfo[]>
  /** Return just the selection's public identity, or null when no key is usable. */
  currentKey(session: TenantSession): Promise<InferenceKeyIdentity | null>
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
 * @returns the settings readers while the tenant provider is mounted.
 */
export function mountAirouterModels(
  ctx: Context,
  cfg: AirouterConfig,
  options: { getJson: GetJson },
): TenantModelAccess | undefined {
  const { getJson } = options
  const auth = ctx.get('xiaoshiAuth')
  const llm = ctx.get('llm')
  const defaults = ctx.get('agentDefaultModel')
  if (auth === undefined || llm === undefined || defaults === undefined) return

  let cached: TenantCatalog | undefined
  let pending: { session: TenantSession; done: Promise<TenantCatalog> } | undefined
  let watchedSession: TenantSession | undefined
  let keySelection: { session: TenantSession; expiresAt: number; result: Promise<InferenceKey | undefined> } | undefined

  const getSession = (): TenantSession | undefined => {
    const session = auth.currentSession()
    return session?.tenant === undefined ? undefined : session as TenantSession
  }

  const watchSession = (session: TenantSession): void => {
    if (watchedSession === session) return
    watchedSession = session
    session.signal.addEventListener('abort', () => {
      if (cached?.session === session) cached = undefined
      if (keySelection?.session === session) keySelection = undefined
      if (watchedSession === session) watchedSession = undefined
    }, { once: true })
  }

  const selectKey = async (session: TenantSession): Promise<InferenceKey | undefined> => {
    session.signal.throwIfAborted()
    watchSession(session)
    if (keySelection?.session === session && keySelection.expiresAt > Date.now()) return keySelection.result
    const selection = {
      session, expiresAt: Date.now() + cfg.catalogTtlMs, result: findTenantKey(cfg, session, getJson),
    }
    keySelection = selection
    try {
      const key = await selection.result
      session.signal.throwIfAborted()
      selection.expiresAt = key === undefined ? 0 : Math.min(selection.expiresAt, key.expiresAt)
      return key
    } catch (error) {
      if (keySelection === selection) keySelection = undefined
      throw error
    }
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
    const resolveApiKey = async (): Promise<string> => requireApiKey(await selectKey(session))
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
    watchSession(session)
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

  const requireAccess = (): void => {
    const session = auth.currentSession()
    if (session === undefined) {
      throw LlmError.fromFailure({
        code: 'XIAOSHI_SIGN_IN_REQUIRED', message: 'Sign in to Rune before sending a message.',
      })
    }
    if (session.tenant === undefined) {
      throw LlmError.fromFailure({
        code: 'XIAOSHI_TENANT_REQUIRED', message: 'Select a Rune tenant before sending a message.',
      })
    }
  }

  const requireModel = async (
    model: string,
    signal?: AbortSignal,
  ): Promise<{ catalog: TenantCatalog; route: ModelRoute; inner: PiAiAdapter }> => {
    signal?.throwIfAborted()
    requireAccess()
    const catalog = await snapshot()
    signal?.throwIfAborted()
    const route = lookup(catalog, model)
    if (catalog === undefined || route === undefined) {
      requireAccess()
      throw new Error('This model route is unavailable in the selected tenant. Select a model in the AIRouter list.')
    }
    return { catalog, route, inner: catalog.innerAdapter(route) }
  }

  const listModels = async (session?: TenantSession, signal?: AbortSignal): Promise<readonly AirouterModelInfo[]> => {
    if (session !== undefined && getSession() !== session) throw new Error('The selected AIRouter tenant changed.')
    const catalog = await snapshot()
    signal?.throwIfAborted()
    if (session !== undefined && catalog?.session !== session) throw new Error('The selected AIRouter tenant changed.')
    return [...(catalog?.models.values() ?? [])].map(route => ({
      provider: AIROUTER_PROVIDER,
      id: route.id,
      name: route.profile.name,
      ...(route.description === undefined ? {} : { description: route.description }),
      inputModalities: route.profile.input,
      badge: visibilityBadges[route.visibility],
      details: route.details,
      wireId: route.wireId,
      ...(route.channel === undefined ? {} : { channel: route.channel }),
      preferred: route.preferred,
      ...(route.profile.contextWindow === undefined ? {} : { contextWindow: route.profile.contextWindow }),
      ...(route.profile.maxTokens === undefined ? {} : { maxTokens: route.profile.maxTokens }),
    }))
  }

  const adapter: LlmAdapter = {
    providerInfo: () => ({ id: AIROUTER_PROVIDER, name: DISPLAY_NAME }),
    providerRetryPolicy: () => undefined,
    listModels: () => listModels(),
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
      keySelection = undefined
      dispose()
    }
  }, 'xiaoshi-airouter: model catalog')

  ctx.on('xiaoshi-airouter/keys-updated', () => {
    keySelection = undefined
    cached = undefined
  }, { global: true })

  const servesOtherProvider = (provider: string): boolean =>
    provider !== AIROUTER_PROVIDER && llm.listProviders().some(entry => entry.id === provider)

  ctx.effect(() => defaults.registerResolver((configured) => {
    if (servesOtherProvider(configured.provider)) return configured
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
    if (current !== undefined && servesOtherProvider(current.provider)) return undefined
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
  return {
    listModels,
    async currentKey(session) {
      const key = await selectKey(session)
      return key === undefined ? null : { id: key.id, name: key.name }
    },
  }
}
