/**
 * Index-document rewriting for Rune branding.
 *
 * Kept apart from the plugin entry so the entry exports only what the Loader
 * loads; the package's own tests import this module directly.
 *
 * @module
 */

import type { Config } from './index.ts'

/**
 * Escape text placed inside an HTML attribute or text node.
 * @param value - raw configuration text.
 * @returns the text with the five HTML-significant characters replaced by entities.
 */
export function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Rewrite one index document for Rune branding.
 *
 * Pure and idempotent: it removes the shipped icon links and apple title meta
 * instead of appending a second set, so repeated application cannot grow the
 * document.
 * @param html - the raw index.html body.
 * @param config - brand configuration.
 * @returns the rewritten document.
 */
export function renderIndex(html: string, config: Config): string {
  let out = String(html)
  if (config.overrideTitle) {
    const title = `<title>${escapeHtml(config.title)}</title>`
    if (/<title>[\s\S]*?<\/title>/i.test(out)) {
      out = out.replace(/<title>[\s\S]*?<\/title>/i, title)
    } else {
      out = out.replace(/<\/head>/i, `${title}</head>`)
    }
  }
  if (config.overrideFavicon) {
    out = out
      .replace(/<link[^>]*\brel=["'](?:icon|apple-touch-icon)["'][^>]*>\s*/gi, '')
      .replace(/<meta[^>]*\bname=["']apple-mobile-web-app-title["'][^>]*>\s*/gi, '')
    const href = escapeHtml(config.markHref)
    const tags = [
      `<link rel="icon" type="image/png" href="${href}">`,
      `<link rel="apple-touch-icon" href="${href}">`,
      `<meta name="apple-mobile-web-app-title" content="${escapeHtml(config.appleTitle)}">`,
    ].join('')
    out = out.replace(/<\/head>/i, `${tags}</head>`)
  }
  return out
}
