/**
 * Adapter construction for a Host-owned catalog and credential.
 *
 * A package that owns its own model catalog and credential resolution — rather
 * than a `llm-pi-ai` settings section — builds its adapter here and registers
 * it with `ctx.llm.registerAdapter` itself. Kept apart from the plugin entry so
 * the entry exports only what the Loader loads.
 *
 * @module
 */

import type { Context } from '@deepseek-ai/cordis'
import { resolveImageAttachmentAccess } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-fs'
import { PiAiAdapter, type PiAiAdapterOptions } from './adapter.ts'
import { authContextFrom, credentialStoreFrom } from './auth.ts'
import { resolveProfiles } from './config.ts'
import type { Options } from './config.ts'

/**
 * Build an adapter for a Host-owned catalog and credential, without registering a settings provider.
 * @param ctx - Host context used for attachments and pi-ai auth services.
 * @param options - catalog and credential for the current routing generation.
 * @returns an unregistered pi-ai adapter.
 */
export function createCatalogAdapter(
  ctx: Context,
  options: {
    profiles: NonNullable<Options['providers']>
    resolveApiKey: PiAiAdapterOptions['resolveApiKey']
  },
): PiAiAdapter {
  const profiles = resolveProfiles(options.profiles)
  return new PiAiAdapter({
    profiles: () => profiles,
    resolveApiKey: options.resolveApiKey,
    auth: { credentials: credentialStoreFrom(ctx), authContext: authContextFrom(ctx) },
    resolveAttachments: () => ctx.get('attachments'),
    resolveImageAccess: (attachments, ref) => resolveImageAttachmentAccess(
      attachments, hostPath => ctx.get('fs')?.processPathFromHostPath(hostPath), ref,
    ),
  })
}
