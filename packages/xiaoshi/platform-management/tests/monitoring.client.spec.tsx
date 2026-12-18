// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import { MonitoringView } from '../src/client/MonitoringCard.tsx'
import type { MonitoringReading } from '../src/monitoring-report.ts'

afterEach(cleanup)

const start = '2026-12-18T10:00:00Z'
const end = '2026-12-18T11:00:00Z'
const t: Translate = key => key === 'formatLocale' ? 'zh-CN' : key

function reading(name: string, unit: string, min: number, max: number): MonitoringReading {
  return {
    name, unit, aggregation: 'sum', status: 'ok', sampleCount: 2, min, max, average: (min + max) / 2,
    latest: max, latestAt: end, trend: [[start, min], [end, max]],
  }
}

it('distinguishes memory size, utilization and network byte rates across the chart and readout', () => {
  const call = vi.fn()
  render(<MonitoringView connection={{ rpc: { call } }} t={t} initial={{
    scope: { tenant: 'team', cluster: 'dev', workspace: 'lab', instance: 'demo' },
    window: { start, end, step: '60s', minutes: 60 },
    metrics: [
      reading('memoryBytes', 'bytes', 512 * 1024 ** 2, 1024 ** 3),
      reading('networkRx', 'bytes/s', 0, 1536),
      reading('networkTx', 'bytes/s', 0.001, 1024 ** 2),
      reading('memory', 'percent', 10, 25),
    ],
  }} />)
  const sample = () => screen.getByRole('slider').getAttribute('aria-valuetext')
  expect(sample()).toContain('1 GiB')
  expect(screen.getByText('0.5 GiB')).toBeDefined()
  expect(screen.getByText('768 MiB')).toBeDefined()
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home' })
  expect(sample()).toContain('512 MiB')
  fireEvent.click(screen.getByText('networkRx'))
  expect(sample()).toContain('1.5 KiB/s')
  expect(screen.getByText('768 B/s')).toBeDefined()
  fireEvent.click(screen.getByText('networkTx'))
  expect(sample()).toContain('1 MiB/s')
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home' })
  expect(sample()).toContain('0.001 B/s')
  fireEvent.click(screen.getByText('memory'))
  expect(sample()).toContain('25%')
  expect(call).not.toHaveBeenCalled()
})
