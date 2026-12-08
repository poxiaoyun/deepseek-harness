import { defineConfig } from 'tsdown'

const entry = (path: string) => ({
  entry: [path],
  outDir: 'lib',
  format: ['esm'] as const,
  platform: 'node' as const,
  target: 'es2024' as const,
  fixedExtension: false,
  dts: false,
  clean: false,
})

/** Build self-contained Loader entries so the package needs no private chunks. */
export default defineConfig([
  entry('lib/types/index.js'),
  entry('lib/types/provider-row.js'),
  // `exports["./catalog-adapter"]` resolves to `lib/catalog-adapter.js`, so this entry must be bundled.
  entry('lib/types/catalog-adapter.js'),
])
