// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Welcome } from '../src/client/WelcomePage.tsx'
import { resolveDesktopLocale } from '../src/locale.ts'
import type { WelcomeApi, WelcomeTenant } from '../src/welcome-api.ts'

const html = readFileSync(join(import.meta.dirname, '../renderer/welcome.html'), 'utf8')
afterEach(cleanup)

// jsdom ships the dialog element without its modal methods; the startup editor
// opens itself through showModal().
beforeAll(() => {
  const proto = globalThis.HTMLDialogElement.prototype
  proto.showModal = function showModal(this: HTMLDialogElement): void { this.setAttribute('open', '') }
  proto.close = function close(this: HTMLDialogElement): void { this.removeAttribute('open') }
})

const TENANTS: readonly WelcomeTenant[] = [
  { id: 'tenant-1', name: 'Tenant One', enabled: true },
  { id: 'tenant-2', name: 'Tenant Two', enabled: false },
]

function mount(language = 'zh-CN', overrides: Partial<WelcomeApi> = {}) {
  cleanup()
  const calls = {
    runeLogo: vi.fn<WelcomeApi['runeLogo']>(async () => ({ revision: 3, customized: false })),
    chooseRuneLogo: vi.fn<WelcomeApi['chooseRuneLogo']>(async () => ({ ok: false, reason: 'cancelled' })),
    resetRuneLogo: vi.fn<WelcomeApi['resetRuneLogo']>(async () => ({ ok: true, logo: { revision: 4, customized: false } })),
    signIn: vi.fn<WelcomeApi['signIn']>(async () => ({ ok: true })),
    tenants: vi.fn<WelcomeApi['tenants']>(async () => ({ ok: true, signedIn: false, tenants: TENANTS })),
    selectTenant: vi.fn<WelcomeApi['selectTenant']>(async () => ({ ok: true })),
    signOut: vi.fn<WelcomeApi['signOut']>(async () => {}),
    startupEnvironment: vi.fn<WelcomeApi['startupEnvironment']>(async () => ({ overrides: {}, inherited: { DSH_HOME: '/home' } })),
    applyStartupEnvironment: vi.fn<WelcomeApi['applyStartupEnvironment']>(async () => ({ ok: true, restarting: true })),
  }
  const api: WelcomeApi = { ...resolveDesktopLocale(language), ...calls, ...overrides }
  const mounted = render(<Welcome api={api} />)
  const field = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!
  const submit = (id: string) => { fireEvent.submit(document.querySelector(`#${id}`)!) }
  return { document, api, calls, field, button, submit, unmount: mounted.unmount }
}

/** Let the mounted entry settle its logo and tenant reads. */
async function settle(): Promise<void> {
  await act(async () => { await Promise.resolve() })
  await act(async () => { await Promise.resolve() })
}

describe('desktop welcome presentation', () => {
  it.each(['zh-CN', 'en'])('opens the %s IAM entry from the shell dictionaries', async (language) => {
    const view = mount(language)
    await settle()
    expect(view.document.documentElement.lang).toBe(language)
    expect(view.document.title).toBe('Rune')
    expect(view.document.querySelector('img')!.getAttribute('src')).toBe('dsh-app://shell/rune-logo.png?v=3')
    expect(view.calls.runeLogo).toHaveBeenCalledOnce()
    expect(view.calls.tenants).toHaveBeenCalledOnce()
    expect(view.field('iam-username').placeholder).toBe(view.api.messages.welcomeIamUsername)
    expect(view.field('iam-password').type).toBe('password')
    expect(view.document.querySelector('h1')!.textContent).toBe(`${view.api.messages.welcomeTaglineBefore}Rune`)
    // Both credentials are required before the entry can be submitted.
    expect(view.button('button[form="iam-form"]').disabled).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('sends the submitted credentials, locks the form while signing in, and clears the password', async () => {
    const view = mount()
    await settle()
    const pending = Promise.withResolvers<{ ok: true }>()
    view.calls.signIn.mockReturnValueOnce(pending.promise)
    fireEvent.change(view.field('iam-username'), { target: { value: '  user  ' } })
    fireEvent.change(view.field('iam-password'), { target: { value: 'secret' } })
    expect(view.button('button[form="iam-form"]').disabled).toBe(false)
    view.submit('iam-form')
    await act(async () => { await Promise.resolve() })
    expect(view.calls.signIn).toHaveBeenCalledExactlyOnceWith('  user  ', 'secret')
    expect(view.button('button[form="iam-form"]').disabled).toBe(true)
    expect(view.button('button[form="iam-form"]').textContent).toBe(view.api.messages.welcomeAuthExchanging)
    expect(view.field('iam-username').disabled).toBe(true)
    view.calls.tenants.mockResolvedValueOnce({ ok: true, signedIn: true, tenants: TENANTS })
    await act(async () => { pending.resolve({ ok: true }); await pending.promise })
    await settle()
    expect(view.document.body.textContent).not.toContain('secret')
    expect(view.document.querySelector('#tenant-form')).not.toBeNull()
  })

  it('shows a refused sign-in message and keeps the username draft', async () => {
    const view = mount()
    await settle()
    view.calls.signIn.mockResolvedValueOnce({ ok: false, message: 'Bad credentials' })
    fireEvent.change(view.field('iam-username'), { target: { value: 'user' } })
    fireEvent.change(view.field('iam-password'), { target: { value: 'wrong' } })
    view.submit('iam-form')
    await settle()
    expect(screen.getByRole('alert').textContent).toBe('Bad credentials')
    expect(view.field('iam-username').value).toBe('user')
    // A refusal without a message falls back to the shell dictionary.
    view.calls.signIn.mockResolvedValueOnce({ ok: false, message: '' })
    view.submit('iam-form')
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(view.api.messages.welcomeIamFailed)
  })

  it('reports a rejected sign-in call and a failed tenant read, then reloads on retry', async () => {
    const view = mount()
    await settle()
    view.calls.signIn.mockRejectedValueOnce(new Error('offline'))
    fireEvent.change(view.field('iam-username'), { target: { value: 'user' } })
    fireEvent.change(view.field('iam-password'), { target: { value: 'secret' } })
    view.submit('iam-form')
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(view.api.messages.welcomeIamFailed)

    view.calls.tenants.mockResolvedValueOnce({ ok: false, message: '' })
    view.submit('iam-form')
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(view.api.messages.welcomeTenantLoadFailed)
    const retry = [...document.querySelectorAll('button')].find(item => item.textContent === view.api.messages.welcomeTenantRetry)!
    expect(retry).toBeDefined()
    view.calls.tenants.mockResolvedValueOnce({ ok: true, signedIn: true, tenants: TENANTS })
    fireEvent.click(retry)
    await settle()
    expect(view.calls.tenants).toHaveBeenCalledTimes(3)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('admits only an enabled tenant and reports a refused admission', async () => {
    const view = mount('en')
    await settle()
    view.calls.tenants.mockResolvedValue({ ok: true, signedIn: true, tenants: TENANTS })
    fireEvent.change(view.field('iam-username'), { target: { value: 'user' } })
    fireEvent.change(view.field('iam-password'), { target: { value: 'secret' } })
    view.submit('iam-form')
    await settle()
    const options = [...document.querySelectorAll<HTMLInputElement>('input[name="tenant"]')]
    expect(options.map(option => option.value)).toEqual(['tenant-1', 'tenant-2'])
    expect(options[1]!.disabled).toBe(true)
    // A disabled tenant can never be selected, so the entry stays closed.
    view.submit('tenant-form')
    expect(view.calls.selectTenant).not.toHaveBeenCalled()

    fireEvent.click(options[0]!)
    expect(view.button('button[form="tenant-form"]').disabled).toBe(false)
    view.calls.selectTenant.mockResolvedValueOnce({ ok: false, message: 'no admission' })
    view.submit('tenant-form')
    await settle()
    expect(view.calls.selectTenant).toHaveBeenCalledExactlyOnceWith('tenant-1')
    expect(screen.getByRole('alert').textContent).toBe('no admission')

    view.submit('tenant-form')
    await settle()
    expect(view.calls.selectTenant).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('explains an account without enabled tenants and signs back out to the entry', async () => {
    const view = mount('en')
    await settle()
    view.calls.tenants.mockResolvedValue({ ok: true, signedIn: true, tenants: [{ id: 'tenant-2', name: 'Tenant Two', enabled: false }] })
    fireEvent.change(view.field('iam-username'), { target: { value: 'user' } })
    fireEvent.change(view.field('iam-password'), { target: { value: 'secret' } })
    view.submit('iam-form')
    await settle()
    expect(view.document.body.textContent).toContain(view.api.messages.welcomeTenantEmpty)
    expect(view.button('button[form="tenant-form"]').disabled).toBe(true)

    const signOut = [...document.querySelectorAll('button')].find(item => item.textContent === view.api.messages.welcomeTenantSignOut)!
    fireEvent.click(signOut)
    await settle()
    expect(view.calls.signOut).toHaveBeenCalledOnce()
    expect(view.field('iam-username')).toBeDefined()
    expect(view.document.querySelector('#tenant-form')).toBeNull()
  })

  it('keeps visible copy in the shell dictionaries and denies network access', () => {
    expect([...html.matchAll(/>([^<]*\p{L}[^<]*)</gu)]).toEqual([])
    expect(html).toContain("default-src 'none'")
    expect(html).toContain("form-action 'none'")
  })
})

describe('desktop welcome startup settings', () => {
  it('reads the launch environment and applies an override with a restart', async () => {
    const view = mount('en')
    await settle()
    fireEvent.click(view.button('.startup-settings-button'))
    await settle()
    expect(view.calls.startupEnvironment).toHaveBeenCalledOnce()
    expect(view.field('startup-DSH_HOME').placeholder).toBe('/home')
    expect(view.field('startup-XIAOSHI_APISERVER_URL').value).toBe('')
    const save = view.button('.startup-actions button.primary')
    expect(save.disabled).toBe(true)

    fireEvent.change(view.field('startup-DSH_HOME'), { target: { value: '/elsewhere' } })
    expect(save.disabled).toBe(false)
    fireEvent.submit(document.querySelector('.startup-environment form')!)
    await settle()
    expect(view.calls.applyStartupEnvironment).toHaveBeenCalledExactlyOnceWith({ DSH_HOME: '/elsewhere' }, false)
  })

  it('keeps the editor open and marks the refused field', async () => {
    const view = mount('en')
    await settle()
    fireEvent.click(view.button('.startup-settings-button'))
    await settle()
    view.calls.applyStartupEnvironment.mockResolvedValueOnce({ ok: false, reason: 'invalid', field: 'XIAOSHI_APISERVER_URL' })
    fireEvent.change(view.field('startup-XIAOSHI_APISERVER_URL'), { target: { value: 'not an origin' } })
    fireEvent.submit(document.querySelector('.startup-environment form')!)
    await settle()
    expect(screen.getByRole('alert').textContent).toBe('Enter the HTTP or HTTPS server origin, without a path or credentials.')
    expect(view.field('startup-XIAOSHI_APISERVER_URL').getAttribute('aria-invalid')).toBe('true')
    expect(view.document.querySelector('.startup-environment')).not.toBeNull()
  })

  it('publishes a chosen logo and restarts even when no override changed', async () => {
    const view = mount('en')
    await settle()
    fireEvent.click(view.button('.startup-settings-button'))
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
    const view = mount('en')
    await settle()
    view.calls.startupEnvironment.mockRejectedValueOnce(new Error('closed'))
    fireEvent.click(view.button('.startup-settings-button'))
    await settle()
    expect(screen.getByRole('alert').textContent).toBe('Could not load startup settings.')
    const retry = [...document.querySelectorAll('button')].find(item => item.textContent === 'Try again')!
    fireEvent.click(retry)
    await settle()
    expect(view.calls.startupEnvironment).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
