/** The resource card replays in Chat and reloads the selected metric and time range. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createAssistantMessage, createToolResultMessage, createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION, Session, type SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-title'
import { launchWebScaffold, seedSession } from './scaffold.ts'

const scope = { tenant: 'demo', cluster: 'development', workspace: 'lab', instance: 'ubuntu-dev' }
const end = '2026-12-10T08:00:00.000Z'

function metric(name: string, start: string, latest: number) {
  return {
    name, unit: 'percent', aggregation: 'avg', status: 'ok', latest, latestAt: end,
    sampleCount: 3, min: 4, max: latest, average: 10,
    trend: [[start, 4], [new Date((Date.parse(start) + Date.parse(end)) / 2).toISOString(), 8], [end, latest]],
  }
}

function monitoringFixture(): string {
  const start = '2026-12-09T08:00:00.000Z'
  const session = Session.create(brandString<SessionId>('monitoring-source'))
  session.append('turn/start', { turn: 1 })
  const input = session.append('user/message', createUserMessage({
    source: { kind: 'user' }, content: [{ type: 'text', text: '查看 Ubuntu 实例资源监控' }],
  }), { surfaceOp: 'append' })
  session.append('session/title', { title: 'Ubuntu 实例监控', messageSeqs: [input.seq], source: { kind: 'fallback' } })
  session.append('step/start', { turn: 1, step: 1 })
  const name = 'xiaoshi_monitor'
  const callId = brandString<ToolCallId>('monitor-instance')
  const listId = brandString<ToolCallId>('list-instances')
  const list = { id: listId, name: 'xiaoshi_call', arguments: JSON.stringify({ action: 'apps.instance.list' }) }
  const args = JSON.stringify({ instance: scope.instance })
  const source = { provider: 'deepseek-official', model: 'deepseek-v4-flash' }
  session.append('assistant/message', {
    turn: 1, step: 1, stream: [],
    message: createAssistantMessage({ source, content: [
      { type: 'tool-call', ...list }, { type: 'tool-call', id: callId, name, arguments: args },
    ] }),
  }, { surfaceOp: 'append' })
  const listed = session.append('tool/call', { turn: 1, step: 1, callId: listId, name: list.name, arguments: list.arguments })
  session.append('tool/result', {
    turn: 1, step: 1,
    message: createToolResultMessage({ callId: listId, content: [{ type: 'text', text: 'Instance list' }], isError: false }),
    meta: { kind: 'rune-business-result', report: {
      kind: 'list', title: '应用实例', owner: 'member', tenant: scope.tenant, origin: 'http://127.0.0.1:1',
      scope: { cluster: scope.cluster, workspace: scope.workspace }, at: Date.parse(end),
      rows: [{ name: 'Ubuntu 开发环境', detail: 'ubuntu-dev · system/ubuntu', state: 'Running', instance: scope.instance }],
    } },
  }, { surfaceOp: 'append', sourceEventSeqs: [listed.seq] })
  const call = session.append('tool/call', { turn: 1, step: 1, callId, name, arguments: args })
  session.append('tool/result', {
    turn: 1, step: 1,
    message: createToolResultMessage({ callId, content: [{ type: 'text', text: 'Resource monitoring summary' }], isError: false }),
    meta: {
      kind: 'rune-resource-monitoring', report: { scope, window: { start, end, step: '900s', minutes: 1440 },
        metrics: [metric('cpu', start, 42), metric('memory', start, 28),
          { name: 'accelerator', unit: 'percent', aggregation: 'avg', status: 'no_data', sampleCount: 0 }] },
    },
  }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('step/start', { turn: 1, step: 2 })
  session.append('assistant/message', {
    turn: 1, step: 2, stream: [], message: createAssistantMessage({ source,
      content: [{ type: 'text', text: '已查询实例的 CPU 和内存使用情况。' }],
    }),
  }, { surfaceOp: 'append' })
  session.append('step/end', { turn: 1, step: 2 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  return [JSON.stringify({ type: 'session', version: SESSION_FORMAT_VERSION, id: '{{sessionId}}',
    cwd: '{{cwd}}', createdAt: 0, isSeeded: false, delegationDepth: 0 }), ...session.snapshotEvents().map(row => JSON.stringify(row)), ''].join('\n')
}

it('renders the recorded chart outside the process disclosure and refreshes the same instance', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rune-monitoring-'))
  const patch = join(directory, 'desktop.patch.yml')
  await writeFile(patch, [
    '- id: xiaoshi-iam-auth', '  config:', '    mode: desktop', '    apiserverUrl: http://127.0.0.1:1',
    '- id: xiaoshi-airouter', '  config:', '    apiserverUrl: http://127.0.0.1:1',
    '- id: xiaoshi-platform-management', '  config:', '    apiserverUrl: http://127.0.0.1:1',
  ].join('\n'))
  const scaffold = await launchWebScaffold({ deepSeekMissingCredential: true, extraOverlayPath: patch })
  const browser = await chromium.launch()
  try {
    const session = await seedSession(scaffold, monitoringFixture(), 'rune-monitoring')
    const page = await browser.newPage({ viewport: { width: 1280, height: 880 }, locale: 'zh-CN' })
    await page.addInitScript((tenant) => {
      Object.assign(window, { dshDesktop: {
        protocolVersion: 1, xiaoshiIdentity: () => ({ signedIn: true, user: { name: 'member' }, tenant }),
      } })
    }, { id: scope.tenant, name: 'Demo' })
    const requests: unknown[] = []
    await page.route('**/xiaoshi-platform/monitoring', async (route) => {
      const { payload, rpcId } = route.request().postDataJSON() as { payload: { rangeMinutes: number }; rpcId: string }
      requests.push(payload)
      const minutes = payload.rangeMinutes
      const start = new Date(Date.parse(end) - minutes * 60_000).toISOString()
      await route.fulfill({ json: { type: 'server-response', rpcId, result: { ok: true, value: {
        scope, window: { start, end, step: '38s', minutes }, metrics: [metric('memory', start, minutes === 60 ? 22.5 : 34)],
      } } } })
    })
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    const group = page.locator('[data-row-key^="workspace:"]').first()
    if (await group.getAttribute('aria-expanded') !== 'true') await group.click()
    await page.locator(`[data-row-key="session:${session}"]`).click()
    const card = page.getByRole('region', { name: '资源监控', exact: true })
    const cpu = card.getByRole('slider', { name: 'CPU趋势' })
    await cpu.waitFor()
    expect(await card.getByText('42%', { exact: true }).count()).toBeGreaterThan(0)
    await cpu.press('Home')
    expect(await cpu.getAttribute('aria-valuetext')).toMatch(/4%$/)
    await card.getByRole('button', { name: 'GPU / 加速卡', exact: true }).click()
    await card.getByText('该时间范围内暂无采样', { exact: true }).waitFor()
    await card.getByRole('button', { name: '内存', exact: true }).click()
    await card.getByRole('slider', { name: '内存趋势' }).waitFor()
    expect(requests).toEqual([])
    const timeRange = card.getByRole('combobox', { name: '时间范围' })
    await timeRange.selectOption('60')
    await card.getByText('22.5%', { exact: true }).first().waitFor()
    expect(requests).toEqual([{ scope, rangeMinutes: 60, metrics: ['memory'] }])
    await timeRange.selectOption('1440')
    await card.getByText('34%', { exact: true }).first().waitFor()
    expect(requests.at(-1)).toEqual({ scope, rangeMinutes: 1440, metrics: ['memory'] })
    const lightScreenshot = process.env['RUNE_MONITORING_LIGHT_SCREENSHOT']
    if (lightScreenshot !== undefined) await card.screenshot({ path: lightScreenshot })
    const collapseSidebar = page.getByRole('button', { name: '收起侧边栏', exact: true })
    if (await collapseSidebar.isVisible()) await collapseSidebar.click()
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 720, height: 740 })
    await page.locator('body[data-ds-dark-theme]').waitFor()
    expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    const screenshot = process.env['RUNE_MONITORING_SCREENSHOT']
    if (screenshot !== undefined) await card.screenshot({ path: screenshot })
    const list = page.getByRole('region', { name: '应用实例', exact: true })
    await list.getByRole('button', { name: '查看监控' }).click({ timeout: 6000 })
    await list.getByRole('slider', { name: '内存趋势' }).waitFor({ timeout: 6000 })
    expect(requests.at(-1)).toEqual({ scope, rangeMinutes: 1440 })
    if (process.env['RUNE_REDESIGN_CAPTURE'] === '1') {
      await page.setViewportSize({ width: 720, height: 1050 })
      await list.evaluate((element) => { element.scrollIntoView({ block: 'center' }) })
      await list.screenshot({ path: '.artifacts/rune-task-monitor.png', animations: 'disabled' })
    }
    await list.getByRole('button', { name: '收起监控' }).click()
  } finally {
    await browser.close()
    await scaffold.close()
    await rm(directory, { recursive: true, force: true })
  }
})
