/** Tenant-scoped Rune Console links from verified platform configuration. */
import type { AccountScope } from './wire.ts'

/**
 * Build a Rune Console account link.
 * @param scope - Active tenant and Console origin.
 * @param path - Account page below the tenant route.
 * @returns The browser URL when the host supplies a usable HTTP origin.
 */
export function consoleAccountLink(scope: AccountScope, path: string): string | undefined {
  if (scope.consoleOrigin === undefined || !URL.canParse(scope.consoleOrigin)) return undefined
  const origin = new URL(scope.consoleOrigin)
  if (origin.protocol !== 'http:' && origin.protocol !== 'https:') return undefined
  return new URL(`/console/chatapp/tenants/${encodeURIComponent(scope.tenantId)}/${path}`, origin.origin).href
}
