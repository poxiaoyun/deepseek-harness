/** Sidebar account launcher and locally authoritative sign-out action. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Toast, Menu, IconCheckOutlineRegular, IconEllipsisOutlineMedium, IconLayersOutlineRegular,
  IconSettingsOutlineRegular, IconUserOutlineRegular, type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { AccountSectionInjected } from './AccountSection.tsx'
import { SignOutDialog } from './SignOutDialog.tsx'
import { SignInDialog } from './SignInDialog.tsx'
import { LogoutIcon } from './LogoutIcon.tsx'
import { AccountAvatar } from './AccountAvatar.tsx'
import type { AccountKey } from './locales.ts'
import type { XiaoshiIamTenant } from './xiaoshi-iam.ts'
import type {} from './account-ui.ts'
import css from './AccountMenu.module.css'

/** Account launcher composed by the settings shell. */
export type AccountMenuProps = PropsRuntime<'settings.launcher'> & PropsLocale<'settings.account'> & InjectFace<AccountSectionInjected>

/** Stable subscription used when the fork's IAM launcher integration is absent. */
const NOOP_SUBSCRIBE = (): (() => void) => () => {}
const TENANT_ITEM_PREFIX = 'iam-tenant:'

/** The signed-in label stays empty while the profile loads.
 * @param props - sidebar geometry, settings navigation and account operations.
 * @returns account menu launcher.
 */
export function AccountMenu({
  subscribeSessionExpired, subscribeModelSignInRequired, wide, settingsShortcut, openSettings, openOnboarding, settingsOpen,
  useAccount, useTheme, signOut, hasRunningAccountTasks, refreshAccount,
  showLogin, start, cancel, avatarFailed, xiaoshiIam, t,
}: AccountMenuProps) {
  // The launcher outlives the panel, so a false-to-true edge is one Settings entry:
  // re-renders, section switches and tab switches inside one open must not read again.
  const settingsWasOpen = useRef(false)
  useEffect(() => {
    if (settingsOpen && !settingsWasOpen.current) void refreshAccount()
    settingsWasOpen.current = settingsOpen
  }, [refreshAccount, settingsOpen])
  const account = useAccount(state => state)
  const colorScheme = useTheme(snapshot => snapshot.active.colorScheme)
  const iamSubscribe = useMemo(
    () => xiaoshiIam === undefined ? NOOP_SUBSCRIBE : (listener: () => void) => xiaoshiIam.subscribe(listener),
    [xiaoshiIam],
  )
  const iam = useSyncExternalStore(iamSubscribe, () => xiaoshiIam?.getSnapshot())
  const iamActive = xiaoshiIam !== undefined
  const iamSignedIn = iam?.signedIn === true
  const iamLabel = iam?.user?.displayName ?? iam?.user?.name ?? t('signedIn')
  const launcherSignedIn = iamActive ? iamSignedIn : account.view?.status === 'credential-stored'
  const signedIn = account.view?.status === 'credential-stored'
  const [signInNotice, setSignInNotice] = useState(0)
  useEffect(() => subscribeModelSignInRequired?.(() => { setSignInNotice(value => value + 1) }), [subscribeModelSignInRequired])
  const [expiryNotice, setExpiryNotice] = useState(false)
  useEffect(() => subscribeSessionExpired?.(() => { setExpiryNotice(true) }), [subscribeSessionExpired])
  const profile = account.details?.profile
  const label = profile === undefined ? null : profile.status === 'ready'
    ? profile.value.name ?? profile.value.contact ?? t('signedIn') : t('signedIn')
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [iamError, setIamError] = useState<AccountKey>()
  const [tenants, setTenants] = useState<readonly XiaoshiIamTenant[] | 'loading' | 'failed'>('loading')
  const [tenantRevision, reloadTenants] = useState(0)
  const accountName = iam?.user?.name
  const activeTenant = iam?.tenant
  const activeTenantId = activeTenant?.id
  useEffect(() => {
    if (!open || !iamSignedIn || xiaoshiIam === undefined) return
    const controller = new AbortController()
    setTenants('loading')
    void xiaoshiIam.loadTenants(controller.signal).then((options) => {
      if (!controller.signal.aborted) setTenants(options)
    }, () => {
      if (!controller.signal.aborted) setTenants('failed')
    })
    return () => { controller.abort() }
  }, [open, iamSignedIn, xiaoshiIam, accountName, activeTenantId, tenantRevision])
  const tenantItems: MenuEntry[] = tenants === 'loading' ? [{ type: 'label', id: 'tenant-loading', text: t('loading') }]
    : tenants === 'failed' ? [
      { type: 'label', id: 'tenant-error', text: t('tenantLoadFailed') },
      { id: 'iam-retry-tenants', label: t('platformRetry') },
    ] : tenants.length === 0 ? [{ type: 'label', id: 'tenant-empty', text: t('noTenants') }]
      : tenants.map(({ id, name }) => ({
        id: TENANT_ITEM_PREFIX + id,
        disabled: id === activeTenantId,
        label: <span className={css.tenantChoice}>
          <span className={css.tenantChoiceInfo}>
            <span className={css.tenantValue}>{name}</span>
            {id === name ? null : <span className={css.tenantId}>{id}</span>}
          </span>
          {id === activeTenantId ? <IconCheckOutlineRegular size={14} aria-hidden="true" /> : null}
        </span>,
      }))
  const [signOutImpact, setSignOutImpact] = useState<boolean | 'unknown'>()
  const requestSignOut = async () => {
    setBusy(true)
    try { setSignOutImpact(await hasRunningAccountTasks()); setOpen(false) }
    catch (_error) { setSignOutImpact('unknown'); setOpen(false) }
    finally { setBusy(false) }
  }
  // The plugin's start publishes `loginFailed` before it rejects, so the dialog owns the report.
  const beginSignIn = (): void => { setOpen(false); void start().catch(() => undefined) }
  return <div className={css.root} data-inset={launcherSignedIn && wide}>
    {signInNotice > 0 && <Toast key={signInNotice} text={t('modelSignInRequired')} onDone={() => { setSignInNotice(0) }} />}
    {iamError !== undefined && <Toast text={t(iamError)} onDone={() => { setIamError(undefined) }} />}
    {expiryNotice && <Toast text={t('sessionExpired')} onDone={() => { setExpiryNotice(false) }} />}
    <Menu open={open} side="top" portal autoFocus className={css.anchor}
      listClassName={launcherSignedIn && !iamActive ? undefined : css.accountMenu}
      submenuBackLabel={t('switchTenant')}
      anchor={<button ref={trigger} type="button" className={css.trigger} data-collapsed={!wide} data-signed-out={!launcherSignedIn} aria-label={t('menu')}
        aria-haspopup="menu" aria-expanded={open} onClick={() => { setOpen(value => !value) }}>
        {iamActive
          ? iamSignedIn
            ? <span className={css.avatar}>{iam.avatar === undefined
              ? <span style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%', fontSize: 12, fontWeight: 600 }}>
                {(iamLabel || '?').slice(0, 1).toUpperCase()}
              </span>
              : <img src={iam.avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} />}</span>
            : <IconEllipsisOutlineMedium size={14} />
          : signedIn
            ? <span className={css.avatar} data-avatar-status={account.avatar?.status}>
              <AccountAvatar avatar={account.avatar} avatarFailed={avatarFailed} />
            </span>
            : <IconEllipsisOutlineMedium size={14} />}
        {wide && <span className={css.label}>{launcherSignedIn ? (iamActive ? iamLabel : label) : t('more')}</span>}
      </button>}
      items={[
        { id: 'settings', label: t('settings'), icon: <IconSettingsOutlineRegular size={14} />,
          ...(settingsShortcut === undefined ? {} : { shortcut: settingsShortcut }) },
        ...(iamActive
          ? iamSignedIn
            ? [{
              id: 'iam-tenants',
              icon: <IconLayersOutlineRegular size={14} />,
              label: <span className={css.tenantSummary}>
                <span>{activeTenant === undefined ? t('switchTenant') : t('tenant')}</span>
                {activeTenant === undefined ? null : <span className={css.tenantValue}>{activeTenant.name}</span>}
              </span>,
              disabled: busy,
              submenu: tenantItems,
            }, { id: 'iam-signout', label: t('signOut'), icon: <LogoutIcon />, disabled: busy }]
            : [{ id: 'iam-signin', label: t('signIn'), icon: <IconUserOutlineRegular size={14} />, disabled: busy }]
          : signedIn
            ? [{ id: 'signout', label: t('signOut'), icon: <LogoutIcon />, disabled: busy }]
            : [{ id: 'signin', label: t('signIn'), icon: <IconUserOutlineRegular size={14} /> }]),
      ]}
      onClose={() => { setOpen(false) }}
      onSelect={(id) => {
        if (id === 'settings') { setOpen(false); trigger.current?.focus(); openSettings() }
        else if (id === 'signin') beginSignIn()
        else if (id === 'iam-retry-tenants') reloadTenants(value => value + 1)
        else if (id.startsWith(TENANT_ITEM_PREFIX) && xiaoshiIam !== undefined) {
          setOpen(false)
          setBusy(true)
          setIamError(undefined)
          void xiaoshiIam.selectTenant(id.slice(TENANT_ITEM_PREFIX.length))
            .catch(() => { setIamError('tenantSwitchFailed') })
            .finally(() => { setBusy(false) })
        } else if ((id === 'iam-signin' || id === 'iam-signout') && xiaoshiIam !== undefined) {
          setOpen(false)
          setBusy(true)
          void (id === 'iam-signin' ? xiaoshiIam.signIn() : xiaoshiIam.signOut())
            .catch(() => { setIamError('failed') })
            .finally(() => { setBusy(false) })
        } else void requestSignOut()
      }} />
    {account.loginVisible && !account.onboarding && <SignInDialog account={account} colorScheme={colorScheme}
      start={start} cancel={cancel} t={t}
      close={() => { showLogin(false) }} useApiKey={() => { showLogin(false); openOnboarding('deepseek-official') }} />}
    {signedIn && signOutImpact !== undefined && <SignOutDialog running={signOutImpact} signOut={signOut}
      close={() => { setSignOutImpact(undefined) }} t={t} />}
  </div>
}
