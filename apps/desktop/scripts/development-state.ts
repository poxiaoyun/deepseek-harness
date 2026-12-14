/** Rune's unpackaged Desktop deliberately never migrates the original DSH checkout's state. */
import { join, resolve } from 'node:path'
import { expandHomePath, resolveDshHome } from '@deepseek-ai/dsh-home-paths'

/** Development state locations selected for one launch. */
export interface DevelopmentState {
  readonly home: string
  readonly userData: string
}

/**
 * Select the Rune home and a development-only Chromium profile, without moving existing data.
 * @param appRoot - Desktop workspace directory.
 * @param environment - Launch environment with optional location overrides.
 * @returns Harness home and Electron user-data directories.
 */
export function prepareDevelopmentState(appRoot: string, environment: NodeJS.ProcessEnv = process.env): DevelopmentState {
  const profile = environment.DSH_DESKTOP_USER_DATA_DIR
  return {
    home: resolveDshHome(undefined, environment),
    userData: profile?.trim() ? resolve(expandHomePath(profile)) : join(appRoot, '.desktop-dev', 'rune-user-data'),
  }
}
