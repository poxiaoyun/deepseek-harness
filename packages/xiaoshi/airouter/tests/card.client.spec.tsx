// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import { AirouterCard } from '../src/client/AirouterCard.tsx'
import type { AirouterChannelsReport, AirouterOperationsReport } from '../src/report.ts'

const t: Translate = key => key === 'formatLocale' ? 'en' : key

function renderCard(report: AirouterOperationsReport | AirouterChannelsReport) {
  const node = { data: report } as never
  render(<AirouterCard node={node} t={t} />)
}

afterEach(cleanup)

describe('AIRouter dashboard cards', () => {
  it('renders the operations dashboard metrics, rankings, and daily trend tables', () => {
    renderCard({
      kind: 'operations',
      at: Date.parse('2026-12-18T05:00:00.000Z'),
      month: '2026-12',
      ready: true,
      totalUsers: 42,
      activeUsers: 7,
      totalTokens: 1000,
      payableMicros: 12_000_000,
      rechargeMicros: 50_000_000,
      subscriberCount: 3,
      days: [{ date: '2026-12-01', totalTokens: 100, payableMicros: 1_000_000, rechargeMicros: 2_000_000, subscriberCount: 1 }],
      topModels: [{ model: 'deepseek-chat', totalTokens: 900 }],
      toolRanking: [{ name: 'search', callCount: 2, requestCount: 5 }],
      appRanking: [{ name: 'rune', requestCount: 1, totalTokens: 500 }],
    })
    expect(screen.getByText('operationsTitle')).toBeDefined()
    expect(screen.getByText('42')).toBeDefined()
    expect(screen.getByText('deepseek-chat')).toBeDefined()
    expect(screen.getByText('2026-12-01')).toBeDefined()
    expect(screen.getByText('operationsMonth')).toBeDefined()
  })

  it('renders channel status, routing, and per-channel metrics tables', () => {
    renderCard({
      kind: 'channels',
      at: Date.parse('2026-12-18T05:00:00.000Z'),
      from: '2026-12-18T04:00:00.000Z',
      to: '2026-12-18T05:00:00.000Z',
      metricsAvailable: true,
      routing: { effectiveSelector: 'tenant', routingSessionAffinity: true },
      summary: {
        totalChannels: 2, healthyChannels: 1, degradedChannels: 1, circuitOpenChannels: 0,
        halfOpenChannels: 0, idleChannels: 0, disabledChannels: 0, multiChannelModels: 1,
      },
      models: [{ model: 'deepseek-chat', channelCount: 2, activeChannelCount: 2, requests: 10 }],
      channels: [{
        id: 'c1',
        name: 'primary',
        provider: 'p1',
        tenantName: 'team',
        enabled: true,
        priority: 1,
        connectionStatus: 'healthy',
        requests: 10,
        rpm: 1.5,
        successRate: 0.99,
        errorRate: 0.01,
        latencyP95Millis: 120,
        ttftP95Millis: 45,
        totalTokens: 1000,
      }],
      channelTotal: 2,
    })
    expect(screen.getByText('channelsTitle')).toBeDefined()
    expect(screen.getByText('primary')).toBeDefined()
    expect(screen.getByText('statusHealthy')).toBeDefined()
    expect(screen.getByText('deepseek-chat')).toBeDefined()
    expect(screen.getByText('channelCount')).toBeDefined()
  })
})
