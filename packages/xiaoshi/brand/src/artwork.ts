/**
 * The packaged Rune artwork, served as long-lived immutable responses.
 *
 * Kept apart from the plugin entry so the entry exports only what the Loader
 * loads; the package's own tests import this module directly.
 *
 * @module
 */

import { readFileSync } from 'node:fs'

const LOGO = readFileSync(new URL('../assets/rune-logo.png', import.meta.url))
const MARK = readFileSync(new URL('../assets/xiaoshi-mark.png', import.meta.url))

/**
 * Wrap PNG bytes in a long-lived immutable response.
 * @param bytes - packaged artwork.
 * @returns a cacheable image response.
 */
function imageResponse(bytes: Buffer): Response {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type': 'image/png',
      'content-length': String(bytes.byteLength),
      'cache-control': 'public, max-age=86400, immutable',
    },
  })
}

/**
 * A cacheable image response for the packaged logo.
 * @returns the full logo with its wordmark.
 */
export function logoResponse(): Response {
  return imageResponse(LOGO)
}

/**
 * A cacheable image response for the packaged mark-only artwork.
 * @returns the mark without a wordmark.
 */
export function markResponse(): Response {
  return imageResponse(MARK)
}
