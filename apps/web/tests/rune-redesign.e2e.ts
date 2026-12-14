/** Rune's workspace and settings share the signed-in tenant and its platform scope. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { expect, it, onTestFailed, onTestFinished } from 'vitest'
import { launchWebScaffold, webSnapshotMode } from './scaffold.ts'
import { connectFreshWorkspaceZh, openSettings, saveFailureShot, ZH_BROWSER_LOCALE } from './support.ts'

it.skipIf(webSnapshotMode() === 'record')('connects Rune quick actions, platform scope and tenant settings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'rune-redesign-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const patch = join(root, 'desktop.patch.yml')
  await writeFile(patch, '- id: xiaoshi-iam-auth\n  config:\n    mode: desktop\n')
  const scaffold = await launchWebScaffold({ extraOverlayPath: patch })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ locale: ZH_BROWSER_LOCALE, viewport: { width: 1280, height: 880 } })
  const tenant = { id: 'team', name: '测试租户', enabled: true }
  const cluster = { id: 'develop', name: '开发集群' }
  const workspace = { id: 'lab', name: '开发空间' }
  let selected = true
  await page.addInitScript((tenant) => {
    Object.assign(window, { dshDesktop: { protocolVersion: 1, xiaoshiIdentity: () => ({ signedIn: true, tenant }) } })
  }, tenant)
  const platform = new Map<string, unknown>([
    ['overview', { apiserverUrl: 'https://rune.test', apiserverSource: 'env', allowWrites: false }],
    ['check', { ok: true, latencyMs: 18, health: { status: 200, body: 'ok' }, version: { gitVersion: 'v1.31.2-rune' } }],
    ['coverage', { signedIn: true, services: [
      { service: 'apps', operations: 28, executable: 28 },
      { service: 'installer', operations: 0, executable: 0 },
      { service: 'cloud', operations: 8, executable: 8 },
    ] }],
    ['billing.quotas', {
      tenantId: tenant.id, observedAt: '2026-12-11T09:30:00Z', refreshAfterMs: 30_000, more: false,
      packages: [{
        id: 'agent-plus-development-package', currency: 'CREDITS', windows: [
          { name: '5h', interval: '5h0m0s', mode: 'from-first-use',
            limit: '1500', used: '500', reserved: '100', remaining: '900',
            nextResetTimestamp: '2026-12-11T14:30:00Z' },
          { name: '1w', interval: '168h0m0s', mode: 'fixed',
            limit: '8000', used: '2000', reserved: '100', remaining: '5900',
            nextResetTimestamp: '2026-12-17T09:30:00Z' },
        ],
      }],
    }],
  ])
  const account = new Map<string, unknown>([
    ['account.scope', { tenantId: tenant.id, username: 'member', tenantName: tenant.name, consoleOrigin: 'https://rune.test' }],
    ['account.overview', {
      account: { billingOpened: true, availableBalance: '120.40', currency: 'CNY' },
      subscription: { planName: 'plus', productId: '1', status: 'active' },
      quota: { creditRemaining: '1800', creditLimit: '4000' },
    }],
    ['keys.list', {
      items: [{ id: 'fixture-key', name: 'Chat key', enabled: true, rateLimitRPM: 600, rateLimitTPM: 2_000_000 }],
      currentKey: { id: 'fixture-key', name: 'Chat key' },
    }],
    ['voice.models', [{ id: 'transcription', name: 'Fixture transcription', transcription: true }]],
    ['voice.transcribe', { text: '将转写结果插入 Rune 对话。' }],
  ])
  await page.route(/\/(xiaoshi-iam|xiaoshi-platform|xiaoshi-airouter)\/[^/]+$/, async (route) => {
    const { method, rpcId, payload } = route.request().postDataJSON() as {
      method: string
      rpcId: string
      payload: unknown
    }
    const [, channel] = new URL(route.request().url()).pathname.split('/').slice(-3, -1)
    let value: unknown
    if (channel === 'xiaoshi-iam') {
      if (method === 'clearPlatformScope') {
        expect(payload).toEqual({ tenantId: tenant.id })
        selected = false
      }
      value = method === 'status' ? { signedIn: true, tenant, user: { name: 'member', displayName: 'Rune 用户' } }
        : method === 'tenants' ? { tenants: [tenant] } : {
          clusters: [cluster],
          workspaces: selected ? [workspace] : [],
          ...(selected ? { cluster: cluster.id, workspace: workspace.id } : {}),
        }
    } else {
      value = (channel === 'xiaoshi-platform' ? platform : account).get(method)
    }
    await route.fulfill({ json: { type: 'server-response', rpcId, result: { ok: true, value: value ?? null } } })
  })
  onTestFailed(() => saveFailureShot(page, 'rune-redesign'))
  const capture = async (name: string): Promise<void> => {
    if (process.env['RUNE_REDESIGN_CAPTURE'] === '1') await saveFailureShot(page, `rune-redesign-${name}`)
  }

  await page.goto(scaffold.authenticatedUrl)
  await connectFreshWorkspaceZh(page, root)
  await page.getByText('你好，我是 Rune Harness 智能助手', { exact: true }).waitFor()
  const shortcuts = page.getByRole('region', { name: '快速开始' })
  await shortcuts.getByText('已连接 测试租户').waitFor()
  expect(await shortcuts.getByRole('button').count()).toBe(4)
  const workspaceChip = page.getByRole('button', { name: '选择工作区' })
  const shortcutsBox = await shortcuts.boundingBox()
  const workspaceBox = await workspaceChip.boundingBox()
  const composerBox = await page.locator('[data-composer-input]').first().boundingBox()
  expect(shortcutsBox).not.toBeNull()
  expect(workspaceBox).not.toBeNull()
  expect(composerBox).not.toBeNull()
  expect(workspaceBox!.y).toBeGreaterThan(shortcutsBox!.y + shortcutsBox!.height - 2)
  expect(composerBox!.y).toBeGreaterThan(workspaceBox!.y)
  await capture('home')
  if (process.env['RUNE_REDESIGN_CAPTURE'] === '1') {
    await page.setViewportSize({ width: 580, height: 800 })
    await capture('home-narrow')
    await page.setViewportSize({ width: 1280, height: 880 })
  }
  const composer = page.locator('[data-composer-input]').first()
  await shortcuts.getByRole('button', { name: /^查看资源监控/ }).click()
  await expect.poll(() => composer.textContent()).toContain('资源')
  await composer.fill('')
  const scopePicker = page.getByRole('button', { name: /^(选择作用域|develop \/ lab)$/ })
  expect(await scopePicker.count()).toBe(0)

  await openSettings(page, 'zh')
  const settings = page.getByRole('dialog', { name: '设置', exact: true })
  await settings.getByRole('button', { name: '平台连接', exact: true }).click()
  await settings.getByText('https://rune.test', { exact: true }).waitFor()
  await settings.getByRole('button', { name: '检查连接', exact: true }).click()
  await settings.getByText(/可达.*18/).waitFor()
  await settings.getByRole('switch').waitFor()
  await settings.getByText('应用实例', { exact: true }).waitFor()
  await settings.getByText('集群与工作空间', { exact: true }).waitFor()
  expect(await settings.getByText('应用安装', { exact: true }).count()).toBe(0)
  expect(await settings.locator('.xs-capability-card').count()).toBe(2)
  await capture('platform')
  if (process.env['RUNE_REDESIGN_CAPTURE'] === '1') {
    await settings.locator('.xs-capability-grid').screenshot({ path: '.artifacts/rune-capabilities.png' })
  }

  await settings.getByRole('button', { name: '账号', exact: true }).click()
  const defaults = settings.getByRole('region', { name: '默认平台作用域' })
  await defaults.getByText('工作空间 · 开发空间').waitFor()
  await capture('account')
  await defaults.getByRole('button', { name: '清除选择' }).click()
  await defaults.getByText('选择集群和工作空间后，后续业务请求会复用。').waitFor()

  await settings.getByRole('button', { name: '套餐与账单', exact: true }).click()
  expect(await settings.getByRole('link', { name: '升级套餐' }).getAttribute('href'))
    .toBe('https://rune.test/console/chatapp/tenants/team/subscribe/1')
  await settings.getByRole('progressbar', { name: '订阅剩余点数' }).waitFor()
  const quotas = settings.getByRole('region', { name: '租户周期额度', exact: true })
  await quotas.getByRole('progressbar', { name: '5 小时额度' }).waitFor()
  expect(await quotas.getByRole('progressbar', { name: '每周额度' }).getAttribute('value')).toBe('0.7375')
  await capture('billing')
  if (process.env['RUNE_REDESIGN_CAPTURE'] === '1') {
    await quotas.screenshot({ path: '.artifacts/rune-billing-windows-light.png', animations: 'disabled' })
  }
  await page.setViewportSize({ width: 420, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('body[data-ds-dark-theme]').waitFor()
  expect(await quotas.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  if (process.env['RUNE_REDESIGN_CAPTURE'] === '1') {
    await quotas.screenshot({ path: '.artifacts/rune-billing-windows-dark.png', animations: 'disabled' })
  }
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 880 })

  await settings.getByRole('button', { name: 'API Key', exact: true }).click()
  await settings.getByRole('region', { name: 'AIRouter 当前使用' }).getByText('Chat key').waitFor()
  await settings.getByText('RPM 600', { exact: true }).waitFor()
  expect(await settings.getByRole('link', { name: '在 Rune Console 管理密钥' }).getAttribute('href'))
    .toBe('https://rune.test/console/chatapp/tenants/team/tokens')
  await capture('keys')

  await settings.getByRole('button', { name: '语音', exact: true }).click()
  await settings.getByRole('tab', { name: '语音转写' }).waitFor()
  const audio = await page.evaluateHandle(() => {
    const files = new DataTransfer()
    files.items.add(new File(['fixture audio'], 'fixture.wav', { type: 'audio/wav' }))
    return files
  })
  await settings.locator('.xs-voice-drop').dispatchEvent('drop', { dataTransfer: audio })
  await audio.dispose()
  await settings.getByRole('button', { name: '语音转写', exact: true }).click()
  await settings.getByRole('textbox', { name: '转写结果' }).waitFor()
  await capture('voice')
  await settings.getByRole('button', { name: '插入草稿', exact: true }).click()
  await settings.waitFor({ state: 'detached' })
  await expect.poll(() => composer.textContent()).toContain('将转写结果插入 Rune 对话。')
  expect(await scopePicker.count()).toBe(0)
}, 60_000)

it.skipIf(webSnapshotMode() === 'record')('switches the Web IAM form between password and API key', async () => {
  const root = await mkdtemp(join(tmpdir(), 'rune-web-iam-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const patch = join(root, 'web.patch.yml')
  await writeFile(patch, [
    '- id: xiaoshi-iam-auth', '  config:', '    mode: web', '    brandTitle: Rune',
    '    allowPassword: true', '    allowApiKey: true', '',
  ].join('\n'))
  const scaffold = await launchWebScaffold({ deepSeekMissingCredential: true, extraOverlayPath: patch })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 420, height: 680 }, colorScheme: 'dark' })
  const response = await page.goto(new URL('/__xiaoshi/iam/login', scaffold.baseUrl).href)
  expect(response?.status()).toBe(200)
  expect(await page.getByRole('heading', { level: 1 }).allTextContents()).toEqual(['登录到 Rune'])
  const username = page.getByLabel('用户名', { exact: true })
  const key = page.locator('input[name="apikey"]')
  await username.waitFor()
  await key.waitFor({ state: 'hidden' })
  await page.locator('label[for="auth-tab-apikey"]').click()
  await key.waitFor()
  await username.waitFor({ state: 'hidden' })
  expect(await key.getAttribute('type')).toBe('password')
  if (process.env['RUNE_REDESIGN_CAPTURE'] === '1') {
    await page.screenshot({ path: '.artifacts/rune-redesign-login.png', animations: 'disabled' })
  }
  await page.locator('label[for="auth-tab-password"]').click()
  await username.waitFor()
}, 60_000)
