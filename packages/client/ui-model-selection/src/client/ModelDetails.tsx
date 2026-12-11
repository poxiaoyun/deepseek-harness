import { IconDataOutlineRegular, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ModelCatalogModel } from '@deepseek-ai/dsh-api-session-controller/types'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './ModelSelect.module.css'

type Translate = PropsLocale<'model'>['t']
type Price = NonNullable<NonNullable<ModelCatalogModel['details']>['price']>

export function ModelCatalogIcon({ model }: { readonly model: ModelCatalogModel }) {
  const icon = model.details?.iconUrl
  return icon === undefined
    ? <IconDataOutlineRegular className={css.catalogIcon} size={18} />
    : <img className={css.catalogIcon} src={icon} alt="" width={18} height={18} />
}

/**
 * Show only the capabilities and context capacity published for this route.
 * @param props - The catalog entry and picker translations.
 * @returns Compact capability labels beside the model row.
 */
export function ModelRowCapabilities({ model, t }: { readonly model: ModelCatalogModel; readonly t: Translate }) {
  const context = model.details?.contextWindow
  const reasoning = model.details?.thinking?.supported === true || model.reasoning !== undefined
  const tools = model.details?.tools === true
  if (!reasoning && !tools && context === undefined) return null
  return <span className={css.rowCapabilities}>
    {reasoning && <span className={css.capability}>{t('details.reasoningBadge')}</span>}
    {tools && <span className={css.capability}>{t('details.toolsBadge')}</span>}
    {context === undefined ? null : <span className={css.capability} title={t('details.context')}>
      {new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(context)}
    </span>}
  </span>
}

export function ModelRowPrice({ model, t }: { readonly model: ModelCatalogModel; readonly t: Translate }) {
  const price = model.details?.price
  if (price === undefined) return null
  const useRequest = price.request !== undefined && (Number(price.request) > 0 || (price.input === undefined && price.output === undefined))
  const amount = useRequest ? price.request : price.input ?? price.output
  if (amount === undefined) return null
  const kind = useRequest ? 'details.request' : price.input === undefined ? 'details.output' : 'details.input'
  const display = t(useRequest ? 'details.perRequest' : 'details.perMillion', { amount, currency: price.currency })
  return <span className={css.rowPrice} title={t(kind)}>{display}</span>
}

function ModelPrices({ price, t }: { readonly price: Price; readonly t: Translate }) {
  const rows = [
    ['details.input', price.input],
    ['details.output', price.output],
    ['details.cacheRead', price.cacheRead],
    ['details.cacheWrite', price.cacheWrite],
  ] as const
  return <dl className={css.detailFields}>
    {rows.map(([key, amount]) => amount === undefined ? null : <div key={key}>
      <dt>{t(key)}</dt>
      <dd>{t('details.perMillion', { amount, currency: price.currency })}</dd>
    </div>)}
    {price.request !== undefined && (Number(price.request) > 0 || rows.every(([, amount]) => amount === undefined)) && <div>
      <dt>{t('details.request')}</dt>
      <dd>{t('details.perRequest', { amount: price.request, currency: price.currency })}</dd>
    </div>}
  </dl>
}

/** Read-only catalog facts for the highlighted route. */
export function ModelDetails({ model, t }: { readonly model: ModelCatalogModel; readonly t: Translate }) {
  const details = model.details
  const facts = [
    ['details.vendor', details?.vendor],
    ['details.channel', details?.channel],
    ['details.inputs', model.inputModalities === undefined ? undefined
      : t(model.inputModalities.includes('image') ? 'details.imageInput' : 'details.textInput')],
    ['details.context', details?.contextWindow?.toLocaleString()],
    ['details.outputLimit', details?.maxOutputTokens?.toLocaleString()],
    ['details.thinking', details?.thinking === undefined ? undefined
      : t(details.thinking.supported ? 'details.supported' : 'details.unsupported')],
    ['details.defaultEffort', details?.thinking?.defaultEffort],
  ] as const
  return <section className={css.modelDetails} aria-label={t('details.title')}>
    <div className={css.detailsTitle}>
      <ModelCatalogIcon model={model} />
      <strong>{model.name}</strong>
      {details?.recommended === true && <Tag tone="info">{t('details.recommended')}</Tag>}
    </div>
    {model.description !== undefined && <p className={css.detailDescription}>{model.description}</p>}
    {facts.some(([, value]) => value !== undefined) && <dl className={css.detailFields}>
      {facts.map(([key, value]) => value === undefined ? null : <div key={key}><dt>{t(key)}</dt><dd>{value}</dd></div>)}
    </dl>}
    {details?.price !== undefined && <ModelPrices price={details.price} t={t} />}
  </section>
}
