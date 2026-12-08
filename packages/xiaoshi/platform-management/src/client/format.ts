/** Value formatting shared by the XiaoShi pages: money, counts, timestamps. */
import { isAccountKey } from './locales.ts'

/**
 * Format one monetary amount.
 * @param amount - amount in the major unit, or a non-finite value.
 * @param currency - ISO currency code; CNY when absent.
 * @returns the formatted amount, or an em dash when the amount is not finite.
 */
export function formatMoney(amount: number | undefined, currency: string | undefined): string {
  if (amount === undefined || !Number.isFinite(amount)) return '—'
  const code = currency === undefined || currency === '' ? 'CNY' : currency
  try {
    return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: code, maximumFractionDigits: 6 }).format(amount)
  } catch (_unsupportedCurrency) {
    return `${amount.toFixed(2)} ${code}`.trim()
  }
}

/**
 * Format one integer count.
 * @param value - the count, or a non-finite value.
 * @returns the grouped count, or an em dash when the value is not finite.
 */
export function formatNumber(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format(value)
}

/**
 * Format one ISO timestamp.
 * @param value - ISO text, an unparsable value, or a non-string.
 * @returns the localized timestamp, the raw text when unparsable, or an em dash.
 */
export function formatTime(value: string | undefined): string {
  if (typeof value !== 'string' || value === '') return '—'
  const stamp = Date.parse(value)
  if (!Number.isFinite(stamp)) return value
  return new Date(stamp).toLocaleString('zh-CN', { hour12: false })
}

/**
 * Format one activity counter, accepting the big-integer text the gateway may
 * send for large token counts.
 * @param value - numeric or decimal-text count.
 * @returns the grouped count.
 */
export function activityNumber(value: number | string | undefined): string {
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return new Intl.NumberFormat().format(BigInt(value))
  return formatNumber(typeof value === 'string' ? Number(value) : value)
}

/**
 * Format one decimal amount the gateway sends as text, keeping its precision.
 * @param value - decimal text.
 * @param currency - currency code appended when present.
 * @returns the amount with its trailing zeros trimmed, or an em dash.
 */
export function accountAmount(value: string | undefined, currency?: string): string {
  if (typeof value !== 'string' || value === '') return '—'
  const decimal = /^(-?\d+)(?:\.(\d+))?$/.exec(value)
  if (!decimal) return [value, currency].filter(Boolean).join(' ')
  const whole = decimal[1] ?? ''
  const fraction = decimal[2] ?? ''
  const shown = fraction.replace(/0+$/, '').padEnd(currency === undefined || currency === '' ? 0 : 2, '0')
  return [shown === '' ? whole : `${whole}.${shown}`, currency].filter(Boolean).join(' ')
}

/**
 * Translate one wire status through the account dictionary, falling back to
 * the raw value when the dictionary owns no key for it.
 * @param t - the account namespace's translate function.
 * @param status - wire status value.
 * @returns the localized status, the raw value, or an em dash.
 */
export function accountStatus(t: (key: string) => string, status: string | undefined): string {
  if (status === undefined || status === '') return '—'
  if (status === 'failed') return t('failedState')
  return isAccountKey(status) ? t(status) : status
}

/**
 * Format one Unix-seconds or ISO timestamp.
 * @param value - Unix seconds, ISO text, or neither.
 * @returns the localized timestamp, or an em dash.
 */
export function timestamp(value: number | string | undefined): string {
  if (typeof value !== 'number') return formatTime(value)
  const date = new Date(value * 1000)
  return value > 0 && Number.isFinite(date.getTime()) ? formatTime(date.toISOString()) : '—'
}

/**
 * Format one token count for a compact chip.
 * @param value - token count.
 * @returns the abbreviated count, or an em dash.
 */
export function formatTokens(value: number | undefined): string {
  if (value === undefined || !Number.isSafeInteger(value) || value <= 0) return '—'
  return value >= 1000 ? `${String(Math.round(value / 1000))}K` : String(value)
}

/** Vendor families derived from the wire model name, for grouping only. */
const MODEL_VENDORS: readonly (readonly [RegExp, string])[] = [
  [/^(?:gpt|o[134])/i, 'OpenAI'], [/^claude/i, 'Anthropic'], [/^(?:gemini|gemma)/i, 'Google'],
  [/^(?:qwen|qwq)/i, '通义千问'], [/^glm/i, '智谱'], [/^deepseek/i, 'DeepSeek'],
  [/^(?:kimi|moonshot)/i, 'Kimi'], [/^(?:doubao|seed)/i, '豆包'], [/^yi-/i, '零一万物'],
  [/^(?:mistral|mixtral)/i, 'Mistral'], [/^llama/i, 'Meta'], [/^hunyuan/i, '混元'], [/^ernie/i, '文心'],
]

/**
 * Derive the vendor family of one model name.
 * @param name - catalogue display name.
 * @returns the vendor family, or undefined for an unrecognized name.
 */
export function modelVendor(name: string | undefined): string | undefined {
  const base = String(name ?? '').split(/[\s·/]/)[0] ?? ''
  return MODEL_VENDORS.find(([pattern]) => pattern.test(base))?.[1]
}
