/** Platform row configuration: defaults, volatile fields, and the deployment environment. */

import type { Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { gatewayPath } from '@xiaoshiai/dsh-gateway'

/** The RPC channel the settings page reads platform facts and probes through. */
export const PLATFORM_CHANNEL = '/xiaoshi-platform'

/**
 * Row configuration schema. `allowWrites` is volatile so the desktop settings
 * page can switch it and persist the choice through the active profile patch.
 */
export const Config = z.object({
  apiserverUrl: z.string().default(''),
  billingOpenApiPath: z.string(),
  requestTimeoutMs: z.number().default(20_000),
  catalogTtlMs: z.number().default(30_000),
  billingRefreshIntervalMs: z.number().default(30_000),
  allowWrites: z.boolean().default(false).volatile(),
})

/** Row configuration as the Loader hands it over; a volatile field arrives as a live reference. */
export type Config = {
  /** APIServer origin every gateway call uses; an environment value wins over this row. */
  apiserverUrl: Volatile<string>
  /** Path of a separate Billing OpenAPI document, when the gateway publishes one. */
  billingOpenApiPath: Volatile<string | undefined>
  /** Per-request timeout in milliseconds. */
  requestTimeoutMs: Volatile<number>
  /** How long an indexed catalogue stays valid, in milliseconds. */
  catalogTtlMs: Volatile<number>
  /** Refresh interval of visible Billing quota views, in milliseconds. */
  billingRefreshIntervalMs: Volatile<number>
  /** Master switch over every write; a change applies without a remount. */
  allowWrites: Volatile<boolean>
}

/** Effective configuration of one mounted row. */
export interface PlatformConfig {
  /** APIServer origin every gateway call uses. */
  apiserverUrl: string
  /** Where the effective gateway address came from, for the settings page. */
  apiserverSource: 'env' | 'config' | 'default'
  /** Path of a separate Billing OpenAPI document, when one is configured. */
  billingOpenApiPath?: string | undefined
  /** Per-request timeout in milliseconds. */
  requestTimeoutMs: number
  /** How long an indexed catalogue stays valid, in milliseconds. */
  catalogTtlMs: number
  /** Refresh interval of visible Billing quota views, in milliseconds. */
  billingRefreshIntervalMs: number
  /** Read the live write switch; a volatile field changes without a remount. */
  allowWrites(): boolean
  /** Whether the settings page may switch `allowWrites` through a config form. */
  settingsForm: boolean
}

/**
 * Read a configuration field that the Loader may hand over as a volatile reference.
 * @param value - the row field, either a plain value or a live reference.
 * @returns the current value.
 */
function liveValue<T>(value: T | Volatile<T> | undefined): T | undefined {
  if (value === null || typeof value !== 'object') return value as T | undefined
  const reader = value as { get?: unknown }
  if (typeof reader.get !== 'function') return value as T | undefined
  // A volatile field hands back the current value; a nested reference would
  // only appear for an object field, which no row field of this plugin is.
  const snapshot: unknown = reader.get()
  return snapshot as T | undefined
}

/**
 * Merge the row configuration with the deployment environment.
 * @param input - bundle row configuration.
 * @param env - deployment environment.
 * @returns the effective configuration.
 * @throws When the gateway address is missing or a field is out of range.
 */
export function resolveConfig(input?: Config | undefined, env: NodeJS.ProcessEnv = process.env): PlatformConfig {
  const row = input ?? {} as Config
  const apiserverUrl = env.XIAOSHI_APISERVER_URL || liveValue(row.apiserverUrl)
  const billingOpenApiPath = liveValue(row.billingOpenApiPath)
  const requestTimeoutMs = liveValue(row.requestTimeoutMs) ?? 20_000
  const catalogTtlMs = liveValue(row.catalogTtlMs) ?? 30_000
  const billingRefreshIntervalMs = liveValue(row.billingRefreshIntervalMs) ?? 30_000
  if (!apiserverUrl) throw new Error('配置 apiserverUrl 或 XIAOSHI_APISERVER_URL')
  if (billingOpenApiPath !== undefined
    && !/^\/(?:openapi\/[a-z0-9_.-]+|api\/billing\/(?:(?:docs|openapi)\/)?openapi)\.json$/.test(gatewayPath(billingOpenApiPath))) {
    throw new Error('billingOpenApiPath 必须指向 Billing OpenAPI JSON 文档')
  }
  for (const [key, value] of [['requestTimeoutMs', requestTimeoutMs], ['catalogTtlMs', catalogTtlMs]] as const) {
    if (!Number.isSafeInteger(value) || value < 0 || value > 300_000 || (key === 'requestTimeoutMs' && value === 0)) {
      throw new Error(`无效配置 ${key}`)
    }
  }
  if (!Number.isSafeInteger(billingRefreshIntervalMs) || billingRefreshIntervalMs < 5_000 || billingRefreshIntervalMs > 300_000) {
    throw new Error('无效配置 billingRefreshIntervalMs')
  }
  return {
    apiserverUrl,
    apiserverSource: env.XIAOSHI_APISERVER_URL ? 'env' : row.apiserverUrl ? 'config' : 'default',
    ...(billingOpenApiPath === undefined ? {} : { billingOpenApiPath }),
    requestTimeoutMs,
    catalogTtlMs,
    billingRefreshIntervalMs,
    allowWrites: () => liveValue(row.allowWrites) === true,
    settingsForm: Config !== undefined,
  }
}
