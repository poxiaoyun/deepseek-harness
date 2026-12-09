/** The AIRouter account pages: billing, keys, pricing, voice, and the scope wrapper. */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ComponentType, JSX, ReactNode } from 'react'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type { InjectFace, PropsLocale, PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { AirouterModelsSection, AirouterSection } from './airouter.tsx'
import { BillingSettings } from './billing.tsx'
import { desktopBridge } from './desktop.ts'
import {
  CellTitle, Records, SearchField, SettingsPage, SettingsState, Tag, action,
  loadStatus, pagination, section,
} from './primitives.tsx'
import { accountAmount, activityNumber, timestamp } from './format.ts'
import {
  accountErrorStyle, accountRowStyle, accountStackStyle, accountValueStyle, buttonStyle, cardStyle, inputStyle,
  rangeButtonStyle, statLabelStyle,
} from './styles.ts'
import {
  AIROUTER_CHANNEL, callChannel, useChannel, type AccountScope, type ChannelConnection,
  ChannelError, type KeyPage, type KeyRow, type PricePage, type PriceRow, type VoiceModel, type VoiceResult,
} from './wire.ts'

/** Business face every account page receives from its settings-section entry. */
export interface AccountInjected {
  /** Connection whose RPC carrier reaches the AIRouter channel. */
  readonly connection: ChannelConnection
}

/** Business face of the model catalogue entry, which resolves catalogue text. */
export interface ResolveInjected {
  /** Resolve one catalogue text through the active language. */
  readonly resolveText: (text: LocalizedText) => string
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
  /** The page component. */
  readonly view: ComponentType<AccountViewProps & E>
  /** Extra props handed to the page. */
  readonly extra?: E | undefined
}

/** Props of the voice page, which can insert its transcript into the composer. */
export interface VoiceViewProps extends AccountViewProps {
  /** Composer actions, present only inside the composer activity. */
  readonly inputActions?: InputActions | undefined
  /** Whether the composer currently refuses interaction. */
  readonly locked?: boolean | undefined
}

/** Props of {@link AccountConfirmation}. */
export interface AccountConfirmationProps {
  /** Translate function of the account namespace. */
  readonly t: Translate
  /** Dialog heading. */
  readonly title: string
  /** Dialog body. */
  readonly body?: ReactNode | undefined
  /** Whether an operation is in flight. */
  readonly busy: boolean
  /** Failure of the last attempt. */
  readonly error: ChannelError | null
  /** Whether the confirm action refuses interaction. */
  readonly disabled: boolean
  /** Confirm action. */
  readonly confirm: () => void
  /** Dismiss action. */
  readonly close: () => void
  /** Extra controls between the body and the actions. */
  readonly children?: ReactNode | undefined
}

/** The key-confirmation heading each key operation maps onto. */
const KEY_TITLES = { enable: 'enableKey', disable: 'disableKey' } as const

/** Key limit fields displayed under each key's name. */
const LIMIT_FIELDS: readonly (readonly [string, string])[] = [
  ['rateLimitRPM', 'RPM'], ['rateLimitTPM', 'TPM'], ['rateLimitQPS', 'QPS'],
  ['rateLimitRPH', 'RPH'], ['rateLimitRPD', 'RPD'],
  ['rateLimitConcurrency', 'concurrency'], ['weeklyTokenQuota', 'weeklyQuota'], ['weeklyQuotaDays', 'quotaDays'],
]

/** Price columns of the pricing table, as `[field, labelKey]` pairs. */
const PRICE_COLUMNS: readonly (readonly [string, string])[] = [
  ['inputPrice', 'inputPrice'], ['outputPrice', 'outputPrice'], ['cacheReadPrice', 'cacheRead'],
  ['cacheWritePrice', 'cacheWrite'], ['requestPrice', 'requestPrice'],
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
 * Read one price field off a price row.
 * @param row - the price row.
 * @param key - price field name.
 * @returns the decimal price text, or undefined when the row carries none.
 */
function priceField(row: PriceRow, key: string): string | undefined {
  const value = rowField(row, key)
  return typeof value === 'string' ? value : undefined
}

/**
 * A modal confirmation dialog shared by every account operation.
 * @param props - heading, body, busy/error state and the two actions.
 * @returns the dialog element.
 */
export function AccountConfirmation({
  t, title, body, busy, error, disabled, confirm, close, children,
}: AccountConfirmationProps): JSX.Element {
  const heading = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const backButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    element.showModal()
    backButton.current?.focus()
    return () => { if (element.open) element.close() }
  }, [])
  return <dialog
    ref={dialog}
    className="xs-dialog"
    aria-labelledby={heading}
    aria-busy={busy}
    onCancel={(event) => {
      event.preventDefault()
      event.stopPropagation()
      if (!busy) close()
    }}
    onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}
  >
    <form className="xs-content" onSubmit={(event) => {
      event.preventDefault()
      if (!busy && !disabled) confirm()
    }}>
      <h3 id={heading}>{title}</h3>
      {body}
      {children}
      {error === null
        ? null
        : <p role="alert" className="xs-subtext xs-failure">
          {error.status === 402 ? t('insufficient') : error.message}
        </p>}
      <div className="xs-dialog-actions">
        <button type="button" ref={backButton} onClick={close} disabled={busy} style={buttonStyle(false)}>
          {t('back')}
        </button>
        <button type="submit" disabled={busy || disabled} style={buttonStyle(true)}>
          {t(busy ? 'loading' : 'confirm')}
        </button>
      </div>
    </form>
  </dialog>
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
  >
    <div className="xs-content">
      {loadStatus(t, keys, reload)}
      {!keys.loading && keys.error === null && rows.length === 0 ? <SettingsState>{t('keysHint')}</SettingsState> : null}
      {!keys.loading && keys.error === null && keys.data !== undefined && rows.length > 0 && currentKey?.id === undefined
        ? <SettingsState>{t(currentKey === null ? 'noCurrentKey' : 'currentKeyUnavailable')}</SettingsState>
        : null}
      {currentKey !== undefined && currentKey !== null && !rows.some(row => String(row.id) === currentKey.id)
        ? <SettingsState>{t('keyInUse')} · {currentKey.name ?? currentKey.id}</SettingsState>
        : null}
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
          if (row.allowedIPs !== undefined && row.allowedIPs.length > 0) restrictions.push(row.allowedIPs.join(', '))
          return {
            key: String(row.id),
            cells: [
              <div key="name">
                <div className="xs-inline">
                  <CellTitle title={row.name} detail={row.disabledBy === 'admin' ? t('adminDisabled') : null} />
                  {String(row.id) === currentKey?.id ? <Tag tone="positive">{t('keyInUse')}</Tag> : null}
                </div>
                {restrictions.length === 0 ? null : <details>
                  <summary className="xs-group-meta">{t('optional')}</summary>
                  <span className="xs-subtext">{restrictions.join(' · ')}</span>
                </details>}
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
      disabled={false}
      body={<strong>{intent.key.name ?? intent.key.id}</strong>}
    />}
  </SettingsPage>
}

/**
 * The model pricing page.
 * @param props - translate function, tenant-scoped connection and scope.
 * @returns the page element.
 */
export function AirouterPrices({ t, connection, scope }: AccountViewProps): JSX.Element {
  const [revision, refresh] = useState(0)
  const [filter, setFilter] = useState('')
  const prices = useChannel<PricePage>(connection, AIROUTER_CHANNEL, 'account.prices', '', revision, t('failed'))
  const needle = filter.trim().toLocaleLowerCase()
  const rows = (prices.data?.items ?? []).filter(row =>
    `${row.modelPattern ?? ''} ${row.channelScope ?? ''} ${row.channelId ?? ''}`
      .toLocaleLowerCase().includes(needle))
  return <SettingsPage title={t('rates')} subtitle={`${t('tenant')} · ${scope.tenantName}`}>
    {loadStatus(t, prices, () => { refresh(value => value + 1) })}
    {prices.data?.associated === false ? <SettingsState>{t('noRates')}</SettingsState> : null}
    {prices.data?.associated !== true ? null : <div className="xs-content">
      <p className="xs-group-meta">{t('ratesUnit')}</p>
      <div className="xs-toolbar">
        <SearchField label={t('filterRates')} value={filter} change={setFilter} />
        <span className="xs-subtext" aria-live="polite">
          {`${t('resultCount')} ${activityNumber(rows.length)}`}
        </span>
      </div>
      {rows.length === 0
        ? <SettingsState>{t(filter.trim() === '' ? 'empty' : 'noMatches')}</SettingsState>
        : <Records
          label={t('rates')}
          columns={[
            { label: t('model'), width: '31%' },
            ...PRICE_COLUMNS.map(([, label]) => ({ label: t(label), align: 'xs-number', width: '13.8%' })),
          ]}
          rows={rows.map(row => ({
            key: row.id,
            cells: [
              <CellTitle
                key="model"
                title={row.modelPattern}
                detail={[
                  row.channelScope,
                  row.channelId,
                  row.effectiveFromTimestamp === undefined || row.effectiveFromTimestamp === 0
                    ? undefined : timestamp(row.effectiveFromTimestamp),
                  row.effectiveToTimestamp === undefined || row.effectiveToTimestamp === 0
                    ? undefined : timestamp(row.effectiveToTimestamp),
                ].filter(Boolean).join(' · ')}
              />,
              ...PRICE_COLUMNS.map(([key]) => accountAmount(priceField(row, key))),
            ],
          }))}
        />}
    </div>}
  </SettingsPage>
}

/**
 * The voice page: transcribe an audio file or read text aloud.
 * @param props - translate function, tenant-scoped connection, scope and composer actions.
 * @returns the page element.
 */
export function VoiceSettings({ t, connection, scope, inputActions, locked }: VoiceViewProps): JSX.Element {
  const [revision, refresh] = useState(0)
  const [kind, setKind] = useState('transcribe')
  const [model, selectModel] = useState('')
  const [file, chooseFile] = useState<File | null>(null)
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
          throw new Error(t('voiceFileLimit'))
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
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(caught instanceof Error ? caught.message : t('failed'))
      }
    } finally {
      op.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const processing = busy || recording !== 'idle'
  const transcriptText = result?.text
  return section(t('voice'),
    <p key="billed" style={statLabelStyle}>{t('voiceBilled')}</p>,
    inputActions !== undefined ? null : <div key="modes" style={accountRowStyle}>
      {['transcribe', 'speech'].map(mode => <button
        key={mode}
        type="button"
        style={rangeButtonStyle(kind === mode)}
        aria-pressed={kind === mode}
        disabled={processing}
        onClick={() => {
          setKind(mode)
          setResult(null)
          setError(null)
        }}
      >{t(mode)}</button>)}
    </div>,
    loadStatus(t, models, () => { refresh(value => value + 1) }),
    !models.loading && models.error === null && available.length === 0
      ? <p key="noModels" style={statLabelStyle}>{t('voiceNoModels')}</p> : null,
    available.length === 0 || route === undefined ? null : <label key="model" style={accountStackStyle}>
      {t('model')}
      <select
        style={inputStyle}
        value={route.id}
        disabled={processing}
        onChange={(event) => { selectModel(event.target.value) }}
      >
        {available.map(item => <option key={item.id} value={item.id}>
          {[item.name, item.channel].filter(Boolean).join(' · ')}
        </option>)}
      </select>
    </label>,
    kind === 'transcribe' && route !== undefined ? <div key="file" style={accountStackStyle}>
      <label style={accountStackStyle}>
        {t('voiceFile')}
        <input
          type="file"
          disabled={processing}
          accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.flac,.aac"
          onChange={(event) => { chooseFile(event.target.files?.[0] ?? null) }}
        />
      </label>
      <div style={accountRowStyle}>
        {recording === 'idle' && navigator.mediaDevices?.getUserMedia !== undefined && typeof MediaRecorder !== 'undefined'
          ? action(t('voiceRecord'), () => { void beginCapture() }, { disabled: busy }) : null}
        {recording === 'capturing'
          ? action(t('voiceStop'), () => { active.current?.recorder?.stop() }, { primary: true }) : null}
        {recording !== 'idle'
          ? action(t('back'), () => { stopCapture(); setRecording('idle') }) : null}
        {file === null ? null : <span style={accountValueStyle}>{file.name}</span>}
      </div>
    </div> : null,
    kind === 'speech' && route !== undefined ? <div key="speech" style={accountStackStyle}>
      <label style={accountStackStyle}>
        {t('voiceText')}
        <textarea
          rows={4}
          maxLength={4096}
          disabled={processing}
          value={text}
          onChange={(event) => { setText(event.target.value) }}
          style={{ ...inputStyle, minHeight: 90, resize: 'vertical' }}
        />
      </label>
      <label style={accountStackStyle}>
        {t('voiceName')}
        <input
          style={inputStyle}
          maxLength={80}
          disabled={processing}
          value={voice}
          onChange={(event) => { setVoice(event.target.value) }}
        />
      </label>
    </div> : null,
    route === undefined ? null : <div key="run" style={accountRowStyle}>
      {action(t(busy ? 'loading' : kind), () => { void run() }, {
        primary: true,
        disabled: processing || (kind === 'transcribe' ? file === null : text.trim() === ''),
      })}
    </div>,
    error === null ? null : <p key="error" role="alert" style={accountErrorStyle}>{error}</p>,
    mediaUrl === null ? null : <audio key="audio" controls={true} src={mediaUrl} style={{ width: '100%' }} />,
    typeof transcriptText === 'string'
      ? <div key="transcript" style={accountStackStyle}>
        <label style={accountStackStyle}>
          {t('transcript')}
          <textarea
            readOnly={true}
            value={transcriptText}
            rows={4}
            style={{ ...inputStyle, minHeight: 90 }}
          />
        </label>
        {inputActions === undefined ? null : action(t('insertDraft'), () => {
          if (inputActions.insertText(transcriptText, inputActions.captureInsertion())) setResult(null)
          else setError(t('voiceDraftError'))
        }, { disabled: locked === true || transcriptText === '' })}
      </div>
      : null,
  )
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
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (open && element !== null && !element.open) element.showModal()
  }, [open])
  return <>
    {action(t('voice'), () => { setOpen(true) }, { disabled: locked })}
    {open
      ? <dialog
        ref={dialog}
        aria-label={t('voice')}
        onClose={() => { setOpen(false) }}
        style={{
          ...cardStyle,
          background: 'var(--dsw-alias-bg-base)',
          color: 'var(--dsw-alias-label-primary)',
          width: 'min(480px, calc(100vw - 48px))',
          maxHeight: 'calc(100dvh - 48px)',
          overflow: 'auto',
        }}
      >
        <div style={accountStackStyle}>
          {action(t('back'), () => { dialog.current?.close() })}
          <AccountSection
            t={t}
            connection={connection}
            view={VoiceSettings}
            extra={{ inputActions, locked }}
          />
        </div>
      </dialog>
      : null}
  </>
}

/**
 * Read the tenant scope, then render one account page against a connection
 * that stamps every payload with that tenant.
 * @param props - translate function, connection, page component and extra props.
 * @returns the wrapper element.
 */
export function AccountSection<E extends object>({
  t, connection, view: View, extra,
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
  if (state.error?.code === 'xiaoshi-airouter/no-credential') {
    return <div className="xs-box xs-state xs-toolbar">
      <span role="status">{t('signInRequired')}</span>
      {openSignIn !== undefined ? action(t('signIn'), () => { void signIn() }, { disabled: openingBrowser }) : null}
      {browserFailed ? <span role="alert" className="xs-failure">{t('openSignInFailed')}</span> : null}
    </div>
  }
  if (state.error?.code === 'xiaoshi-airouter/no-tenant') return <SettingsState>{t('tenantRequired')}</SettingsState>
  // The extras reach the page through the spread; the component's own
  // signature is checked at the call site, where the extras are declared.
  const Page = View as ComponentType<AccountViewProps>
  return <div style={accountStackStyle}>
    {loadStatus(t, state, () => { refresh(value => value + 1) })}
    {scope === undefined ? null : <Page
      key={JSON.stringify([scope.tenantId, scope.username])}
      t={t}
      connection={scoped}
      scope={scope}
      {...(extra ?? {})}
    />}
  </div>
}

/** Props of {@link AirouterUsageEntry}. */
export type AirouterUsageEntryProps = AccountEntryProps<'xiaoshiAirouter'>

/**
 * Settings entry rendering the AIRouter usage page.
 * @param props - the shell's runtime share, the locale seat and the connection.
 * @returns the page element.
 */
export function AirouterUsageEntry({ t, connection }: AirouterUsageEntryProps): JSX.Element {
  return <AccountSection t={t} connection={connection} view={AirouterSection} />
}

/** Props of {@link AirouterModelsEntry}. */
export type AirouterModelsEntryProps = AccountEntryProps<'xiaoshiAirouter', AccountInjected & ResolveInjected>

/**
 * Settings entry rendering the tenant model catalogue.
 * @param props - the shell's runtime share, the locale seat, the connection and the text resolver.
 * @returns the page element.
 */
export function AirouterModelsEntry({ t, connection, resolveText }: AirouterModelsEntryProps): JSX.Element {
  return <AccountSection t={t} connection={connection} view={AirouterModelsSection} extra={{ resolveText }} />
}

/** Props of {@link BillingEntry}. */
export type BillingEntryProps = AccountEntryProps<'xiaoshiAirouterAccount'>

/**
 * Settings entry rendering the plans-and-billing page.
 * @param props - the shell's runtime share, the locale seat and the connection.
 * @returns the page element.
 */
export function BillingEntry({ t, connection }: BillingEntryProps): JSX.Element {
  return <AccountSection t={t} connection={connection} view={BillingSettings} />
}

/**
 * Settings entry rendering the inference API key page.
 * @param props - the shell's runtime share, the locale seat and the connection.
 * @returns the page element.
 */
export function KeysEntry({ t, connection }: BillingEntryProps): JSX.Element {
  return <AccountSection t={t} connection={connection} view={KeySettings} />
}

/**
 * Settings entry rendering the model pricing page.
 * @param props - the shell's runtime share, the locale seat and the connection.
 * @returns the page element.
 */
export function RatesEntry({ t, connection }: BillingEntryProps): JSX.Element {
  return <AccountSection t={t} connection={connection} view={AirouterPrices} />
}

/**
 * Settings entry rendering the standalone voice page.
 * @param props - the shell's runtime share, the locale seat and the connection.
 * @returns the page element.
 */
export function VoiceEntry({ t, connection }: BillingEntryProps): JSX.Element {
  return <AccountSection t={t} connection={connection} view={VoiceSettings} />
}
