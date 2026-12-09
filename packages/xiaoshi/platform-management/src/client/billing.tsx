/** Read-only AIRouter billing views and links to the current tenant in Rune Console. */
import { useState } from 'react'
import type { JSX } from 'react'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { AccountViewProps } from './account.tsx'
import { accountAmount, accountStatus, activityNumber, timestamp } from './format.ts'
import { CellTitle, Choices, Records, SettingsGroup, SettingsPage, SettingsState, Tag, action, loadStatus, pagination } from './primitives.tsx'
import {
  AIROUTER_CHANNEL, useChannel, type AccountOverview, type AccountScope, type BillingUsagePage, type ChannelConnection,
  type Order, type Plan, type PurchasePage, type Subscription,
} from './wire.ts'

/** @returns a Console business URL scoped to the current tenant, when the gateway supplies a web origin. */
function consoleLink(scope: AccountScope, path: string): string | undefined {
  if (scope.consoleOrigin === undefined || !URL.canParse(scope.consoleOrigin)) return undefined
  const origin = new URL(scope.consoleOrigin)
  if (origin.protocol !== 'http:' && origin.protocol !== 'https:') return undefined
  return new URL(`/chatapp/tenants/${encodeURIComponent(scope.tenantId)}/${path}`, origin.origin).href
}

/** @returns the Console product segment when the tenant's available plans include an upgrade. */
function upgradePath(subscription: Subscription | null | undefined, plans: readonly Plan[]): string | undefined {
  if (subscription?.status !== 'active') return undefined
  const { planId, productId, planLevel = 0 } = subscription
  if (productId === undefined || productId === '' || productId === '.' || productId === '..' || planLevel <= 0) return undefined
  const upgrade = plans.some(plan => plan.id !== planId && plan.productId === productId && (plan.level ?? 0) > planLevel)
  return upgrade ? `subscribe/${encodeURIComponent(productId)}` : undefined
}

/** Subscription points describe the current period, independent of the tenant's currency balance. */
function creditsOf(overview: AccountOverview | undefined) {
  const quota = overview?.quota
  if (quota?.creditRemaining !== undefined) return { remaining: quota.creditRemaining, limit: quota.creditLimit }
  return { remaining: overview?.subscription?.remainingCredits, limit: overview?.subscription?.totalCredits }
}

/** One quota balance. The meter requires a known remaining balance and a positive limit. */
function QuotaRow({ label, remaining, limit }: {
  label: string
  remaining: string | number | undefined
  limit: string | number | undefined
}): JSX.Element {
  const total = Number(limit)
  const left = Number(remaining)
  const fraction = remaining !== '' && Number.isFinite(total) && Number.isFinite(left) && total > 0
    ? Math.max(0, Math.min(1, left / total)) : undefined
  return <div className="xs-billing-quota-row">
    <div className="xs-toolbar">
      <strong>{label}</strong>
      <span className="xs-billing-quota-value">{activityNumber(remaining)} / {activityNumber(limit)}</span>
    </div>
    {fraction === undefined ? null : <progress aria-label={label} value={fraction} max={1} />}
  </div>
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
    {loadStatus(t, ledger, refresh)}
    {ledger.data !== undefined && rows.length === 0 ? <SettingsState>{t('empty')}</SettingsState> : null}
    {rows.length === 0 ? null : <Records label={t('consumption')} columns={[
      { label: t('modelAndTime'), width: '40%' },
      { label: t('total-tokens'), width: '17%', align: 'xs-number' },
      { label: t('payableCost'), width: '23%', align: 'xs-number' },
      { label: t('status'), width: '20%' },
    ]} rows={rows.map(row => ({
      key: row.id,
      cells: [
        <CellTitle key="model" title={row.model || row.usageId} detail={timestamp(row.creationTimestamp)} />,
        activityNumber(row.totalTokens),
        row.pricingStatus === 'calculated' ? accountAmount(row.costAmount, row.currency) : '—',
        accountStatus(t, row.pricingStatus),
      ],
    }))} />}
    {pagination(t, page, page * (ledger.data?.size ?? 20) < (ledger.data?.total ?? 0), setPage, ledger.loading)}
  </>
}

/** Purchase amount and statuses from the AIRouter ledger, or the selected order's detail. */
function orderValues(t: Translate, order: Order): readonly [string, string, string] {
  return [accountAmount(order.amount, 'CNY'), accountStatus(t, order.paymentState), accountStatus(t, order.fulfillmentState)]
}

/** The member's purchase ledger with an optional order detail. */
function PurchaseLedger({ t, connection, revision, refresh }: LedgerProps): JSX.Element {
  const [page, setPage] = useState(1)
  const [selected, select] = useState<string | null>(null)
  const orders = useChannel<PurchasePage>(
    connection, AIROUTER_CHANNEL, 'account.purchases', JSON.stringify({ page }), revision, t('failed'),
  )
  const detail = useChannel<Order>(connection, AIROUTER_CHANNEL, selected === null ? null : 'account.purchaseDetail',
    selected === null ? '' : JSON.stringify({ id: selected }), revision, t('failed'))
  const rows = orders.data?.items ?? []
  const order = detail.data
  return <>
    {loadStatus(t, orders, refresh)}
    {orders.data !== undefined && rows.length === 0 ? <SettingsState>{t('empty')}</SettingsState> : null}
    {rows.length === 0 ? null : <Records label={t('orders')} columns={[
      { label: t('order'), width: '30%' },
      { label: t('amount'), width: '19%', align: 'xs-number' },
      { label: t('payment'), width: '18%' },
      { label: t('fulfillment'), width: '19%' },
      { label: t('actions'), width: '14%', align: 'xs-actions' },
    ]} rows={rows.map(row => ({
      key: row.id,
      cells: [
        <CellTitle key="order" title={accountStatus(t, row.kind === 'renew' ? 'renewKind' : row.kind)}
          detail={timestamp(row.creationTimestamp)} />,
        ...orderValues(t, row),
        <div key="action">{action(t('details'), () => { select(selected === row.id ? null : row.id) })}</div>,
      ],
    }))} />}
    {selected === null ? null : loadStatus(t, detail, refresh)}
    {selected === null || order?.id !== selected ? null : <div className="xs-box xs-panel">
      <div className="xs-toolbar"><strong>{t('details')}</strong>{action(t('back'), () => { select(null) })}</div>
      <div className="xs-inline">{[order.orderId, ...orderValues(t, order)].filter(Boolean).join(' · ')}</div>
      {order.error ? <p className="xs-subtext xs-failure">{order.error}</p> : null}
    </div>}
    {pagination(t, page, page * (orders.data?.size ?? 20) < (orders.data?.total ?? 0), (next) => {
      setPage(next)
      select(null)
    }, orders.loading)}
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
  const billingUrl = consoleLink(scope, 'billing')
  const upgrade = upgradePath(subscription, catalogue)
  const upgradeUrl = upgrade === undefined ? undefined : consoleLink(scope, upgrade)
  const credits = creditsOf(data)
  const limits = quota?.limits ?? []
  const hasBalance = account?.billingOpened === false || Boolean(account?.availableBalance)
  const hasCredits = credits.remaining !== undefined && credits.remaining !== ''
  const refresh = (): void => { setRevision(value => value + 1) }
  const ledger = { t, connection, revision, refresh }

  return <SettingsPage title={t('plans')} subtitle={scope.tenantName}
    controls={action(t('refresh'), refresh, { disabled: overview.loading })}>
    <div className="xs-billing">
      <section className="xs-box xs-billing-card" aria-label={t('subscription')}>
        <div className="xs-toolbar">
          <div className="xs-billing-plan">
            <p className="xs-subtext">{t('subscription')}</p>
            {name !== undefined ? <h3>{name}</h3> : null}
            {name === undefined && subscription === null ? <h3>{t('noPlan')}</h3> : null}
          </div>
          <div className="xs-inline">
            {billingUrl === undefined ? null : <a className="xs-billing-link" href={billingUrl}
              target="_blank" rel="noopener noreferrer">{t('manageInConsole')}</a>}
            {upgradeUrl === undefined ? null : <a className="xs-billing-link" href={upgradeUrl}
              target="_blank" rel="noopener noreferrer">{t('upgradePlan')}</a>}
          </div>
        </div>
        {subscription == null ? null : <div className="xs-billing-plan-meta">
          {subscription.status ? <Tag tone={subscription.status === 'active' ? 'positive' : undefined}>
            {accountStatus(t, subscription.status)}
          </Tag> : null}
          {product && product !== name ? <span>{product}</span> : null}
          {expiry === '—' ? null : <span>{t('expiry')} {expiry}</span>}
          {typeof subscription.autoRenew === 'boolean' ? <span>{t('renew')} {t(subscription.autoRenew ? 'enabled' : 'disabled')}</span> : null}
        </div>}
      </section>
      {loadStatus(t, overview, refresh)}
      {data?.incomplete === true ? <SettingsState>{t('partialBilling')}</SettingsState> : null}
      {hasCredits || hasBalance ? <div className="xs-billing-totals">
        {!hasCredits ? null : <section className="xs-box xs-billing-card">
          <h3>{t('remainingCredits')}</h3>
          <div className="xs-billing-number">{activityNumber(credits.remaining)}</div>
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
      </div> : null}
      <SettingsGroup title={t('billingDetails')}>
        <div className="xs-toolbar"><Choices label={t('billingDetails')} value={pane} change={setPane} options={[
          ['overview', t('quotaOverview')], ['usage', t('consumption')], ['orders', t('orders')],
        ]} /></div>
        {pane === 'overview' && data !== undefined ? <>
          {credits.limit === undefined && limits.length === 0 && data.incomplete !== true
            ? <SettingsState>{t('noQuota')}</SettingsState> : null}
          {credits.limit !== undefined || limits.length > 0 ? <div className="xs-box xs-billing-card xs-billing-quota">
            {credits.limit === undefined ? null : <QuotaRow label={t('subscriptionCredits')} {...credits} />}
            {limits.map(limit => <QuotaRow key={`${limit.planId ?? ''}:${limit.metric}`}
              label={accountStatus(t, limit.metric)} remaining={limit.remaining} limit={limit.limit} />)}
          </div> : null}
        </> : null}
        {pane === 'usage' ? <UsageLedger {...ledger} /> : null}
        {pane === 'orders' ? <PurchaseLedger {...ledger} /> : null}
      </SettingsGroup>
    </div>
  </SettingsPage>
}
