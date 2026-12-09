/** One short-lived localhost receiver for authorization from the Rune IAM website. */
import { randomBytes, webcrypto } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

const pagePath = '/iam/auth/rune-harness'
const callbackPath = '/rune-login/callback'

/** A browser authorization attempt whose receiver belongs to the Desktop process. */
export interface RuneBrowserSignIn {
  readonly url: string
  close(): void
}

async function formData(request: IncomingMessage): Promise<URLSearchParams> {
  const parts: Buffer[] = []
  let bytes = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    bytes += chunk.length
    if (bytes > 24 * 1024) throw new Error('Invalid authorization response')
    parts.push(chunk)
  }
  return new URLSearchParams(Buffer.concat(parts).toString('utf8'))
}

async function decryptCredential(form: URLSearchParams, key: webcrypto.CryptoKey, state: string): Promise<string> {
  const [sender, iv, sealed, extra] = form.get('credential')?.split('.') ?? []
  if (form.getAll('credential').length !== 1 || extra !== undefined
    || sender === undefined || !/^[A-Za-z0-9_-]{87}$/.test(sender)
    || iv === undefined || !/^[A-Za-z0-9_-]{16}$/.test(iv)
    || sealed === undefined || !/^[A-Za-z0-9_-]{23,21355}$/.test(sealed)) {
    throw new Error('Invalid authorization response')
  }
  const publicKey = await webcrypto.subtle.importKey('raw', Buffer.from(sender, 'base64url'),
    { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const secret = await webcrypto.subtle.deriveKey({ name: 'ECDH', public: publicKey }, key,
    { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
  const credential = await webcrypto.subtle.decrypt({
    name: 'AES-GCM', iv: Buffer.from(iv, 'base64url'), additionalData: new TextEncoder().encode(state),
  }, secret, Buffer.from(sealed, 'base64url'))
  const token = new TextDecoder('utf-8', { fatal: true }).decode(credential)
  if (!/^[\x21-\x7e]{1,16000}$/.test(token)) throw new Error('Invalid authorization response')
  return token
}

function reject(response: ServerResponse, status: number): void {
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
  })
  response.end('无法完成 Rune Harness 授权，请返回桌面应用重新登录。 / Restart sign-in from Rune Harness.')
}

/**
 * Bind the callback before opening the operating system browser.
 * @param origin - trusted Rune IAM website origin.
 * @param accept - validate the credential with the current Host and admit it.
 * @returns a browser URL with the one-use challenge and an owned receiver.
 */
export async function beginRuneBrowserSignIn(
  origin: string,
  accept: (token: string, tenant: string | undefined, signal: AbortSignal) => Promise<void>,
): Promise<RuneBrowserSignIn> {
  const site = new URL(origin)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(site.hostname)
  if (site.origin !== origin || (site.protocol !== 'https:' && !(site.protocol === 'http:' && local))) {
    throw new Error('Invalid Rune sign-in origin')
  }
  const state = randomBytes(32).toString('base64url')
  const key = await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey'])
  const publicKey = Buffer.from(await webcrypto.subtle.exportKey('raw', key.publicKey)).toString('base64url')
  const lifetime = new AbortController()
  let authority = ''
  let claimed = false
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
    void (async () => {
      if (request.method !== 'POST' || request.url !== callbackPath || request.headers.host !== authority
        || request.headers.origin !== site.origin
        || request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') {
        reject(response, 403)
        return
      }
      const form = await formData(request)
      if (claimed || lifetime.signal.aborted || form.getAll('state').length !== 1 || form.get('state') !== state) {
        reject(response, 403)
        return
      }
      const token = await decryptCredential(form, key.privateKey, state)
      if (claimed || lifetime.signal.aborted) { reject(response, 403); return }
      claimed = true
      try {
        await accept(token, form.get('tenant') ?? undefined, lifetime.signal)
        lifetime.signal.throwIfAborted()
        const done = new URL(pagePath, site)
        done.searchParams.set('complete', '1')
        response.writeHead(303, {
          location: done.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close',
        })
        response.end()
      } catch {
        reject(response, 401)
      } finally {
        close()
      }
    })().catch(() => { if (!response.destroyed) reject(response, 400) })
  })
  const close = (): void => {
    if (lifetime.signal.aborted) return
    lifetime.abort()
    server.close()
  }
  await new Promise<void>((resolve, rejectBind) => {
    server.once('error', rejectBind)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', rejectBind)
      server.on('error', close)
      resolve()
    })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') { close(); throw new Error('No Rune callback address') }
  authority = `127.0.0.1:${address.port}`
  const timer = setTimeout(close, 5 * 60_000)
  lifetime.signal.addEventListener('abort', () => { clearTimeout(timer) }, { once: true })
  timer.unref()
  const url = new URL(pagePath, site)
  url.searchParams.set('callback', `http://${authority}${callbackPath}`)
  url.searchParams.set('state', state)
  url.searchParams.set('key', publicKey)
  return { url: url.href, close }
}
