// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { registerDictionaries } from '../src/client/locales.ts'
import { GatewaySettings } from '../src/client/platform.tsx'

let labels: Record<string, string> = {}
registerDictionaries((namespace, locale, dictionary) => {
  if (namespace === 'xiaoshiPlatform' && locale === 'zh') labels = dictionary
  return () => {}
})

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('opens the Desktop settings form from the APIServer card and allows retry after a failure', async () => {
  const openStartupSettings = vi.fn<() => Promise<void>>()
    .mockRejectedValueOnce(new Error('window unavailable'))
    .mockResolvedValueOnce(undefined)
  vi.stubGlobal('dshDesktop', { openStartupSettings })
  render(<GatewaySettings
    t={key => labels[key] ?? key}
    connection={{ rpc: { call: vi.fn() } }}
    overview={{ loading: false, error: null, data: { apiserverUrl: 'https://rune.test', apiserverSource: 'env' } }}
  />)

  expect(screen.getByText('https://rune.test')).toBeTruthy()
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.queryByRole('button', { name: '刷新' })).toBeNull()
  const settings = screen.getByRole('button', { name: 'APIServer 设置' })
  fireEvent.click(settings)
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', labels['gatewaySettingsFailed'])
  fireEvent.click(settings)
  await waitFor(() => { expect(settings).toHaveProperty('disabled', false) })
  expect(openStartupSettings).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('alert')).toBeNull()
})
