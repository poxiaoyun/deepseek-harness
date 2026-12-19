import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync } from 'node:fs'
import { apply, createTool } from '../index.js'
import { invoke } from '../driver.js'

const bundle = 'com.apple.TextEdit'
const control = { role: 'AXTextField', label: 'Notes', enabled: true, actionable: true, element: 1 }
function fixture({ allow = true, vision = false, ask } = {}) {
  const requests = []
  const prompts = []
  const lifetime = new AbortController()
  const exec = { signal: new AbortController().signal, agent: { options: { provider: 'a', model: 'b' } } }
  const services = {
    llm: {
      resolveModelInfo: () => ({ inputModalities: vision ? ['image'] : ['text'] }),
      imageRequestTarget: () => ({}),
    },
    attachments: {
      saveImages: () => [{ width: 1200, height: 600 }], readImageRequest: () => ({ width: 600, height: 300 }),
      saveImage: () => ({ width: 600, height: 300, id: 'stored' }),
    },
  }
  const ctx = {
    get: name => services[name],
    userQuestions: { ask: ({ questions: [question] }) => {
      prompts.push(question)
      if (ask) return ask(question, lifetime)
      return { answers: [{ id: question.id, selected: [allow ? question.intent.approve : '取消'] }] }
    } },
  }
  const tool = createTool(ctx, lifetime.signal, async request => {
    requests.push(request)
    if (request.action === 'observe') return { ok: true, snapshot: 'token', controls: [control], truncated: false }
    if (request.action === 'screenshot') {
      return {
        ok: true, display: 7, data: 'eA==', bounds: [-1200, 0, 1200, 600],
        windows: [{ pid: 9, id: 51, bundle, x: -1200, y: 0, width: 300, height: 200 }],
      }
    }
    return { ok: true }
  })
  return { requests, prompts, tool, exec, run: (action, options = {}) => tool.execute({ action, bundle, ...options }, exec) }
}

test('cancelled or custom approval never reaches the driver', async () => {
  for (const options of [{ allow: false }, { ask: q => ({ answers: [{ id: q.id, selected: [q.intent.approve], custom: 'yes' }] }) }]) {
    const f = fixture(options)
    for (const action of ['observe', 'apps', 'activate']) assert.equal((await f.run(action)).cancelled, true)
    assert.deepEqual(f.requests, [])
  }
})

test('unloading the plugin cancels pending consent', async () => {
  const f = fixture({ ask: (q, lifetime) => {
    lifetime.abort()
    return { answers: [{ id: q.id, selected: [q.intent.approve] }] }
  } })
  await assert.rejects(f.run('observe'), { name: 'AbortError' })
  assert.equal(f.requests.length, 0)
})

test('only a current observation permits a single action by that agent in that app', async () => {
  const f = fixture()
  assert.equal((await f.run('press', { element: 1 })).error, 'stale_target')
  assert.equal((await f.run('observe')).snapshot, undefined)
  assert.equal((await f.tool.execute({ action: 'focus', bundle, element: 1 }, { ...f.exec, agent: {} })).error, 'stale_target')
  assert.equal((await f.run('key', { bundle: 'com.apple.Safari', keys: 'cmd+t' })).error, 'stale_target')
  assert.equal((await f.run('type', { element: 1, text: '测试' })).ok, true)
  assert.match(f.prompts.at(-1).detail, /测试/u)
  assert.deepEqual(f.requests.at(-1), { action: 'type', bundle, element: 1, text: '测试', snapshot: 'token' })
  assert.equal((await f.run('press', { element: 1 })).error, 'stale_target')
  assert.equal(f.requests.length, 2)
})

test('a text-only model never captures pixels, shortcut needs fresh observation', async () => {
  const f = fixture()
  assert.equal((await f.run('screenshot')).error, 'image_unavailable')
  assert.equal(f.requests.length, 0)
  await f.run('observe')
  await f.run('key', { keys: 'cmd+l' })
  assert.deepEqual(f.requests.at(-1), { action: 'key', bundle, keys: 'cmd+l', snapshot: 'token' })
})

test('rescaled screenshot supports negative display origin and rejects points outside the target window', async () => {
  const f = fixture({ vision: true })
  const result = await f.run('screenshot', { display: 7 })
  const content = f.tool.output.render({}, result)
  assert.equal(content[1].attachment.id, 'stored')
  assert.doesNotMatch(content[0].text, /eA==|pid|stored/u)
  assert.equal((await f.run('click', { x: 151, y: 20 })).error, 'stale_target')
  assert.equal((await f.run('scroll', { x: 120, y: 20, dy: -5 })).ok, true)
  assert.equal(f.requests.at(-1).window.id, 51)
  assert.equal(f.requests.at(-1).width, 600)
  assert.equal(f.requests.at(-1).height, 300)
})

test('rejects self-control and arbitrary commands', async () => {
  const f = fixture()
  assert.equal((await f.run('activate', { bundle: 'cn.xiaoshiai.rune.harness.dev.123' })).ok, false)
  assert.equal((await f.run('shell')).ok, false)
  assert.equal(f.requests.length, 0)
})

test('real native process checks permissions and rejects malformed or protected targets without sending input', {
  skip: !existsSync(new URL('../native/rune-freefall-driver', import.meta.url)),
}, async () => {
  const signal = AbortSignal.timeout(10000)
  const status = await invoke({ action: 'status' }, signal)
  assert.equal(status.version, 1)
  assert.equal(typeof status.accessibility, 'boolean')
  assert.equal(typeof status.screenRecording, 'boolean')
  for (const args of [{ action: 'shell' }, { action: 'observe', bundle: 'com.apple.SecurityAgent' }, { action: 'type' }]) {
    assert.equal((await invoke(args, signal)).ok, false)
  }
})

test('registers a desktop-only tool and removes it on unload', () => {
  let tool
  let dispose
  const ctx = {
    get: () => ({ name: 'web' }),
    effect: effect => { dispose = effect() },
    tools: { register: value => { tool = value; return () => { tool = undefined } } },
  }
  apply(ctx)
  assert.equal(tool, undefined)
  ctx.get = () => ({ name: 'desktop' })
  apply(ctx)
  if (process.platform === 'darwin') {
    assert.equal(tool.name, 'rune_desktop')
    dispose()
  }
  assert.equal(tool, undefined)
})

test('expiry during approval prevents dispatch', async () => {
  const original = Date.now
  let time = original()
  Date.now = () => time
  try {
    const f = fixture({ ask: q => {
      time += 121000
      return { answers: [{ id: q.id, selected: [q.intent.approve] }] }
    } })
    await f.run('observe')
    assert.equal((await f.run('press', { element: 1 })).error, 'stale_target')
    assert.equal(f.requests.length, 1)
  } finally { Date.now = original }
})
