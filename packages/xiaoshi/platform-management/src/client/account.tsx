/** The AIRouter account pages and the tenant scope wrapper. */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ComponentType, JSX } from 'react'
import { Button, IconLinkOutlineRegular, IconMicrophoneOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { BillingSettings } from './billing.tsx'
import { consoleAccountLink } from './console-link.ts'
import { desktopBridge } from './desktop.ts'
import {
  CellTitle, Choices, Records, SettingsPage, SettingsState, Tag, action, loadStatus, pagination,
} from './primitives.tsx'
import { activityNumber, timestamp } from './format.ts'
import { accountRowStyle, inputStyle, selectStyle } from './styles.ts'
import {
  AIROUTER_CHANNEL, callChannel, useChannel, type AccountScope, type ChannelConnection,
  ChannelError, type KeyPage, type KeyRow, type VoiceModel, type VoiceResult,
} from './wire.ts'

/** Business face every account page receives from its settings-section entry. */
export interface AccountInjected {
  /** Connection whose RPC carrier reaches the AIRouter channel. */
  readonly connection: ChannelConnection
}

/** Props of a settings-section entry rendering one tenant-scoped account page. */
export type AccountEntryProps<N extends string, I extends object = AccountInjected> =
  PropsRuntime<'settings.section'> & PropsLocale<N> & InjectFace<I>

/** Props every tenant-scoped account page receives from {@link AccountSection}. */
export interface AccountViewProps {
  /** Translate function of the page's own namespace. */
  readonly t: Translate
  /** Tenant-scoped connection. */
  readonly connection: ChannelConnection
  /** Tenant and identity the page acts within. */
  readonly scope: AccountScope
}

/** Props of {@link AccountSection}. */
export interface AccountSectionProps<E extends object> {
  /** Translate function handed to the page. */
  readonly t: Translate
  /** Connection whose RPC carrier reads the scope and the page's endpoints. */
  readonly connection: ChannelConnection
  /** Page heading shown before tenant data is available, when outside a dialog. */
  readonly title?: string | undefined
  /** The page component. */
  readonly view: ComponentType<AccountViewProps & E>
  /** Extra props handed to the page. */
  readonly extra?: E | undefined
}

/** Props of the voice page, which can insert its transcript into the composer. */
export interface VoiceViewProps extends AccountViewProps {
  /** Composer actions, present only inside the composer activity. */
  readonly inputActions?: InputActions | undefined
  /** Insert into the selected conversation from standalone settings. */
  readonly insertDraft?: ((text: string) => boolean) | undefined
  /** Whether the composer currently refuses interaction. */
  readonly locked?: boolean | undefined
}

/** Props of {@link AccountConfirmation}. */
export interface AccountConfirmationProps {
  /** Translate function of the account namespace. */
  readonly t: Translate
  /** Dialog heading. */
  readonly title: string
  /** Name of the affected key. */
  readonly description: string
  /** Whether an operation is in flight. */
  readonly busy: boolean
  /** Failure of the last attempt. */
  readonly error: ChannelError | null
  /** Confirm action. */
  readonly confirm: () => void
  /** Dismiss action. */
  readonly close: () => void
}

/** The key-confirmation heading each key operation maps onto. */
const KEY_TITLES = { enable: 'enableKey', disable: 'disableKey' } as const

/** Key limit fields displayed under each key's name. */
const LIMIT_FIELDS: readonly (readonly [string, string])[] = [
  ['rateLimitRPM', 'RPM'], ['rateLimitTPM', 'TPM'], ['rateLimitQPS', 'QPS'],
  ['rateLimitRPH', 'RPH'], ['rateLimitRPD', 'RPD'],
  ['rateLimitConcurrency', 'concurrency'], ['weeklyTokenQuota', 'weeklyQuota'], ['weeklyQuotaDays', 'quotaDays'],
]

/** Largest audio payload the voice endpoints accept. */
const MAX_AUDIO_BYTES = 8 * 1024 * 1024

/** Audio media types the voice endpoints accept, keyed by file extension. */
const VOICE_TYPES: Readonly<Record<string, string>> = {
  aac: 'audio/aac', flac: 'audio/flac', m4a: 'audio/mp4', mp3: 'audio/mpeg',
  ogg: 'audio/ogg', wav: 'audio/wav', webm: 'audio/webm',
}

/** One in-flight microphone capture. */
interface Capture {
  /** Microphone stream, once the browser granted it. */
  stream?: MediaStream
  /** Recorder writing the stream. */
  recorder?: MediaRecorder
  /** Timer stopping the capture at its ceiling. */
  timer?: number
}

/**
 * Read one audio file as base64 text.
 * @param file - the selected or recorded audio file.
 * @returns the base64 payload.
 */
function encodeAudio(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => { reject(reader.error) }
    reader.onload = () => { resolve(String(reader.result).split(',')[1] ?? '') }
    reader.readAsDataURL(file)
  })
}

/**
 * Read one untyped member off a wire row, whose declared shape names only the
 * fields the pages render by hand.
 * @param row - the wire row.
 * @param key - member name.
 * @returns the member value, or undefined when the row carries none.
 */
function rowField(row: object, key: string): unknown {
  return Object.entries(row).find(([name]) => name === key)?.[1]
}

/**
 * Read one numeric key limit off a key row.
 * @param row - the key row.
 * @param key - limit field name.
 * @returns the limit, or undefined when the row carries none.
 */
function keyLimit(row: KeyRow, key: string): number | undefined {
  const value = rowField(row, key)
  return typeof value === 'number' ? value : undefined
}

/**
 * A modal confirmation dialog shared by every account operation.
 * @param props - heading, body, busy/error state and the two actions.
 * @returns the dialog element.
 */
export function AccountConfirmation({
  t, title, description, busy, error, confirm, close,
}: AccountConfirmationProps): JSX.Element {
  return <Modal
    open
    title={title}
    description={description}
    closeLabel={t('close')}
    closeDisabled={busy}
    onClose={close}
    className="xs-modal xs-confirmation"
    footer={<>
      <Button variant="outline" data-modal-autofocus onClick={close} disabled={busy}>{t('cancel')}</Button>
      <Button variant="primary" onClick={confirm} disabled={busy}>{t(busy ? 'loading' : 'confirm')}</Button>
    </>}
  >
    {error === null ? undefined : <p role="alert" className="xs-field-error">
      {t(error.status === 402 ? 'insufficient' : 'keyActionFailed')}
    </p>}
  </Modal>
}

/**
 * The inference API key page, including the key selected for model requests.
 * @param props - translate function, tenant-scoped connection and scope.
 * @returns the page element.
 */
export function KeySettings({ t, connection, scope }: AccountViewProps): JSX.Element {
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [intent, setIntent] = useState<{ readonly kind: keyof typeof KEY_TITLES; readonly key: KeyRow } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ChannelError | null>(null)
  const pending = useRef(false)
  const keys = useChannel<KeyPage>(
    connection, AIROUTER_CHANNEL, 'keys.list', JSON.stringify({ page, tenantId: scope.tenantId }), revision, t('failed'),
  )
  const reload = (): void => { setRevision(value => value + 1) }
  const rows = keys.data?.items ?? []
  const currentKey = keys.loading || keys.error !== null ? undefined : keys.data?.currentKey
  const consoleUrl = consoleAccountLink(scope, 'tokens')
  const start = (next: typeof intent): void => {
    setError(null)
    setIntent(next)
  }
  const apply = async (): Promise<void> => {
    if (pending.current || intent === null) return
    pending.current = true
    setBusy(true)
    setError(null)
    try {
      const payload = { tenantId: scope.tenantId, id: intent.key.id }
      await callChannel<null>(
        connection, AIROUTER_CHANNEL, `keys.${intent.kind}`, payload, undefined, t('failed'),
      )
      setIntent(null)
      reload()
    } catch (caught) {
      setError(caught instanceof ChannelError ? caught : new ChannelError(t('failed'), undefined))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const limitLabel = (key: string): string => {
    const known = LIMIT_FIELDS.find(([field]) => field === key)?.[1]
    return known === undefined ? key : t(known)
  }
  return <SettingsPage
    title={t('keys')}
    subtitle={`${t('tenant')} · ${scope.tenantName}`}
    controls={consoleUrl === undefined ? null : <a className="xs-billing-link" href={consoleUrl}
      target="_blank" rel="noopener noreferrer">{t('manageKeys')}</a>}
  >
    <div className="xs-content">
      {loadStatus(t, keys, reload)}
      {!keys.loading && keys.error === null && rows.length === 0 ? <SettingsState>{t('keysHint')}</SettingsState> : null}
      {!keys.loading && keys.error === null && keys.data !== undefined && rows.length > 0 && currentKey?.id === undefined
        ? <SettingsState>{t(currentKey === null ? 'noCurrentKey' : 'currentKeyUnavailable')}</SettingsState>
        : null}
      {currentKey == null ? null : <section className="xs-box xs-key-banner" aria-label={t('keyInUse')}>
        <span className="xs-key-banner-icon" aria-hidden="true"><IconLinkOutlineRegular size={18} /></span>
        <div>
          <div className="xs-inline">
            <h3>{t('inferenceKey')}</h3>
            <Tag tone="accent">{currentKey.name ?? currentKey.id}</Tag>
          </div>
          <p className="xs-subtext">{t('inferenceKeyHint')}</p>
        </div>
      </section>}
      {rows.length === 0 ? null : <Records
        label={t('keys')}
        columns={[
          { label: t('keyName'), width: '34%' },
          { label: t('status'), width: '18%' },
          { label: t('expiresAt'), width: '22%' },
          { label: t('actions'), align: 'xs-actions', width: '26%' },
        ]}
        rows={rows.map((row) => {
          const expired = row.expiresAt !== undefined && row.expiresAt > 0 && row.expiresAt * 1000 <= Date.now()
          const restrictions = LIMIT_FIELDS.flatMap(([key]) => {
            const value = keyLimit(row, key)
            return value !== undefined && value > 0 ? [`${limitLabel(key)} ${activityNumber(value)}`] : []
          })
          if (row.allowedIPs !== undefined && row.allowedIPs.length > 0) {
            restrictions.push(t('allowedIPs', { addresses: row.allowedIPs.join(', ') }))
          }
          return {
            key: String(row.id),
            cells: [
              <div key="name">
                <div className="xs-inline">
                  <CellTitle title={row.name} detail={row.disabledBy === 'admin' ? t('adminDisabled') : null} />
                  {String(row.id) === currentKey?.id ? <Tag tone="accent">{t('keyInUse')}</Tag> : null}
                </div>
                {restrictions.length === 0 ? null : <div className="xs-inline xs-key-limits">
                  {restrictions.map(restriction => <Tag key={restriction}>{restriction}</Tag>)}
                </div>}
              </div>,
              <Tag key="state" tone={row.enabled === true && !expired ? 'positive' : undefined}>
                {t(expired ? 'expired' : row.enabled === true ? 'keyActive' : 'keyInactive')}
              </Tag>,
              row.expiresAt === undefined || row.expiresAt === 0 ? t('noExpiry') : timestamp(row.expiresAt),
              <div key="actions">
                {action(
                  t(row.enabled === true ? 'disableShort' : 'enableShort'),
                  () => { start({ kind: row.enabled === true ? 'disable' : 'enable', key: row }) },
                  {
                    compact: true,
                    disabled: row.disabledBy === 'admin' || keys.loading || intent !== null,
                    accessibleName: `${t(row.enabled === true ? 'disableKey' : 'enableKey')} · ${row.name ?? ''}`,
                  },
                )}
              </div>,
            ],
          }
        })}
      />}
      {pagination(t, page, page < (keys.data?.totalPages ?? 1), setPage, keys.loading || intent !== null)}
    </div>
    {intent === null ? null : <AccountConfirmation
      t={t}
      title={t(KEY_TITLES[intent.kind])}
      busy={busy}
      error={error}
      confirm={() => { void apply() }}
      close={() => { start(null) }}
      description={intent.key.name ?? String(intent.key.id)}
    />}
  </SettingsPage>
}

/**
 * The voice page: transcribe an audio file or read text aloud.
 * @param props - translate function, tenant-scoped connection, scope and composer actions.
 * @returns the page element.
 */
export function VoiceSettings({ t, connection, scope, inputActions, insertDraft, locked }: VoiceViewProps): JSX.Element {
  const [revision, refresh] = useState(0)
  const [kind, setKind] = useState<'transcribe' | 'speech'>('transcribe')
  const [model, selectModel] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const [file, chooseFile] = useState<File | null>(null)
  const [fileInvalid, setFileInvalid] = useState(false)
  const [dragging, setDragging] = useState(false)
  const fileError = useId()
  const [text, setText] = useState('')
  const [voice, setVoice] = useState('')
  const [result, setResult] = useState<VoiceResult | null>(null)
  const [mediaUrl, setMediaUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [recording, setRecording] = useState('idle')
  const [busy, setBusy] = useState(false)
  const active = useRef<Capture | null>(null)
  const op = useRef<AbortController | null>(null)
  const models = useChannel<readonly VoiceModel[]>(
    connection, AIROUTER_CHANNEL, 'voice.models', '', revision, t('failed'),
  )
  const available = (models.data ?? []).filter(row => kind === 'transcribe' ? row.transcription === true : row.speech === true)
  const route = available.find(row => row.id === model) ?? available[0]
  const stopCapture = (): void => {
    const capture = active.current
    active.current = null
    if (capture === null) return
    globalThis.clearTimeout(capture.timer)
    if (capture.recorder?.state === 'recording') capture.recorder.stop()
    for (const track of capture.stream?.getTracks() ?? []) track.stop()
  }
  useEffect(() => () => {
    op.current?.abort()
    stopCapture()
  }, [])
  useEffect(() => {
    if (result?.data === undefined) {
      setMediaUrl(null)
      return
    }
    const bytes = Uint8Array.from(atob(result.data), character => character.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes], { ...(result.mime === undefined ? {} : { type: result.mime }) }))
    setMediaUrl(url)
    return () => { URL.revokeObjectURL(url) }
  }, [result])
  const beginCapture = async (): Promise<void> => {
    if (active.current !== null) return
    const capture: Capture = {}
    active.current = capture
    setRecording('opening')
    setFileInvalid(false)
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (active.current !== capture) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      capture.stream = stream
      const recorder = new MediaRecorder(stream)
      capture.recorder = recorder
      const chunks: Blob[] = []
      let size = 0
      const fail = (message: string): void => {
        if (active.current !== capture) return
        stopCapture()
        setRecording('idle')
        setError(message)
      }
      recorder.ondataavailable = (event) => {
        if (active.current !== capture || event.data.size === 0) return
        size += event.data.size
        if (size > MAX_AUDIO_BYTES) fail(t('voiceFileLimit'))
        else chunks.push(event.data)
      }
      recorder.onerror = () => { fail(t('voiceRecordingFailed')) }
      recorder.onstop = () => {
        if (active.current !== capture) return
        const mime = recorder.mimeType.split(';')[0] ?? ''
        const extension = Object.keys(VOICE_TYPES).find(key => VOICE_TYPES[key] === mime)
        stopCapture()
        setRecording('idle')
        if (size > 0 && extension !== undefined) {
          chooseFile(new File(chunks, `recording.${extension}`, { type: mime }))
        } else {
          setError(t('voiceRecordingFailed'))
        }
      }
      recorder.start(1000)
      capture.timer = globalThis.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop()
      }, 60_000)
      setRecording('capturing')
    } catch (_failure) {
      if (active.current === capture) {
        stopCapture()
        setRecording('idle')
        setError(t('voiceRecordingFailed'))
      }
    }
  }
  const run = async (): Promise<void> => {
    if (op.current !== null || route === undefined) return
    const controller = new AbortController()
    op.current = controller
    setBusy(true)
    setFileInvalid(false)
    setError(null)
    setResult(null)
    try {
      const payload: Record<string, unknown> = { tenantId: scope.tenantId, model: route.id }
      if (kind === 'transcribe') {
        const type = file?.type.split(';')[0]
        const extension = file?.name.split('.').pop()?.toLowerCase()
        const mime = type !== undefined && Object.values(VOICE_TYPES).includes(type)
          ? type
          : (extension === undefined ? undefined : VOICE_TYPES[extension])
        if (file === null || mime === undefined || file.size === 0 || file.size > MAX_AUDIO_BYTES) {
          setFileInvalid(true)
          return
        }
        payload['mime'] = mime
        payload['data'] = await encodeAudio(file)
      } else {
        payload['text'] = text
        payload['voice'] = voice
      }
      controller.signal.throwIfAborted()
      const value = await callChannel<VoiceResult>(
        connection, AIROUTER_CHANNEL, `voice.${kind}`, payload, controller.signal, t('failed'),
      )
      if (!controller.signal.aborted) setResult(value)
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(t(failure instanceof ChannelError && failure.status === 402 ? 'insufficient' : 'voiceRunFailed'))
      }
    } finally {
      op.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const processing = busy || recording !== 'idle'
  const acceptFile = (selected: File): void => {
    chooseFile(selected)
    setFileInvalid(false)
    setError(null)
  }
  const transcriptText = result?.text
  const fields = <div className="xs-content xs-voice">
    {loadStatus(t, models, () => { refresh(value => value + 1) })}
    {!models.loading && models.error === null && route === undefined
      ? <p className="xs-subtext">{t('voiceNoModels')}</p> : null}
    {route === undefined ? null : <label className="xs-field xs-voice-model">
      {t('model')}
      <select
        style={selectStyle}
        value={route.id}
        disabled={processing}
        onChange={(event) => { selectModel(event.target.value) }}
      >
        {available.map(item => <option key={item.id} value={item.id}>
          {[item.name, item.channel].filter(Boolean).join(' · ')}
        </option>)}
      </select>
    </label>}
    {kind === 'transcribe' && route !== undefined ? <div className="xs-field">
      <input
        ref={fileInput}
        type="file"
        hidden
        disabled={processing}
        accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.flac,.aac"
        onChange={(event) => {
          const selected = event.currentTarget.files?.[0]
          if (selected !== undefined) acceptFile(selected)
          event.currentTarget.value = ''
        }}
      />
      <div className="xs-voice-drop"
        data-dragging={dragging || undefined} data-recording={recording === 'capturing' || undefined}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          if (!processing) setDragging(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          const selected = event.dataTransfer.files[0]
          if (!processing && selected !== undefined) acceptFile(selected)
        }}
      >
        <span className="xs-voice-drop-icon" aria-hidden="true">
          {recording === 'capturing' ? <span className="xs-voice-wave"><i /><i /><i /><i /><i /></span>
            : <IconMicrophoneOutlineRegular size={20} />}
        </span>
        {recording === 'capturing' ? <span role="status" className="xs-subtext">{t('voiceRecording')}</span> : null}
        <div className="xs-inline">
          {recording === 'idle' && navigator.mediaDevices?.getUserMedia !== undefined && typeof MediaRecorder !== 'undefined'
            ? action(t('voiceRecord'), () => { void beginCapture() }, { disabled: busy, primary: true }) : null}
          {recording === 'capturing'
            ? action(t('voiceStop'), () => { active.current?.recorder?.stop() }, { primary: true }) : null}
          {recording === 'idle' ? <Button
            variant="outline" disabled={processing} aria-invalid={fileInvalid}
            aria-describedby={fileInvalid ? fileError : undefined} onClick={() => { fileInput.current?.click() }}
          >{t('voiceChooseFile')}</Button> : action(t('cancel'), () => { stopCapture(); setRecording('idle') })}
        </div>
        <p className="xs-subtext">{t('voiceDropHint')}</p>
        {file === null ? null : <span className="xs-file-name" aria-live="polite">{file.name}</span>}
      </div>
      {fileInvalid ? <p id={fileError} role="alert" className="xs-field-error">{t('voiceFileLimit')}</p> : null}
    </div> : null}
    {kind === 'speech' && route !== undefined ? <div className="xs-content">
      <label className="xs-field">
        {t('voiceText')}
        <textarea
          rows={4}
          maxLength={4096}
          disabled={processing}
          value={text}
          onChange={(event) => { setText(event.target.value) }}
          style={{ ...inputStyle, height: 'auto', resize: 'vertical' }}
        />
      </label>
      <label className="xs-field">
        {t('voiceName')}
        <input
          style={inputStyle}
          maxLength={80}
          disabled={processing}
          value={voice}
          onChange={(event) => { setVoice(event.target.value) }}
        />
      </label>
    </div> : null}
    {route === undefined ? null : <div style={accountRowStyle}>
      {action(t(busy ? 'loading' : kind), () => { void run() }, {
        primary: true,
        disabled: processing || (kind === 'transcribe' ? file === null : text.trim() === ''),
      })}
    </div>}
    {error === null ? null : <p role="alert" className="xs-field-error">{error}</p>}
    {mediaUrl === null ? null : <audio controls={true} src={mediaUrl} style={{ width: '100%' }} />}
    {typeof transcriptText === 'string'
      ? <div className="xs-content">
        <label className="xs-field">
          {t('transcript')}
          <textarea
            readOnly={true}
            value={transcriptText}
            rows={4}
            style={{ ...inputStyle, height: 'auto', resize: 'vertical' }}
          />
        </label>
        {inputActions === undefined && insertDraft === undefined ? null : <div style={accountRowStyle}>
          {action(t('insertDraft'), () => {
            const inserted = inputActions === undefined
              ? insertDraft?.(transcriptText) === true : inputActions.insertText(transcriptText, inputActions.captureInsertion())
            if (inserted) setResult(null)
            else setError(t('voiceDraftError'))
          }, { disabled: locked === true || transcriptText === '' })}
        </div>}
      </div>
      : null}
  </div>
  return inputActions !== undefined ? fields : <SettingsPage title={t('voice')} subtitle={t('voiceBilled')}>
    <div className="xs-box xs-voice-card xs-voice-tabs">
      <Choices
        label={t('voice')}
        options={[['transcribe', t('transcribe')], ['speech', t('speech')]]}
        value={kind}
        disabled={processing}
        change={(mode) => {
          setKind(mode === 'speech' ? 'speech' : 'transcribe')
          setResult(null)
          setFileInvalid(false)
          setError(null)
        }}
      >{fields}</Choices>
    </div>
  </SettingsPage>
}

/**
 * The composer activity that opens the voice page in a modal dialog.
 * @param props - the composer activity's runtime share, the locale seat and the connection.
 * @returns the activity element.
 */
export function VoiceComposer({
  t, connection, inputActions, locked,
}: PropsRuntime<'conversation.input.activity'> & PropsLocale<'xiaoshiAirouterAccount'> & InjectFace<AccountInjected>): JSX.Element {
  const [open, setOpen] = useState(false)
  const close = (): void => { setOpen(false) }
  return <>
    {action(t('voice'), () => { setOpen(true) }, { compact: true, disabled: locked })}
    <Modal
      open={open}
      onClose={close}
      title={t('voice')}
      description={t('voiceBilled')}
      closeLabel={t('close')}
      className="xs-modal xs-voice-dialog"
      contentClassName="xs-modal-content"
    >
      {open ? <AccountSection t={t} connection={connection} view={VoiceSettings} extra={{ inputActions, locked }} /> : null}
    </Modal>
  </>
}

/**
 * Read the tenant scope, then render one account page against a connection
 * that stamps every payload with that tenant.
 * @param props - translate function, connection, page component and extra props.
 * @returns the wrapper element.
 */
export function AccountSection<E extends object>({
  t, connection, title, view: View, extra,
}: AccountSectionProps<E>): JSX.Element {
  const [revision, refresh] = useState(0)
  const [openingBrowser, setOpeningBrowser] = useState(false)
  const [browserFailed, setBrowserFailed] = useState(false)
  const state = useChannel<AccountScope>(connection, AIROUTER_CHANNEL, 'account.scope', '', revision, t('failed'))
  const scope = state.loading || state.error !== null ? undefined : state.data
  const tenantId = scope?.tenantId
  const scoped = useMemo<ChannelConnection>(() => ({
    rpc: {
      call: (channel, endpoint, payload, signal) =>
        connection.rpc.call(channel, endpoint, { ...(payload as object), tenantId }, signal),
    },
  }), [connection, tenantId])
  useEffect(() => desktopBridge()?.subscribeXiaoshiIdentity?.(() => {
    setBrowserFailed(false)
    refresh(value => value + 1)
  }), [])
  const openSignIn = desktopBridge()?.xiaoshiSignIn
  const signIn = async (): Promise<void> => {
    if (openSignIn === undefined || openingBrowser) return
    setBrowserFailed(false)
    setOpeningBrowser(true)
    try {
      await openSignIn()
    } catch {
      setBrowserFailed(true)
    } finally {
      setOpeningBrowser(false)
    }
  }
  // The extras reach the page through the spread; the component's own
  // signature is checked at the call site, where the extras are declared.
  const Page = View as ComponentType<AccountViewProps>
  if (scope !== undefined) {
    return <Page
      key={JSON.stringify([scope.tenantId, scope.username])}
      t={t}
      connection={scoped}
      scope={scope}
      {...(extra ?? {})}
    />
  }

  const status = state.error?.code === 'xiaoshi-airouter/no-credential'
    ? <div className="xs-box xs-state xs-toolbar">
      <span role="status">{t('signInRequired')}</span>
      {openSignIn !== undefined ? action(t('signIn'), () => { void signIn() }, { disabled: openingBrowser, primary: true }) : null}
      {browserFailed ? <p role="alert" className="xs-field-error">{t('openSignInFailed')}</p> : null}
    </div>
    : state.error?.code === 'xiaoshi-airouter/no-tenant'
      ? <SettingsState>{t('tenantRequired')}</SettingsState>
      : loadStatus(t, state, () => { refresh(value => value + 1) })
  return title === undefined ? <>{status}</> : <SettingsPage title={title}>{status}</SettingsPage>
}

/** Props of {@link BillingEntry}. */
export type BillingEntryProps = AccountEntryProps<'xiaoshiAirouterAccount'>

/**
 * Settings entry rendering the plans-and-billing page.
 * @param props - the shell's runtime share, the locale seat and the connection.
 * @returns the page element.
 */
export function BillingEntry({ t, connection }: BillingEntryProps): JSX.Element {
  return <AccountSection t={t} connection={connection} title={t('plans')} view={BillingSettings} />
}

/**
 * Settings entry rendering the inference API key page.
 * @param props - the shell's runtime share, the locale seat and the connection.
 * @returns the page element.
 */
export function KeysEntry({ t, connection }: BillingEntryProps): JSX.Element {
  return <AccountSection t={t} connection={connection} title={t('keys')} view={KeySettings} />
}

/**
 * Settings entry rendering the standalone voice page.
 * @param props - the shell's runtime share, the locale seat and the connection.
 * @returns the page element.
 */
export function VoiceEntry({ t, connection, close, insertDraft }: AccountEntryProps<'xiaoshiAirouterAccount', AccountInjected & {
  readonly insertDraft?: ((text: string) => boolean) | undefined
}>): JSX.Element {
  const insert = insertDraft === undefined ? undefined : (text: string): boolean => {
    if (!insertDraft(text)) return false
    close()
    return true
  }
  return <AccountSection t={t} connection={connection} title={t('voice')} view={VoiceSettings} extra={{ insertDraft: insert }} />
}
