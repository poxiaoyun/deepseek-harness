/** Read-only AIRouter billing views and links to the current tenant in Rune Console. */
import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { AccountViewProps } from './account.tsx'
import { consoleAccountLink } from './console-link.ts'
import { accountAmount, accountStatus, activityNumber, timestamp } from './format.ts'
import {
  CellTitle, Choices, Failure, Records, SettingsPage, SettingsState, Tag, action, loadStatus, pagination,
} from './primitives.tsx'
import {
  AIROUTER_CHANNEL, PLATFORM_CHANNEL, useChannel, type AccountOverview, type BillingUsagePage,
  type ChannelConnection, type ChannelState, type Order, type Plan, type PurchasePage, type Subscription,
} from './wire.ts'

/** @returns the Console product route for an active Plus subscription. */
export function upgradePath(subscription: Subscription | null | undefined, plan: Plan | undefined): string | undefined {
  if (subscription?.status !== 'active' || (subscription.planName || plan?.name)?.trim().toLowerCase() !== 'plus') return undefined
  const productId = subscription.productId || plan?.productId || plan?.id
  if (productId === undefined || productId === '' || productId === '.' || productId === '..') return undefined
  return `subscribe/${encodeURIComponent(productId)}`
}

/** Subscription points describe the current period, independent of the tenant's currency balance. */
function creditsOf(overview: AccountOverview | undefined) {
  const quota = overview?.quota
  if (quota?.creditRemaining !== undefined || quota?.creditLimit !== undefined) {
    return { remaining: quota.creditRemaining, limit: quota.creditLimit }
  }
  return { remaining: overview?.subscription?.remainingCredits, limit: overview?.subscription?.totalCredits }
}

/** Render a localized failure and keep the relevant read available for retry. */
function billingStatus(t: Translate, state: ChannelState<unknown>, retry: () => void): JSX.Element | null {
  return state.error === null ? loadStatus(t, state, retry) : <Failure t={t} message={t('failed')} retry={retry} />
}

/** One quota balance. The meter requires a known remaining balance and a positive limit. */
function QuotaRow({ t, label, remaining, limit }: {
  t: Translate
  label: string
  remaining: string | number | undefined
  limit: string | number | undefined
}): JSX.Element {
  const caption = t('quotaRemaining', {
    remaining: activityNumber(remaining === '' ? undefined : remaining),
    limit: activityNumber(limit === '' ? undefined : limit),
  })
  return <div className="xs-billing-quota-row">
    <div className="xs-toolbar">
      <strong>{label}</strong>
      <span className="xs-billing-quota-value">{caption}</span>
    </div>
    <QuotaMeter label={label} remaining={remaining} limit={limit} />
  </div>
}

function QuotaMeter({ label, remaining, limit }: {
  label: string
  remaining: string | number | undefined
  limit: string | number | undefined
}): JSX.Element | null {
  const total = Number(limit)
  const left = Number(remaining)
  if (remaining === '' || !Number.isFinite(total) || !Number.isFinite(left) || total <= 0) return null
  return <progress className="xs-progress" aria-label={label} value={Math.max(0, Math.min(1, left / total))} max={1} />
}

interface BillingQuotas {
  readonly tenantId: string
  readonly observedAt: string
  readonly refreshAfterMs: number
  readonly more: boolean
  readonly packages: readonly {
    readonly id: string
    readonly currency: string
    readonly windows: readonly {
      readonly name: string
      readonly interval: string
      readonly mode: 'fixed' | 'from-first-use'
      readonly limit: string
      readonly used: string
      readonly reserved: string
      readonly remaining: string
      readonly nextResetTimestamp?: string
    }[]
  }[]
}

/** Periodic limits are independent caps on each tenant entitlement package. */
function BillingWindows({ t, connection, scope, revision: pageRevision }: AccountViewProps & { revision: number }): JSX.Element {
  const [revision, setRevision] = useState(0)
  const state = useChannel<BillingQuotas>(connection, PLATFORM_CHANNEL, 'billing.quotas',
    JSON.stringify({ tenantId: scope.tenantId }), pageRevision + revision, t('billingWindowsFailed'))
  const refresh = (): void => { setRevision(value => value + 1) }
  const data = state.data?.tenantId === scope.tenantId ? state.data : undefined
  useEffect(() => {
    const resume = (): void => { if (document.visibilityState === 'visible') refresh() }
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [])
  useEffect(() => {
    if (state.loading || data === undefined || document.visibilityState !== 'visible') return
    const timer = window.setTimeout(() => { if (document.visibilityState === 'visible') refresh() }, data.refreshAfterMs)
    return () => { window.clearTimeout(timer) }
  }, [state.loading, data, revision])

  return <section className="xs-box xs-panel xs-content" aria-label={t('billingWindows')}>
    <div>
      <h3>{t('billingWindows')}</h3>
      <p className="xs-subtext">{t('billingWindowsHint')}</p>
    </div>
    {state.error === null ? loadStatus(t, state) : <Failure t={t} message={t('billingWindowsFailed')} retry={refresh} />}
    {data === undefined ? null : <>
      {data.packages.length === 0 ? <SettingsState>{t('billingWindowsEmpty')}</SettingsState> : null}
      {data.packages.map(pkg => <div className="xs-content" key={pkg.id}>
        <span className="xs-subtext xs-billing-package">{t('billingPackage', { id: pkg.id })}</span>
        <div className="xs-billing-window-grid">
          {pkg.windows.map((window) => {
            const label = /^5h(?:0m)?(?:0s)?$/.test(window.interval) ? t('fiveHourQuota')
              : /^168h(?:0m)?(?:0s)?$/.test(window.interval) ? t('billingWeeklyQuota') : window.name
            const total = Number(window.limit)
            const percent = total > 0 ? Math.max(0, Math.min(100, Number(window.remaining) / total * 100)) : undefined
            return <section className="xs-panel xs-content" key={window.name} aria-label={label}>
              <div className="xs-toolbar">
                <h3>{label}</h3>
                {percent === undefined ? null : <Tag tone={percent === 0 ? undefined : 'accent'}>
                  {t('quotaPercentRemaining', { percent: Math.round(percent * 10) / 10 })}
                </Tag>}
              </div>
              <div className="xs-billing-number">{activityNumber(window.remaining)} <span className="xs-subtext">
                / {activityNumber(window.limit)} {pkg.currency === 'CREDITS' ? t('pointsUnit') : pkg.currency}
              </span></div>
              <QuotaMeter label={label} remaining={window.remaining} limit={window.limit} />
              {Number(window.reserved) > 0 ? <p className="xs-subtext">
                {t('quotaReserved', { amount: activityNumber(window.reserved) })}
              </p> : null}
              <p className="xs-subtext">{window.nextResetTimestamp === undefined
                ? t(window.mode === 'from-first-use' ? 'quotaStartsOnUse' : 'quotaResetUnknown')
                : t('quotaNextReset', { time: timestamp(window.nextResetTimestamp) })}</p>
            </section>
          })}
        </div>
      </div>)}
      <p className="xs-subtext" role="status">{state.error === null
        ? t('quotaUpdatedAt', { time: timestamp(data.observedAt) })
        : t('quotaStaleAt', { time: timestamp(data.observedAt) })}</p>
      {data.more ? <p className="xs-subtext">{t('quotaMorePackages')}</p> : null}
    </>}
  </section>
}

/** Scope and refresh arguments shared by the read-only ledgers. */
interface LedgerProps {
  readonly t: Translate
  readonly connection: ChannelConnection
  readonly revision: number
  readonly refresh: () => void
}

/** The member's billed requests, which report a payable amount only after pricing succeeds. */
function UsageLedger({ t, connection, revision, refresh }: LedgerProps): JSX.Element {
  const [page, setPage] = useState(1)
  const ledger = useChannel<BillingUsagePage>(
    connection, AIROUTER_CHANNEL, 'account.usage', JSON.stringify({ page }), revision, t('failed'),
  )
  const rows = ledger.data?.items ?? []
  return <>
    {billingStatus(t, ledger, refresh)}
    {ledger.data !== undefined && rows.length === 0 ? <SettingsState>{t('empty')}</SettingsState> : null}
    {rows.length === 0 ? null : <Records label={t('consumption')} columns={[
      { label: t('modelAndTime'), width: '40%' },
      { label: t('total-tokens'), width: '17%', align: 'xs-number' },
      { label: t('payableCost'), width: '23%', align: 'xs-number' },
      { label: t('status'), width: '20%' },
    ]} rows={rows.map(row => ({
      key: row.id,
      cells: [
        <CellTitle key="model" title={row.model || row.usageId}
          detail={row.creationTimestamp === undefined ? undefined : timestamp(row.creationTimestamp)} />,
        activityNumber(row.totalTokens),
        row.pricingStatus === 'calculated' ? accountAmount(row.costAmount, row.currency) : '—',
        <Tag key="status" tone={row.pricingStatus === 'calculated' ? 'positive' : undefined}>
          {accountStatus(t, row.pricingStatus)}
        </Tag>,
      ],
    }))} />}
    {pagination(t, page, page * (ledger.data?.size ?? 20) < (ledger.data?.total ?? 0), setPage, ledger.loading)}
  </>
}

/** Purchase amount and statuses from the AIRouter ledger. */
function orderValues(t: Translate, order: Order): readonly [string, string, string] {
  return [accountAmount(order.amount, 'CNY'), accountStatus(t, order.paymentState), accountStatus(t, order.fulfillmentState)]
}

/** The member's read-only purchase ledger. */
function PurchaseLedger({ t, connection, revision, refresh }: LedgerProps): JSX.Element {
  const [page, setPage] = useState(1)
  const orders = useChannel<PurchasePage>(
    connection, AIROUTER_CHANNEL, 'account.purchases', JSON.stringify({ page }), revision, t('failed'),
  )
  const rows = orders.data?.items ?? []
  return <>
    {billingStatus(t, orders, refresh)}
    {orders.data !== undefined && rows.length === 0 ? <SettingsState>{t('empty')}</SettingsState> : null}
    {rows.length === 0 ? null : <Records label={t('orders')} columns={[
      { label: t('order'), width: '36%' },
      { label: t('amount'), width: '24%', align: 'xs-number' },
      { label: t('payment'), width: '20%' },
      { label: t('fulfillment'), width: '20%' },
    ]} rows={rows.map(row => ({
      key: row.id,
      cells: [
        <CellTitle key="order" title={accountStatus(t, row.kind === 'renew' ? 'renewKind' : row.kind)}
          detail={timestamp(row.creationTimestamp)} />,
        ...orderValues(t, row),
      ],
    }))} />}
    {pagination(t, page, page * (orders.data?.size ?? 20) < (orders.data?.total ?? 0), setPage, orders.loading)}
  </>
}

/**
 * Display the current subscription, remaining points, balance and ledgers. Management links open Rune Console.
 * @param props - account scope, connection and locale supplied by the account page wrapper.
 * @returns the billing settings page.
 */
export function BillingSettings({ t, connection, scope }: AccountViewProps): JSX.Element {
  const [pane, setPane] = useState('overview')
  const [revision, setRevision] = useState(0)
  const overview = useChannel<AccountOverview>(connection, AIROUTER_CHANNEL, 'account.overview', '', revision, t('failed'))
  const { data } = overview
  const { account, quota, subscription } = data ?? {}
  const plans = useChannel<{ readonly items?: readonly Plan[] }>(connection, AIROUTER_CHANNEL,
    subscription?.planId ? 'account.plans' : null, '', revision, t('failed'))
  const catalogue = plans.data?.items ?? []
  const current = catalogue.find(plan => plan.id === subscription?.planId)
  const name = subscription?.planName || current?.name || subscription?.planId
  const product = subscription?.productName || current?.productName
  const expiry = timestamp(subscription?.endTimestamp)
  const upgrade = upgradePath(subscription, current)
  const upgradeUrl = upgrade === undefined ? undefined : consoleAccountLink(scope, upgrade)
  const credits = creditsOf(data)
  const limits = quota?.limits ?? []
  const hasBalance = account?.billingOpened === false || Boolean(account?.availableBalance)
  const hasCredits = credits.remaining !== undefined && credits.remaining !== ''
  const refresh = (): void => { setRevision(value => value + 1) }
  const ledger = { t, connection, revision, refresh }

  return <SettingsPage title={t('plans')} subtitle={scope.tenantName}
    controls={action(t('refresh'), refresh, { disabled: overview.loading })}>
    <div className="xs-billing">
      {billingStatus(t, overview, refresh)}
      {data?.incomplete === true ? <SettingsState>{t('partialBilling')}</SettingsState> : null}
      {data === undefined ? null : <div className="xs-billing-totals">
        <section className="xs-box xs-billing-card xs-billing-subscription" aria-label={t('subscription')}>
          <div className="xs-billing-plan">
            <p className="xs-subtext">{t('subscription')}</p>
            {name !== undefined ? <h3>{name}</h3> : null}
            {name === undefined && subscription === null ? <h3>{t('noPlan')}</h3> : null}
          </div>
          {subscription == null ? null : <div className="xs-billing-plan-meta">
            {subscription.status ? <Tag tone={subscription.status === 'active' ? 'positive' : undefined}>
              {accountStatus(t, subscription.status)}
            </Tag> : null}
            {product && product !== name ? <span>{product}</span> : null}
            {expiry === '—' ? null : <span>{t('expiry')} {expiry}</span>}
            {typeof subscription.autoRenew === 'boolean' ? <span>{t('renew')} {t(subscription.autoRenew ? 'enabled' : 'disabled')}</span> : null}
          </div>}
          {upgradeUrl === undefined ? null : <a className="xs-billing-link" href={upgradeUrl}
            target="_blank" rel="noopener noreferrer">{t('upgradePlan')}</a>}
        </section>
        {!hasCredits ? null : <section className="xs-box xs-billing-card">
          <h3>{t('remainingCredits')}</h3>
          <div className="xs-billing-number">{activityNumber(credits.remaining)}</div>
          <QuotaMeter label={t('remainingCredits')} {...credits} />
          {credits.limit === undefined ? null : <span className="xs-subtext">{t('creditLimit')} {activityNumber(credits.limit)}</span>}
        </section>}
        {hasBalance && account != null ? <section className="xs-box xs-billing-card">
          <h3>{t('tenantBalance')}</h3>
          {account.billingOpened === false ? <p className="xs-subtext">{t('noBillingAccount')}</p>
            : <div className="xs-billing-number">{accountAmount(account.availableBalance, account.currency)}</div>}
          {account.billingOpened === false ? null : <div className="xs-billing-plan-meta">
            {Number(account.frozenAmount) > 0
              ? <span>{t('frozenBalance')} {accountAmount(account.frozenAmount, account.currency)}</span> : null}
            {Number(account.outstanding) > 0
              ? <span>{t('outstandingBalance')} {accountAmount(account.outstanding, account.currency)}</span> : null}
          </div>}
        </section> : null}
      </div>}
      <BillingWindows t={t} connection={connection} scope={scope} revision={revision} />
      <section className="xs-box xs-content xs-billing-details" aria-label={t('billingDetails')}>
        <Choices label={t('billingDetails')} heading={t('billingDetails')} value={pane} change={setPane} options={[
          ['overview', t('quotaOverview')], ['usage', t('consumption')], ['orders', t('orders')],
        ]}>
          {pane === 'overview' && data !== undefined ? <>
            {credits.limit === undefined && limits.length === 0 && data.incomplete !== true
              ? <SettingsState>{t('noQuota')}</SettingsState> : null}
            {credits.limit !== undefined || limits.length > 0 ? <div className="xs-billing-card xs-billing-quota">
              {credits.limit === undefined ? null : <QuotaRow t={t} label={t('subscriptionCredits')} {...credits} />}
              {limits.map(limit => <QuotaRow key={`${limit.planId ?? ''}:${limit.metric}`} t={t}
                label={accountStatus(t, limit.metric)} remaining={limit.remaining} limit={limit.limit} />)}
            </div> : null}
          </> : null}
          {pane === 'usage' ? <UsageLedger {...ledger} /> : null}
          {pane === 'orders' ? <PurchaseLedger {...ledger} /> : null}
        </Choices>
      </section>
    </div>
  </SettingsPage>
}
