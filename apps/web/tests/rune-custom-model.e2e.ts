/** The Rune desktop composition adds a model and routes it with its own credential. */
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFailed, onTestFinished, vi } from 'vitest'
import { captureStableAria, compareOrRefreshGolden, launchWebScaffold, seedSession, webSnapshotMode } from './scaffold.ts'
import { openSettings, saveFailureShot, ZH_BROWSER_LOCALE } from './support.ts'

const fixture = fileURLToPath(new URL('../../../snapshots/web/fresh-round-trip/session.v3.jsonl', import.meta.url))
const expected = fileURLToPath(new URL('./expected/models-settings/rune-custom.expected.md', import.meta.url))
const mode = webSnapshotMode()

it.skipIf(mode === 'record')('routes the Rune model picker to separate custom and AIRouter keys', async () => {
  const root = await mkdtemp(join(tmpdir(), 'rune-custom-model-'))
  const requests: { path: string; auth: string | undefined }[] = []
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    requests.push({ path, auth: request.headers.authorization })
    const json = (value: unknown): void => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(value))
    }
    if (path === '/api/iam/current/profile') return json({ name: 'member' })
    if (path === '/api/iam/current/tenants') return json([{ id: 'team', enabled: true }])
    if (path === '/api/airouter/v2/tenants/team/me/models') return json({ models: [{ id: 'platform-model', metadata: { visibility: 'public' } }] })
    if (path === '/api/airouter/v2/tenants/team/me/tokens') return json({
      tokens: [{ id: 'rune-token', enabled: true }], totalPages: 1,
    })
    if (path === '/api/airouter/v2/tenants/team/me/tokens/rune-token/secret') return json({ apiKey: 'fixture-rune-key' })
    if (path === '/custom/v1/models') return json({ data: [{ id: 'custom-model', name: 'Custom Fixture' }] })
    if (path === '/custom/v1/chat/completions' || path === '/api/airouter-data/v1/chat/completions') {
      request.resume()
      const reply = path.startsWith('/custom/') ? 'Reply from custom' : 'Reply from AIRouter'
      response.setHeader('content-type', 'text/event-stream')
      response.end([
        `data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant', content: reply }, index: 0, finish_reason: null }] })}`,
        'data: {"choices":[{"delta":{},"index":0,"finish_reason":"stop"}]}',
        'data: [DONE]', '',
      ].join('\n\n'))
      return
    }
    response.writeHead(404).end()
  })
  onTestFinished(async () => {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => { resolve() }))
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  vi.stubEnv('XIAOSHI_APISERVER_URL', origin)
  const patch = join(root, 'desktop.patch.yml')
  await writeFile(patch, '- id: xiaoshi-iam-auth\n  config:\n    mode: desktop\n')
  const scaffold = await launchWebScaffold({ extraOverlayPath: patch, deepSeekMissingCredential: true })
  onTestFinished(() => scaffold.close())
  const session = await seedSession(scaffold, await readFile(fixture, 'utf8'), 'rune-custom-model')
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE, viewport: { width: 1280, height: 840 } })
  await page.addInitScript(() => {
    Object.assign(window, { dshDesktop: { protocolVersion: 1, xiaoshiIdentity: () => ({ signedIn: false }) } })
  })
  onTestFailed(() => saveFailureShot(page, 'rune-custom-model'))
  await page.goto(scaffold.authenticatedUrl)
  await openSettings(page, 'zh')
  const settings = page.getByRole('dialog', { name: '设置', exact: true })
  await settings.getByRole('button', { name: '模型', exact: true }).click()
  await settings.getByRole('button', { name: '添加模型', exact: true }).click()
  const add = page.getByRole('dialog', { name: '添加模型', exact: true })
  await compareOrRefreshGolden(expected, await captureStableAria(page, '[role="dialog"][aria-label="添加模型"]', scaffold.workspaceCwd), mode)
  await add.getByRole('textbox', { name: 'API 地址', exact: true }).fill(`${origin}/custom/v1`)
  await add.getByLabel('API 密钥', { exact: true }).fill('fixture-custom-key')
  await add.getByRole('button', { name: '测试连接', exact: true }).click()
  await add.getByText(/连接成功/).waitFor()
  expect(await add.getByLabel('模型 ID', { exact: true }).inputValue()).toBe('custom-model')
  expect(requests).toContainEqual({ path: '/custom/v1/models', auth: 'Bearer fixture-custom-key' })
  await add.getByRole('button', { name: '保存', exact: true }).click()
  await add.waitFor({ state: 'detached' })
  await settings.getByText('Custom Fixture', { exact: true }).waitFor()
  expect(await settings.getByText('fixture-custom-key', { exact: false }).count()).toBe(0)
  await page.keyboard.press('Escape')
  await settings.waitFor({ state: 'detached' })

  const signIn = await scaffold.hostFetch('/xiaoshi-iam/browserLogin', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: 'fixture', method: 'browserLogin', payload: { token: 'fixture', tenant: 'team' } }),
  })
  expect(await signIn.json()).toMatchObject({ result: { ok: true, value: { signedIn: true, tenant: { id: 'team' } } } })
  const group = page.locator('[data-row-key^="workspace:"]').first()
  if (await group.getAttribute('aria-expanded') !== 'true') await group.click()
  await page.locator(`[data-row-key="session:${session}"]`).click()
  const picker = page.getByRole('button', { name: /^请?选择模型/ })
  const composer = page.locator('[data-composer-input]').first()
  const chooseAndSend = async (providerLabel: string, model: string, reply: string): Promise<void> => {
    await picker.click()
    const provider = page.getByRole('group', { name: providerLabel, exact: true })
    await provider.getByRole('menuitemradio', { name: new RegExp(model) }).click()
    await expect.poll(() => picker.getAttribute('aria-label')).toContain(model)
    const settled = scaffold.whenTurnSettled(20_000)
    await composer.fill(`Give a greeting using ${model}`)
    await composer.press('Enter')
    await settled
    await expect.poll(() => page.getByText(reply, { exact: true }).count(), {
      message: JSON.stringify(requests.map(request => request.path)),
    }).toBe(1)
  }
  await chooseAndSend('自定义模型', 'Custom Fixture', 'Reply from custom')
  await expect.poll(() => scaffold.ctx.agentDefaultModel.currentSelection().model).toBe('custom-model')
  await chooseAndSend('模型网关', 'platform-model', 'Reply from AIRouter')
  expect(requests).toContainEqual({ path: '/custom/v1/chat/completions', auth: 'Bearer fixture-custom-key' })
  expect(requests).toContainEqual({ path: '/api/airouter-data/v1/chat/completions', auth: 'Bearer fixture-rune-key' })
}, 60_000)
