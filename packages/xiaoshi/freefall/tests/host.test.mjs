import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'

const cli = createRequire(new URL('../../../../apps/cli/package.json', import.meta.url))
const native = new URL('../native/rune-freefall-driver', import.meta.url)
test('Desktop CLI resolves, mounts, dispatches and unloads Freefall with the native tool registry', {
  skip: process.platform !== 'darwin' || !existsSync(native),
}, async () => {
  const { Context } = await import('../../../../vendor/cordis/lib/index.js')
  const { default: Tools } = await import('../../../core/tools/lib/index.js')
  const registry = await import('../../../core/tool-registry-native/lib/index.js')
  const plugin = await import(pathToFileURL(cli.resolve('@xiaoshiai/dsh-freefall')).href)
  const ctx = new Context()
  try {
    ctx.provide('profileContext', { name: 'desktop' })
    ctx.provide('systemPrompt', { tools() {} })
    ctx.provide('userQuestions', { ask: async () => ({ answers: [] }) })
    await ctx.plugin(Tools)
    await ctx.plugin(registry)
    const fiber = await ctx.plugin(plugin)
    const batch = await ctx.tools.execute({
      calls: [{ type: 'tool-call', id: 'health', name: 'rune_desktop', arguments: '{"action":"status"}' }],
      signal: AbortSignal.timeout(5000),
    })
    assert.equal(batch.results[0].result.value?.version, 1)
    await fiber.dispose()
    assert.equal(ctx.tools.get('rune_desktop'), undefined)
  } finally {
    await ctx.fiber.dispose()
  }
})
