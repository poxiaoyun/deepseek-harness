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
    title = 'xiaoshiai',
    allowPassword = true,
    allowApiKey = true,
    error,
    formAction = '',
    logo = LOGO_DATA_URL,
  } = options
  const message = error === undefined ? '' : loginErrorMessage(error)
  const action = escapeHtml(formAction)
  const passwordForm = allowPassword ? `
    <form method="post" action="${action}" class="form">
      <input type="hidden" name="mode" value="password">
      <label class="field">
        <span class="label">用户名</span>
        <input name="username" autocomplete="username" required autofocus>
      </label>
      <label class="field">
        <span class="label">密码</span>
        <input name="password" type="password" autocomplete="current-password" required>
      </label>
      <button type="submit" class="submit">登录</button>
    </form>` : ''
  const apiKeyForm = allowApiKey ? `
    <form method="post" action="${action}" class="form">
      <input type="hidden" name="mode" value="apikey">
      <label class="field">
        <span class="label">IAM API Key</span>
        <input name="apikey" autocomplete="off" spellcheck="false" required>
      </label>
      <button type="submit" class="submit secondary">使用 API Key 登录</button>
    </form>` : ''
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} 登录</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    background: #f6f7f9; color: #1c1f23;
  }
  @media (prefers-color-scheme: dark) {
    body { background: #16181c; color: #e8eaee; }
    .card { background: #202329 !important; box-shadow: 0 1px 2px rgba(0,0,0,.4) !important; }
    input { background: #16181c !important; border-color: #34383f !important; color: inherit !important; }
    .divider { border-color: #2b2f36 !important; }
    .hint { color: #9aa0a8 !important; }
  }
  .card {
    width: min(380px, calc(100vw - 32px)); padding: 32px 28px; border-radius: 14px;
    background: #fff; box-shadow: 0 1px 2px rgba(16,24,40,.06), 0 8px 24px rgba(16,24,40,.06);
  }
  .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 22px; }
  .brand img { width: 36px; height: 36px; display: block; }
  .brand span { font-weight: 600; font-size: 16px; letter-spacing: .01em; }
  h1 { font-size: 15px; margin: 0 0 4px; font-weight: 600; }
  .hint { color: #6b7280; font-size: 12.5px; margin: 0 0 20px; }
  .error {
    margin: 0 0 16px; padding: 9px 11px; border-radius: 8px; font-size: 12.5px;
    color: #b42318; background: #fef3f2; border: 1px solid #fecdca;
  }
  .form { display: grid; gap: 12px; }
  .field { display: grid; gap: 6px; }
  .label { font-size: 12.5px; opacity: .8; }
  input {
    height: 36px; padding: 0 10px; border-radius: 8px; border: 1px solid #d0d5dd;
    background: #fff; font: inherit; color: inherit; outline: none;
  }
  input:focus { border-color: #6058f8; box-shadow: 0 0 0 3px rgba(96,88,248,.14); }
  .submit {
    height: 36px; margin-top: 4px; border: 0; border-radius: 8px; cursor: pointer;
    background: #6058f8; color: #fff; font: inherit; font-weight: 600;
  }
  .submit.secondary { background: transparent; color: inherit; border: 1px solid #d0d5dd; font-weight: 500; }
  .submit:hover { filter: brightness(1.04); }
  .divider { margin: 20px 0 16px; border: 0; border-top: 1px solid #eaecf0; }
</style>
</head>
<body>
<main class="card">
  <div class="brand"><img src="${logo}" alt=""><span>${escapeHtml(title)}</span></div>
  <h1>登录到 ${escapeHtml(title)}</h1>
  <p class="hint">使用晓石 IAM 账号继续。</p>
  ${message === '' ? '' : `<div class="error" role="alert">${escapeHtml(message)}</div>`}
  ${passwordForm}
  ${passwordForm !== '' && apiKeyForm !== '' ? '<hr class="divider">' : ''}
  ${apiKeyForm}
</main>
</body>
</html>`
}
