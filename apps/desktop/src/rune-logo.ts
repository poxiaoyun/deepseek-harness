/** Desktop-owned Rune logo: one saved override over the packaged brand assets. */

import { mkdir, open, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { nativeImage } from 'electron'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import type { RuneLogoState } from './welcome-api.ts'

const MAX_BYTES = 4 * 1024 * 1024
const MAX_IMAGE_EDGE = 4096
const ASSET_EDGE = 1024
const assetNames = new Map([
  ['/rune-logo.png', 'rune-logo.png'],
  ['/rune-logo-icon.png', 'xiaoshi-mark.png'],
])

/**
 * Read one user-chosen image and re-encode it as a bounded PNG.
 * @param path - absolute path of the selected PNG or JPEG.
 * @returns the normalized PNG bytes.
 */
async function normalizeLogo(path: string): Promise<Buffer> {
  const file = await open(path, 'r')
  let image
  try {
    const { size } = await file.stat()
    if (size < 1 || size > MAX_BYTES) throw new Error('Invalid logo size')
    const input = Buffer.alloc(size)
    const { bytesRead } = await file.read(input, 0, size, 0)
    if (bytesRead !== size) throw new Error('Logo changed while reading')
    const png = input.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    const jpeg = input[0] === 255 && input[1] === 216 && input[2] === 255
    if (!png && !jpeg) throw new Error('Unsupported logo format')
    image = nativeImage.createFromBuffer(input)
  } finally {
    await file.close()
  }
  const { width, height } = image.getSize()
  const edge = Math.max(width, height)
  if (image.isEmpty() || edge > MAX_IMAGE_EDGE) throw new Error('Invalid logo dimensions')
  if (edge > ASSET_EDGE) image = image.resize(width >= height ? { width: ASSET_EDGE } : { height: ASSET_EDGE })
  return image.toPNG()
}

/**
 * Store one desktop-owned image and serve it to both Electron documents.
 * @param userData - Electron user data directory holding the saved override.
 * @param assetsDir - directory carrying the packaged `rune-logo.png` and `xiaoshi-mark.png`.
 * @returns the logo state reader, the save and reset operations, and the protocol responder.
 */
export async function createRuneLogo(userData: string, assetsDir: string) {
  const path = join(userData, 'desktop', 'rune-logo.png')
  let replacement: Uint8Array | undefined = await readFile(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') console.warn('Rune logo: could not read the saved image')
    return undefined
  })
  const assets = new Map(await Promise.all([...assetNames].map(async ([route, asset]) =>
    [route, await readFile(join(assetsDir, asset))] as const)))
  let revision = 0
  const state = (): RuneLogoState => ({ revision, customized: replacement !== undefined })
  return {
    state,
    async save(source: string): Promise<RuneLogoState> {
      const image = await normalizeLogo(source)
      await mkdir(dirname(path), { recursive: true, mode: 0o700 })
      await writeFileAtomic(path, image, { mode: 0o600 })
      replacement = image
      revision++
      return state()
    },
    async reset(): Promise<RuneLogoState> {
      await rm(path, { force: true })
      replacement = undefined
      revision++
      return state()
    },
    response(pathname: string): Response | undefined {
      const fallback = assets.get(pathname)
      if (fallback === undefined) return undefined
      return new Response(new Uint8Array(replacement ?? fallback), {
        headers: { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
      })
    },
  }
}
