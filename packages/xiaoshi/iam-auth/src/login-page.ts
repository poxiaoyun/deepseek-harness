/** The Web login document and the stable refusal codes both surfaces report. */

import { readFileSync } from 'node:fs'

/** Why one sign-in attempt was refused. */
export type LoginErrorCode = 'bad_request' | 'invalid_credentials' | 'mfa_unsupported' | 'rate_limited' | 'upstream_error'

const LOGO_DATA_URL = `data:image/png;base64,${readFileSync(
  new URL('../assets/xiaoshi-logo.png', import.meta.url),
).toString('base64')}`

const LOGIN_ERRORS: Readonly<Record<LoginErrorCode, string>> = Object.freeze({
  bad_request: '请填写完整的登录信息。',
  invalid_credentials: '用户名或密码错误，或 API Key 无效。',
  mfa_unsupported: '该账号启用了多因素认证，请先在 IAM 控制台完成 MFA 登录。',
  rate_limited: '尝试次数过多，请稍后再试。',
  upstream_error: '无法连接 IAM，请稍后再试或联系管理员。',
})

/**
 * Login-error text for a settings page or the login document.
 * @param code - stable refusal code.
 * @returns the message; an unknown code reads as an upstream failure.
 */
export function loginErrorMessage(code: string): string {
  return LOGIN_ERRORS[code as LoginErrorCode] ?? LOGIN_ERRORS.upstream_error
}

/**
 * Whether one code is a known refusal code.
 * @param code - candidate read from a query parameter.
 * @returns true when the code has its own message.
 */
export function isLoginErrorCode(code: string): boolean {
  return Object.hasOwn(LOGIN_ERRORS, code)
}

/**
 * Escape text for an HTML text node or attribute.
 * @param value - raw text.
 * @returns the text with the four HTML-significant characters replaced by entities.
 */
export function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** What one rendered login document shows. */
export interface LoginPageOptions {
  /** Product name on the page. */
  readonly title?: string | undefined
  /** Offer username/password sign-in. */
  readonly allowPassword?: boolean | undefined
  /** Offer IAM API key sign-in. */
  readonly allowApiKey?: boolean | undefined
  /** Refusal code to explain, when the last attempt failed. */
  readonly error?: string | undefined
  /** Form action; relative to the document so a mount prefix keeps working. */
  readonly formAction?: string | undefined
  /** Logo as a data URL. */
  readonly logo?: string | undefined
}

/**
 * Render the Web login document.
 * @param options - title, offered sign-in modes, refusal code, and form action.
 * @returns a complete HTML document.
 */
export function renderLoginPage(options: LoginPageOptions = {}): string {
  const {
    title = 'Rune Harness',
    allowPassword = true,
    allowApiKey = true,
    error,
    formAction = '',
    logo = LOGO_DATA_URL,
  } = options
  const message = error === undefined ? '' : loginErrorMessage(error)
  const action = escapeHtml(formAction)
  const dualMode = allowPassword && allowApiKey
  const passwordForm = allowPassword ? `
    <form method="post" action="${action}" class="form panel-password">
      <input type="hidden" name="mode" value="password">
      <label class="field">
        <span class="label">用户名</span>
        <input name="username" placeholder="输入 Rune IAM 用户名或邮箱" autocomplete="username" required autofocus>
      </label>
      <label class="field">
        <span class="label">密码</span>
        <input name="password" type="password" placeholder="••••••••••" autocomplete="current-password" required>
      </label>
      <button type="submit" class="submit">登 录</button>
    </form>` : ''
  const apiKeyForm = allowApiKey ? `
    <form method="post" action="${action}" class="form panel-apikey">
      <input type="hidden" name="mode" value="apikey">
      <label class="field">
        <span class="label">IAM API Key</span>
        <input name="apikey" type="password" placeholder="粘贴 Rune IAM API Key" autocomplete="off" spellcheck="false" required>
      </label>
      <button type="submit" class="submit">使用 API Key 登录</button>
    </form>` : ''
  const modeTabs = dualMode ? `
    <input class="tab-radio" type="radio" name="auth_tab" id="auth-tab-password" checked>
    <input class="tab-radio" type="radio" name="auth_tab" id="auth-tab-apikey">
    <div class="segmented" role="group" aria-label="登录方式">
      <label class="seg-item" for="auth-tab-password">账号密码</label>
      <label class="seg-item" for="auth-tab-apikey">IAM API Key</label>
    </div>` : ''
  const brandGraphic = options.logo !== undefined ? `<img src="${escapeHtml(logo)}" alt="">` : `
    <svg class="rune-mark" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <rect x="7" y="4" width="9.5" height="28" rx="4.75" transform="rotate(22 11.75 18)" fill="#00D8F5"/>
      <rect x="20" y="10" width="9.5" height="19" rx="4.75" transform="rotate(22 24.75 19.5)" fill="#5548F9"/>
    </svg>`
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} 登录</title>
<style>
  :root {
    color-scheme: light dark;
    --rune-bg: #f7f9fc;
    --rune-card: #ffffff;
    --rune-border: #e6e8ec;
    --rune-text: #0f172a;
    --rune-muted: #64748b;
    --rune-subtle: #94a3b8;
    --rune-accent: #5548f9;
    --rune-accent-hover: #483be8;
    --rune-accent-ring: rgba(85, 72, 249, 0.16);
    --rune-seg-bg: #f1f4f9;
    --rune-input-bg: #ffffff;
    --rune-input-border: #d5dae2;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --rune-bg: #0f1117;
      --rune-card: #181b23;
      --rune-border: #272c38;
      --rune-text: #f1f5f9;
      --rune-muted: #94a3b8;
      --rune-subtle: #64748b;
      --rune-accent: #685df9;
      --rune-accent-hover: #7970ff;
      --rune-accent-ring: rgba(104, 93, 249, 0.25);
      --rune-seg-bg: #11141b;
      --rune-input-bg: #12151c;
      --rune-input-border: #2e3442;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    background:
      radial-gradient(640px circle at 18% 14%, rgba(0, 216, 245, 0.08), transparent 60%),
      radial-gradient(680px circle at 84% 86%, rgba(85, 72, 249, 0.08), transparent 62%),
      var(--rune-bg);
    color: var(--rune-text);
    -webkit-font-smoothing: antialiased;
  }
  .card {
    width: min(412px, 100%); padding: 38px 34px 32px; border-radius: 18px;
    background: var(--rune-card); border: 1px solid var(--rune-border);
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.03), 0 18px 44px rgba(15, 23, 42, 0.06);
  }
  .brand {
    display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 22px;
  }
  .brand img, .brand .rune-mark { width: 34px; height: 34px; display: block; flex: none; }
  .brand span { font-weight: 700; font-size: 22px; letter-spacing: -0.02em; color: var(--rune-text); }
  .header { text-align: center; margin-bottom: 24px; }
  h1 { font-size: 20px; line-height: 1.35; margin: 0 0 6px; font-weight: 600; letter-spacing: -0.01em; }
  .hint { color: var(--rune-muted); font-size: 13px; margin: 0; }
  .error {
    margin: 0 0 18px; padding: 10px 13px; border-radius: 10px; font-size: 13px;
    color: #b42318; background: #fef3f2; border: 1px solid #fecdca;
  }
  @media (prefers-color-scheme: dark) {
    .error { color: #fda29b; background: rgba(180, 35, 24, 0.16); border-color: rgba(240, 68, 56, 0.35); }
  }
  .tab-radio { position: absolute; opacity: 0; pointer-events: none; }
  .segmented {
    display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px;
    margin-bottom: 22px; border-radius: 11px; background: var(--rune-seg-bg);
  }
  .seg-item {
    display: flex; align-items: center; justify-content: center; height: 34px;
    border-radius: 8px; font-size: 13px; font-weight: 500; color: var(--rune-muted);
    cursor: pointer; user-select: none; transition: all 0.16s ease;
  }
  #auth-tab-password:checked ~ .segmented label[for="auth-tab-password"],
  #auth-tab-apikey:checked ~ .segmented label[for="auth-tab-apikey"] {
    background: var(--rune-card); color: var(--rune-text); font-weight: 600;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
  }
  #auth-tab-password:focus-visible ~ .segmented label[for="auth-tab-password"],
  #auth-tab-apikey:focus-visible ~ .segmented label[for="auth-tab-apikey"] {
    outline: 2px solid var(--rune-accent); outline-offset: 2px;
  }
  #auth-tab-password:checked ~ .panel-apikey { display: none; }
  #auth-tab-apikey:checked ~ .panel-password { display: none; }
  .form { display: grid; gap: 16px; }
  .field { display: grid; gap: 7px; }
  .label { font-size: 13px; font-weight: 500; color: var(--rune-text); }
  input:not(.tab-radio) {
    height: 40px; padding: 0 13px; border-radius: 10px; border: 1px solid var(--rune-input-border);
    background: var(--rune-input-bg); font: inherit; font-size: 13.5px; color: inherit; outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  input:not(.tab-radio)::placeholder { color: var(--rune-subtle); }
  input:not(.tab-radio):focus {
    border-color: var(--rune-accent); box-shadow: 0 0 0 3.5px var(--rune-accent-ring);
  }
  .submit {
    height: 42px; margin-top: 6px; border: 0; border-radius: 10px; cursor: pointer;
    background: var(--rune-accent); color: #fff; font: inherit; font-size: 14px; font-weight: 600;
    box-shadow: 0 2px 8px rgba(85, 72, 249, 0.24);
    transition: background-color 0.15s ease, transform 0.1s ease;
  }
  .submit:hover { background: var(--rune-accent-hover); }
  .submit:active { transform: translateY(0.5px); }
  .footer-note {
    margin: 22px 0 0; text-align: center; font-size: 12px; color: var(--rune-subtle);
  }
</style>
</head>
<body>
<main class="card">
  <div class="brand">${brandGraphic}<span>${escapeHtml(title)}</span></div>
  <div class="header">
    <h1>登录到 ${escapeHtml(title)}</h1>
    <p class="hint">使用 Rune IAM 账号继续访问模型与平台工具</p>
  </div>
  ${message === '' ? '' : `<div class="error" role="alert">${escapeHtml(message)}</div>`}
  ${modeTabs}
  ${passwordForm}
  ${apiKeyForm}
  <p class="footer-note">受 Rune IAM 统一身份认证保护</p>
</main>
</body>
</html>`
}
