/** Desktop welcome presentation; IAM sign-in stays in the preload and Host. */
import { useCallback, useEffect, useState } from 'react'
import type { SyntheticEvent } from 'react'
import { WelcomeStartupSettings } from './WelcomeStartupSettings.tsx'
import type { RuneLogoState, WelcomeApi, WelcomeTenant } from '../welcome-api.ts'

/**
 * Render XiaoShi sign-in and tenant admission.
 * @param props.api - isolated preload API.
 * @returns the native welcome form or the tenant picker.
 */
export function Welcome({ api }: { api: WelcomeApi }) {
  const { messages: m } = api
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState<'checking' | 'sign-in' | 'tenants'>('checking')
  const [tenants, setTenants] = useState<readonly WelcomeTenant[] | undefined>()
  const [tenantId, setTenantId] = useState('')
  const [logo, setLogo] = useState<RuneLogoState>()

  useEffect(() => {
    let current = true
    void api.runeLogo().then((value) => { if (current) setLogo(value) }, () => {})
    return () => { current = false }
  }, [api])
  const logoUrl = `dsh-app://shell/rune-logo.png?v=${logo?.revision ?? 0}`

  useEffect(() => {
    document.documentElement.lang = api.id
    document.title = 'Rune'
  }, [api.id])

  const loadTenants = useCallback(async (): Promise<void> => {
    setError('')
    setBusy(true)
    try {
      const result = await api.tenants()
      if (!result.ok) {
        setError(m.welcomeTenantLoadFailed)
        return
      }
      setView(result.signedIn ? 'tenants' : 'sign-in')
      setTenants(result.tenants)
      setTenantId(previous => result.tenants.some(tenant => tenant.id === previous && tenant.enabled) ? previous : '')
    } catch {
      setError(m.welcomeTenantLoadFailed)
    } finally {
      setBusy(false)
    }
  }, [api, m.welcomeTenantLoadFailed])

  useEffect(() => { void loadTenants() }, [loadTenants])

  async function submit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api.signIn(username, password)
      if (!result.ok) {
        setError(result.message || m.welcomeIamFailed)
        return
      }
      setPassword('')
      setTenants(undefined)
      setView('tenants')
      await loadTenants()
    } catch {
      setError(m.welcomeIamFailed)
    } finally {
      setBusy(false)
    }
  }

  async function enter(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (busy || !tenants?.some(tenant => tenant.id === tenantId && tenant.enabled)) return
    setBusy(true)
    setError('')
    try {
      const result = await api.selectTenant(tenantId)
      if (!result.ok) setError(result.message || m.welcomeTenantSelectFailed)
    } catch {
      setError(m.welcomeTenantSelectFailed)
    } finally {
      setBusy(false)
    }
  }

  async function signOut(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      await api.signOut()
      setView('sign-in')
      setTenants(undefined)
      setTenantId('')
    } catch {
      setError(m.welcomeTenantSignOutFailed)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="titlebar" aria-hidden="true" />
    <WelcomeStartupSettings api={api} logo={logo} onLogoChange={setLogo} />
    <main className="welcome">
      <div className="brand iam-brand">
        <img src={logoUrl} alt="Rune" />
        {logo?.customized === false && <img className="rune-logo-wordmark-in-dark" src={logoUrl} alt="" />}
      </div>
      {view === 'sign-in' ? <section className="iam-entry">
        <div className="key-heading">
          <h1 id="welcome-heading"><span>{m.welcomeTaglineBefore}</span><em>Rune</em></h1>
          <p>{m.welcomeIamHint}</p>
        </div>
        <form id="iam-form" className="iam-form" noValidate aria-busy={busy} onSubmit={(event) => { void submit(event) }}>
          <div className="key-field">
            <label className="visually-hidden" htmlFor="iam-username">{m.welcomeIamUsername}</label>
            <input id="iam-username" name="username" type="text" autoComplete="username" autoCapitalize="off"
              spellCheck={false} required placeholder={m.welcomeIamUsername} value={username} disabled={busy}
              onChange={(event) => { setUsername(event.target.value); setError('') }} />
          </div>
          <div className="key-field">
            <label className="visually-hidden" htmlFor="iam-password">{m.welcomeIamPassword}</label>
            <input id="iam-password" name="password" type="password" autoComplete="current-password" required
              placeholder={m.welcomeIamPassword} value={password} disabled={busy}
              onChange={(event) => { setPassword(event.target.value); setError('') }} />
          </div>
          {error !== '' && <p className="iam-error" role="alert">{error}</p>}
        </form>
      </section> : <section className="iam-entry tenant-entry" aria-labelledby="welcome-tenants">
        <div className="key-heading">
          <h1 id="welcome-tenants">{m.welcomeTenantTitle}</h1>
        </div>
        {error !== '' && <p className="iam-error" role="alert">{error}</p>}
        {busy && tenants === undefined && <p role="status">{m.welcomeTenantLoading}</p>}
        {view === 'tenants' && tenants !== undefined && !tenants.some(tenant => tenant.enabled)
          && <p>{m.welcomeTenantEmpty}</p>}
        <form id="tenant-form" aria-busy={busy} onSubmit={(event) => { void enter(event) }}>
          {view === 'tenants' && tenants !== undefined && tenants.length > 0 && <fieldset className="tenant-list" disabled={busy}>
            <legend className="visually-hidden">{m.welcomeTenantTitle}</legend>
            {tenants.map(tenant => <label key={tenant.id} className="tenant-option">
              <input type="radio" name="tenant" value={tenant.id} checked={tenantId === tenant.id}
                disabled={!tenant.enabled} onChange={() => { setTenantId(tenant.id); setError('') }} />
              <span className="tenant-option-text"><strong>{tenant.name}</strong>
                <small>{tenant.enabled ? tenant.id : m.welcomeTenantDisabled}</small></span>
            </label>)}
          </fieldset>}
        </form>
      </section>}
      {view === 'sign-in' ? <div className="actions">
        <button className="primary" type="submit" form="iam-form"
          disabled={busy || username.trim() === '' || password === ''}>
          {busy ? m.welcomeAuthExchanging : m.welcomeSignIn}
        </button>
      </div> : <div className="actions">
        {view === 'tenants' && tenants !== undefined && <button className="primary" type="submit" form="tenant-form"
          disabled={busy || !tenants.some(tenant => tenant.id === tenantId && tenant.enabled)}>
          {m.welcomeTenantEnter}
        </button>}
        {(error !== '' || tenants?.length === 0) && <button className="secondary" type="button" disabled={busy}
          onClick={() => { void loadTenants() }}>{m.welcomeTenantRetry}</button>}
        {(view === 'tenants' || error !== '') && <button className="back" type="button" disabled={busy}
          onClick={() => { void signOut() }}>{m.welcomeTenantSignOut}</button>}
      </div>}
    </main>
  </>
}
