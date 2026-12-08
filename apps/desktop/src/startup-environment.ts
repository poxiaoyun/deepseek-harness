/** Persist the welcome window's supported environment overrides independently of the Harness home. */
import { constants } from 'node:fs'
import { access, mkdir, readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { expandHomePath, resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { WELCOME_ENV_KEYS, type WelcomeEnvironment, type WelcomeEnvironmentKey } from './welcome-api.ts'

function configPath(userData: string): string {
  return join(userData, 'desktop', 'startup-environment.json')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Validate a complete replacement of user-editable overrides.
 * @param input - Fields submitted by the welcome renderer or read from disk.
 * @returns Normalized values or the first unsupported or invalid field.
 */
export function parseStartupEnvironment(input: unknown):
  | { ok: true; values: WelcomeEnvironment }
  | { ok: false; field?: WelcomeEnvironmentKey } {
  if (!isRecord(input)) return { ok: false }
  const fields = input
  if (Object.keys(fields).some(key => !WELCOME_ENV_KEYS.some(allowed => key === allowed))) return { ok: false }
  const values: WelcomeEnvironment = {}
  for (const key of WELCOME_ENV_KEYS) {
    if (!Object.hasOwn(fields, key)) continue
    const raw = fields[key]
    if (typeof raw !== 'string' || raw.length > 4096 || /[\u0000-\u001f\u007f]/u.test(raw)) return { ok: false, field: key }
    const value = raw.trim()
    if (!value) continue
    if (key === 'DSH_HOME') {
      if (!isAbsolute(expandHomePath(value))) return { ok: false, field: key }
      values[key] = resolveDshHome(value)
    } else {
      const url = URL.canParse(value) ? new URL(value) : undefined
      if (!url || !/^https?:\/\//iu.test(value) || !['http:', 'https:'].includes(url.protocol)
        || url.username || url.password || url.search || url.hash || url.pathname !== '/') return { ok: false, field: key }
      values[key] = url.origin
    }
  }
  return { ok: true, values }
}

/**
 * Load overrides before creating Desktop paths and starting the Host.
 * @param userData - Electron userData directory.
 * @returns Validated overrides or an empty record when no readable valid file exists.
 */
export async function readStartupEnvironment(userData: string): Promise<WelcomeEnvironment> {
  try {
    const saved: unknown = JSON.parse(await readFile(configPath(userData), 'utf8'))
    if (isRecord(saved)) {
      // Retain supported settings even if an older Desktop saved additional keys.
      const supported = Object.fromEntries(WELCOME_ENV_KEYS.filter(key => Object.hasOwn(saved, key))
        .map(key => [key, saved[key]]))
      const value = parseStartupEnvironment(supported)
      if (value.ok) return value.values
    }
    console.warn('Desktop startup environment has invalid fields. Using the launch environment.')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('Desktop startup environment could not be loaded. Using the launch environment.')
    }
  }
  return {}
}

/**
 * Ensure a selected Harness home is a writable directory before making it the next launch target.
 * @param path - Normalized, absolute Harness home.
 * @returns After the home exists and has write and directory traversal access.
 */
export async function prepareStartupHome(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 })
  await access(path, constants.W_OK | constants.X_OK)
}

/**
 * Replace the persisted startup overrides as one atomic write.
 * @param userData - Electron userData directory.
 * @param values - Validated overrides for the next Desktop launch.
 * @returns After the new file is committed.
 */
export async function writeStartupEnvironment(userData: string, values: WelcomeEnvironment): Promise<void> {
  const path = configPath(userData)
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  await writeFileAtomic(path, `${JSON.stringify(values, null, 2)}\n`, { mode: 0o600 })
}
