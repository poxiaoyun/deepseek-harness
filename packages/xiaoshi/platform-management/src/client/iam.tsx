/** IAM account settings and the active tenant for platform operations. */
import { useCallback, useEffect, useId, useState } from 'react'
import type { CSSProperties, FormEvent, JSX } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { SettingsPage, Skeleton, Tag, action } from './primitives.tsx'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { inputStyle, selectStyle } from './styles.ts'
import { desktopBridge } from './desktop.ts'
import { usePlatformScope } from './scope.tsx'
import { IAM_CHANNEL, useChannel, type ChannelConnection, type IamStatus, type TenantPage } from './wire.ts'

/** Business face the settings shell injects into {@link IamSection}. */
export interface IamSectionInjected {
  /** Connection whose RPC carrier reaches the IAM channel. */
  readonly connection: ChannelConnection
}

/** Props of {@link IamSection}. */
export type IamSectionProps =
  PropsRuntime<'settings.section'> & PropsLocale<'xiaoshiIam'> & InjectFace<IamSectionInjected>

/** Normalized view of one IAM status answer. */
interface IamView {
  /** Whether the first status read is still in flight. */
  readonly loading: boolean
  /** Whether a user is signed in. */
  readonly signedIn: boolean
  /** Signed-in user profile. */
  readonly user?: IamStatus['user']
  /** Inline avatar, when the Host could read one. */
  readonly avatar?: string
  /** Millisecond timestamp the session expires at. */
  readonly expiresAt?: number
  /** Tenant the Host currently uses for model and platform requests. */
  readonly tenant?: IamStatus['tenant']
}

/** The state a signed-out page starts from and falls back to. */
const SIGNED_OUT: IamView = { loading: false, signedIn: false }

/** The state before the first status read settles. */
const PENDING: IamView = { loading: true, signedIn: false }

/** Avatar box geometry, shared by the image and its initial fallback. */
const avatarStyle: CSSProperties = {
  width: 48,
  height: 48,
  flex: 'none',
  borderRadius: '50%',
  objectFit: 'cover',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'linear-gradient(135deg, #00D8F5 0%, #5548F9 100%)',
  color: '#ffffff',
  fontSize: 19,
  fontWeight: 650,
  boxShadow: '0 0 0 3px color-mix(in srgb, #5548F9 16%, transparent)',
}

/**
 * Normalize one IAM status answer into the page's view state.
 * @param value - the endpoint's answer.
 * @returns the normalized view.
 */
function readStatus(value: IamStatus): IamView {
  return {
    loading: false,
    signedIn: value.signedIn === true,
    ...(value.user === undefined ? {} : { user: value.user }),
    ...(value.avatar === undefined ? {} : { avatar: value.avatar }),
    ...(value.expiresAt === undefined ? {} : { expiresAt: value.expiresAt }),
    ...(value.tenant === undefined ? {} : { tenant: value.tenant }),
  }
}

/** Props of {@link IamAvatar}. */
export interface IamAvatarProps {
  /** Inline avatar, when the Host could read one. */
  readonly avatar?: string | undefined
  /** Display name the initial is derived from. */
  readonly name?: string | undefined
}

/**
 * The IAM avatar with an initial fallback when the Host could not inline an
 * image, or when the image fails to load.
 * @param props - avatar source and display name.
 * @returns the avatar element.
 */
export function IamAvatar({ avatar, name }: IamAvatarProps): JSX.Element {
  const [failed, setFailed] = useState(false)
  const initial = (typeof name === 'string' ? name : '?').trim().slice(0, 1).toUpperCase() || '?'
  if (typeof avatar === 'string' && avatar !== '' && !failed) {
    return <img
      src={avatar}
      alt=""
      width={40}
      height={40}
      style={avatarStyle}
      onError={() => { setFailed(true) }}
    />
  }
  return <div style={avatarStyle} aria-hidden={true}>{initial}</div>
}

/**
 * The IAM settings page.
 * @param props - the shell's runtime share, the locale seat and the connection.
 * @returns the page element.
 */
export function IamSection({ t, connection }: IamSectionProps): JSX.Element {
  const profileHeading = useId()
  const tenantHeading = useId()
  const scopeHeading = useId()
  const [state, setState] = useState<IamView>(PENDING)
  const [displayName, setDisplayName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tenantRevision, reloadTenants] = useState(0)
  const tenantList = useChannel<TenantPage>(
    connection, IAM_CHANNEL, state.signedIn ? 'tenants' : null, '', tenantRevision, t('tenantLoadFailed'),
  )
  const tenants = (tenantList.data?.tenants ?? []).filter(tenant => tenant.enabled === true)
    .map(tenant => ({ id: tenant.id, name: tenant.displayName ?? tenant.name ?? tenant.id }))
  const currentTenant = state.tenant
  const scope = usePlatformScope(connection, currentTenant?.id, false, t)
  const [copyStatus, setCopyStatus] = useState<{ tenant: string; success: boolean }>()
  const tenantOptions = currentTenant === undefined || tenants.some(tenant => tenant.id === currentTenant.id)
    ? tenants
    : [{ id: currentTenant.id, name: currentTenant.displayName ?? currentTenant.name ?? currentTenant.id }, ...tenants]

  const call = useCallback(
    (endpoint: string, payload: unknown, signal?: AbortSignal) =>
      connection.rpc.call(IAM_CHANNEL, endpoint, payload, signal),
    [connection],
  )

  useEffect(() => {
    const controller = new AbortController()
    let revision = 0
    const refresh = (): void => {
      const observed = ++revision
      void call('status', {}, controller.signal).then((result) => {
        if (controller.signal.aborted || observed !== revision) return
        setState(result.ok ? readStatus(result.value as IamStatus) : SIGNED_OUT)
      }, () => {
        if (!controller.signal.aborted && observed === revision) setState(SIGNED_OUT)
      })
    }
    const dispose = desktopBridge()?.subscribeXiaoshiIdentity?.(() => { refresh() })
    refresh()
    return () => { controller.abort(); dispose?.() }
  }, [call])

  const signIn = async (): Promise<void> => {
    const open = desktopBridge()?.xiaoshiSignIn
    if (open === undefined) { setError(t('failed')); return }
    setBusy(true)
    setError(null)
    try {
      await open()
    } catch {
      setError(t('failed'))
    } finally {
      setBusy(false)
    }
  }

  const saveProfile = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy || displayName === null || displayName.trim() === '') return
    setBusy(true)
    setError(null)
    try {
      const result = await call('updateProfile', { displayName })
      if (!result.ok) throw new Error(result.error.message === '' ? t('failed') : result.error.message)
      setState(readStatus(result.value as IamStatus))
      setDisplayName(null)
      window.dispatchEvent(new Event('xiaoshi-iam/profile-updated'))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('failed'))
    } finally {
      setBusy(false)
    }
  }

  const signOut = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const desktop = desktopBridge()
      if (typeof desktop?.xiaoshiSignOut === 'function') {
        await desktop.xiaoshiSignOut()
        setState(SIGNED_OUT)
      } else {
        const result = await call('logout', {})
        if (!result.ok) throw new Error(result.error.message === '' ? t('failed') : result.error.message)
        setState(readStatus(result.value as IamStatus))
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('failed'))
    } finally {
      setBusy(false)
    }
  }

  const selectTenant = async (tenantId: string): Promise<void> => {
    if (busy || tenantId === '' || tenantId === state.tenant?.id) return
    setBusy(true)
    setError(null)
    try {
      const select = desktopBridge()?.xiaoshiSelectTenant
      if (select !== undefined) {
        await select(tenantId)
      } else {
        const result = await call('selectTenant', { tenantId })
        if (!result.ok) throw new Error('Could not select a Rune tenant')
        setState(readStatus(result.value as IamStatus))
      }
    } catch {
      setError(t('tenantSwitchFailed'))
    } finally {
      setBusy(false)
    }
  }

  const expires = state.expiresAt === undefined ? null : new Date(state.expiresAt)

  const copyTenant = async (tenant: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(tenant)
      setCopyStatus({ tenant, success: true })
    } catch {
      setCopyStatus({ tenant, success: false })
    }
  }

  if (state.loading) {
    return <SettingsPage title={t('title')} subtitle={t('accountHint')}>
      <Skeleton label={t('loading')} />
    </SettingsPage>
  }

  if (state.signedIn) {
    const user = state.user ?? {}
    const name = user.displayName || user.name
    const account = user.email || (user.name !== name ? user.name : undefined)
    return <SettingsPage title={t('title')} subtitle={t('accountHint')}>
      <div className="xs-iam">
        <section className="xs-box xs-iam-card" aria-labelledby={profileHeading}>
          <h3 id={profileHeading} className="xs-iam-title">{t('profile')}</h3>
          <div className="xs-iam-row">
            <div className="xs-iam-identity">
              <IamAvatar avatar={state.avatar} name={name} />
              <div>
                <div className="xs-inline">
                  <span className="xs-iam-name">{name ?? t('statusSignedIn')}</span>
                  <Tag tone="positive">{t('statusSignedIn')}</Tag>
                </div>
                {account === undefined ? null : <div className="xs-subtext">{account}</div>}
              </div>
            </div>
            {displayName === null ? action(t('editProfile'), () => {
              setError(null)
              setDisplayName(name ?? '')
            }, { disabled: busy }) : null}
          </div>
          {displayName === null ? null : <form onSubmit={(event) => { void saveProfile(event) }} className="xs-iam-field">
            <label className="xs-iam-field">
              <span className="xs-subtext">{t('displayName')}</span>
              <input
                style={inputStyle}
                value={displayName}
                maxLength={100}
                required={true}
                disabled={busy}
                autoFocus={true}
                onChange={(event) => { setDisplayName(event.target.value) }}
              />
            </label>
            <div className="xs-inline">
              <Button type="submit" variant="primary" disabled={busy || displayName.trim() === ''}>
                {t('saveProfile')}
              </Button>
              {action(t('cancelEdit'), () => { setDisplayName(null); setError(null) }, { disabled: busy })}
            </div>
          </form>}
          <div className="xs-iam-row xs-iam-session">
            <dl className="xs-iam-meta">
              <dt>{t('authMethod')}</dt><dd>{t('iamMethod')}</dd>
              {expires === null || Number.isNaN(expires.getTime()) ? null : <>
                <dt>{t('expires')}</dt>
                <dd><time dateTime={expires.toISOString()}>{expires.toLocaleString(undefined, { hour12: false })}</time></dd>
              </>}
            </dl>
            {action(t('signOut'), () => { void signOut() }, { disabled: busy })}
          </div>
        </section>

        <section className="xs-box xs-iam-card" aria-labelledby={tenantHeading}>
          <label className="xs-iam-field">
            <span id={tenantHeading} className="xs-iam-title">{t('tenant')}</span>
            <select
              style={selectStyle}
              value={currentTenant?.id ?? ''}
              disabled={busy || tenantList.loading || tenants.length === 0}
              onChange={(event) => { void selectTenant(event.target.value) }}
            >
              <option value="" disabled={true}>
                {tenantList.loading ? t('loading') : tenants.length === 0 ? t('noTenants') : t('selectTenant')}
              </option>
              {tenantOptions.map(tenant => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
            </select>
          </label>
          {currentTenant === undefined ? null : <div className="xs-iam-pills">
            <dl className="xs-iam-meta xs-iam-pill">
              <dt>{t('tenantId')}</dt>
              <dd><code>{currentTenant.id}</code></dd>
            </dl>
            {action(t('copyTenant'), () => { void copyTenant(currentTenant.id) }, { compact: true })}
            {scope.data === undefined ? null : <Tag>{t('clusterCount', { count: scope.data.clusters.length })}</Tag>}
            {copyStatus?.tenant !== currentTenant.id ? null
              : <span className="xs-subtext" role="status">{t(copyStatus.success ? 'tenantCopied' : 'tenantCopyFailed')}</span>}
          </div>}
          {tenantList.error === null ? null : <div className="xs-inline">
            <span role="alert" className="xs-field-error">{t('tenantLoadFailed')}</span>
            {action(t('retry'), () => { reloadTenants(value => value + 1) }, { disabled: busy })}
          </div>}
        </section>
        {currentTenant === undefined ? null : <section className="xs-box xs-iam-card" aria-labelledby={scopeHeading}>
          <div className="xs-toolbar">
            <h3 id={scopeHeading} className="xs-iam-title">{t('scopeDefault')}</h3>
            {scope.data?.cluster === undefined ? null : action(t('scopeClear'), () => {
              void scope.update('clearPlatformScope', {})
            }, { compact: true, disabled: scope.busy })}
          </div>
          {scope.error === null ? null : <div className="xs-inline">
            <span role="alert" className="xs-field-error">{t('scopeLoadFailed')}</span>
            {action(t('retry'), scope.refresh, { compact: true })}
          </div>}
          {scope.saveFailed ? <p role="alert" className="xs-field-error">{t('scopeSaveFailed')}</p> : null}
          {scope.loading && scope.data === undefined ? <Skeleton label={t('loading')} /> : null}
          {scope.data === undefined ? null : scope.data.cluster === undefined
            ? <p className="xs-group-meta">{t('scopeNoDefault')}</p>
            : <div className="xs-iam-pills">
              <Tag>{t('scopeCluster')} · {scope.data.clusters.find(item => item.id === scope.data?.cluster)?.name ?? scope.data.cluster}</Tag>
              {scope.data.workspace === undefined ? null : <Tag>
                {t('scopeWorkspace')} · {scope.data.workspaces.find(item => item.id === scope.data?.workspace)?.name ?? scope.data.workspace}
              </Tag>}
            </div>}
        </section>}
        {error === null ? null : <p role="alert" className="xs-field-error">{error}</p>}
      </div>
    </SettingsPage>
  }

  return <SettingsPage title={t('title')}>
    <div className="xs-iam">
      <div className="xs-box xs-iam-card">
        <div className="xs-iam-row">
          <p className="xs-iam-signin">{t('hint')}</p>
          {action(t('signIn'), () => { void signIn() }, { disabled: busy, primary: true })}
        </div>
        {error === null ? null : <p role="alert" className="xs-field-error">{error}</p>}
      </div>
    </div>
  </SettingsPage>
}
