import { describe, expect, it } from 'vitest'
import { channelWindow, operationsMonth, pickChannels, pickOperations } from '../src/dashboards.ts'
import { channelsReport, operationsReport, presentation } from '../src/presentation.ts'
import { AIROUTER_PRESENTATION, isAirouterReport } from '../src/report.ts'

describe('AIRouter dashboard windows', () => {
  it('defaults the operations month to UTC+8 and validates explicit months', () => {
    expect(operationsMonth({}, Date.parse('2026-12-31T16:30:00.000Z'))).toBe('2027-01')
    expect(operationsMonth({ month: '2026-10' }, 0)).toBe('2026-10')
    expect(() => operationsMonth({ month: '2026-13' })).toThrow('YYYY-MM')
    expect(() => operationsMonth({ month: 202610 })).toThrow('YYYY-MM')
  })

  it('resolves sliding and custom channel windows within seven days', () => {
    const now = Date.parse('2026-12-18T05:00:00.000Z')
    expect(channelWindow({}, now)).toEqual({
      from: '2026-12-18T04:00:00.000Z',
      to: '2026-12-18T05:00:00.000Z',
    })
    expect(channelWindow({ range: '24h', model: ' deepseek ' }, now)).toEqual({
      from: '2026-12-17T05:00:00.000Z',
      to: '2026-12-18T05:00:00.000Z',
      model: 'deepseek',
    })
    expect(channelWindow({ from: '2026-12-17T00:00:00Z', to: '2026-12-18T00:00:00Z' }, now).from)
      .toBe('2026-12-17T00:00:00.000Z')
    expect(() => channelWindow({ from: '2026-12-17T00:00:00Z' }, now)).toThrow('together')
    expect(() => channelWindow({ from: 'bad', to: '2026-12-18T00:00:00Z' }, now)).toThrow('ISO')
    expect(() => channelWindow({ from: '2026-12-18T00:00:00Z', to: '2026-12-17T00:00:00Z' }, now)).toThrow('later')
    expect(() => channelWindow({ range: '8d' }, now)).toThrow('range')
    expect(() => channelWindow({ from: '2026-12-01T00:00:00Z', to: '2026-12-18T00:00:00Z' }, now)).toThrow('7 days')
  })

  it('bounds operations rankings and trends into a valid report card', () => {
    const raw = {
      month: '2026-11',
      ready: true,
      from: '2026-11-01T00:00:00.000Z',
      totalUsers: 42,
      activeUsers: 7,
      totalTokens: 1000,
      payableMicros: 12_000_000,
      rechargeMicros: 50_000_000,
      subscriberCount: 3,
      days: Array.from({ length: 70 }, (_, index) => ({ date: `2026-11-${String((index % 28) + 1).padStart(2, '0')}`, totalTokens: index })),
      topModels: Array.from({ length: 12 }, (_, index) => ({ model: `m${index}`, totalTokens: index })),
      toolRanking: [{ name: 'search', callCount: 2, requestCount: 5 }],
      appRanking: [{ name: 'app', requestCount: 1, totalTokens: 9 }],
    }
    const picked = pickOperations(raw, '2026-12')
    expect(picked).toBeDefined()
    expect(picked?.days).toHaveLength(62)
    expect(picked?.topModels).toHaveLength(10)
    expect(picked?.month).toBe('2026-11')
    expect(pickOperations('not-an-object', '2026-12')).toBeUndefined()
    const report = operationsReport(picked)
    expect(report).toBeDefined()
    expect(isAirouterReport(report)).toBe(true)
    const meta = presentation(report) as { kind: string; report: unknown } | null
    expect(meta?.kind).toBe(AIROUTER_PRESENTATION)
  })

  it('projects channels, caps rows, and validates the report card', () => {
    const raw = {
      from: '2026-12-18T04:00:00.000Z',
      to: '2026-12-18T05:00:00.000Z',
      metricsAvailable: true,
      routing: { effectiveSelector: 'tenant', routingSessionAffinity: true, preferredProviders: ['p1'] },
      summary: { totalChannels: 51, healthyChannels: 48, multiChannelModels: 4 },
      models: Array.from({ length: 60 }, (_, index) => ({
        model: `m${index}`, channelCount: 2, activeChannelCount: 1, requests: index,
      })),
      channels: Array.from({ length: 60 }, (_, index) => ({
        id: `c${index}`,
        name: `channel ${index}`,
        provider: 'p1',
        enabled: true,
        priority: index,
        connectionStatus: index === 0 ? 'healthy' : 'degraded',
        requests: index,
        successRate: 0.9,
        latencyP95Millis: 120,
      })),
    }
    const window = { from: raw.from, to: raw.to }
    const picked = pickChannels(raw, window)
    expect(picked).toBeDefined()
    expect(picked?.channels).toHaveLength(50)
    expect(picked?.models).toHaveLength(50)
    expect(picked?.channelTotal).toBe(60)
    expect(picked?.routing.preferredProviders).toEqual(['p1'])
    expect(picked?.summary.healthyChannels).toBe(48)
    const report = channelsReport(picked)
    expect(report).toMatchObject({ channelTotal: 60 })
    expect(isAirouterReport(report)).toBe(true)
    expect(presentation(report)).toMatchObject({ kind: AIROUTER_PRESENTATION })
  })
})
