/**
 * Presentation constants and the document-level effects the XiaoShi surface
 * installs: the product-title guard, the dark-mode logo theme, and the settings
 * layout shared by every XiaoShi page.
 */
import type { CSSProperties } from 'react'

/** One logo revision published by the Desktop shell. */
export interface RuneLogoState {
  /** Monotonic revision of the served logo bytes. */
  readonly revision: number
  /** Whether the user replaced the built-in logo. */
  readonly customized: boolean
}

/** The `dshRuneLogo` bridge the Desktop preload exposes. */
export interface RuneLogoBridge {
  /**
   * Observe logo revisions.
   * @param listener - called with the current and every later state.
   * @returns disposer removing the listener.
   */
  subscribe(listener: (logo: RuneLogoState) => void): () => void
}

/**
 * Read the logo bridge the Desktop shell may expose.
 * @returns the bridge, or undefined outside the Desktop shell.
 */
export function runeLogoBridge(): RuneLogoBridge | undefined {
  return (globalThis as { dshRuneLogo?: RuneLogoBridge }).dshRuneLogo
}

/** One box that groups related settings rows. */
export const cardStyle: CSSProperties = {
  background: 'var(--dsw-alias-bg-layer-1)',
  border: '1px solid var(--dsw-alias-border-l1)',
  borderRadius: 12,
  padding: '14px 16px',
  minWidth: 0,
}

/** Uppercase caption above a card's rows. */
export const sectionTitleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  letterSpacing: '0.02em',
  textTransform: 'uppercase',
  color: 'var(--dsw-alias-label-secondary)',
  margin: '0 0 10px',
}

/** Secondary caption under a control. */
export const statLabelStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--dsw-alias-label-secondary)',
  marginTop: 2,
}

/** Text input shared by every XiaoShi form. */
export const inputStyle: CSSProperties = {
  height: 34,
  padding: '0 10px',
  borderRadius: 'var(--dsw-radius-md)',
  border: '1px solid var(--dsw-alias-border-l1)',
  background: 'var(--dsw-alias-bg-base)',
  color: 'var(--dsw-alias-label-primary)',
  font: 'inherit',
  fontSize: 13,
  width: '100%',
  boxSizing: 'border-box',
}

/**
 * Button chrome; the primary variant carries the product fill.
 * @param primary - whether the button is the page's main action.
 * @returns the inline style object.
 */
export function buttonStyle(primary: boolean): CSSProperties {
  return {
    height: 32,
    padding: '0 14px',
    borderRadius: 'var(--dsw-radius-md)',
    border: primary ? '0' : '1px solid var(--dsw-alias-border-l1)',
    background: primary ? 'var(--dsw-alias-button-primary-fill)' : 'transparent',
    color: primary ? 'var(--dsw-alias-label-primary-foreground)' : 'var(--dsw-alias-label-primary)',
    font: 'inherit',
    fontSize: 12.5,
    fontWeight: primary ? 600 : 500,
    cursor: 'pointer',
  }
}

/**
 * Segmented range button chrome.
 * @param active - whether this option is the selected one.
 * @returns the inline style object.
 */
export function rangeButtonStyle(active: boolean): CSSProperties {
  return {
    height: 26,
    padding: '0 10px',
    borderRadius: 999,
    border: `1px solid ${active ? 'transparent' : 'var(--dsw-alias-border-l1)'}`,
    background: active ? 'var(--dsw-alias-button-primary-fill)' : 'transparent',
    color: active ? 'var(--dsw-alias-label-primary-foreground)' : 'var(--dsw-alias-label-secondary)',
    font: 'inherit',
    fontSize: 12,
    cursor: 'pointer',
  }
}

/** Vertical stack of account rows. */
export const accountStackStyle: CSSProperties = { display: 'grid', gap: 12, minWidth: 0 }

/** Wrapping row of account controls. */
export const accountRowStyle: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', minWidth: 0,
}

/** A value line inside an account panel. */
export const accountValueStyle: CSSProperties = { margin: '3px 0', overflowWrap: 'anywhere' }

/** Failure line inside an account panel. */
export const accountErrorStyle: CSSProperties = {
  color: 'var(--dsw-alias-state-error-primary)', fontSize: 12, overflowWrap: 'anywhere',
}

/** Product segment every build title is rewritten to. */
const PRODUCT = 'Rune'
/** Title segments the upstream shell writes, which this product replaces. */
const BUILD_TITLE_PATTERN = /\b(?:DeepSeek Harness|DSH Local Build|xiaoshiai)\b/g

/**
 * Keep the product-name segment of the browser title on Rune, and repoint the
 * document icons at the current logo revision.
 * @returns disposer stopping the title observer and the logo subscription.
 */
export function installTitle(): () => void {
  const sync = (): void => {
    if (typeof document === 'undefined') return
    const next = document.title.replace(BUILD_TITLE_PATTERN, PRODUCT)
    if (next !== document.title) document.title = next
  }
  sync()
  if (typeof MutationObserver !== 'function' || typeof document === 'undefined' || !document.head) {
    return () => {}
  }
  const observer = new MutationObserver(sync)
  observer.observe(document.head, { subtree: true, childList: true, characterData: true })
  const unsubscribe = runeLogoBridge()?.subscribe(({ revision }) => {
    for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]')) {
      link.href = `/rune-logo-icon.png?v=${String(revision)}`
    }
  })
  return () => {
    unsubscribe?.()
    observer.disconnect()
  }
}

/**
 * Install the dark-mode treatment of the served logo: the wordmark segment is
 * inverted, and a custom image sits on a light plate instead.
 * @returns disposer removing the stylesheet.
 */
export function installRuneLogoStyles(): () => void {
  const style = document.createElement('style')
  style.textContent = `
    .rune-wordmark-in-dark { display: none; }
    @media (prefers-color-scheme: dark) {
      .rune-wordmark-in-dark {
        display: block;
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: contain;
        clip-path: inset(0 0 0 39.5%);
        filter: brightness(0) invert(1);
      }
      .rune-logo-custom {
        padding: 3px 7px;
        border-radius: var(--dsw-radius-sm);
        background: #f4f5f7;
      }
    }
  `
  document.head.append(style)
  return () => { style.remove() }
}

/**
 * Install the settings layout shared by every XiaoShi page.
 * @returns disposer removing the stylesheet; a no-op without a document.
 */
export function installSettingsStyles(): () => void {
  if (typeof document === 'undefined' || !document.head?.append) return () => {}
  const style = document.createElement('style')
  style.textContent = SETTINGS_CSS
  document.head.append(style)
  return () => { style.remove() }
}

/** The XiaoShi settings layout, applied only to the XiaoShi pages. */
const SETTINGS_CSS = `
  .xs-settings { container: xs-settings / inline-size; display: grid; gap: 22px; min-width: 0; padding: 1px 1px 14px; }
  .xs-heading, .xs-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px 12px; flex-wrap: wrap; }
  .xs-heading h2 { font-size: 18px; line-height: 1.35; font-weight: 650; margin: 0; overflow-wrap: anywhere; }
  .xs-heading p, .xs-group-meta, .xs-subtext { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
  .xs-heading p { margin: 3px 0 0; overflow-wrap: anywhere; }
  .xs-content, .xs-group { display: grid; gap: 12px; min-width: 0; }
  .xs-group { gap: 8px; }
  .xs-group h3 { font-size: 14px; line-height: 1.45; font-weight: 600; margin: 0; }
  .xs-group-meta { margin: 0; }
  .xs-box { min-width: 0; border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); }
  .xs-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 126px), 1fr)); gap: 14px 16px; padding: 14px; margin: 0; }
  .xs-metrics > div { min-width: 0; }
  .xs-metrics dt { font-size: 12px; line-height: 1.45; color: var(--dsw-alias-label-secondary); margin: 0 0 4px; }
  .xs-metrics dd { font-size: 19px; font-weight: 650; line-height: 1.25; margin: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .xs-state { padding: 12px 14px; margin: 0; font-size: 13px; overflow-wrap: anywhere; color: var(--dsw-alias-label-secondary); }
  .xs-panel { padding: 12px 14px; min-width: 0; display: grid; gap: 10px; }
  .xs-panel-value { font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
  .xs-iam { display: grid; gap: 12px; inline-size: min(100%, 600px); font: 13px/1.5 var(--dsw-font-family); }
  .xs-iam-card { display: grid; gap: 12px; padding: clamp(12px, 3cqi, 16px); }
  .xs-iam-title { margin: 0; color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 1.4; font-weight: 600; }
  .xs-iam-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
  .xs-iam-identity { display: flex; align-items: center; gap: 12px; flex: 1 1 180px; min-inline-size: 0; }
  .xs-iam-identity > div { min-inline-size: 0; }
  .xs-iam-name { font-size: 15px; line-height: 1.4; font-weight: 600; overflow-wrap: anywhere; }
  .xs-iam-field { display: grid; gap: 8px; min-inline-size: 0; }
  .xs-iam-field select { min-inline-size: 0; text-overflow: ellipsis; }
  .xs-iam-session { padding-block-start: 12px; border-block-start: 1px solid var(--dsw-alias-border-l1); }
  .xs-iam-session > button { margin-inline-start: auto; }
  .xs-iam-meta {
    display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; margin: 0;
    min-inline-size: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere;
  }
  .xs-iam-meta dd { margin: 0; min-inline-size: 0; }
  .xs-iam-meta time { font-variant-numeric: tabular-nums; }
  .xs-iam-meta code {
    padding: 2px 6px; border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary); font: 12px/1.5 var(--ds-font-family-code);
  }
  .xs-iam-signin { flex: 1 1 220px; margin: 0; color: var(--dsw-alias-label-secondary); }
  .xs-iam-error { margin: 0; font-size: 12px; overflow-wrap: anywhere; }
  .xs-iam :is(button, input, select):focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: 2px; }
  .xs-skeleton { display: grid; gap: 9px; padding: 14px; }
  .xs-skeleton span { display: block; height: 10px; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover); }
  .xs-skeleton span:nth-child(2) { width: 72%; }
  .xs-skeleton span:nth-child(3) { width: 46%; }
  @media (prefers-reduced-motion: no-preference) {
    .xs-skeleton span { animation: xs-pulse 1.4s ease-in-out infinite; }
  }
  @keyframes xs-pulse { 0%, 100% { opacity: .45; } 50% { opacity: 1; } }
  .xs-detail { display: grid; grid-template-columns: minmax(92px, 28%) minmax(0, 1fr); gap: 2px 12px; align-items: baseline; padding: 3px 0; }
  .xs-detail-label { color: var(--dsw-alias-label-secondary); font-size: 12px; }
  .xs-detail-value { min-width: 0; overflow-wrap: anywhere; color: var(--dsw-alias-label-primary); }
  .xs-inline { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; }
  .xs-failure { color: var(--dsw-alias-state-error-primary); }
  .xs-table { width: 100%; table-layout: fixed; border-spacing: 0; font-size: 12px; }
  .xs-table :is(th, td) { padding: 9px 8px; text-align: start; vertical-align: middle; overflow-wrap: anywhere; }
  .xs-table :is(th, td):first-child { padding-inline-start: 14px; }
  .xs-table :is(th, td):last-child { padding-inline-end: 14px; }
  .xs-table th { color: var(--dsw-alias-label-secondary); font-weight: 550; }
  .xs-table td { border-top: 1px solid var(--dsw-alias-border-l1); line-height: 1.45; }
  .xs-table .xs-number { text-align: end; font-variant-numeric: tabular-nums; }
  .xs-table .xs-actions { text-align: end; }
  .xs-actions > div { display: flex; justify-content: end; flex-wrap: wrap; gap: 6px; }
  .xs-mobile-label { display: none; }
  .xs-cell-title { display: block; font-weight: 600; overflow-wrap: anywhere; }
  .xs-subtext { display: block; overflow-wrap: anywhere; }
  .xs-tag { display: inline-block; font-size: 11px; line-height: 1.45; font-weight: 550; padding: 3px 7px; border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-interactive-bg-hover); overflow-wrap: anywhere; }
  .xs-tag[data-tone=positive] { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 15%, var(--dsw-alias-bg-layer-1)); }
  .xs-tag[data-tone=negative] { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 15%, var(--dsw-alias-bg-layer-1)); }
  .xs-choice { display: flex; flex-wrap: wrap; gap: 2px; padding: 3px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-interactive-bg-hover); }
  .xs-choice button { border: 1px solid transparent; padding: 5px 10px; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; cursor: pointer; }
  .xs-choice button[aria-pressed=true] { border-color: var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-weight: 600; }
  .xs-filter { flex: 1 1 165px; min-width: 0; }
  .xs-billing { display: grid; gap: 14px; min-width: 0; font: 13px/1.5 var(--dsw-font-family); }
  .xs-billing-card { display: grid; align-content: start; gap: 8px; padding: 14px 16px; overflow-wrap: anywhere; }
  .xs-billing-card :is(p, h3) { margin: 0; }
  .xs-billing-card h3 { color: var(--dsw-alias-label-secondary); font-size: 13px; font-weight: 550; }
  .xs-billing-plan { display: grid; gap: 3px; min-width: 0; }
  .xs-billing-plan h3 { color: var(--dsw-alias-label-primary); font-size: 17px; font-weight: 650; }
  .xs-billing-plan-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
  .xs-billing-plan-meta:empty { display: none; }
  .xs-billing-link {
    display: inline-flex; align-items: center; min-height: 32px; box-sizing: border-box; padding: 4px 12px;
    border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md);
    color: var(--dsw-alias-label-primary); text-decoration: none; font-weight: 550;
  }
  .xs-billing-link:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .xs-billing-link:focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: 2px; }
  .xs-billing-totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap: 10px; }
  .xs-billing-number { color: var(--dsw-alias-label-primary); font-weight: 650; font-size: 23px; line-height: 1.2; }
  .xs-billing-number, .xs-billing-quota-value { font-variant-numeric: tabular-nums; }
  .xs-billing-quota { gap: 0; }
  .xs-billing-quota-row { display: grid; gap: 7px; }
  .xs-billing-quota-row + .xs-billing-quota-row { border-block-start: 1px solid var(--dsw-alias-border-l1); margin-block-start: 12px; padding-block-start: 12px; }
  .xs-billing-quota-row progress { width: 100%; height: 7px; accent-color: var(--dsw-alias-state-business-primary); }
  .xs-billing-quota-value { color: var(--dsw-alias-label-secondary); }
  .xs-dialog { box-sizing: border-box; width: min(460px, calc(100% - 40px)); max-height: calc(100dvh - 72px); overflow: auto; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-panel); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 18px; }
  .xs-dialog::backdrop { background: var(--dsw-alias-backdrop-scrim, rgba(0, 0, 0, .35)); }
  .xs-dialog h3 { margin: 0; font-size: 16px; font-weight: 650; }
  .xs-dialog button:disabled { opacity: .45; cursor: default; }
  .xs-dialog .xs-dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
  .xs-fields { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,142px),1fr)); gap: 8px 12px; }
  .xs-capability-list { display: grid; }
  .xs-capability { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 14px; min-width: 0; }
  .xs-capability + .xs-capability { border-top: 1px solid var(--dsw-alias-border-l1); }
  .xs-capability-main { display: grid; gap: 2px; min-width: 0; }
  .xs-capability-name { font-size: 13.5px; line-height: 1.45; font-weight: 600; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
  .xs-capability-meta { display: flex; align-items: baseline; justify-content: flex-end; gap: 4px; flex: none; text-align: end; }
  .xs-capability-count { font-size: 15px; line-height: 1.2; font-weight: 650; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary); }
  .xs-capability-unit { font-size: 12px; line-height: 1.45; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
  .xs-capability-summary { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
  .xs-capability-summary b { font-weight: 600; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
  .xs-capability-sep { opacity: .55; }
  .xs-tool-list { display: grid; gap: 8px; }
  .xs-tool { padding: 12px 14px; display: grid; gap: 4px; }
  .xs-tool-id { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
  .xs-chip-row { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
  .xs-model-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); gap: 10px; }
  .xs-model { padding: 12px 14px; display: grid; gap: 8px; align-content: start; }
  .xs-model-name { font-size: 13.5px; font-weight: 650; overflow-wrap: anywhere; }
  @container xs-settings (max-width: 480px) {
    .xs-table, .xs-table tbody { display: block; }
    .xs-table colgroup { display: none; }
    .xs-table thead { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); }
    .xs-table tbody tr { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); column-gap: 14px; padding: 10px 14px; }
    .xs-table tbody tr + tr { border-top: 1px solid var(--dsw-alias-border-l1); }
    .xs-table :is(td, td:first-child, td:last-child) { border: 0; padding: 3px 0; text-align: start; min-width: 0; }
    .xs-table td:first-child, .xs-table td.xs-actions { grid-column: 1 / -1; }
    .xs-table .xs-actions > div { justify-content: start; }
    .xs-mobile-label { display: block; font-size: 11px; color: var(--dsw-alias-label-secondary); margin-bottom: 2px; }
    .xs-table td:first-child .xs-mobile-label, .xs-table td.xs-actions .xs-mobile-label { display: none; }
  }
`
