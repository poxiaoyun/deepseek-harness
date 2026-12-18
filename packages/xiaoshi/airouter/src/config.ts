/** AIRouter configuration: defaults, the bundle row, and the deployment environment. */

/** Effective AIRouter configuration. */
export interface AirouterConfig {
  /** APIServer root, which authenticates the caller with IAM and forwards it to AIRouter. */
  apiserverUrl: string
  /** RPC channel the browser half uses. */
  channel: string
  /** Default reporting window for usage and audit reads. */
  interval: string
  /** Usage dashboard path. */
  usagePath: string
  /** Audit records path. */
  auditPath: string
  /** Signed-in profile path, read to resolve the billing tenant. */
  profilePath: string
  /** Billing balance path, with one `{organization}` placeholder. */
  balancePath: string
  /** Operations dashboard path queried by calendar month. */
  operationsPath: string
  /** Channel dashboard path queried by time window. */
  channelDashboardPath: string
  /** IAM token endpoint used by the client-credentials fallback. */
  tokenUrlPath: string
  /** OAuth scope requested with client credentials. */
  scope: string
  /** Upstream call timeout for control-plane reads. */
  timeoutMs: number
  /** Upstream call timeout for the analytics reads. */
  usageTimeoutMs: number
  /** How long one tenant model catalog stays fresh. */
  catalogTtlMs: number
  /** Data-plane base URL for model calls; derived from `apiserverUrl`. */
  modelBaseUrl: string
  /** Explicit service credential, when the deployment supplies one. */
  serviceToken?: string | undefined
  /** IAM resource indicator requested with client credentials. */
  resource?: string | undefined
  /** IAM client id of the client-credentials fallback. */
  clientId?: string | undefined
  /** IAM client secret of the client-credentials fallback. */
  clientSecret?: string | undefined
}

/** Defaults; the bundle patch row and environment variables override them. */
export const DEFAULT_CONFIG: Readonly<AirouterConfig> = Object.freeze({
  apiserverUrl: 'https://rune.exp.xiaoshiai.cn',
  channel: '/xiaoshi-airouter',
  interval: '7d',
  usagePath: '/api/airouter/v1/me/usage/dashboard',
  auditPath: '/api/airouter/v1/me/audit/records',
  profilePath: '/api/airouter/v1/me/profile',
  balancePath: '/api/airouter/v2/tenants/{organization}/me/account',
  operationsPath: '/api/airouter/v1/operations/dashboard',
  channelDashboardPath: '/api/airouter/v1/channel-dashboard',
  tokenUrlPath: '/iam/oauth2/token',
  scope: '',
  timeoutMs: 10000,
  usageTimeoutMs: 20000,
  catalogTtlMs: 30000,
  modelBaseUrl: '',
})

/**
 * Merge defaults, row configuration, and the deployment environment.
 * @param config - bundle row configuration.
 * @param env - deployment environment.
 * @returns the effective configuration.
 */
export function resolveConfig(config: Partial<AirouterConfig> = {}, env: NodeJS.ProcessEnv = process.env): AirouterConfig {
  const cfg: AirouterConfig = { ...DEFAULT_CONFIG, ...config }
  if (env.XIAOSHI_APISERVER_URL) cfg.apiserverUrl = env.XIAOSHI_APISERVER_URL
  if (env.XIAOSHI_AIRROUTER_TOKEN) cfg.serviceToken = env.XIAOSHI_AIROUTER_TOKEN
  if (env.XIAOSHI_DSH_IAM_RESOURCE) cfg.resource = env.XIAOSHI_DSH_IAM_RESOURCE
  cfg.apiserverUrl = String(cfg.apiserverUrl).replace(/\/+$/, '')
  cfg.modelBaseUrl = `${cfg.apiserverUrl}/api/airouter-data/v1`
  if (!Number.isFinite(cfg.timeoutMs) || cfg.timeoutMs <= 0) cfg.timeoutMs = DEFAULT_CONFIG.timeoutMs
  if (!Number.isFinite(cfg.usageTimeoutMs) || cfg.usageTimeoutMs <= 0) cfg.usageTimeoutMs = DEFAULT_CONFIG.usageTimeoutMs
  if (!Number.isFinite(cfg.catalogTtlMs) || cfg.catalogTtlMs <= 0) cfg.catalogTtlMs = DEFAULT_CONFIG.catalogTtlMs
  return cfg
}
