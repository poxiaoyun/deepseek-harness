/** The IAM settings page: sign in, sign out, and edit the display name. */
import { useCallback, useEffect, useState } from 'react'
import type { CSSProperties, FormEvent, JSX } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { Detail, SettingsPage, Skeleton, action } from './primitives.tsx'
import { buttonStyle, inputStyle, statLabelStyle } from './styles.ts'
import { desktopBridge } from './desktop.ts'
import { IAM_CHANNEL, type ChannelConnection, type IamStatus } from './wire.ts'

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
}

/** The state a signed-out page starts from and falls back to. */
const SIGNED_OUT: IamView = { loading: false, signedIn: false }

/** The state before the first status read settles. */
const PENDING: IamView = { loading: true, signedIn: false }

/** Avatar box geometry, shared by the image and its initial fallback. */
const avatarStyle: CSSProperties = {
  width: 44,
  height: 44,
  flex: 'none',
  borderRadius: '50%',
  objectFit: 'cover',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'var(--dsw-alias-bg-layer-2, var(--dsw-alias-interactive-bg-hover))',
  color: 'var(--dsw-alias-label-secondary)',
  fontSize: 18,
  fontWeight: 600,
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
      width={44}
      height={44}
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
  const [state, setState] = useState<IamView>(PENDING)
  const [displayName, setDisplayName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  const expires = state.expiresAt === undefined
    ? null
    : new Date(state.expiresAt).toLocaleString('zh-CN', { hour12: false })

  if (state.loading) {
    return <SettingsPage title={t('title')} subtitle={t('hint')}>
      <Skeleton label={t('loading')} />
    </SettingsPage>
  }

  if (state.signedIn) {
    const user = state.user ?? {}
    return <SettingsPage
      title={t('title')}
      subtitle={t('hint')}
      controls={action(busy ? t('loading') : t('signOut'), () => { void signOut() }, { disabled: busy })}
    >
      <div className="xs-box xs-panel">
        <div className="xs-inline" style={{ gap: 12 }}>
          <IamAvatar avatar={state.avatar} name={user.displayName ?? user.name} />
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="xs-cell-title">{user.displayName ?? user.name ?? ''}</span>
            <span className="xs-subtext">{user.email ?? t('statusSignedIn')}</span>
          </div>
        </div>
        {expires === null ? null : <Detail label={t('expires')}>{expires}</Detail>}
        {displayName === null
          ? <div className="xs-inline">
            {action(t('editProfile'), () => {
              setError(null)
              setDisplayName(user.displayName || user.name || '')
            }, { disabled: busy })}
          </div>
          : <form onSubmit={(event) => { void saveProfile(event) }} className="xs-content">
            <label className="xs-content" style={{ gap: 4 }}>
              <span style={statLabelStyle}>{t('displayName')}</span>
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
              <button type="submit" style={buttonStyle(true)} disabled={busy || displayName.trim() === ''}>
                {t('saveProfile')}
              </button>
              {action(t('cancelEdit'), () => { setDisplayName(null); setError(null) }, { disabled: busy })}
            </div>
          </form>}
        {error === null ? null : <p role="alert" className="xs-failure" style={{ margin: 0, fontSize: 12.5 }}>{error}</p>}
      </div>
    </SettingsPage>
  }

  return <SettingsPage title={t('title')} subtitle={t('hint')}>
    <div className="xs-box xs-panel">
      {action(t('signIn'), () => { void signIn() }, { disabled: busy, primary: true })}
      {error === null ? null : <p role="alert" className="xs-failure">{error}</p>}
    </div>
  </SettingsPage>
}
