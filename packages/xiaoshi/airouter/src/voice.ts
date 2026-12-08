/** Selected-tenant voice routes over AIRouter's OpenAI-compatible data plane. */

import { isObject } from '@xiaoshiai/dsh-gateway'
import { AccountInputError, type TenantSession } from './account.ts'
import type { AirouterConfig } from './config.ts'
import type { GetJson } from './http.ts'
import { readTenantKey, tenantAirouterPath } from './models.ts'

/** Hard bound on one uploaded or returned audio payload. */
const maxAudioBytes = 8 * 1024 * 1024

/** Accepted audio media types and the extension each one is stored under. */
const audioTypes = new Map<string, string>([
  ['audio/aac', 'aac'], ['audio/flac', 'flac'], ['audio/mp4', 'm4a'], ['audio/mpeg', 'mp3'],
  ['audio/ogg', 'ogg'], ['audio/wav', 'wav'], ['audio/x-wav', 'wav'], ['audio/webm', 'webm'],
])

/** One advertised voice route of the selected tenant. */
export interface VoiceRoute {
  /** Opaque route id the console selects. */
  id: string
  /** Model id the data plane expects. */
  model: string
  /** Display name. */
  name: string
  /** Channel the route is pinned to. */
  channel: unknown
  /** Whether the route can synthesize speech. */
  speech: boolean
  /** Whether the route can transcribe audio. */
  transcription: boolean
  /** Data-plane routing headers for this exact route. */
  headers: Record<string, string>
}

/** A voice request the data plane refused. */
export class VoiceUpstreamError extends Error {
  /** HTTP status of the refusal. */
  readonly status: number

  /**
   * @param status - HTTP status of the refusal.
   */
  constructor(status: number) {
    super(`AIRouter voice request failed (HTTP ${status}).`)
    this.name = 'VoiceUpstreamError'
    this.status = status
  }
}

/**
 * Read the voice capabilities one catalog record advertises.
 * @param model - one tenant catalog record.
 * @returns which of speech and transcription the record supports.
 */
function voiceCapabilities(model: unknown): { speech: boolean; transcription: boolean } {
  const metadata = isObject(model) && isObject(model.metadata) ? model.metadata : {}
  const task = typeof metadata.task === 'string' ? metadata.task.trim().toLowerCase() : ''
  const id = isObject(model) && typeof model.id === 'string' ? model.id.toLowerCase() : ''
  return {
    speech: ['tts', 'speech', 'text-to-speech'].includes(task)
      || /tts|cosyvoice|kokoro/.test(id),
    transcription: ['asr', 'transcription', 'speech-recognition', 'speech-to-text'].includes(task)
      || /whisper|transcrib|sensevoice|paraformer|asr/.test(id),
  }
}

/**
 * Read the selected tenant's advertised voice routes.
 * @param cfg - effective configuration.
 * @param session - the live Desktop login the catalog is read under.
 * @param signal - caller-owned cancellation.
 * @param getJson - the APIServer reader.
 * @returns the voice routes the tenant advertises.
 */
async function catalog(
  cfg: AirouterConfig,
  session: TenantSession,
  signal: AbortSignal | undefined,
  getJson: GetJson,
): Promise<VoiceRoute[]> {
  const result = await getJson(cfg, tenantAirouterPath(session.tenant.id, 'models'), { token: session.token, signal })
  const models: unknown[] | undefined = Array.isArray(result)
    ? result
    : isObject(result) && Array.isArray(result.models) ? result.models : undefined
  if (models === undefined) throw new Error('AIRouter returned an invalid model catalog.')
  return models.flatMap((model): VoiceRoute[] => {
    const record = isObject(model) ? model : {}
    const modelId = record.id
    if (typeof modelId !== 'string' || modelId === '') return []
    const metadata = isObject(record.metadata) ? record.metadata : {}
    const { speech, transcription } = voiceCapabilities(model)
    if (!speech && !transcription) return []
    const route = JSON.stringify([modelId, metadata.channelId, metadata.channel, metadata.clusterId, metadata.workspace])
    const id = Buffer.from(route).toString('base64url')
    const displayName = metadata.displayName
    return [{
      id,
      model: modelId,
      name: typeof displayName === 'string' && displayName !== '' ? displayName : modelId,
      channel: metadata.channel,
      speech,
      transcription,
      headers: Object.fromEntries(Object.entries({
        'X-Channel': metadata.channel, 'X-Cluster': metadata.clusterId, 'X-Workspace': metadata.workspace,
      })
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '')
        .map(([header, value]) => [header, encodeURIComponent(value)])),
    }]
  })
}

/**
 * Read one response body up to a byte bound.
 * @param response - the response being read.
 * @param maxBytes - hard bound on the returned payload.
 * @returns the concatenated body.
 * @throws When the body is empty or exceeds the bound.
 */
async function readBounded(response: Response, maxBytes: number): Promise<Buffer> {
  const reader = response.body?.getReader()
  if (reader === undefined) throw new Error('AIRouter returned an empty voice response.')
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) {
        await reader.cancel()
        throw new Error('AIRouter returned a voice response that exceeds the size limit.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, size)
}

/**
 * Validate one uploaded audio file.
 * @param input - caller-supplied arguments.
 * @returns the blob and the file name to upload it under.
 * @throws AccountInputError when the payload is not a supported audio file within the bound.
 */
function audioFile(input: Record<string, unknown>): { blob: Blob; fileName: string } {
  const ext = typeof input.mime === 'string' ? audioTypes.get(input.mime) : undefined
  const data = input.data
  if (ext === undefined || typeof data !== 'string' || data.length === 0 || data.length > Math.ceil(maxAudioBytes / 3) * 4
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new AccountInputError('Provide an audio file up to 8 MiB.')
  const bytes = Buffer.from(data, 'base64')
  if (!bytes.length || bytes.length > maxAudioBytes) throw new AccountInputError('Provide an audio file up to 8 MiB.')
  return { blob: new Blob([new Uint8Array(bytes)], { type: String(input.mime) }), fileName: `audio.${ext}` }
}

/**
 * Resolve advertised voice models and execute one explicit speech or transcription request.
 * @param cfg - effective configuration.
 * @param session - the live Desktop login the operation is pinned to.
 * @param endpoint - RPC endpoint name.
 * @param input - caller-supplied arguments.
 * @param signal - caller-owned cancellation.
 * @param getJson - the APIServer reader.
 * @param fetchImpl - fetch implementation for the data-plane call.
 * @returns the advertised routes, one audio payload, or one transcript.
 * @throws AccountInputError for an invalid argument or an unavailable route.
 */
export async function runVoiceOperation(
  cfg: AirouterConfig,
  session: TenantSession,
  endpoint: string,
  input: Record<string, unknown> | undefined,
  signal: AbortSignal | undefined,
  getJson: GetJson,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  const params = input ?? {}
  const routes = await catalog(cfg, session, signal, getJson)
  if (endpoint === 'voice.models') {
    const unique = new Map<string, { id: string; name: string; channel: unknown; speech: boolean; transcription: boolean }>()
    for (const route of routes) {
      unique.set(route.id, {
        id: route.id,
        name: route.name,
        channel: route.channel,
        speech: route.speech,
        transcription: route.transcription,
      })
    }
    return [...unique.values()]
  }
  if (session.tenant.id !== params.tenantId) throw new AccountInputError('The selected tenant changed. Reload before continuing.')
  const speech = endpoint === 'voice.speech'
  const selected = params.model
  const route = routes.find(value => value.id === selected && (speech ? value.speech : value.transcription))
  if (route === undefined) throw new AccountInputError('Select an available voice model for this action.')
  const headers: Record<string, string> = { ...route.headers }
  let body: string | FormData
  if (speech) {
    const text = typeof params.text === 'string' ? params.text.trim() : ''
    if (!text || text.length > 4096) throw new AccountInputError('Enter 1–4096 characters to synthesize.')
    const voice = typeof params.voice === 'string' ? params.voice.trim() : ''
    if (voice.length > 80) throw new AccountInputError('The voice name is too long.')
    body = JSON.stringify({ model: route.model, input: text, ...(voice ? { voice } : {}), response_format: 'mp3' })
    headers['content-type'] = 'application/json'
  } else {
    const { blob, fileName } = audioFile(params)
    body = new FormData()
    body.append('file', blob, fileName)
    body.append('model', route.model)
    body.append('response_format', 'json')
  }
  const token = await readTenantKey(cfg, signal === undefined ? session : { ...session, signal }, getJson)
  headers.authorization = `Bearer ${token}`
  const deadline = AbortSignal.timeout(90_000)
  const response = await fetchImpl(`${cfg.modelBaseUrl}/audio/${speech ? 'speech' : 'transcriptions'}`, {
    method: 'POST',
    headers,
    body,
    signal: signal === undefined ? deadline : AbortSignal.any([signal, deadline]),
    redirect: 'error',
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new VoiceUpstreamError(response.status)
  }
  const bytes = await readBounded(response, speech ? maxAudioBytes : 512 * 1024)
  if (speech) {
    const rawType = response.headers.get('content-type')?.split(';')[0]?.trim()
    const mime = rawType === 'application/octet-stream' ? 'audio/mpeg' : rawType
    if (mime === undefined || !audioTypes.has(mime)) throw new Error('AIRouter returned an unsupported audio format.')
    return { mime, data: bytes.toString('base64') }
  }
  const result: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isObject(result) || typeof result.text !== 'string') throw new Error('AIRouter returned an invalid transcript.')
  return { text: result.text }
}
