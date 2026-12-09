/** Desktop tenant preferences scoped to one IAM origin and authenticated account. */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { isBusinessTenant } from '@xiaoshiai/dsh-gateway'

/** @returns the profile's tenant preference reader and writer. */
export function createTenantPreference(profileDirectory: string | undefined, apiServer: string) {
  const origin = URL.canParse(apiServer) ? new URL(apiServer).origin : apiServer
  const pending = new Map<string, Promise<void>>()
  const pathFor = (account: string): string | undefined => {
    if (profileDirectory === undefined) return undefined
    const hash = createHash('sha256').update(JSON.stringify([origin, account])).digest('hex')
    return join(profileDirectory, 'rune-tenants', hash)
  }
  return {
    async read(account: string): Promise<string | undefined> {
      const path = pathFor(account)
      if (path === undefined) return undefined
      await pending.get(path)
      try {
        const tenantId = (await readFile(path, 'utf8')).trim()
        return isBusinessTenant(tenantId) ? tenantId : undefined
      } catch {
        // Preferences are advisory. IAM provides the fallback when a file is missing or unreadable.
        return undefined
      }
    },
    async remember(account: string, tenantId: string): Promise<void> {
      const path = pathFor(account)
      if (path === undefined) return
      // A slower write for an older selection must settle before the next one starts.
      const write = (pending.get(path) ?? Promise.resolve())
        .then(() => writeFileAtomic(path, `${tenantId}\n`, { mode: 0o600, dirMode: 0o700 }))
        .catch(() => { console.warn('Could not save the Rune tenant preference.') })
      pending.set(path, write)
      await write
      if (pending.get(path) === write) pending.delete(path)
    },
  }
}
