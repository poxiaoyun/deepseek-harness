// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Welcome } from '../src/client/WelcomePage.tsx'
import { resolveDesktopLocale } from '../src/locale.ts'
import type { WelcomeApi } from '../src/welcome-api.ts'

const html = readFileSync(join(import.meta.dirname, '../renderer/welcome.html'), 'utf8')
afterEach(cleanup)

// jsdom ships the dialog element without its modal methods; the startup editor
// opens itself through showModal().
beforeAll(() => {
  const proto = globalThis.HTMLDialogElement.prototype
  proto.showModal = function showModal(this: HTMLDialogElement): void { this.setAttribute('open', '') }
  proto.close = function close(this: HTMLDialogElement): void { this.removeAttribute('open') }
})

function mount(language = 'zh-CN', overrides: Partial<WelcomeApi> = {}) {
  cleanup()
  const calls = {
    runeLogo: vi.fn<WelcomeApi['runeLogo']>(async () => ({ revision: 3, customized: false })),
    chooseRuneLogo: vi.fn<WelcomeApi['chooseRuneLogo']>(async () => ({ ok: false, reason: 'cancelled' })),
    resetRuneLogo: vi.fn<WelcomeApi['resetRuneLogo']>(async () => ({ ok: true, logo: { revision: 4, customized: false } })),
    startupEnvironment: vi.fn<WelcomeApi['startupEnvironment']>(async () => ({ overrides: {}, inherited: { DSH_HOME: '/home' } })),
    applyStartupEnvironment: vi.fn<WelcomeApi['applyStartupEnvironment']>(async () => ({ ok: true, restarting: true })),
  }
  const api: WelcomeApi = { ...resolveDesktopLocale(language), ...calls, ...overrides }
  const mounted = render(<Welcome api={api} />)
  const field = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!
  return { document, api, calls, field, button, unmount: mounted.unmount }
}

/** Let the mounted entry settle its logo and environment reads. */
async function settle(): Promise<void> {
  await act(async () => { await Promise.resolve() })
  await act(async () => { await Promise.resolve() })
}

describe('desktop welcome presentation', () => {
  it.each(['zh-CN', 'en'])('opens the localized %s APIServer settings form', async (language) => {
    const view = mount(language)
    await settle()
    expect(view.document.documentElement.lang).toBe(language)
    expect(screen.getByRole('dialog', { name: language === 'zh-CN' ? 'APIServer 设置' : 'APIServer settings' })).toBeDefined()
    expect(view.document.querySelector('input[type="password"], #tenant-form')).toBeNull()
    expect(view.calls.runeLogo).toHaveBeenCalledOnce()
  })

  it('keeps visible copy in the shell dictionaries and denies network access', () => {
    expect([...html.matchAll(/>([^<]*\p{L}[^<]*)</gu)]).toEqual([])
    expect(html).toContain("default-src 'none'")
    expect(html).toContain("form-action 'none'")
  })
})

describe('desktop welcome startup settings', () => {
  it('reads the launch environment and saves an APIServer change through Save and restart', async () => {
    const view = mount('en')
    await settle()
    expect(view.calls.startupEnvironment).toHaveBeenCalledOnce()
    expect(view.field('startup-DSH_HOME').placeholder).toBe('/home')
    expect(view.field('startup-XIAOSHI_APISERVER_URL').value).toBe('')
    const save = view.button('.startup-actions button.primary')
    expect(save.disabled).toBe(true)

    fireEvent.change(view.field('startup-XIAOSHI_APISERVER_URL'), { target: { value: 'https://next.rune.test' } })
    expect(save.disabled).toBe(false)
    fireEvent.submit(document.querySelector('.startup-environment form')!)
    await settle()
    expect(view.calls.applyStartupEnvironment).toHaveBeenCalledExactlyOnceWith({ XIAOSHI_APISERVER_URL: 'https://next.rune.test' }, false)
  })

  it('keeps the editor open and marks the refused field', async () => {
    const view = mount('en')
    await settle()
    view.calls.applyStartupEnvironment.mockResolvedValueOnce({ ok: false, reason: 'invalid', field: 'XIAOSHI_APISERVER_URL' })
    fireEvent.change(view.field('startup-XIAOSHI_APISERVER_URL'), { target: { value: 'not an origin' } })
    fireEvent.submit(document.querySelector('.startup-environment form')!)
    await settle()
    expect(screen.getByRole('alert').textContent).toBe('Enter the HTTP or HTTPS server origin, without a path or credentials.')
    expect(view.field('startup-XIAOSHI_APISERVER_URL').getAttribute('aria-invalid')).toBe('true')
    expect(view.document.querySelector('.startup-environment')).not.toBeNull()
  })

  it('closes on Cancel without submitting an edited APIServer address', async () => {
    const view = mount()
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    try {
      await settle()
      fireEvent.change(view.field('startup-XIAOSHI_APISERVER_URL'), { target: { value: 'https://next.rune.test' } })
      fireEvent.click(screen.getByRole('button', { name: '取消' }))
      expect(close).toHaveBeenCalledOnce()
      expect(view.calls.applyStartupEnvironment).not.toHaveBeenCalled()
    } finally {
      close.mockRestore()
    }
  })

  it('publishes a chosen logo and restarts even when no override changed', async () => {
    const view = mount('en')
    await settle()
    view.calls.chooseRuneLogo.mockResolvedValueOnce({ ok: true, logo: { revision: 9, customized: true } })
    const choose = [...document.querySelectorAll('button')].find(item => item.textContent === 'Choose image')!
    fireEvent.click(choose)
    await settle()
    expect(view.calls.chooseRuneLogo).toHaveBeenCalledOnce()
    expect(view.document.querySelector('.startup-logo-preview')!.getAttribute('src')).toBe('dsh-app://shell/rune-logo.png?v=9')
    fireEvent.submit(document.querySelector('.startup-environment form')!)
    await settle()
    expect(view.calls.applyStartupEnvironment).toHaveBeenCalledExactlyOnceWith({}, true)
  })

  it('reports a failed startup read and retries it', async () => {
    const startupEnvironment = vi.fn<WelcomeApi['startupEnvironment']>()
      .mockRejectedValueOnce(new Error('closed'))
      .mockResolvedValue({ overrides: {}, inherited: {} })
    mount('en', { startupEnvironment })
    await settle()
    expect(screen.getByRole('alert').textContent).toBe('Could not load APIServer settings.')
    const retry = [...document.querySelectorAll('button')].find(item => item.textContent === 'Try again')!
    fireEvent.click(retry)
    await settle()
    expect(startupEnvironment).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
