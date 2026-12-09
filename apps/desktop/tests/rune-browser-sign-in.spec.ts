import { webcrypto } from 'node:crypto'
import { expect, it, onTestFinished, vi } from 'vitest'
import { beginRuneBrowserSignIn } from '../src/rune-browser-sign-in.ts'

async function seal(token: string, publicKey: string, state: string): Promise<string> {
  const algorithm = { name: 'ECDH', namedCurve: 'P-256' }
  const { subtle } = webcrypto
  const recipient = await subtle.importKey('raw', Buffer.from(publicKey, 'base64url'), algorithm, false, [])
  const sender = await subtle.generateKey(algorithm, false, ['deriveKey'])
  const key = await subtle.deriveKey({ name: 'ECDH', public: recipient }, sender.privateKey,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
  const iv = webcrypto.getRandomValues(new Uint8Array(12))
  const sealed = await subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: Buffer.from(state),
  }, key, Buffer.from(token))
  return [await subtle.exportKey('raw', sender.publicKey), iv, sealed]
    .map(value => Buffer.from(value instanceof Uint8Array ? value : new Uint8Array(value)).toString('base64url')).join('.')
}

it('accepts one encrypted response from the initiating Rune site and opens a credential-free completion URL', async () => {
  const origin = 'https://rune.example'
  const completed = Promise.withResolvers<undefined>()
  const admit = vi.fn(() => completed.promise)
  const attempt = await beginRuneBrowserSignIn(origin, admit)
  onTestFinished(() => { completed.resolve(undefined); attempt.close() })
  const url = new URL(attempt.url)
  expect(url.origin + url.pathname).toBe(origin + '/iam/auth/rune-harness')
  const callback = url.searchParams.get('callback')!
  expect(callback).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/rune-login\/callback$/)
  const state = url.searchParams.get('state')!
  const publicKey = url.searchParams.get('key')!
  const credential = await seal('fixture-token', publicKey, state)
  const send = (fields: Record<string, string>, senderOrigin = origin) => fetch(callback, {
    method: 'POST', headers: { Origin: senderOrigin }, body: new URLSearchParams(fields), redirect: 'manual',
  })
  const fields = { state, credential, tenant: 'team' }
  expect((await send(fields, 'https://other.example')).status).toBe(403)
  expect((await send({ ...fields, state: 'unrelated' })).status).toBe(403)
  expect((await send({ ...fields, credential: 'fixture-token' })).status).toBe(400)
  expect((await send({ ...fields, credential: await seal('fixture-token', publicKey, 'unrelated') })).status).toBe(400)
  expect(admit).not.toHaveBeenCalled()

  const submitting = send(fields)
  await vi.waitFor(() => { expect(admit).toHaveBeenCalledExactlyOnceWith('fixture-token', 'team', expect.any(AbortSignal)) })
  expect((await send(fields)).status).toBe(403)
  completed.resolve(undefined)
  const response = await submitting
  expect(response.status).toBe(303)
  expect(response.headers.get('location')).toBe(origin + '/iam/auth/rune-harness?complete=1')
})
