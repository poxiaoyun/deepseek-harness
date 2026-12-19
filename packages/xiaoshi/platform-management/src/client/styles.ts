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

/** Text field treatment shared by the Rune forms. */
export const inputStyle: CSSProperties = {
  height: 32,
  padding: '0 12px',
  borderRadius: 'var(--dsw-radius-md)',
  border: '1px solid var(--dsw-alias-border-l2)',
  background: 'var(--dsw-alias-bg-base)',
  color: 'var(--dsw-alias-label-primary)',
  font: 'inherit',
  fontSize: 14,
  width: '100%',
  boxSizing: 'border-box',
}

/** Single-line select control. */
export const selectStyle: CSSProperties = { ...inputStyle, height: 36 }

/** Wrapping row of account controls. */
export const accountRowStyle: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', minWidth: 0,
}

/** Product segment every build title is rewritten to. */
const PRODUCT = 'Rune Harness'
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
  if (typeof MutationObserver !== 'function' || typeof document === 'undefined') {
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
        clip-path: inset(0 0 0 16%);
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
  if (typeof document === 'undefined') return () => {}
  const style = document.createElement('style')
  style.textContent = SETTINGS_CSS
  document.head.append(style)
  document.body.setAttribute('data-rune-ui', '')
  return () => {
    style.remove()
    document.body.removeAttribute('data-rune-ui')
  }
}

/** The XiaoShi settings layout, applied only to the XiaoShi pages. */
const SETTINGS_CSS = `
  body[data-rune-ui] {
    --rune-indigo: #5651e9;
    --rune-cyan: #00d8f5;
    --rune-accent-ink: #4638d0;
    --rune-accent-wash: color-mix(in srgb, var(--rune-indigo) 9%, var(--dsw-alias-bg-layer-1));
    --rune-gradient: linear-gradient(100deg, var(--rune-cyan), var(--rune-indigo));
    --rune-border: var(--dsw-alias-border-l2);
    --rune-card: var(--dsw-alias-bg-layer-1);
    --rune-shadow: 0 2px 10px rgb(15 23 42 / .045);
    --dsw-alias-button-primary-fill: var(--rune-indigo);
    --dsw-alias-button-primary-hover: #4739dd;
    --dsw-alias-label-primary-foreground: #fff;
  }
  body[data-rune-ui]:not([data-ds-dark-theme]) {
    --rune-border: #e6e8ec;
    --dsw-alias-bg-base: #fafbfd;
    --dsw-specific-sidebar-fill: #f2f4f8;
    --dsw-specific-sidebar-nav-item-active: var(--rune-accent-wash);
    --dsw-specific-sidebar-nav-item-active-accent: var(--rune-accent-wash);
  }
  body[data-rune-ui][data-ds-dark-theme] { --rune-accent-ink: #b8b1ff; --rune-shadow: 0 2px 10px rgb(0 0 0 / .16); }
  body[data-rune-ui] [data-composer-card] {
    border-radius: 18px;
    box-shadow: 0 0 0 1px var(--rune-border), 0 6px 20px rgb(25 28 70 / .05);
  }
  body[data-rune-ui] [data-composer-card]:focus-within {
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--rune-indigo) 50%, var(--rune-border)), 0 8px 28px rgb(86 81 233 / .09);
  }
  body[data-rune-ui] [data-content-phase=hero] {
    background-image: radial-gradient(ellipse 65% 48% at 50% 36%, color-mix(in srgb, var(--rune-indigo) 5%, transparent), transparent);
  }
  .xs-hero-quickstart {
    display: grid; grid-template-columns: minmax(0, 1fr); order: 1; gap: 12px; margin-block: 10px 0; padding-inline: var(--dsh-composer-side-clearance, 16px);
  }
  .xs-hero-tenant {
    display: flex; align-items: center; justify-content: center; gap: 7px; margin: 0;
    color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.5; overflow-wrap: anywhere;
  }
  .xs-hero-tenant > span { inline-size: 7px; block-size: 7px; flex: none; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }
  .xs-resume { margin-top: 8px; min-width: 0; }
  .xs-resume h3 { margin: 0 0 6px; color: var(--dsw-alias-label-secondary); font-size: 13px; font-weight: 500; }
  .xs-resume button {
    width: 100%; min-width: 0; padding: 10px 4px; border: 0; border-top: 1px solid var(--rune-border);
    display: flex; align-items: center; gap: 16px; background: transparent; text-align: start;
    font: inherit; font-size: 14px; color: var(--dsw-alias-label-primary); cursor: pointer;
  }
  .xs-resume button:hover, .xs-resume button:focus-visible { color: var(--rune-accent-ink); background: var(--rune-accent-wash); }
  .xs-resume button > span:first-child { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .xs-resume button > span:last-child { color: var(--dsw-alias-label-secondary); font-size: 12px; }
  .xs-resume button > span[data-active=true] { color: var(--rune-accent-ink); }
  .xs-hero-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .xs-hero-more > summary {
    width: fit-content; margin-inline: auto; font-size: 13px; cursor: pointer; color: var(--dsw-alias-label-secondary);
  }
  .xs-hero-more[open] > summary { margin-bottom: 10px; }
  .xs-hero-card {
    display: flex; align-items: center; justify-content: center; gap: 7px; padding: 9px 13px;
    border: 1px solid var(--rune-border); border-radius: 12px; min-height: 40px;
    background: var(--rune-card); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; cursor: pointer;
  }
  .xs-hero-card-icon { display: flex; color: var(--rune-accent-ink); }
  .xs-hero-card:hover { border-color: var(--rune-indigo); background: var(--rune-accent-wash); }
  .xs-hero-card:focus-visible { outline: 2px solid var(--rune-indigo); outline-offset: 2px; }
  .xs-capability-icon, .xs-key-banner-icon, .xs-voice-drop-icon {
    display: grid; place-items: center; flex: none; inline-size: 32px; block-size: 32px;
    border-radius: var(--dsw-radius-md); color: var(--rune-accent-ink); background: var(--rune-accent-wash);
  }
  .xs-settings { container: xs-settings / inline-size; display: grid; gap: 24px; min-width: 0; padding: 8px 0; color: var(--dsw-alias-label-primary); }
  .xs-heading, .xs-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px 12px; flex-wrap: wrap; }
  .xs-heading h2 { font-size: 20px; line-height: 28px; font-weight: 600; margin: 0; overflow-wrap: anywhere; }
  .xs-heading p, .xs-group-meta, .xs-subtext { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
  .xs-heading p { margin: 4px 0 0; font-size: 13px; overflow-wrap: anywhere; }
  .xs-heading > div { flex: 1 1 220px; min-width: 0; }
  .xs-content, .xs-group { display: grid; gap: 12px; min-width: 0; }
  .xs-group { gap: 8px; }
  .xs-group h3 { font-size: 14px; line-height: 1.45; font-weight: 500; margin: 0; }
  .xs-group-meta { margin: 0; }
  .xs-box { min-width: 0; border-radius: 14px; background: var(--rune-card); border: 1px solid var(--rune-border); box-shadow: var(--rune-shadow); }
  .xs-state { padding: 12px 14px; margin: 0; font-size: 13px; overflow-wrap: anywhere; color: var(--dsw-alias-label-secondary); }
  .xs-panel { padding: 16px; min-width: 0; display: grid; gap: 10px; }
  .xs-panel-value { font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
  .xs-iam { display: grid; gap: 14px; font: 13px/1.5 var(--dsw-font-family); }
  .xs-iam-pills { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; }
  .xs-iam-pill { padding: 3px 8px; border: 1px solid var(--rune-border); border-radius: 999px; }
  .xs-iam-card { display: grid; gap: 12px; padding: clamp(12px, 3cqi, 16px); }
  .xs-iam-title { margin: 0; color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 1.4; font-weight: 500; }
  .xs-iam-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
  .xs-iam-identity { display: flex; align-items: center; gap: 12px; flex: 1 1 180px; min-inline-size: 0; }
  .xs-iam-identity > div { min-inline-size: 0; }
  .xs-iam-name { font-size: 15px; line-height: 1.4; font-weight: 500; overflow-wrap: anywhere; }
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
  .xs-field-error { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
  :is(.xs-settings, .xs-modal) :is(input, select, textarea):focus-visible {
    outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
    outline-offset: 2px;
  }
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
  .xs-table :is(th, td) { padding: 12px 10px; text-align: start; vertical-align: middle; overflow-wrap: anywhere; }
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
  .xs-tag { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; line-height: 1.45; font-weight: 550; padding: 3px 8px; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover); overflow-wrap: anywhere; }
  .xs-tag[data-tone=positive] { color: #027a48; background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, var(--dsw-alias-bg-layer-1)); }
  .xs-tag[data-tone=negative] { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 13%, var(--dsw-alias-bg-layer-1)); }
  body[data-rune-ui][data-ds-dark-theme] .xs-tag[data-tone=positive] { color: #6ce9a6; }
  body[data-rune-ui][data-ds-dark-theme] .xs-tag[data-tone=negative] { color: #fda29b; }
  .xs-tag[data-tone=positive]::before, .xs-tag[data-tone=negative]::before { content: ''; inline-size: 6px; block-size: 6px; flex: none; border-radius: 50%; background: currentColor; }
  .xs-tag[data-tone=accent] { color: var(--rune-accent-ink); background: var(--rune-accent-wash); }
  .xs-key-banner { display: flex; align-items: flex-start; gap: 10px; padding: 14px; background: var(--rune-accent-wash); }
  .xs-key-banner h3 { margin: 0; font-size: 14px; font-weight: 500; }
  .xs-key-banner p { margin: 4px 0 0; }
  .xs-key-limits { margin-block-start: 5px; }
  .xs-key-limits .xs-tag { font-variant-numeric: tabular-nums; }
  .xs-choice { justify-self: start; max-width: 100%; }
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
    display: inline-flex; align-items: center; min-height: 36px; box-sizing: border-box; padding: 0 14px;
    border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md);
    color: var(--dsw-alias-label-primary); text-decoration: none; font-size: 14px; font-weight: 500;
  }
  .xs-billing-link:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .xs-billing-link:focus-visible { outline: 2px solid var(--dsw-alias-link); outline-offset: 2px; }
  .xs-billing-totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 164px), 1fr)); gap: 10px; }
  .xs-billing-window-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 12px; }
  .xs-billing-package { overflow-wrap: anywhere; }
  .xs-billing-subscription { border-block-start: 3px solid var(--rune-indigo); }
  .xs-billing-details { padding: 14px; }
  .xs-billing-number { color: var(--dsw-alias-label-primary); font-weight: 650; font-size: 23px; line-height: 1.2; }
  .xs-billing-number, .xs-billing-quota-value { font-variant-numeric: tabular-nums; }
  .xs-billing-quota { gap: 0; }
  .xs-billing-quota-row { display: grid; gap: 7px; }
  .xs-billing-quota-row + .xs-billing-quota-row { border-block-start: 1px solid var(--dsw-alias-border-l1); margin-block-start: 12px; padding-block-start: 12px; }
  .xs-progress { appearance: none; width: 100%; height: 7px; border: 0; border-radius: 999px; }
  .xs-progress::-webkit-progress-bar { background: var(--dsw-alias-interactive-bg-hover); border-radius: 999px; }
  .xs-progress::-webkit-progress-value { background: var(--rune-gradient); border-radius: 999px; }
  .xs-progress::-moz-progress-bar { background: var(--rune-gradient); border-radius: 999px; }
  .xs-billing-quota-value { color: var(--dsw-alias-label-secondary); }
  .xs-modal { max-height: 100%; overflow-wrap: anywhere; }
  .xs-confirmation { width: min(480px, 100%); }
  .xs-voice-dialog { width: min(560px, 100%); }
  .xs-modal-content { overflow: auto; min-height: 0; }
  .xs-voice-card { padding: 14px 16px; }
  .xs-voice-model { grid-template-columns: auto minmax(0, 250px); align-items: center; justify-content: space-between; }
  .xs-voice-drop {
    display: grid; justify-items: center; gap: 10px; padding: 18px; text-align: center;
    border: 1px dashed var(--rune-border); border-radius: var(--dsw-radius-lg);
    background: var(--dsw-alias-bg-base);
  }
  .xs-voice-drop[data-dragging] { border-color: var(--rune-indigo); background: var(--rune-accent-wash); }
  .xs-voice-drop[data-recording] .xs-voice-drop-icon { color: var(--dsw-alias-state-error-primary); }
  .xs-voice-wave { display: flex; align-items: center; gap: 2px; height: 20px; }
  .xs-voice-wave i { width: 2px; height: 60%; border-radius: 2px; background: currentColor; }
  .xs-voice-wave i:nth-child(odd) { height: 36%; }
  .xs-voice-wave i:nth-child(3) { height: 100%; }
  @media (prefers-reduced-motion: no-preference) {
    .xs-voice-wave i { animation: xs-voice-level .8s ease-in-out infinite alternate; }
    .xs-voice-wave i:nth-child(even) { animation-delay: -.32s; }
  }
  @keyframes xs-voice-level { to { transform: scaleY(.45); } }
  .xs-voice-drop .xs-inline { justify-content: center; }
  .xs-voice-tabs .xs-choice { justify-self: stretch; }
  .xs-voice-tabs .xs-choice > * { flex: 1 1 0; }
  .xs-voice p { margin: 0; }
  .xs-field { display: grid; gap: 6px; min-width: 0; font-size: 13px; line-height: 20px; }
  .xs-field textarea { padding-block: 8px; }
  .xs-recording:empty { display: none; }
  .xs-file-name { flex: 1 1 120px; min-width: 0; overflow-wrap: anywhere; color: var(--dsw-alias-label-secondary); }
  .xs-field [aria-invalid=true] {
    --dsh-button-outline-color: var(--dsw-alias-state-error-primary);
  }
  .xs-fields { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,142px),1fr)); gap: 8px 12px; }
  .xs-gateway-row, .xs-capability-bar, .xs-switch-row { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 10px; }
  .xs-gateway-identity { flex: 1 1 min(100%, 280px); }
  .xs-mono-url { font-family: var(--ds-font-family-code); }
  .xs-gateway-probe-details { border-block-start: 1px solid var(--rune-border); padding-block-start: 8px; }
  .xs-write-card { padding: 14px 16px; }
  .xs-write-copy { display: grid; gap: 4px; flex: 1 1 210px; }
  .xs-write-title { font-size: 14px; font-weight: 500; }
  .xs-switch { display: inline-grid; place-items: center; position: relative; inline-size: 40px; block-size: 24px; }
  .xs-switch > input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
  .xs-switch-track { pointer-events: none; inline-size: 100%; block-size: 100%; border-radius: 999px; background: var(--dsw-alias-border-l3); }
  .xs-switch-track::after { content: ''; display: block; margin: 3px; inline-size: 18px; block-size: 18px; border-radius: 50%; background: white; }
  .xs-switch input:checked + .xs-switch-track { background: var(--rune-indigo); }
  .xs-switch input:checked + .xs-switch-track::after { margin-inline-start: auto; }
  .xs-switch input:focus-visible + .xs-switch-track { outline: 2px solid var(--rune-indigo); outline-offset: 3px; }
  .xs-switch input:disabled { cursor: not-allowed; }
  .xs-switch input:disabled + .xs-switch-track { opacity: .55; }
  .xs-capability-grid, .xs-tool-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 254px), 1fr)); gap: 10px; }
  .xs-capability-card { display: flex; align-items: center; gap: 10px; padding: 12px; }
  .xs-capability-card .xs-capability-main { flex: 1 1 auto; }
  .xs-capability-pill { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px; }
  .xs-capability-main { display: grid; gap: 2px; min-width: 0; }
  .xs-capability-name { font-size: 13.5px; line-height: 1.45; font-weight: 600; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
  .xs-capability-meta { display: flex; align-items: baseline; justify-content: flex-end; gap: 4px; flex: none; text-align: end; }
  .xs-capability-count { font-size: 15px; line-height: 1.2; font-weight: 650; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary); }
  .xs-capability-unit { font-size: 12px; line-height: 1.45; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
  .xs-capability-summary { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
  .xs-capability-summary b { font-weight: 600; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
  .xs-capability-sep { opacity: .55; }
  .xs-tool { padding: 12px 14px; display: grid; gap: 4px; }
  .xs-tool-id { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
  .xs-chip-row { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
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
