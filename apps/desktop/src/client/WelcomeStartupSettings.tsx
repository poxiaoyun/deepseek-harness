/** Native welcome settings for the next Desktop Host launch. */
import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { ICON_SYMBOLS } from '@deepseek-ai/dsh-client-ui-primitives/src/client/icons/artwork.ts'
import { WELCOME_ENV_KEYS, type RuneLogoState, type WelcomeApi, type WelcomeEnvironment, type WelcomeEnvironmentKey, type WelcomeEnvironmentState } from '../welcome-api.ts'

const english = {
  title: 'Startup settings',
  logo: 'Platform logo',
  logoHint: 'PNG or JPEG, up to 4 MB and 4096 pixels per edge. Changes apply immediately.',
  chooseLogo: 'Choose image',
  resetLogo: 'Restore default',
  logoError: 'Could not use this image. Choose a valid PNG or JPEG within the size limits.',
  logoResetError: 'Could not restore the default logo.',
  hint: 'Leave a field blank to use the launch environment or app default. Save to restart Desktop, then sign in.',
  save: 'Save and restart',
  loading: 'Loading startup settings…',
  restarting: 'Restarting Desktop…',
  retry: 'Try again',
  readError: 'Could not load startup settings.',
  saveError: 'Could not save startup settings. Try again.',
  invalid: 'Check this environment variable.',
  home: 'Choose a writable directory for DSH_HOME.',
  homeFormat: 'Use an absolute path or a path starting with ~/ for DSH_HOME.',
  originFormat: 'Enter the HTTP or HTTPS server origin, without a path or credentials.',
  unavailable: 'Startup settings are unavailable right now.',
} as const

const chinese: { [Key in keyof typeof english]: string } = {
  title: '启动设置',
  logo: '平台 Logo',
  logoHint: '支持 PNG、JPEG，最大 4 MB，单边最长 4096 像素。更换后立即生效。',
  chooseLogo: '选择图片',
  resetLogo: '恢复默认',
  logoError: '无法使用此图片，请选择符合大小要求的 PNG 或 JPEG。',
  logoResetError: '无法恢复默认 Logo。',
  hint: '留空时使用启动环境或应用默认值。保存后桌面端会重启，再使用新配置登录。',
  save: '保存并重启',
  loading: '正在读取启动设置…',
  restarting: '正在重启桌面端…',
  retry: '重试',
  readError: '无法读取启动设置。',
  saveError: '无法保存启动设置，请重试。',
  invalid: '请检查此环境变量的值。',
  home: '请选择一个有写权限的 DSH_HOME 目录。',
  homeFormat: 'DSH_HOME 需要使用绝对路径，或以 ~/ 开头的路径。',
  originFormat: '请输入 HTTP 或 HTTPS 的服务器地址，地址中请勿包含路径或凭据。',
  unavailable: '暂时无法修改启动设置。',
}

/**
 * Open the startup environment editor above the sign-in or tenant form.
 * @param props.api - Welcome preload API.
 * @returns A labelled settings button and, when open, the modal editor.
 */
interface StartupSettingsProps {
  api: WelcomeApi
  logo: RuneLogoState | undefined
  onLogoChange: (logo: RuneLogoState) => void
}

export function WelcomeStartupSettings({ api, logo, onLogoChange }: StartupSettingsProps) {
  const copy = api.id === 'zh-CN' ? chinese : english
  const [open, setOpen] = useState(false)
  return <>
    <button className="startup-settings-button" type="button" aria-label={copy.title} title={copy.title}
      onClick={() => { setOpen(true) }}>
      {/* The isolated welcome document uses the shared artwork without the Web theme sprite. */}
      <span className="startup-settings-icon" aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: ICON_SYMBOLS['dsw-icon-settings-outline-regular'] }} />
    </button>
    {open && <StartupEnvironmentEditor api={api} logo={logo} onLogoChange={onLogoChange} close={() => { setOpen(false) }} />}
  </>
}

function StartupEnvironmentEditor({ api, logo, onLogoChange, close }: StartupSettingsProps & { close: () => void }) {
  const copy = api.id === 'zh-CN' ? chinese : english
  const dialog = useRef<HTMLDialogElement>(null)
  const saving = useRef(false)
  const [snapshot, setSnapshot] = useState<WelcomeEnvironmentState>()
  const [values, setValues] = useState<WelcomeEnvironment>({})
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [invalidField, setInvalidField] = useState<WelcomeEnvironmentKey>()
  const [busy, setBusy] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoError, setLogoError] = useState('')
  const [logoTouched, setLogoTouched] = useState(false)

  async function changeLogo(reset: boolean): Promise<void> {
    setLogoBusy(true)
    setLogoError('')
    try {
      const result = await (reset ? api.resetRuneLogo() : api.chooseRuneLogo())
      if (result.ok) {
        onLogoChange(result.logo)
        // A new logo is already live, but the reader still expects one restart to confirm it.
        setLogoTouched(true)
      } else if (result.reason !== 'cancelled') setLogoError(reset ? copy.logoResetError : copy.logoError)
    } catch {
      setLogoError(reset ? copy.logoResetError : copy.logoError)
    } finally {
      setLogoBusy(false)
    }
  }

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close() }
  }, [])

  useEffect(() => {
    let current = true
    setError('')
    void api.startupEnvironment().then((state) => {
      if (!current) return
      setSnapshot(state)
      setValues(state.overrides)
    }, () => { if (current) setError(copy.readError) })
    return () => { current = false }
  }, [api, attempt, copy.readError])

  useEffect(() => {
    if (!busy && invalidField !== undefined) dialog.current?.querySelector<HTMLInputElement>(`#startup-${invalidField}`)?.focus()
  }, [busy, invalidField])

  async function submit(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (saving.current || restarting || logoBusy || snapshot === undefined) return
    saving.current = true
    setBusy(true)
    setError('')
    setInvalidField(undefined)
    try {
      const result = await api.applyStartupEnvironment(values, logoTouched)
      if (result.ok) {
        if (result.restarting) setRestarting(true)
        else close()
      } else if (result.reason === 'invalid') {
        setInvalidField(result.field)
        setError(result.field === 'DSH_HOME' ? copy.homeFormat
          : result.field === 'XIAOSHI_APISERVER_URL' ? copy.originFormat : copy.invalid)
      } else if (result.reason !== 'cancelled') {
        if (result.reason === 'home') setInvalidField('DSH_HOME')
        setError(result.reason === 'home' ? copy.home : result.reason === 'unavailable' ? copy.unavailable : copy.saveError)
      }
    } catch {
      setError(copy.saveError)
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  const changed = WELCOME_ENV_KEYS.some(key => (values[key] ?? '').trim() !== (snapshot?.overrides[key] ?? ''))
  return <dialog ref={dialog} className="startup-environment" aria-labelledby="startup-heading"
    onCancel={(event) => {
      event.preventDefault()
      if (!busy && !restarting && !logoBusy) close()
    }}>
    <form onSubmit={(event) => { void submit(event) }} aria-busy={busy || restarting}>
      <h2 id="startup-heading">{copy.title}</h2>
      <fieldset className="startup-logo">
        <legend>{copy.logo}</legend>
        <p className="startup-hint">{copy.logoHint}</p>
        {logo?.customized === true && <img className="startup-logo-preview"
          src={`dsh-app://shell/rune-logo.png?v=${logo.revision}`} alt={copy.logo} />}
        <div className="startup-logo-actions">
          <button className="startup-cancel" type="button" disabled={logoBusy || busy || restarting}
            onClick={() => { void changeLogo(false) }}>{copy.chooseLogo}</button>
          <button className="startup-cancel" type="button" disabled={logo?.customized !== true || logoBusy || busy || restarting}
            onClick={() => { void changeLogo(true) }}>{copy.resetLogo}</button>
        </div>
        {logoError !== '' && <p className="iam-error" role="alert">{logoError}</p>}
      </fieldset>
      <p className="startup-hint">{copy.hint}</p>
      {snapshot !== undefined ? WELCOME_ENV_KEYS.map(key => <label className="startup-field" key={key} htmlFor={`startup-${key}`}>
        <span>{key}</span>
        <input id={`startup-${key}`} type="text" value={values[key] ?? ''} placeholder={snapshot.inherited[key]}
          autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={busy || restarting} maxLength={4096}
          aria-invalid={invalidField === key} aria-describedby={invalidField === key ? 'startup-error' : undefined}
          onChange={(event) => {
            const value = event.target.value
            setValues(previous => ({ ...previous, [key]: value }))
            setInvalidField(undefined)
            setError('')
          }} />
      </label>) : error === '' ? <p role="status">{copy.loading}</p> : null}
      {error !== '' && <p id="startup-error" className="iam-error" role="alert">{error}</p>}
      <div className="startup-actions">
        <button className="startup-cancel" type="button" disabled={busy || restarting || logoBusy} onClick={close}>
          {api.messages.welcomeAuthCancel}
        </button>
        {snapshot === undefined && error !== '' &&
          <button className="startup-cancel" type="button" onClick={() => { setAttempt(previous => previous + 1) }}>{copy.retry}</button>}
        {snapshot !== undefined && <button className="primary" type="submit" disabled={busy || restarting || logoBusy || !(changed || logoTouched)}>
          {busy || restarting ? copy.restarting : copy.save}
        </button>}
      </div>
    </form>
  </dialog>
}
