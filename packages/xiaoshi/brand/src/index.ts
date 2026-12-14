/**
 * Rune branding, Host half.
 *
 * The web shell builds its HTML from `apps/web/index.html`; this plugin serves
 * the packaged logo and, at index-render time, rewrites the document title and
 * favicon so the installation presents Rune branding without a rebuild. The
 * sidebar and hero marks are the Client half's job. The Host also owns the
 * product identity in the model's system prompt.
 *
 * The plugin never assumes a mount prefix: it registers routes at the listener
 * root (a reverse proxy strips its prefix) and the injected HTML uses
 * document-relative URLs, so the same markup works at `/` and under `/ui/`.
 *
 * @module @xiaoshiai/dsh-brand
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { logoResponse, markResponse } from './artwork.ts'
import { renderIndex } from './render.ts'

/** Cordis plugin name. */
export const name = 'xiaoshi-brand'

/** Branding configuration; every field is overridable from the bundle patch row. */
export interface Config {
  /** Browser tab title. */
  title: string
  /** iOS home-screen label. */
  appleTitle: string
  /** Listener route that serves the packaged logo. */
  logoPath: string
  /** Listener route that serves the mark-only artwork (no wordmark). */
  markPath: string
  /** Document-relative favicon URL. */
  markHref: string
  /** Rewrite `<title>` in the served index document. */
  overrideTitle: boolean
  /** Replace icon links in the served index document. */
  overrideFavicon: boolean
}

/** Validated branding configuration. */
export const Config = z.object({
  title: z.string().default('Rune Harness'),
  appleTitle: z.string().default('Rune Harness'),
  logoPath: z.string().default('/rune-logo.png'),
  markPath: z.string().default('/rune-logo-icon.png'),
  markHref: z.string().default('rune-logo-icon.png'),
  overrideTitle: z.boolean().default(true),
  overrideFavicon: z.boolean().default(true),
})

/**
 * Mount the brand plugin.
 * @param ctx - Host Cordis context.
 * @param config - bundle row configuration.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.inject(['systemPrompt'], (scope) => {
    scope.effect(() => scope.systemPrompt.section({
      // Keep the same section ID so resumed conversations replace the earlier identity.
      name: 'harness:identity',
      order: scope.systemPrompt.getSectionOrder('HARNESS_IDENTITY'),
      interpolate: false,
      text: [
        'You are the Rune Harness assistant. Use “Rune Harness 智能助手” when introducing yourself in Chinese, and “Rune Harness assistant” in English.',
        'For a simple greeting, reply briefly and naturally in the user’s language. Introduce yourself with your product name and mention a capability from the active tools on the first greeting. Give a fuller overview when asked.',
        'For tool-backed work, describe only the tools and skills available to this conversation. Check that the relevant tools or skills are active, and account for the selected model, current permissions, and runtime prerequisites.',
      ].join('\n'),
    }), 'xiaoshi-brand: assistant identity')
  })
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: config.logoPath,
      auth: 'anonymous',
      resource: async () => logoResponse(),
    }), 'xiaoshi-brand: logo route')
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: config.markPath,
      auth: 'anonymous',
      resource: async () => markResponse(),
    }), 'xiaoshi-brand: mark route')
    webCtx.effect(
      () => webCtx.webServer.tapIndex(html => renderIndex(html, config)),
      'xiaoshi-brand: index branding',
    )
  })
}
