/** The AIRouter account pages: billing, keys, pricing, voice, and the scope wrapper. */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ComponentType, JSX, ReactNode } from 'react'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { InjectFace, PropsLocale, PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { AirouterModelsSection, AirouterSection } from './airouter.tsx'
import {
  CellTitle, Choices, Metrics, Records, SearchField, SettingsGroup, SettingsPage, SettingsState, Tag, action,
  checkOption, field, loadStatus, pagination, section, type MetricRow,
} from './primitives.tsx'
import { accountAmount, accountStatus, activityNumber, timestamp } from './format.ts'
import {
  accountErrorStyle, accountRowStyle, accountStackStyle, accountValueStyle, buttonStyle, cardStyle, inputStyle,
  rangeButtonStyle, statLabelStyle,
} from './styles.ts'
import {
  AIROUTER_CHANNEL, callChannel, useChannel, type AccountScope, type AccountOverview, type ChannelConnection,
  ChannelError, type KeyPage, type KeyRow, type Order, type Plan, type PricePage, type PriceRow,
  type PurchasePage,
  type Subscription, type UpgradeQuote, type VoiceModel, type VoiceResult,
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
  /** Confirm button text; the namespace's `confirm` when absent. */
  readonly confirmLabel?: string | undefined
  /** Extra controls between the body and the actions. */
  readonly children?: ReactNode | undefined
}

/** One pending billing operation awaiting confirmation. */
export interface BillingIntent {
  /** Operation kind, which also names the `account.<kind>` endpoint. */
  readonly kind: string
  /** Plan the operation acts on. */
  readonly plan?: Plan | undefined
  /** Subscription the operation acts on. */
  readonly subscription?: Subscription | undefined
  /** Boolean value a setting operation writes. */
  readonly value?: boolean | undefined
  /** Whether overage charging is currently allowed. */
  readonly allowOverage?: boolean | undefined
}

/** Props of {@link BillingConfirmation}. */
export interface BillingConfirmationProps {
  /** Translate function of the account namespace. */
  readonly t: Translate
  /** Connection whose RPC carrier reaches the AIRouter channel. */
  readonly connection: ChannelConnection
  /** Tenant and identity the operation acts within. */
  readonly scope: AccountScope
  /** The pending operation. */
  readonly intent: BillingIntent
  /** Called with the settled order, or null for a setting-only operation. */
  readonly complete: (order: Order | null) => void
  /** Dismiss action. */
  readonly close: () => void
}

/** Props of {@link PlanCards}. */
export interface PlanCardsProps {
  /** Translate function of the account namespace. */
  readonly t: Translate
  /** Plans the tenant may buy. */
  readonly plans: readonly Plan[]
  /** The tenant's current subscription. */
  readonly subscription: Subscription | undefined
  /** Called with the operation the reader picked. */
  readonly select: (intent: BillingIntent) => void
  /** Whether the cards refuse interaction. */
  readonly disabled: boolean
}

/** Props of {@link PurchaseHistory}. */
export interface PurchaseHistoryProps {
  /** Translate function of the account namespace. */
  readonly t: Translate
  /** Connection whose RPC carrier reaches the AIRouter channel. */
  readonly connection: ChannelConnection
  /** Caller-owned refresh counter. */
  readonly revision: number
  /** The order the last confirmed operation settled into. */
  readonly accepted: Order | null
  /** Publishes a settled order the poll observed. */
  readonly acceptedUpdate: (order: Order) => void
}

/** The invoice confirmation kind each setting operation maps onto. */
const INTENT_TITLES: Readonly<Record<string, string>> = { autoRenew: 'renew', overage: 'overage', cancel: 'cancelPlan' }

/** The key-confirmation heading each key operation maps onto. */
const KEY_TITLES: Readonly<Record<string, string>> = {
  create: 'createKey', enable: 'enableKey', disable: 'disableKey', delete: 'deleteKey',
}

/** Key limit fields offered in the create form, as `[field, label]` pairs. */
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
 * Read one stored order key, tolerating a browser that disabled storage.
 * @param identity - the storage key of this operation.
 * @returns the stored key, or null.
 */
function readOrderKey(identity: string): string | null {
  try {
    return sessionStorage.getItem(identity)
  } catch (_error) {
    return null
  }
}

/**
 * Persist one order key so a retried submit reuses the same order.
 * @param identity - the storage key of this operation.
 * @param key - the order key.
 */
function writeOrderKey(identity: string, key: string): void {
  try {
    sessionStorage.setItem(identity, key)
  } catch (_error) {
    // The open form still supports retries through its in-memory key.
  }
}

/**
 * Drop one settled order key.
 * @param identity - the storage key of this operation.
 */
function clearOrderKey(identity: string): void {
  try {
    sessionStorage.removeItem(identity)
  } catch (_error) {
    // The order was acknowledged; a stale key only costs one duplicate guard.
  }
}

/**
 * A modal confirmation dialog shared by every account operation.
 * @param props - heading, body, busy/error state and the two actions.
 * @returns the dialog element.
 */
export function AccountConfirmation({
  t, title, body, busy, error, disabled, confirm, close, confirmLabel, children,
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
          {busy ? t('loading') : confirmLabel ?? t('confirm')}
        </button>
      </div>
    </form>
  </dialog>
}

/**
 * The confirmation of one billing operation, quoting an upgrade before it
 * charges and pinning one order key across retries.
 * @param props - translate function, connection, scope, intent and callbacks.
 * @returns the dialog element.
 */
export function BillingConfirmation({
  t, connection, scope, intent, complete, close,
}: BillingConfirmationProps): JSX.Element {
  const { kind, plan, subscription, value } = intent
  const [autoRenew, setAutoRenew] = useState(plan?.autoRenew === true)
  const [overage, setOverage] = useState(intent.allowOverage === true)
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ChannelError | null>(null)
  const [revision, retry] = useState(0)
  const pending = useRef(false)
  const orderKeys = useRef(new Map<string, string>())
  const quoted = kind === 'upgrade'
  const charged = kind === 'purchase' || kind === 'reset' || quoted
  const quoteTarget = quoted && subscription !== undefined && plan !== undefined
    ? { id: subscription.id, planId: plan.id }
    : null
  const quote = useChannel<UpgradeQuote>(
    connection, AIROUTER_CHANNEL,
    quoteTarget === null ? null : 'account.upgradeQuote',
    quoteTarget === null ? '' : JSON.stringify(quoteTarget),
    revision, t('failed'),
  )
  const charge = quoted ? quote.data?.amount : plan?.price
  const currency = quoted ? quote.data?.currency : plan?.currency
  const confirm = async (): Promise<void> => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError(null)
    try {
      const payload: Record<string, unknown> = {
        tenantId: scope.tenantId,
        id: subscription?.id,
        planId: plan?.id,
        value,
        autoRenew,
        allowOverageCharge: overage,
      }
      if (charged || kind === 'resetQuota') {
        const identity = 'xiaoshi-order:' + JSON.stringify([
          scope.username, scope.tenantId, kind, payload['id'], payload['planId'],
          kind === 'purchase' ? [autoRenew, overage] : null,
        ])
        const orderKey = readOrderKey(identity) ?? orderKeys.current.get(identity) ?? randomUUID()
        payload['orderKey'] = orderKey
        orderKeys.current.set(identity, orderKey)
        writeOrderKey(identity, orderKey)
        const result = await callChannel<Order>(
          connection, AIROUTER_CHANNEL, `account.${kind}`, payload, undefined, t('failed'),
        )
        clearOrderKey(identity)
        complete(result)
      } else {
        await callChannel<null>(connection, AIROUTER_CHANNEL, `account.${kind}`, payload, undefined, t('failed'))
        complete(null)
      }
    } catch (caught) {
      setError(caught instanceof ChannelError ? caught : new ChannelError(t('failed'), undefined))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const messages: string[] = []
  if (charged) messages.push('paymentNotice')
  if (kind === 'reset') messages.push('resetNotice')
  if (kind === 'resetQuota') messages.push('couponNotice')
  if (kind === 'cancel') messages.push('cancelNotice')
  if (kind === 'overage') messages.push('overageNotice')
  const requiresAcceptance = kind === 'reset'
  const titleKey = INTENT_TITLES[kind] ?? kind
  return <AccountConfirmation
    t={t}
    title={t(titleKey)}
    busy={busy}
    error={error}
    confirm={() => { void confirm() }}
    close={close}
    disabled={(charged && (typeof charge !== 'string' || (quoted && (quote.loading || quote.error !== null))))
      || (requiresAcceptance && !accepted)}
    body={<div className="xs-content">
      <div className="xs-capability-main">
        <strong className="xs-plan-name">
          {[scope.tenantName, plan?.name ?? subscription?.planName].filter(Boolean).join(' · ')}
        </strong>
        {typeof value === 'boolean'
          ? <span className="xs-subtext">{t(value ? 'enabled' : 'disabled')}</span> : null}
      </div>
      {quoted ? loadStatus(t, quote, () => { retry(previous => previous + 1) }) : null}
      {charged && typeof charge === 'string'
        ? <div className="xs-inline">
          <span className="xs-plan-price">{accountAmount(charge, currency)}</span>
          <span className="xs-subtext">{t('amount')}</span>
        </div> : null}
      {messages.filter(key => key !== 'resetNotice').map(key =>
        <p key={key} className="xs-group-meta">{t(key)}</p>)}
    </div>}
  >
    {kind === 'purchase' ? checkOption(t('renew'), autoRenew, setAutoRenew, busy) : null}
    {kind === 'purchase' ? checkOption(t('overage'), overage, setOverage, busy) : null}
    {requiresAcceptance ? checkOption(t('resetNotice'), accepted, setAccepted, busy) : null}
  </AccountConfirmation>
}

/**
 * The operation one plan offers to the tenant's current subscription.
 * @param subscription - the tenant's subscription, when it has one.
 * @param plan - the plan being offered.
 * @returns the operation kind.
 */
export function planAction(subscription: Subscription | undefined, plan: Plan): string {
  if (subscription?.status !== 'active') return 'purchase'
  if (subscription.planId === plan.id) return 'current'
  const upgrade = subscription.productId !== undefined && subscription.productId === plan.productId
    && (subscription.planLevel ?? 0) > 0 && (plan.level ?? 0) > (subscription.planLevel ?? 0)
  return upgrade ? 'upgrade' : 'unavailable'
}

/**
 * The purchasable plans, grouped by product.
 * @param props - translate function, plans, subscription and selection callback.
 * @returns the plan cards.
 */
export function PlanCards({ t, plans, subscription, select, disabled }: PlanCardsProps): JSX.Element {
  const products = Map.groupBy(plans, plan => plan.productId ?? plan.id)
  return <>{[...products].map(([productId, list]) => {
    const head = list[0]
    return <section key={productId} className="xs-group">
      {head?.productName === undefined ? null : <h3>{head.productName}</h3>}
      {head?.productDescription === undefined ? null : <p className="xs-group-meta">{head.productDescription}</p>}
      <div className="xs-plan-list">
        {[...list].sort((a, b) => (a.level ?? Infinity) - (b.level ?? Infinity)).map((plan) => {
          const kind = planAction(subscription, plan)
          const highlights = [
            plan.credits === undefined || plan.credits === '' || plan.credits === 0
              ? undefined
              : `${activityNumber(plan.credits)} ${t('credits')}`,
            plan.resetCycle === undefined || plan.resetCycle === ''
              ? undefined
              : `${t('creditReset')} · ${accountStatus(t, plan.resetCycle)}`,
          ].filter(Boolean).join(' · ')
          const details = [plan.description, ...(plan.features ?? [])].filter(Boolean)
          return <article key={plan.id} className="xs-box xs-plan">
            <header className="xs-toolbar">
              <div className="xs-capability-main">
                <h4 className="xs-plan-name">{plan.name}</h4>
                {plan.tagline === undefined || plan.tagline === '' ? null : <span className="xs-subtext">{plan.tagline}</span>}
              </div>
              <div className="xs-inline">
                {plan.recommended === true ? <Tag>{t('recommended')}</Tag> : null}
                {plan.exclusive === true ? <Tag>{t('exclusive')}</Tag> : null}
              </div>
            </header>
            {highlights === '' ? null : <p className="xs-group-meta">{highlights}</p>}
            {details.length === 0 ? null : <details>
              <summary className="xs-group-meta">{t('planDetails')}</summary>
              <ul className="xs-plan-features">
                {details.map((feature, index) => <li key={index} className="xs-group-meta">{feature}</li>)}
              </ul>
            </details>}
            <div className="xs-toolbar">
              <div className="xs-inline">
                <span className="xs-plan-price">{accountAmount(plan.price, plan.currency)}</span>
                <span className="xs-subtext">{accountStatus(t, plan.billingCycle)}</span>
              </div>
              {kind === 'current' || kind === 'unavailable'
                ? <Tag tone={kind === 'current' ? 'positive' : undefined}>{t(kind)}</Tag>
                : action(t(kind), () => { select({ kind, plan, subscription }) }, { disabled, primary: true })}
            </div>
          </article>
        })}
      </div>
    </section>
  })}</>
}

/**
 * The payment and activation state of one order.
 * @param props - translate function and the order.
 * @returns the state element.
 */
export function PurchaseStatus({ t, order }: { readonly t: Translate; readonly order: Order }): JSX.Element {
  const paymentTone = order.paymentState === 'failed' ? 'negative' : order.paymentState === 'paid' ? 'positive' : undefined
  const fulfillmentTone = order.fulfillmentState === 'completed'
    ? 'positive' : order.fulfillmentState === 'canceled' ? 'negative' : undefined
  return <div className="xs-plan-state">
    <div className="xs-inline">
      <span className="xs-plan-price">{accountAmount(order.amount, 'CNY')}</span>
      <Tag tone={paymentTone}>{`${t('payment')} · ${accountStatus(t, order.paymentState)}`}</Tag>
      <Tag tone={fulfillmentTone}>{`${t('fulfillment')} · ${accountStatus(t, order.fulfillmentState)}`}</Tag>
    </div>
    <span className="xs-subtext">
      {[
        accountStatus(t, order.kind === 'renew' ? 'renewKind' : order.kind),
        timestamp(order.creationTimestamp),
        order.orderId,
      ].filter(Boolean).join(' · ')}
    </span>
    {order.error === undefined || order.error === ''
      ? null : <p role="alert" className="xs-subtext xs-failure">{order.error}</p>}
  </div>
}

/**
 * Whether one order is still waiting for its activation.
 * @param order - the order, when one exists.
 * @returns true while activation is pending and payment has not failed.
 */
export function purchasePending(order: Order | null | undefined): boolean {
  return order?.fulfillmentState === 'pending' && order.paymentState !== 'failed'
}

/**
 * The purchase history, polling the detail of an order that is still being
 * activated.
 * @param props - translate function, connection, revision and the accepted order.
 * @returns the history element.
 */
export function PurchaseHistory({
  t, connection, revision, accepted, acceptedUpdate,
}: PurchaseHistoryProps): JSX.Element {
  const [page, setPage] = useState(1)
  const [selected, select] = useState<string | false | null>(null)
  const [refreshToken, refresh] = useState(0)
  const open = selected === null ? accepted?.id : selected
  const orders = useChannel<PurchasePage>(
    connection, AIROUTER_CHANNEL, 'account.purchases', JSON.stringify({ page }), revision + refreshToken, t('failed'),
  )
  const detail = useChannel<Order>(
    connection, AIROUTER_CHANNEL,
    open === undefined || open === false ? null : 'account.purchaseDetail',
    open === undefined || open === false ? '' : JSON.stringify({ id: open }),
    revision + refreshToken, t('failed'),
  )
  const rows = orders.data?.items ?? []
  const current: Order | null = typeof open !== 'string'
    ? null
    : detail.data?.id === open ? detail.data : (accepted?.id === open ? accepted : null)
  useEffect(() => {
    const settled = detail.data
    if (open !== undefined && open !== false && open === accepted?.id && settled?.id === open
      && purchasePending(accepted) && !purchasePending(settled)) {
      acceptedUpdate(settled)
    }
  }, [open, accepted, detail.data, acceptedUpdate])
  useEffect(() => {
    if (open === undefined || open === false || open !== accepted?.id || !purchasePending(accepted) || detail.loading) return
    const timer = globalThis.setTimeout(() => { refresh(value => value + 1) }, 5000)
    return () => { globalThis.clearTimeout(timer) }
  }, [open, accepted, detail.loading, detail.data, detail.error])
  return <SettingsGroup title={t('orders')}>
    {loadStatus(t, orders, () => { refresh(value => value + 1) })}
    {current === null ? null : <div className="xs-box xs-plan" aria-live="polite">
      <PurchaseStatus t={t} order={current} />
      <div className="xs-toolbar">
        {action(t('back'), () => { select(false) })}
        {action(t('refresh'), () => { refresh(value => value + 1) }, { disabled: detail.loading })}
      </div>
    </div>}
    {open === undefined || open === false ? null : loadStatus(t, detail, () => { refresh(value => value + 1) })}
    {!orders.loading && orders.error === null && rows.length === 0 ? <SettingsState>{t('empty')}</SettingsState> : null}
    {rows.length === 0 ? null : <Records
      label={t('orders')}
      columns={[
        { label: t('order'), width: '30%' },
        { label: t('amount'), align: 'xs-number', width: '20%' },
        { label: t('payment'), width: '18%' },
        { label: t('fulfillment'), width: '18%' },
        { label: t('actions'), align: 'xs-actions', width: '14%' },
      ]}
      rows={rows.map(item => ({
        key: item.id,
        cells: [
          <CellTitle
            key="order"
            title={accountStatus(t, item.kind === 'renew' ? 'renewKind' : item.kind)}
            detail={timestamp(item.creationTimestamp)}
          />,
          accountAmount(item.amount, 'CNY'),
          accountStatus(t, item.paymentState),
          accountStatus(t, item.fulfillmentState),
          <div key="actions">
            {action(t('details'), () => { select(open === item.id ? false : item.id) })}
          </div>,
        ],
      }))}
    />}
    {pagination(t, page, page * 20 < (orders.data?.total ?? 0), setPage, orders.loading)}
  </SettingsGroup>
}

/**
 * The plans-and-billing page: overview, offers and purchase history.
 * @param props - translate function, tenant-scoped connection and scope.
 * @returns the page element.
 */
export function BillingSettings({ t, connection, scope }: AccountViewProps): JSX.Element {
  const [pane, setPane] = useState('overview')
  const [revision, setRevision] = useState(0)
  const [intent, select] = useState<BillingIntent | null>(null)
  const [accepted, setAccepted] = useState<Order | null>(null)
  const [saved, setSaved] = useState(false)
  const overview = useChannel<AccountOverview>(connection, AIROUTER_CHANNEL, 'account.overview', '', revision, t('failed'))
  const plans = useChannel<{ readonly items?: readonly Plan[] }>(
    connection, AIROUTER_CHANNEL, 'account.plans', '', revision, t('failed'),
  )
  const refresh = (): void => { setRevision(value => value + 1) }
  const acceptSettledOrder = useCallback((order: Order): void => {
    setAccepted(order)
    setRevision(value => value + 1)
  }, [])
  const waitingOrder = purchasePending(accepted)
  const account = overview.data?.account
  const quota = overview.data?.quota
  const subscription = overview.data?.subscription
  const offers = plans.data?.items ?? []
  const active = subscription?.status === 'active'
  const currentPlan = offers.find(plan => plan.id === subscription?.planId)
  const allowOverage = quota?.allowOverageCharge ?? account?.allowOverageCharge
  const change = (kind: string, properties: Partial<BillingIntent>): void => {
    setSaved(false)
    select({ kind, subscription, ...properties })
  }
  const subscriptionMetrics: MetricRow[] = [
    [t('balance'), accountAmount(account?.availableBalance, account?.currency)],
  ]
  if (subscription !== undefined) {
    subscriptionMetrics.push([t('subscription'), subscription.planName ?? subscription.planId ?? '—'])
    subscriptionMetrics.push([t('expiry'), timestamp(subscription.endTimestamp)])
  }
  const quotaMetrics: MetricRow[] = (quota?.limits ?? []).map(limit => [
    accountStatus(t, limit.metric),
    `${activityNumber(limit.remaining)} / ${activityNumber(limit.limit)}`,
    `${limit.planId ?? ''}:${limit.metric}`,
  ])
  if (quota?.creditLimit !== undefined) {
    quotaMetrics.unshift([
      t('credits'), `${activityNumber(quota.creditRemaining)} / ${activityNumber(quota.creditLimit)}`,
    ])
  }
  if (active && subscription?.quotaResetCoupons !== undefined) {
    quotaMetrics.push([t('coupons'), activityNumber(subscription.quotaResetCoupons)])
  }
  const canChange = !overview.loading && overview.error === null && intent === null
  const manage = (kind: string, label: string, details: Partial<BillingIntent>, disabled = false): JSX.Element =>
    action(t(label), () => { change(kind, details) }, { disabled: disabled || !canChange })
  return <SettingsPage
    title={t('plans')}
    subtitle={`${t('tenant')} · ${scope.tenantName}`}
    controls={action(t('refresh'), refresh, { disabled: overview.loading || plans.loading || intent !== null })}
  >
    <div className="xs-content">
      <div className="xs-toolbar">
        <Choices
          label={t('plans')}
          value={pane}
          change={setPane}
          options={[['overview', t('overview')], ['offers', t('offers')], ['orders', t('orders')]]}
        />
        {saved
          ? <span role="status" className="xs-subtext">{t(waitingOrder ? 'waitingOrder' : 'saved')}</span> : null}
      </div>
      {account?.billingOpened === false ? <SettingsState>{t('noBillingAccount')}</SettingsState> : null}
      {pane !== 'orders' ? loadStatus(t, overview, refresh) : null}
      {pane === 'overview' && overview.data !== undefined
        ? <div className="xs-content">
          <SettingsGroup title={t('account')}>
            <div className="xs-inline">
              <Tag tone={active ? 'positive' : undefined}>{t(active ? 'active' : 'inactive')}</Tag>
            </div>
            <Metrics items={subscriptionMetrics} />
            {active
              ? null
              : <div className="xs-toolbar">
                {action(t('viewPlans'), () => { setPane('offers') }, { primary: true })}
              </div>}
          </SettingsGroup>
          {quotaMetrics.length === 0 ? null : <SettingsGroup title={t('quota')} note={t('quotaHint')}>
            <Metrics items={quotaMetrics} />
            {active && Number(subscription?.quotaResetCoupons ?? 0) > 0
              ? <div className="xs-toolbar">{manage('resetQuota', 'resetQuota', {})}</div> : null}
          </SettingsGroup>}
          {active && subscription !== undefined
            ? <SettingsGroup title={t('manageSubscription')}>
              <Records
                label={t('manageSubscription')}
                columns={[
                  { label: t('setting'), width: '42%' },
                  { label: t('status'), width: '18%' },
                  { label: t('actions'), width: '40%', align: 'xs-actions' },
                ]}
                rows={[
                  {
                    key: 'renew',
                    cells: [
                      t('renew'),
                      <Tag key="state">{t(subscription.autoRenew === true ? 'enabled' : 'disabled')}</Tag>,
                      <div key="actions">
                        {manage('autoRenew', subscription.autoRenew === true ? 'turnOff' : 'turnOn', {
                          value: subscription.autoRenew !== true,
                        })}
                      </div>,
                    ],
                  },
                  ...(typeof allowOverage === 'boolean'
                    ? [{
                      key: 'overage',
                      cells: [
                        t('overage'),
                        <Tag key="state">{t(allowOverage ? 'enabled' : 'disabled')}</Tag>,
                        <div key="actions">
                          {manage('overage', allowOverage ? 'turnOff' : 'turnOn', { value: !allowOverage })}
                        </div>,
                      ],
                    }]
                    : []),
                ]}
              />
              <div className="xs-toolbar">
                {action(t('viewPlans'), () => { setPane('offers') })}
                {currentPlan !== undefined && account?.billingOpened !== false
                  ? manage('reset', 'reset', { plan: currentPlan }, waitingOrder) : null}
                {manage('cancel', 'cancelPlan', {})}
              </div>
            </SettingsGroup>
            : null}
        </div>
        : null}
      {pane === 'offers'
        ? <div className="xs-content">
          {loadStatus(t, plans, refresh)}
          {!plans.loading && plans.error === null && offers.length === 0
            ? <SettingsState>{t('noPlans')}</SettingsState> : null}
          <PlanCards
            t={t}
            plans={offers}
            subscription={subscription}
            disabled={!canChange || plans.loading || plans.error !== null
              || account?.billingOpened === false || waitingOrder}
            select={(next) => { change(next.kind, { ...next, allowOverage }) }}
          />
        </div>
        : null}
      {pane === 'orders' || accepted !== null
        ? <div hidden={pane !== 'orders'}>
          <PurchaseHistory
            key={accepted?.id ?? 'history'}
            t={t}
            connection={connection}
            revision={revision}
            accepted={accepted}
            acceptedUpdate={acceptSettledOrder}
          />
        </div>
        : null}
    </div>
    {intent === null ? null : <BillingConfirmation
      t={t}
      connection={connection}
      scope={scope}
      intent={intent}
      close={() => { select(null) }}
      complete={(order) => {
        if (order?.id !== undefined) {
          setAccepted(order)
          setPane('orders')
        }
        setSaved(true)
        select(null)
        refresh()
      }}
    />}
  </SettingsPage>
}

/**
 * The inference API key page: list, create, enable, disable and delete.
 * @param props - translate function, tenant-scoped connection and scope.
 * @returns the page element.
 */
export function KeySettings({ t, connection, scope }: AccountViewProps): JSX.Element {
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [intent, setIntent] = useState<{ readonly kind: string; readonly key?: KeyRow } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ChannelError | null>(null)
  const [name, setName] = useState('')
  const [expires, setExpires] = useState('')
  const [ipAllowlist, setIpAllowlist] = useState('')
  const [limits, setLimits] = useState<Record<string, string>>({})
  const pending = useRef(false)
  const keys = useChannel<KeyPage>(
    connection, AIROUTER_CHANNEL, 'keys.list', JSON.stringify({ page }), revision, t('failed'),
  )
  const reload = (): void => { setRevision(value => value + 1) }
  const rows = keys.data?.items ?? []
  const start = (next: { readonly kind: string; readonly key?: KeyRow } | null): void => {
    setError(null)
    setIntent(next)
  }
  const apply = async (): Promise<void> => {
    if (pending.current || intent === null) return
    pending.current = true
    setBusy(true)
    setError(null)
    try {
      const payload: Record<string, unknown> = { tenantId: scope.tenantId, id: intent.key?.id }
      if (intent.kind === 'create') {
        payload['name'] = name
        if (expires !== '') payload['expiresAt'] = Math.floor(new Date(expires).getTime() / 1000)
        if (ipAllowlist.trim() !== '') payload['allowedIPs'] = ipAllowlist.trim().split(/[\s,，]+/u)
        for (const [key] of LIMIT_FIELDS) {
          const raw = limits[key]
          if (raw !== undefined && raw !== '') payload[key] = Number(raw)
        }
      }
      await callChannel<null>(
        connection, AIROUTER_CHANNEL, `keys.${intent.kind}`, payload, undefined, t('failed'),
      )
      if (intent.kind === 'create') setPage(1)
      if (intent.kind === 'delete' && rows.length === 1 && page > 1) setPage(page - 1)
      setIntent(null)
      setName('')
      setExpires('')
      setIpAllowlist('')
      setLimits({})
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
    controls={action(t('createKey'), () => { start({ kind: 'create' }) }, { primary: true, disabled: intent !== null })}
  >
    <div className="xs-content">
      {loadStatus(t, keys, reload)}
      {!keys.loading && keys.error === null && rows.length === 0 ? <SettingsState>{t('keysHint')}</SettingsState> : null}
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
            key: row.id,
            cells: [
              <div key="name">
                <CellTitle
                  title={row.name}
                  detail={row.disabledBy === 'admin' ? t('adminDisabled') : null}
                />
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
                {action(
                  t('deleteShort'),
                  () => { start({ kind: 'delete', key: row }) },
                  {
                    disabled: keys.loading || intent !== null,
                    accessibleName: `${t('deleteKey')} · ${row.name ?? ''}`,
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
      title={t(KEY_TITLES[intent.kind] ?? intent.kind)}
      busy={busy}
      error={error}
      confirm={() => { void apply() }}
      close={() => { start(null) }}
      confirmLabel={intent.kind === 'create' ? t('createShort') : undefined}
      disabled={intent.kind === 'create' && name.trim() === ''}
      body={intent.key === undefined ? null : <div>
        <strong>{intent.key.name}</strong>
        {intent.kind === 'delete' ? <p style={statLabelStyle}>{t('deleteNotice')}</p> : null}
      </div>}
    >
      {intent.kind === 'create'
        ? <div className="xs-content">
          {field(t('keyName'), name, setName, busy, { maxLength: 100, required: true })}
          <details>
            <summary className="xs-group-meta">{t('advanced')}</summary>
            <div className="xs-content" style={{ marginTop: 8 }}>
              {field(t('expiresAt'), expires, setExpires, busy, { type: 'datetime-local' })}
              {field(t('ipAllowlist'), ipAllowlist, setIpAllowlist, busy, { maxLength: 2048 })}
              <div className="xs-fields">
                {LIMIT_FIELDS.map(([key]) => <div key={key}>
                  {field(
                    limitLabel(key), limits[key] ?? '',
                    (value) => { setLimits(previous => ({ ...previous, [key]: value })) },
                    busy, { type: 'number', min: 0, step: 1 },
                  )}
                </div>)}
              </div>
            </div>
          </details>
        </div>
        : null}
    </AccountConfirmation>}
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
  const state = useChannel<AccountScope>(connection, AIROUTER_CHANNEL, 'account.scope', '', revision, t('failed'))
  const scope = state.data
  const tenantId = scope?.tenantId
  const scoped = useMemo<ChannelConnection>(() => ({
    rpc: {
      call: (channel, endpoint, payload, signal) =>
        connection.rpc.call(channel, endpoint, { ...(payload as object), tenantId }, signal),
    },
  }), [connection, tenantId])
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
